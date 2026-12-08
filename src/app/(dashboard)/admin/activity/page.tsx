import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { can, teamRoleForManager } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import DashboardShell from "@/components/DashboardShell";


const TYPE_LABELS: Record<string, string> = {
  STATUS_CHANGE: "تغيير الـ Status",
  FOLLOWUP_CREATED: "تمت إضافة Follow-up",
  FOLLOWUP_COMPLETED: "تم إنجاز الـ Follow-up",
  MEETING_SCHEDULED: "تم تحديد الاجتماع",
  MEETING_UPDATED: "تم تحديث نتيجة الاجتماع",
  TRANSFERRED: "تم التحويل لـ Sales",
  NOTE: "تم تعديل البيانات",
  LEAD_CREATED: "تم إنشاء الـ Lead",
  LEAD_ASSIGNED: "تم تعيين الـ Lead",
};

function formatDateTime(date: Date) {
  return date.toLocaleString("en-US", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function ActivityLogPage(
  props: {
    searchParams: Promise<{ type?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  if (!can(session.user.role, "VIEW_FULL_ACTIVITY_LOG")) redirect("/unauthorized");

  const type = searchParams.type;
  const where: Prisma.ActivityWhereInput = {};
  if (type && Object.keys(TYPE_LABELS).includes(type)) where.type = type;

  // A Head only sees their own team's activity (Head of Tele-Sales → only
  // what Tele-Sales employees did, Head of Sales → only Sales). Admin is
  // unrestricted (teamRoleForManager returns null for them).
  const managedRole = teamRoleForManager(session.user.role);
  if (managedRole) where.user = { role: managedRole };

  const activities = await prisma.activity.findMany({
    where,
    take: 150,
    orderBy: { createdAt: "desc" },
    include: {
      lead: { select: { id: true, name: true, phone: true } },
      user: { select: { id: true, name: true, role: true } },
    },
  });

  return (
    <DashboardShell title="Employee Activity">
      <div className="mb-4 flex flex-wrap gap-2">
        <a
          href="/admin/activity"
          className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
            !type ? "bg-accent/20 text-accent-soft" : "bg-white/[0.03] text-slate-400"
          }`}
        >
          الكل
        </a>
        {Object.entries(TYPE_LABELS).map(([value, label]) => (
          <a
            key={value}
            href={`/admin/activity?type=${value}`}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              type === value ? "bg-accent/20 text-accent-soft" : "bg-white/[0.03] text-slate-400"
            }`}
          >
            {label}
          </a>
        ))}
      </div>

      <div className="glass-panel overflow-hidden">
        {activities.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">لا يوجد نشاط مسجل</div>
        ) : (
          <ul className="divide-y divide-white/[0.03]">
            {activities.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
                <div>
                  <p className="text-slate-200">{a.message}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    <span className="text-slate-400">{a.lead.name}</span>
                    <span dir="ltr"> ({a.lead.phone})</span>
                    <span className="mx-1.5">·</span>
                    بواسطة {a.user.name}
                    <span className="mx-1.5">·</span>
                    {TYPE_LABELS[a.type] ?? a.type}
                  </p>
                </div>
                <span className="whitespace-nowrap text-xs text-slate-500">
                  {formatDateTime(a.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </DashboardShell>
  );
}
