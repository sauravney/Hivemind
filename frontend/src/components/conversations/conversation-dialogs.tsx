"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { createChannelRequestSchema, type Employee } from "@hivemind/contracts";
import { useCreateChannel, useEmployees, useOpenDm } from "@/lib/api-client/react";
import { Button, Dialog, DialogClose, DialogContent, TextField } from "@/components/ui";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { FormError } from "@/components/form-error";
import { applyApiError } from "@/lib/form-errors";
import { EmployeeAvatar } from "@/components/employees/employee-avatar";

type ChannelInput = z.input<typeof createChannelRequestSchema>;
type ChannelOutput = z.output<typeof createChannelRequestSchema>;

/** Creates a channel and opens it. */
export function NewChannelDialog({
  workspaceId,
  onClose,
}: {
  workspaceId: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const create = useCreateChannel(workspaceId);
  const employees = useEmployees(workspaceId).data?.employees.filter((e) => e.active) ?? [];
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<ChannelInput, unknown, ChannelOutput>({
    resolver: zodResolver(createChannelRequestSchema),
    defaultValues: { name: "", topic: "", isPrivate: false, employeeIds: [] },
  });
  const chosen = useWatch({ control, name: "employeeIds" }) ?? [];

  const onSubmit = handleSubmit(async (values) => {
    try {
      const channel = await create.mutateAsync(values);
      onClose();
      router.push(`/c/${channel.id}`);
    } catch (error) {
      applyApiError(error, setError, ["name", "topic"] as const);
    }
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title="New channel"
        description="A place to work on one topic. @mention any employee to bring them in."
        className="max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto"
      >
        <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-4" noValidate>
          <FormError message={errors.root?.server?.message} />
          <TextField
            label="Name"
            placeholder="launch-plans"
            autoComplete="off"
            error={errors.name?.message}
            {...register("name")}
          />
          <TextField
            label="Topic"
            hint="Optional. What the channel is for."
            placeholder="Planning the Q3 launch"
            autoComplete="off"
            error={errors.topic?.message}
            {...register("topic")}
          />
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="accent-accent mt-0.5 size-4"
              {...register("isPrivate")}
            />
            <span>
              <span className="font-medium">Private</span>
              <span className="text-muted block">Only people you add can see it.</span>
            </span>
          </label>
          {employees.length ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-medium">Employees to add</legend>
              <div className="grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-2">
                {employees.map((employee) => (
                  <label key={employee.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="accent-accent size-4"
                      checked={chosen.includes(employee.id)}
                      onChange={(event) =>
                        setValue(
                          "employeeIds",
                          event.target.checked
                            ? [...chosen, employee.id]
                            : chosen.filter((id) => id !== employee.id),
                        )
                      }
                    />
                    {employee.name}
                    <span className="text-muted truncate text-xs">{employee.title}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" loading={isSubmitting}>
              Create channel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Picks an employee and opens your DM with them. */
export function NewDmDialog({
  workspaceId,
  onClose,
}: {
  workspaceId: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const open = useOpenDm(workspaceId);
  const employees = useEmployees(workspaceId).data?.employees.filter((e) => e.active) ?? [];

  const start = async (employee: Employee) => {
    const dm = await open.mutateAsync(employee.id);
    onClose();
    router.push(`/c/${dm.id}`);
  };

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent
        title="Message an employee"
        description="A direct message is just you and them. They reply to everything you send."
        className="max-h-[calc(100dvh-2rem)] max-w-md overflow-y-auto"
      >
        <FormError message={open.error?.message} />
        <ul className="mt-4 flex flex-col gap-1" aria-label="Employees">
          {employees.map((employee) => (
            <li key={employee.id}>
              <button
                type="button"
                disabled={open.isPending}
                onClick={() => void start(employee)}
                className="hover:bg-ink/6 focus-visible:outline-accent flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left focus-visible:outline-2 disabled:opacity-60"
              >
                <EmployeeAvatar name={employee.name} color={employee.avatarColor} size="sm" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{employee.name}</span>
                  <span className="text-muted block truncate text-sm">{employee.title}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
