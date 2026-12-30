import type { ConversationMessage } from "@hivemind/contracts";
import { describe, expect, it } from "vitest";
import { namesList, trackWorking } from "./working-store";

const message = (overrides: Partial<ConversationMessage> = {}) =>
  ({
    id: "m1",
    conversationId: "c1",
    parentId: "p1",
    status: "streaming",
    author: {
      type: "employee",
      id: "e1",
      name: "Arjun",
      title: "CTO",
      avatarColor: "blue",
    },
    ...overrides,
  }) as ConversationMessage;

describe("trackWorking", () => {
  it("adds streaming employee replies and removes them when they finish", () => {
    const started = trackWorking({}, message());
    expect(started.m1).toEqual({
      messageId: "m1",
      conversationId: "c1",
      parentId: "p1",
      name: "Arjun",
    });
    expect(trackWorking(started, message())).toBe(started);
    expect(trackWorking(started, message({ status: "complete" }))).toEqual({});
    expect(trackWorking(started, message({ status: "waiting" }))).toEqual({});
  });

  it("ignores people's messages and finished replies it never saw start", () => {
    const empty = {};
    const person = message({ author: { type: "user", id: "u1", name: "Sam" } });
    expect(trackWorking(empty, person)).toBe(empty);
    expect(trackWorking(empty, message({ status: "complete" }))).toBe(empty);
  });
});

describe("namesList", () => {
  it("joins names naturally", () => {
    expect(namesList(["Arjun"])).toBe("Arjun");
    expect(namesList(["Arjun", "Meera", "Arjun"])).toBe("Arjun and Meera");
    expect(namesList(["Arjun", "Meera", "Rohan"])).toBe("Arjun, Meera and Rohan");
    expect(namesList(["A", "B", "C", "D"])).toBe("A, B and 2 others");
  });
});
