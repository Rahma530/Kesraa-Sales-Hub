import { NextRequest, NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { checkDueFollowUps, checkStaleLeads } from "@/lib/system-checks";
import { getErrorMessage } from "@/lib/errors";

// GET/POST /api/cron/run-checks?secret=...
//
// The system-wide version of the two "check for things that need a
// notification" jobs (follow-up reminders + stale-lead/meeting alerts) —
// meant to be hit on a schedule by Hostinger's own Cron Jobs feature
// (hPanel → Advanced → Cron Jobs: "visit a URL every N minutes"), so these
// checks actually run on a fixed interval instead of only when someone
// happens to have the right dashboard open in a browser (see
// FollowUpReminderChecker/StaleLeadsChecker, and the two per-session routes
// at /api/follow-ups/check-due and /api/admin/stale-leads that still cover
// that "check right now, for me" case the same way as before).
//
// No user session here — a cron job has no browser/cookies — so this is
// protected by a shared secret instead (CRON_SECRET env var), checked
// against either a `?secret=` query param (works with any "just visit this
// URL" cron feature, including ones that can't send custom headers) or an
// `Authorization: Bearer <secret>` header (for setups that can).
//
// Accepts both GET and POST since different hosts' cron-via-URL features
// default to different methods, and this only ever reads/writes based on
// its own internal logic — never on anything in the request body.
async function handle(req: NextRequest) {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    // Fail closed: an unset secret must never be treated as "no secret
    // required", or anyone could trigger this.
    console.error("CRON_SECRET is not set — refusing to run scheduled checks.");
    return NextResponse.json({ error: "Not configured" }, { status: 500 });
  }

  const provided =
    req.nextUrl.searchParams.get("secret") ??
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

  if (provided !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    // Every pending follow-up system-wide (no userId = not scoped to one
    // caller) and the stale-leads/meetings check (already self-throttled
    // to once every 5 minutes, so a tighter cron schedule than that is
    // harmless).
    const [followUps, staleLeads] = await Promise.all([
      checkDueFollowUps(),
      checkStaleLeads(),
    ]);

    return NextResponse.json({ followUps, staleLeads });
  } catch (e) {
    console.error("Scheduled checks error:", e);
    return NextResponse.json({ error: getErrorMessage(e) }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}
