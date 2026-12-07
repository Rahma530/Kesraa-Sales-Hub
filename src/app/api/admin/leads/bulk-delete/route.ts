import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { buildAdminFilterWhere } from "@/lib/lead-scope";
import { getErrorMessage } from "@/lib/errors";

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session || (session.user.role !== "ADMIN" && session.user.role !== "HEAD_OF_SALES" && session.user.role !== "HEAD_OF_TELE_SALES")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  try {
    const body = await req.json();
    let leadIds: string[] = Array.isArray(body.leadIds) ? body.leadIds : [];

    // Same "select all N matching the current filter" resolution as bulk-assign.
    if (!leadIds.length && body.filter) {
      const matching = await prisma.lead.findMany({
        where: buildAdminFilterWhere(body.filter),
        select: { id: true },
      });
      leadIds = matching.map((l) => l.id);
    }

    if (leadIds.length === 0) {
      return NextResponse.json({ error: "No leads provided" }, { status: 400 });
    }

    await prisma.lead.deleteMany({
      where: {
        id: { in: leadIds },
      },
    });

    return NextResponse.json({ success: true, count: leadIds.length });
  } catch (error) {
    console.error("Bulk delete error:", error);
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}
