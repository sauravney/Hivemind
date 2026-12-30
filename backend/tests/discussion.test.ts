import { startMockGateway, type MockGateway } from "../src/lib/ai/testing";
import type { Conversation, ConversationMessage, TicketSummary } from "@hivemind/contracts";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bearer, createTestAi, createTestApp, signUp, type SignedUpUser } from "./helpers";

let gateway: MockGateway;
let app: Express;

beforeAll(async () => {
  gateway = await startMockGateway();
  app = createTestApp({ ai: createTestAi({ gatewayUrl: gateway.url }) });
});
afterAll(() => gateway.close());
beforeEach(() => gateway.reset());

const idle = () => (app.locals.replies as { idle(): Promise<void> }).idle();
const as = (user: SignedUpUser) => ({ Authorization: bearer(user) });
/** Scripts what an employee says, by the start of their system prompt. */
const script = (name: string, ...replies: Parameters<MockGateway["enqueue"]>) =>
  gateway.script(`You are ${name},`, ...replies);
const tools = (...calls: { name: string; args: unknown }[]) => ({ toolCalls: calls });

async function setup() {
  const user = await signUp(app);
  const workspaces = await request(app).get("/workspaces").set(as(user));
  const workspaceId = workspaces.body.workspaces[0].id as string;
  const base = `/workspaces/${workspaceId}/conversations`;
  const list = (await request(app).get(base).set(as(user))).body.conversations as Conversation[];
  return {
    user,
    workspaceId,
    base,
    general: list.find((c) => c.kind === "channel")!,
  };
}

async function say(user: SignedUpUser, base: string, id: string, content: string) {
  const res = await request(app).post(`${base}/${id}/messages`).set(as(user)).send({ content });
  expect(res.status).toBe(201);
  await idle();
  return res.body as ConversationMessage;
}

async function messages(user: SignedUpUser, base: string, id: string, parentId?: string) {
  const res = await request(app)
    .get(`${base}/${id}/messages`)
    .query(parentId ? { parentId } : {})
    .set(as(user));
  return res.body.messages as ConversationMessage[];
}

describe("delegation and discussion", () => {
  it("plans down the org chart, discusses in a thread, and summarises back", async () => {
    const { user, workspaceId, base, general } = await setup();
    script(
      "Ananya",
      tools({ name: "create_ticket", args: { title: "Build the launch page", owner: "Arjun" } }),
      tools({ name: "create_ticket", args: { title: "Run the launch campaign", owner: "Meera" } }),
      { text: "Plan is set. @Arjun please take #1, and @Meera #2." },
      { text: "Summary: Arjun owns #1 and gave the build to Rohan (#3); Meera owns #2." },
    );
    script(
      "Arjun",
      tools({
        name: "create_ticket",
        args: { title: "Build the page", owner: "Rohan", parent_number: 1 },
      }),
      { text: "On it. @Rohan please build #3." },
    );
    script("Meera", { text: "Got it, I'll run #2." });
    script("Rohan", { text: "Will do, starting today." });

    await say(user, base, general.id, "@Ananya plan our product launch");

    const main = await messages(user, base, general.id);
    expect(main.map((m) => m.author.name)).toEqual([user.auth.user.name, "Ananya", "Ananya"]);
    const [, plan, summary] = main;
    expect(plan!.replyCount).toBe(3);
    expect(summary!.content).toContain("Summary:");

    const thread = await messages(user, base, general.id, plan!.id);
    expect(thread.slice(1).map((m) => [m.author.name, m.status])).toEqual([
      ["Arjun", "complete"],
      ["Meera", "complete"],
      ["Rohan", "complete"],
    ]);

    const tickets = (
      await request(app).get(`/workspaces/${workspaceId}/tickets`).set(as(user))
    ).body.tickets as TicketSummary[];
    const byNumber = (n: number) => tickets.find((t) => t.number === n)!;
    expect(byNumber(1)).toMatchObject({ owner: { name: "Arjun" }, reporter: { name: "Ananya" } });
    expect(byNumber(2)).toMatchObject({ owner: { name: "Meera" } });
    expect(byNumber(3)).toMatchObject({
      owner: { name: "Rohan" },
      reporter: { name: "Arjun" },
      parentId: byNumber(1).id,
    });
    expect(tickets.every((t) => t.conversationId === general.id)).toBe(true);

    // Everyone mentioned joined the channel.
    const channel = (await request(app).get(`${base}/${general.id}`).set(as(user)))
      .body as Conversation;
    expect(channel.employeeIds.length).toBeGreaterThanOrEqual(4);
  });

  it("only lets employees give tickets to their direct reports", async () => {
    const { user, base } = await setup();
    const team = (await request(app).get(base.replace("conversations", "employees")).set(as(user)))
      .body.employees as { id: string; name: string }[];
    const dm = await request(app)
      .post(`${base}/dm`)
      .set(as(user))
      .send({ employeeId: team.find((e) => e.name === "Arjun")!.id });
    script(
      "Arjun",
      tools({ name: "create_ticket", args: { title: "Model the costs", owner: "Priya" } }),
      { text: "I can't assign that to Priya." },
    );
    await say(user, base, dm.body.id, "Have Priya model the costs");

    const reply = (await messages(user, base, dm.body.id)).at(-1)!;
    const call = reply.toolCalls[0]!;
    expect(call).toMatchObject({ name: "create_ticket", status: "failed" });
    expect(call.error).toContain("direct reports (Rohan, Ishita)");
    expect(call.error).toContain("Ananya");
    const tickets = await request(app)
      .get(base.replace("conversations", "tickets"))
      .set(as(user));
    expect(tickets.body.tickets).toEqual([]);
  });

  it("stops two employees going back and forth, and asks the person", async () => {
    const { user, base, general } = await setup();
    script(
      "Arjun",
      { text: "@Vikram can we afford this?" },
      { text: "@Vikram I still think we should." },
      { text: "@Vikram one more time…" },
    );
    script("Vikram", { text: "@Arjun not this quarter." }, { text: "@Arjun no." });

    await say(user, base, general.id, "@Arjun should we buy new laptops?");

    const main = await messages(user, base, general.id);
    // No summary: the discussion stopped at a limit.
    expect(main.map((m) => m.author.name)).toEqual([user.auth.user.name, "Arjun"]);
    const thread = await messages(user, base, general.id, main[1]!.id);
    expect(thread.slice(1).map((m) => m.author.name)).toEqual(["Vikram", "Arjun", "Arjun"]);
    const stop = thread.at(-1)!;
    expect(stop.content).toContain("back and forth");
    expect(stop.content).toContain(user.auth.user.name);
  });

  it("doesn't bring in colleagues the message already asked", async () => {
    const { user, base, general } = await setup();
    // Both were asked directly; Arjun naming Meera mustn't make her answer twice.
    script("Arjun", { text: "I agree with @Meera on this." });
    script("Meera", { text: "Thanks, let's do it." });
    await say(user, base, general.id, "@Arjun and @Meera, should we launch in March?");

    const main = await messages(user, base, general.id);
    expect(main.map((m) => m.author.name)).toEqual([user.auth.user.name, "Arjun", "Meera"]);
    expect(main.every((m) => m.replyCount === 0)).toBe(true);
  });
});
