import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useId, useState } from "react";
import { useContactFacets, useCreateContact } from "../../features/contacts/api.ts";
import { apiErrorCode, isApiError } from "../../lib/api.ts";
import { formErrors } from "../states.tsx";
import { TagEditor } from "../tag-editor.tsx";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";
import { Input, Textarea } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { toast } from "../ui/toast.tsx";

/** Campos com erro embaixo; o resto (origem, observações, tags, erro do servidor) vira erro geral. */
const SHOWN_ERRORS = ["name", "phone", "email"] as const;

/** Cadastro manual: nome e telefone obrigatórios; número repetido aponta para a ficha que já existe. */
export function NewContactDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const navigate = useNavigate();
  const create = useCreateContact();
  const facets = useContactFacets();
  const [tags, setTags] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [duplicateId, setDuplicateId] = useState<string | null>(null);

  const close = (v: boolean) => {
    if (!v) {
      setTags([]);
      setErrors({});
      setDuplicateId(null);
    }
    onOpenChange(v);
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const phone = String(data.get("phone") ?? "").trim();
    const next: Record<string, string> = {};
    if (!name) next.name = "Informe o nome.";
    if (phone.replace(/\D/g, "").length < 10) next.phone = "Informe o telefone com DDD.";
    setErrors(next);
    setDuplicateId(null);
    if (Object.keys(next).length) return;
    create.mutate(
      {
        name,
        phone,
        email: String(data.get("email") ?? "").trim() || null,
        origin: String(data.get("origin") ?? "").trim() || null,
        notes: String(data.get("notes") ?? "").trim() || null,
        tags,
      },
      {
        onSuccess: (c) => {
          toast(`Contato ${c.name} criado.`);
          close(false);
          void navigate({ to: "/contatos/$id", params: { id: c.id } });
        },
        onError: (err) => {
          if (isApiError(err) && err.status === 409 && apiErrorCode(err) === "duplicate") {
            const body = err.body as { existingId?: string };
            setDuplicateId(body.existingId ?? null);
            setErrors({ phone: "Esse telefone já está cadastrado." });
            return;
          }
          setErrors(formErrors(err, SHOWN_ERRORS));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        title="Novo contato"
        description="Depois de salvar, a ficha abre e você pode iniciar a conversa."
        initialFocus="input"
      >
        <form className="form-stack" onSubmit={submit} noValidate>
          <Field label="Nome" htmlFor={`${id}-nome`} error={errors.name}>
            <Input
              id={`${id}-nome`}
              name="name"
              autoComplete="off"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? `${id}-nome-erro` : undefined}
            />
          </Field>
          <Field
            label="Telefone"
            htmlFor={`${id}-tel`}
            error={errors.phone}
            hint="Com DDD. Ex.: 51 99999-0000"
          >
            <Input
              id={`${id}-tel`}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              aria-invalid={Boolean(errors.phone)}
              aria-describedby={errors.phone ? `${id}-tel-erro` : undefined}
            />
          </Field>
          {duplicateId ? (
            <p className="form-note">
              <Link
                to="/contatos/$id"
                params={{ id: duplicateId }}
                className="link"
                onClick={() => close(false)}
              >
                Abrir a ficha desse contato
              </Link>
            </p>
          ) : null}
          <div className="form-row">
            <Field label="E-mail" htmlFor={`${id}-email`} error={errors.email}>
              <Input
                id={`${id}-email`}
                name="email"
                type="email"
                inputMode="email"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? `${id}-email-erro` : undefined}
              />
            </Field>
            <Field label="Origem" htmlFor={`${id}-origem`}>
              <Input
                id={`${id}-origem`}
                name="origin"
                list={`${id}-origens`}
                placeholder="Instagram, indicação…"
                autoComplete="off"
              />
              <datalist id={`${id}-origens`}>
                {(facets.data?.origins ?? []).map((o) => (
                  <option key={o.name} value={o.name} />
                ))}
              </datalist>
            </Field>
          </div>
          <TagEditor tags={tags} onChange={setTags} />
          <Field label="Observações" htmlFor={`${id}-obs`}>
            <Textarea id={`${id}-obs`} name="notes" rows={2} />
          </Field>
          {errors.form ? (
            <p className="field-error" role="alert">
              {errors.form}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" onClick={() => close(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={create.isPending}>
              Salvar contato
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
