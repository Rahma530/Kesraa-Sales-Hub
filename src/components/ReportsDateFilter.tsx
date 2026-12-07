"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import DateRangeFilter, { type DateRangeValue } from "@/components/DateRangeFilter";

// Thin client wrapper around the shared DateRangeFilter for server-rendered
// report pages: instead of keeping the selected range in local state (like
// LeadTable/AdminCustomersClient do for their own client-side fetching), it
// writes the choice straight into the URL's query string and navigates —
// the server component re-renders with the new searchParams and re-runs its
// Prisma queries already scoped to the selected range.
export default function ReportsDateFilter({ initial }: { initial: DateRangeValue }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const handleChange = (v: DateRangeValue) => {
    const params = new URLSearchParams(searchParams.toString());
    if (!v.preset || v.preset === "ALL") {
      params.delete("datePreset");
      params.delete("dateFrom");
      params.delete("dateTo");
    } else {
      params.set("datePreset", v.preset);
      if (v.from) params.set("dateFrom", v.from);
      else params.delete("dateFrom");
      if (v.to) params.set("dateTo", v.to);
      else params.delete("dateTo");
    }
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  };

  return <DateRangeFilter value={initial} onChange={handleChange} />;
}
