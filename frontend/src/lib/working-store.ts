import type { ConversationMessage } from "@hivemind/contracts";
import { create } from "zustand";

/** An employee writing a reply right now. */
export interface WorkingReply {
  messageId: string;
  conversationId: string;
  /** The thread it's in, or null for the main conversation. */
  parentId: string | null;
  name: string;
}

type Working = Record<string, WorkingReply>;

/** Adds a streaming employee reply, or removes one that finished. */
export function trackWorking(working: Working, message: ConversationMessage): Working {
  const streaming = message.author.type === "employee" && message.status === "streaming";
  if (streaming === Boolean(working[message.id])) return working;
  if (!streaming) {
    const { [message.id]: _done, ...rest } = working;
    return rest;
  }
  return {
    ...working,
    [message.id]: {
      messageId: message.id,
      conversationId: message.conversationId,
      parentId: message.parentId,
      name: message.author.name,
    },
  };
}

interface WorkingState {
  working: Working;
  track(message: ConversationMessage): void;
  clear(): void;
}

/**
 * Who's replying where, from the event stream. Threads aren't loaded unless
 * opened, so this is how a channel shows that a discussion is going on in one.
 */
export const useWorkingStore = create<WorkingState>((set, get) => ({
  working: {},
  track(message) {
    const next = trackWorking(get().working, message);
    if (next !== get().working) set({ working: next });
  },
  clear() {
    set({ working: {} });
  },
}));

/** Writes "Arjun", "Arjun and Meera", or "Arjun, Meera and 2 others". */
export function namesList(names: string[]): string {
  const unique = [...new Set(names)];
  if (unique.length <= 2) return unique.join(" and ");
  if (unique.length === 3) return `${unique[0]}, ${unique[1]} and ${unique[2]}`;
  return `${unique[0]}, ${unique[1]} and ${unique.length - 2} others`;
}
