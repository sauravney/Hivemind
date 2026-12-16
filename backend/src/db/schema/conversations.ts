import { sql } from "drizzle-orm";
import {
  boolean,
  type AnyPgColumn,
  index,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { MessageToolCall } from "./chat";
import { employees } from "./employees";
import { users } from "./users";
import { workspaces } from "./workspaces";

export const conversationKind = pgEnum("conversation_kind", ["channel", "dm"]);

/**
 * Channels and DMs (Slack-style). A DM is one person and one employee.
 * Members see public channels; private channels and DMs only their members
 * (RLS in 0039_conversation_policies.sql).
 */
export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    kind: conversationKind("kind").notNull(),
    /** Channel name without "#"; empty for DMs. */
    name: text("name").notNull().default(""),
    topic: text("topic").notNull().default(""),
    isPrivate: boolean("is_private").notNull().default(false),
    /** For DMs: the person and the employee. */
    dmUserId: uuid("dm_user_id").references(() => users.id, { onDelete: "cascade" }),
    dmEmployeeId: uuid("dm_employee_id").references(() => employees.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("conversations_channel_name_idx")
      .on(table.workspaceId, table.name)
      .where(sql`${table.kind} = 'channel'`),
    uniqueIndex("conversations_dm_idx")
      .on(table.workspaceId, table.dmUserId, table.dmEmployeeId)
      .where(sql`${table.kind} = 'dm'`),
  ],
);

/** Who is in a conversation: people (for private channels) and employees. */
export const conversationMembers = pgTable(
  "conversation_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("conversation_members_user_idx")
      .on(table.conversationId, table.userId)
      .where(sql`${table.userId} IS NOT NULL`),
    uniqueIndex("conversation_members_employee_idx")
      .on(table.conversationId, table.employeeId)
      .where(sql`${table.employeeId} IS NOT NULL`),
  ],
);

export const conversationMessageStatus = pgEnum("conversation_message_status", [
  "complete",
  "streaming",
  "waiting",
  "error",
]);

/**
 * Messages from people or employees. A reply in a thread points at its
 * parent. An employee's message waiting for approval keeps the agent's
 * checkpoint in `agent_state` until someone decides.
 */
export const conversationMessages = pgTable(
  "conversation_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => conversationMessages.id, {
      onDelete: "cascade",
    }),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    authorEmployeeId: uuid("author_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    content: text("content").notNull().default(""),
    status: conversationMessageStatus("status").notNull().default("complete"),
    toolCalls: jsonb("tool_calls").$type<MessageToolCall[]>().notNull().default([]),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    /** The paused agent run, while waiting for approval. */
    agentState: jsonb("agent_state"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("conversation_messages_timeline_idx").on(
      table.conversationId,
      table.parentId,
      table.createdAt,
    ),
    index("conversation_messages_parent_idx").on(table.parentId),
  ],
);

/** When each person last read each conversation, for unread counts. */
export const conversationReads = pgTable(
  "conversation_reads",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.conversationId, table.userId] })],
);

export type ConversationRow = typeof conversations.$inferSelect;
export type ConversationMessageRow = typeof conversationMessages.$inferSelect;
