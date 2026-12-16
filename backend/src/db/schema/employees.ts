import { sql } from "drizzle-orm";
import {
  boolean,
  type AnyPgColumn,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./users";
import { workspaces } from "./workspaces";

/**
 * AI employees of a company (workspace), arranged in an org chart through
 * `manager_id`. Every member can see them; owners and admins hire, edit,
 * move, and let them go (RLS in 0034_employees.sql). Letting someone go sets
 * `active` to false instead of deleting, so their past work keeps its author.
 */
export const employees = pgTable(
  "employees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    title: text("title").notNull(),
    department: text("department").notNull(),
    /** Null for the top of the chart. The API prevents cycles. */
    managerId: uuid("manager_id").references((): AnyPgColumn => employees.id, {
      onDelete: "set null",
    }),
    persona: text("persona").notNull(),
    playbook: text("playbook").notNull().default(""),
    /** A chat model ID from the registry; null uses the workspace default. */
    modelId: text("model_id"),
    tools: text("tools")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    avatarColor: text("avatar_color").notNull().default("green"),
    active: boolean("active").notNull().default(true),
    /** Who hired them; null for the default team created with the company. */
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    // Names are how people @mention employees, so they're unique per company, ignoring case.
    uniqueIndex("employees_workspace_name_idx").on(table.workspaceId, sql`lower(${table.name})`),
    index("employees_workspace_manager_idx").on(table.workspaceId, table.managerId),
  ],
);

export type EmployeeRow = typeof employees.$inferSelect;
export type NewEmployeeRow = typeof employees.$inferInsert;
