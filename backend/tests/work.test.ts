import { startMockGateway, type MockGateway } from "../src/lib/ai/testing";
import type {
  Conversation,
  ConversationMessage,
  Doc,
  DocVersionSummary,
  Employee,
  Ticket,
  TicketSummary,
} from "@hivemind/contracts";
import { workspaceMembers } from "../src/db";
import type { Express } from "express";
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
const repliesIdle = () => (app.locals.replies as { idle(): Promise<void> }).idle();
const docsIdle = () => (app.locals.docs as { idle(): Promise<void> }).idle();
const as = (user: SignedUpUser) => ({ Authorization: bearer(user) });

async function setup() {
  const user = await signUp(app);
  const workspaces = await request(app).get("/workspaces").set(as(user));
  const workspaceId = workspaces.body.workspaces[0].id as string;
  const team = (await request(app).get(`/workspaces/${workspaceId}/employees`).set(as(user))).body
    .employees as Employee[];
  return {
    user,
    workspaceId,
    tickets: `/workspaces/${workspaceId}/tickets`,
    docs: `/workspaces/${workspaceId}/docs`,
    conversations: `/workspaces/${workspaceId}/conversations`,
    team,
  };
}

async function addMember(workspaceId: string) {
  const member = await signUp(app);
  await ownerDb()
    .insert(workspaceMembers)
    .values({ workspaceId, userId: member.auth.user.id, role: "member" });
  return member;
}

const named = (team: Employee[], name: string) => team.find((e) => e.name === name)!;

async function createTicket(user: SignedUpUser, base: string, body: Record<string, unknown>) {
  const res = await request(app).post(base).set(as(user)).send(body);
  expect(res.status).toBe(201);
  return res.body as Ticket;
}

describe("tickets", () => {
  it("numbers tickets per company and keeps an activity log", async () => {
    const { user, tickets, team } = await setup();
    const arjun = named(team, "Arjun");
    const first = await createTicket(user, tickets, { title: "Plan the launch" });
    const second = await createTicket(user, tickets, {
      title: "Draft the press release",
      priority: "high",
      owner: { type: "employee", id: arjun.id },
      parentId: first.id,
      dueDate: "2027-01-15",
    });
    expect(first).toMatchObject({ number: 1, status: "todo", priority: "medium", owner: null });
    expect(first.reporter).toMatchObject({ type: "user", id: user.auth.user.id });
    expect(second).toMatchObject({
      number: 2,
      priority: "high",
      owner: { type: "employee", name: "Arjun" },
      parentId: first.id,
      parent: { number: 1 },
      dueDate: "2027-01-15",
    });

    const moved = await request(app)
      .patch(`${tickets}/${second.id}`)
      .set(as(user))
      .send({ status: "in_progress", owner: { type: "user", id: user.auth.user.id } });
    expect(moved.status).toBe(200);
    const events = (moved.body as Ticket).events;
    expect(events.map((e) => [e.kind, e.from, e.to])).toEqual([
      ["created", null, null],
      ["status", "To do", "In progress"],
      ["owner", "Arjun", user.auth.user.name],
    ]);

    const commented = await request(app)
      .post(`${tickets}/${second.id}/comments`)
      .set(as(user))
      .send({ body: "Started on the outline." });
    expect(commented.status).toBe(201);
    expect((commented.body as Ticket).comments).toMatchObject([
      { body: "Started on the outline.", author: { type: "user" } },
    ]);

    const parent = await request(app).get(`${tickets}/${first.id}`).set(as(user));
    expect(parent.body).toMatchObject({ childCount: 1, children: [{ number: 2 }] });

    const list = await request(app).get(tickets).query({ status: "in_progress" }).set(as(user));
    expect((list.body.tickets as TicketSummary[]).map((t) => t.number)).toEqual([2]);
    const unassigned = await request(app)
      .get(tickets)
      .query({ ownerId: "unassigned" })
      .set(as(user));
    expect((unassigned.body.tickets as TicketSummary[]).map((t) => t.number)).toEqual([1]);
    const searched = await request(app).get(tickets).query({ q: "press" }).set(as(user));
    expect((searched.body.tickets as TicketSummary[]).map((t) => t.number)).toEqual([2]);
  });

  it("rejects owners from elsewhere and parents that make a loop", async () => {
    const { user, tickets } = await setup();
    const other = await setup();
    const top = await createTicket(user, tickets, { title: "Top" });
    const child = await createTicket(user, tickets, { title: "Child", parentId: top.id });

    const loop = await request(app)
      .patch(`${tickets}/${top.id}`)
      .set(as(user))
      .send({ parentId: child.id });
    expect(loop.status).toBe(400);
    expect(loop.body.error.code).toBe("parent_cycle");

    const outsider = await request(app)
      .post(tickets)
      .set(as(user))
      .send({ title: "Theirs", owner: { type: "employee", id: other.team[0]!.id } });
    expect(outsider.status).toBe(400);
    expect(outsider.body.error.code).toBe("owner_not_found");

    // Another company can't see or touch these tickets.
    const peek = await request(app).get(`${tickets}/${top.id}`).set(as(other.user));
    expect(peek.status).toBe(404);
  });

  it("lets members work tickets, but only reporters and admins delete them", async () => {
    const { user, workspaceId, tickets } = await setup();
    const member = await addMember(workspaceId);
    const owners = await createTicket(user, tickets, { title: "Owner's ticket" });

    const edit = await request(app)
      .patch(`${tickets}/${owners.id}`)
      .set(as(member))
      .send({ status: "review" });
    expect(edit.status).toBe(200);
    expect(edit.body.canDelete).toBe(false);
    const denied = await request(app).delete(`${tickets}/${owners.id}`).set(as(member));
    expect(denied.status).toBe(403);

    const mine = await createTicket(member, tickets, { title: "Member's ticket" });
    expect(mine.canDelete).toBe(true);
    expect((await request(app).delete(`${tickets}/${mine.id}`).set(as(member))).status).toBe(204);
    expect((await request(app).delete(`${tickets}/${owners.id}`).set(as(user))).status).toBe(204);
  });
});

