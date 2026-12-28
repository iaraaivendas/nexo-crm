/**
 * Roteador do modo mock (`VITE_MOCKS=1`): responde às mesmas rotas da API do Nexo
 * com um banco em memória. Fica fora do build de produção (import dinâmico em `lib/api.ts`).
 * Contratos: `src/mocks/CONTRATOS.md`.
 */
import {
  INSTANCE_NAME_PATTERN,
  type LimitKey,
  normalizePhone,
  PLAN_LIMITS,
  type Plan,
  parseCsvTable,
  parseWhatsappExport,
  requiredPlanFor,
  splitTags,
} from "@nexo/shared";
import type { AppointmentInput, AppointmentStatus, TimeRange } from "../features/agenda/types.ts";
import type { MemberRole } from "../features/auth/types.ts";
import type { ConnectionProvider } from "../features/connections/types.ts";
import type { DealFields } from "../features/deals/types.ts";
import type { StageInput } from "../features/pipelines/types.ts";
import { computeDashboard } from "./dashboard.ts";
import type { Db, DbMessage, DbOrg, DbPipeline, DbTimeline, DbUser } from "./db-types.ts";
import { fakeQr } from "./media.ts";
import { startSimulation } from "./realtime.ts";
import { DAY, localWeekday, MIN, MOCK_BACKUP_CODES, MOCK_TOTP_CODE, TZ_OFFSET } from "./seed.ts";
import {
  activeOrgId,
  getDb,
  newId,
  publish,
  sessionUserId,
  setActiveOrg,
  setSession,
} from "./state.ts";
import {
  agentReady,
  limitsOf,
  mainDeal,
  readOnlyConnectionIds,
  readOnlyPipelineIds,
  timelineOf,
  toAgent,
  toAppointment,
  toConnection,
  toContactDetail,
  toContactSummary,
  toConversationSummary,
  toDeal,
  toMember,
  toMessage,
  toOrgSummary,
  toPipeline,
  userName,
  userRef,
} from "./views.ts";

type Auth = "none" | "user" | "org" | "admin" | "superadmin";
type Ctx = {
  db: Db;
  params: Record<string, string>;
  query: URLSearchParams;
  body: Record<string, unknown>;
  form: FormData | null;
  user: DbUser;
  org: DbOrg;
  role: MemberRole;
};
type Result = { status: number; body?: unknown };
type Handler = (ctx: Ctx) => Result;

const ok = (body: unknown): Result => ({ status: 200, body });
const created = (body: unknown): Result => ({ status: 201, body });
const noContent = (): Result => ({ status: 204 });
const fail = (status: number, body: unknown): Result => ({ status, body });
const notFound = () => fail(404, { error: "not_found" });
const invalid = (path: string, message: string) =>
  fail(422, { error: "validation", issues: [{ path: [path], message }] });
const planLimit = (limit: LimitKey, needed: number | true): Result =>
  fail(403, {
    error: "plan_limit",
    limit,
    requiredPlan: requiredPlanFor(limit, needed) ?? "premium",
  });

const nowIso = () => new Date().toISOString();
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/**
 * Quem edita cards e contatos (mesma regra da API, apps/api/src/deals/permissions.ts): dono e
 * gestor (admin) e superadmin editam tudo; o vendedor (usuario) só o card em que é o responsável
 * e, no card sem responsável, só se atribui. O contato segue o card mais recente dele.
 */
const DEAL_FORBIDDEN = {
  error: "deal_forbidden",
  message: "Só o responsável, o gestor ou o dono editam este card.",
};
const CONTACT_FORBIDDEN = {
  error: "contact_forbidden",
  message: "Só o responsável pelo card, o gestor ou o dono editam este contato.",
};
const editsAll = (user: DbUser, role: MemberRole) => role === "admin" || user.role === "superadmin";
function canEditDeal(
  user: DbUser,
  role: MemberRole,
  deal: { assignedTo: string | null },
  body: Record<string, unknown>,
): boolean {
  if (editsAll(user, role)) return true;
  if (deal.assignedTo) return deal.assignedTo === user.id;
  const keys = Object.keys(body).filter((k) => body[k] !== undefined);
  return keys.length === 1 && keys[0] === "assignedTo" && body.assignedTo === user.id;
}

/* ── Tabela de rotas ─────────────────────────────────────────────────── */

const routes: [method: string, pattern: string, auth: Auth, handler: Handler][] = [];
const on = (method: string, pattern: string, auth: Auth, handler: Handler) => {
  routes.push([method, pattern, auth, handler]);
};

function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split("/");
  const s = path.split("/");
  if (p.length !== s.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    const seg = p[i] as string;
    const val = s[i] as string;
    if (seg.startsWith(":")) params[seg.slice(1)] = decodeURIComponent(val);
    else if (seg !== val) return null;
  }
  return params;
}

/* ── Sessão ───────────────────────────────────────────────────────────── */

function currentUser(db: Db): DbUser | null {
  const id = sessionUserId();
  return id ? (db.users.find((u) => u.id === id) ?? null) : null;
}

function currentOrg(db: Db, user: DbUser): { org: DbOrg; role: MemberRole } | null {
  if (user.role === "superadmin") {
    // como na API: sem o app autenticador, o superadmin não entra em organização
    const org = user.twoFactorEnabled ? db.orgs.find((o) => o.id === activeOrgId()) : undefined;
    return org ? { org, role: "admin" } : null;
  }
  const m = db.members.find((x) => x.userId === user.id && x.active);
  const org = m ? db.orgs.find((o) => o.id === m.orgId) : undefined;
  return m && org ? { org, role: m.role } : null;
}

/* ── Auth (Better Auth) ───────────────────────────────────────────────── */

/** Quem acertou a senha e falta o código (no Better Auth, um cookie de 10 minutos). */
let pendingTwoFactorUserId: string | null = null;
const usedBackupCodes = new Set<string>();

