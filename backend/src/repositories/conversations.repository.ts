import { and, eq } from "drizzle-orm";
import {
  conversationMembers,
  conversations,
  employees,
  type ConversationRow,
  type Transaction,
} from "../db";

export const DEFAULT_CHANNEL = "general";

/** #general with the whole team in it. */
export async function createGeneral(tx: Transaction, workspaceId: string, userId: string) {
  const id = crypto.randomUUID();
  await tx
    .insert(conversations)
    .values({
      id,
      workspaceId,
      kind: "channel",
      name: DEFAULT_CHANNEL,
      topic: "Company-wide announcements and work. @mention an employee to ask them something.",
      createdBy: userId,
    })
    .onConflictDoNothing();
  // Someone else may have just made it; use whichever exists.
  const [general] = await tx
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(
        eq(conversations.workspaceId, workspaceId),
        eq(conversations.kind, "channel"),
        eq(conversations.name, DEFAULT_CHANNEL),
      ),
    );
  if (!general) return;
  const team = await tx
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.workspaceId, workspaceId), eq(employees.active, true)));
  if (team.length) {
    await tx
      .insert(conversationMembers)
      .values(team.map((employee) => ({ conversationId: general.id, employeeId: employee.id })))
      .onConflictDoNothing();
  }
}

/** A DM between a person and an employee. */
export async function createDm(
  tx: Transaction,
  workspaceId: string,
  userId: string,
  employeeId: string,
): Promise<ConversationRow> {
  const id = crypto.randomUUID();
  await tx.insert(conversations).values({
    id,
    workspaceId,
    kind: "dm",
    dmUserId: userId,
    dmEmployeeId: employeeId,
    createdBy: userId,
  });
  await tx.insert(conversationMembers).values([
    { conversationId: id, userId },
    { conversationId: id, employeeId },
  ]);
  const [row] = await tx.select().from(conversations).where(eq(conversations.id, id));
  return row!;
}
