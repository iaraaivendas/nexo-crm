import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { CalendarCheck, LogOut, TriangleAlert } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Avatar } from "../../../components/avatar.tsx";
import { CfgCard } from "../../../components/config/parts.tsx";
import { ErrorState, errorMessage } from "../../../components/states.tsx";
import { Button } from "../../../components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../../../components/ui/dialog.tsx";
import { Select } from "../../../components/ui/input.tsx";
import { Field } from "../../../components/ui/label.tsx";
import { SkeletonLines } from "../../../components/ui/reveal.tsx";
import { toast } from "../../../components/ui/toast.tsx";
import { useSession, useSignOut } from "../../../features/auth/api.ts";
import {
  useChooseCalendar,
  useConnectGoogle,
  useDisconnectGoogle,
  useGoogleCalendars,
  useGoogleLink,
} from "../../../features/google/api.ts";
import { formatAgo } from "../../../lib/format.ts";

type Search = { google?: string };

export const Route = createFileRoute("/_app/configuracoes/minha-conta")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    google: typeof s.google === "string" && s.google ? s.google : undefined,
  }),
  component: MinhaContaPage,
});

function MinhaContaPage() {
  const session = useSession();
  const signOut = useSignOut();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const routeNavigate = Route.useNavigate();
  const qc = useQueryClient();

  // volta do Google: avisa uma vez e limpa a URL
  useEffect(() => {
    if (!search.google) return;
    void qc.invalidateQueries({ queryKey: ["google"] });
    if (search.google === "conectado") toast("Google Calendar conectado.");
    else toast.error("Não deu para conectar o Google. Tente de novo.");
    void routeNavigate({ search: {}, replace: true });
  }, [search.google, routeNavigate, qc]);

  const role = session.isSuperadmin
    ? "Superadmin"
    : session.membership?.role === "admin"
      ? "Admin"
      : "Usuário";

  return (
    <div className="cfg-stack">
      <CfgCard labelledBy="cfg-conta" title="Sua conta">
        <div className="me-row">
          <Avatar name={session.user.name} size={48} tone="team" />
          <div className="mrow-main">
            <strong className="ellipsis">{session.user.name}</strong>
            <span className="muted ellipsis">{session.user.email}</span>
            <span className="me-tags">
              <span className="chip chip-mute">{role}</span>
              {session.organization ? (
                <span className="chip chip-mute">{session.organization.name}</span>
              ) : null}
            </span>
          </div>
          <Button
            className="mrow-action"
            disabled={signOut.isPending}
            onClick={() =>
              signOut.mutate(undefined, {
                onSettled: () => void navigate({ to: "/login", search: { redirect: undefined } }),
              })
            }
          >
            <LogOut aria-hidden="true" />
            Sair da conta
          </Button>
        </div>
        <p className="cfg-note muted">
          Para trocar a senha, saia e use “Esqueci minha senha” na tela de entrada.
        </p>
      </CfgCard>
      <GoogleCard />
    </div>
  );
}

function GoogleCard() {
  const id = useId();
  const router = useRouter();
  const link = useGoogleLink();
  const connect = useConnectGoogle();
  const choose = useChooseCalendar();
  const disconnect = useDisconnectGoogle();
  const connected = Boolean(link.data?.connected);
  const calendars = useGoogleCalendars(connected);
  const [confirming, setConfirming] = useState(false);
  const g = link.data;

  const start = () =>
    connect.mutate(undefined, {
      onSuccess: ({ url }) => {
        // URL relativa (mock e volta direta) segue pelo roteador; a do Google sai do app
        if (url.startsWith("/")) router.history.push(url);
        else window.location.assign(url);
      },
      onError: (e) => toast.error(errorMessage(e)),
    });

  return (
    <CfgCard
      labelledBy="cfg-google"
      title="Google Calendar"
      description="Seus agendamentos no Nexo vão para a sua agenda do Google, e a equipe vê na Agenda quando você está ocupado."
    >
      {link.isError ? (
        <ErrorState error={link.error} onRetry={() => void link.refetch()} />
      ) : link.isLoading || !g ? (
        <SkeletonLines rows={2} height={36} />
      ) : connected ? (
        <div className="gcal">
          <div className="gcal-head">
            <span className="gcal-icon" aria-hidden="true">
              <CalendarCheck />
            </span>
            <span className="mrow-main">
              <strong className="ellipsis">{g.email}</strong>
              <span className="muted">
                {g.lastSyncAt ? `Sincronizado ${formatAgo(g.lastSyncAt)}` : "Ainda sincronizando"}
              </span>
            </span>
            <span className="chip chip-ok">Conectado</span>
          </div>
          {g.lastError ? (
            <p className="notice notice--warn" role="alert">
              <TriangleAlert aria-hidden="true" />
              <span>
                A última sincronização falhou: {g.lastError}. Escolha outra agenda ou conecte de
                novo.
              </span>
            </p>
          ) : null}
          <Field
            label="Agenda que recebe os agendamentos"
            htmlFor={`${id}-cal`}
            hint="Os eventos desta agenda aparecem como blocos “Google” na Agenda do Nexo."
          >
            <Select
              id={`${id}-cal`}
              value={g.calendarId ?? ""}
              disabled={!calendars.data || choose.isPending}
              onChange={(e) =>
                choose.mutate(e.target.value, {
                  onSuccess: (r) => toast(`Agendamentos vão para ${r.calendarName}.`),
                  onError: (err) => toast.error(errorMessage(err)),
                })
              }
            >
              {calendars.data ? (
                calendars.data.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.summary}
                    {c.primary ? " (principal)" : ""}
                  </option>
                ))
              ) : (
                <option value={g.calendarId ?? ""}>{g.calendarName ?? "Carregando…"}</option>
              )}
            </Select>
          </Field>
          <div className="gcal-foot">
            <Button variant="ghost" className="btn--danger" onClick={() => setConfirming(true)}>
              Desconectar Google
            </Button>
          </div>
        </div>
      ) : (
        <div className="gcal">
          <div className="notice gcal-warn">
            <TriangleAlert aria-hidden="true" />
            <span>
              O Google vai avisar que <strong>o app não foi verificado</strong>. É esperado nesta
              versão: toque em <strong>Avançado</strong> e depois em <strong>Acessar</strong> para
              continuar. O Nexo só lê e grava eventos de agenda.
            </span>
          </div>
          <div>
            <Button variant="primary" disabled={connect.isPending} onClick={start}>
              <CalendarCheck aria-hidden="true" />
              Conectar Google Calendar
            </Button>
          </div>
        </div>
      )}

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent
          title="Desconectar o Google Calendar?"
          description="Os agendamentos já enviados continuam na sua agenda do Google. Os blocos do Google somem da Agenda do Nexo e nada novo é enviado até você conectar de novo."
        >
          <DialogFooter>
            <Button onClick={() => setConfirming(false)}>Cancelar</Button>
            <Button
              variant="danger"
              disabled={disconnect.isPending}
              onClick={() =>
                disconnect.mutate(undefined, {
                  onSuccess: () => {
                    setConfirming(false);
                    toast("Google Calendar desconectado.");
                  },
                  onError: (e) => toast.error(errorMessage(e)),
                })
              }
            >
              Desconectar Google
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </CfgCard>
  );
}
