"use client";

import { useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import {
  CycleFields,
  EffectiveCycle,
  PaymentForEffective,
  ratio,
  effectiveCycle,
  funnelStages,
  computeAlerts,
  FunnelStage,
  RepRevenue,
} from "@/lib/marketing-performance";
import { RevenueBySourceChart, RoasChart } from "@/components/MarketingPerformanceCharts";

const MONTH_NAMES = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
];
function monthLabel(id: string) {
  const [y, m] = id.split("-");
  return `${MONTH_NAMES[Number(m) - 1]} ${y}`;
}
function fmt(n: number | null | undefined) {
  return n == null || !isFinite(n) ? "—" : Math.round(n).toLocaleString("en-US");
}
function pct(x: number | null | undefined, digits = 1) {
  return x == null || !isFinite(x) ? "—" : `${(x * 100).toFixed(digits)}%`;
}

type RepOption = { id: string; name: string };

export type CycleRow = CycleFields & { id: string };

export type PaymentRow = {
  id: string;
  date: string;
  month: string;
  leadId: string | null;
  lead: { id: string; name: string } | null;
  clientName: string | null;
  amount: number;
  salesRepId: string | null;
  salesRep: RepOption | null;
  teleRepId: string | null;
  teleRep: RepOption | null;
  source: "LEADS" | "DATA" | "OTHER";
  paymentType: "FULL" | "FIRST" | "SECOND" | "THIRD";
  isNewClient: boolean;
};

const CYCLE_FIELDS: Array<[keyof CycleFields, string]> = [
  ["adSpend", "صرف الإعلانات"],
  ["leadsCount", "عدد الليدز"],
  ["meetingsScheduled", "اجتماعات متحددة"],
  ["meetingsDone", "اجتماعات اتعملت"],
  ["leadsClients", "عملاء الليدز"],
  ["leadsRevenue", "مبلغ الليدز"],
  ["dataContacts", "تواصل داتا (اختياري)"],
  ["dataMeetings", "اجتماعات الداتا"],
  ["dataClients", "عملاء الداتا"],
  ["dataRevenue", "مبلغ الداتا"],
  ["otherRevenue", "مبالغ أخرى / ريكومنديشن"],
  ["renewals", "مبلغ التجديدات"],
];

const TABS = ["Overview", "Funnel", "Cycles", "Payments", "Team", "Alerts"];

const PAYMENT_TYPE_LABEL: Record<PaymentRow["paymentType"], string> = {
  FULL: "دفعة كاملة",
  FIRST: "دفعة أولى",
  SECOND: "دفعة ثانية",
  THIRD: "دفعة ثالثة",
};
const SOURCE_LABEL: Record<PaymentRow["source"], string> = {
  LEADS: "ليدز",
  DATA: "داتا",
  OTHER: "ريكومنديشن / أخرى",
};

