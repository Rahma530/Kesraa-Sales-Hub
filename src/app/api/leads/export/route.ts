import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { buildLeadScopeWhere, applyDateFilter } from "@/lib/lead-scope";

// Tele-Sales `status` labels — mirrors LeadTable's STATUS_LABELS_FOR_SELECT.
const STATUS_LABELS: Record<string, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  NO_ANSWER: "No Answer",
  NEEDS_FOLLOWUP: "Needs Follow-up",
  INTERESTED: "Interested",
  NOT_INTERESTED: "Not Interested",
  TRANSFERRED_TO_SALES: "Transferred to Sales",
};

// Sales `salesStatus` labels — mirrors LeadTable's SALES_STATUS_OPTIONS.
const SALES_STATUS_LABELS: Record<string, string> = {
  NEW: "New",
  NO_ANSWER: "No Answer",
  NOT_AVAILABLE: "Not Available",
  NEEDS_FOLLOWUP: "Needs Follow-up",
  MEETING_SCHEDULED: "Meeting Scheduled",
  MEETING_DONE: "Meeting Done",
  INTERESTED: "Interested",
  NOT_INTERESTED: "Not Interested",
  CLOSED_WON: "Closed (Won)",
  CLOSED_LOST: "Closed (Lost)",
};

function csvCell(value: unknown) {
  return `"${(value ?? "").toString().replace(/"/g, '""')}"`;
}

// GET /api/leads/export — same filters as GET /api/leads (status, q,
// assignedToId, datePreset/dateFrom/dateTo) but returns every matching
// Lead as a CSV file instead of one paginated page. LeadTable's
// serverPaginate export button previously only had the current on-screen
// page to work with (see its old handleExport) — this gives it a
// server-side source for "export everything matching the filter".
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status") ?? undefined;
  const assignedToId = searchParams.get("assignedToId") ?? undefined;
  const q = searchParams.get("q")?.trim() ?? undefined;
  const datePreset = searchParams.get("datePreset") ?? undefined;
  const dateFrom = searchParams.get("dateFrom") ?? undefined;
  const dateTo = searchParams.get("dateTo") ?? undefined;
  // Which status field/labels to export under — the caller (LeadTable)
  // already knows whether it's rendering the Sales or Tele-Sales view.
  const view = searchParams.get("view") === "sales" ? "sales" : "telesales";

  const scopeWhere = buildLeadScopeWhere(session.user);
  const andConditions: Prisma.LeadWhereInput[] = [scopeWhere];

  if (status && status !== "ALL") {
    if (status === "UNASSIGNED") andConditions.push({ assignedToId: null });
    else andConditions.push({ [view === "sales" ? "salesStatus" : "status"]: status });
  }
  if (assignedToId === "UNASSIGNED") andConditions.push({ assignedToId: null });
  else if (assignedToId) andConditions.push({ assignedToId });
  if (q) {
    andConditions.push({
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { phone: { contains: q } },
        { company: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ],
    });
  }

  let where: Prisma.LeadWhereInput = { AND: andConditions };
  where = applyDateFilter(where, { preset: datePreset, from: dateFrom, to: dateTo });

  // Defensive cap — this is a one-shot export of everything matching the
  // filter, so even at the scale this CRM is expected to reach (100k+
  // leads per the sizing this was built for), it shouldn't be allowed to
  // turn into an unbounded query. A narrower filter (status/date/search)
  // is the way to export more than this in one go.
  const MAX_EXPORT_ROWS = 50000;

  const leads = await prisma.lead.findMany({
    where,
    select: {
      name: true,
      phone: true,
      status: true,
      salesStatus: true,
      tier: true,
      company: true,
      need: true,
      createdAt: true,
      assignedTo: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: MAX_EXPORT_ROWS,
  });

  const labels = view === "sales" ? SALES_STATUS_LABELS : STATUS_LABELS;
  const headers = ["Name", "Phone", "Status", "Tier", "Employee", "Date", "Company", "Need"];
  const rows = leads.map((l) => {
    // salesStatus is nullable (not every lead has reached the Sales stage
    // yet) — fall back to the Tele-Sales `status` in that case so a
    // Sales-view export never shows a blank Status cell.
    const rawStatus = (view === "sales" ? l.salesStatus : l.status) ?? l.status;
    return [
      l.name,
      l.phone,
      labels[rawStatus] ?? rawStatus,
      l.tier,
      l.assignedTo?.name || "Unassigned",
      l.createdAt.toLocaleDateString("en-US"),
      l.company || "",
      l.need || "",
    ];
  });

  // BOM (﻿) so Excel opens Arabic (and other UTF-8) text correctly.
  const csvContent = "﻿" + [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");

  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="Leads_Export_${new Date().toISOString().split("T")[0]}.csv"`,
      "X-Export-Row-Count": String(leads.length),
      "X-Export-Truncated": String(leads.length >= MAX_EXPORT_ROWS),
    },
  });
}
