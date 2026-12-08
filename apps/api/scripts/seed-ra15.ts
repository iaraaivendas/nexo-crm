import * as schema from "@nexo/db";
import { and, eq, isNull } from "drizzle-orm";

const ANA_PIPELINE = "Atendimento Ana";

/**
 * Cria o funil "Atendimento Ana" (etapas RA-15, padrão, card automático) numa organização.
 * Idempotente: se o funil ativo já existe, devolve o dele sem gravar nada.
 */
export async function seedRa15(db: schema.Db, organizationId: string) {
  const [org] = await schema.withSuperadmin(db, (tx) =>
    tx
      .select({ id: schema.organization.id })
      .from(schema.organization)
      .where(eq(schema.organization.id, organizationId)),
  );
  if (!org) throw new Error(`A organização ${organizationId} não existe.`);
  return schema.withOrg(db, organizationId, async (tx) => {
    const p = schema.pipelines;
    const [existing] = await tx
      .select({ id: p.id })
      .from(p)
      .where(and(eq(p.name, ANA_PIPELINE), isNull(p.archivedAt)));
    if (existing) return { created: false, pipelineId: existing.id };
    const pipeline = await schema.seedPipelineRa15(tx, organizationId);
    return { created: true, pipelineId: pipeline.id };
  });
}

if (process.argv[1]?.endsWith("seed-ra15.ts")) {
  const organizationId = process.argv[2];
  if (!organizationId) throw new Error("Uso: seed:ra15 <id da organização>");
  const { loadConfig } = await import("../src/config.ts");
  const db = schema.createDb(loadConfig().databaseUrl);
  try {
    const result = await seedRa15(db, organizationId);
    console.log(
      result.created
        ? `Funil "${ANA_PIPELINE}" criado: ${result.pipelineId}`
        : `Funil "${ANA_PIPELINE}" já existia: ${result.pipelineId}`,
    );
  } finally {
    await db.$client.end();
  }
}
