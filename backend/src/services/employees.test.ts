import { describe, expect, it } from "vitest";
import { DEFAULT_TEAM } from "./employees.defaults";
import { buildEmployeePrompt } from "./employees.profile";
import { hierarchyProblem } from "./employees.service";

const chart = [
  { id: "ceo", managerId: null },
  { id: "cto", managerId: "ceo" },
  { id: "eng", managerId: "cto" },
  { id: "cmo", managerId: "ceo" },
];

describe("hierarchyProblem", () => {
  it("allows moves that keep a tree", () => {
    expect(hierarchyProblem(chart, "eng", "cmo")).toBeNull();
    expect(hierarchyProblem(chart, "cto", null)).toBeNull();
  });

  it("refuses self-management and loops", () => {
    expect(hierarchyProblem(chart, "cto", "cto")).toMatch(/own manager/);
    expect(hierarchyProblem(chart, "ceo", "eng")).toMatch(/reports to them/);
    expect(hierarchyProblem(chart, "cto", "eng")).toMatch(/reports to them/);
  });
});

describe("DEFAULT_TEAM", () => {
  it("lists every manager before their reports, with unique names", () => {
    const seen = new Set<string>();
    for (const member of DEFAULT_TEAM) {
      if (member.reportsTo) expect(seen.has(member.reportsTo)).toBe(true);
      seen.add(member.key);
    }
    const names = DEFAULT_TEAM.map((member) => member.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("buildEmployeePrompt", () => {
  const person = (
    id: string,
    name: string,
    title: string,
    managerId: string | null,
    active = true,
  ) => ({
    id,
    name,
    title,
    department: "Team",
    managerId,
    active,
  });
  const team = [
    person("ceo", "Ananya", "CEO", null),
    person("cto", "Arjun", "CTO", "ceo"),
    person("cmo", "Meera", "CMO", "ceo"),
    person("eng", "Rohan", "Engineer", "cto"),
    person("old", "Gone", "Former engineer", "cto", false),
  ];

  it("places the employee in the chart and includes persona and playbook", () => {
    const prompt = buildEmployeePrompt({
      employee: { ...team[1]!, persona: "PERSONA-TEXT", playbook: "PLAYBOOK-TEXT" },
      team,
      companyName: "Acme",
      userName: "Sam",
    });
    expect(prompt).toContain("You are Arjun, the CTO in Team at Acme");
    expect(prompt).toContain("You report to Ananya (CEO).");
    expect(prompt).toContain("Your direct reports: Rohan (Engineer).");
    expect(prompt).toContain("Your peers: Meera (CMO).");
    expect(prompt).toContain("talking with Sam");
    expect(prompt).toContain("PERSONA-TEXT");
    expect(prompt).toContain("PLAYBOOK-TEXT");
    // People who were let go are left out.
    expect(prompt).not.toContain("Gone");
  });

  it("describes the top of the chart", () => {
    const prompt = buildEmployeePrompt({
      employee: { ...team[0]!, persona: "Leads.", playbook: "" },
      team,
      companyName: "Acme",
    });
    expect(prompt).toContain("You lead the company and report to nobody.");
    expect(prompt).not.toContain("## How you work");
  });
});
