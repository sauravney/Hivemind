import { z } from "zod";
import { messageAuthorSchema } from "./conversations";

/** The board's columns, in order. */
export const TICKET_STATUSES = ["todo", "in_progress", "review", "done"] as const;
export const ticketStatusSchema = z.enum(TICKET_STATUSES);
export type TicketStatus = z.infer<typeof ticketStatusSchema>;

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  review: "Review",
  done: "Done",
};

export const TICKET_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export const ticketPrioritySchema = z.enum(TICKET_PRIORITIES);
export type TicketPriority = z.infer<typeof ticketPrioritySchema>;

/** A person or an employee: who owns, reported, commented on, or changed a ticket. */
export const partySchema = messageAuthorSchema;
export type Party = z.infer<typeof partySchema>;

/** Who a ticket is assigned to, as sent by clients. */
export const partyRefSchema = z.object({
  type: z.enum(["user", "employee"]),
  id: z.uuid("Pick someone"),
});
export type PartyRef = z.infer<typeof partyRefSchema>;

/** A ticket as it appears on the board and in lists. */
export const ticketSummarySchema = z.object({
  id: z.uuid(),
  /** Counts up from 1 in each company; shown as #12. */
  number: z.number().int().min(1),
  title: z.string(),
  status: ticketStatusSchema,
  priority: ticketPrioritySchema,
  owner: partySchema.nullable(),
  reporter: partySchema.nullable(),
  parentId: z.uuid().nullable(),
  dueDate: z.iso.date().nullable(),
  /** The conversation it came from, if any. */
  conversationId: z.uuid().nullable(),
  commentCount: z.number().int().min(0),
  childCount: z.number().int().min(0),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const ticketCommentSchema = z.object({
  id: z.uuid(),
  author: partySchema,
  body: z.string(),
  createdAt: z.iso.datetime(),
});

export const TICKET_EVENT_KINDS = [
  "created",
  "title",
  "description",
  "status",
  "priority",
  "owner",
  "parent",
  "due_date",
] as const;
export const ticketEventKindSchema = z.enum(TICKET_EVENT_KINDS);

/** One line of a ticket's activity log: who changed what, from what, to what. */
export const ticketEventSchema = z.object({
  id: z.uuid(),
  kind: ticketEventKindSchema,
  actor: partySchema.nullable(),
  /** Readable before and after values, e.g. "To do" and "In progress". */
  from: z.string().nullable(),
  to: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export const ticketRefSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  title: z.string(),
  status: ticketStatusSchema,
});

export const ticketSchema = ticketSummarySchema.extend({
  description: z.string(),
  parent: ticketRefSchema.nullable(),
  children: z.array(ticketRefSchema),
  comments: z.array(ticketCommentSchema),
  events: z.array(ticketEventSchema),
  /** Whether you can delete it: whoever reported it, owners, and admins. */
  canDelete: z.boolean(),
});

export const ticketListResponseSchema = z.object({ tickets: z.array(ticketSummarySchema) });

const title = z
  .string()
  .trim()
  .min(1, "Give the ticket a title")
  .max(200, "Keep the title under 200 characters");
const description = z
  .string()
  .trim()
  .max(20_000, "Keep the description under 20,000 characters");
const dueDate = z.iso.date("Use a date like 2026-12-31");

export const createTicketRequestSchema = z.object({
  title,
  description: description.default(""),
  status: ticketStatusSchema.default("todo"),
  priority: ticketPrioritySchema.default("medium"),
  owner: partyRefSchema.nullable().default(null),
  parentId: z.uuid().nullable().default(null),
  dueDate: dueDate.nullable().default(null),
  conversationId: z.uuid().nullable().default(null),
});

export const updateTicketRequestSchema = z
  .object({
    title,
    description,
    status: ticketStatusSchema,
    priority: ticketPrioritySchema,
    owner: partyRefSchema.nullable(),
    parentId: z.uuid().nullable(),
    dueDate: dueDate.nullable(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to change");

export const ticketCommentRequestSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, "Write a comment")
    .max(10_000, "Keep comments under 10,000 characters"),
});

export const ticketListQuerySchema = z.object({
  status: ticketStatusSchema.optional(),
  priority: ticketPrioritySchema.optional(),
  /** An employee's or person's ID, or "unassigned". */
  ownerId: z.union([z.uuid(), z.literal("unassigned")]).optional(),
  parentId: z.uuid().optional(),
  /** Words in the title. */
  q: z.string().trim().max(200).optional(),
});

export const ticketParamsSchema = z.object({
  workspaceId: z.uuid("Invalid workspace ID"),
  ticketId: z.uuid("Invalid ticket ID"),
});

export type TicketSummary = z.infer<typeof ticketSummarySchema>;
export type Ticket = z.infer<typeof ticketSchema>;
export type TicketRef = z.infer<typeof ticketRefSchema>;
export type TicketComment = z.infer<typeof ticketCommentSchema>;
export type TicketEvent = z.infer<typeof ticketEventSchema>;
export type TicketEventKind = z.infer<typeof ticketEventKindSchema>;
export type CreateTicketRequest = z.input<typeof createTicketRequestSchema>;
export type UpdateTicketRequest = z.infer<typeof updateTicketRequestSchema>;
export type TicketListQuery = z.input<typeof ticketListQuerySchema>;