on("POST", "/api/auth/sign-in/email", "none", ({ db, body }) => {
  const email = str(body.email)?.trim().toLowerCase();
  const user = db.users.find((u) => u.email === email);
  const member = user ? db.members.find((m) => m.userId === user.id) : undefined;
  if (
    !user ||
    user.password !== body.password ||
    (member && !member.active && user.role !== "superadmin")
  ) {
    return fail(401, { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" });
  }
  if (user.twoFactorEnabled) {
    // como no Better Auth: sem sessão até o código do app
    setSession(null);
    pendingTwoFactorUserId = user.id;
    return ok({ twoFactorRedirect: true, twoFactorMethods: ["totp"] });
  }
  setSession(user.id);
  return ok({
    redirect: false,
    token: "mock",
    user: { id: user.id, name: user.name, email: user.email },
  });
});

/* ── Segundo fator (app autenticador) ─────────────────────────────────── */

/** Usuário do passo do código: o da sessão (cadastro) ou o do login pendente. */
function twoFactorUser(db: Db): DbUser | null {
  return currentUser(db) ?? db.users.find((u) => u.id === pendingTwoFactorUserId) ?? null;
}

function finishTwoFactor(user: DbUser) {
  user.twoFactorEnabled = true;
  pendingTwoFactorUserId = null;
  setSession(user.id);
  return ok({ token: "mock", user: { id: user.id, name: user.name, email: user.email } });
}

const noTwoFactorChallenge = () =>
  fail(401, { code: "INVALID_TWO_FACTOR_COOKIE", message: "Invalid two factor cookie" });

on("POST", "/api/auth/two-factor/enable", "user", ({ user, body }) => {
  if (user.password !== body.password)
    return fail(400, { code: "INVALID_PASSWORD", message: "Invalid password" });
  return ok({
    method: "totp",
    totpURI: `otpauth://totp/Nexo%20CRM:${encodeURIComponent(user.email)}?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Nexo%20CRM&digits=6&period=30`,
    backupCodes: MOCK_BACKUP_CODES,
  });
});

on("POST", "/api/auth/two-factor/verify-totp", "none", ({ db, body }) => {
  const user = twoFactorUser(db);
  if (!user) return noTwoFactorChallenge();
  if (body.code !== MOCK_TOTP_CODE)
    return fail(401, { code: "INVALID_CODE", message: "Invalid code" });
  return finishTwoFactor(user);
});

on("POST", "/api/auth/two-factor/verify-backup-code", "none", ({ db, body }) => {
  const user = twoFactorUser(db);
  if (!user) return noTwoFactorChallenge();
  const code = str(body.code) ?? "";
  if (!MOCK_BACKUP_CODES.includes(code) || usedBackupCodes.has(code))
    return fail(401, { code: "INVALID_BACKUP_CODE", message: "Invalid backup code" });
  usedBackupCodes.add(code);
  return finishTwoFactor(user);
});

on("POST", "/api/auth/sign-up/email", "none", ({ db, body }) => {
  const email = str(body.email)?.trim().toLowerCase() ?? "";
  const name = str(body.name)?.trim() ?? "";
  const password = str(body.password) ?? "";
  if (!email || !name) return fail(400, { code: "VALIDATION_ERROR", message: "Missing fields" });
  if (password.length < 8)
    return fail(400, { code: "PASSWORD_TOO_SHORT", message: "Password too short" });
  if (db.users.some((u) => u.email === email))
    return fail(422, {
      code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
      message: "User already exists. Use another email.",
    });
  const user: DbUser = { id: newId("u"), name, email, password, role: "user" };
  db.users.push(user);
  setSession(user.id);
  return ok({ token: "mock", user: { id: user.id, name, email } });
});

on("POST", "/api/auth/sign-out", "none", () => {
  setSession(null);
  return ok({ success: true });
});

on("POST", "/api/auth/request-password-reset", "none", () => ok({ status: true }));

on("POST", "/api/auth/reset-password", "none", ({ body }) => {
  if (body.token === "expirado")
    return fail(400, { code: "INVALID_TOKEN", message: "Invalid token" });
  if ((str(body.newPassword) ?? "").length < 8)
    return fail(400, { code: "PASSWORD_TOO_SHORT", message: "Password too short" });
  return ok({ status: true });
});

on("GET", "/api/invitations/:id", "none", ({ db, params }) => {
  const inv = db.invitations.find((i) => i.id === params.id);
  if (!inv) return notFound();
  const org = db.orgs.find((o) => o.id === inv.orgId);
  return ok({
    id: inv.id,
    email: inv.email,
    organizationName: org?.name ?? "",
    role: inv.role,
    status:
      new Date(inv.expiresAt).getTime() < Date.now() && inv.status === "pending"
        ? "canceled"
        : inv.status,
    expiresAt: inv.expiresAt,
  });
});

on("POST", "/api/auth/organization/accept-invitation", "user", ({ db, body, user }) => {
  const inv = db.invitations.find((i) => i.id === body.invitationId);
  if (inv?.status !== "pending")
    return fail(400, { code: "INVITATION_NOT_FOUND", message: "Invitation not found" });
  if (inv.email !== user.email)
    return fail(403, {
      code: "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION",
      message: "Not the recipient",
    });
  inv.status = "accepted";
  const member = {
    id: newId("m"),
    orgId: inv.orgId,
    userId: user.id,
    role: inv.role,
    active: true,
    createdAt: nowIso(),
  };
  db.members.push(member);
  return ok({
    invitation: { id: inv.id, status: "accepted" },
    member: { id: member.id, role: member.role },
  });
});

on("GET", "/api/me", "user", ({ db, user }) => {
  const ctx = currentOrg(db, user);
  return ok({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      twoFactorEnabled: user.twoFactorEnabled === true,
    },
    organization: ctx
      ? {
          id: ctx.org.id,
          name: ctx.org.name,
          slug: ctx.org.slug,
          plan: ctx.org.plan,
          limits: limitsOf(ctx.org),
          timezone: ctx.org.timezone,
          logoUrl: ctx.org.logoUrl,
        }
      : null,
    membership: ctx ? { role: ctx.role } : null,
  });
});

/* ── Organização ──────────────────────────────────────────────────────── */

const orgView = (org: DbOrg) => ({
  id: org.id,
  name: org.name,
  slug: org.slug,
  logoUrl: org.logoUrl,
  timezone: org.timezone,
  plan: org.plan,
  limits: limitsOf(org),
});

on("GET", "/api/org", "org", ({ org }) => ok(orgView(org)));

on("PATCH", "/api/org", "admin", ({ org, body }) => {
  if (body.name !== undefined) {
    const name = str(body.name)?.trim();
    if (!name) return invalid("name", "Informe o nome");
    org.name = name;
  }
  if (body.timezone !== undefined) org.timezone = str(body.timezone) ?? org.timezone;
  return ok(orgView(org));
});

on("POST", "/api/org/logo", "admin", ({ org, form }) => {
  const file = form?.get("file");
  if (!(file instanceof File)) return invalid("file", "Envie uma imagem");
  if (!file.type.startsWith("image/")) return invalid("file", "Envie uma imagem PNG, JPG ou SVG");
  if (file.size > 1024 * 1024) return invalid("file", "A imagem passa de 1 MB");
  org.logoUrl = URL.createObjectURL(file);
  return ok({ logoUrl: org.logoUrl });
});

on("DELETE", "/api/org/logo", "admin", ({ org }) => {
  org.logoUrl = null;
  return noContent();
});

/* Time */
on("GET", "/api/org/members", "org", ({ db, org }) =>
  ok(
    db.members
      .filter((m) => m.orgId === org.id)
      .sort((a, b) => Number(b.active) - Number(a.active) || a.createdAt.localeCompare(b.createdAt))
      .map((m) => toMember(db, m)),
  ),
);

const seatsUsed = (db: Db, org: DbOrg) =>
  db.members.filter((m) => m.orgId === org.id && m.active).length +
  db.invitations.filter((i) => i.orgId === org.id && i.status === "pending").length;

on("PATCH", "/api/org/members/:id", "admin", ({ db, org, params, body, user }) => {
  const m = db.members.find((x) => x.id === params.id && x.orgId === org.id);
  if (!m) return notFound();
  if (m.userId === user.id && (body.active === false || body.role === "usuario"))
    return fail(409, {
      error: "self",
      message: "Você não pode desativar nem rebaixar a si mesmo.",
    });
  if (body.active === true && !m.active) {
    const needed = seatsUsed(db, org) + 1;
    if (needed > limitsOf(org).users) return planLimit("users", needed);
  }
  if (typeof body.active === "boolean") m.active = body.active;
  if (body.role === "admin" || body.role === "usuario") m.role = body.role;
  return ok(toMember(db, m));
});

on("GET", "/api/org/invitations", "admin", ({ db, org }) =>
  ok(
    db.invitations
      .filter((i) => i.orgId === org.id && i.status === "pending")
      .map(({ orgId: _o, ...i }) => i),
  ),
);

on("POST", "/api/org/invitations", "admin", ({ db, org, body }) => {
  const email = str(body.email)?.trim().toLowerCase() ?? "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return invalid("email", "E-mail inválido");
  const role = body.role === "admin" ? "admin" : "usuario";
  const existing = db.users.find((u) => u.email === email);
  if (existing && db.members.some((m) => m.orgId === org.id && m.userId === existing.id))
    return fail(409, { error: "already_member" });
  if (db.invitations.some((i) => i.orgId === org.id && i.email === email && i.status === "pending"))
    return fail(409, { error: "already_invited" });
  const needed = seatsUsed(db, org) + 1;
  if (needed > limitsOf(org).users) return planLimit("users", needed);
  const inv = {
    id: newId("inv"),
    orgId: org.id,
    email,
    role: role as MemberRole,
    status: "pending" as const,
    expiresAt: new Date(Date.now() + 7 * DAY).toISOString(),
    createdAt: nowIso(),
  };
  db.invitations.push(inv);
  const { orgId: _o, ...view } = inv;
  return created(view);
});

on("DELETE", "/api/org/invitations/:id", "admin", ({ db, org, params }) => {
  const inv = db.invitations.find((i) => i.id === params.id && i.orgId === org.id);
  if (!inv) return notFound();
  inv.status = "canceled";
  return noContent();
});

/* Conexões */
const qrPolls = new Map<string, number>();

on("GET", "/api/org/connections", "org", ({ db, org }) =>
  ok(db.connections.filter((c) => c.orgId === org.id).map((c) => toConnection(db, org, c))),
);

on("POST", "/api/org/connections/:id/connect", "admin", ({ db, org, params }) => {
  const c = db.connections.find((x) => x.id === params.id && x.orgId === org.id);
  if (!c) return notFound();
  if (readOnlyConnectionIds(db, org).has(c.id)) return fail(403, { error: "read_only" });
  c.status = "connecting";
  qrPolls.set(c.id, 0);
  publish({ type: "connection.updated", connectionId: c.id, state: c.status });
  return ok({ status: c.status, qrBase64: fakeQr(Date.now() % 1000) });
});

on("GET", "/api/org/connections/:id/qr", "admin", ({ db, org, params }) => {
  const c = db.connections.find((x) => x.id === params.id && x.orgId === org.id);
  if (!c) return notFound();
  if (c.status !== "connecting") return ok({ status: c.status, qrBase64: null });
  const n = (qrPolls.get(c.id) ?? 0) + 1;
  qrPolls.set(c.id, n);
  if (n >= 3) {
    c.status = "connected";
    c.phone = c.phone ?? `+5551900000${String(100 + db.connections.indexOf(c)).padStart(3, "0")}`;
    c.profileName = c.profileName ?? org.name;
    c.lastEventAt = nowIso();
    localStorage.removeItem("nexoMockConnection");
    publish({ type: "connection.updated", connectionId: c.id, state: c.status });
    return ok({ status: c.status, qrBase64: null });
  }
  return ok({ status: c.status, qrBase64: fakeQr(Date.now() % 1000) });
});

/* ── Caixa ────────────────────────────────────────────────────────────── */

const orgConvs = (db: Db, org: DbOrg) => db.conversations.filter((c) => c.orgId === org.id);

function convMatches(db: Db, c: Db["conversations"][number], q: string): boolean {
  if (!q) return true;
  const contact = db.contacts.find((x) => x.id === c.contactId);
  if (!contact) return false;
  const digits = q.replace(/\D/g, "");
  return (
    contact.name.toLowerCase().includes(q.toLowerCase()) ||
    (digits.length >= 3 && contact.phone.includes(digits))
  );
}

on("GET", "/api/org/conversations", "org", ({ db, org, query, user }) => {
  const filter = query.get("filter") ?? "todas";
  const q = query.get("q")?.trim() ?? "";
  const list = orgConvs(db, org)
    .filter((c) => {
      if (filter === "resolvidas") return c.status === "resolvida";
      if (c.status !== "aberta") return false;
      if (filter === "minhas") return c.assignedTo === user.id;
      if (filter === "nao_atribuidas") return !c.assignedTo;
      if (filter === "aguardando") return toConversationSummary(db, c).awaitingSince !== null;
      return true;
    })
    .filter((c) => convMatches(db, c, q))
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
    .map((c) => toConversationSummary(db, c));
  return ok(list);
});

on("GET", "/api/org/conversations/counts", "org", ({ db, org, user }) => {
  const all = orgConvs(db, org);
  const open = all.filter((c) => c.status === "aberta");
  return ok({
    todas: open.length,
    minhas: open.filter((c) => c.assignedTo === user.id).length,
    nao_atribuidas: open.filter((c) => !c.assignedTo).length,
    resolvidas: all.length - open.length,
    aguardando: open.filter((c) => toConversationSummary(db, c).awaitingSince !== null).length,
    unread: open.filter((c) => c.unread > 0).length,
  });
});

const convDetail = (db: Db, c: Db["conversations"][number]) => {
  const conn = db.connections.find((x) => x.id === c.connectionId);
  return {
    ...toConversationSummary(db, c),
    connection: { id: c.connectionId, status: conn?.status ?? "disconnected" },
  };
};

on("GET", "/api/org/conversations/:id", "org", ({ db, org, params }) => {
  const c = orgConvs(db, org).find((x) => x.id === params.id);
  return c ? ok(convDetail(db, c)) : notFound();
});

on("PATCH", "/api/org/conversations/:id", "org", ({ db, org, params, body, user }) => {
  const c = orgConvs(db, org).find((x) => x.id === params.id);
  if (!c) return notFound();
  if (body.assignedTo !== undefined) {
    const to = body.assignedTo === null ? null : str(body.assignedTo);
    if (to && !db.members.some((m) => m.orgId === org.id && m.userId === to && m.active))
      return invalid("assignedTo", "Pessoa fora do time");
    c.assignedTo = to ?? null;
    const deal = mainDeal(db, c.contactId);
    if (deal) deal.assignedTo = c.assignedTo;
    db.timeline.push({
      id: newId("tl"),
      orgId: org.id,
      contactId: c.contactId,
      dealId: deal?.id ?? null,
      type: "atribuicao",
      occurredAt: nowIso(),
      author: { type: "user", id: user.id, name: user.name },
      data: { to: userRef(db, c.assignedTo) },
    } as DbTimeline);
  }
  if (body.status === "aberta" || body.status === "resolvida") {
    c.status = body.status;
    if (c.status === "resolvida") c.unread = 0;
  }
  publish({ type: "conversation.updated", conversationId: c.id });
  return ok(convDetail(db, c));
});

/**
 * Simula o worker entregando o aviso ao n8n: "pendente" agora e "entregue" pouco depois. Com
 * `?n8n=fora` na URL, fica em "falhou" (para ver a faixa de erro).
 */
function noticeAnaMock(
  db: Db,
  org: DbOrg,
  c: Db["conversations"][number],
  action: "assumida" | "devolvida",
) {
  if (!db.agents.some((a) => a.orgId === org.id && agentReady(a))) return;
  const contact = db.contacts.find((x) => x.id === c.contactId);
  if (!contact?.phone) {
    c.aiNotice = { action, status: "sem_telefone", attempts: 0, error: null };
    return;
  }
  const notice = { action, status: "pendente" as const, attempts: 0, error: null };
  c.aiNotice = notice;
  const down = new URLSearchParams(window.location.search).get("n8n") === "fora";
  window.setTimeout(() => {
    if (c.aiNotice !== notice) return;
    c.aiNotice = down
      ? { action, status: "falhou", attempts: 1, error: "O n8n respondeu 503." }
      : { action, status: "entregue", attempts: 1, error: null };
    publish({ type: "conversation.updated", conversationId: c.id });
  }, 1200);
}

/** "Assumir conversa": a conversa passa para quem clicou e a Ana fica pausada no contato. */
on("POST", "/api/org/conversations/:id/takeover", "org", ({ db, org, params, user }) => {
  const c = orgConvs(db, org).find((x) => x.id === params.id);
  if (!c) return notFound();
  if (c.aiPaused) return fail(409, { error: "already_paused" });
  const linked = db.agents.some((a) => a.orgId === org.id && agentReady(a));
  if (!c.aiHandling && !linked) return fail(409, { error: "not_ai_handling" });
  c.aiHandling = false;
  c.aiPaused = true;
  c.assignedTo = user.id;
  noticeAnaMock(db, org, c, "assumida");
  aiTimeline(db, org, c.contactId, user, "assumiu a conversa");
  publish({ type: "conversation.updated", conversationId: c.id });
  return ok(convDetail(db, c));
});

/** "Devolver para a Ana": a Ana volta a conduzir se o card ainda for dela (etapa aberta, sem bastão). */
on("POST", "/api/org/conversations/:id/handback", "org", ({ db, org, params, user }) => {
  const c = orgConvs(db, org).find((x) => x.id === params.id);
  if (!c) return notFound();
  if (!c.aiPaused) return fail(409, { error: "not_paused" });
  const agentPipelines = new Set(
    db.agents.filter((a) => a.orgId === org.id).map((a) => a.pipelineId),
  );
  const deal = db.deals
    .filter((d) => d.contactId === c.contactId && agentPipelines.has(d.pipelineId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const stage = deal
    ? db.pipelines.find((p) => p.id === deal.pipelineId)?.stages.find((s) => s.id === deal.stageId)
    : undefined;
  c.aiPaused = false;
  c.aiHandling = Boolean(stage && stage.kind === "open" && !deal?.handoff?.active);
  noticeAnaMock(db, org, c, "devolvida");
  aiTimeline(db, org, c.contactId, user, "devolveu a conversa para a Ana");
  publish({ type: "conversation.updated", conversationId: c.id });
  return ok(convDetail(db, c));
});

function aiTimeline(db: Db, org: DbOrg, contactId: string, user: DbUser, text: string) {
  db.timeline.push({
    id: newId("tl"),
    orgId: org.id,
    contactId,
    dealId: null,
    type: "sistema",
    occurredAt: nowIso(),
    author: { type: "user", id: user.id, name: user.name },
    data: { text },
  } as DbTimeline);
}

on("POST", "/api/org/conversations/:id/read", "org", ({ db, org, params }) => {
  const c = orgConvs(db, org).find((x) => x.id === params.id);
  if (!c) return notFound();
  if (c.unread) {
    c.unread = 0;
    publish({ type: "conversation.updated", conversationId: c.id });
  }
  return noContent();
});

on("GET", "/api/org/conversations/:id/messages", "org", ({ db, org, params, query }) => {
  const c = orgConvs(db, org).find((x) => x.id === params.id);
  if (!c) return notFound();
  const before = query.get("before");
  const all = db.messages.filter(
    (m) => m.conversationId === c.id && (!before || m.sentAt < before),
  );
  const page = all.slice(-50);
  return ok({
    items: page.map(toMessage),
    nextBefore: all.length > page.length ? (page[0]?.sentAt ?? null) : null,
  });
});

/** Simula o envio pela Evolution: enviando → enviada → entregue → lida. */
function deliver(db: Db, m: DbMessage) {
  const conv = db.conversations.find((c) => c.id === m.conversationId);
  const conn = db.connections.find((c) => c.id === conv?.connectionId);
  const step = (
    status: DbMessage["status"],
    error: string | null,
    delay: number,
    then?: () => void,
  ) =>
    window.setTimeout(() => {
      m.status = status;
      m.error = error;
      publish({
        type: "message.updated",
        conversationId: m.conversationId,
        messageId: m.id,
        status: status ?? "",
      });
      then?.();
    }, delay);
  if (conn?.status !== "connected") {
    step("falhou", "WhatsApp desconectado. Reconecte em Configurações › Conexões.", 700);
    return;
  }
  step("enviada", null, 500, () => step("entregue", null, 1500, () => step("lida", null, 5000)));
}

on(
  "POST",
  "/api/org/conversations/:id/messages",
  "org",
  ({ db, org, params, body, form, user }) => {
    const c = orgConvs(db, org).find((x) => x.id === params.id);
    if (!c) return notFound();
    if (c.aiHandling) return fail(409, { error: "ai_handling" });
    const file = form?.get("file");
    const text = str(form ? form.get("text") : body.text)?.trim() || null;
    if (!text && !(file instanceof File)) return invalid("text", "Escreva a mensagem");
    let type: DbMessage["type"] = "text";
    let media: DbMessage["media"] = null;
    if (file instanceof File) {
      if (file.size > 16 * 1024 * 1024) return invalid("file", "O arquivo passa de 16 MB");
      type = file.type.startsWith("image/")
        ? "image"
        : file.type.startsWith("audio/")
          ? "audio"
          : file.type.startsWith("video/")
            ? "video"
            : "document";
      media = {
        url: URL.createObjectURL(file),
        mimetype: file.type || "application/octet-stream",
        fileName: file.name,
        size: file.size,
        durationSec: null,
      };
    }
    const m: DbMessage = {
      id: newId("msg"),
      orgId: org.id,
      conversationId: c.id,
      direction: "out",
      author: { type: "user", id: user.id, name: user.name },
      type,
      text,
      media,
      status: "enviando",
      error: null,
      sentAt: nowIso(),
    };
    db.messages.push(m);
    c.lastMessageAt = m.sentAt;
    c.unread = 0;
    if (!c.assignedTo) c.assignedTo = user.id;
    deliver(db, m);
    publish({ type: "message.created", conversationId: c.id, messageId: m.id, direction: "out" });
    return created(toMessage(m));
  },
);

on("POST", "/api/org/messages/:id/retry", "org", ({ db, org, params }) => {
  const m = db.messages.find((x) => x.id === params.id && x.orgId === org.id);
  if (!m) return notFound();
  if (m.status !== "falhou") return fail(409, { error: "not_failed" });
  m.status = "enviando";
  m.error = null;
  deliver(db, m);
  return ok(toMessage(m));
});

/* ── Contatos ─────────────────────────────────────────────────────────── */

on("GET", "/api/org/contacts", "org", ({ db, org, query }) => {
  const q = query.get("q")?.trim().toLowerCase() ?? "";
  const tag = query.get("tag");
  const stageId = query.get("stageId");
  const origin = query.get("origin");
  const from = query.get("from");
  const to = query.get("to");
  const limit = Number(query.get("limit") ?? 50);
  const offset = Number(query.get("offset") ?? 0);
  const digits = q.replace(/\D/g, "");
  const list = db.contacts
    .filter((c) => c.orgId === org.id)
    .filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        (c.email ?? "").toLowerCase().includes(q) ||
        (digits.length >= 3 && c.phone.includes(digits)),
    )
    .filter((c) => !tag || c.tags.includes(tag))
    .filter((c) => !origin || c.origin === origin)
    .filter((c) => !from || c.createdAt >= from)
    .filter((c) => !to || c.createdAt < to)
    .map((c) => toContactSummary(db, c))
    .filter((c) => !stageId || c.deal?.stageId === stageId)
    .sort((a, b) => (b.lastMessageAt ?? b.createdAt).localeCompare(a.lastMessageAt ?? a.createdAt));
  return ok({ items: list.slice(offset, offset + limit), total: list.length });
});

on("POST", "/api/org/contacts", "org", ({ db, org, body }) => {
  const name = str(body.name)?.trim() ?? "";
  if (!name) return invalid("name", "Informe o nome");
  const phone = normalizePhone(str(body.phone) ?? "");
  if (!phone) return invalid("phone", "Telefone inválido. Use DDD e número.");
  const dup = db.contacts.find((c) => c.orgId === org.id && c.phone === phone);
  if (dup) return fail(409, { error: "duplicate", existingId: dup.id });
  const c = {
    id: newId("ct"),
    orgId: org.id,
    name,
    phone,
    email: str(body.email)?.trim() || null,
    origin: str(body.origin)?.trim() || null,
    tags: Array.isArray(body.tags) ? (body.tags as string[]) : [],
    notes: str(body.notes)?.trim() || null,
    optIn: null,
    fields: {},
    ai: null,
    createdAt: nowIso(),
  };
  db.contacts.push(c);
  return created(toContactDetail(db, c));
});

/* ── Importação (só admin; o arquivo não fica guardado) ───────────────── */

type MockContactRow = {
  line: number;
  action: "criar" | "atualizar" | "igual" | "recusar";
  reason?: string;
  name?: string;
  phone?: string;
  changes?: string[];
  apply?: () => void;
};

/** Mesmas regras da API (apps/api/src/imports/contacts.ts), sem os limites de tamanho. */
function planMockContacts(
  db: Db,
  org: DbOrg,
  body: Record<string, unknown>,
): MockContactRow[] | Result {
  const table = parseCsvTable(str(body.content) ?? "");
  const mapping = (body.mapping ?? {}) as Record<string, unknown>;
  const col = (key: string) => {
    const header = str(mapping[key]);
    return header ? table.headers.indexOf(header) : -2;
  };
  for (const key of ["name", "phone", "email", "tags", "origin", "notes"])
    if (col(key) === -1) return invalid(`mapping.${key}`, "Coluna não encontrada no arquivo");
  if (col("phone") < 0) return invalid("mapping.phone", "Escolha a coluna do telefone");
  const seen = new Map<string, number>();
  return table.rows.map(({ line, cells }): MockContactRow => {
    const cell = (key: string) => (col(key) >= 0 ? (cells[col(key)] ?? "").trim() : "");
    const rawPhone = cell("phone");
    if (!rawPhone) return { line, action: "recusar", reason: "Sem telefone" };
    const phone = normalizePhone(rawPhone);
    if (!phone) return { line, action: "recusar", reason: "Telefone inválido" };
    const first = seen.get(phone);
    if (first) return { line, action: "recusar", reason: `Telefone repetido (linha ${first})` };
    seen.set(phone, line);
    const email = cell("email") || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return { line, action: "recusar", reason: "E-mail inválido" };
    const tags = splitTags(cell("tags"));
    const current = db.contacts.find((c) => c.orgId === org.id && c.phone === phone);
    if (!current) {
      const name = cell("name") || phone;
      return {
        line,
        action: "criar",
        name,
        phone,
        apply: () =>
          db.contacts.push({
            id: newId("ct"),
            orgId: org.id,
            name,
            phone,
            email,
            origin: cell("origin") || "importacao",
            tags,
            notes: cell("notes") || null,
            optIn: null,
            fields: {},
            ai: null,
            createdAt: nowIso(),
          }),
      };
    }
    const changes: string[] = [];
    const newTags = tags.filter((t) => !current.tags.includes(t));
    if (email && !current.email) changes.push("e-mail");
    if (newTags.length) changes.push("tags");
    if (cell("origin") && !current.origin) changes.push("origem");
    if (cell("notes") && !current.notes) changes.push("observações");
    const base = { line, name: current.name, phone };
    if (!changes.length) return { ...base, action: "igual" };
    return {
      ...base,
      action: "atualizar",
      changes,
      apply: () => {
        if (email && !current.email) current.email = email;
        current.tags = [...current.tags, ...newTags];
        if (cell("origin") && !current.origin) current.origin = cell("origin");
        if (cell("notes") && !current.notes) current.notes = cell("notes");
      },
    };
  });
}

const contactImportTotals = (rows: MockContactRow[]) => {
  const totals = { criar: 0, atualizar: 0, igual: 0, recusar: 0 };
  for (const r of rows) totals[r.action]++;
  return totals;
};

on("POST", "/api/org/imports/contacts/preview", "admin", ({ db, org, body }) => {
  const rows = planMockContacts(db, org, body);
  if (!Array.isArray(rows)) return rows;
  return ok({
    totals: contactImportTotals(rows),
    rows: rows.map(({ apply: _a, ...r }) => r),
  });
});

/**
 * Lotes de importação, para desfazer (só na memória da aba). O mock apaga os contatos que o
 * lote criou e devolve os campos dos que ele completou; a API ainda confere o que alguém mudou.
 */
type MockBatch = {
  id: string;
  orgId: string;
  kind: "contatos" | "historico";
  format: "csv" | "whatsapp";
  createdAt: string;
  createdByName: string;
  totals: Record<string, number>;
  status: "ativa" | "desfeita";
  undoneAt: string | null;
  undoneByName: string | null;
  created: string[];
  patched: {
    id: string;
    email: string | null;
    tags: string[];
    origin: string | null;
    notes: string | null;
  }[];
  result: unknown;
};
const mockBatches: MockBatch[] = [];
const UNDO_WINDOW_MS = 7 * 24 * 3600_000;

function saveMockBatch(
  b: Omit<MockBatch, "id" | "createdAt" | "status" | "undoneAt" | "undoneByName" | "result">,
) {
  const batch: MockBatch = {
    ...b,
    id: crypto.randomUUID(),
    createdAt: nowIso(),
    status: "ativa",
    undoneAt: null,
    undoneByName: null,
    result: null,
  };
  mockBatches.unshift(batch);
  return batch.id;
}

function mockUndoSummary(db: Db, b: MockBatch) {
  const contatos = b.created.filter((id) => db.contacts.some((c) => c.id === id)).length;
  return {
    remove: {
      mensagens: b.kind === "historico" ? (b.totals.novas ?? 0) : 0,
      conversas: b.kind === "historico" && b.format === "whatsapp" ? 1 : 0,
      contatos,
      revertidos: b.patched.length,
    },
    keep: { conversas: 0, contatos: 0, revertidos: 0 },
  };
}

on("POST", "/api/org/imports/contacts", "admin", ({ db, org, body, user }) => {
  const rows = planMockContacts(db, org, body);
  if (!Array.isArray(rows)) return rows;
  const before = new Set(db.contacts.map((c) => c.id));
  const patched = rows.flatMap((r) => {
    const c =
      r.action === "atualizar"
        ? db.contacts.find((x) => x.orgId === org.id && x.phone === r.phone)
        : null;
    return c
      ? [{ id: c.id, email: c.email, tags: [...c.tags], origin: c.origin, notes: c.notes }]
      : [];
  });
  for (const r of rows) r.apply?.();
  const totals = contactImportTotals(rows);
  const created = db.contacts.filter((c) => !before.has(c.id)).map((c) => c.id);
  const batchId =
    created.length || patched.length
      ? saveMockBatch({
          orgId: org.id,
          kind: "contatos",
          format: "csv",
          createdByName: user.name,
          totals,
          created,
          patched,
        })
      : null;
  return ok({ totals, batchId });
});

/** O mock só conta as mensagens do arquivo: a conferência com o que já existe é da API. */
function mockHistoryTotals(body: Record<string, unknown>) {
  const content = str(body.content) ?? "";
  if (body.format === "whatsapp") {
    const parsed = parseWhatsappExport(content);
    return {
      novas: parsed.entries.length,
      repetidas: 0,
      sistema: parsed.system,
      recusadas: parsed.invalid.length,
    };
  }
  return { novas: parseCsvTable(content).rows.length, repetidas: 0, sistema: 0, recusadas: 0 };
}

on("POST", "/api/org/imports/history/preview", "admin", ({ body }) =>
  ok({
    totals: mockHistoryTotals(body),
    conversations:
      body.format === "csv" ? { novas: 0, existentes: 1 } : { novas: 1, existentes: 0 },
    contactsToCreate: 0,
    refused: [],
  }),
);

on("POST", "/api/org/imports/history", "admin", ({ body, org, user }) => {
  const totals = mockHistoryTotals(body);
  const format = body.format === "csv" ? "csv" : "whatsapp";
  const batchId = totals.novas
    ? saveMockBatch({
        orgId: org.id,
        kind: "historico",
        format,
        createdByName: user.name,
        totals,
        created: [],
        patched: [],
      })
    : null;
  return ok({ totals, batchId });
});

on("GET", "/api/org/imports", "admin", ({ org }) => {
  const now = Date.now();
  return ok({
    items: mockBatches
      .filter((b) => b.orgId === org.id)
      .slice(0, 20)
      .map(({ orgId: _o, created: _c, patched: _p, ...b }) => {
        const until = new Date(b.createdAt).getTime() + UNDO_WINDOW_MS;
        return {
          ...b,
          undoUntil: new Date(until).toISOString(),
          canUndo: b.status === "ativa" && now <= until,
        };
      }),
  });
});

function undoableBatch(org: DbOrg, id: string): MockBatch | Result {
  const b = mockBatches.find((x) => x.id === id && x.orgId === org.id);
  if (!b) return notFound();
  if (b.status === "desfeita") return fail(409, { error: "import_undone" });
  if (Date.now() > new Date(b.createdAt).getTime() + UNDO_WINDOW_MS)
    return fail(409, { error: "import_expired" });
  return b;
}

on("POST", "/api/org/imports/:id/undo/preview", "admin", ({ db, org, params }) => {
  const b = undoableBatch(org, params.id ?? "");
  return "kind" in b ? ok(mockUndoSummary(db, b)) : b;
});

on("POST", "/api/org/imports/:id/undo", "admin", ({ db, org, params, user }) => {
  const b = undoableBatch(org, params.id ?? "");
  if (!("kind" in b)) return b;
  const summary = mockUndoSummary(db, b);
  for (const id of b.created) {
    const i = db.contacts.findIndex((c) => c.id === id);
    if (i >= 0) db.contacts.splice(i, 1);
  }
  for (const p of b.patched) {
    const c = db.contacts.find((x) => x.id === p.id);
    if (c) Object.assign(c, { email: p.email, tags: p.tags, origin: p.origin, notes: p.notes });
  }
  Object.assign(b, {
    status: "desfeita",
    undoneAt: nowIso(),
    undoneByName: user.name,
    result: summary,
  });
  return ok(summary);
});

/** Valores existentes para os filtros da lista (registrado antes de `/:id`). */
on("GET", "/api/org/contacts/facets", "org", ({ db, org }) => {
  const tags = new Map<string, number>();
  const origins = new Map<string, number>();
  for (const c of db.contacts) {
    if (c.orgId !== org.id) continue;
    for (const t of c.tags) tags.set(t, (tags.get(t) ?? 0) + 1);
    if (c.origin) origins.set(c.origin, (origins.get(c.origin) ?? 0) + 1);
  }
  const list = (m: Map<string, number>) =>
    [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  return ok({ tags: list(tags), origins: list(origins) });
});

on("GET", "/api/org/contacts/:id", "org", ({ db, org, params }) => {
  const c = db.contacts.find((x) => x.id === params.id && x.orgId === org.id);
  return c ? ok(toContactDetail(db, c)) : notFound();
});

on("PATCH", "/api/org/contacts/:id", "org", ({ db, org, params, body, user, role }) => {
  const c = db.contacts.find((x) => x.id === params.id && x.orgId === org.id);
  if (!c) return notFound();
  const latest = mainDeal(db, c.id);
  if (latest && !editsAll(user, role) && latest.assignedTo !== user.id)
    return fail(403, CONTACT_FORBIDDEN);
  const changed: string[] = [];
  if (body.phone !== undefined) {
    const phone = normalizePhone(str(body.phone) ?? "");
    if (!phone) return invalid("phone", "Telefone inválido. Use DDD e número.");
    if (phone !== c.phone) {
      // como na API: o número de quem já conversa é o da conversa
      if (db.conversations.some((x) => x.contactId === c.id))
        return fail(409, { error: "phone_locked" });
      const dup = db.contacts.find((x) => x.orgId === org.id && x.phone === phone);
      if (dup) return fail(409, { error: "duplicate", existingId: dup.id });
      c.phone = phone;
      changed.push("telefone");
    }
  }
  if (body.name !== undefined) {
    const name = str(body.name)?.trim();
    if (!name) return invalid("name", "Informe o nome");
    c.name = name;
    changed.push("nome");
  }
  if (body.email !== undefined) {
    c.email = str(body.email)?.trim() || null;
    changed.push("e-mail");
  }
  if (body.origin !== undefined) {
    c.origin = str(body.origin)?.trim() || null;
    changed.push("origem");
  }
  if (Array.isArray(body.tags)) {
    c.tags = (body.tags as string[]).map((t) => t.trim()).filter(Boolean);
    changed.push("tags");
  }
  if (body.notes !== undefined) {
    c.notes = str(body.notes) ?? null;
    changed.push("observações");
  }
  if (changed.length)
    db.timeline.push({
      id: newId("tl"),
      orgId: org.id,
      contactId: c.id,
      dealId: null,
      type: "edicao",
      occurredAt: nowIso(),
      author: { type: "user", id: user.id, name: user.name },
      data: { fields: changed },
    } as DbTimeline);
  publish({ type: "contact.updated", contactId: c.id });
  return ok(toContactDetail(db, c));
});

on("GET", "/api/org/contacts/:id/timeline", "org", ({ db, org, params, query }) => {
  const c = db.contacts.find((x) => x.id === params.id && x.orgId === org.id);
  if (!c) return notFound();
  const types = query.get("type")?.split(",").filter(Boolean);
  const items = timelineOf(db, c).filter((e) => !types?.length || types.includes(e.type));
  return ok(items);
});

on("POST", "/api/org/contacts/:id/conversations", "org", ({ db, org, params }) => {
  const c = db.contacts.find((x) => x.id === params.id && x.orgId === org.id);
  if (!c) return notFound();
  let conv = db.conversations.find((x) => x.contactId === c.id);
  if (conv) {
    conv.status = "aberta";
  } else {
    const conn = db.connections.find((x) => x.orgId === org.id) ?? db.connections[0];
    conv = {
      id: newId("cv"),
      orgId: org.id,
      contactId: c.id,
      connectionId: conn?.id ?? "",
      status: "aberta",
      assignedTo: null,
      unread: 0,
      lastMessageAt: nowIso(),
      aiHandling: false,
    };
    db.conversations.push(conv);
    const pipeline = db.pipelines.find(
      (p) => p.orgId === org.id && p.isDefault && p.autoCreateDeals && !p.archivedAt,
    );
    if (pipeline && !mainDeal(db, c.id)) {
      const initial = pipeline.stages.find((s) => s.isInitial) ?? pipeline.stages[0];
      db.deals.push({
        id: newId("dl"),
        orgId: org.id,
        pipelineId: pipeline.id,
        stageId: initial?.id ?? "",
        contactId: c.id,
        conversationId: conv.id,
        title: c.name,
        value: null,
        assignedTo: null,
        tags: [],
        fields: {},
        origin: "auto",
        handoff: null,
        enteredStageAt: nowIso(),
        createdAt: nowIso(),
      });
    }
  }
  return ok(convDetail(db, conv));
});

/* ── Funis ────────────────────────────────────────────────────────────── */

const orgPipelines = (db: Db, org: DbOrg) => db.pipelines.filter((p) => p.orgId === org.id);

on("GET", "/api/org/pipelines", "org", ({ db, org }) =>
  ok(
    orgPipelines(db, org)
      .sort(
        (a, b) =>
          Number(Boolean(a.archivedAt)) - Number(Boolean(b.archivedAt)) ||
          a.createdAt.localeCompare(b.createdAt),
      )
      .map((p) => toPipeline(db, org, p)),
  ),
);

on("POST", "/api/org/pipelines", "admin", ({ db, org, body }) => {
  const name = str(body.name)?.trim() ?? "";
  if (!name) return invalid("name", "Informe o nome do funil");
  const active = orgPipelines(db, org).filter((p) => !p.archivedAt).length;
  const limit = limitsOf(org).pipelines;
  if (limit !== null && active + 1 > limit) return planLimit("pipelines", active + 1);
  const id = newId("p");
  const p: DbPipeline = {
    id,
    orgId: org.id,
    name,
    isDefault: active === 0,
    autoCreateDeals: false,
    archivedAt: null,
    createdAt: nowIso(),
    stages: [
      {
        id: `${id}_novo`,
        key: "novo",
        name: "Novo",
        color: "#2F6FB0",
        order: 0,
        kind: "open",
        isInitial: true,
      },
      {
        id: `${id}_ganho`,
        key: "ganho",
        name: "Ganho",
        color: "#2E8B57",
        order: 1,
        kind: "won",
        isInitial: false,
      },
      {
        id: `${id}_perdido`,
        key: "perdido",
        name: "Perdido",
        color: "#7B7F80",
        order: 2,
        kind: "lost",
        isInitial: false,
      },
    ],
  };
  db.pipelines.push(p);
  return created(toPipeline(db, org, p));
});

on("PATCH", "/api/org/pipelines/:id", "admin", ({ db, org, params, body }) => {
  const p = orgPipelines(db, org).find((x) => x.id === params.id);
  if (!p) return notFound();
  if (readOnlyPipelineIds(db, org).has(p.id) && body.archivedAt === undefined)
    return fail(403, { error: "read_only" });
  if (body.name !== undefined) {
    const name = str(body.name)?.trim();
    if (!name) return invalid("name", "Informe o nome do funil");
    p.name = name;
  }
  if (body.archivedAt !== undefined) {
    if (body.archivedAt === null && p.archivedAt) {
      const active = orgPipelines(db, org).filter((x) => !x.archivedAt).length;
      const limit = limitsOf(org).pipelines;
      if (limit !== null && active + 1 > limit) return planLimit("pipelines", active + 1);
      p.archivedAt = null;
    } else if (body.archivedAt) {
      if (p.isDefault) return fail(409, { error: "default_pipeline" });
      p.archivedAt = nowIso();
    }
  }
  if (body.isDefault === true) {
    for (const x of orgPipelines(db, org)) x.isDefault = x.id === p.id;
  }
  if (typeof body.autoCreateDeals === "boolean") p.autoCreateDeals = body.autoCreateDeals;
  return ok(toPipeline(db, org, p));
});

on("PUT", "/api/org/pipelines/:id/stages", "admin", ({ db, org, params, body }) => {
  const p = orgPipelines(db, org).find((x) => x.id === params.id);
  if (!p) return notFound();
  if (readOnlyPipelineIds(db, org).has(p.id)) return fail(403, { error: "read_only" });
  const input = (Array.isArray(body) ? body : body.stages) as StageInput[] | undefined;
  if (!Array.isArray(input) || input.length === 0)
    return invalid("stages", "Inclua ao menos uma etapa");
  const limit = limitsOf(org).stagesPerPipeline;
  if (input.length > limit) return planLimit("stagesPerPipeline", input.length);
  if (input.filter((s) => s.isInitial).length !== 1)
    return invalid("stages", "Marque uma etapa inicial");
  if (input.some((s) => !s.name.trim())) return invalid("stages", "Toda etapa precisa de nome");
  const pipeline = toPipeline(db, org, p);
  for (const s of pipeline.stages) {
    if (input.some((x) => x.id === s.id)) continue;
    if (s.usedByAgent) return fail(409, { error: "stage_in_use", stageId: s.id });
    const count = db.deals.filter((d) => d.stageId === s.id).length;
    if (count) return fail(409, { error: "stage_has_deals", stageId: s.id, count });
  }
  p.stages = input.map((s, i) => ({
    id: s.id ?? newId(`${p.id}_st`),
    key:
      s.key ||
      s.name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[^a-z0-9]+/g, "_"),
    name: s.name.trim(),
    color: s.color,
    order: i,
    kind: s.kind,
    isInitial: s.isInitial,
  }));
  return ok(toPipeline(db, org, p));
});

/* ── Cards ────────────────────────────────────────────────────────────── */

on("GET", "/api/org/deals", "org", ({ db, org, query, user }) => {
  const pipelineId = query.get("pipelineId");
  if (!pipelineId) return invalid("pipelineId", "Informe o funil");
  const assigned = query.get("assignedTo");
  const tag = query.get("tag");
  const stageId = query.get("stageId");
  const from = query.get("from");
  const to = query.get("to");
  const q = query.get("q")?.trim().toLowerCase() ?? "";
  const digits = q.replace(/\D/g, "");
  return ok(
    db.deals
      .filter((d) => d.orgId === org.id && d.pipelineId === pipelineId)
      .filter(
        (d) =>
          !assigned ||
          (assigned === "me"
            ? d.assignedTo === user.id
            : assigned === "none"
              ? !d.assignedTo
              : d.assignedTo === assigned),
      )
      .filter((d) => !tag || d.tags.includes(tag))
      .filter((d) => !stageId || d.stageId === stageId)
      .filter((d) => !from || d.createdAt >= from)
      .filter((d) => !to || d.createdAt < to)
      .map((d) => toDeal(db, d))
      .filter(
        (d) =>
          !q ||
          d.contact.name.toLowerCase().includes(q) ||
          d.title.toLowerCase().includes(q) ||
          (digits.length >= 3 && d.contact.phone.includes(digits)),
      )
      .sort((a, b) =>
        (b.lastInteractionAt ?? b.createdAt).localeCompare(a.lastInteractionAt ?? a.createdAt),
      ),
  );
});

on("GET", "/api/org/deals/:id", "org", ({ db, org, params }) => {
  const d = db.deals.find((x) => x.id === params.id && x.orgId === org.id);
  return d ? ok(toDeal(db, d)) : notFound();
});

function stageEvent(
  db: Db,
  orgId: string,
  dealId: string,
  contactId: string,
  from: { name: string; color: string } | null,
  to: { name: string; color: string },
  pipelineName: string,
  author: DbTimeline["author"],
  fromPipelineName: string | null = null,
) {
  db.timeline.push({
    id: newId("tl"),
    orgId,
    contactId,
    dealId,
    type: "etapa",
    occurredAt: nowIso(),
    author,
    data: { pipelineName, from, to, fromPipelineName, note: null },
  } as DbTimeline);
}

on("POST", "/api/org/deals", "org", ({ db, org, body, user }) => {
  const p = orgPipelines(db, org).find((x) => x.id === body.pipelineId && !x.archivedAt);
  if (!p) return invalid("pipelineId", "Escolha um funil");
  if (readOnlyPipelineIds(db, org).has(p.id)) return fail(403, { error: "read_only" });
  const c = db.contacts.find((x) => x.id === body.contactId && x.orgId === org.id);
  if (!c) return invalid("contactId", "Escolha um contato");
  const st =
    p.stages.find((s) => s.id === body.stageId) ?? p.stages.find((s) => s.isInitial) ?? p.stages[0];
  if (!st) return invalid("stageId", "Funil sem etapas");
  const conv = db.conversations.find((x) => x.contactId === c.id);
  const d = {
    id: newId("dl"),
    orgId: org.id,
    pipelineId: p.id,
    stageId: st.id,
    contactId: c.id,
    conversationId: conv?.id ?? null,
    title: str(body.title)?.trim() || c.name,
    value: typeof body.value === "number" ? body.value : null,
    assignedTo: str(body.assignedTo) ?? null,
    tags: Array.isArray(body.tags) ? (body.tags as string[]) : [],
    fields: {} as DealFields,
    origin: "manual" as const,
    handoff: null,
    enteredStageAt: nowIso(),
    createdAt: nowIso(),
  };
  db.deals.push(d);
  stageEvent(db, org.id, d.id, c.id, null, { name: st.name, color: st.color }, p.name, {
    type: "user",
    id: user.id,
    name: user.name,
  });
  publish({ type: "deal.moved", dealId: d.id, pipelineId: p.id, stageId: st.id });
  return created(toDeal(db, d));
});

on("PATCH", "/api/org/deals/:id", "org", ({ db, org, params, body, user, role }) => {
  const d = db.deals.find((x) => x.id === params.id && x.orgId === org.id);
  if (!d) return notFound();
  if (!canEditDeal(user, role, d, body)) return fail(403, DEAL_FORBIDDEN);
  if (readOnlyPipelineIds(db, org).has(d.pipelineId)) return fail(403, { error: "read_only" });
  const fromPipeline = orgPipelines(db, org).find((x) => x.id === d.pipelineId) as DbPipeline;
  const fromStage = fromPipeline.stages.find((s) => s.id === d.stageId);
  let target = fromPipeline;
  if (body.pipelineId && body.pipelineId !== d.pipelineId) {
    const p = orgPipelines(db, org).find((x) => x.id === body.pipelineId && !x.archivedAt);
    if (!p) return invalid("pipelineId", "Funil inválido");
    if (readOnlyPipelineIds(db, org).has(p.id)) return fail(403, { error: "read_only" });
    target = p;
  }
  const stageId =
    str(body.stageId) ??
    (target === fromPipeline ? d.stageId : (target.stages.find((s) => s.isInitial)?.id ?? ""));
  const toStage = target.stages.find((s) => s.id === stageId);
  if (!toStage) return invalid("stageId", "Etapa inválida");
  if (toStage.id !== d.stageId || target !== fromPipeline) {
    d.pipelineId = target.id;
    d.stageId = toStage.id;
    d.enteredStageAt = nowIso();
    stageEvent(
      db,
      org.id,
      d.id,
      d.contactId,
      fromStage ? { name: fromStage.name, color: fromStage.color } : null,
      { name: toStage.name, color: toStage.color },
      target.name,
      { type: "user", id: user.id, name: user.name },
      target !== fromPipeline ? fromPipeline.name : null,
    );
    const conv = db.conversations.find((x) => x.id === d.conversationId);
    if (conv) conv.aiHandling = conv.aiHandling && toStage.kind === "open";
    publish({ type: "deal.moved", dealId: d.id, pipelineId: d.pipelineId, stageId: d.stageId });
  }
  if (body.title !== undefined) d.title = str(body.title)?.trim() || d.title;
  if (body.value !== undefined) d.value = typeof body.value === "number" ? body.value : null;
  if (body.assignedTo !== undefined)
    d.assignedTo = body.assignedTo === null ? null : (str(body.assignedTo) ?? null);
  if (Array.isArray(body.tags))
    d.tags = (body.tags as string[]).map((t) => t.trim()).filter(Boolean);
  if (body.fields && typeof body.fields === "object")
    d.fields = { ...d.fields, ...(body.fields as DealFields) };
  return ok(toDeal(db, d));
});

/* ── Agenda ───────────────────────────────────────────────────────────── */

on("GET", "/api/org/locations", "org", ({ db, org }) =>
  ok(db.locations.filter((l) => l.orgId === org.id).map(({ orgId: _o, ...l }) => l)),
);
on("POST", "/api/org/locations", "admin", ({ db, org, body }) => {
  const name = str(body.name)?.trim();
  if (!name) return invalid("name", "Informe o nome da unidade");
  const l = {
    id: newId("loc"),
    orgId: org.id,
    name,
    address: str(body.address)?.trim() || null,
    openingHours: (body.openingHours ?? {}) as Db["locations"][number]["openingHours"],
  };
  db.locations.push(l);
  const { orgId: _o, ...view } = l;
  return created(view);
});
on("PATCH", "/api/org/locations/:id", "admin", ({ db, org, params, body }) => {
  const l = db.locations.find((x) => x.id === params.id && x.orgId === org.id);
  if (!l) return notFound();
  if (body.name !== undefined) l.name = str(body.name)?.trim() || l.name;
  if (body.address !== undefined) l.address = str(body.address)?.trim() || null;
  if (body.openingHours) l.openingHours = body.openingHours as typeof l.openingHours;
  const { orgId: _o, ...view } = l;
  return ok(view);
});
on("DELETE", "/api/org/locations/:id", "admin", ({ db, org, params }) => {
  const l = db.locations.find((x) => x.id === params.id && x.orgId === org.id);
  if (!l) return notFound();
  if (
    db.appointments.some(
      (a) => a.locationId === l.id && new Date(a.startsAt).getTime() > Date.now(),
    )
  )
    return fail(409, { error: "location_in_use" });
  db.locations.splice(db.locations.indexOf(l), 1);
  return noContent();
});

on("GET", "/api/org/appointments", "org", ({ db, org, query }) => {
  const from = query.get("from");
  const to = query.get("to");
  const pro = query.get("professionalId");
  const loc = query.get("locationId");
  const status = query.get("status")?.split(",").filter(Boolean);
  const items = db.appointments
    .filter((a) => a.orgId === org.id)
    .filter(
      (a) =>
        !from || new Date(a.startsAt).getTime() + a.durationMin * MIN > new Date(from).getTime(),
    )
    .filter((a) => !to || a.startsAt < to)
    .filter((a) => !pro || a.professionalId === pro)
    .filter((a) => !loc || a.locationId === loc)
    .filter((a) => !status?.length || status.includes(a.status))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map((a) => toAppointment(db, a));
  const googleBlocks = db.googleBlocks
    .filter((b) => b.orgId === org.id)
    .filter((b) => !from || b.end > from)
    .filter((b) => !to || b.start < to)
    .filter((b) => !pro || b.professionalId === pro)
    .map(({ orgId: _o, ...b }) => b);
  return ok({ items, googleBlocks });
});

function hoursFor(db: Db, locationId: string, startsAt: string): TimeRange[] {
  const loc = db.locations.find((l) => l.id === locationId);
  const wd = String(localWeekday(new Date(startsAt).getTime())) as keyof NonNullable<
    typeof loc
  >["openingHours"];
  return loc?.openingHours[wd] ?? [];
}
function insideHours(db: Db, locationId: string, startsAt: string, durationMin: number): boolean {
  const start = new Date(startsAt).getTime();
  const local = new Date(start - TZ_OFFSET);
  const startMin = local.getUTCHours() * 60 + local.getUTCMinutes();
  const endMin = startMin + durationMin;
  const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  return hoursFor(db, locationId, startsAt).some(
    (r) => startMin >= toMin(r.start) && endMin <= toMin(r.end),
  );
}

const STATUSES: AppointmentStatus[] = [
  "pre_reservado",
  "confirmado",
  "realizado",
  "nao_compareceu",
  "cancelado",
];

function saveAppointment(
  db: Db,
  org: DbOrg,
  user: DbUser,
  input: Partial<AppointmentInput>,
  existing?: Db["appointments"][number],
): Result {
  const merged = {
    contactId: input.contactId ?? existing?.contactId,
    dealId: input.dealId !== undefined ? input.dealId : (existing?.dealId ?? null),
    professionalId: input.professionalId ?? existing?.professionalId,
    locationId: input.locationId ?? existing?.locationId,
    startsAt: input.startsAt ?? existing?.startsAt,
    durationMin: input.durationMin ?? existing?.durationMin ?? 60,
    subject: input.subject ?? existing?.subject ?? "",
    notes: input.notes !== undefined ? input.notes : (existing?.notes ?? null),
    status: input.status ?? existing?.status ?? "confirmado",
  };
  const contact = db.contacts.find((c) => c.id === merged.contactId && c.orgId === org.id);
  if (!contact) return invalid("contactId", "Escolha o contato");
  if (!db.members.some((m) => m.orgId === org.id && m.userId === merged.professionalId))
    return invalid("professionalId", "Escolha o profissional");
  if (!db.locations.some((l) => l.id === merged.locationId && l.orgId === org.id))
    return invalid("locationId", "Escolha a unidade");
  if (!merged.startsAt || Number.isNaN(new Date(merged.startsAt).getTime()))
    return invalid("startsAt", "Data inválida");
  if (!merged.subject.trim()) return invalid("subject", "Informe o assunto");
  if (!STATUSES.includes(merged.status)) return invalid("status", "Estado inválido");
  const timeChanged =
    !existing ||
    input.startsAt !== undefined ||
    input.durationMin !== undefined ||
    input.locationId !== undefined;
  if (
    timeChanged &&
    merged.status !== "cancelado" &&
    !input.confirmOutsideHours &&
    !insideHours(db, merged.locationId as string, merged.startsAt, merged.durationMin)
  ) {
    return fail(409, {
      error: "fora_do_horario",
      openingHours: hoursFor(db, merged.locationId as string, merged.startsAt),
    });
  }
  const hasGoogle = db.googleLinks.some((g) => g.userId === merged.professionalId);
  const a = existing ?? {
    id: newId("ag"),
    orgId: org.id,
    contactId: contact.id,
    dealId: null,
    professionalId: "",
    locationId: "",
    startsAt: "",
    durationMin: 60,
    subject: "",
    notes: null,
    status: "confirmado" as AppointmentStatus,
    sync: null,
  };
  Object.assign(a, {
    contactId: contact.id,
    dealId: merged.dealId ?? mainDeal(db, contact.id)?.id ?? null,
    professionalId: merged.professionalId,
    locationId: merged.locationId,
    startsAt: new Date(merged.startsAt).toISOString(),
    durationMin: merged.durationMin,
    subject: merged.subject.trim(),
    notes: merged.notes,
    status: merged.status,
    sync: hasGoogle ? { status: "pendente", error: null } : null,
  });
  if (!existing) db.appointments.push(a);
  const loc = db.locations.find((l) => l.id === a.locationId);
  db.timeline.push({
    id: newId("tl"),
    orgId: org.id,
    contactId: contact.id,
    dealId: a.dealId,
    type: "agendamento",
    occurredAt: nowIso(),
    author: { type: "user", id: user.id, name: user.name },
    data: {
      appointmentId: a.id,
      action: !existing ? "criado" : a.status === "cancelado" ? "cancelado" : "alterado",
      startsAt: a.startsAt,
      status: a.status,
      subject: a.subject,
      locationName: loc?.name ?? "",
    },
  } as DbTimeline);
  if (hasGoogle) {
    window.setTimeout(() => {
      a.sync = { status: "ok", error: null };
      publish({ type: "appointment.updated", appointmentId: a.id });
    }, 1500);
  }
  publish({ type: "appointment.updated", appointmentId: a.id });
  return existing ? ok(toAppointment(db, a)) : created(toAppointment(db, a));
}

on("POST", "/api/org/appointments", "org", ({ db, org, body, user }) =>
  saveAppointment(db, org, user, body as Partial<AppointmentInput>),
);
on("PATCH", "/api/org/appointments/:id", "org", ({ db, org, params, body, user }) => {
  const a = db.appointments.find((x) => x.id === params.id && x.orgId === org.id);
  return a ? saveAppointment(db, org, user, body as Partial<AppointmentInput>, a) : notFound();
});

/* Google Calendar (conta do usuário logado) */
const googleView = (db: Db, userId: string) => {
  const g = db.googleLinks.find((x) => x.userId === userId);
  return g
    ? {
        connected: true,
        email: g.email,
        calendarId: g.calendarId,
        calendarName: g.calendarName,
        lastSyncAt: g.lastSyncAt,
        lastError: g.lastError,
      }
    : {
        connected: false,
        email: null,
        calendarId: null,
        calendarName: null,
        lastSyncAt: null,
        lastError: null,
      };
};
const calendarsOf = (user: DbUser) => [
  { id: "primary", summary: user.name, primary: true },
  { id: "cal_clinica", summary: "Clínica Aurora – atendimentos", primary: false },
  { id: "cal_pessoal", summary: "Pessoal", primary: false },
];
on("GET", "/api/org/google", "org", ({ db, user }) => ok(googleView(db, user.id)));
on("GET", "/api/org/google/connect", "org", ({ db, user }) => {
  // No mock a "volta do Google" é imediata: o vínculo nasce aqui e a URL leva de volta à tela.
  if (!db.googleLinks.some((g) => g.userId === user.id)) {
    db.googleLinks.push({
      userId: user.id,
      email: user.email.replace("@", ".google@"),
      calendarId: "primary",
      calendarName: user.name,
      lastSyncAt: nowIso(),
      lastError: null,
    });
  }
  return ok({ url: "/configuracoes/minha-conta?google=conectado" });
});
on("GET", "/api/org/google/calendars", "org", ({ db, user }) =>
  db.googleLinks.some((g) => g.userId === user.id)
    ? ok(calendarsOf(user))
    : fail(409, { error: "google_not_connected" }),
);
on("PATCH", "/api/org/google", "org", ({ db, user, body }) => {
  const g = db.googleLinks.find((x) => x.userId === user.id);
  if (!g) return fail(409, { error: "google_not_connected" });
  const cal = calendarsOf(user).find((c) => c.id === body.calendarId);
  if (!cal) return invalid("calendarId", "Agenda inválida");
  g.calendarId = cal.id;
  g.calendarName = cal.summary;
  return ok(googleView(db, user.id));
});
on("DELETE", "/api/org/google", "org", ({ db, user }) => {
  const i = db.googleLinks.findIndex((x) => x.userId === user.id);
  if (i >= 0) db.googleLinks.splice(i, 1);
  return noContent();
});

/* Painel */
on("GET", "/api/org/dashboard", "org", ({ db, org, query }) => {
  const from = query.get("from");
  const to = query.get("to");
  if (!from || !to) return invalid("from", "Informe o período");
  return ok(
    computeDashboard(db, org, {
      from,
      to,
      pipelineId: query.get("pipelineId"),
      locationId: query.get("locationId"),
    }),
  );
});

/* Agentes (leitura para o admin) */
on("GET", "/api/org/agents", "admin", ({ db, org }) =>
  ok(db.agents.filter((a) => a.orgId === org.id).map((a) => toAgent(db, a))),
);

/* ── Superadmin ───────────────────────────────────────────────────────── */

const orgDetail = (db: Db, org: DbOrg) => ({
  ...toOrgSummary(db, org),
  limits: limitsOf(org),
  limitOverrides: org.limitOverrides,
  connections: db.connections
    .filter((c) => c.orgId === org.id)
    .map((c) => toConnection(db, org, c)),
  members: db.members.filter((m) => m.orgId === org.id).map((m) => toMember(db, m)),
  agents: db.agents.filter((a) => a.orgId === org.id).map((a) => toAgent(db, a, true)),
  pipelines: db.pipelines
    .filter((p) => p.orgId === org.id && !p.archivedAt)
    .map((p) => ({
      id: p.id,
      name: p.name,
      stages: [...p.stages]
        .sort((a, b) => a.order - b.order)
        .map((st) => ({ key: st.key, name: st.name })),
    })),
});

on("GET", "/api/superadmin/organizations", "superadmin", ({ db }) =>
  ok(db.orgs.map((o) => toOrgSummary(db, o)).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))),
);

