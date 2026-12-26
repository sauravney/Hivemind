"use client";

import {
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  TICKET_STATUS_LABELS,
  type Ticket,
  type TicketEvent,
  type TicketPriority,
  type TicketStatus,
  type TicketSummary,
  type UpdateTicketRequest,
} from "@hivemind/contracts";
import { Button, cn, Dialog, DialogClose, DialogContent, Modal, Spinner } from "@/components/ui";
import { MessageSquare, Trash2 } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { FormError } from "@/components/form-error";
import { Markdown } from "@/components/chat/markdown";
import { formatTime } from "@/components/conversations/message-item";
import {
  useCommentOnTicket,
  useDeleteTicket,
  useTicket,
  useUpdateTicket,
} from "@/lib/api-client/react";
import { OwnerSelect, PartyAvatar, ownerValue, parseOwner, selectClass } from "./party";

const textareaClass =
  "border-line bg-surface text-ink w-full rounded-lg border px-3 py-2 text-base leading-relaxed focus:border-accent focus:outline-accent/25 focus:outline-2 sm:text-sm";

function describeEvent(event: TicketEvent): string {
  switch (event.kind) {
    case "created":
      return "created the ticket";
    case "title":
      return `renamed it to “${event.to}”`;
    case "description":
      return "edited the description";
    case "status":
      return `moved it from ${event.from} to ${event.to}`;
    case "priority":
      return `changed priority from ${event.from} to ${event.to}`;
    case "owner":
      return event.to ? `assigned it to ${event.to}` : `unassigned ${event.from ?? "it"}`;
    case "parent":
      return event.to ? `put it under ${event.to}` : "made it a top-level ticket";
    case "due_date":
      return event.to ? `set the due date to ${event.to}` : "cleared the due date";
  }
}

/** The title, editable in place: saved on Enter or when focus leaves. */
function TitleField({ ticket, onSave }: { ticket: Ticket; onSave: (title: string) => void }) {
  // Keyed by the saved title, so a change from elsewhere resets the field.
  const [title, setTitle] = useState(ticket.title);
  const save = () => {
    const trimmed = title.trim();
    if (trimmed && trimmed !== ticket.title) onSave(trimmed);
    else setTitle(ticket.title);
  };
  return (
    <input
      aria-label="Title"
      value={title}
      maxLength={200}
      onChange={(event) => setTitle(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") setTitle(ticket.title);
      }}
      className="font-display hover:bg-ink/4 focus:bg-surface focus:outline-accent/25 -mx-2 w-full rounded-lg px-2 py-1 text-2xl font-semibold focus:outline-2"
    />
  );
}

function Description({
  ticket,
  saving,
  onSave,
}: {
  ticket: Ticket;
  saving: boolean;
  onSave: (description: string) => Promise<unknown>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(ticket.description);
  const id = useId();
  if (editing) {
    return (
      <div className="flex flex-col gap-2">
        <label htmlFor={id} className="sr-only">
          Description
        </label>
        <textarea
          id={id}
          value={draft}
          rows={8}
          maxLength={20_000}
          autoFocus
          onChange={(event) => setDraft(event.target.value)}
          className={textareaClass}
          placeholder="What needs doing, and what does done look like? Markdown works."
        />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            loading={saving}
            onClick={() => onSave(draft).then(() => setEditing(false))}
          >
            Save
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div>
      {ticket.description ? (
        <Markdown text={ticket.description} />
      ) : (
        <p className="text-muted text-sm">No description yet.</p>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="mt-1 -ml-3"
        onClick={() => {
          setDraft(ticket.description);
          setEditing(true);
        }}
      >
        {ticket.description ? "Edit description" : "Add a description"}
      </Button>
    </div>
  );
}

function CommentBox({ workspaceId, ticketId }: { workspaceId: string; ticketId: string }) {
  const comment = useCommentOnTicket(workspaceId, ticketId);
  const [body, setBody] = useState("");
  const id = useId();
  const send = () => {
    if (!body.trim()) return;
    comment.mutate(body.trim(), { onSuccess: () => setBody("") });
  };
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="sr-only">
        Add a comment
      </label>
      <textarea
        id={id}
        value={body}
        rows={3}
        maxLength={10_000}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) send();
        }}
        placeholder="Add a comment…"
        className={textareaClass}
      />
      <FormError message={comment.error?.message} />
      <div className="flex justify-end">
        <Button size="sm" loading={comment.isPending} disabled={!body.trim()} onClick={send}>
          Comment
        </Button>
      </div>
    </div>
  );
}

