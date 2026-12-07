import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../src/client.ts";
import { contacts, organization } from "../src/schema/index.ts";
import { withOrg, withSuperadmin } from "../src/with-org.ts";
import { TEST_DATABASE_URL, truncateAll } from "./setup.ts";

const db = createDb(TEST_DATABASE_URL);
afterAll(() => db.$client.end());

async function org(name: string) {
  const id = randomUUID();
  await db
    .insert(organization)
    .values({ id, name, slug: `s-${id.slice(0, 8)}`, createdAt: new Date() });
  return id;
}

let a: string;
let b: string;
beforeEach(async () => {
  await truncateAll(db);
  a = await org("A");
  b = await org("B");
  await withOrg(db, a, (tx) =>
    tx.insert(contacts).values({ organizationId: a, name: "Contato A", phone: "+5551900000001" }),
  );
  await withOrg(db, b, (tx) =>
    tx.insert(contacts).values({ organizationId: b, name: "Contato B", phone: "+5551900000002" }),
  );
});

describe("RLS por organização", () => {
  it("dentro de withOrg(A) só vê contatos de A", async () => {
    const rows = await withOrg(db, a, (tx) => tx.select().from(contacts));
    expect(rows.map((r) => r.name)).toEqual(["Contato A"]);
  });

  it("inserir com organization_id de B dentro de withOrg(A) falha", async () => {
    await expect(
      withOrg(db, a, (tx) =>
        tx.insert(contacts).values({ organizationId: b, name: "Invasor", phone: "+5551900000003" }),
      ),
    ).rejects.toThrow();
  });

  it("fora de withOrg não vê nada", async () => {
    const rows = await db.select().from(contacts);
    expect(rows).toEqual([]);
  });

  it("withSuperadmin vê todas as organizações", async () => {
    const rows = await withSuperadmin(db, (tx) => tx.select().from(contacts));
    expect(rows).toHaveLength(2);
  });

  it("o papel do app não é superusuário", async () => {
    const { rows } = await db.execute<{ rolsuper: boolean }>(
      sql`select rolsuper from pg_roles where rolname = current_user`,
    );
    expect(rows[0]?.rolsuper).toBe(false);
  });
});
