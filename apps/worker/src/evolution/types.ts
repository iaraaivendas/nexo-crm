import type * as schema from "@nexo/db";
import type { Tx } from "@nexo/db";
import type { MediaJob, RealtimeEvent } from "@nexo/shared";

export type Publish = (organizationId: string, event: RealtimeEvent) => Promise<void>;

export interface EvolutionPayload {
  event: string;
  instance: string;
  data: unknown;
  sender?: string;
  apikey?: string;
  [key: string]: unknown;
}

/** `P` é o formato do aviso do provedor; os tratadores da Evolution são o caso comum. */
export interface HandlerContext<P = EvolutionPayload> {
  tx: Tx;
  organizationId: string;
  connection: typeof schema.whatsappConnections.$inferSelect;
  event: typeof schema.webhookEvents.$inferSelect;
  payload: P;
  /** Enfileira um evento de tempo real; sai só depois do commit. */
  emit: (event: RealtimeEvent) => void;
  /** Enfileira download de mídia; sai só depois do commit. */
  enqueueMedia: (job: MediaJob) => void;
}

export type Handler<P = EvolutionPayload> = (ctx: HandlerContext<P>) => Promise<void>;