on("POST", "/api/superadmin/organizations", "superadmin", ({ db, body }) => {
  const name = str(body.name)?.trim() ?? "";
  const slug = str(body.slug)?.trim() ?? "";
  const adminEmail = str(body.adminEmail)?.trim().toLowerCase() ?? "";
  const plan = body.plan as Plan;
  if (!name) return invalid("name", "Informe o nome");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))
    return invalid("slug", "Use letras minúsculas, números e hífens");
  if (db.orgs.some((o) => o.slug === slug)) return fail(409, { error: "slug_taken" });
  if (!(plan in PLAN_LIMITS)) return invalid("plan", "Escolha o plano");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail))
    return invalid("adminEmail", "E-mail inválido");
  const org: DbOrg = {
    id: newId("org"),
    name,
    slug,
    plan,
    timezone: str(body.timezone) ?? "America/Sao_Paulo",
    logoUrl: null,
    limitOverrides: {},
    createdAt: nowIso(),
  };
  db.orgs.push(org);
  db.invitations.push({
    id: newId("inv"),
    orgId: org.id,
    email: adminEmail,
    role: "admin",
    status: "pending",
    expiresAt: new Date(Date.now() + 7 * DAY).toISOString(),
    createdAt: nowIso(),
  });
  return created(toOrgSummary(db, org));
});

