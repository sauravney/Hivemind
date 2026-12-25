"use client";

import {
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  TICKET_STATUS_LABELS,
  type TicketStatus,
  type TicketSummary,
} from "@hivemind/contracts";
import { cn } from "@/components/ui";
import { CalendarDays, GitBranch, MessageSquare, Plus } from "lucide-react";
import { useState, type DragEvent } from "react";
import { PartyAvatar, PriorityBadge, formatDueDate, isOverdue } from "./party";

const PRIORITY_RANK = Object.fromEntries(TICKET_PRIORITIES.map((p, i) => [p, -i]));
const DRAG_TYPE = "application/x-hivemind-ticket";

/** Most urgent first, then the oldest number, so the order is stable. */
const byPriority = (a: TicketSummary, b: TicketSummary) =>
  (PRIORITY_RANK[a.priority] ?? 0) - (PRIORITY_RANK[b.priority] ?? 0) || a.number - b.number;

function TicketCard({
  ticket,
  onOpen,
  onMove,
}: {
  ticket: TicketSummary;
  onOpen: () => void;
  onMove: (status: TicketStatus) => void;
}) {
  const index = TICKET_STATUSES.indexOf(ticket.status);
  return (
    <li
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, ticket.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      className="group border-line bg-surface hover:border-accent/50 relative rounded-xl border p-3 shadow-xs transition-colors"
    >
      <button
        type="button"
        onClick={onOpen}
        onKeyDown={(event) => {
          // Keyboard moves between columns: Alt + left or right arrow.
          if (!event.altKey) return;
          const next =
            event.key === "ArrowRight"
              ? TICKET_STATUSES[index + 1]
              : event.key === "ArrowLeft"
                ? TICKET_STATUSES[index - 1]
                : undefined;
          if (next) {
            event.preventDefault();
            onMove(next);
          }
        }}
        aria-label={`#${ticket.number} ${ticket.title}, ${ticket.priority} priority, ${ticket.owner ? `owned by ${ticket.owner.name}` : "unassigned"}. Alt and arrow keys move it.`}
        className="focus-visible:outline-accent absolute inset-0 rounded-xl focus-visible:outline-2"
      />
      <p className="text-muted text-xs font-medium">#{ticket.number}</p>
      <p className="mt-0.5 line-clamp-3 text-sm font-medium [overflow-wrap:anywhere]">
        {ticket.title}
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <PriorityBadge priority={ticket.priority} />
        {ticket.dueDate ? (
          <span
            className={cn(
              "inline-flex items-center gap-1 text-xs",
              ticket.status !== "done" && isOverdue(ticket.dueDate)
                ? "text-danger font-medium"
                : "text-muted",
            )}
          >
            <CalendarDays className="size-3" aria-hidden="true" />
            {formatDueDate(ticket.dueDate)}
          </span>
        ) : null}
        {ticket.commentCount ? (
          <span className="text-muted inline-flex items-center gap-1 text-xs">
            <MessageSquare className="size-3" aria-hidden="true" />
            {ticket.commentCount}
          </span>
        ) : null}
        {ticket.childCount ? (
          <span className="text-muted inline-flex items-center gap-1 text-xs">
            <GitBranch className="size-3" aria-hidden="true" />
            {ticket.childCount}
          </span>
        ) : null}
        <span className="ml-auto">
          {ticket.owner ? (
            <span title={ticket.owner.name}>
              <PartyAvatar party={ticket.owner} />
            </span>
          ) : (
            <span className="text-muted text-xs">Unassigned</span>
          )}
        </span>
      </div>
    </li>
  );
}

/**
 * The board: one column per status. Drag a card to another column (or focus
 * it and press Alt with an arrow key) to move it.
 */
export function TicketBoard({
  tickets,
  onOpen,
  onMove,
  onAdd,
}: {
  tickets: TicketSummary[];
  onOpen: (ticket: TicketSummary) => void;
  onMove: (ticket: TicketSummary, status: TicketStatus) => void;
  onAdd: (status: TicketStatus) => void;
}) {
  const [over, setOver] = useState<TicketStatus>();

  const drop = (status: TicketStatus) => (event: DragEvent) => {
    event.preventDefault();
    setOver(undefined);
    const ticket = tickets.find((item) => item.id === event.dataTransfer.getData(DRAG_TYPE));
    if (ticket && ticket.status !== status) onMove(ticket, status);
  };

  return (
    <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-4 sm:-mx-8 sm:px-8">
      {TICKET_STATUSES.map((status) => {
        const column = tickets.filter((ticket) => ticket.status === status).sort(byPriority);
        return (
          <section
            key={status}
            aria-label={TICKET_STATUS_LABELS[status]}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              setOver(status);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setOver(undefined);
              }
            }}
            onDrop={drop(status)}
            className={cn(
              "bg-paper flex w-72 shrink-0 snap-start flex-col rounded-2xl p-2 transition-colors",
              over === status && "bg-accent/8 outline-accent/40 outline-2 outline-dashed",
            )}
          >
            <header className="flex items-center gap-2 px-1.5 py-1">
              <h2 className="text-sm font-semibold">{TICKET_STATUS_LABELS[status]}</h2>
              <span className="text-muted text-sm">{column.length}</span>
              <button
                type="button"
                onClick={() => onAdd(status)}
                aria-label={`New ticket in ${TICKET_STATUS_LABELS[status]}`}
                className="text-muted hover:text-ink hover:bg-ink/6 focus-visible:outline-accent ml-auto flex size-8 items-center justify-center rounded-lg focus-visible:outline-2"
              >
                <Plus className="size-4" aria-hidden="true" />
              </button>
            </header>
            <ul className="mt-1 flex min-h-24 flex-col gap-2">
              {column.map((ticket) => (
                <TicketCard
                  key={ticket.id}
                  ticket={ticket}
                  onOpen={() => onOpen(ticket)}
                  onMove={(next) => onMove(ticket, next)}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
