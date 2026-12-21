import type { RealtimeEvent } from "@nexo/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { pendingDealUpdates } from "../features/deals/api.ts";
import { playPing } from "./notify.ts";

type Handler = (e: RealtimeEvent) => void;

/**
 * Assina os eventos da organização: WebSocket em `/ws` (com reconexão) ou, no modo mock,
 * o barramento em memória. Chame uma vez no layout autenticado. `scope` é a organização
 * ativa: ao trocar, o socket é refeito (o servidor fixa a organização na conexão).
 * `onResync` roda quando eventos podem ter se perdido: o socket reconectou ou a aba voltou
 * a ficar visível (celular saindo do fundo). Com o socket caído, voltar à aba reconecta na hora.
 */
export function useRealtime(onEvent: Handler, scope: string | null, onResync?: () => void) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const resync = useRef(onResync);
  resync.current = onResync;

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
    let attempts = 0;
    const connect = () => {
      timer = 0;
      attempts += 1;
      const isReconnect = attempts > 1;
      const proto = window.location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${window.location.host}/ws`);
      ws.onopen = () => {
        retry = 0;
        // o que mudou enquanto o socket esteve fora não chegou por evento
        if (isReconnect) resync.current?.();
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
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (timer) {
        // socket caído esperando a próxima tentativa: reconecta já (o onopen ressincroniza)
        window.clearTimeout(timer);
        connect();
      } else {
        resync.current?.();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    connect();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      ws?.close();
    };
  }, [scope]);
}

/** O que a tela mostra e muda por evento: recarregado quando eventos podem ter se perdido. */
const RESYNC_KEYS = [
  ["conversations"],
  ["conversation-counts"],
  ["messages"],
  ["conversation"],
  ["deals"],
  ["connections"],
] as const;

/** Invalida as consultas afetadas por cada evento e ressincroniza ao reconectar. */
export function useRealtimeInvalidation(scope: string | null) {
  const qc = useQueryClient();
  const onEvent = (e: RealtimeEvent) => {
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
        // com gravação de card em andamento, quem recarrega é ela, ao terminar
        if (!pendingDealUpdates(qc)) void qc.invalidateQueries({ queryKey: ["deals"] });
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
      case "handoff.started":
        void qc.invalidateQueries({ queryKey: ["conversations"] });
        void qc.invalidateQueries({ queryKey: ["conversation-counts"] });
        if (e.conversationId) {
          void qc.invalidateQueries({ queryKey: ["conversation", e.conversationId] });
        }
        void qc.invalidateQueries({ queryKey: ["contact", e.contactId] });
        void qc.invalidateQueries({ queryKey: ["deals"] });
        break;
    }
    // Som com o app aberto (SPEC): mensagem que o contato mandou ou handoff novo.
    if ((e.type === "message.created" && e.direction === "in") || e.type === "handoff.started") {
      playPing();
    }
  };
  const onResync = () => {
    for (const queryKey of RESYNC_KEYS) void qc.invalidateQueries({ queryKey });
  };
  useRealtime(onEvent, scope, onResync);
}
