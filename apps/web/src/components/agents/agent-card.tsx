import { Bot, KeyRound, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { Agent, ApiKey } from "../../features/agents/types.ts";
import { formatAgo, formatDate } from "../../lib/format.ts";
import { cn } from "../../lib/utils.ts";

/** Um agente: pipeline, estado, último evento, mapa de etapas e chaves (só o prefixo). */
export function AgentCard({
  agent: a,
  stages,
  actions,
  keyAction,
  children,
}: {
  agent: Agent;
  /** etapas do pipeline do agente, para mostrar o nome no mapa */
  stages?: { key: string; name: string }[];
  actions?: ReactNode;
  keyAction?: (key: ApiKey) => ReactNode;
  /** blocos extras no fim (ex.: o webhook do n8n, no Superadmin) */
  children?: ReactNode;
}) {
  const stageName = (key: string) => stages?.find((s) => s.key === key)?.name ?? key;
  const map = Object.entries(a.stageMap);
  const keys = [...a.keys].sort(
    (x, y) => Number(Boolean(x.revokedAt)) - Number(Boolean(y.revokedAt)),
  );
  return (
    <article className="agent" aria-labelledby={`agente-${a.id}`}>
      <header className="agent-head">
        <span className="connrow-icon is-ana" aria-hidden="true">
          <Bot />
        </span>
        <span className="mrow-main">
          <span className="connrow-title">
            <strong id={`agente-${a.id}`}>{a.name}</strong>
            <span className={cn("chip", a.active ? "chip-ok" : "chip-mute")}>
              {a.active ? "Ativo" : "Pausado"}
            </span>
          </span>
          <span className="muted">
            Move cards em <strong className="agent-pipe">{a.pipeline.name}</strong> · último evento{" "}
            {formatAgo(a.lastEventAt)}
          </span>
        </span>
        {actions ? <span className="agent-actions">{actions}</span> : null}
      </header>

      {a.lastError ? (
        <p className="notice notice--warn">
          <TriangleAlert aria-hidden="true" />
          <span>Último erro: {a.lastError}</span>
        </p>
      ) : null}

      <div className="agent-block">
        <h4 className="label">Mapa de etapas</h4>
        {map.length ? (
          <ul className="agent-map" aria-label={`Mapa de etapas de ${a.name}`}>
            {map.map(([from, to]) => (
              <li key={from} className="agent-map-item">
                <span className="mono">{from}</span>
                <span aria-hidden="true" className="muted">
                  →
                </span>
                <span className="sr-only">vai para</span>
                <span>{stageName(to)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nenhuma etapa mapeada.</p>
        )}
      </div>

      <div className="agent-block">
        <h4 className="label">Chaves de API</h4>
        {keys.length ? (
          <ul className="agent-keys">
            {keys.map((k) => (
              <li key={k.id} className={cn("agent-key", k.revokedAt && "is-off")}>
                <KeyRound className="agent-key-icon" aria-hidden="true" />
                <span className="mono agent-key-prefix">{k.prefix}…</span>
                <span className="muted agent-key-meta">
                  {k.revokedAt
                    ? `revogada em ${formatDate(k.revokedAt)}`
                    : k.lastUsedAt
                      ? `usada ${formatAgo(k.lastUsedAt)}`
                      : "nunca usada"}
                  {" · criada em "}
                  {formatDate(k.createdAt)}
                </span>
                {k.revokedAt ? <span className="chip chip-mute">revogada</span> : null}
                {!k.revokedAt && keyAction ? keyAction(k) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nenhuma chave ainda.</p>
        )}
      </div>
      {children}
    </article>
  );
}