const findOrg = (db: Db, id: string | undefined) => db.orgs.find((o) => o.id === id);

on("GET", "/api/superadmin/organizations/:id", "superadmin", ({ db, params }) => {
  const org = findOrg(db, params.id);
  return org ? ok(orgDetail(db, org)) : notFound();
});

on("PATCH", "/api/superadmin/organizations/:id", "superadmin", ({ db, params, body }) => {
  const org = findOrg(db, params.id);
  if (!org) return notFound();
  if (body.plan && (body.plan as string) in PLAN_LIMITS) org.plan = body.plan as Plan;
  if (body.limitOverrides && typeof body.limitOverrides === "object")
    org.limitOverrides = body.limitOverrides as DbOrg["limitOverrides"];
  return ok(orgDetail(db, org));
});

on("POST", "/api/superadmin/organizations/:id/enter", "superadmin", ({ db, params }) => {
  const org = findOrg(db, params.id);
  if (!org) return notFound();
  setActiveOrg(org.id);
  return ok({ organizationId: org.id });
});

on(
  "POST",
  "/api/superadmin/organizations/:id/connections",
  "superadmin",
  ({ db, params, body }) => {
    const org = findOrg(db, params.id);
    if (!org) return notFound();
    // sem `provider` vale a Evolution; na Uazapi, `link` exige o token da instância
    const provider: ConnectionProvider | null =
      body.provider === undefined || body.provider === "evolution"
        ? "evolution"
        : body.provider === "uazapi"
          ? "uazapi"
          : null;
    if (!provider) return invalid("provider", "Escolha como conectar");
    if (body.mode !== "link" && body.mode !== "create")
      return invalid("mode", "Escolha criar ou vincular");
    const instanceName = str(body.instanceName)?.trim() ?? "";
    if (!INSTANCE_NAME_PATTERN.test(instanceName))
      return invalid("instanceName", "Use de 2 a 64 letras, números, _ ou -");
    // o token só é conferido aqui: o mock nunca o guarda nem o devolve
    if (provider === "uazapi" && body.mode === "link" && !(str(body.token)?.trim() ?? ""))
      return invalid("token", "Informe o token da instância");
    // o nome é único entre todas as organizações e provedores
    if (db.connections.some((c) => c.instanceName === instanceName))
      return fail(409, { error: "instance_taken" });
    const count = db.connections.filter((c) => c.orgId === org.id).length;
    if (count + 1 > limitsOf(org).whatsappConnections)
      return planLimit("whatsappConnections", count + 1);
    const c = {
      id: newId("c"),
      orgId: org.id,
      instanceName,
      provider,
      phone: null,
      profileName: null,
      status: "disconnected" as const,
      lastEventAt: null,
      createdAt: nowIso(),
    };
    db.connections.push(c);
    return created(toConnection(db, org, c));
  },
);

