import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus, Search, SearchX, Upload, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Avatar } from "../../components/avatar.tsx";
import { NewContactDialog } from "../../components/contatos/new-contact-dialog.tsx";
import { FilterMenu } from "../../components/filter-menu.tsx";
import { PageHeader } from "../../components/page-header.tsx";
import { EmptyState, ErrorState } from "../../components/states.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "../../components/ui/dropdown-menu.tsx";
import { Input } from "../../components/ui/input.tsx";
import { SoftText } from "../../components/ui/motion-text.tsx";
import { SkeletonLines } from "../../components/ui/reveal.tsx";
import { useSession } from "../../features/auth/api.ts";
import { CONTACT_PAGE, useContactFacets, useContactPages } from "../../features/contacts/api.ts";
import type { ContactSummary } from "../../features/contacts/types.ts";
import { usePipelines } from "../../features/pipelines/api.ts";
import { useNow } from "../../hooks/use-now.ts";
import { dayLabel, rangeToApi } from "../../lib/dates.ts";
import { countLabel, formatListTime, formatPhone } from "../../lib/format.ts";
import { type ContatosSearch, validateContatosSearch } from "../../lib/search.ts";

export const Route = createFileRoute("/_app/contatos/")({
  validateSearch: validateContatosSearch,
  component: ContatosPage,
});

function ContactRow({ c, now, first }: { c: ContactSummary; now: number; first: boolean }) {
  return (
    <li>
      <Link
        to="/contatos/$id"
        params={{ id: c.id }}
        className="crow"
        data-first-item={first ? "" : undefined}
      >
        <span className="crow-who">
          <Avatar name={c.name} size={36} />
          <span className="crow-name">
            <span className="crow-title ellipsis">{c.name}</span>
            <span className="crow-sub mono muted ellipsis">{formatPhone(c.phone)}</span>
          </span>
        </span>
        <span className="crow-cell crow-email ellipsis">
          {c.email ?? <span className="muted">—</span>}
        </span>
        <span className="crow-cell crow-stage">
          {c.deal ? (
            <span className="chip chip-mute crow-chip">
              <span
                className="dot"
                style={{ background: c.deal.stageColor, width: 8, height: 8 }}
              />
              <span className="ellipsis">{c.deal.stageName}</span>
            </span>
          ) : (
            <span className="muted">Sem card</span>
          )}
        </span>
        <span className="crow-cell crow-origin ellipsis">
          {c.origin ?? <span className="muted">—</span>}
        </span>
        <span className="crow-cell crow-tags">
          {c.tags.slice(0, 2).map((t) => (
            <span key={t} className="chip chip-mute chip--sm">
              {t}
            </span>
          ))}
          {c.tags.length > 2 ? (
            <span className="chip chip-mute chip--sm">+{c.tags.length - 2}</span>
          ) : null}
        </span>
        <span className="crow-cell crow-time num muted">
          {c.lastMessageAt ? formatListTime(c.lastMessageAt, now) : "—"}
        </span>
      </Link>
    </li>
  );
}

