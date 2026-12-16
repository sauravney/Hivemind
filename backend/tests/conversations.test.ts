import { startMockGateway, type MockGateway } from "../src/lib/ai/testing";
import type { Conversation, ConversationMessage, Employee } from "@hivemind/contracts";
import { workspaceMembers } from "../src/db";
import type { Express } from "express";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { bearer, connect, createTestAi, createTestApp, signUp, type SignedUpUser } from "./helpers";

let gateway: MockGateway;
let app: Express;

beforeAll(async () => {
  gateway = await startMockGateway();
  app = createTestApp({ ai: createTestAi({ gatewayUrl: gateway.url }) });
});
afterAll(() => gateway.close());
beforeEach(() => gateway.reset());

const ownerDb = () => connect(inject("testDatabaseOwnerUrl")).db;
const idle = () => (app.locals.replies as { idle(): Promise<void> }).idle();

async function setup() {
  const user = await signUp(app);
  const workspaces = await request(app).get("/workspaces").set("Authorization", bearer(user));
  const workspaceId = workspaces.body.workspaces[0].id as string;
  const base = `/workspaces/${workspaceId}/conversations`;
  const team = (
    await request(app)
      .get(`/workspaces/${workspaceId}/employees`)
      .set("Authorization", bearer(user))
  ).body.employees as Employee[];
  return { user, workspaceId, base, team };
}

const as = (user: SignedUpUser) => ({ Authorization: bearer(user) });

async function conversationsOf(user: SignedUpUser, base: string) {
  const res = await request(app).get(base).set(as(user));
  expect(res.status).toBe(200);
  return res.body.conversations as Conversation[];
}

async function post(
  user: SignedUpUser,
  base: string,
  id: string,
  content: string,
  parentId?: string,
) {
  const res = await request(app)
    .post(`${base}/${id}/messages`)
    .set(as(user))
    .send({ content, ...(parentId ? { parentId } : {}) });
  expect(res.status).toBe(201);
  return res.body as ConversationMessage;
}

async function messagesOf(user: SignedUpUser, base: string, id: string, parentId?: string) {
  const res = await request(app)
    .get(`${base}/${id}/messages`)
    .query(parentId ? { parentId } : {})
    .set(as(user));
  expect(res.status).toBe(200);
  return res.body.messages as ConversationMessage[];
}

const named = (team: Employee[], name: string) => team.find((e) => e.name === name)!;

