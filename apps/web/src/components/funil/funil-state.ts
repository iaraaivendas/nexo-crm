import type { Deal, DealFields, DealFilters, Pipeline, Stage } from "./types.ts";

export type FunilAction =
  | { type: "move"; dealId: string; stageId: string; author: string; at: string }
  | { type: "create"; deal: Deal }
  | {
      type: "update";
      dealId: string;
      patch: Partial<Pick<Deal, "title" | "value" | "assignedTo" | "tags" | "dueAt">> & {
        fields?: DealFields;
      };
      author: string;
      at: string;
      text?: string;
    };

let seq = 0;
const nextId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${(seq++).toString(36)}`;

export function funilReducer(deals: Deal[], action: FunilAction): Deal[] {
  switch (action.type) {
    case "move":
      return deals.map((d) =>
        d.id === action.dealId && d.stageId !== action.stageId
          ? {
              ...d,
              stageId: action.stageId,
              enteredStageAt: action.at,
              history: [
                {
                  id: nextId("tl"),
                  at: action.at,
                  author: action.author,
                  text: "Card movido de fase",
                  stageId: action.stageId,
                },
                ...d.history,
              ],
            }
          : d,
      );
    case "create":
      return [action.deal, ...deals];
    case "update":
      return deals.map((d) => {
        if (d.id !== action.dealId) return d;
        const { fields, ...rest } = action.patch;
        return {
          ...d,
          ...rest,
          fields: fields ? { ...d.fields, ...fields } : d.fields,
          history: action.text
            ? [
                { id: nextId("tl"), at: action.at, author: action.author, text: action.text },
                ...d.history,
              ]
            : d.history,
        };
      });
  }
}

export function newDealId(): string {
  return nextId("deal");
}

/** Fases seguintes e anteriores à atual, na ordem do funil (diálogo "Mover card para fase"). */
export function splitStages(
  stages: Stage[],
  currentId: string,
): { next: Stage[]; previous: Stage[] } {
  const i = stages.findIndex((s) => s.id === currentId);
  if (i === -1) return { next: stages, previous: [] };
  return { next: stages.slice(i + 1), previous: stages.slice(0, i) };
}

export function filterDeals(deals: Deal[], pipeline: Pipeline, f: DealFilters): Deal[] {
  const q = f.query.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, "");
  return deals.filter((d) => {
    if (d.pipelineId !== pipeline.id) return false;
    if (f.assignedTo && d.assignedTo !== f.assignedTo) return false;
    if (f.tag && !d.tags.includes(f.tag)) return false;
    if (!q) return true;
    return (
      d.title.toLowerCase().includes(q) ||
      d.contactName.toLowerCase().includes(q) ||
      (qDigits.length >= 3 && d.phone.replace(/\D/g, "").includes(qDigits))
    );
  });
}

export function columnTotals(deals: Deal[]): { count: number; sum: number } {
  return {
    count: deals.length,
    sum: deals.reduce((acc, d) => acc + (d.value ?? 0), 0),
  };
}
