import {
  MAX_EMPLOYEES,
  createEmployeeRequestSchema,
  updateEmployeeRequestSchema,
  type Employee,
  type EmployeeListResponse,
  type WorkspaceRole,
} from "@hivemind/contracts";
import { and, eq } from "drizzle-orm";
import {
  employees,
  withUserContext,
  type Database,
  type EmployeeRow,
  type Transaction,
} from "../db";
import type { Ai } from "../lib/ai";
import { employeesRepository, toEmployee } from "../repositories/employees.repository";
import { DEFAULT_TEAM } from "./employees.defaults";
import { workspacesRepository } from "../repositories/workspaces.repository";
import { noAudit, type AuditRecorder } from "../utils/audit";
import { errors, isUniqueViolation } from "../utils/errors";

export interface Actor {
  userId: string;
  workspaceId: string;
  requestId?: string;
}

/** Owners and admins hire, edit, move, and let go. Row-level security enforces the same. */
export const canManageEmployees = (role: WorkspaceRole): boolean =>
  role === "owner" || role === "admin";

const NAME_INDEX = "employees_workspace_name_idx";

/**
 * Returns an error message when making `managerId` the manager of
 * `employeeId` would put someone above themselves, otherwise null. Walks up
 * from the new manager; reaching the employee means a loop.
 */
export function hierarchyProblem(
  rows: Pick<EmployeeRow, "id" | "managerId">[],
  employeeId: string,
  managerId: string | null,
): string | null {
  if (managerId === null) return null;
  if (managerId === employeeId) return "Someone can't be their own manager";
  const managerOf = new Map(rows.map((row) => [row.id, row.managerId]));
  const seen = new Set<string>();
  let current: string | null | undefined = managerId;
  while (current) {
    if (current === employeeId) return "That would make them report to someone who reports to them";
    if (seen.has(current)) break; // An existing loop elsewhere; not this move's doing.
    seen.add(current);
    current = managerOf.get(current);
  }
  return null;
}

/**
 * AI employees in a company's org chart. Every member can see them; owners
 * and admins hire, edit, move, and let them go. Persona and playbook are
 * moderated on save, since the employee's agent follows them.
 */
