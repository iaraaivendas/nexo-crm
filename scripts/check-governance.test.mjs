import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { documents, validateDocuments } from "./check-governance.mjs";

function fixture() {
  return Object.fromEntries(
    [...documents, "README.md"].map((name) => [
      name,
      readFileSync(new URL(`../${name}`, import.meta.url), "utf8"),
    ]),
  );
}

test("aceita os documentos com IDs, ativos e referências válidos", () => {
  const errors = validateDocuments(fixture(), () => true);
  assert.deepEqual(errors, []);
});

test("detecta documento ausente e ID repetido", () => {
  const contents = fixture();
  delete contents["AGENTS.md"];
  contents["ASSETS_LOCK.md"] = contents["MISSION_LOCK.md"];
  const errors = validateDocuments(contents, () => true);
  assert.ok(errors.some((error) => error.includes("Documento ausente")));
  assert.ok(errors.some((error) => error.includes("ID duplicado")));
});

test("detecta links quebrados e referências ausentes no índice", () => {
  const contents = fixture();
  contents["AGENTS.md"] += "\n[arquivo](inexistente.md)";
  contents["INDEX.md"] = "<!-- id: NEXO-IDX-001 -->";
  const errors = validateDocuments(contents, (target) => target !== "inexistente.md");
  assert.ok(errors.some((error) => error.includes("Link ausente")));
  assert.ok(errors.some((error) => error.includes("Índice sem referência")));
});

test("bloqueia troca arbitrária do ID canônico", () => {
  const contents = fixture();
  contents["MISSION_LOCK.md"] = contents["MISSION_LOCK.md"].replace(
    "NEXO-MIS-001",
    "NEXO-OTHER-999",
  );
  assert.ok(validateDocuments(contents, () => true).some((e) => e.includes("ID canônico")));
});

test("bloqueia duplicação de ID de ativo", () => {
  const contents = fixture();
  contents["ASSETS_LOCK.md"] = contents["ASSETS_LOCK.md"].replace("NEXO-AST-003", "NEXO-AST-002");
  assert.ok(validateDocuments(contents, () => true).some((e) => e.includes("ID duplicado")));
});

test("links escondidos em bloco de código não satisfazem o índice", () => {
  const contents = fixture();
  contents["INDEX.md"] = `<!-- id: NEXO-IDX-001 -->\n\`\`\`md\n${contents["INDEX.md"]}\n\`\`\``;
  assert.ok(
    validateDocuments(contents, () => true).some((e) => e.includes("Índice sem referência")),
  );
});

test("bloqueia Mission Lock sem texto de missão", () => {
  const contents = fixture();
  contents["MISSION_LOCK.md"] = "<!-- id: NEXO-MIS-001 -->\n# Mission Lock";
  assert.ok(validateDocuments(contents, () => true).some((e) => e.includes("Seção ausente")));
});

test("bloqueia Handoff sem procedimento de retomada", () => {
  const contents = fixture();
  contents["HANDOFF.md"] = contents["HANDOFF.md"].replace("## Retomar o trabalho", "## Outro");
  const errors = validateDocuments(contents, () => true);
  assert.ok(errors.some((error) => error.includes("HANDOFF.md / Retomar o trabalho")));
});

test("bloqueia Handoff perdido ou ID alterado", () => {
  const contents = fixture();
  contents["HANDOFF.md"] = contents["HANDOFF.md"].replace("NEXO-HOF-001", "NEXO-HOF-999");
  assert.ok(validateDocuments(contents, () => true).some((e) => e.includes("ID canônico")));
  delete contents["HANDOFF.md"];
  assert.ok(validateDocuments(contents, () => true).some((e) => e.includes("Documento ausente")));
});

test("bloqueia Handoff sem referência no README", () => {
  const contents = fixture();
  contents["README.md"] = contents["README.md"].replaceAll("](HANDOFF.md)", "](OUTRO.md)");
  const errors = validateDocuments(contents, () => true);
  assert.ok(errors.some((error) => error.includes("Handoff sem referência: README.md")));
});
