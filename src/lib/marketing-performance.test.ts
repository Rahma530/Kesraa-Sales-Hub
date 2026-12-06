import {
  ratio,
  cycleMonthForDate,
  effectiveCycle,
  funnelStages,
  computeAlerts,
  CycleFields,
  EffectiveCycle,
} from "./marketing-performance";

const emptyCycle = (month: string): CycleFields => ({
  month,
  adSpend: null,
  leadsCount: null,
  meetingsScheduled: null,
  meetingsDone: null,
  leadsClients: null,
  leadsRevenue: null,
  dataContacts: null,
  dataMeetings: null,
  dataClients: null,
  dataRevenue: null,
  otherRevenue: null,
  renewals: null,
});

describe("ratio", () => {
  it("divides two numbers", () => {
    expect(ratio(10, 4)).toBe(2.5);
  });
  it("is null when the denominator is 0 or null", () => {
    expect(ratio(10, 0)).toBeNull();
    expect(ratio(10, null)).toBeNull();
  });
  it("is null when the numerator is null", () => {
    expect(ratio(null, 10)).toBeNull();
  });
});

describe("cycleMonthForDate", () => {
  it("the 23rd belongs to the current calendar month's cycle", () => {
    expect(cycleMonthForDate(new Date(2026, 5, 23))).toBe("2026-06"); // June 23
  });
  it("the 24th rolls into next month's cycle", () => {
    expect(cycleMonthForDate(new Date(2026, 5, 24))).toBe("2026-07"); // June 24 -> July cycle
  });
  it("rolls over the year boundary", () => {
    expect(cycleMonthForDate(new Date(2026, 11, 24))).toBe("2027-01"); // Dec 24 -> Jan cycle next year
  });
  it("an early-month date stays in the current cycle", () => {
    expect(cycleMonthForDate(new Date(2026, 5, 1))).toBe("2026-06");
  });
});

describe("effectiveCycle", () => {
  it("adds matching payments onto the manual baseline, by source", () => {
    const cycle: CycleFields = {
      ...emptyCycle("2026-06"),
      adSpend: 1000,
      leadsRevenue: 5000,
      leadsClients: 2,
    };
    const result = effectiveCycle(cycle, [
      { month: "2026-06", source: "LEADS", amount: 1000, isNewClient: true },
      { month: "2026-06", source: "DATA", amount: 500, isNewClient: true },
      { month: "2026-06", source: "OTHER", amount: 200, isNewClient: false },
    ]);

    expect(result.leadsRevenue).toBe(6000);
    expect(result.leadsClients).toBe(3);
    expect(result.dataRevenue).toBe(500);
    expect(result.dataClients).toBe(1);
    expect(result.otherRevenue).toBe(200);
    expect(result.totalRevenue).toBe(6700); // 6000 + 500 + 200
  });

  it("does not increment the client count for an installment payment (isNewClient: false)", () => {
    const result = effectiveCycle(emptyCycle("2026-06"), [
      { month: "2026-06", source: "LEADS", amount: 1000, isNewClient: false },
    ]);
    expect(result.leadsClients).toBeNull();
    expect(result.leadsRevenue).toBe(1000);
  });

  it("computes ROAS as leadsRevenue / adSpend", () => {
    const result = effectiveCycle({ ...emptyCycle("2026-06"), adSpend: 2000, leadsRevenue: 6000 }, []);
    expect(result.roas).toBe(3);
  });

  it("ROAS is null with no ad spend recorded", () => {
    const result = effectiveCycle({ ...emptyCycle("2026-06"), leadsRevenue: 6000 }, []);
    expect(result.roas).toBeNull();
  });
});

