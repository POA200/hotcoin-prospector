import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

export const inputClass =
  "h-9 w-full rounded-md border border-input bg-background/70 px-3 text-sm text-foreground placeholder:text-muted-foreground/70 outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/25 disabled:opacity-60";

export const textareaClass =
  "w-full rounded-md border border-input bg-background/70 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/25 disabled:opacity-60";

export const selectClass = `${inputClass} pr-8`;

export const labelClass = "text-xs font-medium uppercase tracking-wide text-muted-foreground";

export function buttonClass(opts: {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger" | "success";
  size?: "sm" | "md" | "icon";
  className?: string;
} = {}): string {
  const base =
    "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50";
  const variants: Record<string, string> = {
    primary: "bg-primary text-primary-foreground hover:bg-primary/90",
    secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
    outline: "border border-border bg-transparent text-foreground hover:bg-muted",
    ghost: "text-muted-foreground hover:bg-muted hover:text-foreground",
    danger: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
    success: "bg-success text-background hover:bg-success/90",
  };
  const sizes: Record<string, string> = {
    sm: "h-8 px-2.5 text-xs",
    md: "h-9 px-3.5 text-sm",
    icon: "h-8 w-8",
  };
  return cn(base, variants[opts.variant ?? "primary"], sizes[opts.size ?? "md"], opts.className);
}

export type Tone = "default" | "success" | "warning" | "danger" | "info" | "muted" | "purple" | "orange";

const TONES: Record<Tone, string> = {
  default: "border-border bg-muted/70 text-foreground",
  success: "border-success/30 bg-success/12 text-success",
  warning: "border-warning/30 bg-warning/12 text-warning",
  danger: "border-danger/30 bg-danger/12 text-danger",
  info: "border-primary/35 bg-primary/12 text-primary",
  muted: "border-border/70 bg-muted/40 text-muted-foreground",
  purple: "border-purple-400/30 bg-purple-400/10 text-purple-300",
  orange: "border-orange-400/30 bg-orange-400/10 text-orange-300",
};

export function Badge({
  children,
  tone = "default",
  className,
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-none",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Card({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("rounded-xl border border-border bg-card text-card-foreground", className)} {...props}>
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-3 border-b border-border/70 px-4 py-3", className)}>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold tracking-tight text-foreground">{title}</h2>
        {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">{title}</h1>
        {description ? <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: Tone;
}) {
  const valueTone: Record<Tone, string> = {
    default: "text-foreground",
    success: "text-success",
    warning: "text-warning",
    danger: "text-danger",
    info: "text-primary",
    muted: "text-muted-foreground",
    purple: "text-purple-300",
    orange: "text-orange-300",
  };
  return (
    <Card className="p-3.5">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-2xl font-semibold tabular-nums tracking-tight", valueTone[tone])}>{value}</div>
      {hint ? <div className="mt-0.5 text-[11px] text-muted-foreground">{hint}</div> : null}
    </Card>
  );
}

export function scoreTone(score: number | null | undefined): Tone {
  if (score == null) return "muted";
  if (score >= 85) return "success";
  if (score >= 70) return "info";
  if (score >= 55) return "warning";
  if (score >= 40) return "orange";
  return "danger";
}

export function classificationTone(classification: string | null | undefined): Tone {
  switch (classification) {
    case "HIGH_PRIORITY":
      return "success";
    case "MEDIUM_PRIORITY":
      return "info";
    case "LOW_PRIORITY":
      return "warning";
    case "RELISTING_OPPORTUNITY":
      return "orange";
    case "WATCHLIST":
      return "purple";
    case "DISQUALIFIED":
      return "danger";
    default:
      return "muted";
  }
}

export const CLASSIFICATION_LABELS: Record<string, string> = {
  HIGH_PRIORITY: "High Priority",
  MEDIUM_PRIORITY: "Medium Priority",
  LOW_PRIORITY: "Low Priority",
  RELISTING_OPPORTUNITY: "Relisting Opportunity",
  WATCHLIST: "Watchlist",
  DISQUALIFIED: "Disqualified",
};

export function hotcoinTone(status: string | null | undefined): Tone {
  switch (status) {
    case "CURRENTLY_LISTED":
    case "LISTED":
      return "danger";
    case "PREVIOUSLY_LISTED_DELISTED":
      return "orange";
    case "NEVER_LISTED":
    case "NOT_LISTED":
      return "success";
    default:
      return "muted";
  }
}

export function hotcoinLabel(status: string | null | undefined): string {
  switch (status) {
    case "CURRENTLY_LISTED":
    case "LISTED":
      return "Listed on Hotcoin";
    case "PREVIOUSLY_LISTED_DELISTED":
      return "Previously listed (delisted)";
    case "NEVER_LISTED":
    case "NOT_LISTED":
      return "Never listed on Hotcoin";
    default:
      return "Hotcoin unverified";
  }
}

export function hotcoinTradingLabel(status: string | null | undefined): string {
  switch (status) {
    case "ACTIVE":
      return "Trading active";
    case "NOT_TRADING":
      return "Not trading";
    default:
      return "Trading status unknown";
  }
}

export function hotcoinTradingTone(status: string | null | undefined): Tone {
  switch (status) {
    case "ACTIVE":
      return "danger";
    case "NOT_TRADING":
      return "muted";
    default:
      return "warning";
  }
}

export function dmTone(status: string | null | undefined): Tone {
  switch (status) {
    case "OPEN":
      return "success";
    case "CONDITIONAL":
      return "warning";
    case "CLOSED":
      return "danger";
    default:
      return "muted";
  }
}

export function integrationTone(status: string | null | undefined): Tone {
  switch (status) {
    case "CONNECTED":
      return "success";
    case "RATE_LIMITED":
      return "warning";
    case "ERROR":
      return "danger";
    case "NOT_TESTED":
      return "info";
    default:
      return "muted";
  }
}

export function integrationLabel(status: string | null | undefined): string {
  switch (status) {
    case "CONNECTED":
      return "Connected";
    case "RATE_LIMITED":
      return "Rate limited";
    case "ERROR":
      return "Error";
    case "NOT_TESTED":
      return "Not tested";
    case "DISABLED":
      return "Disabled";
    default:
      return "Not configured";
  }
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
      <div className="text-sm font-medium text-foreground">{title}</div>
      {description ? <div className="max-w-md text-xs text-muted-foreground">{description}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
