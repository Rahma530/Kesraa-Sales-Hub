import { NextRequest, NextResponse } from "next/server";
import { Readable } from "stream";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { buildLeadScopeWhere, applyDateFilter } from "@/lib/lead-scope";
import { createXlsxExportWriter, type XlsxExportCellValue } from "@/lib/xlsx-export";
import { paginateByCreatedAtDesc } from "@/lib/keyset-paginate";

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

  // Overall safety ceiling — not meant to be hit in practice (see below),
  // just a backstop against one request trying to export the entire
  // database in one go. Chosen to match what we directly benchmarked this
  // reader/writer pair at (a 300k-row file: ~137MB peak memory to read it
  // back, no issue to write it) rather than picking an arbitrary number.
  const MAX_EXPORT_ROWS = 300000;
  // Previously this endpoint did one `findMany({ take: MAX_EXPORT_ROWS })`
  // and, if there were more matches than that, there was no way to ever
  // get the rest — re-running the export just re-fetched the exact same
  // newest-first page every time. Paginating through the full result in
  // fixed-size DB pages (fetchAllMatchingLeads, below) and writing each
  // page straight into the still-open .xlsx stream fixes that: one export
  // now actually covers everything matching the filter, up to the ceiling
  // above, while never holding more than one page of rows in memory at a
  // time.
  const DB_PAGE_SIZE = 10000;

  // Named explicitly (matching the `select` below) rather than relying on
  // inference, since Prisma.LeadWhereInput already fails to resolve in
  // this environment (pre-existing — see the `where` typing above) and
  // that same stale-client issue would otherwise leave rows as `any`.
  type ExportLeadRow = {
    name: string;
    phone: string;
    status: string;
    salesStatus: string | null;
    tier: string;
    company: string | null;
    need: string | null;
    createdAt: Date;
    id: string;
    assignedTo: { name: string } | null;
  };

  // Seek-based ("keyset") pagination — see src/lib/keyset-paginate.ts for
  // why ordering/filtering by createdAt alone isn't safe to page through,
  // and src/lib/keyset-paginate.test.ts for direct tests of that logic
  // (duplicate timestamps, the maxRows ceiling, etc. — not Prisma-specific,
  // so no DB mocking needed to cover it). This part just tells it how to
  // fetch one page from this one table.
  function fetchAllMatchingLeads() {
    return paginateByCreatedAtDesc<ExportLeadRow>(
      (cursor, take) => {
        const pageWhere: Prisma.LeadWhereInput = cursor
          ? {
              AND: [
                where,
                {
                  OR: [
                    { createdAt: { lt: cursor.createdAt } },
                    { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                  ],
                },
              ],
            }
          : where;

        return prisma.lead.findMany({
          where: pageWhere,
          select: {
            name: true,
            phone: true,
            status: true,
            salesStatus: true,
            tier: true,
            company: true,
            need: true,
            createdAt: true,
            id: true,
            assignedTo: { select: { name: true } },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take,
        });
      },
      MAX_EXPORT_ROWS,
      DB_PAGE_SIZE
    );
  }

  const labels = view === "sales" ? SALES_STATUS_LABELS : STATUS_LABELS;
  const headers = ["Name", "Phone", "Status", "Tier", "Employee", "Date", "Company", "Need"];
  const dateStamp = new Date().toISOString().split("T")[0];

  // A COUNT query (cheap — it's indexed and never reads row data) up
  // front, so the response's row-count/truncated headers can be set
  // before streaming starts, without having to buffer every row first to
  // know the total.
  const totalMatching = await prisma.lead.count({ where });
  const exportMeta = {
    "X-Export-Row-Count": String(Math.min(totalMatching, MAX_EXPORT_ROWS)),
    "X-Export-Truncated": String(totalMatching > MAX_EXPORT_ROWS),
  };

  function buildRow(l: ExportLeadRow, dateAsText: boolean): XlsxExportCellValue[] {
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
      dateAsText ? l.createdAt.toLocaleDateString("en-US") : l.createdAt,
      l.company || "",
      l.need || "",
    ];
  }

  // `format=csv` is kept for anyone with an old bookmark/integration
  // pointing at this endpoint — the button itself now always asks for
  // xlsx, matching its "Export Excel" label (it used to silently produce
  // a .csv file instead).
  if (searchParams.get("format") === "csv") {
    const rows: XlsxExportCellValue[][] = [];
    for await (const lead of fetchAllMatchingLeads()) {
      rows.push(buildRow(lead, true));
    }

    // BOM (﻿) so Excel opens Arabic (and other UTF-8) text correctly.
    const csvContent = "﻿" + [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="Leads_Export_${dateStamp}.csv"`,
        ...exportMeta,
      },
    });
  }

  const writer = createXlsxExportWriter(view === "sales" ? "Sales Leads" : "Leads", headers);

  (async () => {
    try {
      for await (const lead of fetchAllMatchingLeads()) {
        // A real Date cell — sortable/filterable in Excel, unlike the old
        // CSV's plain text date.
        writer.writeRow(buildRow(lead, false));
      }
      await writer.finish();
    } catch (err) {
      writer.stream.destroy(err instanceof Error ? err : new Error(String(err)));
    }
  })();

  return new NextResponse(Readable.toWeb(writer.stream) as ReadableStream, {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Leads_Export_${dateStamp}.xlsx"`,
      ...exportMeta,
    },
  });
}