on("POST", "/api/superadmin/organizations/:id/agents", "superadmin", ({ db, params, body }) => {
  const org = findOrg(db, params.id);
  if (!org) return notFound();
  if (!limitsOf(org).agentApi) return planLimit("agentApi", true);
  const name = str(body.name)?.trim() ?? "";
  if (!name) return invalid("name", "Informe o nome do agente");
  const p = db.pipelines.find((x) => x.id === body.pipelineId && x.orgId === org.id);
  if (!p) return invalid("pipelineId", "Escolha o funil");
  const agent = {
    id: newId("agent"),
    orgId: org.id,
    name,
    pipelineId: p.id,
    stageMap: (body.stageMap as Record<string, string>) ?? {},
    fieldMap: (body.fieldMap as Record<string, string>) ?? {},
    active: true,
    lastEventAt: null,
    lastError: null,
  };
  db.agents.push(agent);
  return created(toAgent(db, agent, true));
});

/** Só o endereço do webhook do n8n (o mock não edita o resto do agente). */
on(
  "PATCH",
  "/api/superadmin/organizations/:id/agents/:agentId",
  "superadmin",
  ({ db, params, body }) => {
    const agent = db.agents.find((a) => a.id === params.agentId && a.orgId === params.id);
    if (!agent) return notFound();
    if (body.webhookUrl !== undefined) {
      const url = body.webhookUrl === null ? null : (str(body.webhookUrl)?.trim() ?? "");
      if (url !== null && !/^https:\/\/[^\s/@]+(\/\S*)?$/.test(url)) {
        return invalid("webhookUrl", "Use um endereço https, sem usuário e senha");
      }
      agent.webhookUrl = url;
    }
    if (typeof body.active === "boolean") agent.active = body.active;
    return ok(toAgent(db, agent, true));
  },
);

