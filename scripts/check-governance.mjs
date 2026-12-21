import { createHash } from "node:crypto";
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

// Também têm links conferidos, embora não carreguem ID canônico.
const linkedOnly = ["README.md", "CLAUDE.md"];

// Conteúdo aprovado de cada política. Mudança legítima atualiza o texto e este registro juntos;
// este arquivo é protegido, então a troca passa pela aprovação exigida em check-request.mjs.
export const policyDigests = {
  "MISSION_LOCK.md": "524e08230511db93aed32753263e5e46c894f911958c1e06c4c64249fdab270d",
  "GOVERNANCE_LOCK.md": "0466258d8f8dae1a64877bab34a92aa4ae862705c64885dd2e5a0d3636314619",
  "HANDOFF.md": "7445bc8d50e659b51c057b5e1722071ae1738a99863687835f646a069a12173b",
  "AGENTS.md": "63d98721689539a5074fd96659fbe19dae4cf1a997e80a81f7f5b12eec97d05b",
  "CLAUDE.md": "d4c14e51906ca94ce4e08dad053b51094e63d2ec6f2eae77ebf9325db4201842",
  "docs/governanca-operacional.md":
    "6792f8163d5d97e8bdf5e0cb87c17eb149572bea4d0d442ba234f7ded34a3fb6",
};

const mandatoryHandoff = "O Handoff é obrigatório";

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

/** SHA-256 do texto, sem depender do fim de linha do computador. */
export function digest(content) {
  return createHash("sha256").update(content.replace(/\r\n/gu, "\n")).digest("hex");
}

function linkTargets(prose) {
  return [
    ...prose.matchAll(/\]\(\s*<?([^\s)>]+)>?(?:\s+[^)]*)?\)/gu),
    ...prose.matchAll(/^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)/gmu),
  ].map((match) => match[1].split("#")[0]);
}

export function validateDocuments(contents, pathExists, digests = policyDigests) {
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
  }
  for (const name of [...documents, ...linkedOnly]) {
    for (const target of linkTargets(visible[name] ?? visibleMarkdown(contents[name] ?? ""))) {
      if (!target || /^[a-z][a-z\d+.-]*:/iu.test(target)) continue;
      if (!pathExists(target, name)) errors.push(`Link ausente em ${name}: ${target}`);
    }
  }
  for (const [name, expected] of Object.entries(digests)) {
    const actual = digest(contents[name] ?? "");
    if (actual !== expected) {
      errors.push(`Política alterada sem registro: ${name} (sha256 atual: ${actual})`);
    }
  }
  for (const name of ["GOVERNANCE_LOCK.md", "HANDOFF.md", "AGENTS.md"]) {
    if (!(visible[name] ?? "").includes(mandatoryHandoff)) {
      errors.push(`Handoff precisa ser obrigatório: ${name}`);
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
    [...documents, ...linkedOnly]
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
