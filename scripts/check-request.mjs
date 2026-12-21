import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const prefix = "governance/requests/";
const requestFile = /^governance\/requests\/NEXO-REQ-[0-9]{3,}\.json$/u;
const shaPattern = /^[0-9a-f]{40}$/u;
const diff = ["diff", "-z", "--no-renames", "--ignore-submodules=none"];
const repository = "iaraaivendas/nexo-crm";

// Só o Matheus aprova escopo e política, em toda PR (GOVERNANCE_LOCK.md). Decisão dele em 21/12/2026.
const approvers = ["iaraaivendas"];

// Regras, verificadores e rotinas: qualquer mudança neles exige aprovação do conteúdo exato.
const guardedPrefixes = [prefix, ".github/", "scripts/check-"];
const guardedFiles = [
  "AGENTS.md",
  "ASSETS_LOCK.md",
  "CLAUDE.md",
  "GOVERNANCE_LOCK.md",
  "HANDOFF.md",
  "MISSION_LOCK.md",
  "PROVENANCE_LOCK.md",
  "docs/governanca-operacional.md",
];

// Os mesmos campos da tabela "Recibo de continuidade" do HANDOFF.md.
const receiptFields = [
  "Pedido e missão",
  "Base e branch",
  "Escopo",
  "Concluído",
  "Pendências",
  "Trabalho local",
  "Próxima ação",
  "Concorrência",
  "Autoridade",
  "Reversão",
];

