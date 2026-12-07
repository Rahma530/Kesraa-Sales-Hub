"use client";

import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  LineChart,
  Line,
} from "recharts";

// Same palette family as ReportsCharts.tsx, for visual consistency across
// the dashboard's chart surfaces.
const COLORS = {
  leads: "#7b2ff7",
  data: "#f5e29a",
  other: "#8a9ba1",
  roas: "#a9f5c1",
  target: "#f5a3a3",
};

const tooltipStyle = {
  backgroundColor: "#151318",
  border: "1px solid rgba(123,47,247,0.25)",
  borderRadius: "0.75rem",
  fontSize: "12px",
  color: "#e9d9fb",
  direction: "rtl" as const,
};
const tooltipItemStyle = { color: "#e9d9fb" };
const tooltipLabelStyle = { color: "#ffffff", fontWeight: 700, marginBottom: 4 };

// Same clear, bold axis-label color used in ReportsCharts.tsx — unified here
// so every chart on the dashboard reads at the same legibility level.
const axisTick = { fill: "#d8cdee", fontSize: 12, fontWeight: 600 };

export type RevenuePoint = { month: string; leads: number; data: number; other: number };

export function RevenueBySourceChart({ data }: { data: RevenuePoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={250}>
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
        <XAxis dataKey="month" tick={axisTick} />
        <YAxis tick={axisTick} tickFormatter={(v: number) => v.toLocaleString("en-US")} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={tooltipItemStyle}
          labelStyle={tooltipLabelStyle}
          formatter={(value: number, name: string) => [value.toLocaleString("en-US"), name]}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="leads" name="ليدز" stackId="rev" fill={COLORS.leads} />
        <Bar dataKey="data" name="داتا" stackId="rev" fill={COLORS.data} />
        <Bar dataKey="other" name="أخرى" stackId="rev" fill={COLORS.other} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export type RoasPoint = { month: string; roas: number | null };

export function RoasChart({ data }: { data: RoasPoint[] }) {
  // A flat "safety line" at ROAS = 3 (the alert threshold in
  // src/lib/marketing-performance.ts) gives the trend line something to be
  // read against, instead of floating with no reference point.
  const withTarget = data.map((d) => ({ ...d, target: 3 }));
  return (
    <ResponsiveContainer width="100%" height={250}>
      <LineChart data={withTarget}>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
        <XAxis dataKey="month" tick={axisTick} />
        <YAxis tick={axisTick} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={tooltipItemStyle}
          labelStyle={tooltipLabelStyle}
          formatter={(value: number | string, name: string) => [
            typeof value === "number" ? value.toFixed(2) : value,
            name,
          ]}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Line type="monotone" dataKey="roas" name="ROAS" stroke={COLORS.roas} strokeWidth={2} connectNulls dot={{ r: 3 }} />
        <Line type="monotone" dataKey="target" name="حد الأمان (3)" stroke={COLORS.target} strokeDasharray="5 4" dot={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}
