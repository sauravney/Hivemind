"use client";

import type { Conversation, ConversationMessage, Employee } from "@hivemind/contracts";
import {
  useConversations,
  useDecideInConversation,
  useEmployees,
  useLoadEarlier,
  useMarkRead,
  useMessages,
  usePostMessage,
} from "@/lib/api-client/react";
import { Button, Spinner } from "@/components/ui";
import { Hash, Lock, X } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast-store";
import { EmployeeAvatar } from "@/components/employees/employee-avatar";
import { MessageComposer } from "@/components/conversations/message-composer";
import { MessageItem } from "@/components/conversations/message-item";
import { useCurrentWorkspace } from "@/hooks/use-current-workspace";
import { namesList, useWorkingStore } from "@/lib/working-store";
import { useShallow } from "zustand/react/shallow";

/** Keeps a scroll area pinned to the bottom while new content arrives, unless the reader scrolled up. */
function useStickToBottom(dependency: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const onScroll = useCallback(() => {
    const el = ref.current;
    if (el) pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [dependency]);
  return { ref, onScroll };
}

function Timeline({
  workspaceId,
  conversation,
  parentId,
  onOpenThread,
}: {
  workspaceId: string;
  conversation: Conversation;
  parentId: string | null;
  onOpenThread?: (message: ConversationMessage) => void;
}) {
  const messages = useMessages(workspaceId, conversation.id, parentId);
  const decide = useDecideInConversation(workspaceId, conversation.id);
  const loadEarlier = useLoadEarlier(workspaceId, conversation.id);
  const list = messages.data?.messages ?? [];
  const last = list.at(-1);
  const { ref, onScroll } = useStickToBottom(
    `${list.length}:${last?.content.length}:${last?.status}`,
  );

  const onDecide = useCallback(
    async (message: ConversationMessage, callId: string, approved: boolean) => {
      try {
        await decide.mutateAsync({ messageId: message.id, callId, approved });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "That didn't go through");
      }
    },
    [decide],
  );

  return (
    <div ref={ref} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-2 py-4 sm:px-4">
      {messages.isPending ? (
        <div className="flex h-full items-center justify-center">
          <Spinner label="Loading messages" />
        </div>
      ) : messages.isError ? (
        <p className="text-danger p-4 text-sm">
          Messages couldn&apos;t be loaded. Refresh to try again.
        </p>
      ) : (
        <div className="mx-auto flex max-w-3xl flex-col gap-0.5">
          {!parentId && messages.data.hasMore ? (
            <div className="flex justify-center pb-3">
              <Button
                variant="ghost"
                size="sm"
                loading={loadEarlier.isPending}
                onClick={() => list[0] && loadEarlier.mutate(list[0].createdAt)}
              >
                Load earlier messages
              </Button>
            </div>
          ) : null}
          {!parentId && list.length === 0 ? <EmptyState conversation={conversation} /> : null}
          {list.map((message, index) => (
            <div key={message.id}>
              <MessageItem
                message={message}
                inThread={Boolean(parentId)}
                onDecide={onDecide}
                {...(onOpenThread ? { onOpenThread } : {})}
              />
              {parentId && index === 0 && list.length > 1 ? (
                <p className="text-muted my-2 flex items-center gap-3 px-3 text-xs">
                  <span className="bg-line h-px flex-1" />
                  {list.length - 1} {list.length === 2 ? "reply" : "replies"}
                  <span className="bg-line h-px flex-1" />
                </p>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Who's replying right now. In the main view it also points at threads where
 * colleagues are discussing, since those replies aren't on screen.
 */
function WorkingBar({
  conversationId,
  parentId,
  openThreadId,
  onOpenThread,
}: {
  conversationId: string;
  parentId: string | null;
  openThreadId?: string | null;
  onOpenThread?: (id: string) => void;
}) {
  const working = useWorkingStore(
    useShallow((state) =>
      Object.values(state.working).filter((reply) => reply.conversationId === conversationId),
    ),
  );
  const here = working.filter((reply) => reply.parentId === parentId);
  const elsewhere =
    parentId === null
      ? working.filter((reply) => reply.parentId !== null && reply.parentId !== openThreadId)
      : [];
  if (here.length === 0 && elsewhere.length === 0) return null;
  const many = (list: typeof working) => new Set(list.map((reply) => reply.name)).size > 1;
  return (
    <p role="status" className="text-muted flex min-h-5 items-center gap-2 px-1 pb-1 text-xs">
      <span className="bg-accent size-1.5 animate-pulse rounded-full" aria-hidden="true" />
      {here.length > 0 ? (
        <span>
          {namesList(here.map((reply) => reply.name))} {many(here) ? "are" : "is"} replying
        </span>
      ) : null}
      {elsewhere.length > 0 ? (
        <button
          type="button"
          className="hover:text-ink underline-offset-2 hover:underline"
          onClick={() => onOpenThread?.(elsewhere[0]!.parentId!)}
        >
          {here.length > 0 ? "· " : ""}
          {namesList(elsewhere.map((reply) => reply.name))} {many(elsewhere) ? "are" : "is"} working
          in a thread
        </button>
      ) : null}
    </p>
  );
}

function EmptyState({ conversation }: { conversation: Conversation }) {
  return (
    <div className="text-muted px-3 py-10 text-center">
      <p className="text-ink text-lg font-semibold">
        {conversation.kind === "dm"
          ? `This is your DM with ${conversation.name}`
          : `Welcome to #${conversation.name}`}
      </p>
      <p className="mx-auto mt-1 max-w-md text-sm">
        {conversation.kind === "dm"
          ? `${conversation.name} replies to everything you send here, as themselves.`
          : "Type @ and a name to ask an employee something. Several can join in."}
      </p>
    </div>
  );
}

function Header({
  conversation,
  employee,
}: {
  conversation: Conversation;
  employee?: Employee | undefined;
}) {
  return (
    <header className="border-line flex min-h-14 items-center gap-3 border-b px-4">
      {conversation.kind === "dm" && employee ? (
        <EmployeeAvatar name={employee.name} color={employee.avatarColor} size="sm" />
      ) : conversation.isPrivate ? (
        <Lock className="text-muted size-4 shrink-0" aria-hidden="true" />
      ) : (
        <Hash className="text-muted size-4 shrink-0" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">
        <h1 className="truncate font-semibold">{conversation.name}</h1>
        <p className="text-muted truncate text-xs">
          {conversation.kind === "dm"
            ? (employee?.title ?? "Direct message")
            : conversation.topic ||
              `${conversation.employeeIds.length} ${conversation.employeeIds.length === 1 ? "employee" : "employees"}`}
        </p>
      </div>
    </header>
  );
}

export default function ConversationPage() {
  const { conversationId } = useParams<{ conversationId: string }>();
  const { current } = useCurrentWorkspace();
  const workspaceId = current?.id;
  const conversations = useConversations(workspaceId);
  const employees = useEmployees(workspaceId).data?.employees ?? [];
  // The open thread, remembered with its conversation so switching closes it.
  const [thread, setThread] = useState<{ conversationId: string; id: string } | null>(null);
  const threadId = thread?.conversationId === conversationId ? thread.id : null;
  const setThreadId = (id: string | null) => setThread(id ? { conversationId, id } : null);
  const markRead = useMarkRead(workspaceId ?? "");
  const post = usePostMessage(workspaceId ?? "", conversationId);
  const main = useMessages(workspaceId, conversationId);
  const conversation = conversations.data?.find((item) => item.id === conversationId);
  const lastId = main.data?.messages.at(-1)?.id;

  // Reading the conversation marks it read, including messages that arrive while it's open.
  const { mutate: markAsRead } = markRead;
  useEffect(() => {
    if (!workspaceId || !conversation || document.visibilityState !== "visible") return;
    markAsRead(conversationId);
  }, [workspaceId, conversationId, lastId, conversation, markAsRead]);

  if (!current || conversations.isPending) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Loading" />
      </div>
    );
  }
  if (!conversation) {
    return (
      <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
        <h1 className="text-2xl font-semibold">This conversation isn&apos;t available</h1>
        <p className="text-muted">It may have been deleted, or it&apos;s private.</p>
        <Button asChild>
          <Link href="/team">Go to your team</Link>
        </Button>
      </div>
    );
  }

  const employee = employees.find((item) => item.id === conversation.employeeId);
  const send = (content: string, parentId: string | null = null) =>
    post.mutateAsync({ content, parentId }).catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : "Your message wasn't sent");
      throw error;
    });
  const placeholder =
    conversation.kind === "dm" ? `Message ${conversation.name}` : `Message #${conversation.name}`;

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <Header conversation={conversation} employee={employee} />
        <Timeline
          workspaceId={current.id}
          conversation={conversation}
          parentId={null}
          onOpenThread={(message) => setThreadId(message.id)}
        />
        <div className="mx-auto w-full max-w-3xl px-3 pb-3 sm:px-4 sm:pb-4">
          <WorkingBar
            conversationId={conversation.id}
            parentId={null}
            openThreadId={threadId}
            onOpenThread={setThreadId}
          />
          <MessageComposer
            key={conversation.id}
            employees={employees}
            placeholder={placeholder}
            onSend={(content) => send(content)}
            autoFocus
          />
        </div>
      </div>
      {threadId ? (
        <aside
          aria-label="Thread"
          className="border-line bg-paper fixed inset-0 z-30 flex flex-col lg:static lg:z-auto lg:w-[26rem] lg:shrink-0 lg:border-l"
        >
          <div className="border-line flex min-h-14 items-center justify-between border-b px-4">
            <h2 className="font-semibold">Thread</h2>
            <button
              type="button"
              aria-label="Close thread"
              onClick={() => setThreadId(null)}
              className="text-muted hover:text-ink hover:bg-ink/6 focus-visible:outline-accent flex size-9 items-center justify-center rounded-lg focus-visible:outline-2"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          <Timeline workspaceId={current.id} conversation={conversation} parentId={threadId} />
          <div className="px-3 pb-3">
            <WorkingBar conversationId={conversation.id} parentId={threadId} />
            <MessageComposer
              key={threadId}
              employees={employees}
              placeholder="Reply in thread"
              onSend={(content) => send(content, threadId)}
              autoFocus
            />
          </div>
        </aside>
      ) : null}
    </div>
  );
}
