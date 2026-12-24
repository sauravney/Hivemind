"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useHireEmployee, useUpdateEmployee } from "@/lib/api-client/react";
import {
  AVATAR_COLORS,
  DEFAULT_EMPLOYEE_TOOLS,
  EMPLOYEE_TOOLS,
  createEmployeeRequestSchema,
  type Employee,
  type EmployeeTool,
} from "@hivemind/contracts";
import { Button, cn, Dialog, DialogClose, DialogContent, TextField } from "@/components/ui";
import { useId } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { FormError } from "@/components/form-error";
import { applyApiError } from "@/lib/form-errors";
import { AVATAR_SWATCHES } from "./employee-avatar";

type FormInput = z.input<typeof createEmployeeRequestSchema>;
type FormOutput = z.output<typeof createEmployeeRequestSchema>;

const FIELDS = ["name", "title", "department", "managerId", "persona", "playbook"] as const;

const TOOL_LABELS: Record<EmployeeTool, string> = {
  search_documents: "Search documents",
  list_documents: "List documents",
  create_document: "Create documents (asks first)",
  delete_document: "Delete documents (asks first)",
  calculator: "Calculator",
  current_time: "Current date and time",
  list_tickets: "List tickets",
  create_ticket: "Create tickets",
  update_ticket: "Update tickets",
  assign_ticket: "Assign tickets",
  comment_on_ticket: "Comment on tickets",
  search_docs: "Search docs",
  read_doc: "Read docs",
  create_doc: "Create docs (asks first)",
  edit_doc: "Edit docs (asks first)",
};

/** Everyone below `employeeId`, who can't become their manager. */
function below(employees: Employee[], employeeId: string): Set<string> {
  const found = new Set<string>([employeeId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const employee of employees) {
      if (employee.managerId && found.has(employee.managerId) && !found.has(employee.id)) {
        found.add(employee.id);
        grew = true;
      }
    }
  }
  return found;
}

const areaClass = (invalid: boolean) =>
  cn(
    "border-line bg-surface text-ink rounded-lg border px-3 py-2.5 text-sm leading-relaxed",
    "placeholder:text-muted/70 focus:border-accent focus:outline-accent/25 focus:outline-2",
    invalid && "border-danger focus:border-danger focus:outline-danger/25",
  );

/** Hires someone new, or edits an employee, in a dialog. */
export function EmployeeEditor({
  workspaceId,
  employees,
  employee,
  defaultManagerId = null,
  onClose,
}: {
  workspaceId: string;
  employees: Employee[];
  employee?: Employee;
  defaultManagerId?: string | null;
  onClose: () => void;
}) {
  const hire = useHireEmployee(workspaceId);
  const update = useUpdateEmployee(workspaceId);
  const ids = { manager: useId(), persona: useId(), playbook: useId() };
  const excluded = employee ? below(employees, employee.id) : new Set<string>();
  const managers = employees.filter((person) => person.active && !excluded.has(person.id));

  const {
    register,
    handleSubmit,
    setError,
    control,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(createEmployeeRequestSchema),
    defaultValues: employee
      ? {
          name: employee.name,
          title: employee.title,
          department: employee.department,
          managerId: employee.managerId,
          persona: employee.persona,
          playbook: employee.playbook,
          modelId: employee.modelId,
          tools: employee.tools,
          avatarColor: employee.avatarColor,
        }
      : {
          name: "",
          title: "",
          department: "",
          managerId: defaultManagerId,
          persona: "",
          playbook: "",
          modelId: null,
          tools: DEFAULT_EMPLOYEE_TOOLS,
          avatarColor: "green",
        },
  });
  const tools = useWatch({ control, name: "tools" }) ?? [];
  const color = useWatch({ control, name: "avatarColor" });

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (employee) await update.mutateAsync({ employeeId: employee.id, input: values });
      else await hire.mutateAsync(values);
      onClose();
    } catch (error) {
      applyApiError(error, setError, FIELDS);
    }
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={employee ? `Edit ${employee.name}` : "Hire an employee"}
        description="An AI employee works from their persona and playbook, and only uses the tools you allow."
        className="max-h-[calc(100dvh-2rem)] max-w-2xl overflow-y-auto"
      >
        <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-4" noValidate>
          <FormError message={errors.root?.server?.message} />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Name"
              hint="How people @mention them."
              placeholder="Rosa"
              autoComplete="off"
              error={errors.name?.message}
              {...register("name")}
            />
            <TextField
              label="Title"
              placeholder="Head of People"
              autoComplete="off"
              error={errors.title?.message}
              {...register("title")}
            />
            <TextField
              label="Department"
              placeholder="People"
              autoComplete="off"
              error={errors.department?.message}
              {...register("department")}
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor={ids.manager} className="text-sm font-medium">
                Reports to
              </label>
              <select
                id={ids.manager}
                className={areaClass(Boolean(errors.managerId))}
                {...register("managerId", { setValueAs: (value) => value || null })}
              >
                <option value="">Nobody (top of the chart)</option>
                {managers.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}, {person.title}
                  </option>
                ))}
              </select>
              {errors.managerId ? (
                <p className="text-danger text-sm">{errors.managerId.message}</p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.persona} className="text-sm font-medium">
              Persona
            </label>
            <p className="text-muted text-sm">How they think, talk, and make decisions.</p>
            <textarea
              id={ids.persona}
              rows={4}
              aria-invalid={errors.persona ? true : undefined}
              placeholder="You are warm, organised, and quick to spot talent…"
              className={areaClass(Boolean(errors.persona))}
              {...register("persona")}
            />
            {errors.persona ? (
              <p className="text-danger text-sm">{errors.persona.message}</p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.playbook} className="text-sm font-medium">
              Playbook
            </label>
            <p className="text-muted text-sm">How they do their job, step by step. Optional.</p>
            <textarea
              id={ids.playbook}
              rows={6}
              aria-invalid={errors.playbook ? true : undefined}
              placeholder={
                "1. Clarify the role and must-haves.\n2. Draft the job description.\n3. …"
              }
              className={cn(areaClass(Boolean(errors.playbook)), "font-mono")}
              {...register("playbook")}
            />
            {errors.playbook ? (
              <p className="text-danger text-sm">{errors.playbook.message}</p>
            ) : null}
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">Tools they may use</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {EMPLOYEE_TOOLS.map((tool) => (
                <label key={tool} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="accent-accent size-4"
                    checked={tools.includes(tool)}
                    onChange={(event) =>
                      setValue(
                        "tools",
                        event.target.checked
                          ? [...tools, tool]
                          : tools.filter((item) => item !== tool),
                        { shouldDirty: true },
                      )
                    }
                  />
                  {TOOL_LABELS[tool]}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">Colour</legend>
            <div className="flex flex-wrap gap-2">
              {AVATAR_COLORS.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-label={option}
                  aria-pressed={color === option}
                  onClick={() => setValue("avatarColor", option, { shouldDirty: true })}
                  className={cn(
                    "focus-visible:outline-accent size-8 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2",
                    AVATAR_SWATCHES[option],
                    color === option && "ring-ink ring-2 ring-offset-2",
                  )}
                />
              ))}
            </div>
          </fieldset>

          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" loading={isSubmitting}>
              {employee ? "Save changes" : "Hire"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
