import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { checkApproval, checkRequest, validateHandoff } from "./check-request.mjs";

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
    downside: "mais um passo na revisão",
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

// Contraprovas da auditoria de 21/12/2026: escopo e verificadores só valem com aprovação independente.

const matheus = "iaraaivendas";

function approve(ctx, commit = ctx.headSha, extra = {}) {
  return { user: { login: matheus }, state: "APPROVED", commit_id: commit, ...extra };
}

function next(ctx, change) {
  change(ctx.cwd);
  ctx.git("add", "-A");
  ctx.git("commit", "-qm", "depois da aprovação");
  return { ...ctx, headSha: ctx.git("rev-parse", "HEAD") };
}

function widen(cwd, path) {
  const file = join(cwd, manifest);
  const contract = JSON.parse(readFileSync(file, "utf8"));
  contract.allowed_paths.push(path);
  writeFileSync(file, JSON.stringify(contract));
}

test("bloqueia escopo sem aprovação do responsável", (t) => {
  const ctx = { ...fixture(t), author: "agente" };
  assert.throws(() => checkApproval({ ...ctx, reviews: [] }), /aguardando aprovação/u);
});

test("aceita escopo aprovado e commits seguintes dentro dele", (t) => {
  const ctx = { ...fixture(t), author: "agente" };
  const reviews = [approve(ctx)];
  assert.deepEqual(checkApproval({ ...ctx, reviews }), { approver: matheus, paths: 1 });
  const later = next(ctx, (cwd) => writeFileSync(join(cwd, "README.md"), "ajuste no escopo"));
  assert.deepEqual(checkApproval({ ...later, reviews }), { approver: matheus, paths: 1 });
});

test("bloqueia agente que amplia o próprio manifesto depois da aprovação", (t) => {
  const ctx = { ...fixture(t), author: "agente" };
  const later = next(ctx, (cwd) => {
    writeFileSync(join(cwd, "billing.txt"), "mudado");
    widen(cwd, "billing.txt");
  });
  assert.equal(checkRequest(later).paths, 3);
  assert.throws(
    () => checkApproval({ ...later, reviews: [approve(ctx)] }),
    /aguardando aprovação[\s\S]*NEXO-REQ-002\.json/u,
  );
  assert.equal(checkApproval({ ...later, reviews: [approve(later)] }).approver, matheus);
});

test("bloqueia verificador, trava ou workflow alterado depois da aprovação", (t) => {
  for (const path of [
    "scripts/check-governance.mjs",
    ".github/workflows/governance.yml",
    "MISSION_LOCK.md",
  ]) {
    const ctx = { ...fixture(t), author: "agente" };
    const later = next(ctx, (cwd) => {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      writeFileSync(join(cwd, path), "console.log('ok')");
    });
    assert.throws(
      () => checkApproval({ ...later, reviews: [approve(ctx)] }),
      new RegExp(`aguardando aprovação[\\s\\S]*${path.replaceAll(".", "\\.")}`, "u"),
    );
    assert.equal(checkApproval({ ...later, reviews: [approve(later)] }).paths, 2);
  }
});

test("bloqueia aprovação do autor, de terceiro, retirada ou de commit fora da branch", (t) => {
  const ctx = { ...fixture(t), author: "agente" };
  const denied = (value) => assert.throws(() => checkApproval(value), /aguardando aprovação/u);
  denied({ ...ctx, author: matheus, reviews: [approve(ctx)] });
  denied({ ...ctx, reviews: [approve(ctx, ctx.headSha, { user: { login: "outra-ia" } })] });
  denied({ ...ctx, reviews: [approve(ctx, "f".repeat(40))] });
  for (const state of ["DISMISSED", "CHANGES_REQUESTED"]) {
    denied({ ...ctx, reviews: [approve(ctx), approve(ctx, ctx.headSha, { state })] });
  }
  const reviews = [approve(ctx), approve(ctx, ctx.headSha, { state: "COMMENTED" })];
  assert.equal(checkApproval({ ...ctx, reviews }).approver, matheus);
});

