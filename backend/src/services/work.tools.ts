import {
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  TICKET_STATUS_LABELS,
  MAX_DOC_CHARACTERS,
  type PartyRef,
  type Ticket,
  type TicketSummary,
} from "@hivemind/contracts";
import { z } from "zod";
import { defineTool, ToolError, type ToolDefinition } from "../lib/ai";
import type { DocsService } from "./docs.service";
import type { TicketsService } from "./tickets.service";
import type { People, WorkActor } from "./work.people";

/** Most of a doc an employee reads at once. */
const READ_LIMIT = 30_000;

const escapeAttribute = (value: string) => value.replace(/[<>"&]/g, " ");
const ticketNumber = z.coerce
  .number()
  .int()
  .min(1)
  .describe("The ticket's number, e.g. 12 for #12");
const statusSchema = z.enum(TICKET_STATUSES);
const prioritySchema = z.enum(TICKET_PRIORITIES);

/** One line per ticket, the way employees see lists. */
export function ticketLine(ticket: TicketSummary): string {
  return [
    `#${ticket.number}`,
    `[${TICKET_STATUS_LABELS[ticket.status]}]`,
    `(${ticket.priority})`,
    ticket.title,
    `— owner: ${ticket.owner?.name ?? "unassigned"}`,
    ticket.dueDate ? `, due ${ticket.dueDate}` : "",
  ].join(" ");
}

function ticketText(ticket: Ticket): string {
  return [
    ticketLine(ticket),
    ticket.parent ? `Parent: #${ticket.parent.number} ${ticket.parent.title}` : "",
    ticket.children.length
      ? `Sub-tickets: ${ticket.children.map((child) => `#${child.number} ${child.title} (${TICKET_STATUS_LABELS[child.status]})`).join("; ")}`
      : "",
    ticket.description ? `Description:\n${ticket.description}` : "",
    ticket.comments.length
      ? `Comments:\n${ticket.comments
          .slice(-10)
          .map((comment) => `- ${comment.author.name}: ${comment.body}`)
          .join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Tools for working tickets and docs, used by employees. Each acts for the
 * person whose message started the employee, and records the employee as
 * the one who did it. Tickets and comments run freely; creating and editing
 * docs ask first (docs/PLAN.md, Decisions), and workspace policies can
 * change either.
 */
export function workTools({
  tickets,
  docs,
  actor,
  conversationId,
}: {
  tickets: TicketsService;
  docs: DocsService;
  /** Includes `employeeId`: the employee using the tools. */
  actor: WorkActor;
  /** Where the employee is talking, linked from tickets they create. */
  conversationId?: string;
}): ToolDefinition[] {
  let people: Promise<People> | undefined;
  const loadPeople = () => (people ??= tickets.people(actor));

  /** "me" is the employee using the tool; anyone else is found by name. */
  async function resolveOwner(name: string): Promise<PartyRef | null> {
    const wanted = name.trim();
    if (/^(unassigned|nobody|none)$/i.test(wanted)) return null;
    if (/^(me|myself)$/i.test(wanted) && actor.employeeId) {
      return { type: "employee", id: actor.employeeId };
    }
    const person = (await loadPeople()).byName(wanted);
    if (!person) {
      throw new ToolError(
        `Nobody here is called "${wanted}". Use a colleague's or person's exact name.`,
      );
    }
    return { type: person.type, id: person.id };
  }

  /**
   * Who an employee may give work to: themselves, their direct reports, or a
   * person. Anything else goes up the chart (docs/PLAN.md, Phase 5).
   */
  async function resolveAssignee(name: string): Promise<PartyRef | null> {
    const owner = await resolveOwner(name);
    if (!owner || owner.type === "user" || !actor.employeeId || owner.id === actor.employeeId) {
      return owner;
    }
    const everyone = await loadPeople();
    if (everyone.employee(owner.id)?.managerId === actor.employeeId) return owner;
    const me = everyone.employee(actor.employeeId);
    const reports = everyone.list.filter(
      (person) =>
        person.type === "employee" && person.active && person.managerId === actor.employeeId,
    );
    const manager = me?.managerId ? everyone.employee(me.managerId) : undefined;
    throw new ToolError(
      [
        `You can only give tickets to yourself${reports.length ? ` or your direct reports (${reports.map((p) => p.name).join(", ")})` : ""}.`,
        manager
          ? `For ${everyone.employee(owner.id)?.name ?? "them"}, @mention your manager ${manager.name} or ask them directly in the thread.`
          : `@mention ${everyone.employee(owner.id)?.name ?? "them"} in the thread to ask instead.`,
      ].join(" "),
    );
  }

  async function ticketByNumber(number: number): Promise<Ticket> {
    return tickets.getByNumber(actor, number);
  }

  async function findDoc(ref: string) {
    const trimmed = ref.trim();
    if (z.uuid().safeParse(trimmed).success) {
      return docs.get(actor, trimmed).catch(() => {
        throw new ToolError(`There's no doc with ID ${trimmed}`);
      });
    }
    const doc = await docs.findByTitle(actor, trimmed);
    if (!doc) {
      throw new ToolError(`There's no doc titled "${trimmed}". Use search_docs to find it.`);
    }
    return doc;
  }

  const docLink = (doc: { id: string; title: string }) =>
    `[${doc.title.replace(/[[\]]/g, "")}](/docs/${doc.id})`;

  const listTickets = defineTool({
    name: "list_tickets",
    title: "List tickets",
    description:
      "List the company's tickets, newest activity first, optionally filtered by status, owner, or words in the title. Use it to see what's being worked on before creating a ticket that may already exist.",
    schema: z.object({
      status: statusSchema.optional(),
      owner: z
        .string()
        .max(80)
        .optional()
        .describe('A name, "me" for your own tickets, or "unassigned"'),
      query: z.string().max(200).optional().describe("Words in the title"),
      limit: z.number().int().min(1).max(50).default(20),
    }),
    risk: "read",
    async run({ status, owner, query, limit }) {
      const ownerRef = owner ? await resolveOwner(owner) : undefined;
      const list = await tickets.list(actor, {
        ...(status ? { status } : {}),
        ...(query ? { q: query } : {}),
        ...(ownerRef === null
          ? { ownerId: "unassigned" }
          : ownerRef
            ? { ownerId: ownerRef.id }
            : {}),
      });
      if (!list.length) return { content: "No tickets match.", summary: "No tickets" };
      const shown = list.slice(0, limit);
      return {
        content: [
          ...shown.map(ticketLine),
          list.length > shown.length ? `(${list.length - shown.length} more not shown)` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        summary: `${list.length} ticket${list.length === 1 ? "" : "s"}`,
      };
    },
  });

  const createTicket = defineTool({
    name: "create_ticket",
    title: "Create a ticket",
    description:
      "Create a ticket for a piece of work, with a clear title and a description of what done looks like. Refer to tickets as #number in your reply so people can open them.",
    schema: z.object({
      title: z.string().trim().min(1).max(200),
      description: z.string().trim().max(20_000).default(""),
      priority: prioritySchema.default("medium"),
      owner: z
        .string()
        .max(80)
        .optional()
        .describe(
          'Who should do it: "me", one of your direct reports, or a person, by name. Leave out to leave it unassigned.',
        ),
      parent_number: ticketNumber.optional().describe("Make it a sub-ticket of this ticket"),
      due_date: z.iso.date().optional().describe("YYYY-MM-DD"),
    }),
    risk: "read",
    describeCall: ({ title }) => `Create the ticket "${title}"`,
    async run({ title, description, priority, owner, parent_number, due_date }) {
      const ticket = await tickets.create(actor, {
        title,
        description,
        priority,
        owner: owner ? await resolveAssignee(owner) : null,
        parentId: parent_number ? (await ticketByNumber(parent_number)).id : null,
        dueDate: due_date ?? null,
        conversationId: conversationId ?? null,
      });
      return {
        content: `Created ticket #${ticket.number} "${ticket.title}" (owner: ${ticket.owner?.name ?? "unassigned"}).`,
        summary: `Created #${ticket.number}`,
      };
    },
  });

  const updateTicket = defineTool({
    name: "update_ticket",
    title: "Update a ticket",
    description:
      "Change a ticket's status (todo, in_progress, review, done), priority, title, description, due date, or parent. Leave out what stays the same. Call it with only the number to read the ticket.",
    schema: z.object({
      number: ticketNumber,
      status: statusSchema.optional(),
      priority: prioritySchema.optional(),
      title: z.string().trim().min(1).max(200).optional(),
      description: z.string().trim().max(20_000).optional(),
      due_date: z.iso.date().nullable().optional().describe("YYYY-MM-DD, or null to clear it"),
      parent_number: ticketNumber
        .nullable()
        .optional()
        .describe("Move it under this ticket, or null for none"),
    }),
    risk: "read",
    describeCall: ({ number }) => `Update ticket #${number}`,
    async run({ number, status, priority, title, description, due_date, parent_number }) {
      const ticket = await ticketByNumber(number);
      const changes = {
        ...(status ? { status } : {}),
        ...(priority ? { priority } : {}),
        ...(title ? { title } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(due_date !== undefined ? { dueDate: due_date } : {}),
        ...(parent_number !== undefined
          ? { parentId: parent_number === null ? null : (await ticketByNumber(parent_number)).id }
          : {}),
      };
      if (!Object.keys(changes).length) {
        return { content: ticketText(ticket), summary: `Read #${number}` };
      }
      const updated = await tickets.update(actor, ticket.id, changes);
      return {
        content: `Updated ticket #${number}.\n${ticketLine(updated)}`,
        summary: `Updated #${number}`,
      };
    },
  });

  const assignTicket = defineTool({
    name: "assign_ticket",
    title: "Assign a ticket",
    description:
      'Give a ticket to yourself ("me"), one of your direct reports, or a person, by name, or "unassigned". To hand work to anyone else, @mention your manager or that colleague instead.',
    schema: z.object({
      number: ticketNumber,
      owner: z.string().trim().min(1).max(80),
    }),
    risk: "read",
    describeCall: ({ number, owner }) => `Assign ticket #${number} to ${owner}`,
    async run({ number, owner }) {
      const ticket = await ticketByNumber(number);
      const updated = await tickets.update(actor, ticket.id, { owner: await resolveAssignee(owner) });
      const name = updated.owner?.name ?? "nobody";
      return {
        content: `Ticket #${number} is now assigned to ${name}.`,
        summary: `#${number} → ${name}`,
      };
    },
  });

  const commentOnTicket = defineTool({
    name: "comment_on_ticket",
    title: "Comment on a ticket",
    description:
      "Add a comment to a ticket: progress, a question, a decision, or a hand-off. Comments are visible to everyone.",
    schema: z.object({
      number: ticketNumber,
      comment: z.string().trim().min(1).max(10_000),
    }),
    risk: "read",
    describeCall: ({ number }) => `Comment on ticket #${number}`,
    async run({ number, comment }) {
      const ticket = await ticketByNumber(number);
      await tickets.comment(actor, ticket.id, { body: comment });
      return { content: `Commented on ticket #${number}.`, summary: `Commented on #${number}` };
    },
  });

  const searchDocs = defineTool({
    name: "search_docs",
    title: "Search docs",
    description:
      "Search the company's docs (Markdown written by people and colleagues) by meaning and keywords. Returns passages with each doc's ID and title.",
    schema: z.object({
      query: z.string().min(1).max(500).describe("A standalone search query"),
      limit: z.number().int().min(1).max(8).default(5),
    }),
    risk: "read",
    async run({ query, limit }) {
      const hits = await docs.search(actor, query, limit);
      if (!hits.length) return { content: "No docs matched.", summary: "Nothing found" };
      return {
        content: hits
          .map(
            (hit) =>
              `<doc id="${hit.docId}" title="${escapeAttribute(hit.title)}">\n${hit.text}\n</doc>`,
          )
          .join("\n"),
        summary: `Found ${hits.length} passage${hits.length === 1 ? "" : "s"}`,
      };
    },
  });

  const readDoc = defineTool({
    name: "read_doc",
    title: "Read a doc",
    description: "Read a doc in full, by its ID or exact title.",
    schema: z.object({ doc: z.string().trim().min(1).max(200).describe("The doc's ID or title") }),
    risk: "read",
    async run({ doc: ref }) {
      const doc = await findDoc(ref);
      const truncated = doc.content.length > READ_LIMIT;
      return {
        content: `<doc id="${doc.id}" title="${escapeAttribute(doc.title)}" version="${doc.version}">\n${doc.content.slice(0, READ_LIMIT)}${truncated ? "\n[…truncated]" : ""}\n</doc>\nLink to it as ${docLink(doc)}.`,
        summary: `Read "${doc.title}"`,
      };
    },
  });

  const createDoc = defineTool({
    name: "create_doc",
    title: "Create a doc",
    description:
      "Write a new doc in Markdown (a plan, brief, spec, or notes) for the whole company. In your reply, link to it with the Markdown link the tool returns.",
    schema: z.object({
      title: z.string().trim().min(1).max(200),
      content: z.string().min(1).max(MAX_DOC_CHARACTERS),
    }),
    risk: "write",
    describeCall: ({ title, content }) =>
      `Create the doc "${title}" (${content.length.toLocaleString("en")} characters)`,
    async run({ title, content }) {
      const doc = await docs.create(actor, { title, content });
      return {
        content: `Created the doc ${docLink(doc)} (version 1).`,
        summary: `Created "${doc.title}"`,
      };
    },
  });

  const editDoc = defineTool({
    name: "edit_doc",
    title: "Edit a doc",
    description:
      "Save a new version of a doc. Read it first with read_doc, then send the complete new Markdown (not just the changes). Earlier versions stay in its history.",
    schema: z.object({
      doc: z.string().trim().min(1).max(200).describe("The doc's ID or title"),
      content: z.string().min(1).max(MAX_DOC_CHARACTERS).describe("The full new text"),
      title: z.string().trim().min(1).max(200).optional().describe("A new title, if it changes"),
    }),
    risk: "write",
    describeCall: async ({ doc: ref, content }) => {
      const doc = await findDoc(ref).catch(() => undefined);
      return doc
        ? `Edit "${doc.title}" (version ${doc.version} → ${doc.version + 1}, ${content.length.toLocaleString("en")} characters)`
        : `Edit the doc "${ref}"`;
    },
    async run({ doc: ref, content, title }) {
      const doc = await findDoc(ref);
      const saved = await docs.update(actor, doc.id, { content, ...(title ? { title } : {}) });
      return {
        content:
          saved.version === doc.version
            ? `Nothing changed in ${docLink(saved)}.`
            : `Saved ${docLink(saved)} as version ${saved.version}.`,
        summary: `Edited "${saved.title}"`,
      };
    },
  });

  return [
    listTickets,
    createTicket,
    updateTicket,
    assignTicket,
    commentOnTicket,
    searchDocs,
    readDoc,
    createDoc,
    editDoc,
  ];
}
