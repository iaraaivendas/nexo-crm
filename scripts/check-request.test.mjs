import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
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
