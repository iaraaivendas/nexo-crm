import { type ReactNode, useState } from "react";
import {
  IconActivity,
  IconCalendar,
  IconClock,
  IconMoney,
  IconPhone,
  IconTag,
  IconText,
  IconUser,
} from "../icons.tsx";
import { formatBRL, formatRelative } from "./format.ts";
import { Chip, stageVars } from "./parts.tsx";
import type { Deal, Member, Pipeline } from "./types.ts";

const COLUMNS: { key: string; label: string; icon: ReactNode; width: string }[] = [
  { key: "stage", label: "Fase atual", icon: <IconActivity size={16} />, width: "w-[200px]" },
  { key: "title", label: "Título", icon: <IconText size={16} />, width: "w-[220px]" },
  { key: "assigned", label: "Responsável", icon: <IconUser size={16} />, width: "w-[170px]" },
  { key: "tags", label: "Etiquetas", icon: <IconTag size={16} />, width: "w-[200px]" },
  { key: "value", label: "Valor", icon: <IconMoney size={16} />, width: "w-[130px]" },
  { key: "inStage", label: "Tempo na fase", icon: <IconClock size={16} />, width: "w-[140px]" },
  {
    key: "updated",
    label: "Última interação",
    icon: <IconCalendar size={16} />,
    width: "w-[150px]",
  },
  { key: "phone", label: "Telefone", icon: <IconPhone size={16} />, width: "w-[170px]" },
];

export function ListView({
  pipeline,
  deals,
  members,
  now,
  onOpen,
}: {
  pipeline: Pipeline;
  deals: Deal[];
  members: Member[];
  now: number;
  onOpen: (id: string) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const order = new Map(pipeline.stages.map((s, i) => [s.id, i]));
  const rows = [...deals].sort((a, b) => (order.get(a.stageId) ?? 0) - (order.get(b.stageId) ?? 0));
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="min-h-0 flex-1 overflow-auto px-6 pt-4 pb-20">
      <table className="w-max min-w-full border-separate border-spacing-0 text-[13px]">
        <thead className="sticky top-0 z-10 bg-white">
          <tr>
            <th className="h-[49px] w-10 border-b border-line px-3 text-left">
              <input
                type="checkbox"
                aria-label="Selecionar todos os cards"
                checked={allSelected}
                onChange={() =>
                  setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))
                }
                className="size-4 accent-primary"
              />
            </th>
            {COLUMNS.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={`h-[49px] border-b border-line px-3 text-left font-semibold whitespace-nowrap text-ink-2 ${c.width}`}
              >
                <span className="inline-flex items-center gap-2">
                  {c.icon}
                  {c.label}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => {
            const stage = pipeline.stages.find((s) => s.id === d.stageId);
            const assignee = members.find((m) => m.id === d.assignedTo);
            return (
              <tr
                key={d.id}
                className={`group cursor-pointer ${selected.has(d.id) ? "bg-[color-mix(in_srgb,var(--color-primary)_6%,white)]" : "hover:bg-paper"}`}
              >
                <td className="h-[41px] border-b border-line-2 px-3">
                  <input
                    type="checkbox"
                    aria-label={`Selecionar ${d.title}`}
                    checked={selected.has(d.id)}
                    onChange={() => toggle(d.id)}
                    className="size-4 accent-primary"
                  />
                </td>
                <td className="h-[41px] border-b border-line-2 px-3">
                  {stage && (
                    <span
                      style={stageVars(stage.color)}
                      className="inline-flex max-w-[176px] items-center gap-1.5 truncate rounded bg-chip px-1.5 py-0.5 text-xs"
                    >
                      <span className="size-2 shrink-0 rounded-full bg-(--stage)" />
                      <span className="truncate">{stage.name}</span>
                    </span>
                  )}
                </td>
                <td className="h-[41px] border-b border-line-2 px-3">
                  <button
                    type="button"
                    onClick={() => onOpen(d.id)}
                    className="max-w-[200px] truncate text-left text-ink outline-none group-hover:underline focus-visible:underline"
                  >
                    {d.title}
                  </button>
                </td>
                <td className="h-[41px] border-b border-line-2 px-3 text-ink">
                  {assignee?.name ?? <span className="text-ink-3">—</span>}
                </td>
                <td className="h-[41px] border-b border-line-2 px-3">
                  <span className="flex gap-1">
                    {d.aiHandling && <Chip tone="ana">Ana</Chip>}
                    {d.tags.map((t) => (
                      <Chip key={t}>{t}</Chip>
                    ))}
                  </span>
                </td>
                <td className="h-[41px] border-b border-line-2 px-3 tabular-nums">
                  {formatBRL(d.value)}
                </td>
                <td className="h-[41px] border-b border-line-2 px-3 text-ink-2">
                  {formatRelative(d.enteredStageAt, now).replace("há ", "")}
                </td>
                <td className="h-[41px] border-b border-line-2 px-3 text-ink-2">
                  {formatRelative(d.lastInteractionAt, now)}
                </td>
                <td className="h-[41px] border-b border-line-2 px-3 tabular-nums whitespace-nowrap">
                  {d.phone}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && (
        <p className="px-3 py-6 text-sm text-ink-2">Nenhum card encontrado com estes filtros.</p>
      )}
    </div>
  );
}