export function createEmployeesService({
  db,
  ai,
  audit = noAudit,
}: {
  db: Database;
  ai: Ai;
  audit?: AuditRecorder;
}) {
  async function membership(tx: Transaction, actor: Actor) {
    const workspace = await workspacesRepository.findForUser(tx, actor.workspaceId, actor.userId);
    if (!workspace) throw errors.notFound("Workspace not found");
    return workspace;
  }

  async function requireManager(tx: Transaction, actor: Actor) {
    const workspace = await membership(tx, actor);
    if (!canManageEmployees(workspace.role)) {
      throw errors.forbidden("Only owners and admins can manage employees");
    }
    return workspace;
  }

  async function found(tx: Transaction, actor: Actor, employeeId: string) {
    const row = await employeesRepository.find(tx, actor.workspaceId, employeeId);
    if (!row) throw errors.notFound("Employee not found");
    return row;
  }

  /** A new manager must exist in this company and still work there. */
  async function checkManager(tx: Transaction, actor: Actor, managerId: string | null) {
    if (managerId === null) return;
    const manager = await employeesRepository.find(tx, actor.workspaceId, managerId);
    if (!manager)
      throw errors.badRequest("manager_not_found", "That manager isn't in this company");
    if (!manager.active) {
      throw errors.badRequest("manager_inactive", "That manager has been let go");
    }
  }

  function checkModel(modelId: string | null | undefined) {
    if (!modelId) return;
    const known = ai.registry.list({ kind: "chat" }).some((model) => model.id === modelId);
    if (!known) throw errors.badRequest("unknown_model", "That model isn't available");
  }

  async function moderate(actor: Actor, text: string) {
    // Without AI the text never reaches a model; each run is moderated again anyway.
    if (!text.trim() || !ai.isConfigured) return;
    const result = await ai.moderator.check(
      {
        userId: actor.userId,
        workspaceId: actor.workspaceId,
        feature: "moderation",
        ...(actor.requestId ? { requestId: actor.requestId } : {}),
      },
      text,
    );
    if (!result.allowed) {
      throw errors.badRequest(
        "content_blocked",
        "This employee can't be saved because it breaks the usage policy",
      );
    }
  }

  function nameTaken(error: unknown): never {
    if (isUniqueViolation(error, NAME_INDEX)) {
      throw errors.conflict("name_taken", "Someone in this company already has that name");
    }
    throw error;
  }

  return {
    async list(actor: Actor): Promise<EmployeeListResponse> {
      return withUserContext(db, actor.userId, async (tx) => {
        const workspace = await membership(tx, actor);
        const rows = await employeesRepository.list(tx, actor.workspaceId);
        return { employees: rows.map(toEmployee), canManage: canManageEmployees(workspace.role) };
      });
    },

    async get(actor: Actor, employeeId: string): Promise<Employee> {
      return withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        return toEmployee(await found(tx, actor, employeeId));
      });
    },

    /** Hires someone new. */
    async create(actor: Actor, input: unknown): Promise<Employee> {
      const request = createEmployeeRequestSchema.parse(input);
      checkModel(request.modelId);
      await moderate(actor, `${request.persona}\n\n${request.playbook}`);
      const employee = await withUserContext(db, actor.userId, async (tx) => {
        await requireManager(tx, actor);
        if ((await employeesRepository.count(tx, actor.workspaceId)) >= MAX_EMPLOYEES) {
          throw errors.conflict(
            "employee_limit",
            `A company can have at most ${MAX_EMPLOYEES} employees`,
          );
        }
        await checkManager(tx, actor, request.managerId);
        const [row] = await tx
          .insert(employees)
          .values({ ...request, workspaceId: actor.workspaceId, createdBy: actor.userId })
          .returning()
          .catch(nameTaken);
        if (!row) throw new Error("Failed to insert employee");
        return toEmployee(row);
      });
      await audit.record({
        actorId: actor.userId,
        workspaceId: actor.workspaceId,
        action: "employee.hired",
        target: `employee:${employee.id}`,
        metadata: { name: employee.name, title: employee.title },
      });
      return employee;
    },

    /**
     * Edits, moves (a new `managerId`), lets go (`active: false`), or brings
     * back (`active: true`). Letting a manager go moves their reports up to
     * the manager's own manager, so the chart stays connected.
     */
    async update(actor: Actor, employeeId: string, input: unknown): Promise<Employee> {
      const changes = updateEmployeeRequestSchema.parse(input);
      checkModel(changes.modelId);
      if (changes.persona !== undefined || changes.playbook !== undefined) {
        await moderate(actor, [changes.persona, changes.playbook].filter(Boolean).join("\n\n"));
      }
      const { employee, action } = await withUserContext(db, actor.userId, async (tx) => {
        await requireManager(tx, actor);
        const current = await found(tx, actor, employeeId);

        if (changes.managerId !== undefined && changes.managerId !== current.managerId) {
          await checkManager(tx, actor, changes.managerId);
          const rows = await employeesRepository.list(tx, actor.workspaceId);
          const problem = hierarchyProblem(rows, employeeId, changes.managerId);
          if (problem) throw errors.badRequest("hierarchy_cycle", problem);
        }

        const lettingGo = changes.active === false && current.active;
        if (lettingGo) {
          await tx
            .update(employees)
            .set({ managerId: changes.managerId ?? current.managerId })
            .where(
              and(
                eq(employees.workspaceId, actor.workspaceId),
                eq(employees.managerId, employeeId),
              ),
            );
        }
        // Someone who was let go keeps their place only if their manager still works here.
        let managerId = changes.managerId;
        if (changes.active === true && !current.active && managerId === undefined) {
          const manager = current.managerId
            ? await employeesRepository.find(tx, actor.workspaceId, current.managerId)
            : undefined;
          if (current.managerId && !manager?.active) managerId = null;
        }

        const [row] = await tx
          .update(employees)
          .set({ ...changes, ...(managerId !== undefined ? { managerId } : {}) })
          .where(and(eq(employees.workspaceId, actor.workspaceId), eq(employees.id, employeeId)))
          .returning()
          .catch(nameTaken);
        if (!row) throw errors.notFound("Employee not found");
        const action = lettingGo
          ? "employee.let_go"
          : changes.active === true && !current.active
            ? "employee.rehired"
            : changes.managerId !== undefined && changes.managerId !== current.managerId
              ? "employee.moved"
              : "employee.updated";
        return { employee: toEmployee(row), action };
      });
      await audit.record({
        actorId: actor.userId,
        workspaceId: actor.workspaceId,
        action,
        target: `employee:${employee.id}`,
        metadata: { fields: Object.keys(changes) },
      });
      return employee;
    },

    /**
     * Adds the default team to a company that has no employees yet (companies
     * created before employees existed, or ones that let everyone go and
     * deleted nothing). Refuses when anyone is already employed.
     */
    async addDefaultTeam(actor: Actor): Promise<EmployeeListResponse> {
      const rows = await withUserContext(db, actor.userId, async (tx) => {
        await requireManager(tx, actor);
        const existing = await employeesRepository.list(tx, actor.workspaceId);
        if (existing.some((row) => row.active)) {
          throw errors.conflict("team_exists", "This company already has employees");
        }
        // Former employees keep their rows (their past work keeps its author);
        // any whose name the default team needs is renamed "<name> (former <id>)".
        const needed = new Set(DEFAULT_TEAM.map((member) => member.name.toLowerCase()));
        const clashing = existing.filter((row) => needed.has(row.name.toLowerCase()));
        for (const row of clashing) {
          await tx
            .update(employees)
            .set({ name: `${row.name} (former ${row.id.slice(0, 8)})` })
            .where(and(eq(employees.workspaceId, actor.workspaceId), eq(employees.id, row.id)));
        }
        await employeesRepository.seedDefaultTeam(tx, actor.workspaceId);
        return employeesRepository.list(tx, actor.workspaceId);
      });
      await audit.record({
        actorId: actor.userId,
        workspaceId: actor.workspaceId,
        action: "employee.default_team_added",
      });
      return { employees: rows.map(toEmployee), canManage: true };
    },
  };
}

export type EmployeesService = ReturnType<typeof createEmployeesService>;
