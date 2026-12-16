"use client";

import type { ConversationMessage } from "@hivemind/contracts";
import { cn } from "@/components/ui";
import { CircleAlert, MessageSquare } from "lucide-react";
import { memo } from "react";
import { Markdown } from "@/components/chat/markdown";
import { ApprovalCard, ToolCallList } from "@/components/chat/tool-calls";
import { EmployeeAvatar, initials } from "@/components/employees/employee-avatar";

const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
});

export function formatTime(iso: string): string {
  const date = new Date(iso);
  const today = new Date().toDateString() === date.toDateString();
  return today ? time.format(date) : `${day.format(date)}, ${time.format(date)}`;
}

function TypingDots() {
  return (
    <span className="text-muted inline-flex items-center gap-1" aria-label="Writing">
      {[0, 1, 2].map((dot) => (
        <span
          key={dot}
          className="size-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none"
          style={{ animationDelay: `${dot * 150}ms` }}
        />
      ))}
    </span>
  );
}

/**
 * One message: who wrote it, when, the text (Markdown for employees), what
 * tools they used, an approval card if they're waiting, and the thread link.
 */
export const MessageItem = memo(function MessageItem({
  message,
  onOpenThread,
  onDecide,
  inThread = false,
}: {
  message: ConversationMessage;
  onOpenThread?: (message: ConversationMessage) => void;
  onDecide?: (message: ConversationMessage, callId: string, approved: boolean) => Promise<void>;
  inThread?: boolean;
}) {
  const { author } = message;
  const pending = message.toolCalls.find((call) => call.status === "waiting");
  const employee = author.type === "employee";

  return (
    <article
      aria-label={`${author.name}, ${formatTime(message.createdAt)}`}
      className="group hover:bg-ink/3 flex gap-3 rounded-xl px-3 py-2"
    >
      {employee ? (
        <EmployeeAvatar name={author.name} color={author.avatarColor} />
      ) : (
        <span
          aria-hidden="true"
          className="bg-ink/10 text-ink flex size-9 shrink-0 items-center justify-center rounded-lg text-sm font-semibold"
        >
          {initials(author.name)}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold">{author.name}</span>
          {employee && author.title ? (
            <span className="text-muted text-xs">{author.title}</span>
          ) : null}
          <time className="text-muted text-xs" dateTime={message.createdAt}>
            {formatTime(message.createdAt)}
          </time>
        </p>

        {message.toolCalls.length ? (
          <div className="mt-1">
            <ToolCallList calls={message.toolCalls} />
          </div>
        ) : null}

        {message.content ? (
          employee ? (
            <div className="mt-0.5">
              <Markdown text={message.content} />
            </div>
          ) : (
            <p className="mt-0.5 leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
              {message.content}
            </p>
          )
        ) : null}

        {message.status === "streaming" && !message.content ? (
          <div className="mt-1.5">
            <TypingDots />
          </div>
        ) : null}

        {message.status === "error" ? (
          <p className="text-danger mt-1 flex items-center gap-1.5 text-sm">
            <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
            {message.errorMessage ?? "This reply couldn't be finished."}
          </p>
        ) : null}

        {message.status === "waiting" && pending ? (
          <div className="mt-2 max-w-xl">
            <ApprovalCard
              call={pending}
              who={author.name}
              {...(onDecide
                ? { onDecide: (approved: boolean) => onDecide(message, pending.id, approved) }
                : {})}
            />
          </div>
        ) : null}

        {!inThread && onOpenThread && (message.replyCount > 0 || message.status === "complete") ? (
          <button
            type="button"
            onClick={() => onOpenThread(message)}
            className={cn(
              "text-accent focus-visible:outline-accent mt-1 inline-flex items-center gap-1.5 rounded text-sm font-medium hover:underline focus-visible:outline-2",
              message.replyCount === 0 &&
                "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100",
            )}
          >
            <MessageSquare className="size-3.5" aria-hidden="true" />
            {message.replyCount === 0
              ? "Reply in thread"
              : `${message.replyCount} ${message.replyCount === 1 ? "reply" : "replies"}`}
          </button>
        ) : null}
      </div>
    </article>
  );
});
