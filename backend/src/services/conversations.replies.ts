import { AIMessage, HumanMessage, SystemMessage, type BaseMessage } from "@langchain/core/messages";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import {
  conversationMembers,
  conversationMessages,
  employees,
  users,
  withUserContext,
  workspaces,
  type ConversationMessageRow,
  type ConversationRow,
  type Database,
  type EmployeeRow,
  type MessageToolCall,
} from "../db";
import {
  AiError,
  createToolRegistry,
  resumeAgent,
  runAgent,
  type Ai,
  type AgentCheckpoint,
  type AgentOptions,
  type AgentResult,
  type AiCallContext,
  type ToolCallRecord,
} from "../lib/ai";
import type { EventBus } from "../lib/events";
import type { Logger } from "../lib/logger";
import type { MemoryStore } from "../lib/memory";
import { MAX_RESPONDERS } from "@hivemind/contracts";
import { AppError } from "../utils/errors";
import type {
  Actor,
  ConversationsService,
  ReplyEngine,
  ReplyRequest,
} from "./conversations.service";
import type { DocumentsService } from "./documents.service";
import { buildEmployeePrompt } from "./employees.profile";
import { applyToolPolicies, type PoliciesService } from "./policies.service";
import { workspaceTools } from "./chat.tools";
import type { DocsService } from "./docs.service";
import type { TicketsService } from "./tickets.service";
import { workTools } from "./work.tools";
import { findMentions } from "./conversations.service";
import {
  DISCUSSION_LIMITS,
  createDiscussionGuard,
  limitMessage,
  type DiscussionLimits,
} from "./conversations.discussion";

/** How much of the conversation an employee reads before replying. */
const CONTEXT_MESSAGES = 30;
/** Most memories an employee brings to a reply. */
const MEMORY_LIMIT = 40;

export interface ReplyEngineDependencies {
  db: Database;
  ai: Ai;
  documents: DocumentsService;
  tickets: TicketsService;
  docs: DocsService;
  policies: PoliciesService;
  memory: MemoryStore;
  events: EventBus;
  logger: Logger;
  /** Set once the service exists (the service and the engine refer to each other). */
  conversations: () => ConversationsService;
  /** Overrides for tests. */
  limits?: Partial<DiscussionLimits>;
}

/** Why an employee is replying, which shapes their prompt. */
interface Turn {
  employee: EmployeeRow;
  /** The thread the reply goes in, or null for the main conversation. */
  parentId: string | null;
  /** The colleague whose @mention brought them in. */
  mentionedBy?: EmployeeRow;
  /** Set for the closing summary: the thread where colleagues discussed. */
  summaryOf?: string;
  /** The message being answered; colleagues it already mentioned are replying anyway. */
  answering?: string;
}

function publicError(error: unknown): { code: string; message: string } {
  if (error instanceof AiError || error instanceof AppError) {
    return { code: error.code, message: error.message };
  }
  return { code: "reply_failed", message: "This reply couldn't be finished. Try again." };
}

/**
 * Employees replying as themselves: each runs a ReAct agent under their own
 * profile (persona, playbook, place in the org chart), memories, and allowed
 * tools, and streams the reply live. Responders go one at a time, so later
 * ones can read what earlier ones said. Runs happen in the API process for
 * now; Phase 6 moves them to the worker.
 */
