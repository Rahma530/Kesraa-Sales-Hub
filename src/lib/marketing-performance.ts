// Business logic for the Marketing Performance dashboard (ad spend,
// revenue, ROAS, funnel conversion, alerts). Pure, DB-free functions so
// they're easy to unit test — the page/API routes feed them real rows
// fetched from Prisma (MarketingCycle + MarketingPayment).
//
// This intentionally mirrors the calculations from the original
// standalone spec this feature was built from (same ratios, same
// "weakest stage" / "3-cycle rolling average" / alert thresholds), just
// re-typed and backed by real database rows instead of hardcoded data.

export type CycleFields = {
  month: string; // "YYYY-MM"
  adSpend: number | null;
  leadsCount: number | null;
  meetingsScheduled: number | null;
  meetingsDone: number | null;
  leadsClients: number | null;
  leadsRevenue: number | null;
  dataContacts: number | null;
  dataMeetings: number | null;
  dataClients: number | null;
  dataRevenue: number | null;
  otherRevenue: number | null;
  renewals: number | null;
};

export type PaymentSource = "LEADS" | "DATA" | "OTHER";

export type PaymentForEffective = {
  month: string;
  source: PaymentSource;
  amount: number;
  isNewClient: boolean;
};

export type EffectiveCycle = CycleFields & {
  totalRevenue: number;
  roas: number | null;
};

/** a / b, or null if b is falsy/zero — avoids every call site re-checking. */
export function ratio(a: number | null | undefined, b: number | null | undefined): number | null {
  return a != null && b ? a / b : null;
}

/**
 * The dashboard's "cycle" runs the 24th of one month to the 23rd of the
 * next (matches how this team's ad spend/commission cycles actually run),
 * not the calendar month. A payment/lead dated the 24th or later counts
 * toward *next* month's cycle.
 */
