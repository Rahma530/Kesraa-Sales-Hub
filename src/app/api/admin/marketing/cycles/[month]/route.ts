import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

// DELETE /api/admin/marketing/cycles/[month]
export async function DELETE(_req: Request, props: { params: Promise<{ month: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  if (!session || !can(session.user.role, "MANAGE_MARKETING_PERFORMANCE")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  // Deleting a cycle that doesn't exist is treated as success — the UI's
  // goal state ("this month has no cycle row") is already true either way.
  await prisma.marketingCycle.deleteMany({ where: { month: params.month } });

  return NextResponse.json({ success: true });
}
