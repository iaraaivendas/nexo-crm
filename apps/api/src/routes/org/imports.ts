import { parseCsvTable } from "@nexo/shared";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import {
  applyContactImport,
  contactMappingSchema,
  contactTotals,
  planContactImport,
  previewRows,
} from "../../imports/contacts.ts";
import {
  historyBodySchema,
  importHistory,
  MAX_IMPORT_CONTENT,
  previewHistory,
} from "../../imports/history.ts";
import { orgTx, requireOrg, requireRole } from "../../plugins/org-context.ts";

/**
 * Tela de importação (só admin). O navegador lê o arquivo e manda o texto; a API processa e
 * descarta: nenhuma cópia é guardada e nada do conteúdo vai para o log.
 */
const route = { preHandler: requireRole("admin"), bodyLimit: MAX_IMPORT_CONTENT * 2 };
const content = z.string().max(MAX_IMPORT_CONTENT);
const contactsBody = z.object({ content, mapping: contactMappingSchema });

export const importRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);

  app.post("/api/org/imports/contacts/preview", route, async (request, reply) => {
    const body = contactsBody.parse(request.body);
    const table = parseCsvTable(body.content);
    const rows = await orgTx(request, (tx) =>
      planContactImport(tx, request.org.id, table, body.mapping),
    );
    reply.header("cache-control", "no-store");
    return { totals: contactTotals(rows), rows: previewRows(rows) };
  });

  app.post("/api/org/imports/contacts", route, async (request, reply) => {
    const body = contactsBody.parse(request.body);
    const table = parseCsvTable(body.content);
    const totals = await orgTx(request, async (tx) => {
      const rows = await planContactImport(tx, request.org.id, table, body.mapping);
      await applyContactImport(tx, rows);
      return contactTotals(rows);
    });
    reply.header("cache-control", "no-store");
    return { totals };
  });

  app.post("/api/org/imports/history/preview", route, async (request, reply) => {
    const body = historyBodySchema.parse(request.body);
    const preview = await orgTx(request, (tx) => previewHistory(tx, body, request.org.timezone));
    reply.header("cache-control", "no-store");
    return preview;
  });

  app.post("/api/org/imports/history", route, async (request, reply) => {
    const body = historyBodySchema.parse(request.body);
    const totals = await orgTx(request, (tx) =>
      importHistory(tx, request.org.id, body, request.org.timezone),
    );
    reply.header("cache-control", "no-store");
    return { totals };
  });
};
