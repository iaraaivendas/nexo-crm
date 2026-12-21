import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const prefix = "governance/requests/";
const requestFile = /^governance\/requests\/NEXO-REQ-[0-9]{3,}\.json$/u;
const shaPattern = /^[0-9a-f]{40}$/u;
const repository = "iaraaivendas/nexo-crm";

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
  for (const key of ["source", "objective", "benefit", "rollback"]) {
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
  const raw = git(["diff", "--name-status", "-z", "--no-renames", baseSha, headSha, "--"], cwd);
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    // biome-ignore lint/suspicious/noUndeclaredEnvVars: standalone GitHub Actions step, not a cached Turbo task.
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
    const pr = event.pull_request;
    if (!pr || event.repository?.full_name !== repository || pr.base.ref !== "main") {
      throw new Error("Evento ou destino de PR incompatível.");
    }
    const result = checkRequest({
      baseSha: pr.base.sha,
      headSha: pr.head.sha,
      prNumber: pr.number,
    });
    console.log(`Pedido ${result.id}: ${result.paths} caminhos conferidos.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
