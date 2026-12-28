import { Link } from "@tanstack/react-router";
import { currentWhatsappModule, whatsappModulesFor } from "./modules.ts";

/** Submenu do WhatsApp, abaixo da barra do topo. Com um módulo só, não há o que escolher. */
export function WhatsappNav({ isAdmin, pathname }: { isAdmin: boolean; pathname: string }) {
  const modules = whatsappModulesFor(isAdmin);
  if (modules.length < 2) return null;
  const current = currentWhatsappModule(pathname);
  return (
    <nav className="wa-nav" aria-label="WhatsApp">
      {modules.map((m) => (
        <Link
          key={m.to}
          to={m.to}
          className="wa-nav-link"
          aria-current={m === current ? "page" : undefined}
        >
          <m.icon aria-hidden="true" />
          {m.label}
        </Link>
      ))}
    </nav>
  );
}
