/**
 * Servidor do e2e "real" da interface (apps/web/e2e-real): a API de verdade sobre o banco
 * de teste, com tempo real ligado e uma Evolution falsa que nunca sai da máquina.
 * Sobe na porta 3000 (o proxy do Vite aponta para ela) e abre um controle em 3001 para o
 * teste simular uma mensagem recebida. Uso: `pnpm --filter @nexo/api e2e:server`.
 *
 * Assumir cala a Ana: um n8n falso em 3002 recebe os avisos e pode ser desligado pelo
 * controle (`POST /n8n`); a entrega do worker roda aqui mesmo, a cada meio segundo.
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import * as schema from "@nexo/db";
import type { EvolutionClient } from "@nexo/evolution";
import { eq, sql } from "drizzle-orm";
import prepareTestDatabase from "../../../packages/db/test/global-setup.ts";
import { deliverAgentNotices } from "../../worker/src/agent/deliver-notices.ts";
import { createTestApp, memberSession, seedOrganization } from "./helpers.ts";

export const E2E_ADMIN = { email: "admin@exemplo.com", name: "Admin Teste" };
const N8N_PORT = 3002;
const N8N_SECRET = "nexo_wh_e2e-segredo-de-teste";

const SEND_DELAY_MS = 800;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Envio sempre "dá certo" depois de um instante, para a tela mostrar Enviando → Enviada.
const fakeEvolution = {
  async sendText() {
    await wait(SEND_DELAY_MS);
    return { waMessageId: `E2E-${randomUUID()}` };
  },
  async sendMedia() {
    await wait(SEND_DELAY_MS);
    return { waMessageId: `E2E-${randomUUID()}` };
  },
} as unknown as EvolutionClient;

// cria o banco de teste e aplica as migrations, como a preparação do vitest
await prepareTestDatabase();
const ctx = await createTestApp({ evolution: fakeEvolution, withRealtime: true });
const org = await seedOrganization(ctx.db, { name: "Clínica E2E" });
await memberSession(ctx, org.id, E2E_ADMIN.email, "admin");
await ctx.db
  .update(schema.user)
  .set({ name: E2E_ADMIN.name })
  .where(eq(schema.user.email, E2E_ADMIN.email));

const seeded = await schema.withOrg(ctx.db, org.id, async (tx) => {
  const ra15 = await schema.seedPipelineRa15(tx, org.id);
  await schema.createPipeline(tx, org.id, { name: "Vendas" });
  const [conn] = await tx
    .insert(schema.whatsappConnections)
    .values({ organizationId: org.id, instanceName: "nexo-e2e", status: "connected" })
    .returning();
  if (!conn) throw new Error("sem conexão");
  const conversations: string[] = [];
  // Ana ligada ao n8n falso (http só aqui: a rota do Superadmin exige https).
  await tx.insert(schema.agents).values({
    organizationId: org.id,
    name: "Ana",
    pipelineId: ra15.id,
    webhookUrl: `http://localhost:${N8N_PORT}/webhook/nexo-assumir`,
    webhookSecretEncrypted: ctx.app.cipher.encrypt(N8N_SECRET),
  });
  // A terceira conversa é só do teste de Assumir, para não mexer nas outras.
  for (const [i, name] of ["Joana Lima", "Carla Dias", "Bruna Teste"].entries()) {
    const [contact] = await tx
      .insert(schema.contacts)
      .values({ organizationId: org.id, name, phone: `+555190000000${i + 1}`, origin: "whatsapp" })
      .returning();
    if (!contact) throw new Error("sem contato");
    const sentAt = new Date(Date.now() - (30 + i) * 60_000);
    const text = `Oi, sou a ${name.split(" ")[0]}`;
    const [conv] = await tx
      .insert(schema.conversations)
      .values({
        organizationId: org.id,
        connectionId: conn.id,
        contactId: contact.id,
        status: "aberta",
        unread: 1,
        awaitingSince: sentAt,
        lastMessageAt: sentAt,
        lastMessagePreview: text,
      })
      .returning();
    if (!conv) throw new Error("sem conversa");
    await tx.insert(schema.messages).values({
      organizationId: org.id,
      conversationId: conv.id,
      connectionId: conn.id,
      waMessageId: `IN-${randomUUID()}`,
      direction: "in",
      author: "contact",
      type: "text",
      text,
      sentAt,
    });
    await schema.ensureAutoDeal(tx, org.id, contact.id, conv.id);
    conversations.push(conv.id);
  }
  return { connectionId: conn.id, conversations };
});

/** Mensagem recebida do contato, como o worker grava ao processar o webhook. */
async function receive(conversationId: string, text: string) {
  const messageId = await schema.withOrg(ctx.db, org.id, async (tx) => {
    const now = new Date();
    const [msg] = await tx
      .insert(schema.messages)
      .values({
        organizationId: org.id,
        conversationId,
        connectionId: seeded.connectionId,
        waMessageId: `IN-${randomUUID()}`,
        direction: "in",
        author: "contact",
        type: "text",
        text,
        sentAt: now,
      })
      .returning({ id: schema.messages.id });
    await tx
      .update(schema.conversations)
      .set({
        unread: sql`${schema.conversations.unread} + 1`,
        lastMessageAt: now,
        lastMessagePreview: text,
        awaitingSince: sql`coalesce(${schema.conversations.awaitingSince}, ${now})`,
      })
      .where(eq(schema.conversations.id, conversationId));
    return msg?.id ?? "";
  });
  await ctx.realtime?.publish(org.id, {
    type: "message.created",
    conversationId,
    messageId,
    direction: "in",
  });
}

