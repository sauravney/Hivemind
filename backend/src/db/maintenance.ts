import { sql } from "drizzle-orm";
import type { Database } from "./client";

export interface MaintenanceReport {
  refreshTokensDeleted: number;
  waitingRunsExpired: number;
  agentRunsDeleted: number;
  oauthStatesCleared: number;
  signupsDeleted: number;
  passwordResetsDeleted: number;
  invitationsDeleted: number;
  auditEventsDeleted: number;
}

/**
 * Daily housekeeping (latest version in 0035_drop_removed_features.sql): old
 * refresh tokens, approvals nobody answered for a week, old agent checkpoints,
 * abandoned connector sign-ins, expired signup codes and reset links, old
 * invitations, and audit events after a year.
 */
export async function runMaintenance(db: Database): Promise<MaintenanceReport> {
  const result = await db.execute<{ report: MaintenanceReport }>(
    sql`SELECT app.run_maintenance() AS report`,
  );
  return result.rows[0]!.report;
}
