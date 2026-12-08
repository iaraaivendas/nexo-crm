import { PLAN_LABELS, requiredPlanFor } from "@nexo/shared";
import { createFileRoute } from "@tanstack/react-router";
import { MailPlus, UserPlus } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { Avatar } from "../../../components/avatar.tsx";
import { CfgCard } from "../../../components/config/parts.tsx";
import { handlePlanLimit, showPlanLimit } from "../../../components/plan-limit-dialog.tsx";
import { EmptyState, ErrorState, errorMessage } from "../../../components/states.tsx";
import { Button } from "../../../components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../../../components/ui/dialog.tsx";
import { Input, Select } from "../../../components/ui/input.tsx";
import { Field } from "../../../components/ui/label.tsx";
import { SkeletonLines } from "../../../components/ui/reveal.tsx";
import { toast } from "../../../components/ui/toast.tsx";
import { useSession } from "../../../features/auth/api.ts";
import type { MemberRole } from "../../../features/auth/types.ts";
import {
  useCancelInvitation,
  useInvitations,
  useInvite,
  useMembers,
  useUpdateMember,
} from "../../../features/members/api.ts";
import type { Member } from "../../../features/members/types.ts";
import { apiErrorCode, validationIssues } from "../../../lib/api.ts";
import { countLabel, formatDate } from "../../../lib/format.ts";
import { cn } from "../../../lib/utils.ts";

export const Route = createFileRoute("/_app/configuracoes/time")({
  component: TimePage,
});

const ROLE_LABEL: Record<MemberRole, string> = { admin: "Admin", usuario: "Usuário" };

