"use client";

import type { Party, PartyRef, TicketPriority } from "@hivemind/contracts";
import { cn } from "@/components/ui";
import { useEmployees, useMembers } from "@/lib/api-client/react";
import { EmployeeAvatar, initials } from "@/components/employees/employee-avatar";

/** A person's initials or an employee's coloured avatar. */
export function PartyAvatar({ party, size = "sm" }: { party: Party; size?: "sm" | "md" }) {
  if (party.type === "employee") {
    return <EmployeeAvatar name={party.name} color={party.avatarColor} size={size} />;
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "bg-ink/10 text-ink inline-flex shrink-0 items-center justify-center rounded-lg font-semibold",
        size === "sm" ? "size-7 text-xs" : "size-9 text-sm",
      )}
    >
      {initials(party.name)}
    </span>
  );
}

export interface OwnerOption {
  value: string;
  label: string;
  ref: PartyRef;
}

/** "employee:<id>" or "user:<id>", for select boxes; "" is nobody. */
export const ownerValue = (party: Pick<Party, "type" | "id"> | null) =>
  party ? `${party.type}:${party.id}` : "";

export function parseOwner(value: string): PartyRef | null {
  const [type, id] = value.split(":");
  return (type === "employee" || type === "user") && id ? { type, id } : null;
}

/** Everyone who can own a ticket: active employees, then the company's people. */
export function useOwnerOptions(workspaceId: string | undefined): {
  employees: OwnerOption[];
  people: OwnerOption[];
} {
  const employees = useEmployees(workspaceId);
  const members = useMembers(workspaceId);
  return {
    employees: (employees.data?.employees ?? [])
      .filter((employee) => employee.active)
      .map((employee) => ({
        value: `employee:${employee.id}`,
        label: `${employee.name} · ${employee.title}`,
        ref: { type: "employee" as const, id: employee.id },
      })),
    people: (members.data ?? []).map((member) => ({
      value: `user:${member.userId}`,
      label: member.name,
      ref: { type: "user" as const, id: member.userId },
    })),
  };
}

const selectClass =
  "border-line bg-surface text-ink h-11 rounded-lg border px-2.5 text-base focus:border-accent focus:outline-accent/25 focus:outline-2 sm:h-10 sm:text-sm";

/** A select box of owners, grouped into employees and people. */
export function OwnerSelect({
  workspaceId,
  value,
  onChange,
  id,
  className,
  emptyLabel = "Unassigned",
  extra,
}: {
  workspaceId: string;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  className?: string;
  emptyLabel?: string;
  /** Options shown after the empty one and before everyone, e.g. "Unassigned" in a filter. */
  extra?: { value: string; label: string }[];
}) {
  const { employees, people } = useOwnerOptions(workspaceId);
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cn(selectClass, className)}
    >
      <option value="">{emptyLabel}</option>
      {extra?.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
      {employees.length ? (
        <optgroup label="Employees">
          {employees.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </optgroup>
      ) : null}
      {people.length ? (
        <optgroup label="People">
          {people.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </optgroup>
      ) : null}
    </select>
  );
}

export { selectClass };

const PRIORITY_STYLES: Record<TicketPriority, string> = {
  low: "bg-ink/6 text-muted",
  medium: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  high: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  urgent: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
};

export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-md px-1.5 text-xs font-medium capitalize",
        PRIORITY_STYLES[priority],
      )}
    >
      {priority}
    </span>
  );
}

const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** "Dec 31", from an ISO date, without shifting it across time zones. */
export function formatDueDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return dateFormat.format(new Date(year!, month! - 1, day!));
}

/** Whether a due date is before today. */
export function isOverdue(date: string): boolean {
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  return date < iso;
}
