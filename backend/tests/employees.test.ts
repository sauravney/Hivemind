import { startMockGateway, type MockGateway } from "../src/lib/ai/testing";
import { createMemoryStore } from "../src/lib/memory";
import type { Employee } from "@hivemind/contracts";
import { employees, workspaceMembers } from "../src/db";
import { eq } from "drizzle-orm";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { bearer, connect, createTestAi, createTestApp, signUp, type SignedUpUser } from "./helpers";

let gateway: MockGateway;
let app: Express;

beforeAll(async () => {
  gateway = await startMockGateway();
  app = createTestApp({ ai: createTestAi({ gatewayUrl: gateway.url }) });
});
afterAll(() => gateway.close());

const ownerDb = () => connect(inject("testDatabaseOwnerUrl")).db;

async function setup() {
  const user = await signUp(app);
  const workspaces = await request(app).get("/workspaces").set("Authorization", bearer(user));
  const workspaceId = workspaces.body.workspaces[0].id as string;
  return { user, workspaceId, base: `/workspaces/${workspaceId}/employees` };
}

const list = async (user: SignedUpUser, base: string) => {
  const res = await request(app).get(base).set("Authorization", bearer(user));
  expect(res.status).toBe(200);
  return res.body as { employees: Employee[]; canManage: boolean };
};

const byTitle = (team: Employee[], title: string) => team.find((e) => e.title === title)!;

const hire = (user: SignedUpUser, base: string, body: object) =>
  request(app).post(base).set("Authorization", bearer(user)).send(body);

const patch = (user: SignedUpUser, base: string, id: string, body: object) =>
  request(app).patch(`${base}/${id}`).set("Authorization", bearer(user)).send(body);

const recruiter = {
  name: "Rosa",
  title: "Recruiter",
  department: "People",
  persona: "You are warm, organised, and good at spotting talent quickly.",
};

