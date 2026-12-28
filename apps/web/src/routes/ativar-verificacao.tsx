import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { Check, Copy } from "lucide-react";
import { type FormEvent, useState } from "react";
import { AuthLayout } from "../components/auth-layout.tsx";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { meQuery, useEnableTwoFactor, useVerifyTwoFactor } from "../features/auth/api.ts";
import { qrDataUrl, secretFromTotpUri } from "../features/auth/two-factor.ts";
import { apiErrorCode, isApiError } from "../lib/api.ts";
import { useShake } from "../lib/use-shake.ts";

export const Route = createFileRoute("/ativar-verificacao")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me) throw redirect({ to: "/login", search: { redirect: undefined } });
    // só o superadmin que ainda não ligou o app autenticador tem o que fazer aqui
    if (me.user.role !== "superadmin" || me.user.twoFactorEnabled) throw redirect({ to: "/" });
  },
  component: ActivateTwoFactorPage,
});

const TOO_MANY = "Muitas tentativas. Espere um minuto e tente de novo.";
const ALREADY_ENABLED =
  "Esta conta já tem um app autenticador cadastrado. Saia e entre de novo usando o código do app. Se o código não for pedido, fale com o suporte do Nexo.";

interface Setup {
  totpURI: string;
  backupCodes: string[];
}

function ActivateTwoFactorPage() {
  const [setup, setSetup] = useState<Setup | null>(null);
  return (
    <AuthLayout
      title="Ative a verificação em duas etapas"
      subtitle="O acesso de superadmin abre todas as clínicas. Além da senha, o Nexo vai pedir um código do app autenticador do seu celular."
    >
      {setup ? <SetupStep setup={setup} /> : <PasswordStep onReady={setSetup} />}
    </AuthLayout>
  );
}

/** Passo 1: a senha confirma que é a própria pessoa antes de gerar o segredo. */
function PasswordStep({ onReady }: { onReady: (setup: Setup) => void }) {
  const enable = useEnableTwoFactor();
  const shake = useShake();
  const [error, setError] = useState("");

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password") ?? "");
    if (!password) {
      setError("Digite sua senha.");
      shake.show();
      return;
    }
    enable.mutate(password, {
      onSuccess: onReady,
      onError: (err) => {
        setError(
          apiErrorCode(err) === "TOTP_ALREADY_ENABLED"
            ? ALREADY_ENABLED
            : isApiError(err) && err.status === 400
              ? "Senha incorreta. Tente de novo."
              : isApiError(err) && err.status === 401
                ? "Sua sessão terminou. Entre de novo."
                : isApiError(err) && err.status === 429
                  ? TOO_MANY
                  : "Não foi possível continuar agora. Tente de novo.",
        );
        shake.show();
      },
    });
  };

  return (
    <form className="form-stack" onSubmit={onSubmit} noValidate>
      <h2 className="tfa-step">Confirme sua senha</h2>
      <div ref={shake.wrap} className="t-input-wrap form-stack">
        <label className="field" htmlFor="password">
          <span className="field-label">Senha</span>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            className="t-input"
            onInput={shake.clear}
            aria-describedby="senha-erro"
            required
          />
        </label>
        <p id="senha-erro" className="t-error-msg" role="alert" aria-live="assertive">
          {error}
        </p>
      </div>
      <Button type="submit" variant="primary" className="btn--block" disabled={enable.isPending}>
        {enable.isPending ? "Conferindo…" : "Continuar"}
      </Button>
    </form>
  );
}

/** Passo 2: QR, chave para digitar, códigos reserva e o primeiro código do app. */
function SetupStep({ setup }: { setup: Setup }) {
  const verify = useVerifyTwoFactor();
  const navigate = useNavigate();
  const shake = useShake();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  const copyCodes = async () => {
    try {
      await navigator.clipboard.writeText(setup.backupCodes.join("\n"));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!saved) return;
    const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s+/g, "");
    if (!code) {
      setError("Digite o código.");
      shake.show();
      return;
    }
    verify.mutate(
      { code, kind: "totp" },
      {
        onSuccess: () => void navigate({ to: "/superadmin/organizacoes" }),
        onError: (err) => {
          setError(
            isApiError(err) && err.status === 429
              ? TOO_MANY
              : isApiError(err) && (err.status === 401 || err.status === 400)
                ? "Código incorreto. Confira o app e tente de novo."
                : "Não foi possível ativar agora. Tente de novo.",
          );
          shake.show();
        },
      },
    );
  };

  return (
    <form className="form-stack" onSubmit={onSubmit} noValidate>
      <h2 className="tfa-step">Leia o QR com o app autenticador</h2>
      <div className="qr-box">
        <img src={qrDataUrl(setup.totpURI)} alt="QR para o app autenticador" />
      </div>
      <p className="muted">Não consegue ler o QR? Digite esta chave no app:</p>
      <div className="key-box">
        <code className="mono key-plain">{secretFromTotpUri(setup.totpURI)}</code>
      </div>

      <h2 className="tfa-step" id="codigos-reserva">
        Códigos reserva
      </h2>
      <p className="muted">
        Se perder o celular, cada código entra uma vez no lugar do app. Guarde fora do celular.
      </p>
      <ul className="tfa-codes mono" aria-labelledby="codigos-reserva">
        {setup.backupCodes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <Button type="button" onClick={() => void copyCodes()}>
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? "Copiados" : "Copiar códigos"}
      </Button>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        Guardei os códigos reserva em lugar seguro
      </label>

      <div ref={shake.wrap} className="t-input-wrap form-stack">
        <label className="field" htmlFor="code">
          <span className="field-label">Código de verificação</span>
          <Input
            id="code"
            name="code"
            type="text"
            autoComplete="one-time-code"
            inputMode="numeric"
            className="t-input mono"
            onInput={shake.clear}
            aria-describedby="ativar-ajuda ativar-erro"
            required
          />
        </label>
        <p id="ativar-ajuda" className="muted">
          Digite o código de 6 dígitos que o app mostra para o Nexo CRM.
        </p>
        <p id="ativar-erro" className="t-error-msg" role="alert" aria-live="assertive">
          {error}
        </p>
      </div>
      <Button
        type="submit"
        variant="primary"
        className="btn--block"
        disabled={!saved || verify.isPending}
      >
        {verify.isPending ? "Ativando…" : "Ativar"}
      </Button>
    </form>
  );
}