/** n8n falso: responde 200 depois de "gravar", ou 503 quando desligado pelo controle. */
const n8n = { up: true, received: [] as { auth: string | null; body: unknown }[] };
const fakeN8n = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
  });
  req.on("end", () => {
    if (!n8n.up) {
      res.writeHead(503).end();
      return;
    }
    n8n.received.push({ auth: req.headers.authorization ?? null, body: JSON.parse(body || "{}") });
    res.writeHead(200).end();
  });
});

// A entrega do worker, aqui no mesmo processo (retentativa curta para o teste não esperar).
let delivering = false;
const deliverLoop = setInterval(async () => {
  if (delivering) return;
  delivering = true;
  try {
    await deliverAgentNotices({
      db: ctx.db,
      cipher: ctx.app.cipher,
      publish: async (orgId, event) => {
        await ctx.realtime?.publish(orgId, event);
      },
      retryBaseMs: 1_000,
    });
  } catch (error) {
    console.error("[e2e-server] entrega dos avisos falhou", error);
  } finally {
    delivering = false;
  }
}, 500);

const control = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
  });
  req.on("end", async () => {
    try {
      if (req.method === "GET" && req.url === "/state") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ organizationId: org.id, conversations: seeded.conversations }));
        return;
      }
      if (req.method === "GET" && req.url === "/n8n") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(n8n));
        return;
      }
      if (req.method === "POST" && req.url === "/n8n") {
        n8n.up = (JSON.parse(body) as { up: boolean }).up;
        res.writeHead(204).end();
        return;
      }
      if (req.method === "POST" && req.url === "/receive") {
        const { conversationId, text } = JSON.parse(body) as {
          conversationId: string;
          text: string;
        };
        await receive(conversationId, text);
        res.writeHead(204).end();
        return;
      }
      res.writeHead(404).end();
    } catch (error) {
      res.writeHead(500).end(String(error));
    }
  });
});

await ctx.app.listen({ port: 3000, host: "localhost" });
control.listen(3001, "localhost");
fakeN8n.listen(N8N_PORT, "localhost");
console.log("e2e-server pronto: API em :3000, controle em :3001");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    control.close();
    fakeN8n.close();
    clearInterval(deliverLoop);
    await ctx.close();
    process.exit(0);
  });
}