describe("funnelStages", () => {
  // Leads funnel: lead -> meeting scheduled -> meeting done -> client
  const accessor = (c: CycleFields) => [c.leadsCount, c.meetingsScheduled, c.meetingsDone, c.leadsClients];

  it("computes conversion from the previous stage for each stage after the first", () => {
    const current: CycleFields = { ...emptyCycle("2026-06"), leadsCount: 100, meetingsScheduled: 50, meetingsDone: 40, leadsClients: 10 };
    const stages = funnelStages(
      [
        ["ليدز", current.leadsCount],
        ["متحدد", current.meetingsScheduled],
        ["اتعمل", current.meetingsDone],
        ["عملاء", current.leadsClients],
      ],
      [],
      accessor
    );

    expect(stages[0].conversionFromPrevious).toBeNull(); // first stage has none
    expect(stages[1].conversionFromPrevious).toBeCloseTo(0.5); // 50/100
    expect(stages[2].conversionFromPrevious).toBeCloseTo(0.8); // 40/50
    expect(stages[3].conversionFromPrevious).toBeCloseTo(0.25); // 10/40
  });

  it("flags the single weakest conversion stage", () => {
    const current: CycleFields = { ...emptyCycle("2026-06"), leadsCount: 100, meetingsScheduled: 50, meetingsDone: 45, leadsClients: 5 };
    const stages = funnelStages(
      [
        ["ليدز", current.leadsCount],
        ["متحدد", current.meetingsScheduled],
        ["اتعمل", current.meetingsDone],
        ["عملاء", current.leadsClients],
      ],
      [],
      accessor
    );
    // ratios: 0.5, 0.9, 0.111 -> weakest is "عملاء" (index 3)
    const weak = stages.filter((s) => s.isWeakestStage);
    expect(weak).toHaveLength(1);
    expect(weak[0].label).toBe("عملاء");
  });

  it("computes a rolling average from up to the last 3 prior cycles", () => {
    const history: CycleFields[] = [
      { ...emptyCycle("2026-03"), leadsCount: 100, meetingsScheduled: 40 }, // 0.4
      { ...emptyCycle("2026-04"), leadsCount: 100, meetingsScheduled: 60 }, // 0.6
      { ...emptyCycle("2026-05"), leadsCount: 100, meetingsScheduled: 50 }, // 0.5
    ];
    const current: CycleFields = { ...emptyCycle("2026-06"), leadsCount: 100, meetingsScheduled: 20 };
    const stages = funnelStages(
      [
        ["ليدز", current.leadsCount],
        ["متحدد", current.meetingsScheduled],
      ],
      history,
      accessor
    );
    expect(stages[1].rollingAverage).toBeCloseTo(0.5); // avg(0.4, 0.6, 0.5)
  });

  it("only uses the last 3 cycles even if more history is given", () => {
    const history: CycleFields[] = [
      { ...emptyCycle("2026-01"), leadsCount: 100, meetingsScheduled: 10 }, // should be excluded
      { ...emptyCycle("2026-02"), leadsCount: 100, meetingsScheduled: 40 },
      { ...emptyCycle("2026-03"), leadsCount: 100, meetingsScheduled: 60 },
      { ...emptyCycle("2026-04"), leadsCount: 100, meetingsScheduled: 50 },
    ];
    const current: CycleFields = { ...emptyCycle("2026-05"), leadsCount: 100, meetingsScheduled: 20 };
    const stages = funnelStages(
      [
        ["ليدز", current.leadsCount],
        ["متحدد", current.meetingsScheduled],
      ],
      history,
      accessor
    );
    expect(stages[1].rollingAverage).toBeCloseTo(0.5); // avg(0.4, 0.6, 0.5), NOT including 0.1
  });

  it("rollingAverage is null when there's no usable history", () => {
    const current: CycleFields = { ...emptyCycle("2026-06"), leadsCount: 100, meetingsScheduled: 20 };
    const stages = funnelStages(
      [
        ["ليدز", current.leadsCount],
        ["متحدد", current.meetingsScheduled],
      ],
      [],
      accessor
    );
    expect(stages[1].rollingAverage).toBeNull();
  });
});

