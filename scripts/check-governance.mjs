import { existsSync, lstatSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const documentIds = {
  "MISSION_LOCK.md": "NEXO-MIS-001",
  "ASSETS_LOCK.md": "NEXO-AST-001",
  "AGENTS.md": "NEXO-INS-001",
  "PROVENANCE_LOCK.md": "NEXO-PRV-001",
  "GOVERNANCE_LOCK.md": "NEXO-GOV-001",
  "INDEX.md": "NEXO-IDX-001",
  "HANDOFF.md": "NEXO-HOF-001",
  "docs/governanca-operacional.md": "NEXO-OPS-001",
};
export const documents = Object.keys(documentIds);

const sections = {
  "MISSION_LOCK.md": ["Missão", "Escopo de referência", "Limites", "Registro por pedido"],
  "GOVERNANCE_LOCK.md": ["Pedido = PR", "Limites de autoridade", "Gates", "Handoff"],
  "PROVENANCE_LOCK.md": ["Base documentada", "Evidência por entrega"],
  "INDEX.md": ["Componentes presentes na base", "Documentos", "Execução e entregas"],
  "HANDOFF.md": ["Antes de interromper", "Recibo de continuidade", "Retomar o trabalho", "Aceite"],
  "docs/governanca-operacional.md": [
    "Ativação pelo Matheus",
    "Deploy atual e limites",
    "Prova para liberar",
  ],
};

const requiredAssets = {
  "NEXO-AST-002": "apps/web",
  "NEXO-AST-003": "apps/api",
  "NEXO-AST-004": "apps/worker",
  "NEXO-AST-005": "packages/db",
  "NEXO-AST-006": "packages/shared",
  "NEXO-AST-007": "packages/evolution",
  "NEXO-AST-008": "packages/google",
  "NEXO-AST-009": "packages/storage",
  "NEXO-AST-010": "Dockerfile",
  "NEXO-AST-011": "docker-compose.prod.yml",
  "NEXO-AST-012": "pnpm-lock.yaml",
  "NEXO-AST-013": "scripts/check-governance.mjs",
  "NEXO-AST-014": "scripts/check-request.mjs",
  "NEXO-AST-015": ".github/workflows/governance.yml",
  "NEXO-AST-016": "governance/requests",
};

function visibleMarkdown(content) {
  let fence = null;
  return content
    .split(/\r?\n/u)
    .filter((line) => {
      const marker = line.match(/^ {0,3}(`{3,}|~{3,})/u)?.[1];
      if (marker && !fence) {
        fence = marker;
        return false;
      }
      if (fence && marker?.[0] === fence[0] && marker.length >= fence.length) {
        fence = null;
        return false;
      }
      return !fence;
    })
    .join("\n")
    .replace(/<!--[\s\S]*?-->/gu, "");
}

export function validateDocuments(contents, pathExists) {
  const errors = [];
  const ids = new Set();
  const visible = {};
  for (const name of documents) {
    const content = contents[name];
    if (typeof content !== "string") {
      errors.push(`Documento ausente: ${name}`);
      continue;
    }
    const id = content.match(/^<!-- id: (NEXO-[A-Z]+-\d+) -->/u)?.[1];
    if (id !== documentIds[name]) errors.push(`ID canônico incorreto: ${name}`);
    if (id && ids.has(id)) errors.push(`ID duplicado: ${id}`);
    if (id) ids.add(id);
    const prose = visibleMarkdown(content);
    visible[name] = prose;
    for (const section of sections[name] ?? []) {
      const lines = prose.split("\n");
      const start = lines.indexOf(`## ${section}`);
      const after = lines.slice(start + 1);
      const next = after.findIndex((line) => /^#{1,2} /u.test(line));
      const body = after
        .slice(0, next < 0 ? undefined : next)
        .join("\n")
        .trim();
      if (start < 0 || !body) {
        errors.push(`Seção ausente ou vazia: ${name} / ${section}`);
      }
    }
    for (const match of prose.matchAll(/\]\(([^\s)]+)\)/gu)) {
      const target = match[1].split("#")[0];
      if (!target || /^[a-z][a-z\d+.-]*:/iu.test(target)) continue;
      if (!pathExists(target, name)) errors.push(`Link ausente em ${name}: ${target}`);
    }
  }
  const assets = new Map();
  for (const match of (visible["ASSETS_LOCK.md"] ?? "").matchAll(
    /^\|\s*(NEXO-AST-\d+)\s*\|\s*\[[^\]]+\]\(([^)]+)\)/gmu,
  )) {
    const [, id, target] = match;
    if (ids.has(id)) errors.push(`ID duplicado: ${id}`);
    ids.add(id);
    assets.set(id, target);
  }
  for (const [id, target] of Object.entries(requiredAssets)) {
    if (assets.get(id) !== target) errors.push(`Ativo canônico alterado ou ausente: ${id}`);
  }
  for (const name of ["README.md", "AGENTS.md"]) {
    const prose = visibleMarkdown(contents[name] ?? "");
    if (!prose.includes("](HANDOFF.md)")) errors.push(`Handoff sem referência: ${name}`);
  }
  const index = visible["INDEX.md"] ?? "";
  for (const name of documents.filter((name) => name !== "INDEX.md")) {
    if (!index.includes(`](${name})`)) errors.push(`Índice sem referência: ${name}`);
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const contents = Object.fromEntries(
    [...documents, "README.md"]
      .filter((name) => existsSync(resolve(root, name)) && lstatSync(resolve(root, name)).isFile())
      .map((name) => [name, readFileSync(resolve(root, name), "utf8")]),
  );
  const errors = validateDocuments(contents, (target, name) => {
    try {
      const path = resolve(root, dirname(name), decodeURIComponent(target));
      const rel = relative(root, path);
      return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) && existsSync(path);
    } catch {
      return false;
    }
  });
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else {
    console.log("Documentos de governança válidos.");
  }
}
