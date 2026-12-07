import { Role } from "@/lib/enums";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import DashboardShell from "@/components/DashboardShell";
import MarketingPerformanceClient, { type PaymentRow } from "@/components/MarketingPerformanceClient";

export default async function MarketingPerformancePage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  if (!can(session.user.role, "MANAGE_MARKETING_PERFORMANCE")) redirect("/unauthorized");

  const [cycles, payments, salesReps, teleReps] = await Promise.all([
    prisma.marketingCycle.findMany({ orderBy: { month: "asc" } }),
    prisma.marketingPayment.findMany({
      orderBy: { date: "desc" },
      take: 500,
      include: {
        lead: { select: { id: true, name: true } },
        salesRep: { select: { id: true, name: true } },
        teleRep: { select: { id: true, name: true } },
      },
    }),
    prisma.user.findMany({
      where: { role: Role.SALES, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.user.findMany({
      where: { role: Role.TELE_SALES, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return (
    <DashboardShell title="أداء التسويق والمبيعات">
      <MarketingPerformanceClient
        initialCycles={cycles}
        initialPayments={payments.map((p) => ({
          ...p,
          date: p.date.toISOString(),
          source: p.source as PaymentRow["source"],
          paymentType: p.paymentType as PaymentRow["paymentType"],
        }))}
        salesReps={salesReps}
        teleReps={teleReps}
      />
    </DashboardShell>
  );
}
