"use client";

import type { Employee } from "@hivemind/contracts";
import { cn } from "@/components/ui";
import { EmployeeAvatar } from "./employee-avatar";

/** Active employees grouped by manager, for drawing the tree. */
export function reportsByManager(employees: Employee[]): Map<string | null, Employee[]> {
  const active = employees.filter((employee) => employee.active);
  const ids = new Set(active.map((employee) => employee.id));
  const map = new Map<string | null, Employee[]>();
  for (const employee of active) {
    // Someone whose manager is missing shows at the top rather than vanishing.
    const key = employee.managerId && ids.has(employee.managerId) ? employee.managerId : null;
    map.set(key, [...(map.get(key) ?? []), employee]);
  }
  return map;
}

function Node({
  employee,
  reports,
  onSelect,
  selectedId,
}: {
  employee: Employee;
  reports: Map<string | null, Employee[]>;
  onSelect: (employee: Employee) => void;
  selectedId: string | undefined;
}) {
  const children = reports.get(employee.id) ?? [];
  return (
    <li className="relative">
      <button
        type="button"
        onClick={() => onSelect(employee)}
        aria-current={selectedId === employee.id ? "true" : undefined}
        className={cn(
          "border-line bg-surface hover:border-accent focus-visible:outline-accent flex w-full max-w-sm items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 motion-reduce:transition-none",
          selectedId === employee.id && "border-accent ring-accent/20 ring-2",
        )}
      >
        <EmployeeAvatar name={employee.name} color={employee.avatarColor} />
        <span className="min-w-0">
          <span className="block truncate font-medium">{employee.name}</span>
          <span className="text-muted block truncate text-sm">{employee.title}</span>
        </span>
        {children.length ? (
          <span className="text-muted ml-auto shrink-0 text-xs">
            {children.length} {children.length === 1 ? "report" : "reports"}
          </span>
        ) : null}
      </button>
      {children.length ? (
        <ul
          className="border-line mt-2 ml-4 flex flex-col gap-2 border-l pl-4 sm:ml-6 sm:pl-6"
          aria-label={`${employee.name}'s team`}
        >
          {children.map((child) => (
            <Node
              key={child.id}
              employee={child}
              reports={reports}
              onSelect={onSelect}
              selectedId={selectedId}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** The company's reporting lines as a tree. Click someone to open their profile. */
export function OrgChart({
  employees,
  onSelect,
  selectedId,
}: {
  employees: Employee[];
  onSelect: (employee: Employee) => void;
  selectedId?: string;
}) {
  const reports = reportsByManager(employees);
  const top = reports.get(null) ?? [];
  return (
    <ul className="flex flex-col gap-2" aria-label="Org chart">
      {top.map((employee) => (
        <Node
          key={employee.id}
          employee={employee}
          reports={reports}
          onSelect={onSelect}
          selectedId={selectedId}
        />
      ))}
    </ul>
  );
}
