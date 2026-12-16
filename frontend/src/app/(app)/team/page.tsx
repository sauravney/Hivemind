"use client";

import {
  useAddDefaultTeam,
  useEmployees,
  useOpenDm,
  useUpdateEmployee,
} from "@/lib/api-client/react";
import { useRouter } from "next/navigation";
import type { Employee } from "@hivemind/contracts";
import { Button, cn, Dialog, DialogClose, DialogContent, Spinner } from "@/components/ui";
import { Plus } from "lucide-react";
import { useState } from "react";
import { FormError } from "@/components/form-error";
import { EmployeeAvatar } from "@/components/employees/employee-avatar";
import { EmployeeEditor } from "@/components/employees/employee-editor";
import { EmployeeProfile } from "@/components/employees/employee-profile";
import { OrgChart } from "@/components/employees/org-chart";
import { useCurrentWorkspace } from "@/hooks/use-current-workspace";

type Editing = { employee?: Employee; managerId?: string | null };

export default function TeamPage() {
  const { current } = useCurrentWorkspace();
  const query = useEmployees(current?.id);
  const update = useUpdateEmployee(current?.id ?? "");
  const addDefault = useAddDefaultTeam(current?.id ?? "");
  const openDm = useOpenDm(current?.id ?? "");
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string>();
  const [editing, setEditing] = useState<Editing>();
  const [lettingGo, setLettingGo] = useState<Employee>();
  if (!current) return null;

  const employees = query.data?.employees ?? [];
  const canManage = query.data?.canManage ?? false;
  const active = employees.filter((employee) => employee.active);
  const former = employees.filter((employee) => !employee.active);
  const selected = employees.find((employee) => employee.id === selectedId);
  const select = (employee: Employee) => setSelectedId(employee.id);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-8 md:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Team</h1>
          <p className="text-muted mt-2 max-w-prose">
            The AI employees of {current.name}, by who reports to whom. Each one works from their
            persona and playbook, remembers their own work, and only uses the tools you allow.
          </p>
        </div>
        {canManage && active.length ? (
          <Button onClick={() => setEditing({})} className="gap-2">
            <Plus className="size-4" aria-hidden="true" />
            Hire
          </Button>
        ) : null}
      </div>

      {query.isPending ? (
        <div className="mt-10">
          <Spinner label="Loading the team" />
        </div>
      ) : query.isError ? (
        <p className="text-danger mt-10 text-sm">
          The team couldn&apos;t be loaded. Refresh to try again.
        </p>
      ) : active.length === 0 ? (
        <section className="border-line mt-10 rounded-2xl border border-dashed p-8 text-center">
          <h2 className="text-lg font-semibold">Nobody works here yet</h2>
          <p className="text-muted mx-auto mt-2 max-w-md text-sm">
            Start with a ready-made team: a CEO, a CTO, CMO, CFO, and COO, and a specialist under
            each. You can rename, move, or let anyone go later.
          </p>
          {canManage ? (
            <div className="mt-5 flex flex-col items-center gap-3">
              <FormError message={addDefault.error?.message} />
              <div className="flex flex-wrap justify-center gap-2">
                <Button loading={addDefault.isPending} onClick={() => addDefault.mutate()}>
                  Set up the default team
                </Button>
                <Button variant="secondary" onClick={() => setEditing({})}>
                  Hire someone yourself
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-muted mt-4 text-sm">Ask an owner or admin to set up the team.</p>
          )}
        </section>
      ) : (
        <div className="mt-10 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          <section aria-labelledby="org-chart">
            <h2 id="org-chart" className="sr-only">
              Org chart
            </h2>
            <OrgChart employees={employees} onSelect={select} selectedId={selectedId} />
            {former.length ? (
              <div className="mt-10">
                <h2 className="text-lg font-semibold">Former employees</h2>
                <ul className="mt-3 flex flex-wrap gap-2" aria-label="Former employees">
                  {former.map((employee) => (
                    <li key={employee.id}>
                      <button
                        type="button"
                        onClick={() => select(employee)}
                        className="border-line hover:border-accent focus-visible:outline-accent flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-sm focus-visible:outline-2"
                      >
                        <EmployeeAvatar
                          name={employee.name}
                          color={employee.avatarColor}
                          inactive
                          size="sm"
                        />
                        {employee.name}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
          <div className="lg:sticky lg:top-6">
            {selected ? (
              <EmployeeProfile
                employee={selected}
                employees={employees}
                canManage={canManage}
                onClose={() => setSelectedId(undefined)}
                onSelect={select}
                onEdit={() => setEditing({ employee: selected })}
                onHireReport={() => setEditing({ managerId: selected.id })}
                onLetGo={() => setLettingGo(selected)}
                onMessage={() =>
                  openDm.mutate(selected.id, { onSuccess: (dm) => router.push(`/c/${dm.id}`) })
                }
                onBringBack={() =>
                  update.mutate({ employeeId: selected.id, input: { active: true } })
                }
              />
            ) : (
              <p className="text-muted border-line rounded-2xl border border-dashed p-5 text-sm">
                Pick someone in the chart to see their profile.
              </p>
            )}
          </div>
        </div>
      )}

      {editing ? (
        <EmployeeEditor
          workspaceId={current.id}
          employees={employees}
          {...(editing.employee ? { employee: editing.employee } : {})}
          defaultManagerId={editing.managerId ?? null}
          onClose={() => setEditing(undefined)}
        />
      ) : null}
      {lettingGo ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setLettingGo(undefined);
              update.reset();
            }
          }}
        >
          <DialogContent
            title={`Let ${lettingGo.name} go?`}
            description="They stop working, and anyone who reported to them moves up to their manager. Their past work keeps their name, and you can bring them back."
          >
            <FormError message={update.error?.message} />
            <div className={cn("flex justify-end gap-2", update.error ? "mt-4" : "mt-6")}>
              <DialogClose asChild>
                <Button variant="ghost">Cancel</Button>
              </DialogClose>
              <Button
                variant="danger"
                loading={update.isPending}
                onClick={() =>
                  update.mutate(
                    { employeeId: lettingGo.id, input: { active: false } },
                    { onSuccess: () => setLettingGo(undefined) },
                  )
                }
              >
                Let go
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
