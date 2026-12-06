import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const numericField = z.coerce.number().finite().nullable().optional();

const cycleSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, "Month must be in YYYY-MM form"),
  adSpend: numericField,
  leadsCount: numericField,
  meetingsScheduled: numericField,
  meetingsDone: numericField,
  leadsClients: numericField,
  leadsRevenue: numericField,
  dataContacts: numericField,
  dataMeetings: numericField,
  dataClients: numericField,
  dataRevenue: numericField,
  otherRevenue: numericField,
  renewals: numericField,
});

async function requireAccess() {
  const session = await getServerSession(authOptions);
  if (!session || !can(session.user.role, "MANAGE_MARKETING_PERFORMANCE")) {
    return null;
  }
  return session;
}

// GET /api/admin/marketing/cycles — all cycles, for the dashboard's
// overview/funnel/alerts tabs (which need the full history for rolling
// averages) and the cycles table itself.
export async function GET() {
  const session = await requireAccess();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });

  const cycles = await prisma.marketingCycle.findMany({ orderBy: { month: "asc" } });
  return NextResponse.json({ cycles });
}

// POST /api/admin/marketing/cycles — create or update a cycle (upsert by
// month, matching the "one row per month" model — re-saving an existing
// month edits it in place rather than erroring).
export async function POST(req: NextRequest) {
  const session = await requireAccess();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });

  const body = await req.json();
  const parsed = cycleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const { month, ...fields } = parsed.data;
  const cycle = await prisma.marketingCycle.upsert({
    where: { month },
    create: { month, ...fields },
    update: fields,
  });

  return NextResponse.json({ cycle });
}
