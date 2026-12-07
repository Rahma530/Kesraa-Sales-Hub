import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { checkDueFollowUps } from "@/lib/system-checks";

// POST /api/follow-ups/check-due
//
// Finds this employee's own follow-ups (Tele-Sales or Sales — whoever
// created the follow-up) whose scheduledDate has arrived or passed, that
// aren't completed yet and haven't already triggered a notification, and
// creates a "your follow-up is due" Notification for each one.
//
// Run from the client on every /tele-sales and /sales dashboard load
// (FollowUpReminderChecker), same pattern as the admin-only StaleLeadsChecker.
// Intentionally scoped to the logged-in user's own follow-ups only — no
// role check beyond "is logged in", since Tele-Sales and Sales both create
// follow-ups (see permissions.ts CREATE_FOLLOWUP) and should only ever see
// their own.
//
// The actual logic lives in src/lib/system-checks.ts, shared with the
// system-wide cron job (/api/cron/run-checks) that now also runs this check
// on a schedule, independent of anyone having a dashboard open.
export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await checkDueFollowUps({ userId: session.user.id });
  return NextResponse.json(result);
}
