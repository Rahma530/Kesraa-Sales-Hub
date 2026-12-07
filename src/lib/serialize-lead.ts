// Server Components fetch Leads (and their meetings/followUps/activities)
// straight from Prisma, where date fields are real `Date` objects — but
// LeadTable's `LeadRow` (and its nested Follow-up/Meeting/Activity row
// types) are typed with plain ISO `string` dates, matching how every
// existing page actually used them (formatDateTime(iso: string) etc.).
// This is the one place that bridges the two, instead of every page that
// fetches leads reaching for an `as any` cast to paper over the mismatch.
import type { LeadRow, FollowUpRow, MeetingRow, ActivityRow } from "@/components/LeadTable";

type DateLike = Date | string;

function toIso(d: DateLike): string {
  return d instanceof Date ? d.toISOString() : d;
}

function toIsoOrNull(d: DateLike | null): string | null {
  return d === null ? null : toIso(d);
}

// A FollowUp's scheduledDate is nullable in the DB — a follow-up can exist
// as a plain reminder/task with no specific date set yet.
type RawFollowUp = Omit<FollowUpRow, "scheduledDate"> & { scheduledDate: DateLike | null };
type RawMeeting = Omit<MeetingRow, "scheduledAt"> & { scheduledAt: DateLike };
type RawActivity = Omit<ActivityRow, "createdAt"> & { createdAt: DateLike };

// What a Prisma `prisma.lead.findMany({ include: {...} })` result looks
// like, structurally: every LeadRow field, but with the date-bearing ones
// (top-level and on each relation) still possibly a real Date, and
// `salesStatus` still possibly null (the DB column is nullable — a lead
// has no Sales-side status until the Sales owner first sets one).
export type RawLead = Omit<LeadRow, "createdAt" | "updatedAt" | "followUps" | "meetings" | "activities" | "salesStatus"> & {
  createdAt: DateLike;
  updatedAt: DateLike;
  salesStatus?: string | null;
  followUps?: RawFollowUp[];
  meetings?: RawMeeting[];
  activities?: RawActivity[];
};

export function serializeLead(lead: RawLead): LeadRow {
  return {
    ...lead,
    createdAt: toIso(lead.createdAt),
    updatedAt: toIso(lead.updatedAt),
    // Not yet set by the Sales owner — fall back to the Tele-Sales `status`
    // so the UI always has something sensible to show in Sales view.
    salesStatus: lead.salesStatus ?? lead.status,
    followUps: lead.followUps?.map((f) => ({ ...f, scheduledDate: toIsoOrNull(f.scheduledDate) })),
    meetings: lead.meetings?.map((m) => ({ ...m, scheduledAt: toIso(m.scheduledAt) })),
    activities: lead.activities?.map((a) => ({ ...a, createdAt: toIso(a.createdAt) })),
  };
}

export function serializeLeads(leads: RawLead[]): LeadRow[] {
  return leads.map(serializeLead);
}
