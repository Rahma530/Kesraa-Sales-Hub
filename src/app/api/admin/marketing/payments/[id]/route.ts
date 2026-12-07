import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

// DELETE /api/admin/marketing/payments/[id]
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  if (!session || !can(session.user.role, "MANAGE_MARKETING_PERFORMANCE")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  await prisma.marketingPayment.deleteMany({ where: { id: params.id } });

  return NextResponse.json({ success: true });
}
