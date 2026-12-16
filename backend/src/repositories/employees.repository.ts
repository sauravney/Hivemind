import type { Employee, EmployeeTool } from "@hivemind/contracts";
import { employeeToolSchema, avatarColorSchema } from "@hivemind/contracts";
import { and, asc, count, eq } from "drizzle-orm";
import { employees, type EmployeeRow, type Transaction } from "../db";
import { DEFAULT_TEAM } from "../services/employees.defaults";

/** The API shape. Unknown tools or colours from older rows are dropped or defaulted. */
export function toEmployee(row: EmployeeRow): Employee {
  return {
    id: row.id,
    name: row.name,
    title: row.title,
    department: row.department,
    managerId: row.managerId,
    persona: row.persona,
    playbook: row.playbook,
    modelId: row.modelId,
    tools: row.tools.filter(
      (tool): tool is EmployeeTool => employeeToolSchema.safeParse(tool).success,
    ),
    avatarColor: avatarColorSchema.catch("green").parse(row.avatarColor),
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const employeesRepository = {
  list(tx: Transaction, workspaceId: string): Promise<EmployeeRow[]> {
    return tx
      .select()
      .from(employees)
      .where(eq(employees.workspaceId, workspaceId))
      .orderBy(asc(employees.createdAt), asc(employees.name));
  },

  async find(
    tx: Transaction,
    workspaceId: string,
    employeeId: string,
  ): Promise<EmployeeRow | undefined> {
    const [row] = await tx
      .select()
      .from(employees)
      .where(and(eq(employees.workspaceId, workspaceId), eq(employees.id, employeeId)));
    return row;
  },

  async count(tx: Transaction, workspaceId: string): Promise<number> {
    const [row] = await tx
      .select({ total: count() })
      .from(employees)
      .where(eq(employees.workspaceId, workspaceId));
    return row?.total ?? 0;
  },

  /**
   * Adds the default team (CEO, executives, specialists). Managers are listed
   * before their reports, so each insert can point at an existing manager.
   */
  async seedDefaultTeam(tx: Transaction, workspaceId: string): Promise<EmployeeRow[]> {
    const idByKey = new Map<string, string>();
    const created: EmployeeRow[] = [];
    for (const member of DEFAULT_TEAM) {
      const managerId = member.reportsTo ? idByKey.get(member.reportsTo) : null;
      if (managerId === undefined) {
        throw new Error(`Default team lists ${member.key} before their manager`);
      }
      const [row] = await tx
        .insert(employees)
        .values({
          workspaceId,
          name: member.name,
          title: member.title,
          department: member.department,
          managerId,
          persona: member.persona,
          playbook: member.playbook,
          tools: member.tools,
          avatarColor: member.avatarColor,
        })
        .returning();
      if (!row) throw new Error("Failed to insert employee");
      idByKey.set(member.key, row.id);
      created.push(row);
    }
    return created;
  },
};
