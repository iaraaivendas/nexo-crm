import type { Plan } from "@nexo/shared";
import { type FormEvent, useId, useState } from "react";
import { useCreateOrganization } from "../../features/superadmin/api.ts";
import type { OrgSummary } from "../../features/superadmin/types.ts";
import { apiErrorCode, validationIssues } from "../../lib/api.ts";
import { cn } from "../../lib/utils.ts";
import { BR_TIMEZONES } from "../config/timezones.ts";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";
import { Input, Select } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { toast } from "../ui/toast.tsx";
import { orgSlug, PLAN_OPTIONS } from "./org-form.ts";

type Errors = Partial<Record<"name" | "slug" | "adminEmail" | "form", string>>;

/** Cria organização com plano e convida o primeiro admin por e-mail. */
export function NewOrgDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated?: (org: OrgSummary) => void;
}) {
  const id = useId();
  const create = useCreateOrganization();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [timezone, setTimezone] = useState("America/Sao_Paulo");
  const [plan, setPlan] = useState<Plan>("essencial");
  const [adminEmail, setAdminEmail] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const shownSlug = slugTouched ? slug : orgSlug(name);

  const close = (v: boolean) => {
    if (!v) {
      setName("");
      setSlug("");
      setSlugTouched(false);
      setTimezone("America/Sao_Paulo");
      setPlan("essencial");
      setAdminEmail("");
      setErrors({});
    }
    onOpenChange(v);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next: Errors = {};
    if (!name.trim()) next.name = "Dê um nome à organização.";
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(shownSlug))
      next.slug = "Use letras minúsculas, números e hífens (ex.: clinica-aurora).";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail.trim()))
      next.adminEmail = "Digite um e-mail válido, como nome@empresa.com.";
    setErrors(next);
    if (Object.keys(next).length) return;
    create.mutate(
      { name: name.trim(), slug: shownSlug, timezone, plan, adminEmail: adminEmail.trim() },
      {
        onSuccess: (org) => {
          toast(`${org.name} criada. Convite de admin enviado para ${adminEmail.trim()}.`);
          close(false);
          onCreated?.(org);
        },
        onError: (err) => {
          if (apiErrorCode(err) === "slug_taken")
            return setErrors({ slug: "Esse endereço já está em uso. Escolha outro." });
          const issues = validationIssues(err);
          if (Object.keys(issues).length) return setErrors(issues);
          setErrors({ form: errorMessage(err) });
        },
      },
    );
  };

  const fieldProps = (key: keyof Errors) => ({
    "aria-invalid": Boolean(errors[key]),
    "aria-describedby": errors[key] ? `${id}-${key}-erro` : undefined,
  });

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        title="Nova organização"
        description="O admin recebe um convite por e-mail para criar a senha e entrar."
        initialFocus="input"
        wide
      >
        <form className="form-stack" onSubmit={submit} noValidate>
          <div className="form-row">
            <Field label="Nome" htmlFor={`${id}-name`} error={errors.name}>
              <Input
                id={`${id}-name`}
                value={name}
                placeholder="Ex.: Clínica Aurora"
                {...fieldProps("name")}
                onChange={(e) => {
                  setName(e.target.value);
                  setErrors((x) => ({ ...x, name: undefined }));
                }}
              />
            </Field>
            <Field
              label="Endereço"
              htmlFor={`${id}-slug`}
              error={errors.slug}
              hint="Identifica a organização nos links e na API."
            >
              <Input
                id={`${id}-slug`}
                className="mono"
                value={shownSlug}
                spellCheck={false}
                autoCapitalize="off"
                {...fieldProps("slug")}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value);
                  setErrors((x) => ({ ...x, slug: undefined }));
                }}
              />
            </Field>
          </div>
          <div className="form-row">
            <Field label="E-mail do admin" htmlFor={`${id}-adminEmail`} error={errors.adminEmail}>
              <Input
                id={`${id}-adminEmail`}
                type="email"
                autoComplete="off"
                value={adminEmail}
                placeholder="nome@empresa.com"
                {...fieldProps("adminEmail")}
                onChange={(e) => {
                  setAdminEmail(e.target.value);
                  setErrors((x) => ({ ...x, adminEmail: undefined }));
                }}
              />
            </Field>
            <Field label="Fuso horário" htmlFor={`${id}-tz`}>
              <Select
                id={`${id}-tz`}
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              >
                {BR_TIMEZONES.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <fieldset className="role-pick">
            <legend className="field-label">Plano</legend>
            {PLAN_OPTIONS.map((p) => (
              <label key={p.id} className={cn("role-opt", plan === p.id && "is-picked")}>
                <input
                  type="radio"
                  name={`${id}-plano`}
                  value={p.id}
                  checked={plan === p.id}
                  onChange={() => setPlan(p.id)}
                />
                <span>
                  <strong>{p.label}</strong>
                  <span className="muted">{p.summary}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {errors.form ? (
            <p className="field-error" role="alert">
              {errors.form}
            </p>
          ) : null}
          <DialogFooter>
            <Button onClick={() => close(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={create.isPending}>
              Criar organização
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
