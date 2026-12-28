import { Check, Copy, KeyRound, PlugZap, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
import type { Agent } from "../../features/agents/types.ts";
import {
  useGenerateWebhookSecret,
  useTestAgentWebhook,
  useUpdateAgentWebhook,
} from "../../features/superadmin/api.ts";
import { cn } from "../../lib/utils.ts";
import { errorMessage, formErrors } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter } from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { toast } from "../ui/toast.tsx";

const HTTPS_ONLY = "Use um endereço https, sem usuário e senha";

/** A mesma regra da API: https e sem usuário/senha no endereço (o segredo vai no cabeçalho). */
function isHttpsUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function linkState(agent: Agent) {
  if (agent.webhook.ready) return { text: "Ligado ao n8n", tone: "chip-ok" };
  if (!agent.active && agent.webhook.url) return { text: "Agente pausado", tone: "chip-mute" };
  if (agent.webhook.url && !agent.webhook.secretSet) {
    return { text: "Falta gerar o segredo", tone: "chip-hand" };
  }
  return { text: "Sem ligação com o n8n", tone: "chip-mute" };
}

/**
 * Superadmin › Agentes: o webhook do n8n que recebe "conversa assumida/devolvida". O segredo é
 * gerado pelo Nexo e aparece uma vez só, já no formato do cabeçalho que o n8n confere.
 */
export function AgentWebhookPanel({ orgId, agent }: { orgId: string; agent: Agent }) {
  const id = useId();
  const [url, setUrl] = useState(agent.webhook.url ?? "");
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const save = useUpdateAgentWebhook(orgId);
  const generate = useGenerateWebhookSecret(orgId);
  const test = useTestAgentWebhook(orgId);
  const state = linkState(agent);

  const submit = () => {
    const value = url.trim();
    if (value && !isHttpsUrl(value)) {
      setError(HTTPS_ONLY);
      return;
    }
    save.mutate(
      { agentId: agent.id, webhookUrl: value || null },
      {
        onSuccess: () => toast(value ? "Endereço do n8n salvo." : "Endereço do n8n removido."),
        onError: (e) => {
          const issue = formErrors(e, ["webhookUrl"]).webhookUrl;
          if (issue) setError(issue);
          else toast.error(errorMessage(e));
        },
      },
    );
  };

  const newSecret = () => {
    setConfirming(false);
    generate.mutate(agent.id, {
      onSuccess: (r) => setSecret(r.secret),
      onError: (e) => toast.error(errorMessage(e)),
    });
  };

  return (
    <section className="agent-block" aria-labelledby={`${id}-titulo`}>
      <h4 className="label" id={`${id}-titulo`}>
        Aviso ao n8n (Assumir conversa)
      </h4>
      <p className="connrow-title">
        <span className={cn("chip", state.tone)}>{state.text}</span>
      </p>
      <form
        className="agent-webhook-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field
          label="Endereço do webhook do n8n"
          htmlFor={`${id}-url`}
          error={error}
          hint="O Nexo avisa aqui quando alguém assume ou devolve a conversa."
        >
          <Input
            id={`${id}-url`}
            className="mono"
            type="url"
            inputMode="url"
            value={url}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            placeholder="https://"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${id}-url-erro` : undefined}
            onChange={(e) => {
              setUrl(e.target.value);
              setError(null);
            }}
          />
        </Field>
        <div className="agent-webhook-actions">
          <Button type="submit" disabled={save.isPending}>
            Salvar endereço
          </Button>
          <Button
            type="button"
            disabled={generate.isPending}
            onClick={() => (agent.webhook.secretSet ? setConfirming(true) : newSecret())}
          >
            <KeyRound aria-hidden="true" />
            {agent.webhook.secretSet ? "Gerar outro segredo" : "Gerar segredo"}
          </Button>
          <Button
            type="button"
            disabled={!agent.webhook.ready || test.isPending}
            onClick={() =>
              test.mutate(agent.id, {
                onSuccess: (r) =>
                  r.ok ? toast("O n8n respondeu: ligação funcionando.") : toast.error(r.error),
                onError: (e) => toast.error(errorMessage(e)),
              })
            }
          >
            <PlugZap aria-hidden="true" />
            Testar ligação
          </Button>
        </div>
      </form>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent
          title="Gerar outro segredo?"
          description="O n8n para de aceitar o segredo atual na hora. Cole o novo no n8n logo depois, senão os avisos de Assumir ficam sem chegar."
        >
          <DialogFooter>
            <Button onClick={() => setConfirming(false)}>Cancelar</Button>
            <Button variant="primary" disabled={generate.isPending} onClick={newSecret}>
              Gerar e trocar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SecretDialog agentName={agent.name} secret={secret} onClose={() => setSecret(null)} />
    </section>
  );
}

/** O segredo aparece uma única vez, já como o valor do cabeçalho Authorization. */
function SecretDialog({
  agentName,
  secret,
  onClose,
}: {
  agentName: string;
  secret: string | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const value = secret ? `Bearer ${secret}` : "";
  const close = () => {
    setCopied(false);
    onClose();
  };
  return (
    <Dialog open={Boolean(secret)} onOpenChange={(v) => !v && close()}>
      <DialogContent
        title={`Segredo do webhook de ${agentName}`}
        description="No n8n, na credencial Header Auth do webhook: nome Authorization e, no valor, o texto abaixo. Ele não aparece de novo."
      >
        <div className="key-box">
          <code className="mono key-plain">{value}</code>
          <Button
            aria-live="polite"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(value);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? "Copiado" : "Copiar valor"}
          </Button>
        </div>
        <p className="notice notice--warn">
          <TriangleAlert aria-hidden="true" />
          <span>Guarde agora no n8n. Se perder, gere outro: o atual deixa de valer.</span>
        </p>
        <DialogFooter>
          <Button variant="primary" onClick={close}>
            Pronto, já colei
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
