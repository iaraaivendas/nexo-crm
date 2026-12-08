/**
 * Teste do infra/backup/backup.sh (serviço `backup` de produção). Mora no worker só porque
 * infra/ não tem pacote nem Vitest; não usa banco nem Redis.
 *
 * Roda o script com `bash`, não com `sh`: no contêiner o `/bin/sh` é o ash do busybox (tem
 * `set -o pipefail`); no CI (Ubuntu) o `sh` é o dash, que não tem; no Windows (Git Bash) o
 * `sh` já é o bash. `pg_dump` e `rclone` falsos ficam na frente do PATH; o R2 vira uma pasta.
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../../../infra/backup/backup.sh", import.meta.url)).replace(
  /\\/g,
  "/",
);

const DUMP_OK = `#!/bin/sh
printf -- '--\n-- PostgreSQL database dump\n--\n\nCREATE TABLE t (id int);\n\n--\n-- PostgreSQL database dump complete\n--\n\n'
`;
const DUMP_FAILS = `#!/bin/sh
printf -- '--\n-- PostgreSQL database dump\n--\n\nCREATE TABLE t (id int);\n'
echo "pg_dump: error: connection to server failed" >&2
exit 1
`;

/** rclone falso: anota cada chamada; "r2:<bucket>/<caminho>" vira <pasta>/<bucket>/<caminho>. */
const RCLONE = `#!/bin/sh
echo "$*" >> "$FAKE_RCLONE_LOG"
path_of() { echo "$FAKE_R2/\${1#r2:}"; }
case "$1" in
  copyto|rcat)
    [ -n "\${FAKE_RCLONE_UPLOAD_FAILS:-}" ] && { echo "upload recusado" >&2; exit 1; }
    if [ "$1" = rcat ]; then dest=$(path_of "$2"); else dest=$(path_of "$3"); fi
    mkdir -p "$(dirname "$dest")"
    if [ "$1" = rcat ]; then cat > "$dest"; else cp "$2" "$dest"; fi
    # Envio que "deu certo" mas chegou cortado no R2.
    [ -n "\${FAKE_RCLONE_TRUNCATES:-}" ] && head -c 10 "$dest" > "$dest.cut" && mv "$dest.cut" "$dest"
    true ;;
  lsf)
    f=$(path_of "$4"); [ -f "$f" ] && wc -c < "$f" | tr -d ' ' ;;
  delete) ;;
  *) echo "rclone falso: comando $1 não previsto" >&2; exit 1 ;;
esac
`;

/** Conteúdo do .gz enviado; null se chegou cortado. */
function gunzipOrNull(data: Buffer): string | null {
  try {
    return gunzipSync(data).toString("utf8");
  } catch {
    return null;
  }
}

function runBackup(pgDump: string, extraEnv: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "nexo-backup-"));
  const bin = join(dir, "bin");
  const r2 = join(dir, "r2");
  mkdirSync(bin);
  mkdirSync(r2);
  for (const [name, body] of [
    ["pg_dump", pgDump],
    ["rclone", RCLONE],
  ] as const) {
    writeFileSync(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
  const log = join(dir, "rclone.log");
  writeFileSync(log, "");
  const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  const result = spawnSync("bash", [SCRIPT, "now"], {
    encoding: "utf8",
    env: {
      ...process.env,
      [pathKey]: `${bin}${delimiter}${process.env[pathKey] ?? ""}`,
      TMPDIR: dir,
      R2_ACCOUNT_ID: "conta",
      R2_ACCESS_KEY_ID: "id",
      R2_SECRET_ACCESS_KEY: "segredo",
      R2_BUCKET: "bucket",
      FAKE_R2: r2.replace(/\\/g, "/"),
      FAKE_RCLONE_LOG: log.replace(/\\/g, "/"),
      ...extraEnv,
    },
  });
  const uploadedDir = join(r2, "bucket", "backups");
  const uploaded = existsSync(uploadedDir) ? readdirSync(uploadedDir) : [];
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    rclone: readFileSync(log, "utf8").trim().split("\n").filter(Boolean),
    uploaded: uploaded.map((name) => ({
      name,
      content: gunzipOrNull(readFileSync(join(uploadedDir, name))),
    })),
  };
}

describe("infra/backup/backup.sh now", () => {
  it("pg_dump falha → sai com erro, não envia, não apaga os antigos e não diz 'backup ok'", () => {
    const r = runBackup(DUMP_FAILS);
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toContain("backup ok");
    expect(r.rclone.some((c) => c.startsWith("delete"))).toBe(false);
    expect(r.uploaded).toEqual([]);
  });

  it("envio ao R2 falha → sai com erro e não apaga os antigos", () => {
    const r = runBackup(DUMP_OK, { FAKE_RCLONE_UPLOAD_FAILS: "1" });
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toContain("backup ok");
    expect(r.rclone.some((c) => c.startsWith("delete"))).toBe(false);
  });

  it("arquivo no R2 com tamanho diferente do dump → sai com erro e não apaga os antigos", () => {
    const r = runBackup(DUMP_OK, { FAKE_RCLONE_TRUNCATES: "1" });
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toContain("backup ok");
    expect(r.rclone.some((c) => c.startsWith("delete"))).toBe(false);
  });

  it("sucesso → envia o dump completo, confere no R2, apaga os antigos e diz 'backup ok'", () => {
    const r = runBackup(DUMP_OK);
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(
      /backup ok: r2:bucket\/backups\/nexo-\d{4}-\d{2}-\d{2}-\d{4}\.sql\.gz/,
    );
    expect(r.uploaded).toHaveLength(1);
    expect(r.uploaded[0]?.content).toContain("PostgreSQL database dump complete");
    const deleteAt = r.rclone.findIndex((c) => c.startsWith("delete --min-age 30d"));
    const uploadAt = r.rclone.findIndex((c) => c.startsWith("copyto") || c.startsWith("rcat"));
    expect(uploadAt).toBeGreaterThanOrEqual(0);
    expect(deleteAt).toBeGreaterThan(uploadAt);
  });
});
