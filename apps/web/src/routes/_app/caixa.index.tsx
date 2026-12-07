import { createFileRoute } from "@tanstack/react-router";
import { MessagesSquare } from "lucide-react";
import { EmptyState } from "../../components/states.tsx";

export const Route = createFileRoute("/_app/caixa/")({
  component: () => (
    <div className="conv-view conv-view--empty">
      <EmptyState
        icon={MessagesSquare}
        title="Escolha uma conversa"
        text="A lista mostra primeiro quem falou por último. As conversas que a Ana passou para a equipe aparecem com o selo laranja."
      />
    </div>
  ),
});