function ContatosPage() {
  const { isAdmin } = useSession();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const now = useNow();
  const [q, setQ] = useState(search.q ?? "");
  const facets = useContactFacets();
  const pipelines = usePipelines();

  const setSearch = (next: Partial<ContatosSearch>) => {
    void navigate({ search: (prev: ContatosSearch) => ({ ...prev, ...next }), replace: true });
  };

  // a busca vai para a URL depois de uma pausa na digitação
  useEffect(() => {
    const next = q.trim() || undefined;
    if (next === search.q) return;
    const t = window.setTimeout(() => {
      void navigate({ search: (prev: ContatosSearch) => ({ ...prev, q: next }), replace: true });
    }, 250);
    return () => window.clearTimeout(t);
  }, [q, search.q, navigate]);

  const range = search.from && search.to ? rangeToApi(search.from, search.to) : {};
  const list = useContactPages({
    q: search.q,
    tag: search.tag,
    stageId: search.stageId,
    origin: search.origin,
    ...range,
  });

  const stages = (pipelines.data ?? [])
    .filter((p) => !p.archivedAt)
    .map((p) => ({ pipeline: p, stages: [...p.stages].sort((a, b) => a.order - b.order) }));
  const stageName = stages.flatMap((g) => g.stages).find((s) => s.id === search.stageId)?.name;
  const period =
    search.from && search.to
      ? search.from === search.to
        ? dayLabel(search.from)
        : `${dayLabel(search.from)} a ${dayLabel(search.to)}`
      : null;
  const filtered = Boolean(
    search.q || search.tag || search.stageId || search.origin || search.from,
  );
  const clearAll = () => {
    setQ("");
    setSearch({
      q: undefined,
      tag: undefined,
      stageId: undefined,
      origin: undefined,
      from: undefined,
      to: undefined,
    });
  };

  const { total, items } = list;

  let body: React.ReactNode;
  if (list.isLoading)
    body = (
      <div className="card clist-loading" role="status" aria-label="Carregando contatos">
        <SkeletonLines rows={8} height={18} />
      </div>
    );
  else if (list.isError)
    body = <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  else if (!items.length)
    body = filtered ? (
      <EmptyState
        icon={SearchX}
        title="Nenhum contato com esses filtros"
        text="Tire algum filtro ou busque por outro nome ou número."
        action={<Button onClick={clearAll}>Limpar filtros</Button>}
      />
    ) : (
      <EmptyState
        icon={Users}
        title="Nenhum contato ainda"
        text="Os contatos entram sozinhos quando alguém manda mensagem. Você também pode cadastrar."
        action={
          <Button variant="primary" onClick={() => setSearch({ novo: true })}>
            <Plus aria-hidden="true" />
            Novo contato
          </Button>
        }
      />
    );
  else
    body = (
      <>
        <div className="card clist" aria-busy={list.isFetching}>
          <div className="crow crow--head" aria-hidden="true">
            <span>Nome</span>
            <span className="crow-cell crow-email">E-mail</span>
            <span className="crow-cell crow-stage">Etapa</span>
            <span className="crow-cell crow-origin">Origem</span>
            <span className="crow-cell crow-tags">Tags</span>
            <span className="crow-cell crow-time">Última mensagem</span>
          </div>
          <ul aria-label="Contatos">
            {items.map((c, i) => (
              <ContactRow key={c.id} c={c} now={now} first={i === 0} />
            ))}
          </ul>
        </div>
        {items.length < total ? (
          <div className="clist-more">
            <Button onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
              Mostrar mais {Math.min(CONTACT_PAGE, total - items.length)}
            </Button>
            <span className="muted num">
              {items.length} de {total}
            </span>
          </div>
        ) : null}
      </>
    );

  return (
    <div className="page contatos">
      <PageHeader
        title="Contatos"
        subtitle={
          <SoftText
            text={list.data ? countLabel(total, "contato", "contatos", "nenhum contato") : " "}
          />
        }
        actions={
          <>
            {isAdmin ? (
              <Button asChild className="contatos-new">
                <Link to="/whatsapp/importar" aria-label="Importar contatos">
                  <Upload aria-hidden="true" />
                  <span className="contatos-new-label">Importar</span>
                </Link>
              </Button>
            ) : null}
            <Button
              variant="primary"
              onClick={() => setSearch({ novo: true })}
              aria-label="Novo contato"
              className="contatos-new"
            >
              <Plus aria-hidden="true" />
              <span className="contatos-new-label">Novo contato</span>
            </Button>
          </>
        }
      />
      <div className="page-body">
        <div className="ctools">
          <div className="search-field ctools-search">
            <Search aria-hidden="true" />
            <label htmlFor="contatos-busca" className="sr-only">
              Buscar por nome, telefone ou e-mail
            </label>
            <Input
              id="contatos-busca"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar nome, telefone ou e-mail"
              autoComplete="off"
            />
          </div>
          <fieldset className="kfilters ctools-filters">
            <legend className="sr-only">Filtros</legend>
            <FilterMenu
              label="Tag"
              value={search.tag}
              onClear={() => setSearch({ tag: undefined })}
            >
              <DropdownMenuRadioGroup
                value={search.tag ?? ""}
                onValueChange={(v) => setSearch({ tag: v || undefined })}
              >
                <DropdownMenuRadioItem value="">Todas</DropdownMenuRadioItem>
                {(facets.data?.tags ?? []).map((t) => (
                  <DropdownMenuRadioItem key={t.name} value={t.name}>
                    {t.name} <span className="muted num">· {t.count}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </FilterMenu>
            <FilterMenu
              label="Etapa"
              value={stageName}
              onClear={() => setSearch({ stageId: undefined })}
            >
              <DropdownMenuRadioGroup
                value={search.stageId ?? ""}
                onValueChange={(v) => setSearch({ stageId: v || undefined })}
              >
                <DropdownMenuRadioItem value="">Todas</DropdownMenuRadioItem>
                {stages.map((g) => (
                  <div key={g.pipeline.id} role="none">
                    {stages.length > 1 ? (
                      <DropdownMenuLabel>{g.pipeline.name}</DropdownMenuLabel>
                    ) : null}
                    {g.stages.map((s) => (
                      <DropdownMenuRadioItem key={s.id} value={s.id}>
                        <span
                          className="menu-dot"
                          style={{ background: s.color }}
                          aria-hidden="true"
                        />
                        {s.name}
                      </DropdownMenuRadioItem>
                    ))}
                  </div>
                ))}
              </DropdownMenuRadioGroup>
            </FilterMenu>
            <FilterMenu
              label="Origem"
              value={search.origin}
              onClear={() => setSearch({ origin: undefined })}
            >
              <DropdownMenuRadioGroup
                value={search.origin ?? ""}
                onValueChange={(v) => setSearch({ origin: v || undefined })}
              >
                <DropdownMenuRadioItem value="">Todas</DropdownMenuRadioItem>
                {(facets.data?.origins ?? []).map((o) => (
                  <DropdownMenuRadioItem key={o.name} value={o.name}>
                    {o.name} <span className="muted num">· {o.count}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </FilterMenu>
            {period ? (
              <span className="fchip is-active">
                <span className="fchip-btn fchip-static">Criados: {period}</span>
                <button
                  type="button"
                  className="fchip-clear"
                  aria-label="Tirar filtro de período"
                  onClick={() => setSearch({ from: undefined, to: undefined })}
                >
                  ×
                </button>
              </span>
            ) : null}
            {filtered ? (
              <button type="button" className="link link--sm kfilters-clear" onClick={clearAll}>
                Limpar filtros
              </button>
            ) : null}
          </fieldset>
        </div>
        {body}
      </div>
      <NewContactDialog
        open={Boolean(search.novo)}
        onOpenChange={(open) => setSearch({ novo: open ? true : undefined })}
      />
    </div>
  );
}
