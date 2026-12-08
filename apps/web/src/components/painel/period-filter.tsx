import { CalendarRange, ChevronDown } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { useLocations } from "../../features/agenda/api.ts";
import { usePipelines } from "../../features/pipelines/api.ts";
import { todayKey } from "../../lib/dates.ts";
import { Button } from "../ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { Input } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { Popover, PopoverAnchor, PopoverContent } from "../ui/popover.tsx";
import { SlidingTabs } from "../ui/tabs.tsx";
import {
  type PainelSearch,
  PRESET_LABEL,
  type Preset,
  presetOf,
  rangeForPreset,
  rangeOf,
} from "./period.ts";

/** Filtro de período (hoje / 7 dias / 30 dias / personalizado) + funil + unidade, tudo na URL. */
export function PeriodFilter({
  search,
  onChange,
  showPipeline = true,
}: {
  search: PainelSearch;
  onChange: (next: PainelSearch) => void;
  showPipeline?: boolean;
}) {
  const range = rangeOf(search);
  const preset = presetOf(range);
  const pipelines = usePipelines();
  const locations = useLocations();
  const [customOpen, setCustomOpen] = useState(false);
  const id = useId();
  const active = (pipelines.data ?? []).filter((p) => !p.archivedAt);
  const pipeline =
    active.find((p) => p.id === search.pipelineId) ?? active.find((p) => p.isDefault) ?? active[0];
  const location = (locations.data ?? []).find((l) => l.id === search.locationId);

  const onPreset = (p: Preset) => {
    if (p === "custom") {
      setCustomOpen(true);
      return;
    }
    onChange({ ...search, ...rangeForPreset(p) });
  };

  const onCustom = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const from = String(data.get("from") ?? "");
    const to = String(data.get("to") ?? "");
    if (!from || !to) return;
    const [a, b] = from <= to ? [from, to] : [to, from];
    onChange({ ...search, from: a, to: b });
    setCustomOpen(false);
  };

  return (
    <div className="filters">
      <Popover open={customOpen} onOpenChange={setCustomOpen}>
        <PopoverAnchor asChild>
          <span className="filters-anchor">
            <SlidingTabs<Preset>
              label="Período"
              value={preset}
              onChange={onPreset}
              items={(["hoje", "7d", "30d", "custom"] as const).map((p) => ({
                value: p,
                label: PRESET_LABEL[p],
              }))}
            />
          </span>
        </PopoverAnchor>
        <PopoverContent align="end" label="Período personalizado">
          <form className="form-stack" onSubmit={onCustom} style={{ width: 260 }}>
            <div className="label" style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <CalendarRange aria-hidden="true" width={14} height={14} />
              Período personalizado
            </div>
            <Field label="De" htmlFor={`${id}-de`}>
              <Input
                id={`${id}-de`}
                type="date"
                name="from"
                defaultValue={range.from}
                max={todayKey()}
                required
              />
            </Field>
            <Field label="Até" htmlFor={`${id}-ate`}>
              <Input
                id={`${id}-ate`}
                type="date"
                name="to"
                defaultValue={range.to}
                max={todayKey()}
                required
              />
            </Field>
            <Button type="submit" variant="primary">
              Aplicar período
            </Button>
          </form>
        </PopoverContent>
      </Popover>

      {showPipeline ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button>
              <span className="ellipsis" style={{ maxWidth: 220 }}>
                Funil: {pipeline?.name ?? "—"}
              </span>
              <ChevronDown aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" label="Funil">
            <DropdownMenuLabel>Funil</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={pipeline?.id ?? ""}
              onValueChange={(v) => onChange({ ...search, pipelineId: v })}
            >
              {active.map((p) => (
                <DropdownMenuRadioItem key={p.id} value={p.id}>
                  {p.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>
            Unidade: {location?.name ?? "Todas"}
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" label="Unidade">
          <DropdownMenuLabel>Unidade · filtra os números da agenda</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={search.locationId ?? ""}
            onValueChange={(v) => onChange({ ...search, locationId: v || undefined })}
          >
            <DropdownMenuRadioItem value="">Todas</DropdownMenuRadioItem>
            {(locations.data ?? []).map((l) => (
              <DropdownMenuRadioItem key={l.id} value={l.id}>
                {l.name}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