function TimePage() {
  const session = useSession();
  const members = useMembers();
  const invites = useInvitations();
  const update = useUpdateMember();
  const cancel = useCancelInvitation();
  const [inviting, setInviting] = useState(false);
  const [deactivating, setDeactivating] = useState<Member | null>(null);
  const org = session.organization;
  if (!org) return null;

  const list = members.data ?? [];
  const pending = invites.data ?? [];
  const used = list.filter((m) => m.active).length + pending.length;
  const limit = org.limits.users;

  const blockedByPlan = (needed: number) => {
    if (needed <= limit) return false;
    const plan = requiredPlanFor("users", needed);
    if (plan) showPlanLimit("users", plan);
    else
      toast.error(
        `O plano ${PLAN_LABELS[org.plan]} comporta até ${limit} pessoas. Desative alguém para abrir vaga.`,
      );
    return true;
  };

  const setActive = (m: Member, active: boolean) =>
    update.mutate(
      { id: m.id, active },
      {
        onSuccess: () => {
          toast(active ? `${m.name} voltou ao time.` : `${m.name} foi desativado.`);
          setDeactivating(null);
        },
        onError: (e) => {
          if (handlePlanLimit(e)) return;
          toast.error(
            apiErrorCode(e) === "self" ? "Você não pode desativar a si mesmo." : errorMessage(e),
          );
        },
      },
    );

  const setRole = (m: Member, role: MemberRole) =>
    update.mutate(
      { id: m.id, role },
      {
        onSuccess: () => toast(`${m.name} agora é ${ROLE_LABEL[role].toLowerCase()}.`),
        onError: (e) =>
          toast.error(
            apiErrorCode(e) === "self"
              ? "Você não pode mudar o seu próprio papel."
              : errorMessage(e),
          ),
      },
    );

  return (
    <div className="cfg-stack">
      <CfgCard
        labelledBy="cfg-time"
        title="Time"
        description={`${used} de ${limit} pessoas do plano ${PLAN_LABELS[org.plan]} (ativas e convites pendentes)`}
        actions={
          <Button
            variant="primary"
            // Sem a lista não dá para saber se há vaga no plano: espera carregar.
            disabled={members.isPending || invites.isPending}
            onClick={() => {
              if (!blockedByPlan(used + 1)) setInviting(true);
            }}
          >
            <UserPlus aria-hidden="true" />
            Convidar pessoa
          </Button>
        }
      >
        {members.isError ? (
          <ErrorState error={members.error} onRetry={() => void members.refetch()} />
        ) : members.isLoading ? (
          <SkeletonLines rows={4} height={40} />
        ) : (
          <ul className="cfg-list" aria-label="Pessoas do time">
            {list.map((m) => {
              const me = m.userId === session.user.id;
              return (
                <li key={m.id} className={cn("mrow", !m.active && "is-off")}>
                  <Avatar name={m.name} size={36} />
                  <span className="mrow-main">
                    <span className="connrow-title">
                      <strong className="ellipsis">
                        {m.name}
                        {me ? <span className="muted"> (você)</span> : null}
                      </strong>
                      {m.active ? null : (
                        <span className="chip chip-mute mrow-status-inline">Desativado</span>
                      )}
                    </span>
                    <span className="muted ellipsis">{m.email}</span>
                  </span>
                  <label className="sr-only" htmlFor={`papel-${m.id}`}>
                    Papel de {m.name}
                  </label>
                  <Select
                    id={`papel-${m.id}`}
                    className="mrow-role"
                    value={m.role}
                    disabled={me || !m.active || update.isPending}
                    onChange={(e) => setRole(m, e.target.value as MemberRole)}
                  >
                    <option value="usuario">Usuário</option>
                    <option value="admin">Admin</option>
                  </Select>
                  <span className="mrow-status">
                    <span className={m.active ? "chip chip-ok" : "chip chip-mute"}>
                      {m.active ? "Ativo" : "Desativado"}
                    </span>
                  </span>
                  {me ? (
                    <span className="mrow-action" />
                  ) : m.active ? (
                    <Button size="sm" className="mrow-action" onClick={() => setDeactivating(m)}>
                      Desativar
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      className="mrow-action"
                      onClick={() => {
                        if (!blockedByPlan(used + 1)) setActive(m, true);
                      }}
                    >
                      Reativar
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="cfg-note muted">
          Admin convida pessoas e muda as configurações. Usuário atende conversas, move cards e
          agenda.
        </p>
      </CfgCard>

      <CfgCard
        labelledBy="cfg-convites"
        title="Convites pendentes"
        description={
          pending.length
            ? countLabel(
                pending.length,
                "convite esperando resposta",
                "convites esperando resposta",
              )
            : undefined
        }
      >
        {invites.isLoading ? (
          <SkeletonLines rows={2} height={32} />
        ) : pending.length ? (
          <ul className="cfg-list" aria-label="Convites pendentes">
            {pending.map((i) => (
              <li key={i.id} className="mrow">
                <span className="mrow-icon" aria-hidden="true">
                  <MailPlus />
                </span>
                <span className="mrow-main">
                  <strong className="ellipsis">{i.email}</strong>
                  <span className="muted">
                    {ROLE_LABEL[i.role]} · vale até {formatDate(i.expiresAt)}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="mrow-action"
                  disabled={cancel.isPending}
                  onClick={() =>
                    cancel.mutate(i.id, {
                      onSuccess: () => toast(`Convite para ${i.email} cancelado.`),
                      onError: (e) => toast.error(errorMessage(e)),
                    })
                  }
                >
                  Cancelar convite
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="Nenhum convite esperando"
            text="Quem você convidar aparece aqui até aceitar."
          />
        )}
      </CfgCard>

      <InviteDialog open={inviting} onOpenChange={setInviting} />
      <Dialog open={Boolean(deactivating)} onOpenChange={(v) => !v && setDeactivating(null)}>
        <DialogContent
          title={`Desativar ${deactivating?.name ?? ""}?`}
          description="A pessoa perde o acesso a esta organização na hora. Conversas e cards atribuídos a ela continuam como estão, e você pode reativá-la depois."
        >
          <DialogFooter>
            <Button onClick={() => setDeactivating(null)}>Cancelar</Button>
            <Button
              variant="danger"
              disabled={update.isPending}
              onClick={() => deactivating && setActive(deactivating, false)}
            >
              Desativar pessoa
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function InviteDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const id = useId();
  const invite = useInvite();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MemberRole>("usuario");
  const [error, setError] = useState<string | null>(null);

  const close = (v: boolean) => {
    if (!v) {
      setEmail("");
      setRole("usuario");
      setError(null);
    }
    onOpenChange(v);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError("Digite um e-mail válido, como nome@empresa.com.");
      return;
    }
    invite.mutate(
      { email: value, role },
      {
        onSuccess: () => {
          toast(`Convite enviado para ${value}.`);
          close(false);
        },
        onError: (err) => {
          if (handlePlanLimit(err)) {
            close(false);
            return;
          }
          const code = apiErrorCode(err);
          setError(
            code === "already_member"
              ? "Essa pessoa já faz parte do time."
              : code === "already_invited"
                ? "Já existe um convite pendente para esse e-mail."
                : (validationIssues(err).email ?? errorMessage(err)),
          );
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        title="Convidar pessoa"
        description="Ela recebe um e-mail para criar a senha e entra só nesta organização."
        initialFocus="input"
      >
        <form className="form-stack" onSubmit={submit} noValidate>
          <Field label="E-mail" htmlFor={`${id}-email`} error={error}>
            <Input
              id={`${id}-email`}
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(null);
              }}
              placeholder="nome@empresa.com"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${id}-email-erro` : undefined}
            />
          </Field>
          <fieldset className="role-pick">
            <legend className="field-label">Papel</legend>
            {(["usuario", "admin"] as const).map((r) => (
              <label key={r} className={cn("role-opt", role === r && "is-picked")}>
                <input
                  type="radio"
                  name={`${id}-papel`}
                  value={r}
                  checked={role === r}
                  onChange={() => setRole(r)}
                />
                <span>
                  <strong>{ROLE_LABEL[r]}</strong>
                  <span className="muted">
                    {r === "admin"
                      ? "Também convida pessoas e muda as configurações."
                      : "Atende conversas, move cards e agenda."}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <DialogFooter>
            <Button onClick={() => close(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={invite.isPending}>
              Enviar convite
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
