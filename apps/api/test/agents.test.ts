import * as schema from "@nexo/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { authenticateApiKey } from "../src/lib/api-keys.ts";
import {
  createTestApp,
  memberSession,
  seedOrganization,
  superadminSession,
  type TestContext,
} from "./helpers.ts";

let ctx: TestContext;
let sa: string;

beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp();
  sa = await superadminSession(ctx);
});
afterAll(() => ctx.close());

async function orgWithPipeline(plan: string) {
  const org = await seedOrganization(ctx.db, { plan });
  const pipeline = await schema.withOrg(ctx.db, org.id, (tx) =>
    schema.seedPipelineRa15(tx, org.id),
  );
  return { orgId: org.id, pipelineId: pipeline.id };
}

const call = (
  method: "GET" | "POST" | "PATCH" | "DELETE",
  url: string,
  payload?: unknown,
  cookie = sa,
) =>
  ctx.app.inject({
    method,
    url,
    headers: { cookie },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });

describe("agentes", () => {
  it("no Essencial → 403 plan_limit pedindo o Profissional", async () => {
    const { orgId, pipelineId } = await orgWithPipeline("essencial");
    const res = await call("POST", `/api/superadmin/organizations/${orgId}/agents`, {
      name: "Ana",
      pipelineId,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({
      error: "plan_limit",
      limit: "agentApi",
      requiredPlan: "profissional",
    });
  });

  it("no Profissional → 201 com o mapa padrão da Ana; admin da org lê, usuário não", async () => {
    const { orgId, pipelineId } = await orgWithPipeline("profissional");
    const res = await call("POST", `/api/superadmin/organizations/${orgId}/agents`, {
      name: "Ana",
      pipelineId,
      fieldMap: { procedimento: "procedimento" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      name: "Ana",
      pipeline: { id: pipelineId, name: "Atendimento Ana" },
      stageMap: { novo: "novo", pre_reservado: "pre_reservado", no_show: "no_show" },
      fieldMap: { procedimento: "procedimento" },
      active: true,
      lastEventAt: null,
      lastError: null,
      keys: [],
    });
    expect(Object.keys(res.json().stageMap)).toHaveLength(8);

    const admin = await memberSession(ctx, orgId, "admin@exemplo.com", "admin");
    const list = await call("GET", "/api/org/agents", undefined, admin.cookie);
    expect(list.statusCode).toBe(200);
    expect(list.json()).toHaveLength(1);
    const user = await memberSession(ctx, orgId, "usuario@exemplo.com", "usuario");
    expect((await call("GET", "/api/org/agents", undefined, user.cookie)).statusCode).toBe(403);
    expect(
      (
        await call(
          "POST",
          `/api/superadmin/organizations/${orgId}/agents`,
          { name: "X", pipelineId },
          admin.cookie,
        )
      ).statusCode,
    ).toBe(403);
  });

  it("mapa para etapa inexistente ou funil de outra org → 422", async () => {
    const { orgId, pipelineId } = await orgWithPipeline("profissional");
    const other = await orgWithPipeline("profissional");
    const bad = await call("POST", `/api/superadmin/organizations/${orgId}/agents`, {
      name: "Ana",
      pipelineId,
      stageMap: { agendado: "agendado" },
    });
    expect(bad.statusCode).toBe(422);
    const foreign = await call("POST", `/api/superadmin/organizations/${orgId}/agents`, {
      name: "Ana",
      pipelineId: other.pipelineId,
    });
    expect(foreign.statusCode).toBe(422);
  });
});

describe("chaves de API", () => {
  it("texto puro sai uma vez; a lista só tem o prefixo; revogada não autentica", async () => {
    const { orgId, pipelineId } = await orgWithPipeline("profissional");
    const agent = (
      await call("POST", `/api/superadmin/organizations/${orgId}/agents`, {
        name: "Ana",
        pipelineId,
      })
    ).json();
    const res = await call(
      "POST",
      `/api/superadmin/organizations/${orgId}/agents/${agent.id}/keys`,
    );
    expect(res.statusCode).toBe(201);
    const { id, prefix, plain } = res.json();
    expect(plain).toMatch(/^nexo_[0-9A-Za-z]{40}$/);
    expect(prefix).toBe(plain.slice(0, 12));

    const listed = await call("GET", `/api/superadmin/organizations/${orgId}/agents`);
    expect(listed.body).not.toContain(plain);
    expect(listed.json()[0].keys).toEqual([
      { id, prefix, createdAt: expect.any(String), lastUsedAt: null, revokedAt: null },
    ]);

    expect(await authenticateApiKey(ctx.db, plain)).toEqual({ orgId, agentId: agent.id });
    const [row] = await schema.withSuperadmin(ctx.db, (tx) =>
      tx.select().from(schema.apiKeys).where(eq(schema.apiKeys.id, id)),
    );
    expect(row?.lastUsedAt).not.toBeNull();
    expect(row?.hash).not.toBe(plain);
    expect(await authenticateApiKey(ctx.db, `${plain.slice(0, -1)}x`)).toBeNull();

    const del = await call(
      "DELETE",
      `/api/superadmin/organizations/${orgId}/agents/${agent.id}/keys/${id}`,
    );
    expect(del.statusCode).toBe(204);
    expect(await authenticateApiKey(ctx.db, plain)).toBeNull();
    const after = await call("GET", `/api/superadmin/organizations/${orgId}/agents`);
    expect(after.json()[0].keys[0].revokedAt).not.toBeNull();
  });

  it("desativar o agente pelo superadmin", async () => {
    const { orgId, pipelineId } = await orgWithPipeline("profissional");
    const agent = (
      await call("POST", `/api/superadmin/organizations/${orgId}/agents`, {
        name: "Ana",
        pipelineId,
      })
    ).json();
    const res = await call("PATCH", `/api/superadmin/organizations/${orgId}/agents/${agent.id}`, {
      active: false,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().active).toBe(false);
  });
});