describe("computeAlerts", () => {
  const baseEffective = (overrides: Partial<EffectiveCycle> = {}): EffectiveCycle => ({
    ...emptyCycle("2026-06"),
    totalRevenue: 10000,
    roas: 5,
    ...overrides,
  });

  it("raises a red alert when ROAS is below 3", () => {
    const alerts = computeAlerts({
      current: baseEffective({ roas: 2 }),
      previous: null,
      leadsFunnel: [],
      dataFunnel: [],
      topSalesRep: null,
    });
    expect(alerts.some((a) => a.level === "red" && a.title.includes("ROAS"))).toBe(true);
  });

  it("does not raise the ROAS alert when ROAS is null (no ad spend yet)", () => {
    const alerts = computeAlerts({
      current: baseEffective({ roas: null }),
      previous: null,
      leadsFunnel: [],
      dataFunnel: [],
      topSalesRep: null,
    });
    expect(alerts.some((a) => a.title.includes("ROAS"))).toBe(false);
  });

  it("raises a red alert when revenue drops more than 20% vs. the prior cycle", () => {
    const alerts = computeAlerts({
      current: baseEffective({ totalRevenue: 7000 }),
      previous: baseEffective({ totalRevenue: 10000 }),
      leadsFunnel: [],
      dataFunnel: [],
      topSalesRep: null,
    });
    expect(alerts.some((a) => a.level === "red" && a.title.includes("الإيراد نزل"))).toBe(true);
  });

  it("does not raise the revenue-drop alert for a smaller dip", () => {
    const alerts = computeAlerts({
      current: baseEffective({ totalRevenue: 9000 }), // only -10%
      previous: baseEffective({ totalRevenue: 10000 }),
      leadsFunnel: [],
      dataFunnel: [],
      topSalesRep: null,
    });
    expect(alerts.some((a) => a.title.includes("الإيراد نزل"))).toBe(false);
  });

  it("raises a yellow alert for a funnel stage under 80% of its own rolling average", () => {
    const alerts = computeAlerts({
      current: baseEffective(),
      previous: null,
      leadsFunnel: [
        { label: "متحدد", value: 10, conversionFromPrevious: 0.3, rollingAverage: 0.5, isWeakestStage: true },
      ],
      dataFunnel: [],
      topSalesRep: null,
    });
    expect(alerts.some((a) => a.level === "yellow" && a.title.includes("متحدد"))).toBe(true);
  });

  it("raises a yellow alert for low meeting attendance", () => {
    const alerts = computeAlerts({
      current: baseEffective({ meetingsScheduled: 10, meetingsDone: 5 }),
      previous: null,
      leadsFunnel: [],
      dataFunnel: [],
      topSalesRep: null,
    });
    expect(alerts.some((a) => a.title.includes("حضور الاجتماعات"))).toBe(true);
  });

  it("raises a yellow alert when data revenue is over 80% of total", () => {
    const alerts = computeAlerts({
      current: baseEffective({ totalRevenue: 1000, dataRevenue: 900 }),
      previous: null,
      leadsFunnel: [],
      dataFunnel: [],
      topSalesRep: null,
    });
    expect(alerts.some((a) => a.title.includes("من الإيراد"))).toBe(true);
  });

  it("raises a yellow alert listing missing fields", () => {
    const alerts = computeAlerts({
      current: baseEffective({ adSpend: null, leadsCount: 100 }),
      previous: null,
      leadsFunnel: [],
      dataFunnel: [],
      topSalesRep: null,
    });
    const missingAlert = alerts.find((a) => a.title.includes("أرقام ناقصة"));
    expect(missingAlert).toBeDefined();
    expect(missingAlert!.detail).toContain("صرف الإعلانات");
  });

  it("raises a green alert naming the top sales rep when given one", () => {
    const alerts = computeAlerts({
      current: baseEffective(),
      previous: null,
      leadsFunnel: [],
      dataFunnel: [],
      topSalesRep: { name: "سارة", amount: 50000 },
    });
    expect(alerts.some((a) => a.level === "green" && a.title.includes("سارة"))).toBe(true);
  });
});