export default function MarketingPerformanceClient({
  initialCycles,
  initialPayments,
  salesReps,
  teleReps,
}: {
  initialCycles: CycleRow[];
  initialPayments: PaymentRow[];
  salesReps: RepOption[];
  teleReps: RepOption[];
}) {
  const [cycles, setCycles] = useState<CycleRow[]>(initialCycles);
  const [payments, setPayments] = useState<PaymentRow[]>(initialPayments);
  const [tab, setTab] = useState(0);
  const [selectedMonth, setSelectedMonth] = useState<string>(cycles.at(-1)?.month ?? "");
  const [toast, setToast] = useState<string | null>(null);

  function notify(message: string) {
    setToast(message);
    setTimeout(() => setToast((t) => (t === message ? null : t)), 3500);
  }

  const paymentsByMonth = useMemo(() => {
    const map = new Map<string, PaymentForEffective[]>();
    for (const p of payments) {
      const list = map.get(p.month) ?? [];
      list.push({ month: p.month, source: p.source, amount: p.amount, isNewClient: p.isNewClient });
      map.set(p.month, list);
    }
    return map;
  }, [payments]);

  // Effective totals (manual baseline + matching payments) for every
  // cycle, sorted ascending — this is the series charts/funnels/alerts all
  // read from, matching how the original spec's "all()" worked.
  const effectiveCycles: EffectiveCycle[] = useMemo(() => {
    return [...cycles]
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((c) => effectiveCycle(c, paymentsByMonth.get(c.month) ?? []));
  }, [cycles, paymentsByMonth]);

  const monthOptions = useMemo(() => [...cycles].sort((a, b) => b.month.localeCompare(a.month)), [cycles]);

  const currentIndex = effectiveCycles.findIndex((c) => c.month === selectedMonth);
  const current = currentIndex >= 0 ? effectiveCycles[currentIndex] : null;
  const previous = currentIndex > 0 ? effectiveCycles[currentIndex - 1] : null;
  const history = currentIndex >= 0 ? effectiveCycles.slice(0, currentIndex) : [];

  return (
    <div dir="rtl">
      <div className="mb-4 flex gap-2 overflow-x-auto" role="tablist">
        {TABS.map((t, i) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === i}
            onClick={() => setTab(i)}
            className={`whitespace-nowrap rounded-lg border px-3 py-1.5 text-sm transition-colors ${
              tab === i
                ? "border-accent-deep bg-accent-deep text-white"
                : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {toast && (
        <div className="fixed inset-x-4 bottom-4 z-20 mx-auto max-w-md rounded-lg bg-white px-4 py-2 text-sm text-slate-900 shadow-2xl">
          {toast}
        </div>
      )}

      {cycles.length === 0 && tab !== 2 ? (
        <div className="glass-panel p-5 text-sm text-slate-400">
          مفيش دورات مسجلة لسه. ابدأ من تاب &quot;Cycles&quot;.
        </div>
      ) : (
        <>
          {(tab === 0 || tab === 1 || tab === 5) && (
            <div className="mb-4 flex items-center gap-2">
              <label className="text-xs text-slate-400">الدورة</label>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-sm text-white"
              >
                {monthOptions.map((c) => (
                  <option key={c.month} value={c.month}>
                    {monthLabel(c.month)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {tab === 0 && current && <OverviewTab current={current} previous={previous} series={effectiveCycles} />}
          {tab === 1 && current && <FunnelTab current={current} history={history} />}
          {tab === 2 && (
            <CyclesTab
              cycles={cycles}
              onSaved={(cycle) => {
                setCycles((prev) => {
                  const others = prev.filter((c) => c.month !== cycle.month);
                  return [...others, cycle];
                });
                notify(`اتحفظت دورة ${monthLabel(cycle.month)}`);
              }}
              onDeleted={(month) => {
                setCycles((prev) => prev.filter((c) => c.month !== month));
                notify("اتحذفت");
              }}
            />
          )}
          {tab === 3 && (
            <PaymentsTab
              payments={payments}
              cycleMonths={new Set(cycles.map((c) => c.month))}
              salesReps={salesReps}
              teleReps={teleReps}
              onSaved={(payment) => {
                setPayments((prev) => [payment, ...prev]);
                notify("اتسجلت الدفعة");
              }}
              onDeleted={(id) => {
                setPayments((prev) => prev.filter((p) => p.id !== id));
                notify("اتحذفت");
              }}
            />
          )}
          {tab === 4 && <TeamTab payments={payments} />}
          {tab === 5 && current && (
            <AlertsTab current={current} previous={previous} history={history} payments={payments} />
          )}
        </>
      )}
    </div>
  );
}

function Kpi({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: "up" | "dn" }) {
  return (
    <div className="glass-card">
      <p className="text-xs text-slate-400">{label}</p>
      <p className="mt-1 text-2xl font-bold text-white">{value}</p>
      {detail && <p className={`text-xs ${tone === "up" ? "text-emerald-400" : tone === "dn" ? "text-red-400" : "text-slate-500"}`}>{detail}</p>}
    </div>
  );
}

function OverviewTab({
  current,
  previous,
  series,
}: {
  current: EffectiveCycle;
  previous: EffectiveCycle | null;
  series: EffectiveCycle[];
}) {
  const revDelta = previous?.totalRevenue
    ? `${current.totalRevenue >= previous.totalRevenue ? "+" : ""}${Math.round(
        ((current.totalRevenue - previous.totalRevenue) / previous.totalRevenue) * 100
      )}% عن اللي قبلها`
    : "";

  const revenueSeries = series.map((c) => ({
    month: monthLabel(c.month),
    leads: c.leadsRevenue || 0,
    data: c.dataRevenue || 0,
    other: c.otherRevenue || 0,
  }));
  const roasSeries = series.map((c) => ({ month: monthLabel(c.month), roas: c.roas }));

  return (
    <div>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="إيراد الدورة" value={fmt(current.totalRevenue)} detail={revDelta} tone={previous && current.totalRevenue >= previous.totalRevenue ? "up" : "dn"} />
        <Kpi label="ROAS الليدز" value={current.roas == null ? "—" : current.roas.toFixed(2)} tone={current.roas != null && current.roas < 3 ? "dn" : "up"} />
        <Kpi label="CPL" value={fmt(ratio(current.adSpend, current.leadsCount))} detail="تكلفة الليد" />
        <Kpi label="تكلفة الاجتماع" value={fmt(ratio(current.adSpend, current.meetingsDone))} detail="من الليدز" />
        <Kpi label="ليد → اجتماع" value={pct(ratio(current.meetingsScheduled, current.leadsCount))} detail="متحدد" />
        <Kpi label="حضور" value={pct(ratio(current.meetingsDone, current.meetingsScheduled), 0)} detail="اتعمل ÷ متحدد" />
        <Kpi label="اجتماع → عميل (ليدز)" value={pct(ratio(current.leadsClients, current.meetingsDone))} />
        <Kpi label="عملاء الداتا" value={fmt(current.dataClients)} detail={`اجتماعات ${fmt(current.dataMeetings)}`} />
        <Kpi label="متوسط دفعة الداتا" value={fmt(ratio(current.dataRevenue, current.dataClients))} />
        <Kpi label="تجديدات" value={fmt(current.renewals)} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="glass-panel p-5">
          <p className="mb-4 text-sm font-semibold text-white">الإيراد حسب المصدر</p>
          <RevenueBySourceChart data={revenueSeries} />
        </div>
        <div className="glass-panel p-5">
          <p className="mb-4 text-sm font-semibold text-white">ROAS الليدز</p>
          <RoasChart data={roasSeries} />
        </div>
      </div>
    </div>
  );
}

function FunnelBars({ title, stages }: { title: string; stages: FunnelStage[] }) {
  return (
    <div className="glass-panel p-5">
      <h2 className="mb-3 text-sm font-semibold text-white">{title}</h2>
      {stages.map((s, i) => (
        <div key={s.label} className={`mb-3 grid grid-cols-[110px_1fr_70px] items-center gap-2 text-sm ${s.isWeakestStage ? "text-red-400" : ""}`}>
          <span>{s.label}</span>
          <div className="relative h-6 overflow-hidden rounded bg-white/5">
            <div
              className={`h-full rounded ${s.isWeakestStage ? "bg-red-500" : "bg-accent-deep"}`}
              style={{ width: `${i === 0 ? 100 : Math.max(3, Math.min(100, (s.conversionFromPrevious || 0) * 100))}%` }}
            />
            {i > 0 && <span className="absolute inset-y-0 right-2 flex items-center text-xs font-bold text-white">{pct(s.conversionFromPrevious)}</span>}
          </div>
          <span className="text-end font-bold text-white">{fmt(s.value)}</span>
          {i > 0 && s.rollingAverage != null && (
            <div className="col-start-2 col-end-4 -mt-1 text-xs text-slate-500">متوسط آخر 3: {pct(s.rollingAverage)}</div>
          )}
        </div>
      ))}
    </div>
  );
}

function FunnelTab({ current, history }: { current: EffectiveCycle; history: EffectiveCycle[] }) {
  const leadsFunnel = funnelStages(
    [
      ["ليدز", current.leadsCount],
      ["متحدد", current.meetingsScheduled],
      ["اتعمل", current.meetingsDone],
      ["عملاء", current.leadsClients],
    ],
    history,
    (c) => [c.leadsCount, c.meetingsScheduled, c.meetingsDone, c.leadsClients]
  );
  const dataFunnel = funnelStages(
    [
      ["تواصل", current.dataContacts],
      ["اجتماعات", current.dataMeetings],
      ["عملاء", current.dataClients],
    ],
    history,
    (c) => [c.dataContacts, c.dataMeetings, c.dataClients]
  );

  return (
    <div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <FunnelBars title="فانل الليدز" stages={leadsFunnel} />
        <FunnelBars title="فانل الداتا" stages={dataFunnel} />
      </div>
      <p className="mt-3 text-xs text-slate-500">
        الأحمر = أضعف مرحلة. السطر الرمادي تحت كل مرحلة هو متوسط آخر 3 دورات قبلها. مرحلة فاضية معناها إنك ماسجلتش رقمها.
      </p>
    </div>
  );
}

function CyclesTab({
  cycles,
  onSaved,
  onDeleted,
}: {
  cycles: CycleRow[];
  onSaved: (cycle: CycleRow) => void;
  onDeleted: (month: string) => void;
}) {
  const [editingMonth, setEditingMonth] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({ month: "" });
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function startNew() {
    setEditingMonth(null);
    setForm({ month: "" });
  }
  function startEdit(c: CycleRow) {
    setEditingMonth(c.month);
    const next: Record<string, string> = { month: c.month };
    for (const [key] of CYCLE_FIELDS) next[key] = c[key] == null ? "" : String(c[key]);
    setForm(next);
  }

  async function save() {
    if (!/^\d{4}-\d{2}$/.test(form.month)) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = { month: form.month };
      for (const [key] of CYCLE_FIELDS) {
        body[key] = form[key] === "" || form[key] == null ? null : Number(form[key]);
      }
      const res = await fetch("/api/admin/marketing/cycles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const { cycle } = await res.json();
        onSaved(cycle);
        startNew();
      }
    } finally {
      setSaving(false);
    }
  }

  async function remove(month: string) {
    if (confirmDelete !== month) {
      setConfirmDelete(month);
      setTimeout(() => setConfirmDelete((m) => (m === month ? null : m)), 3000);
      return;
    }
    await fetch(`/api/admin/marketing/cycles/${month}`, { method: "DELETE" });
    onDeleted(month);
    setConfirmDelete(null);
  }

  const sorted = [...cycles].sort((a, b) => b.month.localeCompare(a.month));

  return (
    <div>
      <div className="glass-panel mb-4 p-5">
        <h2 className="mb-3 text-sm font-semibold text-white">{editingMonth ? `تعديل دورة ${monthLabel(editingMonth)}` : "سجّل دورة"}</h2>
        <div className="mb-3">
          <label className="mb-1 block text-xs text-slate-400">الدورة (الشهر اللي بتنتهي فيه، من 24 لـ 23)</label>
          <input
            type="month"
            value={form.month}
            disabled={!!editingMonth}
            onChange={(e) => setForm((f) => ({ ...f, month: e.target.value }))}
            className="rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-white disabled:opacity-50"
          />
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {CYCLE_FIELDS.map(([key, label]) => (
            <div key={key}>
              <label className="mb-1 block text-xs text-slate-400">{label}</label>
              <input
                type="number"
                min={0}
                value={form[key] ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                className="w-full rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-white"
              />
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          الدفعات اللي بتسجلها في تاب &quot;الدفعات&quot; بتتضاف تلقائي على مبالغ وعملاء الدورة، فسجّل هنا الأرقام اللي مش مسجلة كدفعات.
        </p>
        <div className="mt-3 flex gap-2">
          <button onClick={save} disabled={saving} className="rounded-lg bg-accent-deep px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
            حفظ الدورة
          </button>
          <button onClick={startNew} className="rounded-lg border border-white/10 px-4 py-1.5 text-sm text-slate-300">
            جديد
          </button>
        </div>
      </div>

      <div className="glass-panel overflow-x-auto p-5">
        <h2 className="mb-3 text-sm font-semibold text-white">كل الدورات</h2>
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-slate-400">
              <th className="p-2 text-start">الدورة</th>
              <th className="p-2 text-start">صرف</th>
              <th className="p-2 text-start">ليدز</th>
              <th className="p-2 text-start">اجتماعات</th>
              <th className="p-2 text-start">عملاء ليدز</th>
              <th className="p-2 text-start">مبلغ ليدز</th>
              <th className="p-2 text-start">مبلغ داتا</th>
              <th className="p-2 text-start"></th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((c) => (
              <tr key={c.month} className="border-t border-white/5">
                <td className="p-2">{monthLabel(c.month)}</td>
                <td className="p-2">{fmt(c.adSpend)}</td>
                <td className="p-2">{fmt(c.leadsCount)}</td>
                <td className="p-2">{fmt(c.meetingsDone)}</td>
                <td className="p-2">{fmt(c.leadsClients)}</td>
                <td className="p-2">{fmt(c.leadsRevenue)}</td>
                <td className="p-2">{fmt(c.dataRevenue)}</td>
                <td className="p-2 whitespace-nowrap">
                  <button onClick={() => startEdit(c)} className="ml-2 rounded border border-white/10 px-2 py-1 text-xs text-slate-300">
                    تعديل
                  </button>
                  <button onClick={() => remove(c.month)} className="rounded border border-white/10 px-2 py-1 text-xs text-red-400">
                    {confirmDelete === c.month ? "تأكيد؟" : "حذف"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LeadPicker({
  value,
  onChange,
  onPick,
}: {
  value: { leadId: string | null; clientName: string };
  onChange: (v: { leadId: string | null; clientName: string }) => void;
  /** Fired only when an actual Lead row is clicked (not on every keystroke),
   * with that Lead's current owner in the main CRM (if any) — lets the
   * caller auto-fill the Sales/Tele-Sales rep select instead of making the
   * user pick the same person twice. */
  onPick?: (assignedTo: { id: string; role: string } | null) => void;
}) {
  const [query, setQuery] = useState(value.clientName);
  const [results, setResults] = useState<
    Array<{ id: string; name: string; phone: string; assignedTo: { id: string; role: string } | null }>
  >([]);
  const [open, setOpen] = useState(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  async function search(q: string) {
    if (!q.trim()) {
      setResults([]);
      return;
    }
    const res = await fetch(`/api/leads?q=${encodeURIComponent(q)}&pageSize=8`);
    if (res.ok) {
      const data: {
        leads: { id: string; name: string; phone: string; assignedTo: { id: string; role: string } | null }[];
      } = await res.json();
      setResults(
        data.leads.map((l) => ({
          id: l.id,
          name: l.name,
          phone: l.phone,
          assignedTo: l.assignedTo ? { id: l.assignedTo.id, role: l.assignedTo.role } : null,
        }))
      );
    }
  }

  return (
    <div className="relative">
      <label className="mb-1 block text-xs text-slate-400">اسم العميل</label>
      <input
        value={query}
        onChange={(e) => {
          const q = e.target.value;
          setQuery(q);
          onChange({ leadId: null, clientName: q });
          setOpen(true);
          clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = setTimeout(() => search(q), 300);
        }}
        onFocus={() => setOpen(true)}
        placeholder="اكتب اسم العميل أو دوّر على Lead موجود"
        className="w-full rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-white"
      />
      {open && results.length > 0 && (
        <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-white/10 bg-[#161f33] shadow-xl">
          {results.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                onChange({ leadId: r.id, clientName: r.name });
                onPick?.(r.assignedTo);
                setQuery(r.name);
                setOpen(false);
                setResults([]);
              }}
              className="block w-full px-3 py-2 text-start text-sm text-slate-200 hover:bg-white/10"
            >
              {r.name} <span className="text-xs text-slate-500">{r.phone}</span>
            </button>
          ))}
        </div>
      )}
      {value.leadId && <p className="mt-1 text-xs text-emerald-400">مرتبطة بـ Lead موجود في النظام ✓</p>}
    </div>
  );
}

function PaymentsTab({
  payments,
  cycleMonths,
  salesReps,
  teleReps,
  onSaved,
  onDeleted,
}: {
  payments: PaymentRow[];
  cycleMonths: Set<string>;
  salesReps: RepOption[];
  teleReps: RepOption[];
  onSaved: (p: PaymentRow) => void;
  onDeleted: (id: string) => void;
}) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [client, setClient] = useState<{ leadId: string | null; clientName: string }>({ leadId: null, clientName: "" });
  const [amount, setAmount] = useState("");
  const [salesRepId, setSalesRepId] = useState("");
  const [teleRepId, setTeleRepId] = useState("");
  const [source, setSource] = useState<PaymentRow["source"]>("LEADS");
  const [paymentType, setPaymentType] = useState<PaymentRow["paymentType"]>("FULL");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  async function save() {
    setError(null);
    if (!date || !amount || !client.clientName.trim()) {
      setError("التاريخ والمبلغ واسم العميل مطلوبين");
      return;
    }
    const res = await fetch("/api/admin/marketing/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date,
        leadId: client.leadId || undefined,
        clientName: client.leadId ? undefined : client.clientName,
        amount: Number(amount),
        salesRepId: salesRepId || undefined,
        teleRepId: teleRepId || undefined,
        source,
        paymentType,
      }),
    });
    if (res.ok) {
      const { payment } = await res.json();
      onSaved(payment);
      setClient({ leadId: null, clientName: "" });
      setAmount("");
    } else {
      const data = await res.json().catch(() => null);
      setError(data?.error || "حصلت مشكلة في الحفظ");
    }
  }

  async function remove(id: string) {
    if (confirmDelete !== id) {
      setConfirmDelete(id);
      setTimeout(() => setConfirmDelete((d) => (d === id ? null : d)), 3000);
      return;
    }
    await fetch(`/api/admin/marketing/payments/${id}`, { method: "DELETE" });
    onDeleted(id);
    setConfirmDelete(null);
  }

  const recent = [...payments].slice(0, 30);

  return (
    <div>
      <div className="glass-panel mb-4 p-5">
        <h2 className="mb-3 text-sm font-semibold text-white">سجّل دفعة</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs text-slate-400">التاريخ</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-white" />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">المبلغ</label>
            <input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-white" />
          </div>
          <LeadPicker
            value={client}
            onChange={setClient}
            onPick={(assignedTo) => {
              if (!assignedTo) return;
              // Only auto-fill when the Lead's current owner is one of the
              // active reps in this form's dropdowns — an inactive/former
              // employee wouldn't be a valid option, so leave the field as
              // the user left it rather than setting an invalid value.
              if (assignedTo.role === "SALES" && salesReps.some((r) => r.id === assignedTo.id)) {
                setSalesRepId(assignedTo.id);
              } else if (assignedTo.role === "TELE_SALES" && teleReps.some((r) => r.id === assignedTo.id)) {
                setTeleRepId(assignedTo.id);
              }
            }}
          />
          <div>
            <label className="mb-1 block text-xs text-slate-400">السيلز</label>
            <select value={salesRepId} onChange={(e) => setSalesRepId(e.target.value)} className="w-full rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-white">
              <option value="">—</option>
              {salesReps.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">التيلي سيلز</label>
            <select value={teleRepId} onChange={(e) => setTeleRepId(e.target.value)} className="w-full rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-white">
              <option value="">—</option>
              {teleReps.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">المصدر</label>
            <select value={source} onChange={(e) => setSource(e.target.value as PaymentRow["source"])} className="w-full rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-white">
              <option value="LEADS">ليدز</option>
              <option value="DATA">داتا</option>
              <option value="OTHER">ريكومنديشن / أخرى</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">نوع الدفعة</label>
            <select value={paymentType} onChange={(e) => setPaymentType(e.target.value as PaymentRow["paymentType"])} className="w-full rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-white">
              <option value="FULL">دفعة كاملة</option>
              <option value="FIRST">دفعة أولى</option>
              <option value="SECOND">دفعة ثانية</option>
              <option value="THIRD">دفعة ثالثة</option>
            </select>
          </div>
        </div>
        {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
        {date && !cycleMonths.has((() => {
          const d = new Date(date);
          let y = d.getFullYear(), m = d.getMonth() + 1;
          if (d.getDate() >= 24) { m += 1; if (m > 12) { m = 1; y += 1; } }
          return `${y}-${String(m).padStart(2, "0")}`;
        })()) && (
          <p className="mt-2 text-xs text-amber-400">تنبيه: لسه مفيش دورة مسجلة للشهر ده — سجّلها الأول من تاب &quot;Cycles&quot; عشان الأرقام تظهر صح.</p>
        )}
        <button onClick={save} className="mt-3 rounded-lg bg-accent-deep px-4 py-1.5 text-sm font-semibold text-white">
          إضافة الدفعة
        </button>
      </div>

      <div className="glass-panel overflow-x-auto p-5">
        <h2 className="mb-3 text-sm font-semibold text-white">آخر الدفعات المسجلة هنا</h2>
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-slate-400">
              <th className="p-2 text-start">التاريخ</th>
              <th className="p-2 text-start">العميل</th>
              <th className="p-2 text-start">المبلغ</th>
              <th className="p-2 text-start">السيلز</th>
              <th className="p-2 text-start">التيلي</th>
              <th className="p-2 text-start">المصدر</th>
              <th className="p-2 text-start">النوع</th>
              <th className="p-2 text-start"></th>
            </tr>
          </thead>
          <tbody>
            {recent.length === 0 ? (
              <tr><td colSpan={8} className="p-3 text-center text-xs text-slate-500">مفيش دفعات مسجلة هنا لسه.</td></tr>
            ) : recent.map((p) => (
              <tr key={p.id} className="border-t border-white/5">
                <td className="p-2">{p.date.slice(0, 10)}</td>
                <td className="p-2">{p.lead?.name || p.clientName}</td>
                <td className="p-2">{fmt(p.amount)}</td>
                <td className="p-2">{p.salesRep?.name || "—"}</td>
                <td className="p-2">{p.teleRep?.name || "—"}</td>
                <td className="p-2">{SOURCE_LABEL[p.source]}</td>
                <td className="p-2">{PAYMENT_TYPE_LABEL[p.paymentType]}</td>
                <td className="p-2">
                  <button onClick={() => remove(p.id)} className="rounded border border-white/10 px-2 py-1 text-xs text-red-400">
                    {confirmDelete === p.id ? "تأكيد؟" : "حذف"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type RepRow = { name: string; count: number; amount: number };

// Hoisted to module scope: a component defined inside TeamTab's render
// body would be torn down and recreated on every re-render. It's pure
// (props in, markup out, no closure over TeamTab's locals — `fmt` below
// is module-level), so there's no reason for it to live inside the
// component at all.
function RepTable({ title, rows }: { title: string; rows: RepRow[] }) {
  return (
    <div className="glass-panel overflow-x-auto p-5">
      <h2 className="mb-3 text-sm font-semibold text-white">{title}</h2>
      <table className="w-full min-w-[420px] text-sm">
        <thead>
          <tr className="text-slate-400">
            <th className="p-2 text-start">الاسم</th>
            <th className="p-2 text-start">دفعات</th>
            <th className="p-2 text-start">المبلغ</th>
            <th className="p-2 text-start">متوسط</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={4} className="p-3 text-center text-xs text-slate-500">مفيش دفعات مرتبطة لسه.</td></tr>
          ) : rows.map((r) => (
            <tr key={r.name} className="border-t border-white/5">
              <td className="p-2">{r.name}</td>
              <td className="p-2">{r.count}</td>
              <td className="p-2">{fmt(r.amount)}</td>
              <td className="p-2">{fmt(r.amount / r.count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TeamTab({ payments }: { payments: PaymentRow[] }) {
  function aggregate(key: "salesRep" | "teleRep"): RepRow[] {
    const map = new Map<string, RepRow>();
    for (const p of payments) {
      const rep = p[key];
      if (!rep) continue;
      const row = map.get(rep.id) ?? { name: rep.name, count: 0, amount: 0 };
      row.count += 1;
      row.amount += p.amount;
      map.set(rep.id, row);
    }
    return [...map.values()].sort((a, b) => b.amount - a.amount);
  }

  const salesRows = aggregate("salesRep");
  const teleRows = aggregate("teleRep");

  return (
    <div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <RepTable title="السيلز" rows={salesRows} />
        <RepTable title="التيلي سيلز" rows={teleRows} />
      </div>
      <p className="mt-3 text-xs text-slate-500">
        الأرقام هنا مبنية بالكامل على الدفعات المسجلة في تاب &quot;الدفعات&quot; — مفيش مصدر خارجي لنسبة القفل حاليًا.
      </p>
    </div>
  );
}

function AlertsTab({
  current,
  previous,
  history,
  payments,
}: {
  current: EffectiveCycle;
  previous: EffectiveCycle | null;
  history: EffectiveCycle[];
  payments: PaymentRow[];
}) {
  const leadsFunnel = funnelStages(
    [
      ["ليدز", current.leadsCount],
      ["متحدد", current.meetingsScheduled],
      ["اتعمل", current.meetingsDone],
      ["عملاء", current.leadsClients],
    ],
    history,
    (c) => [c.leadsCount, c.meetingsScheduled, c.meetingsDone, c.leadsClients]
  );
  const dataFunnel = funnelStages(
    [
      ["تواصل", current.dataContacts],
      ["اجتماعات", current.dataMeetings],
      ["عملاء", current.dataClients],
    ],
    history,
    (c) => [c.dataContacts, c.dataMeetings, c.dataClients]
  );

  const repTotals = new Map<string, number>();
  for (const p of payments.filter((p) => p.month === current.month && p.salesRep)) {
    repTotals.set(p.salesRep!.name, (repTotals.get(p.salesRep!.name) || 0) + p.amount);
  }
  let topSalesRep: RepRevenue | null = null;
  for (const [name, amount] of repTotals) {
    if (!topSalesRep || amount > topSalesRep.amount) topSalesRep = { name, amount };
  }

  const alerts = computeAlerts({ current, previous, leadsFunnel, dataFunnel, topSalesRep });

  if (alerts.length === 0) {
    return <div className="glass-panel p-5 text-sm text-slate-400">مفيش تنبيهات للدورة دي.</div>;
  }

  return (
    <div className="space-y-2">
      {alerts.map((a, i) => (
        <div
          key={i}
          className={`rounded-lg border-s-4 bg-white/5 p-3 text-sm ${
            a.level === "red" ? "border-red-500" : a.level === "yellow" ? "border-amber-400" : "border-emerald-500"
          }`}
        >
          <div className="mb-1 flex items-center gap-2 font-bold text-white">
            {a.level === "red" ? <AlertTriangle size={14} className="text-red-400" /> : a.level === "yellow" ? <Info size={14} className="text-amber-400" /> : <CheckCircle2 size={14} className="text-emerald-400" />}
            {a.title}
          </div>
          <p className="text-slate-400">{a.detail}</p>
        </div>
      ))}
    </div>
  );
}
