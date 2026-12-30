import { describe, expect, it } from "vitest";
import { createDiscussionGuard, limitMessage } from "./conversations.discussion";

const limits = { agentSteps: 8, handoffs: 4, threadReplies: 5, pairRepeats: 2 };

describe("discussion guard", () => {
  it("allows one exchange back and forth, then calls it a loop", () => {
    const guard = createDiscussionGuard(limits);
    expect(guard.check("ceo", "cto", 0)).toBe("ok");
    guard.record("ceo", "cto");
    expect(guard.check("cto", "ceo", 1)).toBe("ok");
    guard.record("cto", "ceo");
    expect(guard.check("ceo", "cto", 2)).toBe("loop");
    // Other pairs are unaffected.
    expect(guard.check("cto", "engineer", 2)).toBe("ok");
  });

  it("caps hand-offs per message and replies per thread", () => {
    const guard = createDiscussionGuard(limits);
    for (const to of ["a", "b", "c", "d"]) guard.record("ceo", to);
    expect(guard.handoffs).toBe(4);
    expect(guard.check("ceo", "e", 0)).toBe("handoffs");
    expect(createDiscussionGuard(limits).check("ceo", "e", 5)).toBe("thread");
  });

  it("stops and asks the person, without @mentioning anyone", () => {
    for (const verdict of ["loop", "handoffs", "thread"] as const) {
      const text = limitMessage(verdict, "Vikram", "Saurav");
      expect(text).toContain("Saurav");
      expect(text).not.toContain("@");
    }
  });
});
