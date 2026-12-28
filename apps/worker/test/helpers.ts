import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import * as schema from "@nexo/db";
import { createDb, type Db } from "@nexo/db";
import { TEST_DATABASE_URL, truncateAll } from "@nexo/db/test";
import type { RealtimeEvent } from "@nexo/shared";
import { eq, sql } from "drizzle-orm";
import type { EvolutionPayload } from "../src/evolution/types.ts";

export function testDb(): Db {
  return createDb(TEST_DATABASE_URL, { max: 5 });
}

export interface Published {
  orgId: string;
  event: RealtimeEvent;
}

export function fakePublisher() {
  const published: Published[] = [];
  return {
    published,
    publish: async (orgId: string, event: RealtimeEvent) => {
      published.push({ orgId, event });
    },
  };
}

export async function seedConnection(db: Db, status: schema.ConnectionStatus = "disconnected") {
  await truncateAll(db);
  const orgId = randomUUID();
  await db.insert(schema.organization).values({
    id: orgId,
    name: "Clínica Teste",
    slug: `o-${orgId.slice(0, 8)}`,
    plan: "premium",
    createdAt: new Date(),
  });
  const [conn] = await schema.withOrg(db, orgId, (tx) =>
    tx
      .insert(schema.whatsappConnections)
      .values({ organizationId: orgId, instanceName: "nexo-dev", status })
      .returning(),
  );
  if (!conn) throw new Error("sem conexão");
  return { orgId, conn };
}

export async function seedEvent(
  db: Db,
  orgId: string,
  connectionId: string,
  payload: Record<string, unknown>,
) {
  const [row] = await schema.withOrg(db, orgId, (tx) =>
    tx
      .insert(schema.webhookEvents)
      .values({
        organizationId: orgId,
        source: "evolution",
        connectionId,
        event: String(payload.event),
        instance: String(payload.instance),
        payload,
      })
      .returning(),
  );
  if (!row) throw new Error("sem evento");
  return row;
}

export async function reloadConnection(db: Db, id: string) {
  const t = schema.whatsappConnections;
  const [row] = await schema.withSuperadmin(db, (tx) => tx.select().from(t).where(eq(t.id, id)));
  return row;
}

export async function reloadEvent(db: Db, id: string) {
  const t = schema.webhookEvents;
  const [row] = await schema.withSuperadmin(db, (tx) => tx.select().from(t).where(eq(t.id, id)));
  return row;
}

/** Payload de exemplo da Evolution em test/fixtures/evolution/<name>.json. */
export function fixture(name: string): EvolutionPayload {
  return JSON.parse(
    readFileSync(new URL(`./fixtures/evolution/${name}.json`, import.meta.url), "utf8"),
  );
}

/** Espera alguma consulta deste banco ficar parada esperando lock (corrida entre transações). */
export async function waitForLockWait(db: Db, timeoutMs = 25_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { rows } = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`,
    );
    if ((rows[0]?.n ?? 0) > 0) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("nenhuma consulta ficou esperando lock");
}

/** Erro do Postgres como o drizzle entrega: DrizzleQueryError com o erro do pg em `cause`. */
export function pgError(code: string, message = `erro ${code}`) {
  return new Error("Failed query: ...", { cause: Object.assign(new Error(message), { code }) });
}

/**
 * O mesmo banco, mas a transação de número `failOn` (1, 2, ...) falha com `error`
 * antes de começar: simula queda ou deadlock no meio do processamento.
 */
export function flakyDb(db: Db, failOn: number, error: Error): Db {
  let calls = 0;
  return new Proxy(db, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop !== "transaction" || typeof value !== "function") return value;
      return (...args: unknown[]) => {
        calls += 1;
        if (calls === failOn) return Promise.reject(error);
        return value.apply(receiver, args);
      };
    },
  });
}

/** Conexão da Uazapi: a mesma de `seedConnection`, com `provider: "uazapi"`. */
export async function seedUazapiConnection(db: Db, status: schema.ConnectionStatus = "connected") {
  const seeded = await seedConnection(db, status);
  const t = schema.whatsappConnections;
  const [conn] = await schema.withOrg(db, seeded.orgId, (tx) =>
    tx.update(t).set({ provider: "uazapi" }).where(eq(t.id, seeded.conn.id)).returning(),
  );
  if (!conn) throw new Error("sem conexão");
  return { orgId: seeded.orgId, conn };
}

/** Payload de exemplo da Uazapi em test/fixtures/uazapi/<name>.json (com o `token` que ela manda). */
export function uazapiFixture(name: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(new URL(`./fixtures/uazapi/${name}.json`, import.meta.url), "utf8"),
  );
}

/** Evento da Uazapi como a API grava: sem o `token` da instância (a API o tira antes do insert). */
export async function seedUazapiEvent(
  db: Db,
  orgId: string,
  connectionId: string,
  payload: Record<string, unknown>,
) {
  const { token: _token, ...stored } = payload;
  const [row] = await schema.withOrg(db, orgId, (tx) =>
    tx
      .insert(schema.webhookEvents)
      .values({
        organizationId: orgId,
        source: "uazapi",
        connectionId,
        event: String(stored.EventType),
        instance: typeof stored.instanceName === "string" ? stored.instanceName : null,
        payload: stored,
      })
      .returning(),
  );
  if (!row) throw new Error("sem evento");
  return row;
}