describe("docs", () => {
  it("versions every save and refuses edits made on an old version", async () => {
    const { user, workspaceId, docs } = await setup();
    const member = await addMember(workspaceId);
    const created = await request(app)
      .post(docs)
      .set(as(user))
      .send({ title: "Launch brief", content: "# Launch\n\nShip in **March**." });
    expect(created.status).toBe(201);
    const doc = created.body as Doc;
    expect(doc).toMatchObject({ version: 1, excerpt: "Launch Ship in March.", canDelete: true });

    const edited = await request(app)
      .patch(`${docs}/${doc.id}`)
      .set(as(member))
      .send({ content: "# Launch\n\nShip in April.", baseVersion: 1 });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({
      version: 2,
      updatedBy: { type: "user" },
      canDelete: false,
    });

    const stale = await request(app)
      .patch(`${docs}/${doc.id}`)
      .set(as(user))
      .send({ content: "Overwrite", baseVersion: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("doc_changed");

    const versions = await request(app).get(`${docs}/${doc.id}/versions`).set(as(user));
    expect((versions.body.versions as DocVersionSummary[]).map((v) => v.version)).toEqual([2, 1]);
    const first = await request(app).get(`${docs}/${doc.id}/versions/1`).set(as(user));
    expect(first.body.content).toBe("# Launch\n\nShip in **March**.");

    expect((await request(app).delete(`${docs}/${doc.id}`).set(as(member))).status).toBe(403);
    expect((await request(app).delete(`${docs}/${doc.id}`).set(as(user))).status).toBe(204);
    expect((await request(app).get(`${docs}/${doc.id}`).set(as(user))).status).toBe(404);
  });

  it("indexes docs for search, alongside uploaded documents", async () => {
    const { user, workspaceId, docs } = await setup();
    const created = await request(app)
      .post(docs)
      .set(as(user))
      .send({ title: "Pricing notes", content: "Our starter plan costs nine dollars a month." });
    await docsIdle();
    const search = await request(app)
      .post(`/workspaces/${workspaceId}/search`)
      .set(as(user))
      .send({ query: "starter plan price" });
    expect(search.status).toBe(200);
    expect(search.body.hits[0]).toMatchObject({
      documentId: created.body.id,
      filename: "Pricing notes",
    });
  });
});

describe("employees working tickets and docs", () => {
  async function dmWithCeo(user: SignedUpUser, base: string) {
    const list = (await request(app).get(base).set(as(user))).body.conversations as Conversation[];
    return list.find((c) => c.kind === "dm")!;
  }

  async function say(user: SignedUpUser, base: string, id: string, content: string) {
    const res = await request(app).post(`${base}/${id}/messages`).set(as(user)).send({ content });
    expect(res.status).toBe(201);
    await repliesIdle();
    const messages = (await request(app).get(`${base}/${id}/messages`).set(as(user))).body
      .messages as ConversationMessage[];
    return messages.at(-1)!;
  }

  it("creates and assigns tickets without asking, as themselves", async () => {
    const { user, tickets, conversations, team } = await setup();
    const dm = await dmWithCeo(user, conversations);
    // Tool calls in one step run in parallel, so the ticket is made first.
    const create = JSON.stringify([
      { name: "create_ticket", args: { title: "Hire a designer", priority: "high", owner: "me" } },
    ]);
    const created = await say(user, conversations, dm.id, `Track this MOCK_TOOLS ${create}`);
    expect(created.status).toBe("complete");
    expect(created.toolCalls.map((c) => [c.name, c.status])).toEqual([
      ["create_ticket", "completed"],
    ]);
    const follow = JSON.stringify([
      { name: "assign_ticket", args: { number: 1, owner: "Meera" } },
      { name: "comment_on_ticket", args: { number: 1, comment: "Meera owns hiring." } },
    ]);
    const followed = await say(user, conversations, dm.id, `Hand it over MOCK_TOOLS ${follow}`);
    expect(followed.toolCalls.map((c) => [c.name, c.status])).toEqual([
      ["assign_ticket", "completed"],
      ["comment_on_ticket", "completed"],
    ]);

    const [ticket] = (await request(app).get(tickets).set(as(user))).body
      .tickets as TicketSummary[];
    expect(ticket).toMatchObject({
      number: 1,
      title: "Hire a designer",
      reporter: { type: "employee", name: "Ananya" },
      owner: { type: "employee", id: named(team, "Meera").id },
      conversationId: dm.id,
      commentCount: 1,
    });
    const detail = (await request(app).get(`${tickets}/${ticket!.id}`).set(as(user)))
      .body as Ticket;
    expect(detail.events.map((e) => [e.kind, e.actor?.name])).toEqual([
      ["created", "Ananya"],
      ["owner", "Ananya"],
    ]);
  });

  it("asks before writing a doc, then saves it under the employee's name", async () => {
    const { user, docs, conversations } = await setup();
    const dm = await dmWithCeo(user, conversations);
    const calls = JSON.stringify([
      { name: "create_doc", args: { title: "Q1 plan", content: "# Q1\n\n- Launch" } },
    ]);
    const waiting = await say(user, conversations, dm.id, `Write it MOCK_TOOLS ${calls}`);
    expect(waiting.status).toBe("waiting");
    const pending = waiting.toolCalls.find((c) => c.status === "waiting")!;
    expect(pending).toMatchObject({ name: "create_doc", requiresApproval: true });
    expect((await request(app).get(docs).set(as(user))).body.docs).toEqual([]);

    const decided = await request(app)
      .post(`${conversations}/${dm.id}/messages/${waiting.id}/decision`)
      .set(as(user))
      .send({ callId: pending.id, approved: true });
    expect(decided.status).toBe(200);
    await repliesIdle();

    const [doc] = (await request(app).get(docs).set(as(user))).body.docs as Doc[];
    expect(doc).toMatchObject({
      title: "Q1 plan",
      version: 1,
      createdBy: { type: "employee", name: "Ananya" },
    });
    // An employee's doc has no human creator, so owners and admins manage it.
    const full = (await request(app).get(`${docs}/${doc!.id}`).set(as(user))).body as Doc;
    expect(full.canDelete).toBe(true);
  });
});
