import { ChevronDown, X } from "lucide-react";
import type { ReactNode } from "react";
import type { Member } from "../../features/members/types.ts";
import type { Pipeline } from "../../features/pipelines/types.ts";
import type { FunilSearch } from "../../lib/search.ts";
import { cn } from "../../lib/utils.ts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { PERIOD_PRESETS, periodLabel, presetRange, TEMPERATURE } from "./deal-meta.ts";

function FilterMenu({
  label,
  value,
  onClear,
  children,
}: {
  label: string;
  /** texto do valor escolhido; ausente = filtro desligado */
  value?: string | null;
  onClear: () => void;
  children: ReactNode;
}) {
  const active = Boolean(value);
  return (
    <span className={cn("fchip", active && "is-active")}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="fchip-btn">
            <span className="ellipsis">
              {label}
              {active ? `: ${value}` : ""}
            </span>
            <ChevronDown aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent label={label}>
          <DropdownMenuLabel>{label}</DropdownMenuLabel>
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
      {active ? (
        <button
          type="button"
          className="fchip-clear"
          aria-label={`Tirar filtro de ${label.toLowerCase()}`}
          onClick={onClear}
        >
          <X aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}

/** Filtros do kanban (responsável, etapa, tag, período), todos na URL. */
export function FunilFilters({
  search,
  onChange,
  pipeline,
  members,
  tags,
  meId,
}: {
  search: FunilSearch;
  onChange: (next: Partial<FunilSearch>) => void;
  pipeline: Pipeline;
  members: Member[];
  tags: string[];
  meId: string;
}) {
  const stages = [...pipeline.stages].sort((a, b) => a.order - b.order);
  const assignedLabel =
    search.assignedTo === "me"
      ? "Meus"
      : search.assignedTo === "none"
        ? "Sem responsável"
        : (members.find((m) => m.userId === search.assignedTo)?.name ??
          (search.assignedTo ? "Outro" : null));
  const stageLabel = stages.find((s) => s.id === search.stageId)?.name ?? null;
  const period = periodLabel(search.from, search.to);
  const any = Boolean(search.assignedTo || search.stageId || search.tag || search.from);

  return (
    <fieldset className="kfilters">
      <legend className="sr-only">Filtros</legend>
      <span className="label kfilters-title" aria-hidden="true">
        Filtros
      </span>
      <FilterMenu
        label="Responsável"
        value={assignedLabel}
        onClear={() => onChange({ assignedTo: undefined })}
      >
        <DropdownMenuRadioGroup
          value={search.assignedTo ?? ""}
          onValueChange={(v) => onChange({ assignedTo: v || undefined })}
        >
          <DropdownMenuRadioItem value="">Todos</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="me">Meus cards</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="none">Sem responsável</DropdownMenuRadioItem>
          {members
            .filter((m) => m.active && m.userId !== meId)
            .map((m) => (
              <DropdownMenuRadioItem key={m.userId} value={m.userId}>
                {m.name}
              </DropdownMenuRadioItem>
            ))}
        </DropdownMenuRadioGroup>
      </FilterMenu>
      <FilterMenu label="Etapa" value={stageLabel} onClear={() => onChange({ stageId: undefined })}>
        <DropdownMenuRadioGroup
          value={search.stageId ?? ""}
          onValueChange={(v) => onChange({ stageId: v || undefined })}
        >
          <DropdownMenuRadioItem value="">Todas</DropdownMenuRadioItem>
          {stages.map((s) => (
            <DropdownMenuRadioItem key={s.id} value={s.id}>
              <span className="menu-dot" style={{ background: s.color }} aria-hidden="true" />
              {s.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </FilterMenu>
      <FilterMenu label="Tag" value={search.tag} onClear={() => onChange({ tag: undefined })}>
        <DropdownMenuRadioGroup
          value={search.tag ?? ""}
          onValueChange={(v) => onChange({ tag: v || undefined })}
        >
          <DropdownMenuRadioItem value="">Todas</DropdownMenuRadioItem>
          {tags.map((t) => (
            <DropdownMenuRadioItem key={t} value={t}>
              {t}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {tags.length ? null : <p className="menu-note muted">Nenhum card com tag neste funil.</p>}
      </FilterMenu>
      <FilterMenu
        label="Criado"
        value={period}
        onClear={() => onChange({ from: undefined, to: undefined })}
      >
        <DropdownMenuRadioGroup
          value={
            PERIOD_PRESETS.find((p) => periodLabel(search.from, search.to) === `${p.value} dias`)
              ?.value ?? (search.from ? "custom" : "")
          }
          onValueChange={(v) => {
            const p = PERIOD_PRESETS.find((x) => x.value === v);
            onChange(p ? presetRange(p.value) : { from: undefined, to: undefined });
          }}
        >
          <DropdownMenuRadioItem value="">Qualquer data</DropdownMenuRadioItem>
          {PERIOD_PRESETS.map((p) => (
            <DropdownMenuRadioItem key={p.value} value={p.value}>
              {p.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </FilterMenu>
      {any ? (
        <button
          type="button"
          className="link link--sm kfilters-clear"
          onClick={() =>
            onChange({
              assignedTo: undefined,
              stageId: undefined,
              tag: undefined,
              from: undefined,
              to: undefined,
            })
          }
        >
          Limpar filtros
        </button>
      ) : null}
      <span className="kfilters-legend muted" aria-hidden="true">
        {Object.values(TEMPERATURE).map((t) => (
          <span key={t.label}>
            <span className="temp" style={{ background: t.color }} />
            {t.label}
          </span>
        ))}
      </span>
    </fieldset>
  );
}
