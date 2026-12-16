import type { AvatarColor } from "@hivemind/contracts";
import { cn } from "@/components/ui";

const COLORS: Record<AvatarColor, string> = {
  green: "bg-emerald-700 text-white",
  teal: "bg-teal-700 text-white",
  blue: "bg-sky-700 text-white",
  violet: "bg-violet-700 text-white",
  rose: "bg-rose-700 text-white",
  orange: "bg-orange-700 text-white",
  amber: "bg-amber-600 text-white",
  slate: "bg-slate-600 text-white",
};

/** Up to two initials: "Ananya" → "A", "Ops Lead" → "OL". */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
}

export function EmployeeAvatar({
  name,
  color,
  inactive = false,
  size = "md",
}: {
  name: string;
  color: AvatarColor;
  inactive?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg font-semibold select-none",
        COLORS[color],
        inactive && "opacity-40 grayscale",
        size === "sm" && "size-7 text-xs",
        size === "md" && "size-9 text-sm",
        size === "lg" && "size-14 text-lg",
      )}
    >
      {initials(name)}
    </span>
  );
}

export const AVATAR_SWATCHES = COLORS;
