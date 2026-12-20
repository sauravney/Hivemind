import {
  TICKET_STATUS_LABELS,
  createTicketRequestSchema,
  ticketCommentRequestSchema,
  ticketListQuerySchema,
  updateTicketRequestSchema,
  type PartyRef,
  type Ticket,
  type TicketEventKind,
  type TicketPriority,
  type TicketStatus,
  type TicketSummary,
} from "@hivemind/contracts";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import {
  conversations,
  ticketComments,
  ticketEvents,
  tickets,
  withUserContext,
  type Database,
  type TicketEventData,
  type TicketRow,
  type Transaction,
} from "../db";
import type { EventBus } from "../lib/events";
import { workspacesRepository } from "../repositories/workspaces.repository";
import { errors } from "../utils/errors";
import { authorColumns, loadPeople, type People, type WorkActor } from "./work.people";

/** Most tickets one list returns. The board shows them all. */
const LIST_LIMIT = 500;
/** How far up a chain of parents is followed when checking for cycles. */
const MAX_DEPTH = 50;

const priorityLabel = (priority: TicketPriority) =>
  priority.charAt(0).toUpperCase() + priority.slice(1);

/** For LIKE patterns: the user's words, with wildcards taken literally. */
const likeEscape = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

type Change = { kind: TicketEventKind; data: TicketEventData };