export function createReplyEngine(deps: ReplyEngineDependencies): ReplyEngine & {
  /** Resolves when every reply started so far has finished (for tests and shutdown). */
  idle(): Promise<void>;
} {
  const running = new Set<Promise<void>>();
  const limits: DiscussionLimits = { ...DISCUSSION_LIMITS, ...deps.limits };

  function track(work: Promise<void>) {
    const tracked = work
      .catch((error: unknown) => deps.logger.error({ err: error }, "Employee reply failed"))
      .finally(() => running.delete(tracked));
    running.add(tracked);
  }

  async function publish(actor: Actor, messageId: string) {
    const message = await deps.conversations().readMessage(actor, messageId);
    deps.events.publish(actor.workspaceId, { type: "message", message });
  }

  async function save(
    actor: Actor,
    messageId: string,
    values: Partial<ConversationMessageRow>,
  ): Promise<void> {
    await withUserContext(deps.db, actor.userId, (tx) =>
      tx.update(conversationMessages).set(values).where(eq(conversationMessages.id, messageId)),
    );
    await publish(actor, messageId);
  }

  /** The conversation so far, as the employee sees it: their own lines are theirs. */
  async function history(
    actor: Actor,
    conversation: ConversationRow,
    parentId: string | null,
    employee: EmployeeRow,
    beforeMessageId: string,
  ): Promise<BaseMessage[]> {
    const rows = await withUserContext(deps.db, actor.userId, (tx) =>
      tx
        .select({
          message: conversationMessages,
          userName: users.name,
          employeeName: employees.name,
        })
        .from(conversationMessages)
        .leftJoin(users, eq(users.id, conversationMessages.authorUserId))
        .leftJoin(employees, eq(employees.id, conversationMessages.authorEmployeeId))
        .where(
          and(
            eq(conversationMessages.conversationId, conversation.id),
            parentId
              ? sql`(${conversationMessages.id} = ${parentId} OR ${conversationMessages.parentId} = ${parentId})`
              : isNull(conversationMessages.parentId),
            sql`${conversationMessages.id} <> ${beforeMessageId}`,
            sql`${conversationMessages.status} IN ('complete', 'waiting')`,
          ),
        )
        .orderBy(desc(conversationMessages.createdAt))
        .limit(CONTEXT_MESSAGES),
    );
    return rows
      .reverse()
      .filter((row) => row.message.content.trim())
      .map((row) =>
        row.message.authorEmployeeId === employee.id
          ? new AIMessage(row.message.content)
          : new HumanMessage(
              `${row.message.authorEmployeeId ? (row.employeeName ?? "A colleague") : (row.userName ?? "Someone")}: ${row.message.content}`,
            ),
      );
  }

  async function systemPrompt(
    actor: Actor,
    conversation: ConversationRow,
    employee: EmployeeRow,
    turn?: Turn,
  ): Promise<string> {
    const { team, companyName, userName } = await withUserContext(
      deps.db,
      actor.userId,
      async (tx) => {
        const team = await tx
          .select()
          .from(employees)
          .where(eq(employees.workspaceId, actor.workspaceId))
          .orderBy(asc(employees.createdAt));
        const [workspace] = await tx
          .select({ name: workspaces.name })
          .from(workspaces)
          .where(eq(workspaces.id, actor.workspaceId));
        const [user] = await tx
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, actor.userId));
        return { team, companyName: workspace?.name ?? "the company", userName: user?.name };
      },
    );
    const memories = await deps.memory.list({ ...actor, employeeId: employee.id }).catch(() => []);
    const where =
      conversation.kind === "dm"
        ? `You're in a direct message with ${userName ?? "a person from the company"}.`
        : `You're in the #${conversation.name} channel. Several people and colleagues may be talking; answer what was asked of you, and @mention a colleague by name if they should weigh in.`;
    return [
      buildEmployeePrompt({
        employee,
        team,
        companyName,
        ...(userName ? { userName } : {}),
      }),
      `## This conversation\n${where} Messages from others start with their name. Write only your own reply, without your name in front.`,
      turn?.mentionedBy
        ? `## Why you're here\n${turn.mentionedBy.name} (${turn.mentionedBy.title}) mentioned you in this thread. Answer what they asked of you. Only @mention someone else if you truly need them.`
        : "",
      memories.length
        ? `## What you remember\n${memories
            .slice(0, MEMORY_LIMIT)
            .map((memory) => `- ${memory.content}`)
            .join("\n")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  /** Tools the employee may use, after the company's tool policies. */
  async function toolsFor(actor: Actor, employee: EmployeeRow, conversationId: string) {
    const policies = await deps.policies
      .forWorkspace(actor)
      .catch(() => ({ toolPolicies: {} }) as const);
    const allowed = new Set(employee.tools);
    return createToolRegistry(
      applyToolPolicies(
        workspaceTools({
          documents: deps.documents,
          workspaceId: actor.workspaceId,
          userId: actor.userId,
          ...(actor.requestId ? { requestId: actor.requestId } : {}),
          sources: [],
        })
          .concat(
            workTools({
              tickets: deps.tickets,
              docs: deps.docs,
              actor: { ...actor, employeeId: employee.id },
              conversationId,
            }),
          )
          .filter((tool) => allowed.has(tool.name)),
        policies,
      ),
    );
  }

  /** Runs (or resumes) the agent, streaming tokens, and saves the outcome. */
  async function drive(
    actor: Actor,
    employee: EmployeeRow,
    messageId: string,
    conversationId: string,
    start: (options: AgentOptions) => Promise<AgentResult>,
    initial: { text: string; toolCalls: ToolCallRecord[] },
  ): Promise<void> {
    const context: AiCallContext = {
      workspaceId: actor.workspaceId,
      userId: actor.userId,
      feature: "chat",
      ...(actor.requestId ? { requestId: actor.requestId } : {}),
    };
    let content = initial.text;
    const toolCalls = new Map(initial.toolCalls.map((call) => [call.id, call]));
    const controller = new AbortController();
    const model = deps.ai.registry.resolve(employee.modelId ?? undefined, "chat");
    const canUseTools = model.capabilities.includes("tools");
    const options: AgentOptions = {
      model: deps.ai.chatModel(context, model.id, { sessionId: conversationId }),
      maxSteps: limits.agentSteps,
      tools: canUseTools ? await toolsFor(actor, employee, conversationId) : createToolRegistry([]),
      context,
      signal: controller.signal,
      logger: deps.logger,
      describeError: (error) =>
        error instanceof AppError && error.status < 500 ? error.message : undefined,
      emit: (event) => {
        if (event.type === "token") {
          content += event.text;
          deps.events.publish(actor.workspaceId, {
            type: "token",
            conversationId,
            messageId,
            text: event.text,
          });
        } else {
          toolCalls.set(event.call.id, event.call);
          void save(actor, messageId, {
            toolCalls: [...toolCalls.values()] as MessageToolCall[],
          }).catch(() => undefined);
        }
      },
    };
    try {
      const result = await start(options);
      const text = result.text || content;
      if (result.status === "waiting") {
        const checkpoint: AgentCheckpoint = {
          messages: result.messages,
          toolCalls: result.toolCalls,
          text: result.text,
          steps: result.steps,
          pendingCallId: result.pendingCallId,
        };
        await save(actor, messageId, {
          content: text,
          status: "waiting",
          toolCalls: result.toolCalls as MessageToolCall[],
          agentState: checkpoint,
        });
        return;
      }
      if (deps.ai.isConfigured && text.trim()) {
        const verdict = await deps.ai.moderator.check({ ...context, feature: "moderation" }, text);
        if (!verdict.allowed) {
          await save(actor, messageId, {
            content: "",
            status: "error",
            errorCode: "reply_blocked",
            errorMessage: "This reply was removed because it broke the usage policy",
            agentState: null,
          });
          return;
        }
      }
      await save(actor, messageId, {
        content: text,
        status: "complete",
        toolCalls: result.toolCalls as MessageToolCall[],
        agentState: null,
      });
    } catch (error) {
      deps.logger.warn({ err: error, employeeId: employee.id }, "Employee reply failed");
      const { code, message } = publicError(error);
      await save(actor, messageId, {
        content,
        status: "error",
        errorCode: code,
        errorMessage: message,
        agentState: null,
      });
    }
  }

  /** The thread's messages as a plain transcript, for the closing summary. */
  async function transcript(actor: Actor, threadId: string): Promise<string> {
    const rows = await withUserContext(deps.db, actor.userId, (tx) =>
      tx
        .select({
          content: conversationMessages.content,
          userName: users.name,
          employeeName: employees.name,
        })
        .from(conversationMessages)
        .leftJoin(users, eq(users.id, conversationMessages.authorUserId))
        .leftJoin(employees, eq(employees.id, conversationMessages.authorEmployeeId))
        .where(
          and(
            sql`(${conversationMessages.id} = ${threadId} OR ${conversationMessages.parentId} = ${threadId})`,
            eq(conversationMessages.status, "complete"),
          ),
        )
        .orderBy(asc(conversationMessages.createdAt))
        .limit(CONTEXT_MESSAGES),
    );
    return rows
      .filter((row) => row.content.trim())
      .map((row) => `${row.employeeName ?? row.userName ?? "Someone"}: ${row.content}`)
      .join("\n\n");
  }

  /** Runs one employee's reply; returns the message ID, or null if it couldn't start. */
  async function reply(
    actor: Actor,
    conversation: ConversationRow,
    turn: Turn,
    triggerContent: string,
  ): Promise<string> {
    const { employee } = turn;
    const [placeholder] = await withUserContext(deps.db, actor.userId, async (tx) => {
      // Someone mentioned into a channel joins it, as when a person mentions them.
      if (conversation.kind === "channel") {
        await tx
          .insert(conversationMembers)
          .values({ conversationId: conversation.id, employeeId: employee.id })
          .onConflictDoNothing();
      }
      return tx
        .insert(conversationMessages)
        .values({
          conversationId: conversation.id,
          workspaceId: actor.workspaceId,
          parentId: turn.parentId,
          authorEmployeeId: employee.id,
          status: "streaming",
        })
        .returning();
    });
    const messageId = placeholder!.id;
    await publish(actor, messageId);
    if (turn.parentId) {
      // The thread's parent shows a new reply.
      await publish(actor, turn.parentId).catch(() => undefined);
    }

    if (!deps.ai.isConfigured) {
      await save(actor, messageId, {
        status: "error",
        errorCode: "ai_not_configured",
        errorMessage:
          "AI isn't set up on this server yet. Add an AI Gateway key (AI_GATEWAY_API_KEY) and restart.",
      });
      return messageId;
    }
    try {
      const context: AiCallContext = {
        workspaceId: actor.workspaceId,
        userId: actor.userId,
        feature: "chat",
      };
      const preflight = await deps.ai.preflight(context, {
        ...(employee.modelId ? { model: employee.modelId } : {}),
        text: triggerContent,
      });
      if (!preflight.moderation.allowed) {
        await save(actor, messageId, {
          status: "error",
          errorCode: "message_blocked",
          errorMessage: "This message can't be answered because it breaks the usage policy",
        });
        return messageId;
      }
    } catch (error) {
      const { code, message } = publicError(error);
      await save(actor, messageId, { status: "error", errorCode: code, errorMessage: message });
      return messageId;
    }

    const prompt = await systemPrompt(actor, conversation, employee, turn);
    const past = await history(actor, conversation, turn.parentId, employee, messageId);
    if (turn.summaryOf) {
      const [user] = await withUserContext(deps.db, actor.userId, (tx) =>
        tx.select({ name: users.name }).from(users).where(eq(users.id, actor.userId)),
      );
      past.push(
        new HumanMessage(
          `(A note from Hivemind, not a person.) Your colleagues have finished discussing in the thread under your reply:\n\n<thread>\n${await transcript(actor, turn.summaryOf)}\n</thread>\n\nWrite ${user?.name ?? "the person"} a short summary: what was decided, the tickets and who owns each, and what happens next. Don't @mention anyone.`,
        ),
      );
    }
    await drive(
      actor,
      employee,
      messageId,
      conversation.id,
      (options) => runAgent(options, [new SystemMessage(prompt), ...past]),
      { text: "", toolCalls: [] },
    );
    return messageId;
  }

  async function readRow(actor: Actor, messageId: string) {
    const [row] = await withUserContext(deps.db, actor.userId, (tx) =>
      tx.select().from(conversationMessages).where(eq(conversationMessages.id, messageId)),
    );
    return row;
  }

  async function threadReplyCount(actor: Actor, threadId: string): Promise<number> {
    const [row] = await withUserContext(deps.db, actor.userId, (tx) =>
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(conversationMessages)
        .where(
          and(
            sql`(${conversationMessages.id} = ${threadId} OR ${conversationMessages.parentId} = ${threadId})`,
            sql`${conversationMessages.authorEmployeeId} IS NOT NULL`,
          ),
        ),
    );
    return Number(row?.count ?? 0);
  }

  /** The employee stops and asks the person, without running the model. */
  async function postLimit(
    actor: Actor,
    conversation: ConversationRow,
    from: EmployeeRow,
    colleague: EmployeeRow,
    threadId: string,
    verdict: "handoffs" | "thread" | "loop",
  ) {
    const [user] = await withUserContext(deps.db, actor.userId, (tx) =>
      tx.select({ name: users.name }).from(users).where(eq(users.id, actor.userId)),
    );
    const [row] = await withUserContext(deps.db, actor.userId, (tx) =>
      tx
        .insert(conversationMessages)
        .values({
          conversationId: conversation.id,
          workspaceId: actor.workspaceId,
          parentId: threadId,
          authorEmployeeId: from.id,
          content: limitMessage(verdict, colleague.name, user?.name ?? "Could you"),
        })
        .returning({ id: conversationMessages.id }),
    );
    await publish(actor, row!.id);
    await publish(actor, threadId).catch(() => undefined);
  }

  /**
   * Runs replies one at a time. When a finished reply @mentions colleagues,
   * each gets one reply in that message's thread, within the discussion
   * limits. When colleagues were brought in, `summarizer` closes with a
   * summary for the person, where they asked.
   */
  async function discuss(
    actor: Actor,
    conversation: ConversationRow,
    queue: Turn[],
    triggerContent: string,
    summarizer?: { employee: EmployeeRow; parentId: string | null },
  ): Promise<void> {
    const guard = createDiscussionGuard(limits);
    const team = await withUserContext(deps.db, actor.userId, (tx) =>
      tx
        .select()
        .from(employees)
        .where(and(eq(employees.workspaceId, actor.workspaceId), eq(employees.active, true))),
    );
    let stopped = false;
    let discussedIn: string | undefined;

    for (let turn = queue.shift(); turn; turn = queue.shift()) {
      const messageId = await reply(actor, conversation, turn, triggerContent);
      if (stopped) continue;
      const message = await readRow(actor, messageId);
      // A reply waiting for approval carries on after the decision.
      if (message?.status !== "complete") continue;
      const speaker = turn.employee;
      const alreadyAsked = new Set(
        findMentions(turn.answering ?? triggerContent, team).map((employee) => employee.id),
      );
      const mentioned = findMentions(message.content, team)
        .filter(
          (employee) =>
            employee.id !== speaker.id &&
            !alreadyAsked.has(employee.id) &&
            !queue.some((pending) => pending.employee.id === employee.id),
        )
        .slice(0, MAX_RESPONDERS);
      if (!mentioned.length) continue;
      const threadId = message.parentId ?? message.id;
      for (const colleague of mentioned) {
        const verdict = guard.check(
          speaker.id,
          colleague.id,
          await threadReplyCount(actor, threadId),
        );
        if (verdict !== "ok") {
          await postLimit(actor, conversation, speaker, colleague, threadId, verdict);
          stopped = true;
          break;
        }
        guard.record(speaker.id, colleague.id);
        discussedIn ??= threadId;
        queue.push({
          employee: colleague,
          parentId: threadId,
          mentionedBy: speaker,
          answering: message.content,
        });
      }
    }

    if (summarizer && discussedIn && !stopped && guard.handoffs > 0) {
      await reply(
        actor,
        conversation,
        { ...summarizer, summaryOf: discussedIn },
        triggerContent,
      );
    }
  }

  return {
    start(request) {
      const { actor, conversation, trigger, responders } = request;
      track(
        discuss(
          actor,
          conversation,
          responders.map((employee) => ({ employee, parentId: trigger.parentId })),
          trigger.content,
          responders[0] ? { employee: responders[0], parentId: trigger.parentId } : undefined,
        ),
      );
    },

    decide(actor, conversation, message, decision) {
      track(
        (async () => {
          const employee = await withUserContext(deps.db, actor.userId, async (tx) => {
            const [row] = await tx
              .select()
              .from(employees)
              .where(eq(employees.id, message.authorEmployeeId ?? ""));
            return row;
          });
          if (!employee) {
            await save(actor, message.id, {
              status: "error",
              errorCode: "employee_missing",
              errorMessage: "This employee is no longer here",
              agentState: null,
            });
            return;
          }
          const checkpoint = message.agentState as AgentCheckpoint;
          await publish(actor, message.id);
          await drive(
            actor,
            employee,
            message.id,
            conversation.id,
            (options) => resumeAgent(options, checkpoint, decision),
            { text: checkpoint.text, toolCalls: checkpoint.toolCalls },
          );
          // Colleagues the finished reply mentions join in, as for any reply.
          const finished = await readRow(actor, message.id);
          if (finished?.status !== "complete") return;
          const team = await withUserContext(deps.db, actor.userId, (tx) =>
            tx
              .select()
              .from(employees)
              .where(
                and(eq(employees.workspaceId, actor.workspaceId), eq(employees.active, true)),
              ),
          );
          const mentioned = findMentions(finished.content, team)
            .filter((person) => person.id !== employee.id)
            .slice(0, MAX_RESPONDERS);
          if (!mentioned.length) return;
          const threadId = finished.parentId ?? finished.id;
          await discuss(
            actor,
            conversation,
            mentioned.map((colleague) => ({
              employee: colleague,
              parentId: threadId,
              mentionedBy: employee,
              answering: finished.content,
            })),
            finished.content,
          );
        })(),
      );
    },

    async idle() {
      while (running.size) await Promise.allSettled([...running]);
    },
  };
}