/**
 * One ticket, in a modal over the board: every field editable in place,
 * sub-tickets, the conversation it came from, comments, and the activity log.
 */
export function TicketPanel({
  workspaceId,
  ticketId,
  tickets,
  onOpen,
  onClose,
}: {
  workspaceId: string;
  ticketId: string;
  /** Every ticket, to pick a parent from. */
  tickets: TicketSummary[];
  onOpen: (ticket: { number: number }) => void;
  onClose: () => void;
}) {
  const query = useTicket(workspaceId, ticketId);
  const update = useUpdateTicket(workspaceId);
  const remove = useDeleteTicket(workspaceId);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fieldId = useId();
  const ticket = query.data;

  const save = (input: UpdateTicketRequest) =>
    update.mutateAsync({ ticketId, input }).catch(() => undefined);

  // A ticket can't sit under itself or anything below it.
  const below = new Set<string>([ticketId]);
  for (let grew = true; grew;) {
    grew = false;
    for (const item of tickets) {
      if (item.parentId && below.has(item.parentId) && !below.has(item.id)) {
        below.add(item.id);
        grew = true;
      }
    }
  }
  const parents = tickets.filter((item) => !below.has(item.id)).sort((a, b) => a.number - b.number);

  return (
    <Modal
      label={ticket ? `Ticket #${ticket.number}` : "Ticket"}
      onClose={onClose}
      className="sm:max-w-3xl"
    >
      {query.isPending ? (
        <Spinner label="Loading the ticket" />
      ) : !ticket ? (
        <p className="text-danger text-sm">This ticket couldn&apos;t be loaded. It may be gone.</p>
      ) : (
        <div className="flex flex-col gap-6">
          <div>
            <p className="text-muted text-sm font-medium">
              #{ticket.number}
              {ticket.reporter ? ` · opened by ${ticket.reporter.name}` : ""}
              {` · ${formatTime(ticket.createdAt)}`}
            </p>
            <TitleField
              key={ticket.title}
              ticket={ticket}
              onSave={(title) => void save({ title })}
            />
            {ticket.conversationId ? (
              <Link
                href={`/c/${ticket.conversationId}`}
                className="text-accent mt-1 inline-flex items-center gap-1.5 text-sm font-medium hover:underline"
              >
                <MessageSquare className="size-3.5" aria-hidden="true" />
                Open the conversation it came from
              </Link>
            ) : null}
          </div>

          <FormError message={update.error?.message} />

          <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <dt>
                <label htmlFor={`${fieldId}-status`} className="text-sm font-medium">
                  Status
                </label>
              </dt>
              <dd>
                <select
                  id={`${fieldId}-status`}
                  value={ticket.status}
                  onChange={(event) => void save({ status: event.target.value as TicketStatus })}
                  className={cn(selectClass, "w-full")}
                >
                  {TICKET_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {TICKET_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt>
                <label htmlFor={`${fieldId}-priority`} className="text-sm font-medium">
                  Priority
                </label>
              </dt>
              <dd>
                <select
                  id={`${fieldId}-priority`}
                  value={ticket.priority}
                  onChange={(event) =>
                    void save({ priority: event.target.value as TicketPriority })
                  }
                  className={cn(selectClass, "w-full capitalize")}
                >
                  {TICKET_PRIORITIES.map((priority) => (
                    <option key={priority} value={priority}>
                      {priority.charAt(0).toUpperCase() + priority.slice(1)}
                    </option>
                  ))}
                </select>
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt>
                <label htmlFor={`${fieldId}-owner`} className="text-sm font-medium">
                  Owner
                </label>
              </dt>
              <dd className="flex items-center gap-2">
                {ticket.owner ? <PartyAvatar party={ticket.owner} /> : null}
                <OwnerSelect
                  id={`${fieldId}-owner`}
                  workspaceId={workspaceId}
                  value={ownerValue(ticket.owner)}
                  onChange={(value) => void save({ owner: parseOwner(value) })}
                  className="w-full min-w-0"
                />
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt>
                <label htmlFor={`${fieldId}-due`} className="text-sm font-medium">
                  Due date
                </label>
              </dt>
              <dd>
                <input
                  id={`${fieldId}-due`}
                  type="date"
                  value={ticket.dueDate ?? ""}
                  onChange={(event) => void save({ dueDate: event.target.value || null })}
                  className={cn(selectClass, "w-full")}
                />
              </dd>
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <dt>
                <label htmlFor={`${fieldId}-parent`} className="text-sm font-medium">
                  Parent ticket
                </label>
              </dt>
              <dd>
                <select
                  id={`${fieldId}-parent`}
                  value={ticket.parentId ?? ""}
                  onChange={(event) => void save({ parentId: event.target.value || null })}
                  className={cn(selectClass, "w-full")}
                >
                  <option value="">None</option>
                  {parents.map((item) => (
                    <option key={item.id} value={item.id}>
                      #{item.number} {item.title}
                    </option>
                  ))}
                </select>
              </dd>
            </div>
          </dl>

          <section aria-labelledby={`${fieldId}-description`}>
            <h3 id={`${fieldId}-description`} className="mb-2 font-semibold">
              Description
            </h3>
            <Description
              key={ticket.id}
              ticket={ticket}
              saving={update.isPending}
              onSave={(description) => save({ description })}
            />
          </section>

          {ticket.children.length ? (
            <section aria-labelledby={`${fieldId}-children`}>
              <h3 id={`${fieldId}-children`} className="mb-2 font-semibold">
                Sub-tickets
              </h3>
              <ul className="flex flex-col gap-1">
                {ticket.children.map((child) => (
                  <li key={child.id}>
                    <button
                      type="button"
                      onClick={() => onOpen(child)}
                      className="hover:bg-ink/4 focus-visible:outline-accent flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm focus-visible:outline-2"
                    >
                      <span className="text-muted font-medium">#{child.number}</span>
                      <span className="min-w-0 flex-1 truncate">{child.title}</span>
                      <span className="text-muted text-xs">
                        {TICKET_STATUS_LABELS[child.status]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby={`${fieldId}-comments`}>
            <h3 id={`${fieldId}-comments`} className="mb-2 font-semibold">
              Comments{ticket.comments.length ? ` (${ticket.comments.length})` : ""}
            </h3>
            {ticket.comments.length ? (
              <ol className="mb-4 flex flex-col gap-3">
                {ticket.comments.map((comment) => (
                  <li key={comment.id} className="flex gap-3">
                    <PartyAvatar party={comment.author} />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                        <span className="font-semibold">{comment.author.name}</span>
                        <time className="text-muted text-xs" dateTime={comment.createdAt}>
                          {formatTime(comment.createdAt)}
                        </time>
                      </p>
                      <Markdown text={comment.body} />
                    </div>
                  </li>
                ))}
              </ol>
            ) : null}
            <CommentBox workspaceId={workspaceId} ticketId={ticket.id} />
          </section>

          <section aria-labelledby={`${fieldId}-activity`}>
            <h3 id={`${fieldId}-activity`} className="mb-2 font-semibold">
              Activity
            </h3>
            <ol className="border-line flex flex-col gap-2 border-l pl-4">
              {ticket.events.map((event) => (
                <li key={event.id} className="text-sm">
                  <span className="font-medium">{event.actor?.name ?? "Someone"}</span>{" "}
                  <span className="text-muted">{describeEvent(event)}</span>{" "}
                  <time className="text-muted text-xs" dateTime={event.createdAt}>
                    · {formatTime(event.createdAt)}
                  </time>
                </li>
              ))}
            </ol>
          </section>

          {ticket.canDelete ? (
            <div className="border-line flex justify-end border-t pt-4">
              <Button
                variant="ghost"
                size="sm"
                className="text-danger gap-1.5"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                Delete ticket
              </Button>
            </div>
          ) : null}

          <Dialog
            open={confirmDelete}
            onOpenChange={(open) => {
              setConfirmDelete(open);
              if (!open) remove.reset();
            }}
          >
            <DialogContent
              title={`Delete #${ticket.number}?`}
              description="Its comments and history go too. Sub-tickets stay, without a parent. This can't be undone."
            >
              <FormError message={remove.error?.message} />
              <div className="mt-6 flex justify-end gap-2">
                <DialogClose asChild>
                  <Button variant="ghost">Cancel</Button>
                </DialogClose>
                <Button
                  variant="danger"
                  loading={remove.isPending}
                  onClick={() => remove.mutate(ticket.id, { onSuccess: onClose })}
                >
                  Delete
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      )}
    </Modal>
  );
}
