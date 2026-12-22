"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface Datum {
  name: string;
  value: number;
}

const TOOLTIP_STYLE = {
  backgroundColor: "oklch(0.18 0.01 260)",
  border: "1px solid oklch(0.3 0.01 260)",
  borderRadius: 8,
  fontSize: 12,
  color: "oklch(0.96 0.004 260)",
};

const PALETTE = ["#60a5fa", "#34d399", "#fbbf24", "#f87171", "#a78bfa", "#22d3ee", "#fb923c", "#94a3b8", "#f472b6"];

function shortName(name: string, max = 15): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

export function HorizontalBars({
  data,
  color = "#60a5fa",
  emptyLabel = "No data yet",
}: {
  data: Datum[];
  color?: string;
  emptyLabel?: string;
}) {
  if (!data.length || data.every((d) => d.value === 0)) {
    return <div className="flex h-[180px] items-center justify-center text-xs text-muted-foreground">{emptyLabel}</div>;
  }
  const height = Math.max(150, data.length * 28 + 20);
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 2, right: 18, bottom: 2, left: 4 }}>
          <XAxis type="number" hide allowDecimals={false} />
          <YAxis
            type="category"
            dataKey="name"
            width={112}
            tick={{ fill: "oklch(0.67 0.012 260)", fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: string) => shortName(v)}
          />
          <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "rgba(148,163,184,0.08)" }} />
          <Bar dataKey="value" fill={color} radius={[0, 4, 4, 0]} barSize={14} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DonutChart({
  data,
  colors = PALETTE,
  emptyLabel = "No data yet",
}: {
  data: Datum[];
  colors?: string[];
  emptyLabel?: string;
}) {
  const total = data.reduce((a, b) => a + b.value, 0);
  if (!total) {
    return <div className="flex h-[180px] items-center justify-center text-xs text-muted-foreground">{emptyLabel}</div>;
  }
  return (
    <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[150px_1fr]">
      <div className="h-[150px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={42} outerRadius={68} paddingAngle={2} stroke="none">
              {data.map((entry, i) => (
                <Cell key={entry.name} fill={colors[i % colors.length]} />
              ))}
            </Pie>
            <Tooltip contentStyle={TOOLTIP_STYLE} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="space-y-1.5">
        {data.map((d, i) => (
          <div key={d.name} className="flex items-center justify-between gap-3 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-sm" style={{ backgroundColor: colors[i % colors.length] }} />
              <span className="truncate text-muted-foreground">{d.name}</span>
            </div>
            <span className="font-medium tabular-nums text-foreground">{d.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function DiscoveryTrend({ data }: { data: Datum[] }) {
  return (
    <div className="h-[180px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 10, bottom: 0, left: -24 }}>
          <defs>
            <linearGradient id="discoveryFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#60a5fa" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#60a5fa" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="rgba(148,163,184,0.12)" vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fill: "oklch(0.67 0.012 260)", fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            interval="preserveStartEnd"
          />
          <YAxis
            allowDecimals={false}
            tick={{ fill: "oklch(0.67 0.012 260)", fontSize: 10 }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          <Area type="monotone" dataKey="value" stroke="#60a5fa" strokeWidth={2} fill="url(#discoveryFill)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function StackedCexBars({ data }: { data: Datum[] }) {
  return <HorizontalBars data={data} color="#a78bfa" />;
}
