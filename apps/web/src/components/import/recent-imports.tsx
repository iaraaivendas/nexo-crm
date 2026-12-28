import { History } from "lucide-react";
import { useId, useState } from "react";
import { useImportBatches } from "../../features/imports/api.ts";
import type { ImportBatchItem } from "../../features/imports/types.ts";
import { formatDate, formatDateTime } from "../../lib/format.ts";
import { CfgCard } from "../config/parts.tsx";
import { EmptyState, ErrorState } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { SkeletonLines } from "../ui/reveal.tsx";
import { plural } from "./read-file.ts";
import { UndoDialog } from "./undo-dialog.tsx";

const KIND_LABEL = {
  contatos: "Contatos (planilha)",
  whatsapp: "Histórico do WhatsApp (.txt)",
  csv: "Histórico em planilha (CSV)",
};

export const batchLabel = (b: Pick<ImportBatchItem, "kind" | "format">) =>
  b.kind === "contatos" ? KIND_LABEL.contatos : KIND_LABEL[b.format];

function totalsText(b: ImportBatchItem) {
  const t = b.totals;
  if (b.kind === "historico") return plural(t.novas ?? 0, "mensagem", "mensagens");
  const parts = [plural(t.criar ?? 0, "contato criado", "contatos criados")];
  if (t.atualizar) parts.push(plural(t.atualizar, "atualizado", "atualizados"));
  return parts.join(", ");
}

function statusText(b: ImportBatchItem) {
  if (b.status === "desfeita") {
    const who = b.undoneByName ? ` por ${b.undoneByName}` : "";
    return b.undoneAt ? `Desfeita em ${formatDateTime(b.undoneAt)}${who}` : "Desfeita";
  }
  return b.canUndo
    ? `Dá para desfazer até ${formatDate(b.undoUntil)}`
    : "Prazo para desfazer encerrado";
}

/** As últimas importações, com o botão de desfazer enquanto o prazo de 7 dias vale. */
export function RecentImports() {
  const id = useId();
  const batches = useImportBatches();
  const [undoing, setUndoing] = useState<string | null>(null);
  const items = batches.data?.items ?? [];

  return (
    <CfgCard
      labelledBy={`${id}-titulo`}
      title="Últimas importações"
      description="Cada importação pode ser desfeita por 7 dias. Sai só o que ela gravou."
    >
      {batches.isError ? (
        <ErrorState error={batches.error} onRetry={() => void batches.refetch()} />
      ) : batches.isLoading ? (
        <SkeletonLines rows={2} height={56} />
      ) : items.length ? (
        <ul className="cfg-list" aria-label="Últimas importações">
          {items.map((b) => (
            <li key={b.id} className="imp-batch">
              <div className="imp-batch-main">
                <strong>{batchLabel(b)}</strong>
                <span className="muted">
                  {formatDateTime(b.createdAt)}
                  {b.createdByName ? ` · ${b.createdByName}` : ""} · {totalsText(b)}
                </span>
                <span className={b.status === "desfeita" ? "chip chip-mute" : "chip chip-ok"}>
                  {statusText(b)}
                </span>
              </div>
              {b.canUndo ? (
                <Button
                  aria-label={`Desfazer importação: ${batchLabel(b)}, ${formatDateTime(b.createdAt)}`}
                  onClick={() => setUndoing(b.id)}
                >
                  Desfazer
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={History}
          title="Nenhuma importação ainda"
          text="Cada importação aparece aqui e pode ser desfeita por 7 dias."
        />
      )}
      <UndoDialog batchId={undoing} onClose={() => setUndoing(null)} />
    </CfgCard>
  );
}
