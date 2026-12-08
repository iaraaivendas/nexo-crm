import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { AuthLayout } from "../components/auth-layout.tsx";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { Field } from "../components/ui/label.tsx";
import { useRequestPasswordReset, useResetPassword } from "../features/auth/api.ts";
import { apiErrorCode } from "../lib/api.ts";

export const Route = createFileRoute("/recuperar-senha")({
  validateSearch: (s: Record<string, unknown>) => ({
    token: typeof s.token === "string" ? s.token : undefined,
    // o Better Auth volta com ?error=INVALID_TOKEN quando o link venceu ou já foi usado
    error: typeof s.error === "string" ? s.error : undefined,
  }),
  component: RecoverPage,
});

function RecoverPage() {
  const { token, error } = Route.useSearch();
  return token ? <NewPassword token={token} /> : <RequestLink expired={Boolean(error)} />;
}

function RequestLink({ expired = false }: { expired?: boolean }) {
  const request = useRequestPasswordReset();
  const [error, setError] = useState("");
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Informe um e-mail válido.");
      return;
    }
    setError("");
    request.mutate(email);
  };
  if (request.isSuccess) {
    return (
      <AuthLayout title="Confira seu e-mail">
        <div className="notice" role="status">
          <CheckCircle2 aria-hidden="true" />
          <span>
            Se o e-mail estiver cadastrado, enviamos um link para criar uma nova senha. Ele vale por
            1 hora.
          </span>
        </div>
        <Link
          to="/login"
          search={{ redirect: undefined }}
          className="link"
          style={{ alignSelf: "center" }}
        >
          Voltar para entrar
        </Link>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Recuperar senha" subtitle="Enviamos um link para você criar uma senha nova.">
      {expired ? (
        <div className="notice" role="status">
          <AlertTriangle aria-hidden="true" />
          <span>Este link venceu ou já foi usado. Peça um novo abaixo.</span>
        </div>
      ) : null}
      <form className="form-stack" onSubmit={onSubmit} noValidate>
        <Field label="E-mail" htmlFor="email" error={error}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            aria-invalid={Boolean(error)}
          />
        </Field>
        {request.isError ? (
          <p className="field-error" role="alert">
            Não foi possível enviar agora. Tente de novo.
          </p>
        ) : null}
        <Button type="submit" variant="primary" className="btn--block" disabled={request.isPending}>
          {request.isPending ? "Enviando…" : "Enviar link"}
        </Button>
        <div className="auth-foot">
          <Link to="/login" search={{ redirect: undefined }} className="link">
            Voltar para entrar
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}

function NewPassword({ token }: { token: string }) {
  const reset = useResetPassword();
  const [error, setError] = useState("");
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const password = String(data.get("password") ?? "");
    const confirm = String(data.get("confirm") ?? "");
    if (password.length < 8) return setError("Use ao menos 8 caracteres.");
    if (password !== confirm) return setError("As senhas não são iguais.");
    setError("");
    reset.mutate({ token, newPassword: password });
  };
  if (reset.isSuccess) {
    return (
      <AuthLayout title="Senha criada">
        <div className="notice" role="status">
          <CheckCircle2 aria-hidden="true" />
          <span>Pronto. Agora é só entrar com a senha nova.</span>
        </div>
        <Button asChild variant="primary" className="btn--block">
          <Link to="/login" search={{ redirect: undefined }}>
            Entrar
          </Link>
        </Button>
      </AuthLayout>
    );
  }
  const expired = apiErrorCode(reset.error) === "INVALID_TOKEN";
  return (
    <AuthLayout title="Criar nova senha">
      <form className="form-stack" onSubmit={onSubmit} noValidate>
        <Field label="Nova senha" htmlFor="password" hint="Ao menos 8 caracteres.">
          <Input id="password" name="password" type="password" autoComplete="new-password" />
        </Field>
        <Field label="Repita a senha" htmlFor="confirm" error={error}>
          <Input
            id="confirm"
            name="confirm"
            type="password"
            autoComplete="new-password"
            aria-invalid={Boolean(error)}
          />
        </Field>
        {reset.isError ? (
          <p className="field-error" role="alert">
            {expired
              ? "Este link expirou. Peça um novo."
              : "Não foi possível salvar. Tente de novo."}
          </p>
        ) : null}
        <Button type="submit" variant="primary" className="btn--block" disabled={reset.isPending}>
          {reset.isPending ? "Salvando…" : "Salvar senha"}
        </Button>
        {expired ? (
          <div className="auth-foot">
            <Link
              to="/recuperar-senha"
              search={{ token: undefined, error: undefined }}
              className="link"
            >
              Pedir novo link
            </Link>
          </div>
        ) : null}
      </form>
    </AuthLayout>
  );
}
