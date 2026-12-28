import { isInstanceName } from "@nexo/shared";
import { type FormEvent, useId, useState } from "react";
import { useLinkConnection } from "../../features/superadmin/api.ts";
import type { ConnectionLink } from "../../features/superadmin/types.ts";
import { apiErrorCode, validationIssues } from "../../lib/api.ts";
import { cn } from "../../lib/utils.ts";
import { handlePlanLimit } from "../plan-limit-dialog.tsx";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { toast } from "../ui/toast.tsx";

type Provider = "uazapi" | "evolution";

const PROVIDERS = [
  {
    id: "uazapi",
    label: "Orkesio (recomendado)",
    text: "Antiga Uazapi. O admin conecta lendo o QR code. Também vincula uma instância que já existe.",
  },
  {
    id: "evolution",
    label: "Evolution (servidor próprio)",
    text: "Vincula uma instância da Evolution que já existe ou cria uma nova.",
  },
] as const;

/** Evolution: vincular uma instância que já existe ou criar uma nova. */
const MODES = [
  {
    id: "link",
    label: "Instância que já existe",
    text: "Vincula uma instância da Evolution que já está em uso (ex.: a da Ana).",
  },
  {
    id: "create",
    label: "Criar instância nova",
    text: "Cria a instância na Evolution; o admin conecta lendo o QR code.",
  },
] as const;

const NAME_ERROR = "Use de 2 a 64 letras, números, _ ou - (ex.: be-essence).";

/**
 * Vincula um número de WhatsApp à organização, pela Uazapi (padrão) ou por uma instância da
 * Evolution. O token de uma instância da Uazapi só existe neste diálogo: sai do campo ao enviar,
 * ao trocar de provedor e ao fechar, e nenhuma resposta o devolve.
 */
