import { useDraggable } from "@dnd-kit/core";
import { Link } from "@tanstack/react-router";
import { CalendarClock, Clock, Hand, Sparkles } from "lucide-react";
import { memo } from "react";
import type { Deal } from "../../features/deals/types.ts";
import type { Pipeline } from "../../features/pipelines/types.ts";
import { formatAgoShort } from "../../lib/format.ts";
import { cn } from "../../lib/utils.ts";
import { CardFields } from "./card-fields.tsx";
import { dealBadge, TEMPERATURE } from "./deal-meta.ts";
import { MoveDealMenu, type MoveTarget } from "./move-deal-menu.tsx";

interface CardProps {
  deal: Deal;
  pipeline: Pipeline;
  pipelines: Pipeline[];
  readOnly: boolean;
  draggable: boolean;
  now: number;
  onMove: (deal: Deal, to: MoveTarget) => void;
}

/** Card do kanban: arrasta com o mouse; no celular e pelo teclado, "Mover para…". */
export function DealCard(props: CardProps) {
  const { deal, draggable } = props;
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: deal.id,
    data: { deal },
    disabled: !draggable,
  });
  return (
    <DealCardBody
      {...props}
      nodeRef={setNodeRef}
      dragListeners={draggable ? listeners : undefined}
      placeholder={isDragging}
    />
  );
}

/**
 * Corpo do card; o mesmo desenho vai para a sombra que acompanha o ponteiro (DragOverlay).
 * Memorizado: durante o arraste só o invólucro com `useDraggable` renderiza de novo.
 */
export const DealCardBody = memo(function DealCardBody({
  deal,
  pipeline,
  pipelines,
  readOnly,
  now,
  onMove,
  nodeRef,
  dragListeners,
  placeholder = false,
  overlay = false,
}: CardProps & {
  nodeRef?: (el: HTMLElement | null) => void;
  dragListeners?: ReturnType<typeof useDraggable>["listeners"];
  placeholder?: boolean;
  overlay?: boolean;
}) {
  const badge = dealBadge(deal);
  const temp = deal.fields.temperatura ? TEMPERATURE[deal.fields.temperatura] : null;
  const pre =
    typeof deal.fields.pre_reserva === "string" && deal.fields.pre_reserva && !deal.nextAppointment
      ? deal.fields.pre_reserva
      : null;
  const extraTags = deal.tags.length - 2;

  return (
    <article
      ref={nodeRef}
      {...dragListeners}
      className={cn(
        "card kcard",
        deal.handoff?.active && "card--warn",
        dragListeners && "kcard--drag",
        placeholder && "is-placeholder",
        overlay && "is-overlay",
      )}
      aria-label={overlay ? undefined : deal.contact.name}
    >
      <div className="kcard-top">
        {overlay ? (
          <strong className="kcard-name">{deal.contact.name}</strong>
        ) : deal.conversationId ? (
          <Link
            to="/caixa/$id"
            params={{ id: deal.conversationId }}
            className="kcard-name kcard-link"
            draggable={false}
          >
            {deal.contact.name}
          </Link>
        ) : (
          <Link
            to="/contatos/$id"
            params={{ id: deal.contact.id }}
            className="kcard-name kcard-link"
            draggable={false}
          >
            {deal.contact.name}
          </Link>
        )}
        {overlay ? null : (
          <MoveDealMenu
            deal={deal}
            pipeline={pipeline}
            pipelines={pipelines}
            readOnly={readOnly}
            onMove={onMove}
          />
        )}
      </div>

      {badge || deal.tags.length ? (
        <div className="kcard-tags">
          {badge ? (
            <span className={cn("chip kcard-chip", `chip-${badge.tone}`)}>
              {badge.icon === "ana" ? <Sparkles aria-hidden="true" /> : null}
              {badge.icon === "hand" ? <Hand aria-hidden="true" /> : null}
              <span className="ellipsis">{badge.text}</span>
            </span>
          ) : null}
          {deal.tags.slice(0, 2).map((t) => (
            <span key={t} className="chip chip-mute chip--sm">
              {t}
            </span>
          ))}
          {extraTags > 0 ? (
            <span className="chip chip-mute chip--sm" title={deal.tags.slice(2).join(", ")}>
              +{extraTags}
            </span>
          ) : null}
        </div>
      ) : null}

      <CardFields deal={deal} />

      {pre ? (
        <div className="kcard-pre">
          <CalendarClock aria-hidden="true" />
          <span>
            Pedido: {pre}
            {overlay ? null : (
              <>
                {" · "}
                <Link
                  to="/agenda"
                  search={{ novo: true, contactId: deal.contact.id, dealId: deal.id }}
                  className="kcard-pre-link"
                  draggable={false}
                >
                  criar agendamento
                </Link>
              </>
            )}
          </span>
        </div>
      ) : null}

      <div className="kfoot">
        <span className="kfoot-time num">
          <Clock aria-hidden="true" />
          {formatAgoShort(deal.lastInteractionAt ?? deal.enteredStageAt, now)}
        </span>
        {temp ? (
          <span className="kfoot-temp">
            <span className="temp" style={{ background: temp.color }} aria-hidden="true" />
            Lead {temp.label}
          </span>
        ) : null}
      </div>
    </article>
  );
});
