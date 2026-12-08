import { isInstanceName } from "@nexo/shared";
import { type FormEvent, useId, useState } from "react";
import { useLinkConnection } from "../../features/superadmin/api.ts";
import { validationIssues } from "../../lib/api.ts";
import { cn } from "../../lib/utils.ts";
import { handlePlanLimit } from "../plan-limit-dialog.tsx";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { toast } from "../ui/toast.tsx";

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

/** Vincula um número de WhatsApp (instância da Evolution) à organização. */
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
  const [instanceName, setInstanceName] = useState("");
  const [mode, setMode] = useState<"link" | "create">("link");
  const [error, setError] = useState<string | null>(null);

  const close = (v: boolean) => {
    if (!v) {
      setInstanceName("");
      setMode("link");
      setError(null);
    }
    onOpenChange(v);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = instanceName.trim();
    if (!isInstanceName(value))
      return setError("Use de 2 a 64 letras, números, _ ou - (ex.: be-essence).");
    link.mutate(
      { instanceName: value, mode },
      {
        onSuccess: () => {
          toast(`Instância ${value} vinculada.`);
          close(false);
        },
        onError: (err) => {
          if (handlePlanLimit(err)) return close(false);
          setError(validationIssues(err).instanceName ?? errorMessage(err));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        title="Vincular número"
        description="A chave da instância fica guardada cifrada e nunca aparece na tela."
        initialFocus="input"
      >
        <form className="form-stack" onSubmit={submit} noValidate>
          <Field label="Nome da instância" htmlFor={`${id}-inst`} error={error}>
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
          <DialogFooter>
            <Button onClick={() => close(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={link.isPending}>
              Vincular número
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
