"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface MarketPoint {
  label: string;
  price: number | null;
  volume24h: number | null;
  marketCap: number | null;
}

function compact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (abs >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toPrecision(3)}`;
}

const TOOLTIP_STYLE = {
  backgroundColor: "oklch(0.18 0.01 260)",
  border: "1px solid oklch(0.3 0.01 260)",
  borderRadius: 8,
  fontSize: 12,
  color: "oklch(0.96 0.004 260)",
};

export function MarketHistoryChart({ points }: { points: MarketPoint[] }) {
  if (points.length < 2) {
    return (
      <div className="flex h-[180px] items-center justify-center rounded-lg border border-dashed border-border/70 text-xs text-muted-foreground">
        Price and volume history will build as refresh scans capture snapshots.
      </div>
    );
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div>
        <div className="mb-2 text-[11px] uppercase tracking-wide text-muted-foreground">Price history (USD)</div>
        <div className="h-[200px]">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 4, right: 8, bottom: 0, left: -8 }}>
              <defs>
                <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#60a5fa" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#60a5fa" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="rgba(148,163,184,0.12)" vertical={false} />
              <XAxis dataKey="label" tick={{ fill: "oklch(0.67 0.012 260)", fontSize: 10 }} tickLine={false} axisLine={false} />
              <YAxis tick={{ fill: "oklch(0.67 0.012 260)", fontSize: 10 }} tickLine={false} axisLine={false} tickFormatter={(v: number) => compact(v)} domain={["auto", "auto"]} />
              <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => compact(Number(v))} />
              <Area type="monotone" dataKey="price" stroke="#60a5fa" strokeWidth={2} fill="url(#priceFill)" connectNulls />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div>
        <div className="mb-2 text-[11px] uppercase tracking-wide text-muted-foreground">24h volume history (USD)</div>
        <div className="h-[200px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={points} margin={{ top: 4, right: 8, bottom: 0, left: -8 }}>
              <CartesianGrid stroke="rgba(148,163,184,0.12)" vertical={false} />
              <XAxis dataKey="label" tick={{ fill: "oklch(0.67 0.012 260)", fontSize: 10 }} tickLine={false} axisLine={false} />
              <YAxis tick={{ fill: "oklch(0.67 0.012 260)", fontSize: 10 }} tickLine={false} axisLine={false} tickFormatter={(v: number) => compact(v)} />
              <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => compact(Number(v))} />
              <Bar dataKey="volume24h" fill="#34d399" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
