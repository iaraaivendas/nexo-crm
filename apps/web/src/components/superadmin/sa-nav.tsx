import { Link } from "@tanstack/react-router";

/** Abas do superadmin: Organizações e Saúde. */
export function SaNav() {
  return (
    <nav className="sa-nav" aria-label="Seções do superadmin">
      <Link
        to="/superadmin/organizacoes"
        className="sa-nav-link"
        activeProps={{ "aria-current": "page" }}
      >
        Organizações
      </Link>
      <Link to="/superadmin/saude" className="sa-nav-link" activeProps={{ "aria-current": "page" }}>
        Saúde
      </Link>
    </nav>
  );
}
