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
  "AGENTS.md": "6ebb506572f84a82a6705345c2213d2cea2d6c6ee9a62605015a41479f92bc18",
  "ASSETS_LOCK.md": "4293b6dabfb376d169d3625b4383463ae116cecfa07dbbd886bd7788f35db111",
  "CLAUDE.md": "6937be7ea414f3adbb35de775e3efe2c32b7d100ca2ef7837cc8a1e2713560a2",
  "GOVERNANCE_LOCK.md": "3c8e73a47ceee0abe61b541d95d117514ca2ba88e0a2262eedc25bfefd167e2f",
  "HANDOFF.md": "7445bc8d50e659b51c057b5e1722071ae1738a99863687835f646a069a12173b",
  "MISSION_LOCK.md": "864b32d421f93b5a64717fa76e862b270e166767bce9e5f6a166c1b4e2e82f90",
  "PROVENANCE_LOCK.md": "56b71d8010044b9eed9f199607eba6bf1a8db6fe864e657be06867d8e4d8092f",
  "docs/governanca-operacional.md":
    "6c882ffb967e8b585844d36451791a316d8cfac768d3b9009c228bf20e7ded23",
};

const mandatoryHandoff = "O Handoff é obrigatório";

// Diretrizes permanentes do Matheus: D01 a D20, uma linha completa cada, na tabela do AGENTS.md.
const guidelines = Array.from({ length: 20 }, (_, i) => `D${String(i + 1).padStart(2, "0")}`);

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

function linkTargets(markdown) {
  const prose = markdown.replace(/`[^`\n]*`/gu, "");
  return [
    ...prose.matchAll(/\]\(\s*<?([^\s)>]+)>?(?:\s+[^)]*)?\)/gu),
    ...prose.matchAll(/^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)/gmu),
    ...prose.matchAll(/<(?:a|img)\s[^>]*?(?:href|src)\s*=\s*["']([^"']+)["']/giu),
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
  const rows = (visible["AGENTS.md"] ?? "").split("\n");
  for (const id of guidelines) {
    const found = rows.filter((row) => row.startsWith(`| ${id} |`));
    const cells = found[0]?.split("|").slice(2, 4) ?? [];
    if (found.length !== 1 || cells.length !== 2 || !cells.every((cell) => cell.trim())) {
      errors.push(`Diretriz permanente ausente, repetida ou incompleta: ${id}`);
    }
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
      // no GitHub, link que começa com "/" parte da raiz do repositório
      const base = target.startsWith("/") ? "." : dirname(name);
      const path = resolve(root, base, `./${decodeURIComponent(target)}`);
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
