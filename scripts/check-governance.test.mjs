import assert from "node:assert/strict";
import test from "node:test";
import { documents, validateDocuments } from "./check-governance.mjs";

function fixture() {
  const contents = Object.fromEntries(
    documents.map((name, index) => [name, `<!-- id: NEXO-DOC-${index + 1} -->\n# ${name}`]),
  );
  contents["INDEX.md"] += documents.map((name) => `\n[${name}](${name})`).join("");
  return contents;
}

test("aceita documentos com IDs únicos e links válidos", () => {
  assert.deepEqual(validateDocuments(fixture(), () => true), []);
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