/** Segredo do webhook: aparece só nesta resposta. */
on(
  "POST",
  "/api/superadmin/organizations/:id/agents/:agentId/webhook-secret",
  "superadmin",
  ({ db, params }) => {
    const agent = db.agents.find((a) => a.id === params.agentId && a.orgId === params.id);
    if (!agent) return notFound();
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const secret = `nexo_wh_${[...bytes]
      .map((b) => BASE62[b % 62])
      .join("")
      .padEnd(43, "x")}`;
    agent.webhookSecretSet = true;
    return created({ secret });
  },
);

/** "Testar ligação": no mock, responde ok se estiver ligado (com `?n8n=fora`, 503). */
on(
  "POST",
  "/api/superadmin/organizations/:id/agents/:agentId/webhook-test",
  "superadmin",
  ({ db, params }) => {
    const agent = db.agents.find((a) => a.id === params.agentId && a.orgId === params.id);
    if (!agent) return notFound();
    if (!agent.webhookUrl || !agent.webhookSecretSet) {
      return fail(409, { error: "webhook_not_configured" });
    }
    const down = new URLSearchParams(window.location.search).get("n8n") === "fora";
    return ok(down ? { ok: false, error: "O n8n respondeu 503." } : { ok: true });
  },
);

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
on(
  "POST",
  "/api/superadmin/organizations/:id/agents/:agentId/keys",
  "superadmin",
  ({ db, params }) => {
    const agent = db.agents.find((a) => a.id === params.agentId && a.orgId === params.id);
    if (!agent) return notFound();
    const bytes = crypto.getRandomValues(new Uint8Array(40));
    const plain = `nexo_${[...bytes].map((b) => BASE62[b % 62]).join("")}`;
    const key = {
      id: newId("key"),
      agentId: agent.id,
      prefix: plain.slice(0, 12),
      createdAt: nowIso(),
      lastUsedAt: null,
      revokedAt: null,
    };
    db.apiKeys.push(key);
    return created({ id: key.id, prefix: key.prefix, plain });
  },
);

