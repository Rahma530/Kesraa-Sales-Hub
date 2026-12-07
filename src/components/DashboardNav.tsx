"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export default function DashboardNav({ role }: { role: string }) {
  const pathname = usePathname();

  const links: { href: string; label: string }[] = [];

  if (role === "ADMIN" || role === "HEAD_OF_SALES" || role === "HEAD_OF_TELE_SALES") {
    links.push({ href: "/admin", label: "Dashboard" });
    links.push({ href: "/admin/customers", label: "Lead Management" });
    links.push({ href: "/admin/sheets", label: "Sheets Management" });
    links.push({ href: "/admin/activity", label: "Employee Monitoring" });
  }
  // Ads Sheet import is Tele-Sales-pipeline-entry content, same scoping as
  // Post-Meeting Report is Sales-only — Head of Sales doesn't get this one.
  if (role === "ADMIN" || role === "HEAD_OF_TELE_SALES") {
    links.push({ href: "/admin/ads-leads", label: "Ads Leads" });
    links.push({ href: "/admin/data", label: "Data" });
  }
  // Read-only report — both Heads see everything else in the system
  // already, and Head of Tele-Sales's own team is who transfers leads
  // into these meetings in the first place, so she gets this link too
  // now (previously missing — a visibility gap, not an intentional
  // restriction; see VIEW_MEETINGS_REPORT in permissions.ts).
  if (role === "ADMIN" || role === "HEAD_OF_SALES" || role === "HEAD_OF_TELE_SALES") {
    links.push({ href: "/admin/meetings", label: "Post-Meeting Report" });
  }
  if (role === "ADMIN" || role === "HEAD_OF_SALES" || role === "HEAD_OF_TELE_SALES") {
    links.push({ href: "/admin/users", label: "Employees" });
    links.push({ href: "/admin/marketing", label: "Marketing Performance" });
  }
  if (role === "TELE_SALES") {
    links.push({ href: "/tele-sales", label: "My Dashboard" });
    links.push({ href: "/tele-sales/data", label: "My Data" });
  }
  if (role === "SALES") {
    links.push({ href: "/sales", label: "My Dashboard" });
  }
  if (role === "ADMIN") {
    links.push({ href: "/account", label: "My Account" });
  }
  return (
    <nav className="flex items-center gap-1 overflow-x-auto">
      {links.map((link) => {
        const active = link.href === pathname;
        return (
          <Link
            key={link.href}
            href={link.href}
            className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition ${
              active
                ? "bg-accent/20 text-accent-soft"
                : "text-slate-400 hover:bg-white/[0.05] hover:text-slate-200"
            }`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
