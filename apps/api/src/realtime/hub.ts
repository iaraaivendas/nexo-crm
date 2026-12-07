import { type RealtimeEvent, realtimeChannel } from "@nexo/shared";
import { Redis } from "ioredis";

interface Socket {
  send(data: string): void;
}

/**
 * Uma assinatura Redis por processo da API (padrão nexo:org:*); repassa cada mensagem
 * aos sockets da organização. A API também publica por aqui.
 */
export function createRealtimeHub(redisUrl: string) {
  const sub = new Redis(redisUrl);
  const pub = new Redis(redisUrl);
  const sockets = new Map<string, Set<Socket>>();
  const prefix = realtimeChannel("");

  const ready = sub.psubscribe(`${prefix}*`);
  sub.on("pmessage", (_pattern, channel, message) => {
    const orgId = channel.slice(prefix.length);
    for (const socket of sockets.get(orgId) ?? []) socket.send(message);
  });

  return {
    ready,
    add(organizationId: string, socket: Socket): () => void {
      let set = sockets.get(organizationId);
      if (!set) {
        set = new Set();
        sockets.set(organizationId, set);
      }
      set.add(socket);
      return () => {
        set.delete(socket);
        if (set.size === 0) sockets.delete(organizationId);
      };
    },
    async publish(organizationId: string, event: RealtimeEvent): Promise<void> {
      await pub.publish(realtimeChannel(organizationId), JSON.stringify(event));
    },
    async close(): Promise<void> {
      sub.disconnect();
      pub.disconnect();
    },
  };
}

export type RealtimeHub = ReturnType<typeof createRealtimeHub>;
