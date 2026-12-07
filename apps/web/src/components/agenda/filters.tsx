import { STATUS_LABEL, STATUS_ORDER } from "../../features/agenda/status.ts";
import type { Location } from "../../features/agenda/types.ts";
import type { Member } from "../../features/members/types.ts";
import type { AgendaSearch } from "../../lib/search.ts";
import { FilterMenu } from "../filter-menu.tsx";
import { DropdownMenuRadioGroup, DropdownMenuRadioItem } from "../ui/dropdown-menu.tsx";

/** Legenda dos estados (cores do layout Agenda) e do bloco do Google. */
const LEGEND: { cls: string; label: string }[] = [
  { cls: "ev-confirmado", label: "Confirmado" },
  { cls: "ev-pre_reservado", label: "Pré-reserva" },
  { cls: "ev-realizado", label: "Realizado" },
  { cls: "ev-nao_compareceu", label: "Não compareceu" },
  { cls: "ev-cancelado", label: "Cancelado" },
  { cls: "ev-google", label: "Google (só leitura)" },
];

/** Filtros da agenda (unidade, profissional, estado), todos na URL. */
export function AgendaFilters({
  search,
  onChange,
  locations,
  members,
}: {
  search: AgendaSearch;
  onChange: (next: Partial<AgendaSearch>) => void;
  locations: Location[];
  members: Member[];
}) {
  const locLabel = locations.find((l) => l.id === search.locationId)?.name ?? null;
  const proLabel = members.find((m) => m.userId === search.professionalId)?.name ?? null;
  const any = Boolean(search.locationId || search.professionalId || search.status);
  return (
    <fieldset className="kfilters afilters">
      <legend className="sr-only">Filtros</legend>
      <span className="label kfilters-title" aria-hidden="true">
        Filtros
      </span>
      <FilterMenu
        label="Unidade"
        value={locLabel}
        onClear={() => onChange({ locationId: undefined })}
      >
        <DropdownMenuRadioGroup
          value={search.locationId ?? ""}
          onValueChange={(v) => onChange({ locationId: v || undefined })}
        >
          <DropdownMenuRadioItem value="">Todas</DropdownMenuRadioItem>
          {locations.map((l) => (
            <DropdownMenuRadioItem key={l.id} value={l.id}>
              {l.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </FilterMenu>
      <FilterMenu
        label="Profissional"
        value={proLabel}
        onClear={() => onChange({ professionalId: undefined })}
      >
        <DropdownMenuRadioGroup
          value={search.professionalId ?? ""}
          onValueChange={(v) => onChange({ professionalId: v || undefined })}
        >
          <DropdownMenuRadioItem value="">Todos</DropdownMenuRadioItem>
          {members
            .filter((m) => m.active)
            .map((m) => (
              <DropdownMenuRadioItem key={m.userId} value={m.userId}>
                {m.name}
              </DropdownMenuRadioItem>
            ))}
        </DropdownMenuRadioGroup>
      </FilterMenu>
      <FilterMenu
        label="Estado"
        value={search.status ? STATUS_LABEL[search.status] : null}
        onClear={() => onChange({ status: undefined })}
      >
        <DropdownMenuRadioGroup
          value={search.status ?? ""}
          onValueChange={(v) =>
            onChange({ status: STATUS_ORDER.find((s) => s === v) ?? undefined })
          }
        >
          <DropdownMenuRadioItem value="">Todos</DropdownMenuRadioItem>
          {STATUS_ORDER.map((s) => (
            <DropdownMenuRadioItem key={s} value={s}>
              <span
                className={`menu-dot ev-${s}`}
                style={{ background: "var(--ev-dot)" }}
                aria-hidden="true"
              />
              {STATUS_LABEL[s]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </FilterMenu>
      {any ? (
        <button
          type="button"
          className="link link--sm kfilters-clear"
          onClick={() =>
            onChange({ locationId: undefined, professionalId: undefined, status: undefined })
          }
        >
          Limpar filtros
        </button>
      ) : null}
      <span className="kfilters-legend alegend muted" aria-hidden="true">
        {LEGEND.map((l) => (
          <span key={l.cls}>
            <i className={`alegend-swatch ${l.cls}`} />
            {l.label}
          </span>
        ))}
      </span>
    </fieldset>
  );
}
