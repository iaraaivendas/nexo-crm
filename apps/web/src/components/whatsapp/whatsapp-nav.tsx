import { Link } from "@tanstack/react-router";
import { useLayoutEffect, useRef } from "react";
import { currentWhatsappModule, whatsappModulesFor } from "./modules.ts";

/** Submenu do WhatsApp, abaixo da barra do topo. Com um módulo só, não há o que escolher. */
export function WhatsappNav({ isAdmin, pathname }: { isAdmin: boolean; pathname: string }) {
  const navRef = useRef<HTMLElement>(null);
  const modules = whatsappModulesFor(isAdmin);
  const current = currentWhatsappModule(pathname);

  // no celular o submenu rola na horizontal: mantém o módulo aberto à vista
  // biome-ignore lint/correctness/useExhaustiveDependencies: só quando o módulo muda
  useLayoutEffect(() => {
    let live = true;
    const show = () => {
      if (!live) return;
      navRef.current
        ?.querySelector('[aria-current="page"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    show();
    // a fonte do Nexo chega depois e alarga os nomes: confere de novo quando ela carrega
    void document.fonts?.ready.then(show);
    return () => {
      live = false;
    };
  }, [current]);

  if (modules.length < 2) return null;
  return (
    <nav ref={navRef} className="wa-nav" aria-label="WhatsApp">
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
