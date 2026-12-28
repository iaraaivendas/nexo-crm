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
import {
  ImportRecorder,
  listImports,
  previewUndo,
  undoImport,
  undoKey,
} from "../../imports/undo.ts";
import { orgTx, requireOrg, requireRole } from "../../plugins/org-context.ts";

/**
 * Tela de importação (só admin). O navegador lê o arquivo e manda o texto; a API processa e
 * descarta: nenhuma cópia é guardada e nada do conteúdo vai para o log. Cada importação vira
 * um lote que pode ser desfeito por 7 dias; o lote guarda só ids e marcas, nunca o conteúdo.
 */
const route = { preHandler: requireRole("admin"), bodyLimit: MAX_IMPORT_CONTENT * 2 };
const content = z.string().max(MAX_IMPORT_CONTENT);
const contactsBody = z.object({ content, mapping: contactMappingSchema });

export const importRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", requireOrg);
  const key = undoKey(app.config.encryptionKey);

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
    const result = await orgTx(request, async (tx) => {
      const rows = await planContactImport(tx, request.org.id, table, body.mapping);
      const recorder = new ImportRecorder(key);
      const changed = await applyContactImport(tx, rows, recorder);
      const totals = contactTotals(rows);
      const meta = {
        kind: "contatos",
        format: "csv",
        createdBy: request.user?.id ?? null,
        totals,
      } as const;
      return { totals, batchId: await recorder.save(tx, request.org.id, meta, changed) };
    });
    reply.header("cache-control", "no-store");
    return result;
  });

  app.post("/api/org/imports/history/preview", route, async (request, reply) => {
    const body = historyBodySchema.parse(request.body);
    const preview = await orgTx(request, (tx) => previewHistory(tx, body, request.org.timezone));
    reply.header("cache-control", "no-store");
    return preview;
  });

  app.post("/api/org/imports/history", route, async (request, reply) => {
    const body = historyBodySchema.parse(request.body);
    const result = await orgTx(request, async (tx) => {
      const recorder = new ImportRecorder(key);
      const totals = await importHistory(tx, request.org.id, body, request.org.timezone, recorder);
      const meta = {
        kind: "historico" as const,
        format: body.format,
        createdBy: request.user?.id ?? null,
        totals,
      };
      return { totals, batchId: await recorder.save(tx, request.org.id, meta, totals.novas > 0) };
    });
    reply.header("cache-control", "no-store");
    return result;
  });

  app.get("/api/org/imports", route, async (request, reply) => {
    const items = await orgTx(request, (tx) => listImports(tx));
    reply.header("cache-control", "no-store");
    return { items };
  });

  app.post("/api/org/imports/:id/undo/preview", route, async (request, reply) => {
    const { id } = request.params as { id: string };
    const summary = await orgTx(request, (tx) => previewUndo(tx, id, key));
    reply.header("cache-control", "no-store");
    return summary;
  });

  app.post("/api/org/imports/:id/undo", route, async (request, reply) => {
    const { id } = request.params as { id: string };
    const summary = await orgTx(request, (tx) => undoImport(tx, id, request.user?.id ?? null, key));
    reply.header("cache-control", "no-store");
    return summary;
  });
};