export function cycleMonthForDate(date: Date): string {
  let year = date.getFullYear();
  let month = date.getMonth() + 1; // 1-12
  if (date.getDate() >= 24) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

/**
 * Merges a cycle's manually-entered baseline with whatever payments were
 * logged for that same month, producing the "effective" totals the
 * dashboard actually displays. This is what keeps the two data-entry
 * paths (manual cycle totals vs. the payments log) from double-counting
 * when both are used correctly — see the field-level comments in
 * prisma/schema.prisma's MarketingCycle model.
 */
export function effectiveCycle(cycle: CycleFields, paymentsThisMonth: PaymentForEffective[]): EffectiveCycle {
  const e: CycleFields = { ...cycle };

  for (const payment of paymentsThisMonth) {
    if (payment.source === "LEADS") {
      e.leadsRevenue = (e.leadsRevenue || 0) + payment.amount;
      if (payment.isNewClient) e.leadsClients = (e.leadsClients || 0) + 1;
    } else if (payment.source === "DATA") {
      e.dataRevenue = (e.dataRevenue || 0) + payment.amount;
      if (payment.isNewClient) e.dataClients = (e.dataClients || 0) + 1;
    } else {
      e.otherRevenue = (e.otherRevenue || 0) + payment.amount;
    }
  }

  const totalRevenue = (e.leadsRevenue || 0) + (e.dataRevenue || 0) + (e.otherRevenue || 0);
  const roas = ratio(e.leadsRevenue, e.adSpend);

  return { ...e, totalRevenue, roas };
}

export type FunnelStage = {
  label: string;
  value: number | null;
  /** Conversion ratio from the previous stage (null for the first stage). */
  conversionFromPrevious: number | null;
  /** Average of the same conversion ratio across the last 3 prior cycles (null if none available). */
  rollingAverage: number | null;
  isWeakestStage: boolean;
};

/**
 * Builds one funnel's stage rows (e.g. Leads: lead → meeting scheduled →
 * meeting held → client) with each stage's conversion from the one before
 * it, flags the weakest conversion (lowest ratio, excluding the first
 * stage which has none), and computes a 3-prior-cycle rolling average per
 * stage so a dip can be judged against this team's own recent normal
 * range rather than an arbitrary fixed target.
 *
 * @param stageValues ordered [label, value] pairs for the current cycle
 * @param history up to 3 prior cycles (most recent last), same field shape as `current`
 * @param stageAccessor given a cycle, returns its ordered stage values (for computing history ratios)
 */
export function funnelStages<T>(
  stageValues: Array<[label: string, value: number | null]>,
  history: T[],
  stageAccessor: (cycle: T) => Array<number | null>
): FunnelStage[] {
  const values = stageValues.map((s) => s[1]);
  const conversions = values.map((v, i) => (i > 0 ? ratio(v, values[i - 1]) : null));

  let weakestIndex = -1;
  let weakestRatio = Infinity;
  conversions.forEach((r, i) => {
    if (r != null && r < weakestRatio) {
      weakestRatio = r;
      weakestIndex = i;
    }
  });

  const recentHistory = history.slice(Math.max(0, history.length - 3));

  return stageValues.map(([label, value], i) => {
    let rollingAverage: number | null = null;
    if (i > 0) {
      const samples = recentHistory
        .map((h) => {
          const hv = stageAccessor(h);
          return ratio(hv[i], hv[i - 1]);
        })
        .filter((x): x is number => x != null);
      rollingAverage = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : null;
    }
    return {
      label,
      value,
      conversionFromPrevious: conversions[i],
      rollingAverage,
      isWeakestStage: i === weakestIndex,
    };
  });
}

export type Alert = {
  level: "red" | "yellow" | "green";
  title: string;
  detail: string;
};

export type RepRevenue = { name: string; amount: number };

/**
 * Produces the dashboard's "alerts & actions" list for one cycle — each
 * threshold mirrors the original spec: ROAS below 3, revenue down >20%
 * from the prior cycle, a funnel stage running under 80% of its own
 * 3-cycle rolling average, meeting attendance under 90%, over-reliance on
 * one revenue source (>80%), and missing data-entry fields.
 */
export function computeAlerts(args: {
  current: EffectiveCycle;
  previous: EffectiveCycle | null;
  leadsFunnel: FunnelStage[];
  dataFunnel: FunnelStage[];
  topSalesRep: RepRevenue | null;
}): Alert[] {
  const { current, previous, leadsFunnel, dataFunnel, topSalesRep } = args;
  const alerts: Alert[] = [];

  if (current.roas != null && current.roas < 3) {
    alerts.push({
      level: "red",
      title: `ROAS الليدز ${current.roas.toFixed(2)}`,
      detail: "الصرف مارجعش. راجع جودة الإعلان وضيف أسئلة تأهيل قبل ما تزود الصرف.",
    });
  }

  if (previous?.totalRevenue && current.totalRevenue < previous.totalRevenue * 0.8) {
    const dropPct = Math.round((1 - current.totalRevenue / previous.totalRevenue) * 100);
    alerts.push({
      level: "red",
      title: `الإيراد نزل ${dropPct}% عن الدورة اللي قبلها`,
      detail: "ركّز على الليدز الساخنة وتابع الدفعات الثانية والعملاء المتأخرين.",
    });
  }

  for (const stage of [...leadsFunnel, ...dataFunnel]) {
    if (
      stage.conversionFromPrevious != null &&
      stage.rollingAverage != null &&
      stage.conversionFromPrevious < stage.rollingAverage * 0.8
    ) {
      alerts.push({
        level: "yellow",
        title: `${stage.label} ${(stage.conversionFromPrevious * 100).toFixed(0)}%`,
        detail: `أقل من متوسط آخر 3 دورات (${(stage.rollingAverage * 100).toFixed(0)}%).`,
      });
    }
  }

  const attendance = ratio(current.meetingsDone, current.meetingsScheduled);
  if (attendance != null && attendance < 0.9) {
    alerts.push({
      level: "yellow",
      title: `حضور الاجتماعات ${(attendance * 100).toFixed(0)}%`,
      detail: "ابعت تذكير قبل الاجتماع بساعتين وأكّد الميعاد من اليوم اللي قبله.",
    });
  }

  if (current.totalRevenue && (current.dataRevenue || 0) / current.totalRevenue > 0.8) {
    alerts.push({
      level: "yellow",
      title: `الداتا ${Math.round(((current.dataRevenue || 0) / current.totalRevenue) * 100)}% من الإيراد`,
      detail: "الاعتماد على مصدر واحد خطر. شوف إيه اللي وقع في الليدز.",
    });
  }

  const missingFields: Array<[keyof CycleFields, string]> = [
    ["adSpend", "صرف الإعلانات"],
    ["leadsCount", "عدد الليدز"],
    ["meetingsScheduled", "اجتماعات متحددة"],
    ["meetingsDone", "اجتماعات اتعملت"],
    ["leadsClients", "عملاء الليدز"],
    ["leadsRevenue", "مبلغ الليدز"],
    ["dataMeetings", "اجتماعات الداتا"],
    ["dataClients", "عملاء الداتا"],
    ["dataRevenue", "مبلغ الداتا"],
  ];
  const missing = missingFields.filter(([key]) => current[key] == null).map(([, label]) => label);
  if (missing.length) {
    alerts.push({
      level: "yellow",
      title: "أرقام ناقصة في الدورة دي",
      detail: `مسجلش: ${missing.join("، ")}. الفانل مش هيكتمل من غيرها.`,
    });
  }

  if (topSalesRep) {
    alerts.push({
      level: "green",
      title: `${topSalesRep.name} صاحب أعلى إيراد الدورة دي (${Math.round(topSalesRep.amount).toLocaleString("en-US")})`,
      detail: "وجّه الليدز الساخنة له واعمل جلسات متابعة للباقي.",
    });
  }

  return alerts;
}
