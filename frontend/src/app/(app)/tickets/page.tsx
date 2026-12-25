"use client";

import {
  TICKET_PRIORITIES,
  TICKET_STATUS_LABELS,
  type TicketPriority,
  type TicketStatus,
  type TicketSummary,
} from "@hivemind/contracts";
import { Button, cn, Spinner } from "@/components/ui";
import { Plus, Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useId, useState } from "react";
import { useTickets, useUpdateTicket } from "@/lib/api-client/react";
import { useToasts } from "@/lib/toast-store";
import { useCurrentWorkspace } from "@/hooks/use-current-workspace";
import { NewTicketDialog } from "@/components/work/new-ticket-dialog";
import { OwnerSelect, selectClass } from "@/components/work/party";
import { TicketBoard } from "@/components/work/ticket-board";
import { TicketPanel } from "@/components/work/ticket-panel";

function matches(
  ticket: TicketSummary,
  filters: { query: string; owner: string; priority: string },
): boolean {
  if (filters.query && !ticket.title.toLowerCase().includes(filters.query.toLowerCase())) {
    return false;
  }
  if (filters.priority && ticket.priority !== filters.priority) return false;
  if (filters.owner === "unassigned") return !ticket.owner;
  if (filters.owner) return `${ticket.owner?.type}:${ticket.owner?.id}` === filters.owner;
  return true;
}

function TicketsBoardPage() {
  const { current } = useCurrentWorkspace();
  const tickets = useTickets(current?.id);
  const update = useUpdateTicket(current?.id ?? "");
  const showToast = useToasts((state) => state.show);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [adding, setAdding] = useState<TicketStatus>();
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState("");
  const [priority, setPriority] = useState<TicketPriority | "">("");
  const id = useId();
  if (!current) return null;

  const all = tickets.data ?? [];
  const shown = all.filter((ticket) => matches(ticket, { query, owner, priority }));
  // ?ticket=12 opens #12, so messages and links can point at a ticket.
  const openNumber = Number(params.get("ticket"));
  const open = openNumber ? all.find((ticket) => ticket.number === openNumber) : undefined;
  const setOpen = (ticket?: { number: number }) =>
    router.replace(ticket ? `${pathname}?ticket=${ticket.number}` : pathname, { scroll: false });
  const filtered = Boolean(query || owner || priority);

  return (
    <div className="mx-auto w-full max-w-[90rem] px-4 py-8 sm:px-8 md:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Tickets</h1>
          <p className="text-muted mt-2 max-w-prose">
            The work at {current.name}. Ask an employee in chat to open or pick up a ticket, or
            create one yourself. Drag cards between columns to move them.
          </p>
        </div>
        <Button onClick={() => setAdding("todo")} className="gap-2">
          <Plus className="size-4" aria-hidden="true" />
          New ticket
        </Button>
      </div>

      <div className="mt-8 flex flex-wrap items-end gap-3" role="search">
        <div className="relative min-w-56 flex-1 sm:max-w-xs">
          <label htmlFor={`${id}-query`} className="sr-only">
            Search tickets
          </label>
          <Search
            className="text-muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            id={`${id}-query`}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search tickets"
            className={cn(selectClass, "w-full pl-9")}
          />
        </div>
        <div>
          <label htmlFor={`${id}-owner`} className="sr-only">
            Owner
          </label>
          <OwnerSelect
            id={`${id}-owner`}
            workspaceId={current.id}
            value={owner}
            onChange={setOwner}
            emptyLabel="Anyone"
            extra={[{ value: "unassigned", label: "Unassigned" }]}
          />
        </div>
        <div>
          <label htmlFor={`${id}-priority`} className="sr-only">
            Priority
          </label>
          <select
            id={`${id}-priority`}
            value={priority}
            onChange={(event) => setPriority(event.target.value as TicketPriority | "")}
            className={selectClass}
          >
            <option value="">Any priority</option>
            {TICKET_PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {value.charAt(0).toUpperCase() + value.slice(1)}
              </option>
            ))}
          </select>
        </div>
        {filtered ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQuery("");
              setOwner("");
              setPriority("");
            }}
          >
            Clear filters
          </Button>
        ) : null}
      </div>

      <div className="mt-6">
        {tickets.isPending ? (
          <Spinner label="Loading tickets" />
        ) : tickets.isError ? (
          <p className="text-danger text-sm">
            Tickets couldn&apos;t be loaded. Refresh to try again.
          </p>
        ) : all.length === 0 ? (
          <section className="border-line rounded-2xl border border-dashed p-8 text-center">
            <h2 className="text-lg font-semibold">No tickets yet</h2>
            <p className="text-muted mx-auto mt-2 max-w-md text-sm">
              Try asking your CEO in a DM to plan something, like “Plan our product launch and
              open tickets for it.” Their tickets show up here as they create them.
            </p>
          </section>
        ) : (
          <>
            {filtered ? (
              <p className="text-muted mb-3 text-sm" role="status">
                Showing {shown.length} of {all.length} tickets
              </p>
            ) : null}
            <TicketBoard
              tickets={shown}
              onOpen={setOpen}
              onAdd={setAdding}
              onMove={(ticket, status) =>
                update.mutate(
                  { ticketId: ticket.id, input: { status } },
                  {
                    onError: (error) => showToast(error.message, "error"),
                    onSuccess: () =>
                      showToast(`Moved #${ticket.number} to ${TICKET_STATUS_LABELS[status]}`),
                  },
                )
              }
            />
          </>
        )}
      </div>

      {adding ? (
        <NewTicketDialog
          workspaceId={current.id}
          status={adding}
          onClose={() => setAdding(undefined)}
          onCreated={(ticket) => {
            setAdding(undefined);
            setOpen(ticket);
          }}
        />
      ) : null}
      {open ? (
        <TicketPanel
          key={open.id}
          workspaceId={current.id}
          ticketId={open.id}
          tickets={all}
          onOpen={setOpen}
          onClose={() => setOpen()}
        />
      ) : openNumber && tickets.isSuccess ? (
        <p className="sr-only" role="status">
          Ticket #{openNumber} wasn&apos;t found.
        </p>
      ) : null}
    </div>
  );
}

export default function TicketsPage() {
  return (
    <Suspense fallback={<Spinner label="Loading tickets" />}>
      <TicketsBoardPage />
    </Suspense>
  );
}
