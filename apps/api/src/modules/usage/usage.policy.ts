import type { WorkspaceRole } from "@hivemind/contracts";

/** Row-level security applies the same rule to the ledger itself. */
export const usagePolicy = {
  canSeeWorkspaceUsage: (role: WorkspaceRole): boolean => role === "owner" || role === "admin",
};