describe("employees", () => {
  it("starts every company with the default org chart", async () => {
    const { user, base } = await setup();
    const { employees: team, canManage } = await list(user, base);
    expect(canManage).toBe(true);
    expect(team).toHaveLength(10);

    const ceo = byTitle(team, "Chief Executive Officer");
    expect(ceo.managerId).toBeNull();
    const executives = team.filter((e) => e.managerId === ceo.id).map((e) => e.title);
    expect(executives.sort()).toEqual([
      "Chief Financial Officer",
      "Chief Marketing Officer",
      "Chief Operating Officer",
      "Chief Technology Officer",
    ]);
    const cto = byTitle(team, "Chief Technology Officer");
    expect(byTitle(team, "Software Engineer").managerId).toBe(cto.id);
    expect(byTitle(team, "Product Designer").managerId).toBe(cto.id);
    for (const employee of team) {
      expect(employee.active).toBe(true);
      expect(employee.persona.length).toBeGreaterThan(20);
      expect(employee.playbook.length).toBeGreaterThan(20);
    }
  });

  it("hires, edits, and reads an employee", async () => {
    const { user, base } = await setup();
    const { employees: team } = await list(user, base);
    const coo = byTitle(team, "Chief Operating Officer");

    const hired = await hire(user, base, { ...recruiter, managerId: coo.id });
    expect(hired.status).toBe(201);
    expect(hired.body).toMatchObject({
      name: "Rosa",
      managerId: coo.id,
      active: true,
      tools: ["search_documents", "list_documents", "calculator", "current_time"],
    });

    const edited = await patch(user, base, hired.body.id, {
      title: "Head of People",
      avatarColor: "teal",
    });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ title: "Head of People", avatarColor: "teal" });

    const read = await request(app)
      .get(`${base}/${hired.body.id}`)
      .set("Authorization", bearer(user));
    expect(read.body.title).toBe("Head of People");
  });

  it("rejects duplicate names, unknown managers, unknown models, and bad input", async () => {
    const { user, base } = await setup();
    const duplicate = await hire(user, base, { ...recruiter, name: "ananya" });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("name_taken");

    const other = await setup();
    const { employees: otherTeam } = await list(other.user, other.base);
    const foreignManager = await hire(user, base, {
      ...recruiter,
      managerId: otherTeam[0]!.id,
    });
    expect(foreignManager.status).toBe(400);
    expect(foreignManager.body.error.code).toBe("manager_not_found");

    const badModel = await hire(user, base, { ...recruiter, modelId: "nobody/nothing" });
    expect(badModel.status).toBe(400);
    expect(badModel.body.error.code).toBe("unknown_model");

    const shortPersona = await hire(user, base, { ...recruiter, persona: "Nice." });
    expect(shortPersona.status).toBe(400);
  });

  it("moves people in the chart and refuses loops", async () => {
    const { user, base } = await setup();
    const { employees: team } = await list(user, base);
    const ceo = byTitle(team, "Chief Executive Officer");
    const cto = byTitle(team, "Chief Technology Officer");
    const cmo = byTitle(team, "Chief Marketing Officer");
    const engineer = byTitle(team, "Software Engineer");

    const moved = await patch(user, base, engineer.id, { managerId: cmo.id });
    expect(moved.status).toBe(200);
    expect(moved.body.managerId).toBe(cmo.id);

    const self = await patch(user, base, cto.id, { managerId: cto.id });
    expect(self.status).toBe(400);
    expect(self.body.error.code).toBe("hierarchy_cycle");

    // The CEO can't report to someone below them.
    const loop = await patch(user, base, ceo.id, { managerId: engineer.id });
    expect(loop.status).toBe(400);
    expect(loop.body.error.code).toBe("hierarchy_cycle");

    const top = await patch(user, base, cmo.id, { managerId: null });
    expect(top.status).toBe(200);
    expect(top.body.managerId).toBeNull();
  });

  it("lets someone go, moving their reports up, and brings them back", async () => {
    const { user, base } = await setup();
    const { employees: team } = await list(user, base);
    const ceo = byTitle(team, "Chief Executive Officer");
    const cto = byTitle(team, "Chief Technology Officer");

    const letGo = await patch(user, base, cto.id, { active: false });
    expect(letGo.status).toBe(200);
    expect(letGo.body.active).toBe(false);

    const after = (await list(user, base)).employees;
    expect(byTitle(after, "Software Engineer").managerId).toBe(ceo.id);
    expect(byTitle(after, "Product Designer").managerId).toBe(ceo.id);

    const underInactive = await patch(user, base, byTitle(after, "Software Engineer").id, {
      managerId: cto.id,
    });
    expect(underInactive.status).toBe(400);
    expect(underInactive.body.error.code).toBe("manager_inactive");

    const back = await patch(user, base, cto.id, { active: true });
    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ active: true, managerId: ceo.id });
  });

  it("lets members look but only owners and admins manage", async () => {
    const { user, workspaceId, base } = await setup();
    const member = await signUp(app);
    await ownerDb()
      .insert(workspaceMembers)
      .values({ workspaceId, userId: member.auth.user.id, role: "member" });

    const seen = await list(member, base);
    expect(seen.employees).toHaveLength(10);
    expect(seen.canManage).toBe(false);

    const hired = await hire(member, base, recruiter);
    expect(hired.status).toBe(403);
    const edited = await patch(member, base, seen.employees[0]!.id, { title: "Boss" });
    expect(edited.status).toBe(403);

    const outsider = await signUp(app);
    const hidden = await request(app).get(base).set("Authorization", bearer(outsider));
    expect(hidden.status).toBe(404);
    const owner = await list(user, base);
    expect(owner.canManage).toBe(true);
  });

  it("adds the default team only to a company with nobody employed", async () => {
    const { user, workspaceId, base } = await setup();
    const refused = await request(app)
      .post(`${base}/default-team`)
      .set("Authorization", bearer(user));
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("team_exists");

    // A company from before employees existed has none.
    await ownerDb().delete(employees).where(eq(employees.workspaceId, workspaceId));
    const added = await request(app)
      .post(`${base}/default-team`)
      .set("Authorization", bearer(user));
    expect(added.status).toBe(201);
    expect(added.body.employees).toHaveLength(10);
  });

  it("keeps each employee's memories apart from the assistant's and each other's", async () => {
    const { user, workspaceId, base } = await setup();
    const { employees: team } = await list(user, base);
    const [ceo, cto] = [team[0]!, team[1]!];
    const store = createMemoryStore(connect().db);
    const actor = { userId: user.auth.user.id, workspaceId };

    await store.add(actor, { content: "Assistant fact", source: "user" });
    await store.add({ ...actor, employeeId: ceo.id }, { content: "CEO fact", source: "user" });
    await store.add({ ...actor, employeeId: cto.id }, { content: "CTO fact", source: "user" });

    const contents = async (employeeId?: string) =>
      (await store.list({ ...actor, employeeId })).map((row) => row.content);
    expect(await contents()).toEqual(["Assistant fact"]);
    expect(await contents(ceo.id)).toEqual(["CEO fact"]);
    expect(await contents(cto.id)).toEqual(["CTO fact"]);
  });
});
