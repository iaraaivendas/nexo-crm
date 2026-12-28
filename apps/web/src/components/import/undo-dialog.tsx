import { useUndoImport, useUndoPreview } from "../../features/imports/api.ts";
import type { UndoSummary } from "../../features/imports/types.ts";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";
import { SkeletonLines } from "../ui/reveal.tsx";
import { toast } from "../ui/toast.tsx";
import { plural } from "./read-file.ts";

/** Frases do que sai e do que fica, sem os itens que dão zero. */
export function undoLines(s: UndoSummary) {
  const remove = [
    s.remove.mensagens && plural(s.remove.mensagens, "mensagem", "mensagens"),
    s.remove.conversas && plural(s.remove.conversas, "conversa", "conversas"),
    s.remove.contatos && plural(s.remove.contatos, "contato criado", "contatos criados"),
    s.remove.revertidos &&
      `${plural(s.remove.revertidos, "contato volta", "contatos voltam")} a ficar como era antes`,
  ].filter((x): x is string => Boolean(x));
  const keep = [
    s.keep.conversas &&
      `${plural(s.keep.conversas, "conversa", "conversas")} que recebeu mensagem nova ou foi atribuída`,
    s.keep.contatos &&
      `${plural(s.keep.contatos, "contato", "contatos")} que alguém editou ou que já tem conversa, card ou agendamento`,
    s.keep.revertidos &&
      `${plural(s.keep.revertidos, "contato", "contatos")} com campo que alguém mudou depois: esse campo fica, o resto volta`,
  ].filter((x): x is string => Boolean(x));
  return { remove, keep };
}

/**
 * Confirmação de desfazer: mostra, antes do clique, o que sai do Nexo e o que fica porque
 * alguém já usou. Só o que a importação gravou sai.
 */
export function UndoDialog({
  batchId,
  onClose,
  onUndone,
}: {
  /** O lote a desfazer; null fecha a confirmação. */
  batchId: string | null;
  onClose: () => void;
  /** Chamado depois de desfazer, além de fechar. */
  onUndone?: () => void;
}) {
  const preview = useUndoPreview(batchId);
  const undo = useUndoImport();
  const lines = preview.data ? undoLines(preview.data) : null;

  const confirm = () => {
    if (!batchId) return;
    undo.mutate(batchId, {
      onSuccess: () => {
        toast("Importação desfeita.");
        onClose();
        onUndone?.();
      },
      onError: (e) => toast.error(errorMessage(e)),
    });
  };

  return (
    <Dialog open={batchId !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent
        title="Desfazer esta importação?"
        description="Sai do Nexo só o que esta importação gravou. O que alguém já usou depois fica."
      >
        {preview.isError ? (
          // Fora da região que se anuncia sozinha: o alerta é lido uma vez só.
          <div className="imp-undo">
            <p className="field-error" role="alert">
              {errorMessage(preview.error)}
            </p>
          </div>
        ) : (
          <div className="imp-undo" aria-live="polite" aria-busy={preview.isLoading}>
            {preview.isLoading ? (
              <SkeletonLines rows={3} />
            ) : lines ? (
              <>
                <div className="imp-undo-group">
                  <strong>Sai do Nexo</strong>
                  {lines.remove.length ? (
                    <ul aria-label="Sai do Nexo">
                      {lines.remove.map((l) => (
                        <li key={l}>{l}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">Nada: tudo o que ela gravou já foi usado ou mudado.</p>
                  )}
                </div>
                {lines.keep.length ? (
                  <div className="imp-undo-group">
                    <strong>Fica como está</strong>
                    <ul aria-label="Fica como está">
                      {lines.keep.map((l) => (
                        <li key={l}>{l}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <p className="muted imp-undo-note">
                  Não dá para refazer depois. Para trazer de volta, importe o arquivo de novo.
                </p>
              </>
            ) : null}
          </div>
        )}
        <DialogFooter>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="danger" disabled={!preview.data || undo.isPending} onClick={confirm}>
            Desfazer importação
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