describe("conversations", () => {
  it("starts a company with #general and a DM with the CEO", async () => {
    const { user, base, team } = await setup();
    const list = await conversationsOf(user, base);
    const general = list.find((c) => c.kind === "channel")!;
    expect(general).toMatchObject({ name: "general", isPrivate: false });
    expect(general.employeeIds).toHaveLength(team.length);
    const dm = list.find((c) => c.kind === "dm")!;
    expect(dm).toMatchObject({
      name: "Ananya",
      employeeId: named(team, "Ananya").id,
      isPrivate: true,
    });
  });

  it("gets a reply from the employee in a DM, as themselves", async () => {
    const { user, base } = await setup();
    const dm = (await conversationsOf(user, base)).find((c) => c.kind === "dm")!;
    const sent = await post(user, base, dm.id, "What should we focus on this quarter?");
    expect(sent.author).toMatchObject({ type: "user", id: user.auth.user.id });
    await idle();

    const messages = await messagesOf(user, base, dm.id);
    expect(messages).toHaveLength(2);
    const reply = messages[1]!;
    expect(reply.author).toMatchObject({ type: "employee", name: "Ananya" });
    expect(reply.status).toBe("complete");
    // The employee sees who said what.
    expect(reply.content).toContain("What should we focus on this quarter?");
    expect(reply.content).toMatch(/^Echo: .+: What should/);
  });

  it("has every @mentioned employee reply in a channel, and nobody otherwise", async () => {
    const { user, base, team } = await setup();
    const general = (await conversationsOf(user, base)).find((c) => c.kind === "channel")!;

    await post(user, base, general.id, "Morning all, nothing for anyone here.");
    await idle();
    expect(await messagesOf(user, base, general.id)).toHaveLength(1);

    await post(user, base, general.id, "@Arjun and @meera, what do you think of the launch plan?");
    await idle();
    const messages = await messagesOf(user, base, general.id);
    expect(messages.slice(2).map((m) => m.author.name)).toEqual(["Arjun", "Meera"]);
    expect(messages.every((m) => m.status === "complete")).toBe(true);

    // Mentioning someone new to a channel adds them.
    const created = await request(app)
      .post(base)
      .set(as(user))
      .send({ name: "Launch Plans", topic: "Q3 launch" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: "launch-plans", employeeIds: [] });
    await post(user, base, created.body.id, "@Rohan can you estimate the build?");
    await idle();
    const updated = await request(app).get(`${base}/${created.body.id}`).set(as(user));
    expect(updated.body.employeeIds).toEqual([named(team, "Rohan").id]);
  });

  it("replies in threads, and the one employee in a thread answers without a mention", async () => {
    const { user, base } = await setup();
    const general = (await conversationsOf(user, base)).find((c) => c.kind === "channel")!;
    await post(user, base, general.id, "@Vikram how much runway do we have?");
    await idle();
    const answer = (await messagesOf(user, base, general.id))[1]!;
    expect(answer.author.name).toBe("Vikram");

    await post(user, base, general.id, "And if we hire two engineers?", answer.id);
    await idle();
    const thread = await messagesOf(user, base, general.id, answer.id);
    expect(thread.map((m) => m.author.name)).toEqual(["Vikram", expect.any(String), "Vikram"]);
    expect(thread[2]!.parentId).toBe(answer.id);
    // Thread replies stay out of the main conversation, which shows the count.
    const main = await messagesOf(user, base, general.id);
    expect(main).toHaveLength(2);
    expect(main[1]!.replyCount).toBe(2);

    const nested = await request(app)
      .post(`${base}/${general.id}/messages`)
      .set(as(user))
      .send({ content: "nested", parentId: thread[1]!.id });
    expect(nested.status).toBe(400);
  });

  it("pauses for approval before a risky tool, then continues after the decision", async () => {
    const { user, base } = await setup();
    const dm = (await conversationsOf(user, base)).find((c) => c.kind === "dm")!;
    const call = JSON.stringify([
      { name: "create_document", args: { filename: "plan.md", content: "# Plan" } },
    ]);
    await post(user, base, dm.id, `Write it up MOCK_TOOLS ${call}`);
    await idle();
    const waiting = (await messagesOf(user, base, dm.id))[1]!;
    expect(waiting.status).toBe("waiting");
    const pending = waiting.toolCalls.find((c) => c.status === "waiting")!;
    expect(pending).toMatchObject({ name: "create_document", requiresApproval: true });

    const decided = await request(app)
      .post(`${base}/${dm.id}/messages/${waiting.id}/decision`)
      .set(as(user))
      .send({ callId: pending.id, approved: false });
    expect(decided.status).toBe(200);
    await idle();
    const done = (await messagesOf(user, base, dm.id))[1]!;
    expect(done.status).toBe("complete");
    expect(done.toolCalls[0]!.status).toBe("rejected");
    expect(done.content).toContain("declined");

    const again = await request(app)
      .post(`${base}/${dm.id}/messages/${waiting.id}/decision`)
      .set(as(user))
      .send({ callId: pending.id, approved: true });
    expect(again.status).toBe(409);
  });

  it("keeps DMs and private channels to their members", async () => {
    const { user, workspaceId, base, team } = await setup();
    const member = await signUp(app);
    await ownerDb()
      .insert(workspaceMembers)
      .values({ workspaceId, userId: member.auth.user.id, role: "member" });

    const ownerDm = (await conversationsOf(user, base)).find((c) => c.kind === "dm")!;
    const secret = await request(app)
      .post(base)
      .set(as(user))
      .send({ name: "leadership", isPrivate: true, employeeIds: [named(team, "Ananya").id] });
    expect(secret.status).toBe(201);

    const seen = await conversationsOf(member, base);
    expect(seen.map((c) => c.name)).toEqual(["general"]);
    expect((await request(app).get(`${base}/${ownerDm.id}/messages`).set(as(member))).status).toBe(
      404,
    );
    expect((await request(app).get(`${base}/${secret.body.id}`).set(as(member))).status).toBe(404);

    // The member opens their own DM with the same employee.
    const own = await request(app)
      .post(`${base}/dm`)
      .set(as(member))
      .send({ employeeId: named(team, "Ananya").id });
    expect(own.status).toBe(200);
    expect(own.body.id).not.toBe(ownerDm.id);
    const reopened = await request(app)
      .post(`${base}/dm`)
      .set(as(member))
      .send({ employeeId: named(team, "Ananya").id });
    expect(reopened.body.id).toBe(own.body.id);

    const outsider = await signUp(app);
    expect((await request(app).get(base).set(as(outsider))).status).toBe(404);
  });

  it("counts unread messages until the conversation is read", async () => {
    const { user, base } = await setup();
    const dm = (await conversationsOf(user, base)).find((c) => c.kind === "dm")!;
    await post(user, base, dm.id, "Hello");
    await idle();
    expect((await conversationsOf(user, base)).find((c) => c.id === dm.id)!.unreadCount).toBe(1);
    await request(app).post(`${base}/${dm.id}/read`).set(as(user)).expect(204);
    expect((await conversationsOf(user, base)).find((c) => c.id === dm.id)!.unreadCount).toBe(0);
  });

  it("manages channels: unique names, owner-only changes, #general stays", async () => {
    const { user, workspaceId, base } = await setup();
    const member = await signUp(app);
    await ownerDb()
      .insert(workspaceMembers)
      .values({ workspaceId, userId: member.auth.user.id, role: "member" });
    const general = (await conversationsOf(user, base)).find((c) => c.kind === "channel")!;

    const duplicate = await request(app).post(base).set(as(user)).send({ name: "General" });
    expect(duplicate.status).toBe(409);

    const renamed = await request(app)
      .patch(`${base}/${general.id}`)
      .set(as(member))
      .send({ topic: "mine now" });
    expect(renamed.status).toBe(403);

    const removeGeneral = await request(app).delete(`${base}/${general.id}`).set(as(user));
    expect(removeGeneral.status).toBe(400);

    const own = await request(app).post(base).set(as(member)).send({ name: "random" });
    expect(own.body.canManage).toBe(true);
    await request(app).delete(`${base}/${own.body.id}`).set(as(member)).expect(204);
  });

  it("streams live events for conversations the user can see", async () => {
    const { user, workspaceId, base } = await setup();
    const dm = (await conversationsOf(user, base)).find((c) => c.kind === "dm")!;
    const server = app.listen(0);
    const { port } = server.address() as AddressInfo;
    const controller = new AbortController();
    try {
      const response = await fetch(`http://127.0.0.1:${port}/workspaces/${workspaceId}/events`, {
        headers: { Authorization: bearer(user) },
        signal: controller.signal,
      });
      expect(response.headers.get("content-type")).toContain("text/event-stream");
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      let text = "";
      const until = async (pattern: RegExp) => {
        while (!pattern.test(text)) {
          const { value, done } = await reader.read();
          if (done) break;
          text += value;
        }
      };
      await until(/event: ready/);
      await post(user, base, dm.id, "Live?");
      await until(/"type":"employee".*"status":"complete"/s);
      expect(text).toContain("event: message");
      expect(text).toContain("event: token");
      await idle();
    } finally {
      controller.abort();
      server.close();
    }
  });
});
