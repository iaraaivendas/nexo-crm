import type { Deal, DealFilters, Pipeline, Stage } from "./types.ts";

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