function git(args, cwd) {
  return execFileSync("git", ["--literal-pathspecs", ...args], {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function validPath(path) {
  return (
    typeof path === "string" &&
    path.length > 0 &&
    !path.includes("\\") &&
    [...path].every((character) => {
      const code = character.codePointAt(0);
      return code >= 32 && code !== 127;
    }) &&
    path.split("/").every((part) => part && part !== "." && part !== "..")
  );
}

function meaningful(value) {
  return typeof value === "string" && value.trim().length > 0;
}

export function validateRequest(contract, context, paths, manifestPath) {
  const errors = [];
  if (!contract || typeof contract !== "object" || Array.isArray(contract)) {
    return ["Contrato do pedido inválido."];
  }
  const { request_id: id, mission_id: mission, pr_number: pr, base_sha: base } = contract;
  if (!/^NEXO-REQ-[0-9]{3,}$/u.test(id ?? "") || manifestPath !== `${prefix}${id}.json`) {
    errors.push("ID do pedido incompatível com o caminho.");
  }
  if (mission !== "NEXO-MIS-001" || contract.repository !== repository) {
    errors.push("Missão ou repositório incorreto.");
  }
  if (!Number.isSafeInteger(pr) || pr <= 0 || pr !== context.prNumber) {
    errors.push("Número da PR incompatível com o evento.");
  }
  if (base !== context.baseSha || !shaPattern.test(base ?? "")) {
    errors.push("Base divergente. Atualize a branch e revalide o pedido.");
  }
  for (const key of ["source", "objective", "benefit", "downside", "rollback"]) {
    if (!meaningful(contract[key])) errors.push(`Campo obrigatório ausente: ${key}`);
  }
  if (!["R0", "R1", "R2", "R3"].includes(contract.risk)) errors.push("Risco inválido.");
  for (const key of ["acceptance", "exclusions"]) {
    const values = contract[key];
    if (!Array.isArray(values) || !values.length || !values.every(meaningful)) {
      errors.push(`Lista obrigatória inválida: ${key}`);
    }
  }
  const allowed = contract.allowed_paths;
  if (!Array.isArray(allowed) || !allowed.length || !allowed.every(validPath)) {
    return [...errors, "Lista de caminhos exatos inválida."];
  }
  const unique = new Set(allowed);
  if (unique.size !== allowed.length) errors.push("Caminho duplicado.");
  for (const path of paths) {
    if (!unique.has(path)) errors.push(`Fora do escopo: ${path}`);
  }
  for (const path of allowed) {
    if (!paths.includes(path)) errors.push(`Caminho autorizado sem alteração: ${path}`);
  }
  return errors;
}

export function checkRequest({ cwd = process.cwd(), baseSha, headSha, prNumber }) {
  if (!shaPattern.test(baseSha ?? "") || !shaPattern.test(headSha ?? "")) {
    throw new Error("SHAs inválidos ou ausentes.");
  }
  if (!Number.isSafeInteger(prNumber) || prNumber <= 0) throw new Error("PR inválida.");
  try {
    git(["merge-base", "--is-ancestor", baseSha, headSha], cwd);
  } catch {
    throw new Error("Base atual não é ancestral do head. Atualize a branch e revalide.");
  }
  // --no-renames trata renomeações como adição e remoção. -z preserva nomes incomuns.
  // --ignore-submodules=none impede que o .gitmodules da própria PR esconda um submódulo.
  const raw = git([...diff, "--name-status", baseSha, headSha, "--"], cwd);
  const tokens = raw.split("\0");
  if (tokens.pop() !== "") throw new Error("Diff inválido.");
  const changes = [];
  for (let index = 0; index < tokens.length; index += 2) {
    const [status, path] = tokens.slice(index, index + 2);
    if (!["A", "M", "D", "T"].includes(status) || !validPath(path)) {
      throw new Error("Mudança inválida ou caminho desconhecido.");
    }
    const filename = path.split("/").at(-1).toLowerCase();
    if (
      filename.startsWith(".env") &&
      ![".env.example", ".env.development.example"].includes(filename)
    ) {
      throw new Error(`Arquivo de ambiente privado proibido: ${path}`);
    }
    if (status !== "D") {
      const entry = git(["ls-tree", headSha, "--", path], cwd);
      if (!/^100(?:644|755) blob /u.test(entry)) {
        throw new Error(`Arquivo não regular ou submódulo: ${path}`);
      }
    }
    changes.push({ status, path });
  }
  const records = changes.filter(({ path }) => path.startsWith(prefix));
  if (records.length !== 1 || records[0].status !== "A" || !requestFile.test(records[0].path)) {
    throw new Error("Cada PR deve adicionar exatamente um registro novo de pedido.");
  }
  const manifestPath = records[0].path;
  const entry = git(["ls-tree", headSha, "--", manifestPath], cwd);
  if (!entry.startsWith("100644 blob ")) throw new Error("Registro deve ser arquivo regular.");
  const contract = JSON.parse(git(["show", `${headSha}:${manifestPath}`], cwd));
  const errors = validateRequest(
    contract,
    { baseSha, prNumber },
    changes.map(({ path }) => path),
    manifestPath,
  );
  if (errors.length) throw new Error(errors.join("\n"));
  return { id: contract.request_id, paths: changes.length };
}

function guardedChanges(from, to, cwd) {
  return git([...diff, "--name-only", from, to, "--"], cwd)
    .split("\0")
    .filter(
      (path) =>
        guardedFiles.includes(path) || guardedPrefixes.some((start) => path.startsWith(start)),
    );
}

function belongsTo(commit, headSha, cwd) {
  try {
    git(["merge-base", "--is-ancestor", commit, headSha], cwd);
    return true;
  } catch {
    return false;
  }
}

/**
 * O manifesto e os arquivos protegidos só valem com o conteúdo que uma conta autorizada aprovou.
 * Commits seguintes dentro do escopo não derrubam a aprovação; ampliar escopo ou mudar regra, sim.
 */
export function checkApproval({ cwd = process.cwd(), baseSha, headSha, author, reviews }) {
  const latest = new Map();
  for (const review of reviews) {
    // Comentário não muda o voto da conta; aprovação retirada ou pedido de mudança, sim.
    if (["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(review.state)) {
      latest.set(review.user?.login, review);
    }
  }
  let changed = guardedChanges(baseSha, headSha, cwd);
  const total = changed.length;
  for (const approver of approvers.filter((login) => login !== author)) {
    const review = latest.get(approver);
    if (review?.state !== "APPROVED" || !shaPattern.test(review.commit_id ?? "")) continue;
    if (!belongsTo(review.commit_id, headSha, cwd)) continue;
    changed = guardedChanges(review.commit_id, headSha, cwd);
    if (!changed.length) return { approver, paths: total };
  }
  const who = approvers.filter((login) => login !== author).join(", ");
  throw new Error(
    [
      `Escopo e regras aguardando aprovação de: ${who || "iaraaivendas, que o GitHub impede de aprovar a PR da própria conta; abra a PR por outra conta"}.`,
      "Sem aprovação válida para o conteúdo atual de:",
      ...changed.map((path) => `- ${path}`),
    ].join("\n"),
  );
}

export function validateHandoff(body, prNumber, headSha) {
  // Comentário sem fim só esconde o resto quando abre a linha, como no GitHub.
  const text = (body ?? "")
    .replace(/\r\n/gu, "\n")
    .replace(/<!--[\s\S]*?-->/gu, "")
    .replace(/^ {0,3}<!--[\s\S]*/mu, "");
  const id = `NEXO-HOF-PR-${prNumber}`;
  const headings = [...text.matchAll(new RegExp(`^#{2,6} .*?\\b${id}-(\\d{3,})\\b.*$`, "gmu"))];
  if (!headings.length) {
    return [`Handoff obrigatório ausente: registre na descrição da PR o recibo ${id}-<sequência>.`];
  }
  const newest = headings.reduce((a, b) => (Number(b[1]) > Number(a[1]) ? b : a));
  const rest = text.slice(newest.index + newest[0].length);
  const end = rest.search(/^#{1,6} /mu);
  const receipt = end < 0 ? rest : rest.slice(0, end);
  const rows = new Map(
    [...receipt.matchAll(/^\|([^|\n]*)\|(.*)\|[ \t]*$/gmu)].map(([, field, value]) => [
      field.trim(),
      value.trim(),
    ]),
  );
  const errors = receiptFields
    .filter((field) => !rows.get(field))
    .map((field) => `Handoff sem o campo: ${field}`);
  if (!receipt.includes(headSha)) {
    errors.push(`Handoff desatualizado: o recibo mais novo precisa citar o commit ${headSha}.`);
  }
  return errors;
}

async function fetchReviews(prNumber) {
  const reviews = [];
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: standalone GitHub Actions step, not a cached Turbo task.
  const api = process.env.GITHUB_API_URL ?? "https://api.github.com";
  for (let page = 1; ; page += 1) {
    const url = `${api}/repos/${repository}/pulls/${prNumber}/reviews?per_page=100&page=${page}`;
    const response = await fetch(url, {
      headers: {
        accept: "application/vnd.github+json",
        // biome-ignore lint/suspicious/noUndeclaredEnvVars: standalone GitHub Actions step, not a cached Turbo task.
        authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      },
    });
    if (!response.ok) throw new Error(`GitHub não informou as revisões (${response.status}).`);
    const batch = await response.json();
    reviews.push(...batch);
    if (batch.length < 100) return reviews;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    // biome-ignore lint/suspicious/noUndeclaredEnvVars: standalone GitHub Actions step, not a cached Turbo task.
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
    const pr = event.pull_request;
    if (!pr || event.repository?.full_name !== repository || pr.base.ref !== "main") {
      throw new Error("Evento ou destino de PR incompatível.");
    }
    const context = { baseSha: pr.base.sha, headSha: pr.head.sha, prNumber: pr.number };
    if (process.argv[2] === "aprovacao") {
      const reviews = await fetchReviews(pr.number);
      const result = checkApproval({ ...context, author: pr.user.login, reviews });
      console.log(`Aprovado por ${result.approver}: ${result.paths} arquivos protegidos.`);
    } else {
      const result = checkRequest(context);
      const errors = validateHandoff(pr.body, pr.number, pr.head.sha);
      if (errors.length) throw new Error(errors.join("\n"));
      console.log(`Pedido ${result.id}: ${result.paths} caminhos e Handoff conferidos.`);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
