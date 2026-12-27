import { Bot, Hand, TriangleAlert, Undo2 } from "lucide-react";
import {
  useHandBackConversation,
  useTakeOverConversation,
} from "../../features/conversations/api.ts";
import type { AgentNotice, ConversationDetail } from "../../features/conversations/types.ts";
import { useViewer } from "../../features/deals/permissions.ts";
import { firstName } from "../../lib/format.ts";
import { cn } from "../../lib/utils.ts";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Shimmer } from "../ui/motion-text.tsx";
import { toast } from "../ui/toast.tsx";

/**
 * "Assumir conversa" (decisão do Matheus, 14/12/2026): sempre à mão enquanto a Ana atende.
 * A conversa passa para quem clicou e o compositor libera; a Ana fica pausada no contato
 * até alguém devolver. Com agente ligado ao n8n, o Nexo avisa a Ana para se calar.
 */
export function TakeOverButton({ conversation }: { conversation: ConversationDetail }) {
  const take = useTakeOverConversation(conversation.id);
  return (
    <Button
      size="sm"
      variant="primary"
      style={{ marginLeft: "auto" }}
      disabled={take.isPending}
      onClick={() =>
        take.mutate(undefined, {
          onSuccess: () => toast("Conversa assumida"),
          onError: (e) => toast.error(errorMessage(e)),
        })
      }
    >
      <Hand aria-hidden="true" />
      Assumir conversa
    </Button>
  );
}

/**
 * Agente ligado ao n8n, mas o Nexo não sabe se a Ana está conduzindo (ela pode responder
 * pelo WhatsApp sem card no funil dela). O botão fica à mão do mesmo jeito.
 */
export function AgentLinkedBanner({ conversation }: { conversation: ConversationDetail }) {
  return (
    <div className="ai-banner" role="status">
      <Bot aria-hidden="true" />
      <span>Se a Ana estiver respondendo este contato, assuma para ela parar.</span>
      <TakeOverButton conversation={conversation} />
    </div>
  );
}

type NoticeLine = { text: string; warn: boolean; busy: boolean };

/** O que dizer do aviso. "Em silêncio" só quando o n8n confirmou que gravou. */
function noticeLine(notice: AgentNotice): NoticeLine | null {
  const back = notice.action === "devolvida";
  switch (notice.status) {
    case "pendente":
    case "enviando":
      return { text: back ? "Devolvendo para a Ana…" : "Avisando a Ana…", warn: false, busy: true };
    case "entregue":
      return back ? null : { text: "Ana em silêncio.", warn: false, busy: false };
    case "falhou":
      return {
        text: back
          ? "A devolução não chegou à Ana. Tentando de novo."
          : "O aviso não chegou à Ana. Tentando de novo.",
        warn: true,
        busy: false,
      };
    case "sem_ligacao":
      return {
        text: `Agente sem ligação com o n8n: a Ana não foi avisada${back ? " da devolução" : ""}.`,
        warn: true,
        busy: false,
      };
    case "sem_telefone":
      return {
        text: `Contato sem telefone: a Ana não foi avisada${back ? " da devolução" : ""}.`,
        warn: true,
        busy: false,
      };
    default:
      return null;
  }
}

function NoticeText({ line, error }: { line: NoticeLine; error: string | null }) {
  return (
    <span className="ai-banner-notice">
      {line.busy ? <Shimmer text={line.text} /> : <span>{line.text}</span>}
      {line.warn && error ? <span className="ai-banner-detail">{error}</span> : null}
    </span>
  );
}

/** Faixa da conversa assumida pela equipe: quem assumiu, se a Ana foi avisada e "Devolver". */
export function PausedBanner({ conversation }: { conversation: ConversationDetail }) {
  const back = useHandBackConversation(conversation.id);
  const viewer = useViewer();
  const owner = conversation.assignedTo;
  const who = owner ? (owner.id === viewer?.id ? "Você" : firstName(owner.name)) : "A equipe";
  const notice = conversation.aiNotice?.action === "assumida" ? conversation.aiNotice : null;
  const line = notice ? noticeLine(notice) : null;
  return (
    <div className={cn("ai-banner", line?.warn && "is-warn")} role="status">
      {line?.warn ? <TriangleAlert aria-hidden="true" /> : <Hand aria-hidden="true" />}
      <span className="ai-banner-text">
        <span className="ai-banner-title">{who} assumiu a conversa.</span>
        {line ? <NoticeText line={line} error={notice?.error ?? null} /> : null}
      </span>
      <Button
        size="sm"
        style={{ marginLeft: "auto" }}
        disabled={back.isPending}
        onClick={() =>
          back.mutate(undefined, {
            onSuccess: () => toast("Conversa devolvida para a Ana"),
            onError: (e) => toast.error(errorMessage(e)),
          })
        }
      >
        <Undo2 aria-hidden="true" />
        Devolver para a Ana
      </Button>
    </div>
  );
}

/** Depois de devolver: mostra o aviso até o n8n confirmar; confirmado, a faixa some. */
export function HandbackNotice({ conversation }: { conversation: ConversationDetail }) {
  const notice = conversation.aiNotice;
  if (conversation.aiPaused || notice?.action !== "devolvida") return null;
  const line = noticeLine(notice);
  if (!line) return null;
  return (
    <div className={cn("ai-banner", line.warn && "is-warn")} role="status">
      {line.warn ? <TriangleAlert aria-hidden="true" /> : <Undo2 aria-hidden="true" />}
      <NoticeText line={line} error={notice.error} />
    </div>
  );
}
