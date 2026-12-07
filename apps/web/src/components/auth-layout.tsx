import type { ReactNode } from "react";

/** Moldura das telas de entrada: marca, título e o formulário num card. */
export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="auth">
      <div className="card auth-card">
        <div className="auth-brand">
          <div className="brand-mark" aria-hidden="true">
            n
          </div>
          <span className="brand-name">nexo</span>
        </div>
        <div>
          <h1 className="page-title">{title}</h1>
          {subtitle ? (
            <p className="muted" style={{ marginTop: 6 }}>
              {subtitle}
            </p>
          ) : null}
        </div>
        {children}
      </div>
    </main>
  );
}