test("cada PR tem uma só conta aprovadora, e nunca é a do autor", (t) => {
  const mentor = "Suamarcanotopo";
  const base = fixture(t);
  const vote = (login, state = "APPROVED") =>
    approve(base, base.headSha, { user: { login }, state });
  for (const [author, approver, denied] of [
    [matheus, mentor, matheus],
    [mentor, matheus, mentor],
    ["agente", matheus, mentor],
  ]) {
    const ctx = { ...base, author };
    const waiting = new RegExp(`aguardando aprovação de: ${approver}\\.`, "u");
    const blocked = (value) => assert.throws(() => checkApproval(value), waiting);
    assert.deepEqual(checkApproval({ ...ctx, reviews: [vote(approver)] }), { approver, paths: 1 });
    blocked({ ...ctx, reviews: [] });
    blocked({ ...ctx, reviews: [vote(denied)] });
    // o voto da outra conta não encobre recusa nem retirada, em qualquer ordem
    for (const state of ["CHANGES_REQUESTED", "DISMISSED"]) {
      blocked({ ...ctx, reviews: [vote(approver), vote(approver, state), vote(denied)] });
      blocked({ ...ctx, reviews: [vote(denied), vote(approver), vote(approver, state)] });
    }
    const later = next(ctx, (cwd) => writeFileSync(join(cwd, "MISSION_LOCK.md"), author));
    blocked({ ...later, reviews: [vote(approver)] });
    ctx.git("reset", "-q", "--hard", base.headSha);
  }
});

const receipt = `## Checkpoint NEXO-HOF-PR-7-001
| Campo | Estado |
| --- | --- |
| Pedido e missão | NEXO-REQ-002 |
| Base e branch | base, branch e ${"a".repeat(40)} |
| Escopo | manifesto |
| Concluído | texto |
| Pendências | nenhuma |
| Trabalho local | nenhum |
| Próxima ação | revisar |
| Concorrência | um executor |
| Autoridade | Matheus |
| Reversão | reverter PR |`;
const head = "a".repeat(40);

test("aceita PR com recibo de Handoff preenchido", () => {
  assert.deepEqual(validateHandoff(receipt, 7, head), []);
  assert.deepEqual(validateHandoff(receipt.replaceAll("\n", "\r\n"), 7, head), []);
});

test("bloqueia PR sem recibo de Handoff, de outra PR ou com campo vazio", () => {
  const template = readFileSync(
    new URL("../.github/pull_request_template.md", import.meta.url),
    "utf8",
  );
  const missing = [
    undefined,
    null,
    "",
    "Handoff opcional",
    receipt.replace("PR-7", "PR-8"),
    `<!-- ${receipt} -->`,
    template,
  ];
  for (const body of missing) {
    const errors = validateHandoff(body, 7, head);
    assert.ok(errors.some((e) => e.startsWith("Handoff obrigatório ausente")));
  }
  const errors = validateHandoff(receipt.replace("| revisar |", "| |"), 7, head);
  assert.deepEqual(errors, ["Handoff sem o campo: Próxima ação"]);
});

test("bloqueia recibo de Handoff que não cita o commit atual", () => {
  const newer = "b".repeat(40);
  assert.deepEqual(validateHandoff(receipt, 7, newer), [
    `Handoff desatualizado: o recibo mais novo precisa citar o commit ${newer}.`,
  ]);
  const updated = receipt.replace("7-001", "7-002").replace(head, newer);
  assert.deepEqual(validateHandoff(`${updated}\n\n${receipt}`, 7, newer), []);
  assert.equal(validateHandoff(`${updated}\n\n${receipt}`, 7, head).length, 1);
});

test("qualquer regra, verificador ou rotina alterada depois da aprovação é listada", (t) => {
  const paths = [
    ".github/pull_request_template.md",
    ".github/workflows/ci.yml",
    ".github/workflows/governance.yml",
    "AGENTS.md",
    "ASSETS_LOCK.md",
    "CLAUDE.md",
    "GOVERNANCE_LOCK.md",
    "HANDOFF.md",
    "MISSION_LOCK.md",
    "PROVENANCE_LOCK.md",
    "docs/governanca-operacional.md",
    "scripts/check-governance.mjs",
    "scripts/check-governance.test.mjs",
    "scripts/check-request.mjs",
    "scripts/check-request.test.mjs",
  ];
  const ctx = { ...fixture(t), author: "agente" };
  const later = next(ctx, (cwd) => {
    for (const path of paths) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      writeFileSync(join(cwd, path), "mudado");
    }
  });
  try {
    checkApproval({ ...later, reviews: [approve(ctx)] });
    assert.fail("deveria bloquear");
  } catch (error) {
    const listed = error.message.split("\n").filter((line) => line.startsWith("- "));
    assert.deepEqual(
      listed,
      paths.map((path) => `- ${path}`),
    );
  }
});

test("bloqueia pedido sem o possível prejuízo", (t) => {
  const ctx = fixture(t, undefined, ({ downside, ...contract }) => contract);
  assert.throws(() => checkRequest(ctx), /Campo obrigatório ausente: downside/u);
});

