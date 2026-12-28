import Link from "next/link";
import { Bell, CheckCheck, ExternalLink, Inbox, Sparkles } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Badge, Card, CardHeader, EmptyState, StatCard, buttonClass } from "@/components/ui";
import { timeAgo } from "@/lib/utils";
import { markAllGlobalNotificationsReadAction, markGlobalNotificationReadAction } from "./actions";

export const dynamic = "force-dynamic";

function importanceTone(importance: string): "danger" | "warning" | "muted" {
  return importance === "HIGH" ? "danger" : importance === "MEDIUM" ? "warning" : "muted";
}

function appBadge(app: string | null): { label: string; tone: "info" | "purple" | "muted" } {
  if (app === "HUNTER") return { label: "Opportunity Hunter", tone: "purple" };
  if (app === "HOTCOIN") return { label: "Hotcoin Prospector", tone: "info" };
  return { label: "Platform", tone: "muted" };
}

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const appRaw = Array.isArray(sp.app) ? sp.app[0] : sp.app;
  const app = ["HOTCOIN", "HUNTER", "PLATFORM"].includes(appRaw ?? "") ? (appRaw as string) : "";
  const unreadOnly = (Array.isArray(sp.unread) ? sp.unread[0] : sp.unread) === "1";

  const where = {
    ...(app === "HOTCOIN"
      ? { OR: [{ app: "HOTCOIN" }, { app: null }] }
      : app === "HUNTER"
        ? { app: "HUNTER" }
        : app === "PLATFORM"
          ? { app: { notIn: ["HOTCOIN", "HUNTER"] } }
          : {}),
    ...(unreadOnly ? { isRead: false } : {}),
  };

  const [notifications, unreadTotal, unreadHunter, unreadHotcoin, total] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { project: { select: { id: true, name: true, ticker: true } } },
    }),
    prisma.notification.count({ where: { isRead: false } }),
    prisma.notification.count({ where: { isRead: false, app: "HUNTER" } }),
    prisma.notification.count({ where: { isRead: false, OR: [{ app: "HOTCOIN" }, { app: null }] } }),
    prisma.notification.count(),
  ]);

  const tabs = [
    { key: "", label: "All apps" },
    { key: "HOTCOIN", label: "Hotcoin Prospector" },
    { key: "HUNTER", label: "Opportunity Hunter" },
    { key: "PLATFORM", label: "Platform" },
  ];
  const tabLink = (key: string) => {
    const params = new URLSearchParams();
    if (key) params.set("app", key);
    if (unreadOnly) params.set("unread", "1");
    const qs = params.toString();
    return qs ? `/notifications?${qs}` : "/notifications";
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight md:text-2xl">
            <Bell className="h-5 w-5 text-primary" />
            Notifications
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Platform-wide inbox for both applications: qualified opportunities, high-importance signals and monitored
            project changes. Application-specific alerts stay available inside each app.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={unreadOnly ? tabLink(app) : `/notifications?${new URLSearchParams({ ...(app ? { app } : {}), unread: "1" }).toString()}`}
            className={buttonClass({ variant: "outline", size: "sm" })}
          >
            {unreadOnly ? "Show all" : "Unread only"}
          </Link>
          <form action={markAllGlobalNotificationsReadAction}>
            {app === "HUNTER" ? <input type="hidden" name="app" value="HUNTER" /> : null}
            {app === "HOTCOIN" ? <input type="hidden" name="app" value="HOTCOIN" /> : null}
            <button type="submit" disabled={unreadTotal === 0} className={buttonClass({ variant: "outline", size: "sm" })}>
              <CheckCheck className="h-3.5 w-3.5" />
              Mark {app ? "filtered" : "all"} read
            </button>
          </form>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Unread notifications" value={unreadTotal} tone={unreadTotal > 0 ? "warning" : "default"} />
        <StatCard label="Hunter unread" value={unreadHunter} tone="purple" />
        <StatCard label="Hotcoin unread" value={unreadHotcoin} tone="info" />
        <StatCard label="Total notifications" value={total} />
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs">
        {tabs.map((t) => (
          <Link
            key={t.key || "all"}
            href={tabLink(t.key)}
            className={`rounded-full border px-3 py-1 transition-colors ${
              app === t.key ? "border-primary/50 bg-primary/12 text-foreground" : "border-border/80 bg-card/60 text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </Link>
        ))}
        <span className="ml-auto flex items-center gap-3 text-[11px] text-muted-foreground">
          <Link href="/alerts" className="text-primary hover:underline">
            Hotcoin alerts &amp; signals
          </Link>
          <Link href="/hunter/signals" className="inline-flex items-center gap-1 text-primary hover:underline">
            <Sparkles className="h-3 w-3" />
            Hunter signals
          </Link>
        </span>
      </div>

      <Card>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-1.5">
              <Inbox className="h-3.5 w-3.5 text-primary" />
              Notification inbox
            </span>
          }
          description="Important research findings are only notified once per change; review the linked dossier before contacting anyone."
        />
        {notifications.length === 0 ? (
          <EmptyState
            title="No notifications"
            description="Notifications appear when a Hunter project qualifies, a monitored project shows a meaningful change, or Hotcoin Prospector finds a high-priority prospect."
          />
        ) : (
          <div className="divide-y divide-border/50">
            {notifications.map((n) => {
              const badge = appBadge(n.app);
              return (
                <div key={n.id} className={`p-3.5 ${n.isRead ? "opacity-75" : "bg-primary/[0.03]"}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      {!n.isRead ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /> : null}
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                      <Badge tone={importanceTone(n.importance)}>{n.importance}</Badge>
                      <span className="text-xs font-medium">{n.title}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-[10px] text-muted-foreground">{timeAgo(n.createdAt)}</span>
                      {!n.isRead ? (
                        <form action={markGlobalNotificationReadAction}>
                          <input type="hidden" name="id" value={n.id} />
                          <button
                            type="submit"
                            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                            title="Mark as read"
                          >
                            <CheckCheck className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      ) : null}
                    </div>
                  </div>
                  {n.body ? <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{n.body}</p> : null}
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px]">
                    {n.link ? (
                      <Link href={n.link} className="inline-flex items-center gap-1 text-primary hover:underline">
                        Open
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    ) : null}
                    {n.project ? (
                      <Link
                        href={n.app === "HUNTER" ? `/hunter/opportunities/${n.project.id}` : `/projects/${n.project.id}`}
                        className="text-primary hover:underline"
                      >
                        {n.project.name}
                        {n.project.ticker ? ` ($${n.project.ticker})` : ""}
                      </Link>
                    ) : null}
                    <span className="text-muted-foreground">{n.type.replace(/_/g, " ").toLowerCase()}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
