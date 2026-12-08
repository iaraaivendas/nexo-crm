import { createFileRoute, Link, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { type FormEvent, useRef, useState } from "react";
import { AuthLayout } from "../components/auth-layout.tsx";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { meQuery, useSignIn } from "../features/auth/api.ts";
import { isApiError } from "../lib/api.ts";
import { cssMs } from "../lib/motion.ts";

export const Route = createFileRoute("/login")({
  validateSearch: (s: Record<string, unknown>) => ({
    redirect: typeof s.redirect === "string" ? s.redirect : undefined,
  }),
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (me) throw redirect({ to: "/" });
  },
  component: LoginPage,
});

/** Erro do login com a tremida da 12-error-state-shake: borda, mensagem e o campo balança uma vez. */
function useShake() {
  const wrap = useRef<HTMLDivElement>(null);
  const shakeTimer = useRef(0);
  const show = () => {
    const w = wrap.current;
    if (!w) return;
    const inputs = w.querySelectorAll<HTMLElement>(".t-input");
    w.classList.add("is-error");
    const total = cssMs("--shake-dur-a", 80) * 2 + cssMs("--shake-dur-b", 60) * 2;
    for (const el of inputs) {
      el.classList.add("is-error");
      el.classList.remove("is-shaking");
      void el.offsetWidth;
      el.classList.add("is-shaking");
    }
    window.clearTimeout(shakeTimer.current);
    shakeTimer.current = window.setTimeout(() => {
      for (const el of inputs) el.classList.remove("is-shaking");
    }, total + 20);
  };
  const clear = () => {
    const w = wrap.current;
    if (!w?.classList.contains("is-error")) return;
    w.classList.remove("is-error");
    for (const el of w.querySelectorAll(".t-input")) el.classList.remove("is-error");
  };
  return { wrap, show, clear };
}

function LoginPage() {
  const { redirect: to } = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const signIn = useSignIn();
  const shake = useShake();
  const [error, setError] = useState("");

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    if (!email || !password) {
      setError("Informe e-mail e senha.");
      shake.show();
      return;
    }
    signIn.mutate(
      { email, password },
      {
        onSuccess: () => {
          // volta para onde a pessoa estava, só se for um caminho interno
          if (to?.startsWith("/") && !to.startsWith("//") && !to.startsWith("/login"))
            router.history.push(to);
          else void navigate({ to: "/" });
        },
        onError: (err) => {
          setError(
            isApiError(err) && (err.status === 401 || err.status === 400)
              ? "E-mail ou senha incorretos."
              : isApiError(err) && err.status === 429
                ? "Muitas tentativas. Espere um minuto e tente de novo."
                : "Não foi possível entrar agora. Tente de novo.",
          );
          shake.show();
        },
      },
    );
  };

  return (
    <AuthLayout title="Entrar" subtitle="Use o e-mail e a senha da sua conta no Nexo.">
      <form className="form-stack" onSubmit={onSubmit} noValidate>
        <div ref={shake.wrap} className="t-input-wrap form-stack">
          <label className="field" htmlFor="email">
            <span className="field-label">E-mail</span>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              inputMode="email"
              className="t-input"
              onInput={shake.clear}
              aria-describedby="login-erro"
              required
            />
          </label>
          <label className="field" htmlFor="password">
            <span className="field-label">Senha</span>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              className="t-input"
              onInput={shake.clear}
              aria-describedby="login-erro"
              required
            />
          </label>
          <p id="login-erro" className="t-error-msg" role="alert" aria-live="assertive">
            {error}
          </p>
        </div>
        <Button type="submit" variant="primary" className="btn--block" disabled={signIn.isPending}>
          {signIn.isPending ? "Entrando…" : "Entrar"}
        </Button>
        <div className="auth-foot">
          <Link
            to="/recuperar-senha"
            search={{ token: undefined, error: undefined }}
            className="link"
          >
            Esqueci minha senha
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
