"use client";

import type { Conversation, Employee } from "@hivemind/contracts";
import { useConversations, useEmployees } from "@/lib/api-client/react";
import { cn } from "@/components/ui";
import { Hash, Lock, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { EmployeeAvatar } from "@/components/employees/employee-avatar";
import { NewChannelDialog, NewDmDialog } from "./conversation-dialogs";

function Row({
  conversation,
  employee,
  active,
  onNavigate,
}: {
  conversation: Conversation;
  employee: Employee | undefined;
  active: boolean;
  onNavigate?: (() => void) | undefined;
}) {
  const unread = conversation.unreadCount > 0 && !active;
  return (
    <li>
      <Link
        href={`/c/${conversation.id}`}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(
          "text-ink/80 hover:bg-ink/6 hover:text-ink focus-visible:outline-accent flex min-h-9 items-center gap-2 rounded-lg px-2 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2",
          active && "bg-ink/8 text-ink font-medium",
          unread && "text-ink font-semibold",
        )}
      >
        {conversation.kind === "dm" ? (
          employee ? (
            <EmployeeAvatar
              name={employee.name}
              color={employee.avatarColor}
              inactive={!employee.active}
              size="sm"
            />
          ) : null
        ) : conversation.isPrivate ? (
          <Lock className="text-muted size-4 shrink-0" aria-hidden="true" />
        ) : (
          <Hash className="text-muted size-4 shrink-0" aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1 truncate">{conversation.name}</span>
        {unread ? (
          <span className="bg-accent text-accent-ink rounded-full px-1.5 text-xs font-semibold tabular-nums">
            {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
            <span className="sr-only"> unread</span>
          </span>
        ) : null}
      </Link>
    </li>
  );
}

function SectionHeading({ label, onAdd }: { label: string; onAdd: () => void }) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-muted font-sans text-sm font-medium">{label}</h2>
      <button
        type="button"
        onClick={onAdd}
        aria-label={`New ${label === "Channels" ? "channel" : "direct message"}`}
        className="text-muted hover:text-ink hover:bg-ink/6 focus-visible:outline-accent flex size-7 items-center justify-center rounded-md focus-visible:outline-2"
      >
        <Plus className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Channels and DMs for the sidebar, with unread counts. */
export function ConversationList({
  workspaceId,
  onNavigate,
}: {
  workspaceId: string;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const conversations = useConversations(workspaceId).data ?? [];
  const employees = useEmployees(workspaceId).data?.employees ?? [];
  const [dialog, setDialog] = useState<"channel" | "dm">();
  const channels = conversations.filter((c) => c.kind === "channel");
  const dms = conversations
    .filter((c) => c.kind === "dm")
    .sort((a, b) => (b.lastMessageAt ?? b.createdAt).localeCompare(a.lastMessageAt ?? a.createdAt));

  return (
    <div className="flex flex-col gap-4">
      <section>
        <SectionHeading label="Channels" onAdd={() => setDialog("channel")} />
        <ul className="mt-1 flex flex-col gap-0.5" aria-label="Channels">
          {channels.map((conversation) => (
            <Row
              key={conversation.id}
              conversation={conversation}
              employee={undefined}
              active={pathname === `/c/${conversation.id}`}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      </section>
      <section>
        <SectionHeading label="Direct messages" onAdd={() => setDialog("dm")} />
        <ul className="mt-1 flex flex-col gap-0.5" aria-label="Direct messages">
          {dms.map((conversation) => (
            <Row
              key={conversation.id}
              conversation={conversation}
              employee={employees.find((e) => e.id === conversation.employeeId)}
              active={pathname === `/c/${conversation.id}`}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      </section>
      {dialog === "channel" ? (
        <NewChannelDialog workspaceId={workspaceId} onClose={() => setDialog(undefined)} />
      ) : null}
      {dialog === "dm" ? (
        <NewDmDialog workspaceId={workspaceId} onClose={() => setDialog(undefined)} />
      ) : null}
    </div>
  );
}
