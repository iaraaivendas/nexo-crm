import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import * as schema from "@nexo/db";
import { createDb, type Db } from "@nexo/db";
import { TEST_DATABASE_URL, truncateAll } from "@nexo/db/test";
import type { RealtimeEvent } from "@nexo/shared";
import { eq } from "drizzle-orm";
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
