import { createFileRoute, Link, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { AuthLayout } from "../components/auth-layout.tsx";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { meQuery, useSignIn, useVerifyTwoFactor } from "../features/auth/api.ts";
import { apiErrorCode, isApiError } from "../lib/api.ts";
import { useShake } from "../lib/use-shake.ts";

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

const TOO_MANY = "Muitas tentativas. Espere um minuto e tente de novo.";
const CODE_EXPIRED = "O tempo para digitar o código acabou. Entre de novo.";

/** Login em dois passos: senha e, para quem ligou o app autenticador, o código. */
function LoginPage() {
  const { redirect: to } = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const [step, setStep] = useState<"password" | "code">("password");
  const [notice, setNotice] = useState("");

  const enter = () => {
    // volta para onde a pessoa estava, só se for um caminho interno
    if (to?.startsWith("/") && !to.startsWith("//") && !to.startsWith("/login"))
      router.history.push(to);
    else void navigate({ to: "/" });
  };

  if (step === "code") {
    return (
      <CodeStep
        onSignedIn={enter}
        onRestart={(message) => {
          setNotice(message);
          setStep("password");
        }}
      />
    );
  }
  return (
    <PasswordStep
      notice={notice}
      onSignedIn={enter}
      onTwoFactor={() => {
        setNotice("");
        setStep("code");
      }}
    />
  );
}

function PasswordStep({
  notice,
  onSignedIn,
  onTwoFactor,
}: {
  notice: string;
  onSignedIn: () => void;
  onTwoFactor: () => void;
}) {
  const signIn = useSignIn();
  const shake = useShake();
  const [error, setError] = useState(notice);
  // Volta do passo do código com um aviso (prazo esgotado, muitas tentativas): a mensagem
  // só aparece com o contêiner em erro, então liga o estado ao montar.
  // biome-ignore lint/correctness/useExhaustiveDependencies: só na montagem, com o aviso recebido
  useEffect(() => {
    if (notice) shake.show();
  }, []);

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
        onSuccess: (result) => {
          if (result?.twoFactorRedirect) onTwoFactor();
          else onSignedIn();
        },
        onError: (err) => {
          setError(
            isApiError(err) && (err.status === 401 || err.status === 400)
              ? "E-mail ou senha incorretos."
              : isApiError(err) && err.status === 429
                ? TOO_MANY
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

const CODE_COPY = {
  totp: {
    label: "Código de verificação",
    help: "Abra o app autenticador do celular e digite o código de 6 dígitos do Nexo CRM.",
    wrong: "Código incorreto. Confira o app e tente de novo.",
    switchTo: "Usar um código reserva",
  },
  backup: {
    label: "Código reserva",
    help: "Digite um dos códigos reserva que você guardou ao ativar. Cada um vale uma vez.",
    wrong: "Código reserva incorreto. Confira e tente de novo.",
    switchTo: "Usar o código do app",
  },
} as const;

function CodeStep({
  onSignedIn,
  onRestart,
}: {
  onSignedIn: () => void;
  onRestart: (message: string) => void;
}) {
  const verify = useVerifyTwoFactor();
  const shake = useShake();
  const [kind, setKind] = useState<"totp" | "backup">("totp");
  const [error, setError] = useState("");
  const copy = CODE_COPY[kind];

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s+/g, "");
    if (!code) {
      setError("Digite o código.");
      shake.show();
      return;
    }
    verify.mutate(
      { code, kind },
      {
        onSuccess: onSignedIn,
        onError: (err) => {
          const reason = apiErrorCode(err);
          // o pedido de código venceu ou foi descartado: só entrando de novo com a senha
          if (reason === "INVALID_TWO_FACTOR_COOKIE") return onRestart(CODE_EXPIRED);
          if (
            reason === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE" ||
            reason === "ACCOUNT_TEMPORARILY_LOCKED"
          )
            return onRestart(TOO_MANY);
          setError(
            isApiError(err) && err.status === 429
              ? TOO_MANY
              : isApiError(err) && (err.status === 401 || err.status === 400)
                ? copy.wrong
                : "Não foi possível confirmar agora. Tente de novo.",
          );
          shake.show();
        },
      },
    );
  };

  return (
    <AuthLayout title="Entrar">
      <form className="form-stack" onSubmit={onSubmit} noValidate>
        <div ref={shake.wrap} className="t-input-wrap form-stack">
          <label className="field" htmlFor="code">
            <span className="field-label">{copy.label}</span>
            <Input
              key={kind}
              id="code"
              name="code"
              type="text"
              autoComplete="one-time-code"
              inputMode={kind === "totp" ? "numeric" : "text"}
              className="t-input mono"
              onInput={shake.clear}
              aria-describedby="codigo-ajuda codigo-erro"
              required
            />
          </label>
          <p id="codigo-ajuda" className="muted">
            {copy.help}
          </p>
          <p id="codigo-erro" className="t-error-msg" role="alert" aria-live="assertive">
            {error}
          </p>
        </div>
        <Button type="submit" variant="primary" className="btn--block" disabled={verify.isPending}>
          {verify.isPending ? "Confirmando…" : "Confirmar"}
        </Button>
        <div className="auth-foot">
          <button
            type="button"
            className="link"
            onClick={() => {
              setError("");
              shake.clear();
              setKind(kind === "totp" ? "backup" : "totp");
            }}
          >
            {copy.switchTo}
          </button>
        </div>
      </form>
    </AuthLayout>
  );
}
