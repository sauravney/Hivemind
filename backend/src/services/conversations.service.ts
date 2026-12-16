import {
  MAX_RESPONDERS,
  addConversationEmployeesRequestSchema,
  conversationDecisionRequestSchema,
  createChannelRequestSchema,
  messagePageQuerySchema,
  openDmRequestSchema,
  postMessageRequestSchema,
  updateChannelRequestSchema,
  type Conversation,
  type ConversationMessage,
  type MessagePageResponse,
} from "@hivemind/contracts";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  conversationMembers,
  conversationMessages,
  conversationReads,
  conversations,
  employees,
  users,
  withUserContext,
  type ConversationMessageRow,
  type ConversationRow,
  type Database,
  type EmployeeRow,
  type Transaction,
} from "../db";
import type { EventBus } from "../lib/events";
import { workspacesRepository } from "../repositories/workspaces.repository";
import { createDm, createGeneral, DEFAULT_CHANNEL } from "../repositories/conversations.repository";
import { errors, isUniqueViolation } from "../utils/errors";
import { canManageEmployees } from "./employees.service";

export interface Actor {
  userId: string;
  workspaceId: string;
  requestId?: string;
}

/** What the reply engine needs to answer a message. */
export interface ReplyRequest {
  actor: Actor;
  conversation: ConversationRow;
  trigger: ConversationMessageRow;
  responders: EmployeeRow[];
}

export interface ReplyEngine {
  /** Starts employees replying in the background. */
  start(request: ReplyRequest): void;
  /** Continues a reply waiting on approval, in the background. */
  decide(
    actor: Actor,
    conversation: ConversationRow,
    message: ConversationMessageRow,
    decision: { callId: string; approved: boolean },
  ): void;
}

/** A reply still "streaming" this long after its last save was cut off (a restart). */
const STALE_STREAM_MS = 5 * 60_000;

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Employees @mentioned in `content`, in the order they're first mentioned.
 * Longer names are matched first, so "@Ana Lee" isn't read as "@Ana".
 */
export function findMentions<T extends { name: string }>(content: string, people: T[]): T[] {
  const found: { person: T; at: number }[] = [];
  const taken: [number, number][] = [];
  for (const person of [...people].sort((a, b) => b.name.length - a.name.length)) {
    const pattern = new RegExp(
      `(^|[^\\p{L}\\p{N}@])@${escapeRegExp(person.name)}(?![\\p{L}\\p{N}])`,
      "iu",
    );
    const match = pattern.exec(content);
    if (!match) continue;
    const start = match.index + match[1]!.length;
    const end = start + person.name.length + 1;
    if (taken.some(([a, b]) => start < b && end > a)) continue;
    taken.push([start, end]);
    found.push({ person, at: start });
  }
  return found.sort((a, b) => a.at - b.at).map((item) => item.person);
}