/** Tickets: the company's units of work, with comments and an activity log. */
export function createTicketsService({ db, events }: { db: Database; events: EventBus }) {
  async function membership(tx: Transaction, actor: WorkActor) {
    const workspace = await workspacesRepository.findForUser(tx, actor.workspaceId, actor.userId);
    if (!workspace) throw errors.notFound("Workspace not found");
    return workspace;
  }

  async function found(tx: Transaction, actor: WorkActor, ticketId: string): Promise<TicketRow> {
    const [row] = await tx
      .select()
      .from(tickets)
      .where(and(eq(tickets.workspaceId, actor.workspaceId), eq(tickets.id, ticketId)));
    if (!row) throw errors.notFound("Ticket not found");
    return row;
  }

  /** Checks an owner is someone at the company; employees must still work here. */
  function ownerColumns(people: People, owner: PartyRef | null) {
    if (!owner) return { ownerUserId: null, ownerEmployeeId: null };
    if (owner.type === "employee") {
      const employee = people.employee(owner.id);
      if (!employee) throw errors.badRequest("owner_not_found", "That employee isn't here");
      if (!employee.active) {
        throw errors.badRequest("owner_inactive", `${employee.name} has been let go`);
      }
      return { ownerUserId: null, ownerEmployeeId: owner.id };
    }
    if (!people.user(owner.id)) {
      throw errors.badRequest("owner_not_found", "That person isn't a member of this company");
    }
    return { ownerUserId: owner.id, ownerEmployeeId: null };
  }

  /** Checks a parent is a ticket here and isn't the ticket itself or below it. */
  async function checkParent(
    tx: Transaction,
    actor: WorkActor,
    parentId: string | null,
    ticketId?: string,
  ) {
    if (!parentId) return;
    let current: string | null = parentId;
    for (let depth = 0; current && depth < MAX_DEPTH; depth += 1) {
      if (current === ticketId) {
        throw errors.badRequest("parent_cycle", "A ticket can't sit under itself or its sub-tickets");
      }
      const [row]: { parentId: string | null }[] = await tx
        .select({ parentId: tickets.parentId })
        .from(tickets)
        .where(and(eq(tickets.workspaceId, actor.workspaceId), eq(tickets.id, current)));
      if (!row) {
        if (current === parentId) {
          throw errors.badRequest("parent_not_found", "That parent ticket isn't here");
        }
        return;
      }
      current = row.parentId;
    }
  }

  async function record(tx: Transaction, actor: WorkActor, ticketId: string, changes: Change[]) {
    if (!changes.length) return;
    const author = authorColumns(actor);
    await tx.insert(ticketEvents).values(
      changes.map((change) => ({
        ticketId,
        workspaceId: actor.workspaceId,
        actorUserId: author.userId,
        actorEmployeeId: author.employeeId,
        kind: change.kind,
        data: change.data,
      })),
    );
  }

  async function counts(tx: Transaction, ids: string[]) {
    if (!ids.length) return { comments: new Map<string, number>(), children: new Map() };
    const [commentRows, childRows] = await Promise.all([
      tx
        .select({ id: ticketComments.ticketId, count: sql<number>`count(*)::int` })
        .from(ticketComments)
        .where(inArray(ticketComments.ticketId, ids))
        .groupBy(ticketComments.ticketId),
      tx
        .select({ id: tickets.parentId, count: sql<number>`count(*)::int` })
        .from(tickets)
        .where(inArray(tickets.parentId, ids))
        .groupBy(tickets.parentId),
    ]);
    return {
      comments: new Map(commentRows.map((row) => [row.id, Number(row.count)])),
      children: new Map(childRows.map((row) => [row.id!, Number(row.count)])),
    };
  }

  function toSummary(
    row: TicketRow,
    people: People,
    tally: { comments: Map<string, number>; children: Map<string, number> },
  ): TicketSummary {
    return {
      id: row.id,
      number: row.number,
      title: row.title,
      status: row.status,
      priority: row.priority,
      owner: people.party(row.ownerUserId, row.ownerEmployeeId),
      reporter: people.party(row.reporterUserId, row.reporterEmployeeId),
      parentId: row.parentId,
      dueDate: row.dueDate,
      conversationId: row.conversationId,
      commentCount: tally.comments.get(row.id) ?? 0,
      childCount: tally.children.get(row.id) ?? 0,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async function detail(tx: Transaction, actor: WorkActor, row: TicketRow): Promise<Ticket> {
    const workspace = await membership(tx, actor);
    const [people, comments, history, children, parent, tally] = await Promise.all([
      loadPeople(tx, actor.workspaceId),
      tx
        .select()
        .from(ticketComments)
        .where(eq(ticketComments.ticketId, row.id))
        .orderBy(asc(ticketComments.createdAt)),
      tx
        .select()
        .from(ticketEvents)
        .where(eq(ticketEvents.ticketId, row.id))
        .orderBy(asc(ticketEvents.createdAt)),
      tx
        .select({
          id: tickets.id,
          number: tickets.number,
          title: tickets.title,
          status: tickets.status,
        })
        .from(tickets)
        .where(eq(tickets.parentId, row.id))
        .orderBy(asc(tickets.number)),
      row.parentId
        ? tx
            .select({
              id: tickets.id,
              number: tickets.number,
              title: tickets.title,
              status: tickets.status,
            })
            .from(tickets)
            .where(eq(tickets.id, row.parentId))
        : Promise.resolve([]),
      counts(tx, [row.id]),
    ]);
    return {
      ...toSummary(row, people, tally),
      description: row.description,
      parent: parent[0] ?? null,
      children,
      comments: comments.map((comment) => ({
        id: comment.id,
        author: people.party(comment.authorUserId, comment.authorEmployeeId) ?? {
          type: "user",
          id: "00000000-0000-0000-0000-000000000000",
          name: "Former member",
        },
        body: comment.body,
        createdAt: comment.createdAt.toISOString(),
      })),
      events: history.map((event) => ({
        id: event.id,
        kind: event.kind as TicketEventKind,
        actor: people.party(event.actorUserId, event.actorEmployeeId),
        from: event.data.from ?? null,
        to: event.data.to ?? null,
        createdAt: event.createdAt.toISOString(),
      })),
      canDelete:
        workspace.role === "owner" ||
        workspace.role === "admin" ||
        row.reporterUserId === actor.userId,
    };
  }

  const ownerName = (people: People, userId: string | null, employeeId: string | null) =>
    people.party(userId, employeeId)?.name ?? null;

  function announce(actor: WorkActor, ticketId: string) {
    events.publish(actor.workspaceId, { type: "ticket", ticketId });
  }

  const service = {
    async list(actor: WorkActor, query: unknown = {}): Promise<TicketSummary[]> {
      const filters = ticketListQuerySchema.parse(query);
      return withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        const conditions: (SQL | undefined)[] = [
          eq(tickets.workspaceId, actor.workspaceId),
          filters.status ? eq(tickets.status, filters.status) : undefined,
          filters.priority ? eq(tickets.priority, filters.priority) : undefined,
          filters.parentId ? eq(tickets.parentId, filters.parentId) : undefined,
          filters.q ? ilike(tickets.title, `%${likeEscape(filters.q)}%`) : undefined,
          filters.ownerId === "unassigned"
            ? and(isNull(tickets.ownerUserId), isNull(tickets.ownerEmployeeId))
            : filters.ownerId
              ? or(
                  eq(tickets.ownerUserId, filters.ownerId),
                  eq(tickets.ownerEmployeeId, filters.ownerId),
                )
              : undefined,
        ];
        const rows = await tx
          .select()
          .from(tickets)
          .where(and(...conditions))
          .orderBy(desc(tickets.updatedAt))
          .limit(LIST_LIMIT);
        const [people, tally] = await Promise.all([
          loadPeople(tx, actor.workspaceId),
          counts(
            tx,
            rows.map((row) => row.id),
          ),
        ]);
        return rows.map((row) => toSummary(row, people, tally));
      });
    },

    async get(actor: WorkActor, ticketId: string): Promise<Ticket> {
      return withUserContext(db, actor.userId, async (tx) =>
        detail(tx, actor, await found(tx, actor, ticketId)),
      );
    },

    /** A ticket by its number in the company (#12), for employees' tools. */
    async getByNumber(actor: WorkActor, number: number): Promise<Ticket> {
      return withUserContext(db, actor.userId, async (tx) => {
        const [row] = await tx
          .select()
          .from(tickets)
          .where(and(eq(tickets.workspaceId, actor.workspaceId), eq(tickets.number, number)));
        if (!row) throw errors.notFound(`There's no ticket #${number}`);
        return detail(tx, actor, row);
      });
    },

    async create(actor: WorkActor, input: unknown): Promise<Ticket> {
      const request = createTicketRequestSchema.parse(input);
      const ticket = await withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        const people = await loadPeople(tx, actor.workspaceId);
        const owner = ownerColumns(people, request.owner);
        await checkParent(tx, actor, request.parentId);
        if (request.conversationId) {
          const [conversation] = await tx
            .select({ id: conversations.id })
            .from(conversations)
            .where(
              and(
                eq(conversations.workspaceId, actor.workspaceId),
                eq(conversations.id, request.conversationId),
              ),
            );
          if (!conversation) {
            throw errors.badRequest("conversation_not_found", "That conversation isn't here");
          }
        }
        // Numbers count up per company; the lock makes two creates take turns.
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`tickets:${actor.workspaceId}`}, 0))`,
        );
        const [next] = await tx
          .select({ number: sql<number>`coalesce(max(${tickets.number}), 0) + 1` })
          .from(tickets)
          .where(eq(tickets.workspaceId, actor.workspaceId));
        const [row] = await tx
          .insert(tickets)
          .values({
            workspaceId: actor.workspaceId,
            number: Number(next!.number),
            title: request.title,
            description: request.description,
            status: request.status,
            priority: request.priority,
            ...owner,
            reporterUserId: actor.userId,
            reporterEmployeeId: actor.employeeId ?? null,
            parentId: request.parentId,
            dueDate: request.dueDate,
            conversationId: request.conversationId,
            completedAt: request.status === "done" ? new Date() : null,
          })
          .returning();
        await record(tx, actor, row!.id, [{ kind: "created", data: {} }]);
        return detail(tx, actor, row!);
      });
      announce(actor, ticket.id);
      if (ticket.parentId) announce(actor, ticket.parentId);
      return ticket;
    },

    async update(actor: WorkActor, ticketId: string, input: unknown): Promise<Ticket> {
      const request = updateTicketRequestSchema.parse(input);
      let oldParent: string | null = null;
      const ticket = await withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        const row = await found(tx, actor, ticketId);
        oldParent = row.parentId;
        const people = await loadPeople(tx, actor.workspaceId);
        const values: Partial<TicketRow> = {};
        const changes: Change[] = [];

        if (request.title !== undefined && request.title !== row.title) {
          values.title = request.title;
          changes.push({ kind: "title", data: { from: row.title, to: request.title } });
        }
        if (request.description !== undefined && request.description !== row.description) {
          values.description = request.description;
          changes.push({ kind: "description", data: {} });
        }
        if (request.status !== undefined && request.status !== row.status) {
          values.status = request.status;
          values.completedAt = request.status === "done" ? new Date() : null;
          changes.push({
            kind: "status",
            data: {
              from: TICKET_STATUS_LABELS[row.status],
              to: TICKET_STATUS_LABELS[request.status as TicketStatus],
            },
          });
        }
        if (request.priority !== undefined && request.priority !== row.priority) {
          values.priority = request.priority;
          changes.push({
            kind: "priority",
            data: { from: priorityLabel(row.priority), to: priorityLabel(request.priority) },
          });
        }
        if (request.owner !== undefined) {
          const owner = ownerColumns(people, request.owner);
          if (
            owner.ownerUserId !== row.ownerUserId ||
            owner.ownerEmployeeId !== row.ownerEmployeeId
          ) {
            Object.assign(values, owner);
            changes.push({
              kind: "owner",
              data: {
                from: ownerName(people, row.ownerUserId, row.ownerEmployeeId),
                to: ownerName(people, owner.ownerUserId, owner.ownerEmployeeId),
              },
            });
          }
        }
        if (request.parentId !== undefined && request.parentId !== row.parentId) {
          await checkParent(tx, actor, request.parentId, row.id);
          const numberOf = async (id: string | null) => {
            if (!id) return null;
            const [parent] = await tx
              .select({ number: tickets.number })
              .from(tickets)
              .where(eq(tickets.id, id));
            return parent ? `#${parent.number}` : null;
          };
          values.parentId = request.parentId;
          changes.push({
            kind: "parent",
            data: { from: await numberOf(row.parentId), to: await numberOf(request.parentId) },
          });
        }
        if (request.dueDate !== undefined && request.dueDate !== row.dueDate) {
          values.dueDate = request.dueDate;
          changes.push({ kind: "due_date", data: { from: row.dueDate, to: request.dueDate } });
        }

        if (!changes.length) return detail(tx, actor, row);
        const [updated] = await tx
          .update(tickets)
          .set(values)
          .where(eq(tickets.id, row.id))
          .returning();
        await record(tx, actor, row.id, changes);
        return detail(tx, actor, updated!);
      });
      announce(actor, ticket.id);
      // Parents show how many sub-tickets they have.
      for (const parent of new Set([oldParent, ticket.parentId])) {
        if (parent) announce(actor, parent);
      }
      return ticket;
    },

    async comment(actor: WorkActor, ticketId: string, input: unknown): Promise<Ticket> {
      const { body } = ticketCommentRequestSchema.parse(input);
      const ticket = await withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        const row = await found(tx, actor, ticketId);
        const author = authorColumns(actor);
        await tx.insert(ticketComments).values({
          ticketId: row.id,
          workspaceId: actor.workspaceId,
          authorUserId: author.userId,
          authorEmployeeId: author.employeeId,
          body,
        });
        // Commenting counts as activity, so the ticket rises in "recently updated".
        const [touched] = await tx
          .update(tickets)
          .set({ updatedAt: new Date() })
          .where(eq(tickets.id, row.id))
          .returning();
        return detail(tx, actor, touched!);
      });
      announce(actor, ticket.id);
      return ticket;
    },

    async remove(actor: WorkActor, ticketId: string): Promise<void> {
      const parentId = await withUserContext(db, actor.userId, async (tx) => {
        const workspace = await membership(tx, actor);
        const row = await found(tx, actor, ticketId);
        const allowed =
          workspace.role === "owner" ||
          workspace.role === "admin" ||
          row.reporterUserId === actor.userId;
        if (!allowed) {
          throw errors.forbidden("Only whoever reported the ticket, owners, and admins can delete it");
        }
        await tx.delete(tickets).where(eq(tickets.id, row.id));
        return row.parentId;
      });
      announce(actor, ticketId);
      if (parentId) announce(actor, parentId);
    },

    /** Everyone who can own work, for resolving names in employees' tools. */
    people: (actor: WorkActor) =>
      withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        return loadPeople(tx, actor.workspaceId);
      }),
  };
  return service;
}

export type TicketsService = ReturnType<typeof createTicketsService>;