test("bloqueia verificador renomeado depois da aprovação", (t) => {
  const start = fixture(t, (cwd) => {
    mkdirSync(join(cwd, "scripts"));
    writeFileSync(join(cwd, "scripts/check-request.mjs"), "verificador\n".repeat(20));
  });
  const ctx = { ...start, author: "agente" };
  const later = next(ctx, () => ctx.git("mv", "scripts/check-request.mjs", "scripts/outro.mjs"));
  assert.throws(
    () => checkApproval({ ...later, reviews: [approve(ctx)] }),
    /- scripts\/check-request\.mjs/u,
  );
});

test("bloqueia submódulo escondido por configuração do próprio repositório", (t) => {
  const ctx = fixture(t);
  writeFileSync(
    join(ctx.cwd, ".gitmodules"),
    '[submodule "x"]\n\tpath = vendor/x\n\turl = https://example.com/x\n\tignore = all\n',
  );
  widen(ctx.cwd, ".gitmodules");
  ctx.git("add", "-A");
  ctx.git("update-index", "--add", "--cacheinfo", `160000,${ctx.headSha},vendor/x`);
  ctx.git("commit", "-qm", "submódulo escondido");
  const headSha = ctx.git("rev-parse", "HEAD");
  assert.throws(() => checkRequest({ ...ctx, headSha }), /vendor\/x/u);
});

test("o recibo mais novo vale, mesmo com o antigo citando quem o substituiu", () => {
  const old = receipt.replace(/^(## .*7-001)/u, "$1 (substituído por NEXO-HOF-PR-7-002)");
  const newer = "b".repeat(40);
  const updated = receipt.replace("7-001", "7-002").replace(head, newer);
  assert.notEqual(old, receipt);
  assert.deepEqual(validateHandoff(`${old}\n\n${updated}`, 7, newer), []);
});

test("texto que só cita a marca de comentário não esconde o recibo", () => {
  assert.deepEqual(
    validateHandoff(`Exemplo: \`<!--\` abre comentário.\n\n${receipt}`, 7, head),
    [],
  );
});

test("bloqueia recibo escondido em comentário que não fecha", () => {
  const errors = validateHandoff(`texto\n<!-- \n${receipt}`, 7, head);
  assert.ok(errors.some((e) => e.startsWith("Handoff obrigatório ausente")));
});

/** Roda o verificador como o GitHub roda, com um servidor local no lugar da API. */
async function runCli(t, ctx, mode, { body, reviews = [] }) {
  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    assert.equal(url.pathname, "/repos/iaraaivendas/nexo-crm/pulls/7/reviews");
    const page = Number(url.searchParams.get("page"));
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(reviews.slice((page - 1) * 100, page * 100)));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const event = join(ctx.cwd, "..", `${ctx.headSha}-${mode || "pedido"}.json`);
  t.after(() => rmSync(event, { force: true }));
  writeFileSync(
    event,
    JSON.stringify({
      repository: { full_name: "iaraaivendas/nexo-crm" },
      pull_request: {
        number: 7,
        body,
        user: { login: "agente" },
        base: { ref: "main", sha: ctx.baseSha },
        head: { sha: ctx.headSha },
      },
    }),
  );
  const script = fileURLToPath(new URL("./check-request.mjs", import.meta.url));
  return promisify(execFile)(process.execPath, mode ? [script, mode] : [script], {
    cwd: ctx.cwd,
    env: {
      ...process.env,
      GITHUB_EVENT_PATH: event,
      GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
      GITHUB_TOKEN: "ficticio",
    },
  }).then(
    ({ stdout }) => ({ code: 0, output: stdout }),
    (error) => ({ code: error.code, output: error.stderr }),
  );
}

test("na linha de comando, a PR só passa com recibo de Handoff atual", async (t) => {
  const ctx = fixture(t);
  const valid = await runCli(t, ctx, "", { body: receipt.replace(head, ctx.headSha) });
  assert.deepEqual([valid.code, /Handoff conferidos/u.test(valid.output)], [0, true]);
  const missing = await runCli(t, ctx, "", { body: "sem recibo" });
  assert.deepEqual([missing.code, /Handoff obrigatório/u.test(missing.output)], [1, true]);
});

test("na linha de comando, lê todas as páginas de revisão e só passa com aprovação", async (t) => {
  const ctx = fixture(t);
  const comments = Array.from({ length: 100 }, () => approve(ctx, "", { state: "COMMENTED" }));
  const denied = await runCli(t, ctx, "aprovacao", { reviews: comments });
  assert.deepEqual([denied.code, /aguardando aprovação/u.test(denied.output)], [1, true]);
  const approved = await runCli(t, ctx, "aprovacao", { reviews: [...comments, approve(ctx)] });
  assert.deepEqual([approved.code, /Aprovado por/u.test(approved.output)], [0, true]);
});
