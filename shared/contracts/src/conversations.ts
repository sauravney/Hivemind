import { z } from "zod";
import { toolCallSchema } from "./chat";
import { avatarColorSchema } from "./employees";

/** Most employees who reply to one message, so a busy mention can't run up costs. */
export const MAX_RESPONDERS = 3;

export const conversationKindSchema = z.enum(["channel", "dm"]);

/**
 * A channel (people and employees talking in the open, or privately) or a DM
 * (you and one employee).
 */
export const conversationSchema = z.object({
  id: z.uuid(),
  kind: conversationKindSchema,
  /** A channel's name (without "#"), or the employee's name for a DM. */
  name: z.string(),
  topic: z.string(),
  isPrivate: z.boolean(),
  /** For a DM: the employee you're talking to. */
  employeeId: z.uuid().nullable(),
  /** Employees in the conversation. Any active employee can be @mentioned in a public channel. */
  employeeIds: z.array(z.uuid()),
  /** Messages since you last read it, not counting your own. */
  unreadCount: z.number().int().min(0),
  lastMessageAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  /** Whether you can rename it, change its topic, or delete it. */
  canManage: z.boolean(),
});

export const conversationListResponseSchema = z.object({
  conversations: z.array(conversationSchema),
});

export const messageAuthorSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("user"), id: z.uuid(), name: z.string() }),
  z.object({
    type: z.literal("employee"),
    id: z.uuid(),
    name: z.string(),
    title: z.string(),
    avatarColor: avatarColorSchema,
  }),
]);

export const conversationMessageStatusSchema = z.enum([
  "complete",
  "streaming",
  "waiting",
  "error",
]);

export const conversationMessageSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  /** The message this replies to in a thread, or null for the main conversation. */
  parentId: z.uuid().nullable(),
  author: messageAuthorSchema,
  content: z.string(),
  /** streaming while an employee writes; waiting when they need your approval. */
  status: conversationMessageStatusSchema,
  toolCalls: z.array(toolCallSchema),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  /** Replies in this message's thread. */
  replyCount: z.number().int().min(0),
  lastReplyAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export const messagePageResponseSchema = z.object({
  messages: z.array(conversationMessageSchema),
  /** Whether older messages exist; pass the first message's createdAt as `before`. */
  hasMore: z.boolean(),
});

/** Channel names are like Slack's: lowercase letters, numbers, dashes, and underscores. */
export const channelNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => value.replace(/^#/, "").replace(/\s+/g, "-"))
  .pipe(
    z
      .string()
      .min(1, "Name the channel")
      .max(40, "Keep the name under 40 characters")
      .regex(/^[a-z0-9][a-z0-9_-]*$/, "Use lowercase letters, numbers, dashes, or underscores"),
  );

const topic = z.string().trim().max(250, "Keep the topic under 250 characters");

export const createChannelRequestSchema = z.object({
  name: channelNameSchema,
  topic: topic.default(""),
  isPrivate: z.boolean().default(false),
  employeeIds: z.array(z.uuid()).max(50).default([]),
});

export const updateChannelRequestSchema = z
  .object({ name: channelNameSchema, topic })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to change");

export const addConversationEmployeesRequestSchema = z.object({
  employeeIds: z.array(z.uuid()).min(1).max(50),
});

export const openDmRequestSchema = z.object({ employeeId: z.uuid("Pick an employee") });

export const postMessageRequestSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Write a message")
    .max(8_000, "Keep messages under 8,000 characters"),
  /** Reply in this message's thread. */
  parentId: z.uuid().nullable().default(null),
});

export const messagePageQuerySchema = z.object({
  /** A thread: the parent message's replies, oldest first. Omit for the main conversation. */
  parentId: z.uuid().optional(),
  /** Older than this time, for loading history. */
  before: z.iso.datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const conversationDecisionRequestSchema = z.object({
  callId: z.string().min(1).max(200),
  approved: z.boolean(),
});

export const conversationParamsSchema = z.object({
  workspaceId: z.uuid("Invalid workspace ID"),
  conversationId: z.uuid("Invalid conversation ID"),
});

export const conversationMessageParamsSchema = conversationParamsSchema.extend({
  messageId: z.uuid("Invalid message ID"),
});

/**
 * Live updates for a company, sent over one server-sent event stream:
 * a message created or changed, the text an employee is writing, a
 * conversation created, changed, or deleted (refetch the list), or a ticket
 * or doc created, changed, or deleted (refetch it).
 */
export const workspaceEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("message"), message: conversationMessageSchema }),
  z.object({
    type: z.literal("token"),
    conversationId: z.uuid(),
    messageId: z.uuid(),
    text: z.string(),
  }),
  z.object({ type: z.literal("conversation"), conversationId: z.uuid() }),
  z.object({ type: z.literal("ticket"), ticketId: z.uuid() }),
  z.object({ type: z.literal("doc"), docId: z.uuid() }),
]);

export type ConversationKind = z.infer<typeof conversationKindSchema>;
export type Conversation = z.infer<typeof conversationSchema>;
export type MessageAuthor = z.infer<typeof messageAuthorSchema>;
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;
export type ConversationMessageStatus = z.infer<typeof conversationMessageStatusSchema>;
export type MessagePageResponse = z.infer<typeof messagePageResponseSchema>;
export type CreateChannelRequest = z.input<typeof createChannelRequestSchema>;
export type UpdateChannelRequest = z.infer<typeof updateChannelRequestSchema>;
export type PostMessageRequest = z.input<typeof postMessageRequestSchema>;
export type MessagePageQuery = z.input<typeof messagePageQuerySchema>;
export type WorkspaceEvent = z.infer<typeof workspaceEventSchema>;
