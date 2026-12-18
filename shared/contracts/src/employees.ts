import { z } from "zod";

/** Most employees a company can have, active or not. Keeps agent costs bounded. */
export const MAX_EMPLOYEES = 50;

/** Tools an employee can be allowed to use. The reply engine binds only these. */
export const EMPLOYEE_TOOLS = [
  "search_documents",
  "list_documents",
  "create_document",
  "delete_document",
  "calculator",
  "current_time",
  "list_tickets",
  "create_ticket",
  "update_ticket",
  "assign_ticket",
  "comment_on_ticket",
  "search_docs",
  "read_doc",
  "create_doc",
  "edit_doc",
] as const;
export const employeeToolSchema = z.enum(EMPLOYEE_TOOLS);
export type EmployeeTool = z.infer<typeof employeeToolSchema>;

/** What a new hire may do unless you choose otherwise: read, and work tickets. */
export const DEFAULT_EMPLOYEE_TOOLS: EmployeeTool[] = [
  "search_documents",
  "list_documents",
  "calculator",
  "current_time",
  "list_tickets",
  "create_ticket",
  "update_ticket",
  "assign_ticket",
  "comment_on_ticket",
  "search_docs",
  "read_doc",
];

export const AVATAR_COLORS = [
  "green",
  "teal",
  "blue",
  "violet",
  "rose",
  "orange",
  "amber",
  "slate",
] as const;
export const avatarColorSchema = z.enum(AVATAR_COLORS);
export type AvatarColor = z.infer<typeof avatarColorSchema>;

/** An AI employee: who they are, who they report to, and what they may do. */
export const employeeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  title: z.string(),
  department: z.string(),
  /** Null for the top of the org chart. */
  managerId: z.uuid().nullable(),
  /** How they think, talk, and decide. Part of their system prompt. */
  persona: z.string(),
  /** How they do their job, step by step. Part of their system prompt. */
  playbook: z.string(),
  /** A chat model from the registry, or null for the workspace default. */
  modelId: z.string().nullable(),
  tools: z.array(employeeToolSchema),
  avatarColor: avatarColorSchema,
  /** False once they've been let go. Kept so past work still shows who did it. */
  active: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const employeeListResponseSchema = z.object({
  employees: z.array(employeeSchema),
  /** Whether the signed-in user can hire, edit, move, and let go (owners and admins). */
  canManage: z.boolean(),
});

const name = z
  .string()
  .trim()
  .min(1, "Give them a name")
  .max(40, "Keep the name under 40 characters")
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} .'-]*$/u, "Use letters, numbers, spaces, dots, or dashes");
const title = z
  .string()
  .trim()
  .min(2, "Give them a title")
  .max(60, "Keep the title under 60 characters");
const department = z
  .string()
  .trim()
  .min(2, "Name the department")
  .max(40, "Keep the department under 40 characters");
const persona = z
  .string()
  .trim()
  .min(20, "Describe them in at least a sentence")
  .max(4_000, "Keep the persona under 4,000 characters");
const playbook = z.string().trim().max(10_000, "Keep the playbook under 10,000 characters");

export const createEmployeeRequestSchema = z.object({
  name,
  title,
  department,
  managerId: z.uuid("Pick a manager").nullable().default(null),
  persona,
  playbook: playbook.default(""),
  modelId: z.string().min(1).max(200).nullable().default(null),
  tools: z
    .array(employeeToolSchema)
    .max(EMPLOYEE_TOOLS.length)
    .default(DEFAULT_EMPLOYEE_TOOLS),
  avatarColor: avatarColorSchema.default("green"),
});

export const updateEmployeeRequestSchema = z
  .object({
    name,
    title,
    department,
    /** Moving someone: their new manager, or null for the top of the chart. */
    managerId: z.uuid("Pick a manager").nullable(),
    persona,
    playbook,
    modelId: z.string().min(1).max(200).nullable(),
    tools: z.array(employeeToolSchema).max(EMPLOYEE_TOOLS.length),
    avatarColor: avatarColorSchema,
    /** False lets them go; true brings them back. */
    active: z.boolean(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to change");

export const employeeParamsSchema = z.object({
  workspaceId: z.uuid("Invalid workspace ID"),
  employeeId: z.uuid("Invalid employee ID"),
});

export type Employee = z.infer<typeof employeeSchema>;
export type EmployeeListResponse = z.infer<typeof employeeListResponseSchema>;
export type CreateEmployeeRequest = z.input<typeof createEmployeeRequestSchema>;
export type UpdateEmployeeRequest = z.infer<typeof updateEmployeeRequestSchema>;