on(
  "DELETE",
  "/api/superadmin/organizations/:id/agents/:agentId/keys/:keyId",
  "superadmin",
  ({ db, params }) => {
    const key = db.apiKeys.find((k) => k.id === params.keyId && k.agentId === params.agentId);
    if (!key) return notFound();
    key.revokedAt = key.revokedAt ?? nowIso();
    return noContent();
  },
);

on("GET", "/api/superadmin/health", "superadmin", ({ db }) => {
  const orgRef = (id: string | null) => {
    const o = db.orgs.find((x) => x.id === id);
    return o ? { id: o.id, name: o.name } : null;
  };
  return ok({
    events: db.webhookEvents
      .filter((e) => e.error)
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
      .slice(0, 200)
      .map(({ orgId, ...e }) => ({ ...e, organization: orgRef(orgId) })),
    connections: db.connections.map((c) => ({
      organization: orgRef(c.orgId) ?? { id: c.orgId, name: "" },
      instanceName: c.instanceName,
      status: c.status,
      lastEventAt: c.lastEventAt,
    })),
    googleLinks: db.googleLinks.map((g) => {
      const m = db.members.find((x) => x.userId === g.userId);
      return {
        organization: orgRef(m?.orgId ?? null) ?? { id: "", name: "" },
        userName: userName(db, g.userId),
        lastSyncAt: g.lastSyncAt,
        lastError: g.lastError,
      };
    }),
    pendingEvents: (() => {
      const olderThanMinutes = 5;
      const limit = new Date(Date.now() - olderThanMinutes * 60_000).toISOString();
      const pending = db.webhookEvents
        .filter((e) => !e.processedAt && !e.error && e.receivedAt < limit)
        .map((e) => e.receivedAt)
        .sort();
      return { olderThanMinutes, count: pending.length, oldestReceivedAt: pending[0] ?? null };
    })(),
  });
});

