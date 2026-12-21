import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const documents = [
  "MISSION_LOCK.md",
  "ASSETS_LOCK.md",
  "AGENTS.md",
  "PROVENANCE_LOCK.md",
  "GOVERNANCE_LOCK.md",
  "INDEX.md",
];

export function validateDocuments(contents, pathExists) {
  const errors = [];
  const ids = new Map();
  for (const name of documents) {
    const content = contents[name];
    if (typeof content !== "string") {
      errors.push(`Documento ausente: ${name}`);
      continue;
    }
    const id = content.match(/^<!-- id: (NEXO-[A-Z]+-\d+) -->/u)?.[1];
    if (!id) errors.push(`ID ausente ou inválido: ${name}`);
    else if (ids.has(id)) errors.push(`ID duplicado: ${id} em ${name} e ${ids.get(id)}`);
    else ids.set(id, name);
    for (const match of content.matchAll(/\]\(([^\s)]+)\)/gu)) {
      const target = match[1].split("#")[0];
      if (!target || /^[a-z][a-z\d+.-]*:/iu.test(target)) continue;
      if (!pathExists(target, name)) errors.push(`Link ausente em ${name}: ${target}`);
    }
  }
  const index = contents["INDEX.md"] ?? "";
  for (const name of documents.filter((name) => name !== "INDEX.md")) {
    if (!index.includes(`](${name})`)) {
      errors.push(`Índice sem referência: ${name}`);
    }
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const contents = Object.fromEntries(
    documents.filter((name) => existsSync(resolve(root, name)))
      .map((name) => [name, readFileSync(resolve(root, name), "utf8")]),
  );
  const errors = validateDocuments(contents, (target, name) => {
    const path = resolve(root, dirname(name), decodeURIComponent(target));
    const rel = relative(root, path);
    return rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel) && existsSync(path);
  });
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else {
    console.log("Documentos de governança válidos.");
  }
}
