"use client";

import type { Employee } from "@hivemind/contracts";
import { Button } from "@/components/ui";
import { MessageSquare, Pencil, UserMinus, UserPlus, X } from "lucide-react";
import { EmployeeAvatar } from "./employee-avatar";

const TOOL_NAMES: Record<string, string> = {
  search_documents: "Search documents",
  list_documents: "List documents",
  create_document: "Create documents",
  delete_document: "Delete documents",
  calculator: "Calculator",
  current_time: "Date and time",
  list_tickets: "List tickets",
  create_ticket: "Create tickets",
  update_ticket: "Update tickets",
  assign_ticket: "Assign tickets",
  comment_on_ticket: "Comment on tickets",
  search_docs: "Search docs",
  read_doc: "Read docs",
  create_doc: "Create docs",
  edit_doc: "Edit docs",
};

/** One employee's details, with the actions owners and admins can take. */
export function EmployeeProfile({
  employee,
  employees,
  canManage,
  onClose,
  onSelect,
  onEdit,
  onHireReport,
  onLetGo,
  onBringBack,
  onMessage,
}: {
  employee: Employee;
  employees: Employee[];
  canManage: boolean;
  onClose: () => void;
  onSelect: (employee: Employee) => void;
  onEdit: () => void;
  onHireReport: () => void;
  onLetGo: () => void;
  onBringBack: () => void;
  onMessage?: () => void;
}) {
  const manager = employees.find((person) => person.id === employee.managerId);
  const reports = employees.filter((person) => person.active && person.managerId === employee.id);

  return (
    <aside
      aria-label={`${employee.name}'s profile`}
      className="border-line bg-surface rounded-2xl border p-5"
    >
      <div className="flex items-start gap-4">
        <EmployeeAvatar
          name={employee.name}
          color={employee.avatarColor}
          inactive={!employee.active}
          size="lg"
        />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-semibold">{employee.name}</h2>
          <p className="text-muted truncate">{employee.title}</p>
          <p className="text-muted text-sm">
            {employee.department}
            {employee.active ? "" : " · Let go"}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close profile"
          className="text-muted hover:text-ink hover:bg-ink/6 focus-visible:outline-accent flex size-9 items-center justify-center rounded-lg focus-visible:outline-2"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      {employee.active && onMessage ? (
        <div className="mt-4">
          <Button size="sm" className="gap-1.5" onClick={onMessage}>
            <MessageSquare className="size-3.5" aria-hidden="true" />
            Message {employee.name}
          </Button>
        </div>
      ) : null}
      {canManage ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {employee.active ? (
            <>
              <Button variant="secondary" size="sm" className="gap-1.5" onClick={onEdit}>
                <Pencil className="size-3.5" aria-hidden="true" />
                Edit
              </Button>
              <Button variant="secondary" size="sm" className="gap-1.5" onClick={onHireReport}>
                <UserPlus className="size-3.5" aria-hidden="true" />
                Hire a report
              </Button>
              <Button variant="ghost" size="sm" className="text-danger gap-1.5" onClick={onLetGo}>
                <UserMinus className="size-3.5" aria-hidden="true" />
                Let go
              </Button>
            </>
          ) : (
            <Button variant="secondary" size="sm" onClick={onBringBack}>
              Bring back
            </Button>
          )}
        </div>
      ) : null}

      <dl className="mt-5 flex flex-col gap-4 text-sm">
        <div>
          <dt className="text-muted font-medium">Reports to</dt>
          <dd className="mt-1">
            {manager ? (
              <button
                type="button"
                onClick={() => onSelect(manager)}
                className="text-accent focus-visible:outline-accent rounded hover:underline focus-visible:outline-2"
              >
                {manager.name}, {manager.title}
              </button>
            ) : (
              "Nobody. They lead the company."
            )}
          </dd>
        </div>
        {reports.length ? (
          <div>
            <dt className="text-muted font-medium">Direct reports</dt>
            <dd className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              {reports.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => onSelect(person)}
                  className="text-accent focus-visible:outline-accent rounded hover:underline focus-visible:outline-2"
                >
                  {person.name}
                </button>
              ))}
            </dd>
          </div>
        ) : null}
        <div>
          <dt className="text-muted font-medium">Persona</dt>
          <dd className="mt-1 leading-relaxed">{employee.persona}</dd>
        </div>
        {employee.playbook ? (
          <div>
            <dt className="text-muted font-medium">Playbook</dt>
            <dd className="bg-paper mt-1 rounded-lg p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
              {employee.playbook}
            </dd>
          </div>
        ) : null}
        <div>
          <dt className="text-muted font-medium">Tools</dt>
          <dd className="mt-1">
            {employee.tools.length
              ? employee.tools.map((tool) => TOOL_NAMES[tool] ?? tool).join(", ")
              : "None. They advise without using tools."}
          </dd>
        </div>
      </dl>
    </aside>
  );
}
