import type { AvatarColor, Party } from "@hivemind/contracts";
import { asc, eq } from "drizzle-orm";
import { employees, users, workspaceMembers, type Transaction } from "../db";

/**
 * Who acts on tickets and docs: always a signed-in person, and sometimes an
 * employee working for them (their message started the employee). Writes by
 * an employee are recorded as the employee's.
 */
export interface WorkActor {
  userId: string;
  workspaceId: string;
  requestId?: string;
  /** Set when an employee is doing the work. */
  employeeId?: string;
}

/** The author columns for a write: the employee's when one is acting, else the person's. */
export function authorColumns(actor: WorkActor): {
  userId: string | null;
  employeeId: string | null;
} {
  return actor.employeeId
    ? { userId: null, employeeId: actor.employeeId }
    : { userId: actor.userId, employeeId: null };
}

export interface Person {
  type: "user" | "employee";
  id: string;
  name: string;
  title: string;
  avatarColor: AvatarColor;
  active: boolean;
  /** For employees: who they report to. */
  managerId: string | null;
}

/** Everyone in a company who can own or touch work: its people and its employees. */
export interface People {
  list: Person[];
  /** The party for a user or employee ID, or null when neither is set. */
  party(userId: string | null, employeeId: string | null): Party | null;
  user(id: string): Person | undefined;
  employee(id: string): Person | undefined;
  /** Finds someone by name, ignoring case; employees first, since they're who gets work. */
  byName(name: string): Person | undefined;
}

/**
 * Runs queries one after another and returns their results in order. A
 * transaction has a single connection, which can't run queries at once.
 */
export async function inOrder<T extends readonly unknown[]>(
  ...work: { [K in keyof T]: () => Promise<T[K]> }
): Promise<T> {
  const results: unknown[] = [];
  for (const run of work) results.push(await run());
  return results as unknown as T;
}

export async function loadPeople(tx: Transaction, workspaceId: string): Promise<People> {
  const [team, members] = await inOrder(
    () =>
      tx
        .select({
          id: employees.id,
          name: employees.name,
          title: employees.title,
          avatarColor: employees.avatarColor,
          active: employees.active,
          managerId: employees.managerId,
        })
        .from(employees)
        .where(eq(employees.workspaceId, workspaceId))
        .orderBy(asc(employees.createdAt)),
    () =>
      tx
        .select({ id: users.id, name: users.name })
        .from(workspaceMembers)
        .innerJoin(users, eq(users.id, workspaceMembers.userId))
        .where(eq(workspaceMembers.workspaceId, workspaceId)),
  );
  const list: Person[] = [
    ...team.map((employee) => ({
      type: "employee" as const,
      id: employee.id,
      name: employee.name,
      title: employee.title,
      avatarColor: employee.avatarColor as AvatarColor,
      active: employee.active,
      managerId: employee.managerId,
    })),
    ...members.map((member) => ({
      type: "user" as const,
      id: member.id,
      name: member.name,
      title: "",
      avatarColor: "slate" as const,
      active: true,
      managerId: null,
    })),
  ];
  const employeesById = new Map(list.filter((p) => p.type === "employee").map((p) => [p.id, p]));
  const usersById = new Map(list.filter((p) => p.type === "user").map((p) => [p.id, p]));

  return {
    list,
    user: (id) => usersById.get(id),
    employee: (id) => employeesById.get(id),
    party(userId, employeeId) {
      if (employeeId) {
        const employee = employeesById.get(employeeId);
        return {
          type: "employee",
          id: employeeId,
          name: employee?.name ?? "Former employee",
          title: employee?.title ?? "",
          avatarColor: employee?.avatarColor ?? "slate",
        };
      }
      if (userId) {
        return { type: "user", id: userId, name: usersById.get(userId)?.name ?? "Former member" };
      }
      return null;
    },
    byName(name) {
      const wanted = name.trim().replace(/^@/, "").toLowerCase();
      if (!wanted) return undefined;
      return (
        list.find((p) => p.type === "employee" && p.active && p.name.toLowerCase() === wanted) ??
        list.find((p) => p.type === "user" && p.name.toLowerCase() === wanted)
      );
    },
  };
}
