import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../src/client.ts";
import * as schema from "../src/schema/index.ts";
import { withOrg } from "../src/with-org.ts";
import { TEST_DATABASE_URL, truncateAll } from "./setup.ts";

const db = createDb(TEST_DATABASE_URL);
afterAll(() => db.$client.end());

let orgId: string;

beforeEach(async () => {
  await truncateAll(db);
  orgId = randomUUID();
  await db
    .insert(schema.organization)
    .values({ id: orgId, name: "Org", slug: `s-${orgId.slice(0, 8)}`, createdAt: new Date() });
});

describe("provedor da conexão de WhatsApp", () => {
  it("conexão nova sem provider fica como evolution", async () => {
    const row = await withOrg(db, orgId, async (tx) => {
      const [conn] = await tx
        .insert(schema.whatsappConnections)
        .values({ organizationId: orgId, instanceName: "nexo-evo" })
        .returning();
      return conn;
    });
    expect(row?.provider).toBe("evolution");
    expect(row?.credentialsEncrypted).toBeNull();
    expect(row?.webhookSecretEncrypted).toBeNull();
  });

  it("conexão uazapi guarda token e segredo cifrados", async () => {
    const id = await withOrg(db, orgId, async (tx) => {
      const [conn] = await tx
        .insert(schema.whatsappConnections)
        .values({
          organizationId: orgId,
          instanceName: "nexo-uaz",
          provider: "uazapi",
          credentialsEncrypted: "v1:token-cifrado",
          webhookSecretEncrypted: "v1:segredo-cifrado",
        })
        .returning();
      return conn?.id ?? "";
    });
    const [back] = await withOrg(db, orgId, (tx) =>
      tx.select().from(schema.whatsappConnections).where(eq(schema.whatsappConnections.id, id)),
    );
    expect(back).toMatchObject({
      provider: "uazapi",
      credentialsEncrypted: "v1:token-cifrado",
      webhookSecretEncrypted: "v1:segredo-cifrado",
    });
  });
});
