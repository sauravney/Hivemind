import { EventEmitter } from "node:events";
import type { WorkspaceEvent } from "@hivemind/contracts";
import type { Redis } from "ioredis";
import type { Logger } from "./logger";

/**
 * Live updates per company (new messages, the text an employee is writing,
 * conversation changes). Publishers don't know who is listening; each open
 * event stream filters what its user may see.
 */
export interface EventBus {
  publish(workspaceId: string, event: WorkspaceEvent): void;
  /** Calls `listener` for each event in the company; returns a function that stops it. */
  subscribe(workspaceId: string, listener: (event: WorkspaceEvent) => void): () => void;
  close(): Promise<void>;
}

/** One process only: fine for development, tests, and a single API instance. */
export function createMemoryEventBus(): EventBus {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(0);
  return {
    publish: (workspaceId, event) => emitter.emit(workspaceId, event),
    subscribe(workspaceId, listener) {
      emitter.on(workspaceId, listener);
      return () => emitter.off(workspaceId, listener);
    },
    close: async () => {
      emitter.removeAllListeners();
    },
  };
}

const channelOf = (workspaceId: string) => `hivemind:events:${workspaceId}`;

/**
 * Redis pub/sub, so every API instance hears every event. `publisher` is a
 * normal client; `subscriber` is a dedicated connection (a subscribed Redis
 * connection can't run other commands). Events reach local listeners too,
 * through Redis, so ordering is the same everywhere.
 */
export function createRedisEventBus({
  publisher,
  subscriber,
  logger,
}: {
  publisher: Redis;
  subscriber: Redis;
  logger: Logger;
}): EventBus {
  const local = new EventEmitter();
  local.setMaxListeners(0);
  const counts = new Map<string, number>();

  subscriber.on("message", (channel: string, payload: string) => {
    try {
      local.emit(channel, JSON.parse(payload) as WorkspaceEvent);
    } catch (error) {
      logger.warn({ err: error, channel }, "Dropped an unreadable live event");
    }
  });

  return {
    publish(workspaceId, event) {
      publisher.publish(channelOf(workspaceId), JSON.stringify(event)).catch((error: unknown) => {
        logger.warn({ err: error }, "Couldn't publish a live event");
      });
    },
    subscribe(workspaceId, listener) {
      const channel = channelOf(workspaceId);
      local.on(channel, listener);
      const count = (counts.get(channel) ?? 0) + 1;
      counts.set(channel, count);
      if (count === 1) {
        subscriber.subscribe(channel).catch((error: unknown) => {
          logger.warn({ err: error, channel }, "Couldn't subscribe to live events");
        });
      }
      return () => {
        local.off(channel, listener);
        const left = (counts.get(channel) ?? 1) - 1;
        if (left > 0) {
          counts.set(channel, left);
          return;
        }
        counts.delete(channel);
        subscriber.unsubscribe(channel).catch(() => undefined);
      };
    },
    async close() {
      local.removeAllListeners();
      await subscriber.quit().catch(() => undefined);
    },
  };
}