/** Channels and DMs: the Slack-style side of a company. */
export function createConversationsService({
  db,
  events,
  replies,
}: {
  db: Database;
  events: EventBus;
  replies: ReplyEngine;
}) {
  const authorEmployee = alias(employees, "author_employee");

  async function membership(tx: Transaction, actor: Actor) {
    const workspace = await workspacesRepository.findForUser(tx, actor.workspaceId, actor.userId);
    if (!workspace) throw errors.notFound("Workspace not found");
    return workspace;
  }

  async function found(tx: Transaction, actor: Actor, conversationId: string) {
    const [row] = await tx
      .select()
      .from(conversations)
      .where(
        and(eq(conversations.workspaceId, actor.workspaceId), eq(conversations.id, conversationId)),
      );
    if (!row) throw errors.notFound("Conversation not found");
    return row;
  }

  async function activeEmployees(tx: Transaction, workspaceId: string) {
    return tx
      .select()
      .from(employees)
      .where(and(eq(employees.workspaceId, workspaceId), eq(employees.active, true)));
  }

  async function addEmployeeMembers(tx: Transaction, conversationId: string, ids: string[]) {
    if (!ids.length) return;
    await tx
      .insert(conversationMembers)
      .values(ids.map((employeeId) => ({ conversationId, employeeId })))
      .onConflictDoNothing();
  }

  /** Every company has #general; companies from before channels get it on first visit. */
  async function ensureGeneral(tx: Transaction, actor: Actor) {
    const [existing] = await tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(
        and(eq(conversations.workspaceId, actor.workspaceId), eq(conversations.kind, "channel")),
      )
      .limit(1);
    if (existing) return;
    await createGeneral(tx, actor.workspaceId, actor.userId);
  }

  const messageColumns = {
    message: conversationMessages,
    userName: users.name,
    employeeName: authorEmployee.name,
    employeeTitle: authorEmployee.title,
    employeeColor: authorEmployee.avatarColor,
    replyCount: sql<number>`(SELECT count(*)::int FROM conversation_messages r WHERE r.parent_id = ${conversationMessages.id})`,
    lastReplyAt: sql<Date | null>`(SELECT max(r.created_at) FROM conversation_messages r WHERE r.parent_id = ${conversationMessages.id})`,
  };

  type MessageQueryRow = {
    message: ConversationMessageRow;
    userName: string | null;
    employeeName: string | null;
    employeeTitle: string | null;
    employeeColor: string | null;
    replyCount: number;
    lastReplyAt: Date | string | null;
  };

  function toMessage(row: MessageQueryRow): ConversationMessage {
    const { message } = row;
    const stale =
      message.status === "streaming" && Date.now() - message.updatedAt.getTime() > STALE_STREAM_MS;
    const lastReplyAt = row.lastReplyAt ? new Date(row.lastReplyAt).toISOString() : null;
    return {
      id: message.id,
      conversationId: message.conversationId,
      parentId: message.parentId,
      author: message.authorEmployeeId
        ? {
            type: "employee",
            id: message.authorEmployeeId,
            name: row.employeeName ?? "Former employee",
            title: row.employeeTitle ?? "",
            avatarColor: (row.employeeColor ?? "slate") as "slate",
          }
        : {
            type: "user",
            id: message.authorUserId ?? "00000000-0000-0000-0000-000000000000",
            name: row.userName ?? "Former member",
          },
      content: message.content,
      status: stale ? "error" : message.status,
      toolCalls: message.toolCalls,
      errorCode: stale ? "interrupted" : message.errorCode,
      errorMessage: stale
        ? "This reply was interrupted. Ask again to get a new one."
        : message.errorMessage,
      replyCount: Number(row.replyCount),
      lastReplyAt,
      createdAt: message.createdAt.toISOString(),
    };
  }

  function selectMessages(tx: Transaction) {
    return tx
      .select(messageColumns)
      .from(conversationMessages)
      .leftJoin(users, eq(users.id, conversationMessages.authorUserId))
      .leftJoin(authorEmployee, eq(authorEmployee.id, conversationMessages.authorEmployeeId));
  }

  async function readMessage(tx: Transaction, messageId: string): Promise<ConversationMessage> {
    const [row] = await selectMessages(tx).where(eq(conversationMessages.id, messageId));
    if (!row) throw errors.notFound("Message not found");
    return toMessage(row);
  }

  async function toConversations(
    tx: Transaction,
    actor: Actor,
    rows: ConversationRow[],
    role: string,
  ): Promise<Conversation[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const [members, dmEmployees] = await Promise.all([
      tx
        .select({
          conversationId: conversationMembers.conversationId,
          employeeId: conversationMembers.employeeId,
        })
        .from(conversationMembers)
        .where(
          and(
            inArray(conversationMembers.conversationId, ids),
            isNotNull(conversationMembers.employeeId),
          ),
        ),
      tx
        .select({ id: employees.id, name: employees.name })
        .from(employees)
        .where(eq(employees.workspaceId, actor.workspaceId)),
    ]);
    const unread = await tx
      .select({
        conversationId: conversationMessages.conversationId,
        count: sql<number>`count(*)::int`,
      })
      .from(conversationMessages)
      .leftJoin(
        conversationReads,
        and(
          eq(conversationReads.conversationId, conversationMessages.conversationId),
          eq(conversationReads.userId, actor.userId),
        ),
      )
      .where(
        and(
          inArray(conversationMessages.conversationId, ids),
          sql`(${conversationMessages.authorUserId} IS NULL OR ${conversationMessages.authorUserId} <> ${actor.userId})`,
          sql`${conversationMessages.createdAt} > coalesce(${conversationReads.lastReadAt}, 'epoch'::timestamptz)`,
        ),
      )
      .groupBy(conversationMessages.conversationId);
    const unreadBy = new Map(unread.map((row) => [row.conversationId, Number(row.count)]));
    const nameOf = new Map(dmEmployees.map((employee) => [employee.id, employee.name]));
    const manager = canManageEmployees(role as "owner");

    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      name:
        row.kind === "dm" ? (nameOf.get(row.dmEmployeeId ?? "") ?? "Former employee") : row.name,
      topic: row.topic,
      isPrivate: row.kind === "dm" || row.isPrivate,
      employeeId: row.dmEmployeeId,
      employeeIds: members
        .filter((member) => member.conversationId === row.id && member.employeeId)
        .map((member) => member.employeeId!),
      // A conversation never opened counts only messages from others, all of them.
      unreadCount: unreadBy.get(row.id) ?? 0,
      lastMessageAt: row.lastMessageAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      canManage:
        row.kind === "dm"
          ? row.dmUserId === actor.userId
          : manager || row.createdBy === actor.userId,
    }));
  }

  /** Who replies to a new message, if anyone. */
  async function respondersFor(
    tx: Transaction,
    conversation: ConversationRow,
    message: ConversationMessageRow,
  ): Promise<EmployeeRow[]> {
    const team = await activeEmployees(tx, conversation.workspaceId);
    if (conversation.kind === "dm") {
      return team.filter((employee) => employee.id === conversation.dmEmployeeId);
    }
    const mentioned = findMentions(message.content, team);
    if (mentioned.length) return mentioned.slice(0, MAX_RESPONDERS);
    // In a thread with exactly one employee in it, a message without a
    // mention is for them, like replying to someone in Slack.
    if (message.parentId) {
      const participants = await tx
        .selectDistinct({ employeeId: conversationMessages.authorEmployeeId })
        .from(conversationMessages)
        .where(
          and(
            isNotNull(conversationMessages.authorEmployeeId),
            sql`(${conversationMessages.id} = ${message.parentId} OR ${conversationMessages.parentId} = ${message.parentId})`,
          ),
        );
      const ids = participants.map((row) => row.employeeId);
      if (ids.length === 1) return team.filter((employee) => employee.id === ids[0]);
    }
    return [];
  }

  function publishMessage(workspaceId: string, message: ConversationMessage) {
    events.publish(workspaceId, { type: "message", message });
  }

  return {
    /** Conversations the user can see, newest activity first; DMs after channels. */
    async list(actor: Actor): Promise<Conversation[]> {
      return withUserContext(db, actor.userId, async (tx) => {
        const workspace = await membership(tx, actor);
        await ensureGeneral(tx, actor);
        const rows = await tx
          .select()
          .from(conversations)
          .where(eq(conversations.workspaceId, actor.workspaceId))
          .orderBy(asc(conversations.kind), asc(conversations.name), desc(conversations.createdAt));
        return toConversations(tx, actor, rows, workspace.role);
      });
    },

    async get(actor: Actor, conversationId: string): Promise<Conversation> {
      return withUserContext(db, actor.userId, async (tx) => {
        const workspace = await membership(tx, actor);
        const row = await found(tx, actor, conversationId);
        return (await toConversations(tx, actor, [row], workspace.role))[0]!;
      });
    },

    /** IDs of the conversations the user can see, for filtering live events. */
    async visibleIds(actor: Actor): Promise<Set<string>> {
      const rows = await withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        return tx
          .select({ id: conversations.id })
          .from(conversations)
          .where(eq(conversations.workspaceId, actor.workspaceId));
      });
      return new Set(rows.map((row) => row.id));
    },

    async createChannel(actor: Actor, input: unknown): Promise<Conversation> {
      const request = createChannelRequestSchema.parse(input);
      const conversation = await withUserContext(db, actor.userId, async (tx) => {
        const workspace = await membership(tx, actor);
        const team = await activeEmployees(tx, actor.workspaceId);
        const unknown = request.employeeIds.filter((id) => !team.some((e) => e.id === id));
        if (unknown.length) {
          throw errors.badRequest("employee_not_found", "Some of those employees aren't here");
        }
        const id = crypto.randomUUID();
        await tx
          .insert(conversations)
          .values({
            id,
            workspaceId: actor.workspaceId,
            kind: "channel",
            name: request.name,
            topic: request.topic,
            isPrivate: request.isPrivate,
            createdBy: actor.userId,
          })
          .catch((error: unknown) => {
            if (isUniqueViolation(error, "conversations_channel_name_idx")) {
              throw errors.conflict("name_taken", "A channel with that name already exists");
            }
            throw error;
          });
        await tx.insert(conversationMembers).values({ conversationId: id, userId: actor.userId });
        await addEmployeeMembers(tx, id, request.employeeIds);
        const row = await found(tx, actor, id);
        return (await toConversations(tx, actor, [row], workspace.role))[0]!;
      });
      events.publish(actor.workspaceId, { type: "conversation", conversationId: conversation.id });
      return conversation;
    },

    async updateChannel(
      actor: Actor,
      conversationId: string,
      input: unknown,
    ): Promise<Conversation> {
      const changes = updateChannelRequestSchema.parse(input);
      const conversation = await withUserContext(db, actor.userId, async (tx) => {
        const workspace = await membership(tx, actor);
        const row = await found(tx, actor, conversationId);
        if (row.kind !== "channel") throw errors.badRequest("not_a_channel", "DMs have no name");
        if (!canManageEmployees(workspace.role) && row.createdBy !== actor.userId) {
          throw errors.forbidden("Only the channel's creator, owners, and admins can change it");
        }
        await tx
          .update(conversations)
          .set(changes)
          .where(eq(conversations.id, conversationId))
          .catch((error: unknown) => {
            if (isUniqueViolation(error, "conversations_channel_name_idx")) {
              throw errors.conflict("name_taken", "A channel with that name already exists");
            }
            throw error;
          });
        const updated = await found(tx, actor, conversationId);
        return (await toConversations(tx, actor, [updated], workspace.role))[0]!;
      });
      events.publish(actor.workspaceId, { type: "conversation", conversationId });
      return conversation;
    },

    async remove(actor: Actor, conversationId: string): Promise<void> {
      await withUserContext(db, actor.userId, async (tx) => {
        const workspace = await membership(tx, actor);
        const row = await found(tx, actor, conversationId);
        const allowed =
          row.kind === "dm"
            ? row.dmUserId === actor.userId
            : canManageEmployees(workspace.role) || row.createdBy === actor.userId;
        if (!allowed) {
          throw errors.forbidden("Only the channel's creator, owners, and admins can delete it");
        }
        if (row.kind === "channel" && row.name === DEFAULT_CHANNEL) {
          throw errors.badRequest("default_channel", "#general can't be deleted");
        }
        await tx.delete(conversations).where(eq(conversations.id, conversationId));
      });
      events.publish(actor.workspaceId, { type: "conversation", conversationId });
    },

    async addEmployees(
      actor: Actor,
      conversationId: string,
      input: unknown,
    ): Promise<Conversation> {
      const { employeeIds } = addConversationEmployeesRequestSchema.parse(input);
      const conversation = await withUserContext(db, actor.userId, async (tx) => {
        const workspace = await membership(tx, actor);
        const row = await found(tx, actor, conversationId);
        if (row.kind !== "channel") {
          throw errors.badRequest("not_a_channel", "A DM is with one employee");
        }
        const team = await activeEmployees(tx, actor.workspaceId);
        if (employeeIds.some((id) => !team.some((e) => e.id === id))) {
          throw errors.badRequest("employee_not_found", "Some of those employees aren't here");
        }
        await addEmployeeMembers(tx, conversationId, employeeIds);
        return (await toConversations(tx, actor, [row], workspace.role))[0]!;
      });
      events.publish(actor.workspaceId, { type: "conversation", conversationId });
      return conversation;
    },

    /** Opens (creating if needed) the user's DM with an employee. */
    async openDm(actor: Actor, input: unknown): Promise<Conversation> {
      const { employeeId } = openDmRequestSchema.parse(input);
      let created = false;
      const conversation = await withUserContext(db, actor.userId, async (tx) => {
        const workspace = await membership(tx, actor);
        const [employee] = await tx
          .select()
          .from(employees)
          .where(and(eq(employees.workspaceId, actor.workspaceId), eq(employees.id, employeeId)));
        if (!employee) throw errors.notFound("Employee not found");
        const [existing] = await tx
          .select()
          .from(conversations)
          .where(
            and(
              eq(conversations.workspaceId, actor.workspaceId),
              eq(conversations.kind, "dm"),
              eq(conversations.dmUserId, actor.userId),
              eq(conversations.dmEmployeeId, employeeId),
            ),
          );
        if (existing) return (await toConversations(tx, actor, [existing], workspace.role))[0]!;
        if (!employee.active) {
          throw errors.badRequest("employee_inactive", `${employee.name} has been let go`);
        }
        const row = await createDm(tx, actor.workspaceId, actor.userId, employee.id);
        created = true;
        return (await toConversations(tx, actor, [row], workspace.role))[0]!;
      });
      if (created) {
        events.publish(actor.workspaceId, {
          type: "conversation",
          conversationId: conversation.id,
        });
      }
      return conversation;
    },

    /** The main conversation (newest page, oldest first) or one thread. */
    async messages(
      actor: Actor,
      conversationId: string,
      query: unknown,
    ): Promise<MessagePageResponse> {
      const { parentId, before, limit } = messagePageQuerySchema.parse(query);
      return withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        await found(tx, actor, conversationId);
        if (parentId) {
          const rows = await selectMessages(tx)
            .where(
              and(
                eq(conversationMessages.conversationId, conversationId),
                sql`(${conversationMessages.id} = ${parentId} OR ${conversationMessages.parentId} = ${parentId})`,
              ),
            )
            .orderBy(asc(conversationMessages.createdAt))
            .limit(500);
          return { messages: rows.map(toMessage), hasMore: false };
        }
        const rows = await selectMessages(tx)
          .where(
            and(
              eq(conversationMessages.conversationId, conversationId),
              isNull(conversationMessages.parentId),
              before ? lt(conversationMessages.createdAt, new Date(before)) : undefined,
            ),
          )
          .orderBy(desc(conversationMessages.createdAt))
          .limit(limit + 1);
        const page = rows.slice(0, limit).reverse();
        return { messages: page.map(toMessage), hasMore: rows.length > limit };
      });
    },

    /**
     * Posts a message as the user. Employees it's for (the DM's employee,
     * anyone @mentioned, or the one employee in the thread) reply in the
     * background, live through the event stream.
     */
    async post(actor: Actor, conversationId: string, input: unknown): Promise<ConversationMessage> {
      const { content, parentId } = postMessageRequestSchema.parse(input);
      const { message, conversation, trigger, responders } = await withUserContext(
        db,
        actor.userId,
        async (tx) => {
          await membership(tx, actor);
          const conversation = await found(tx, actor, conversationId);
          if (parentId) {
            const [parent] = await tx
              .select()
              .from(conversationMessages)
              .where(
                and(
                  eq(conversationMessages.id, parentId),
                  eq(conversationMessages.conversationId, conversationId),
                ),
              );
            if (!parent) throw errors.badRequest("parent_not_found", "That message isn't here");
            if (parent.parentId) {
              throw errors.badRequest("nested_thread", "Reply in the original thread instead");
            }
          }
          const [trigger] = await tx
            .insert(conversationMessages)
            .values({
              conversationId,
              workspaceId: actor.workspaceId,
              parentId,
              authorUserId: actor.userId,
              content,
            })
            .returning();
          await tx
            .update(conversations)
            .set({ lastMessageAt: trigger!.createdAt })
            .where(eq(conversations.id, conversationId));
          await tx
            .insert(conversationReads)
            .values({ conversationId, userId: actor.userId, lastReadAt: trigger!.createdAt })
            .onConflictDoUpdate({
              target: [conversationReads.conversationId, conversationReads.userId],
              set: { lastReadAt: trigger!.createdAt },
            });
          const responders = await respondersFor(tx, conversation, trigger!);
          if (conversation.kind === "channel") {
            await addEmployeeMembers(
              tx,
              conversationId,
              responders.map((employee) => employee.id),
            );
          }
          return {
            message: await readMessage(tx, trigger!.id),
            conversation,
            trigger: trigger!,
            responders,
          };
        },
      );
      publishMessage(actor.workspaceId, message);
      if (parentId) {
        // The parent's reply count changed.
        const parent = await withUserContext(db, actor.userId, (tx) => readMessage(tx, parentId));
        publishMessage(actor.workspaceId, parent);
      }
      if (responders.length) replies.start({ actor, conversation, trigger, responders });
      return message;
    },

    /** Allows or declines the tool call an employee's reply is waiting on. */
    async decide(
      actor: Actor,
      conversationId: string,
      messageId: string,
      input: unknown,
    ): Promise<ConversationMessage> {
      const decision = conversationDecisionRequestSchema.parse(input);
      const { conversation, row } = await withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        const conversation = await found(tx, actor, conversationId);
        const [row] = await tx
          .select()
          .from(conversationMessages)
          .where(
            and(
              eq(conversationMessages.id, messageId),
              eq(conversationMessages.conversationId, conversationId),
            ),
          );
        if (!row) throw errors.notFound("Message not found");
        if (row.status !== "waiting" || !row.agentState) {
          throw errors.conflict("approval_not_pending", "This reply isn't waiting for approval");
        }
        // Claim it, so a double click can't run the action twice.
        const claimed = await tx
          .update(conversationMessages)
          .set({ status: "streaming" })
          .where(
            and(eq(conversationMessages.id, messageId), eq(conversationMessages.status, "waiting")),
          )
          .returning({ id: conversationMessages.id });
        if (!claimed.length) {
          throw errors.conflict("approval_not_pending", "This reply isn't waiting for approval");
        }
        return { conversation, row };
      });
      replies.decide(actor, conversation, row, decision);
      return withUserContext(db, actor.userId, (tx) => readMessage(tx, messageId));
    },

    /** Marks a conversation read up to now. */
    async markRead(actor: Actor, conversationId: string): Promise<void> {
      await withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        await found(tx, actor, conversationId);
        const now = new Date();
        await tx
          .insert(conversationReads)
          .values({ conversationId, userId: actor.userId, lastReadAt: now })
          .onConflictDoUpdate({
            target: [conversationReads.conversationId, conversationReads.userId],
            set: { lastReadAt: now },
          });
      });
    },

    /** For the reply engine: reads a message with its author, as the actor. */
    readMessage: (actor: Actor, messageId: string) =>
      withUserContext(db, actor.userId, (tx) => readMessage(tx, messageId)),
  };
}

export type ConversationsService = ReturnType<typeof createConversationsService>;
