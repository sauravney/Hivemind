import { Spinner, HivemindMark } from "@/components/ui";

export function FullPageSpinner({ label = "Loading Hivemind" }: { label?: string }) {
  return (
    <div className="text-muted flex min-h-dvh flex-col items-center justify-center gap-4">
      <HivemindMark className="size-10" />
      <Spinner label={label} />
    </div>
  );
}
