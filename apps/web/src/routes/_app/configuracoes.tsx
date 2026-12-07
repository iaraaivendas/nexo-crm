import { PLAN_LABELS } from "@nexo/shared";
import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { CONFIG_SECTIONS } from "../../components/config/sections.ts";
import { EmptyState } from "../../components/states.tsx";
import { Button } from "../../components/ui/button.tsx";
import { useSession } from "../../features/auth/api.ts";

export const Route = createFileRoute("/_app/configuracoes")({
  component: ConfiguracoesLayout,
});

function ConfiguracoesLayout() {
  const session = useSession();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navRef = useRef<HTMLElement>(null);
  const sections = CONFIG_SECTIONS.filter((s) => session.isAdmin || !s.adminOnly);
  const current = CONFIG_SECTIONS.find((s) => pathname.startsWith(s.to));
  const blocked = Boolean(current?.adminOnly && !session.isAdmin);
  const plan = session.organization?.plan;

  // no celular a sub-navegação rola na horizontal: mantém a seção atual à vista
  // biome-ignore lint/correctness/useExhaustiveDependencies: só quando a seção muda
  useLayoutEffect(() => {
    navRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  return (
    <div className="cfg">
      <header className="cfg-head">
        <h1 className="page-title">Configurações</h1>
        {current ? (
          <>
            <span className="muted" aria-hidden="true">
              /
            </span>
            <span className="cfg-crumb">{current.label}</span>
          </>
        ) : null}
        {plan ? <span className="chip chip-prem cfg-plan">Plano {PLAN_LABELS[plan]}</span> : null}
      </header>
      <div className="cfg-body">
        <nav className="cfg-nav" aria-label="Seções de configuração" ref={navRef}>
          {sections.map((s) => (
            <Link
              key={s.to}
              to={s.to}
              className="cfg-nav-link"
              activeProps={{ "aria-current": "page" }}
            >
              {s.label}
            </Link>
          ))}
        </nav>
        <div className="cfg-main">
          {blocked ? (
            <EmptyState
              icon={Lock}
              title="Só quem é admin muda esta configuração"
              text="Peça para um admin da sua organização, ou veja a sua conta."
              action={
                <Button asChild variant="primary">
                  <Link to="/configuracoes/minha-conta">Abrir minha conta</Link>
                </Button>
              }
            />
          ) : (
            <Outlet />
          )}
        </div>
      </div>
    </div>
  );
}