export function LinkConnectionDialog({
  orgId,
  open,
  onOpenChange,
}: {
  orgId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const id = useId();
  const link = useLinkConnection(orgId);
  const [provider, setProvider] = useState<Provider>("uazapi");
  const [instanceName, setInstanceName] = useState("");
  const [mode, setMode] = useState<"link" | "create">("link");
  const [hasInstance, setHasInstance] = useState(false);
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const clearErrors = () => {
    setError(null);
    setTokenError(null);
    setFormError(null);
  };

  const close = (v: boolean) => {
    if (!v) {
      setProvider("uazapi");
      setInstanceName("");
      setMode("link");
      setHasInstance(false);
      setToken("");
      clearErrors();
      // a mutação guarda o corpo enviado; solta o token junto com o diálogo
      link.reset();
    }
    onOpenChange(v);
  };

  const pickProvider = (next: Provider) => {
    setProvider(next);
    setHasInstance(false);
    setToken("");
    clearErrors();
  };

  const toggleInstance = () => {
    setHasInstance((v) => !v);
    setToken("");
    setTokenError(null);
    setFormError(null);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = instanceName.trim();
    const secret = token.trim();
    const linksUazapi = provider === "uazapi" && hasInstance;
    const nameInvalid = !isInstanceName(value);
    const tokenMissing = linksUazapi && !secret;
    if (nameInvalid || tokenMissing) {
      clearErrors();
      if (nameInvalid) setError(NAME_ERROR);
      if (tokenMissing) setTokenError("Informe o token da instância.");
      return;
    }

    const input: ConnectionLink =
      provider === "evolution"
        ? { instanceName: value, mode }
        : linksUazapi
          ? { provider: "uazapi", instanceName: value, mode: "link", token: secret }
          : { provider: "uazapi", instanceName: value, mode: "create" };
    const done =
      provider === "uazapi" && !linksUazapi
        ? `Conexão ${value} criada.`
        : `Instância ${value} vinculada.`;

    link.mutate(input, {
      onSuccess: () => {
        toast(done);
        close(false);
      },
      onError: (err) => {
        if (handlePlanLimit(err)) return close(false);
        clearErrors();
        const issues = validationIssues(err);
        const code = apiErrorCode(err);
        if (issues.instanceName) setError(issues.instanceName);
        else if (issues.token) setTokenError(issues.token);
        else if (code === "instance_taken") setError(errorMessage(err));
        else if (code === "uazapi_invalid_instance") setTokenError(errorMessage(err));
        else setFormError(errorMessage(err));
      },
    });
  };

  const isUazapi = provider === "uazapi";
  const submitLabel = !isUazapi
    ? "Vincular número"
    : hasInstance
      ? "Vincular instância"
      : "Criar conexão";

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        title="Vincular número"
        description="A chave da instância fica guardada cifrada e nunca aparece na tela."
        initialFocus="input[type='text']"
      >
        <form className="form-stack" onSubmit={submit} noValidate>
          <fieldset className="role-pick">
            <legend className="field-label">Como conectar</legend>
            {PROVIDERS.map((p) => (
              <label key={p.id} className={cn("role-opt", provider === p.id && "is-picked")}>
                <input
                  type="radio"
                  name={`${id}-provedor`}
                  checked={provider === p.id}
                  aria-labelledby={`${id}-${p.id}-nome`}
                  aria-describedby={`${id}-${p.id}-texto`}
                  onChange={() => pickProvider(p.id)}
                />
                <span>
                  <strong id={`${id}-${p.id}-nome`}>{p.label}</strong>
                  <span id={`${id}-${p.id}-texto`} className="muted">
                    {p.text}
                  </span>
                </span>
              </label>
            ))}
            <label className="role-opt is-disabled">
              <input
                type="radio"
                name={`${id}-provedor`}
                disabled
                aria-labelledby={`${id}-meta-nome`}
                aria-describedby={`${id}-meta-texto`}
              />
              <span>
                <strong id={`${id}-meta-nome`}>API oficial da Meta</strong>
                <span id={`${id}-meta-texto`} className="muted">
                  Em breve
                </span>
              </span>
            </label>
          </fieldset>

          <Field
            label={isUazapi ? "Nome da conexão" : "Nome da instância"}
            htmlFor={`${id}-inst`}
            error={error}
          >
            <Input
              id={`${id}-inst`}
              className="mono"
              value={instanceName}
              spellCheck={false}
              autoCapitalize="off"
              placeholder="be-essence"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${id}-inst-erro` : undefined}
              onChange={(e) => {
                setInstanceName(e.target.value);
                setError(null);
              }}
            />
          </Field>

          {isUazapi ? (
            <>
              {hasInstance ? (
                <Field
                  label="Token da instância"
                  htmlFor={`${id}-token`}
                  error={tokenError}
                  hint="Fica guardado cifrado e nunca volta para a tela."
                >
                  <Input
                    id={`${id}-token`}
                    className="mono"
                    type="password"
                    autoComplete="off"
                    value={token}
                    spellCheck={false}
                    autoCapitalize="off"
                    aria-invalid={Boolean(tokenError)}
                    aria-describedby={tokenError ? `${id}-token-erro` : undefined}
                    onChange={(e) => {
                      setToken(e.target.value);
                      setTokenError(null);
                    }}
                  />
                </Field>
              ) : null}
              <p className="muted" style={{ fontSize: 13 }}>
                <button type="button" className="link" onClick={toggleInstance}>
                  {hasInstance ? "Prefiro criar uma instância nova" : "Já tenho a instância"}
                </button>
              </p>
            </>
          ) : (
            <fieldset className="role-pick">
              <legend className="field-label">Como</legend>
              {MODES.map((m) => (
                <label key={m.id} className={cn("role-opt", mode === m.id && "is-picked")}>
                  <input
                    type="radio"
                    name={`${id}-modo`}
                    checked={mode === m.id}
                    onChange={() => setMode(m.id)}
                  />
                  <span>
                    <strong>{m.label}</strong>
                    <span className="muted">{m.text}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}

          {formError ? (
            <p className="field-error" role="alert">
              {formError}
            </p>
          ) : null}
          <DialogFooter>
            <Button onClick={() => close(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={link.isPending}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
