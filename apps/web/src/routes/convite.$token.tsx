import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { MailX } from "lucide-react";
import { type FormEvent, useState } from "react";
import { AuthLayout } from "../components/auth-layout.tsx";
import { LoadingState } from "../components/states.tsx";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { Field } from "../components/ui/label.tsx";
import { useAcceptInvitation, useInvitation } from "../features/auth/api.ts";
import { apiErrorCode } from "../lib/api.ts";
import { formatDate } from "../lib/format.ts";

export const Route = createFileRoute("/convite/$token")({
  component: InvitePage,
});

function InvitePage() {
  const { token } = Route.useParams();
  const invitation = useInvitation(token);
  const accept = useAcceptInvitation();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"sign-up" | "sign-in">("sign-up");
  const [errors, setErrors] = useState<{ name?: string; password?: string }>({});

  if (invitation.isPending) {
    return (
      <AuthLayout title="Convite">
        <LoadingState rows={3} label="Carregando convite" />
      </AuthLayout>
    );
  }
  const inv = invitation.data;
  if (inv?.status !== "pending") {
    return (
      <AuthLayout title="Convite indisponível">
        <div className="notice notice--warn" role="alert">
          <MailX aria-hidden="true" />
          <span>
            {inv?.status === "accepted"
              ? "Este convite já foi usado. Entre com a sua conta."
              : "Este convite expirou ou foi cancelado. Peça um novo ao responsável pela conta."}
          </span>
        </div>
        <Button asChild variant="primary" className="btn--block">
          <Link to="/login" search={{ redirect: undefined }}>
            Ir para entrar
          </Link>
        </Button>
      </AuthLayout>
    );
  }

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const next: typeof errors = {};
    if (mode === "sign-up" && !name) next.name = "Informe seu nome.";
    if (password.length < 8) next.password = "Use ao menos 8 caracteres.";
    setErrors(next);
    if (Object.keys(next).length) return;
    accept.mutate(
      { invitationId: inv.id, email: inv.email, name, password, mode },
      { onSuccess: () => void navigate({ to: "/" }) },
    );
  };

  const code = apiErrorCode(accept.error);
  const apiError =
    code === "USER_ALREADY_EXISTS"
      ? "Já existe uma conta com este e-mail. Use “Já tenho conta”."
      : code === "INVALID_EMAIL_OR_PASSWORD"
        ? "Senha incorreta."
        : accept.isError
          ? "Não foi possível aceitar o convite. Tente de novo."
          : "";

  return (
    <AuthLayout
      title={`Entrar na ${inv.organizationName}`}
      subtitle={
        <>
          Convite para <strong style={{ color: "var(--ink)" }}>{inv.email}</strong> como{" "}
          {inv.role === "admin" ? "admin" : "usuário"}. Vale até {formatDate(inv.expiresAt)}.
        </>
      }
    >
      <form className="form-stack" onSubmit={onSubmit} noValidate>
        {mode === "sign-up" ? (
          <Field label="Seu nome" htmlFor="name" error={errors.name}>
            <Input id="name" name="name" autoComplete="name" aria-invalid={Boolean(errors.name)} />
          </Field>
        ) : null}
        <Field
          label={mode === "sign-up" ? "Crie uma senha" : "Sua senha"}
          htmlFor="password"
          error={errors.password}
          hint={mode === "sign-up" ? "Ao menos 8 caracteres." : undefined}
        >
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
            aria-invalid={Boolean(errors.password)}
          />
        </Field>
        {apiError ? (
          <p className="field-error" role="alert">
            {apiError}
          </p>
        ) : null}
        <Button type="submit" variant="primary" className="btn--block" disabled={accept.isPending}>
          {accept.isPending
            ? "Entrando…"
            : mode === "sign-up"
              ? "Criar conta e entrar"
              : "Entrar e aceitar"}
        </Button>
        <div className="auth-foot">
          <button
            type="button"
            className="link"
            onClick={() => {
              setMode(mode === "sign-up" ? "sign-in" : "sign-up");
              setErrors({});
              accept.reset();
            }}
          >
            {mode === "sign-up" ? "Já tenho conta" : "Ainda não tenho conta"}
          </button>
        </div>
      </form>
    </AuthLayout>
  );
}
