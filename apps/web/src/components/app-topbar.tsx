import { APP_NAME } from "@nexo/shared";
import { IconBell, IconHelp } from "./icons.tsx";

// Ordem da navegação do PLANO (Task 5). Só o Funil existe por enquanto; os outros itens
// ganham rota quando o TanStack Router entrar (Task 5).
const NAV = ["Painel", "Caixa", "Funil", "Contatos", "Agenda", "Relatórios"] as const;

export function AppTopbar({ active = "Funil" }: { active?: (typeof NAV)[number] }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-6 px-6">
      <span className="flex items-center gap-2 text-[19px] font-bold tracking-tight text-ink">
        <span className="flex size-7 items-center justify-center rounded-lg bg-nav text-sm font-bold text-[#7fd1c3]">
          N
        </span>
        {APP_NAME.toLowerCase()}
      </span>
      <nav aria-label="Principal" className="hidden h-full items-center gap-1 md:flex">
        {NAV.map((item) => (
          <span
            key={item}
            aria-current={item === active ? "page" : undefined}
            className={`rounded-full px-3 py-1.5 text-[13px] font-medium ${item === active ? "bg-line-2 text-ink" : "text-ink-2"}`}
          >
            {item}
          </span>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          aria-label="Notificações"
          className="flex size-9 items-center justify-center rounded-full text-ink-2 hover:bg-chip"
        >
          <IconBell size={20} />
        </button>
        <button
          type="button"
          aria-label="Ajuda"
          className="flex size-9 items-center justify-center rounded-full text-ink-2 hover:bg-chip"
        >
          <IconHelp size={20} />
        </button>
        <span
          className="ml-1 flex size-9 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--color-primary)_14%,white)] text-[13px] font-semibold text-primary"
          title="Lucas Prado"
        >
          LP
        </span>
      </div>
    </header>
  );
}
