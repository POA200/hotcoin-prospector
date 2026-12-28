import Link from "next/link";
import { Bell, CheckCheck, ExternalLink, Inbox, Radar } from "lucide-react";
import { prisma } from "@/lib/prisma";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  StatCard,
  buttonClass,
  selectClass,
} from "@/components/ui";
import { timeAgo } from "@/lib/utils";
import { daysAgo } from "@/lib/dates";
import { markAllNotificationsReadAction, markNotificationReadAction } from "./actions";

export const dynamic = "force-dynamic";

function importanceTone(importance: string): "danger" | "warning" | "muted" {
  return importance === "HIGH" ? "danger" : importance === "MEDIUM" ? "warning" : "muted";
}

export default async function AlertsPage({
  searchParams,
}: {
  searchParams: Promise<{ importance?: string | string[] }>;
}) {
  const sp = await searchParams;
  const importanceParam = Array.isArray(sp.importance) ? sp.importance[0] : sp.importance;
  const importance = ["HIGH", "MEDIUM", "LOW"].includes(importanceParam ?? "") ? (importanceParam as string) : undefined;
  const hotcoinScope = { OR: [{ app: "HOTCOIN" }, { app: null }] };

  const [notifications, alerts, unreadCount, totalAlerts, highAlerts, recentAlerts] = await Promise.all([
    prisma.notification.findMany({
      where: importance ? { AND: [hotcoinScope, { importance }] } : hotcoinScope,
      orderBy: { createdAt: "desc" },
      take: 80,
      include: { project: { select: { id: true, name: true, ticker: true } } },
    }),
    prisma.opportunityAlert.findMany({
      where: importance ? { importance } : {},
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { project: { select: { id: true, name: true, ticker: true } } },
    }),
    prisma.notification.count({ where: { isRead: false, OR: hotcoinScope.OR } }),
    prisma.opportunityAlert.count(),
    prisma.opportunityAlert.count({ where: { importance: "HIGH" } }),
    prisma.opportunityAlert.count({ where: { createdAt: { gte: daysAgo(7) } } }),
  ]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight md:text-2xl">
            <Bell className="h-5 w-5 text-primary" />
            Alerts & Notifications
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            In-app notifications for new high-priority prospects, qualified leads and opportunity signals. Filter by
            importance.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form method="get" action="/alerts" className="flex items-center gap-2">
            <select name="importance" defaultValue={importance ?? ""} className={`${selectClass} h-8 w-36 text-xs`}>
              <option value="">All importance</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </select>
            <button type="submit" className={buttonClass({ variant: "outline", size: "sm" })}>
              Filter
            </button>
          </form>
          <form action={markAllNotificationsReadAction}>
            <button type="submit" disabled={unreadCount === 0} className={buttonClass({ variant: "outline", size: "sm" })}>
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all read
            </button>
          </form>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Unread notifications" value={unreadCount} tone={unreadCount > 0 ? "warning" : "default"} />
        <StatCard label="Opportunity signals" value={totalAlerts.toLocaleString("en-US")} tone="info" />
        <StatCard label="High importance signals" value={highAlerts.toLocaleString("en-US")} tone="danger" />
        <StatCard label="Signals in last 7 days" value={recentAlerts.toLocaleString("en-US")} tone="success" />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <Inbox className="h-3.5 w-3.5 text-primary" />
                Notification Inbox
              </span>
            }
            description="System notifications about prospects and pipeline changes."
          />
          {notifications.length === 0 ? (
            <EmptyState
              title="No notifications"
              description="Notifications appear when a new high-priority prospect is discovered, a project becomes qualified, or a high-importance opportunity signal is detected."
            />
          ) : (
            <div className="divide-y divide-border/50">
              {notifications.map((n) => (
                <div key={n.id} className={`p-3 ${n.isRead ? "opacity-75" : "bg-primary/[0.03]"}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      {!n.isRead ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /> : null}
                      <Badge tone={importanceTone(n.importance)}>{n.importance}</Badge>
                      <span className="text-xs font-medium">{n.title}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="text-[10px] text-muted-foreground">{timeAgo(n.createdAt)}</span>
                      {!n.isRead ? (
                        <form action={markNotificationReadAction}>
                          <input type="hidden" name="id" value={n.id} />
                          <button
                            type="submit"
                            className="rounded p-1 text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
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
                      <Link href={n.link} className="text-primary hover:underline">
                        Open project
                      </Link>
                    ) : n.project ? (
                      <Link href={`/projects/${n.project.id}`} className="text-primary hover:underline">
                        {n.project.name}
                      </Link>
                    ) : null}
                    <span className="text-muted-foreground">{n.type.replace(/_/g, " ").toLowerCase()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <Radar className="h-3.5 w-3.5 text-primary" />
                Opportunity Signals
              </span>
            }
            description="Why each detected event could create a listing conversation."
          />
          {alerts.length === 0 ? (
            <EmptyState
              title="No opportunity alerts"
              description="Run Discover or Refresh Lead Data to monitor trending tokens, recent pools, volume spikes, new exchange listings and more."
            />
          ) : (
            <div className="divide-y divide-border/50">
              {alerts.map((a) => (
                <div key={a.id} className="p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <Badge tone={importanceTone(a.importance)}>{a.importance}</Badge>
                      <Badge tone="info">{a.type.replace(/_/g, " ")}</Badge>
                      <span className="text-xs font-medium">{a.title}</span>
                    </div>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {timeAgo(a.publishedAt ?? a.createdAt)}
                    </span>
                  </div>
                  {a.description ? <p className="mt-1.5 text-xs text-muted-foreground">{a.description}</p> : null}
                  <p className="mt-1.5 text-xs leading-relaxed">
                    <span className="font-medium text-primary/90">Why it matters: </span>
                    {a.whyOpportunity}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px]">
                    <Link href={`/projects/${a.project.id}?tab=activity`} className="text-primary hover:underline">
                      {a.project.name}
                      {a.project.ticker ? ` ($${a.project.ticker})` : ""}
                    </Link>
                    {a.sourceUrl ? (
                      <a href={a.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                        <ExternalLink className="h-3 w-3" />
                        Source
                      </a>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
