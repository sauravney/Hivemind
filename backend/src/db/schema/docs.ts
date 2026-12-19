import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { employees } from "./employees";
import { users } from "./users";
import { workspaces } from "./workspaces";

/**
 * Markdown docs written by people or employees. The current text lives here;
 * every saved change is also kept in `doc_versions`. Docs are indexed for
 * search alongside uploaded documents (Qdrant points use the doc's ID).
 * Every member can read and edit docs; whoever created one, owners, and
 * admins can delete it (RLS in 0041_ticket_and_doc_policies.sql).
 */
export const docs = pgTable(
  "docs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    content: text("content").notNull().default(""),
    version: integer("version").notNull().default(1),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdByEmployeeId: uuid("created_by_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedByEmployeeId: uuid("updated_by_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    /** When the current version reached the search index; null while it's pending. */
    indexedAt: timestamp("indexed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index("docs_workspace_updated_idx").on(table.workspaceId, table.updatedAt.desc())],
);

/** Every saved version of a doc, oldest first. */
export const docVersions = pgTable(
  "doc_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    docId: uuid("doc_id")
      .notNull()
      .references(() => docs.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    authorEmployeeId: uuid("author_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("doc_versions_doc_version_idx").on(table.docId, table.version)],
);

export type DocRow = typeof docs.$inferSelect;
export type DocVersionRow = typeof docVersions.$inferSelect;
