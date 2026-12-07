import { NextResponse } from "next/server";
export const dynamic = 'force-dynamic';
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { isManagementRole } from "@/lib/permissions";
import { Role } from "@/lib/enums";
import { checkStaleLeads } from "@/lib/system-checks";

// POST /api/admin/stale-leads
//
// Triggered from the client on every Admin Dashboard load (StaleLeadsChecker).
// The actual logic (what it checks, the throttling, the batching) lives in
// src/lib/system-checks.ts, shared with the system-wide cron job
// (/api/cron/run-checks) that now also runs this check on a schedule,
// independent of anyone having the Admin Dashboard open.
export async function POST() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    if (!isManagementRole(session.user.role as Role)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const result = await checkStaleLeads();
    return NextResponse.json(result);
  } catch (error) {
    console.error("Stale leads check error:", error);
    return NextResponse.json({ error: "Failed to check stale leads" }, { status: 500 });
  }
}
