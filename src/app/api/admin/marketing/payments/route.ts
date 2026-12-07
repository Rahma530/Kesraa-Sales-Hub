import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { cycleMonthForDate } from "@/lib/marketing-performance";
import { z } from "zod";

const paymentSchema = z
  .object({
    date: z.coerce.date(),
    leadId: z.string().trim().min(1).optional(),
    clientName: z.string().trim().min(1).optional(),
    amount: z.coerce.number().positive(),
    salesRepId: z.string().trim().min(1).optional(),
    teleRepId: z.string().trim().min(1).optional(),
    source: z.enum(["LEADS", "DATA", "OTHER"]),
    paymentType: z.enum(["FULL", "FIRST", "SECOND", "THIRD"]),
  })
  // Exactly the dashboard's "pick a real Lead OR type a name" rule — a
  // payment has to identify who paid one way or the other.
  .refine((data) => data.leadId || data.clientName, {
    message: "Either leadId or clientName is required",
    path: ["clientName"],
  });

async function requireAccess() {
  const session = await getServerSession(authOptions);
  if (!session || !can(session.user.role, "MANAGE_MARKETING_PERFORMANCE")) return null;
  return session;
}

// GET /api/admin/marketing/payments — most recent payments, for the
// Payments tab's table and the Team tab's per-rep aggregation.
export async function GET() {
  const session = await requireAccess();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });

  const payments = await prisma.marketingPayment.findMany({
    orderBy: { date: "desc" },
    take: 500,
    include: {
      lead: { select: { id: true, name: true } },
      salesRep: { select: { id: true, name: true } },
      teleRep: { select: { id: true, name: true } },
    },
  });

  return NextResponse.json({ payments });
}

// POST /api/admin/marketing/payments
export async function POST(req: NextRequest) {
  const session = await requireAccess();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });

  const body = await req.json();
  const parsed = paymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const data = parsed.data;
  // A full/first payment is what starts counting someone as a new client
  // this cycle — a second/third installment on a client already counted
  // isn't counted again (mirrors the original spec's "nw" flag). Derived
  // here rather than trusted from the client, since it's determined
  // entirely by paymentType.
  const isNewClient = data.paymentType === "FULL" || data.paymentType === "FIRST";

  try {
    const payment = await prisma.marketingPayment.create({
      data: {
        date: data.date,
        month: cycleMonthForDate(data.date),
        leadId: data.leadId || null,
        // Only store the manual name when there's no linked Lead — once a
        // real Lead is picked, its name is the source of truth.
        clientName: data.leadId ? null : data.clientName || null,
        amount: data.amount,
        salesRepId: data.salesRepId || null,
        teleRepId: data.teleRepId || null,
        source: data.source,
        paymentType: data.paymentType,
        isNewClient,
        createdById: session.user.id,
      },
      include: {
        lead: { select: { id: true, name: true } },
        salesRep: { select: { id: true, name: true } },
        teleRep: { select: { id: true, name: true } },
      },
    });
    return NextResponse.json({ payment });
  } catch (error) {
    // Prisma foreign-key violation — the given leadId/salesRepId/teleRepId
    // doesn't actually exist (e.g. a stale dropdown on an old page load).
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return NextResponse.json({ error: "One of the selected records no longer exists. Refresh and try again." }, { status: 400 });
    }
    console.error("Create marketing payment error:", error);
    return NextResponse.json({ error: "Failed to save payment" }, { status: 500 });
  }
}
