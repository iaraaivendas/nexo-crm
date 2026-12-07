import { type RealtimeEvent, realtimeChannel } from "@nexo/shared";
import type { Redis } from "ioredis";

export function createPublisher(redis: Redis) {
  return async (organizationId: string, event: RealtimeEvent) => {
    await redis.publish(realtimeChannel(organizationId), JSON.stringify(event));
  };
}
