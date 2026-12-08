import type { RealtimeEvent } from "@nexo/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

type Handler = (e: RealtimeEvent) => void;

/**
 * Assina os eventos da organização: WebSocket em `/ws` (com reconexão) ou, no modo mock,
 * o barramento em memória. Chame uma vez no layout autenticado. `scope` é a organização
 * ativa: ao trocar, o socket é refeito (o servidor fixa a organização na conexão).
 */
export function useRealtime(onEvent: Handler, scope: string | null) {
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    if (!scope) return;
    let disposed = false;
    let cleanup: () => void = () => {};

    if (import.meta.env.VITE_MOCKS === "1") {
      void import("../mocks/state.ts").then(({ subscribe }) => {
        if (disposed) return;
        cleanup = subscribe((e) => handler.current(e));
      });
      return () => {
        disposed = true;
        cleanup();
      };
    }

    let ws: WebSocket | null = null;
    let retry = 0;
    let timer = 0;
    const connect = () => {
      const proto = window.location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${window.location.host}/ws`);
      ws.onopen = () => {
        retry = 0;
      };
      ws.onmessage = (msg) => {
        try {
          handler.current(JSON.parse(String(msg.data)) as RealtimeEvent);
        } catch {
          /* mensagem que não é JSON: ignora */
        }
      };
      ws.onclose = () => {
        if (disposed) return;
        retry += 1;
        timer = window.setTimeout(connect, Math.min(30_000, 1000 * 2 ** Math.min(retry, 5)));
      };
    };
    connect();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      ws?.close();
    };
  }, [scope]);
}

/** Invalida as consultas afetadas por cada evento. */
export function useRealtimeInvalidation(scope: string | null) {
  const qc = useQueryClient();
  useRealtime((e) => {
    switch (e.type) {
      case "message.created":
      case "message.updated":
        void qc.invalidateQueries({ queryKey: ["messages", e.conversationId] });
        void qc.invalidateQueries({ queryKey: ["conversations"] });
        void qc.invalidateQueries({ queryKey: ["conversation-counts"] });
        void qc.invalidateQueries({ queryKey: ["conversation", e.conversationId] });
        break;
      case "conversation.updated":
        void qc.invalidateQueries({ queryKey: ["conversations"] });
        void qc.invalidateQueries({ queryKey: ["conversation-counts"] });
        void qc.invalidateQueries({ queryKey: ["conversation", e.conversationId] });
        break;
      case "deal.moved":
        void qc.invalidateQueries({ queryKey: ["deals"] });
        void qc.invalidateQueries({ queryKey: ["dashboard"] });
        break;
      case "connection.updated":
        void qc.invalidateQueries({ queryKey: ["connections"] });
        void qc.invalidateQueries({ queryKey: ["conversation"] });
        break;
      case "appointment.updated":
        void qc.invalidateQueries({ queryKey: ["appointments"] });
        void qc.invalidateQueries({ queryKey: ["dashboard"] });
        void qc.invalidateQueries({ queryKey: ["contact"] });
        break;
      case "contact.updated":
        void qc.invalidateQueries({ queryKey: ["contact", e.contactId] });
        void qc.invalidateQueries({ queryKey: ["contacts"] });
        break;
    }
  }, scope);
}
