/**
 * Limits on employees talking to each other. One person's message can start
 * a discussion: employees @mention colleagues, and each mention gets one
 * reply. These limits keep that from running away; all of it also stays
 * within the daily spend caps.
 */
export const DISCUSSION_LIMITS = {
  /** Most steps (model calls) in one employee's reply. */
  agentSteps: 8,
  /** Most colleague replies one person's message can set off. */
  handoffs: 6,
  /** Most employee messages in one thread. */
  threadReplies: 12,
  /** How often the same two employees may hand to each other in one discussion. */
  pairRepeats: 2,
} as const;

export type DiscussionLimits = { [K in keyof typeof DISCUSSION_LIMITS]: number };

/** Why a hand-off was refused, or "ok". */
export type GuardVerdict = "ok" | "handoffs" | "thread" | "loop";

const pairKey = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);

/** Tracks one discussion's hand-offs and says whether the next one may happen. */
export function createDiscussionGuard(limits: DiscussionLimits = DISCUSSION_LIMITS) {
  let handoffs = 0;
  const pairs = new Map<string, number>();
  return {
    /** `threadReplies`: employee messages already in the thread the reply would go to. */
    check(fromId: string, toId: string, threadReplies: number): GuardVerdict {
      if (handoffs >= limits.handoffs) return "handoffs";
      if (threadReplies >= limits.threadReplies) return "thread";
      if ((pairs.get(pairKey(fromId, toId)) ?? 0) >= limits.pairRepeats) return "loop";
      return "ok";
    },
    record(fromId: string, toId: string) {
      handoffs += 1;
      const key = pairKey(fromId, toId);
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    },
    get handoffs() {
      return handoffs;
    },
  };
}

/** What the employee says when a limit stops the discussion: they stop and ask the person. */
export function limitMessage(verdict: Exclude<GuardVerdict, "ok">, colleague: string, person: string) {
  switch (verdict) {
    case "loop":
      return `${colleague} and I have gone back and forth on this a few times, so I'll stop here. ${person}, how would you like us to proceed?`;
    case "handoffs":
      return `I'd bring in ${colleague} next, but that's as many hand-offs as one message gets. ${person}, should we keep going?`;
    case "thread":
      return `This thread already has a lot of replies, so I won't pull in ${colleague}. ${person}, can you take a look before we continue?`;
  }
}
