import { Hand, Undo2 } from "lucide-react";
import {
  useHandBackConversation,
  useTakeOverConversation,
} from "../../features/conversations/api.ts";
import type { ConversationDetail } from "../../features/conversations/types.ts";
import { useViewer } from "../../features/deals/permissions.ts";
import { firstName } from "../../lib/format.ts";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { toast } from "../ui/toast.tsx";

/**
 * "Assumir conversa" (decisão do Matheus, 14/12/2026): sempre à mão enquanto a Ana atende.
 * A conversa passa para quem clicou e o compositor libera; a Ana fica pausada no contato
 * até alguém devolver.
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

/** Faixa da conversa assumida pela equipe, com "Devolver para a Ana". */
export function PausedBanner({ conversation }: { conversation: ConversationDetail }) {
  const back = useHandBackConversation(conversation.id);
  const viewer = useViewer();
  const owner = conversation.assignedTo;
  const who = owner ? (owner.id === viewer?.id ? "Você" : firstName(owner.name)) : "A equipe";
  return (
    <div className="ai-banner" role="status">
      <Hand aria-hidden="true" />
      <span className="ai-banner-title">{who} assumiu a conversa.</span>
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
