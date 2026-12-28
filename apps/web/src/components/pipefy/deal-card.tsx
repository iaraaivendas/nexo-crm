import type { ReactNode } from "react";
import { formatBRL, formatRelative } from "./format.ts";
import {
  IconCalendar,
  IconClock,
  IconMoney,
  IconOpen,
  IconPhone,
  IconSparkles,
  IconUser,
} from "./icons.tsx";
import { Chip } from "./parts.tsx";
import type { Deal, Member } from "./types.ts";

function Field({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <span className="grid grid-cols-[24px_minmax(0,1fr)] items-start">
      <span className="pt-[3px] text-ink-2">{icon}</span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[10px] font-semibold uppercase leading-3 text-ink-2">{label}</span>
        <span className="block min-w-0 truncate text-xs leading-4 text-ink">{children}</span>
      </span>
    </span>
  );
}

export function DealCard({
  deal,
  members,
  now,
  dragging,
  onOpen,
  onDragStart,
  onDragEnd,
}: {
  deal: Deal;
  members: Member[];
  now: number;
  dragging: boolean;
  onOpen: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const assignee = members.find((m) => m.id === deal.assignedTo);
  const late = deal.dueAt !== null && new Date(deal.dueAt).getTime() < now;
  const hasChips = deal.aiHandling || deal.handoff?.ativo || late || deal.tags.length > 0;

  return (
    <button
      type="button"
      draggable
      onClick={onOpen}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", deal.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      data-deal-id={deal.id}
      data-has-conversation={deal.phoneLocked ? "" : undefined}
      className={`group relative block w-full cursor-grab rounded bg-white py-3 pr-3 pl-2 text-left outline-none transition-[box-shadow,opacity] duration-150 hover:shadow-[0_2px_8px_rgba(27,42,46,0.12)] focus-visible:ring-2 focus-visible:ring-primary/40 active:cursor-grabbing ${dragging ? "opacity-40" : ""}`}
    >
      <span className="block truncate pr-5 pl-0 text-sm font-semibold leading-5 text-ink">
        {deal.title}
      </span>
      <span className="absolute top-3 right-3 text-ink-3 transition-colors group-hover:text-ink-2">
        <IconOpen size={16} />
      </span>

      {hasChips && (
        <span className="mt-2 flex flex-wrap gap-1">
          {late && <Chip tone="danger">Atrasado</Chip>}
          {deal.aiHandling && (
            <Chip tone="ana">
              <IconSparkles size={12} className="mr-0.5" />
              Ana
            </Chip>
          )}
          {deal.handoff?.ativo && <Chip tone="team">Handoff → {deal.handoff.destino}</Chip>}
          {deal.tags.map((t) => (
            <Chip key={t}>{t}</Chip>
          ))}
        </span>
      )}

      <span className="mt-3 flex flex-col gap-2">
        <Field icon={<IconPhone size={16} />} label="Telefone">
          {deal.phone}
        </Field>
        {deal.value !== null && (
          <Field icon={<IconMoney size={16} />} label="Valor">
            {formatBRL(deal.value)}
          </Field>
        )}
        {deal.fields.procedimento && (
          <Field icon={<IconSparkles size={16} />} label="Procedimento">
            <Chip>{deal.fields.procedimento}</Chip>
          </Field>
        )}
        {deal.preReserva && (
          <Field icon={<IconCalendar size={16} />} label="Pedido da Ana">
            {deal.preReserva}
          </Field>
        )}
        <Field icon={<IconUser size={16} />} label="Responsável">
          {assignee ? (
            <Chip>{assignee.name}</Chip>
          ) : (
            <span className="text-ink-3">Sem responsável</span>
          )}
        </Field>
      </span>

      <span className="mt-3 flex items-center gap-1 text-xs text-ink-2">
        <IconClock size={14} />
        {formatRelative(deal.lastInteractionAt, now)}
      </span>
    </button>
  );
}
