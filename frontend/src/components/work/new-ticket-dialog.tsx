"use client";

import {
  TICKET_PRIORITIES,
  TICKET_STATUS_LABELS,
  type Ticket,
  type TicketPriority,
  type TicketStatus,
} from "@hivemind/contracts";
import { Button, cn, Dialog, DialogClose, DialogContent, TextField } from "@/components/ui";
import { useId, useState } from "react";
import { FormError } from "@/components/form-error";
import { useCreateTicket } from "@/lib/api-client/react";
import { OwnerSelect, parseOwner, selectClass } from "./party";

/** Opens a ticket in a given column, with an owner and priority. */
export function NewTicketDialog({
  workspaceId,
  status,
  onCreated,
  onClose,
}: {
  workspaceId: string;
  status: TicketStatus;
  onCreated: (ticket: Ticket) => void;
  onClose: () => void;
}) {
  const create = useCreateTicket(workspaceId);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TicketPriority>("medium");
  const [owner, setOwner] = useState("");
  const id = useId();

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent title="New ticket" description={`In ${TICKET_STATUS_LABELS[status]}.`}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate(
              { title, description, priority, status, owner: parseOwner(owner) },
              { onSuccess: onCreated },
            );
          }}
        >
          <TextField
            label="Title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
            required
            autoFocus
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-description`} className="text-sm font-medium">
              Description <span className="text-muted font-normal">(optional)</span>
            </label>
            <textarea
              id={`${id}-description`}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={4}
              maxLength={20_000}
              placeholder="What does done look like?"
              className="border-line bg-surface focus:border-accent focus:outline-accent/25 rounded-lg border px-3 py-2 text-base focus:outline-2 sm:text-sm"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-owner`} className="text-sm font-medium">
                Owner
              </label>
              <OwnerSelect
                id={`${id}-owner`}
                workspaceId={workspaceId}
                value={owner}
                onChange={setOwner}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-priority`} className="text-sm font-medium">
                Priority
              </label>
              <select
                id={`${id}-priority`}
                value={priority}
                onChange={(event) => setPriority(event.target.value as TicketPriority)}
                className={cn(selectClass)}
              >
                {TICKET_PRIORITIES.map((value) => (
                  <option key={value} value={value}>
                    {value.charAt(0).toUpperCase() + value.slice(1)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <FormError message={create.error?.message} />
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button type="submit" loading={create.isPending} disabled={!title.trim()}>
              Create ticket
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
