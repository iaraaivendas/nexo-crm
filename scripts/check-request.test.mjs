import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkRequest } from "./check-request.mjs";

const manifest = "governance/requests/NEXO-REQ-002.json";

function fixture(t, modify, amend = (value) => value) {
  const cwd = mkdtempSync(join(tmpdir(), "nexo-scope-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  writeFileSync(join(cwd, "README.md"), "original");
  writeFileSync(join(cwd, "billing.txt"), "preserve");
  git("add", ".");
  git("commit", "-qm", "base");
  const baseSha = git("rev-parse", "HEAD");
  mkdirSync(join(cwd, "governance/requests"), { recursive: true });
  const contract = {
    request_id: "NEXO-REQ-002",
    mission_id: "NEXO-MIS-001",
    repository: "iaraaivendas/nexo-crm",
    pr_number: 7,
    base_sha: baseSha,
    source: "pedido",
    objective: "corrigir documentação",
    benefit: "reduzir ambiguidade",
    risk: "R0",
    acceptance: ["texto correto"],
    exclusions: ["cobrança"],
    rollback: "reverter PR",
    allowed_paths: [manifest, "README.md"],
  };
  writeFileSync(join(cwd, manifest), JSON.stringify(amend(contract)));
  writeFileSync(join(cwd, "README.md"), "updated");
  modify?.(cwd, git);
  git("add", "-A");
  git("commit", "-qm", "candidate");
  return { cwd, baseSha, headSha: git("rev-parse", "HEAD"), prNumber: 7, git };
}

test("aceita pedido novo e diff exato", (t) => {
  assert.deepEqual(checkRequest(fixture(t)), { id: "NEXO-REQ-002", paths: 2 });
});

test("bloqueia alteração fora do escopo", (t) => {
  const ctx = fixture(t, (cwd) => writeFileSync(join(cwd, "billing.txt"), "mudado"));
  assert.throws(() => checkRequest(ctx), /Fora do escopo: billing.txt/u);
});

test("bloqueia remoção ou renomeação fora do escopo", (t) => {
  const ctx = fixture(t, (_cwd, git) => git("mv", "billing.txt", "renamed.txt"));
  assert.throws(() => checkRequest(ctx), /Fora do escopo: billing.txt/u);
});

test("bloqueia pedido duplicado ou mais de um manifesto", (t) => {
  const ctx = fixture(t, (cwd) =>
    writeFileSync(join(cwd, "governance/requests/NEXO-REQ-003.json"), "{}"),
  );
  assert.throws(() => checkRequest(ctx), /exatamente um registro/u);
});

test("bloqueia PR ou base divergente", (t) => {
  const ctx = fixture(t);
  assert.throws(() => checkRequest({ ...ctx, prNumber: 8 }), /Número da PR/u);
  assert.throws(() => checkRequest({ ...ctx, baseSha: "0".repeat(40) }), /Base atual/u);
});

test("bloqueia registro removido", (t) => {
  const ctx = fixture(t, (cwd) => rmSync(join(cwd, manifest)));
  assert.throws(() => checkRequest(ctx), /exatamente um registro/u);
});

test("bloqueia base falsa e escopo declarado desnecessário", (t) => {
  const ctx = fixture(t, undefined, (value) => ({
    ...value,
    base_sha: "0".repeat(40),
    allowed_paths: [...value.allowed_paths, "billing.txt"],
  }));
  assert.throws(() => checkRequest(ctx), /Base divergente[\s\S]*sem alteração/u);
});

test("bloqueia caminhos com travessia e ausência de critérios", (t) => {
  const ctx = fixture(t, undefined, (value) => ({
    ...value,
    acceptance: [],
    allowed_paths: [...value.allowed_paths, "../escape"],
  }));
  assert.throws(() => checkRequest(ctx), /Lista obrigatória inválida[\s\S]*caminhos exatos/u);
});

test("bloqueia .env sintético ainda que declarado", (t) => {
  const ctx = fixture(
    t,
    (cwd) => writeFileSync(join(cwd, ".env"), "FAKE_PLACEHOLDER=synthetic"),
    (value) => ({ ...value, allowed_paths: [...value.allowed_paths, ".env"] }),
  );
  assert.throws(() => checkRequest(ctx), /Arquivo de ambiente privado/u);
});

test("bloqueia link simbólico ainda que declarado", (t) => {
  const ctx = fixture(
    t,
    (cwd) => symlinkSync("README.md", join(cwd, "link.md")),
    (value) => ({ ...value, allowed_paths: [...value.allowed_paths, "link.md"] }),
  );
  assert.throws(() => checkRequest(ctx), /Arquivo não regular/u);
});

test("bloqueia editar o registro de um pedido já integrado", (t) => {
  const ctx = fixture(t);
  writeFileSync(join(ctx.cwd, manifest), "{}");
  ctx.git("add", "-A");
  ctx.git("commit", "-qm", "rewrite historical request");
  assert.throws(
    () => checkRequest({ ...ctx, baseSha: ctx.headSha, headSha: ctx.git("rev-parse", "HEAD") }),
    /exatamente um registro/u,
  );
});