on("POST", "/api/superadmin/health/reprocess/:eventId", "superadmin", ({ db, params }) => {
  const e = db.webhookEvents.find((x) => x.id === params.eventId);
  if (!e) return notFound();
  e.processedAt = nowIso();
  e.error = null;
  return ok({ id: e.id, processedAt: e.processedAt, error: null });
});

/* ── Entrada ──────────────────────────────────────────────────────────── */

function json(status: number, body: unknown): Response {
  if (status === 204 || body === undefined) return new Response(null, { status });
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function mockFetch(path: string, init: RequestInit = {}): Promise<Response> {
  startSimulation();
  const url = new URL(path, "http://mock.local");
  const method = (init.method ?? "GET").toUpperCase();
  await wait(150 + Math.random() * 200);

  let body: Record<string, unknown> = {};
  let form: FormData | null = null;
  if (init.body instanceof FormData) form = init.body;
  else if (typeof init.body === "string" && init.body) {
    try {
      body = JSON.parse(init.body) as Record<string, unknown>;
    } catch {
      return json(400, { error: "invalid_json" });
    }
  }

  const db = getDb();
  for (const [m, pattern, auth, handler] of routes) {
    if (m !== method) continue;
    const params = match(pattern, url.pathname);
    if (!params) continue;
    const user = currentUser(db);
    if (auth !== "none" && !user) return json(401, { error: "unauthorized" });
    let org: DbOrg | undefined;
    let role: MemberRole = "usuario";
    if (user && (auth === "org" || auth === "admin")) {
      const ctx = currentOrg(db, user);
      if (!ctx) return json(403, { error: "no_organization" });
      org = ctx.org;
      role = ctx.role;
      if (auth === "admin" && role !== "admin") return json(403, { error: "forbidden" });
    }
    if (auth === "superadmin" && user?.role !== "superadmin")
      return json(403, { error: "forbidden" });
    if (auth === "superadmin" && !user?.twoFactorEnabled)
      return json(403, { error: "two_factor_required" });
    try {
      const res = handler({
        db,
        params,
        query: url.searchParams,
        body,
        form,
        user: user as DbUser,
        org: org as DbOrg,
        role,
      });
      return json(res.status, res.body);
    } catch (error) {
      console.error("Erro no mock", method, url.pathname, error);
      return json(500, { error: "internal" });
    }
  }
  return json(404, { error: "not_found" });
}
