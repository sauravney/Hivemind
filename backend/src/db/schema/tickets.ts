import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { conversations } from "./conversations";
import { employees } from "./employees";
import { users } from "./users";
import { workspaces } from "./workspaces";

export const ticketStatus = pgEnum("ticket_status", ["todo", "in_progress", "review", "done"]);
export const ticketPriority = pgEnum("ticket_priority", ["low", "medium", "high", "urgent"]);

/**
 * Units of work. Numbered from 1 in each company (#12). Owned by a person or
 * an employee, never both. Every member can see and work on tickets; whoever
 * reported one, owners, and admins can delete it (RLS in
 * 0041_ticket_and_doc_policies.sql).
 */
export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: ticketStatus("status").notNull().default("todo"),
    priority: ticketPriority("priority").notNull().default("medium"),
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    ownerEmployeeId: uuid("owner_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    /** Who opened it: the person, or the employee (acting for `reporter_user_id`). */
    reporterUserId: uuid("reporter_user_id").references(() => users.id, { onDelete: "set null" }),
    reporterEmployeeId: uuid("reporter_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    parentId: uuid("parent_id").references((): AnyPgColumn => tickets.id, {
      onDelete: "set null",
    }),
    dueDate: date("due_date", { mode: "string" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("tickets_workspace_number_idx").on(table.workspaceId, table.number),
    index("tickets_workspace_status_idx").on(table.workspaceId, table.status),
    index("tickets_parent_idx").on(table.parentId),
    check(
      "tickets_one_owner",
      sql`${table.ownerUserId} IS NULL OR ${table.ownerEmployeeId} IS NULL`,
    ),
  ],
);

/** Comments on a ticket, from people or employees. */
export const ticketComments = pgTable(
  "ticket_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    authorEmployeeId: uuid("author_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ticket_comments_ticket_idx").on(table.ticketId, table.createdAt)],
);

export interface TicketEventData {
  from?: string | null;
  to?: string | null;
}

/** A ticket's activity log: append only. */
export const ticketEvents = pgTable(
  "ticket_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorEmployeeId: uuid("actor_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    kind: text("kind").notNull(),
    data: jsonb("data").$type<TicketEventData>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ticket_events_ticket_idx").on(table.ticketId, table.createdAt)],
);

export type TicketRow = typeof tickets.$inferSelect;
export type NewTicketRow = typeof tickets.$inferInsert;
export type TicketCommentRow = typeof ticketComments.$inferSelect;
export type TicketEventRow = typeof ticketEvents.$inferSelect;
