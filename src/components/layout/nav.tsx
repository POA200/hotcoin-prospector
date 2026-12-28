"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Bell,
  ClipboardList,
  Compass,
  FolderKanban,
  Globe2,
  KanbanSquare,
  LayoutDashboard,
  Plug,
  Radar,
  Settings,
  Sparkles,
  Users,
  Workflow,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { AppSwitcher, currentApp } from "@/components/layout/app-switcher";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  badge?: "notifications";
}

const GLOBAL_ITEMS: NavItem[] = [
  { href: "/", label: "Global Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/projects", label: "Unified Projects", icon: FolderKanban, exact: true },
  { href: "/contacts", label: "Unified Contacts", icon: Users },
  { href: "/notifications", label: "Notifications", icon: Bell, badge: "notifications" },
  { href: "/integrations", label: "Data Sources", icon: Plug },
  { href: "/settings", label: "Global Settings", icon: Settings, exact: true },
];

const HOTCOIN_ITEMS: NavItem[] = [
  { href: "/hotcoin", label: "Prospector Dashboard", icon: Radar, exact: true },
  { href: "/hotcoin/projects", label: "Projects", icon: FolderKanban },
  { href: "/pipeline", label: "Pipeline CRM", icon: Workflow },
  { href: "/alerts", label: "Alerts & Signals", icon: Bell },
  { href: "/settings", label: "Hotcoin Settings", icon: Settings },
];

const HUNTER_ITEMS: NavItem[] = [
  { href: "/hunter", label: "Hunter Dashboard", icon: Sparkles, exact: true },
  { href: "/hunter/discovery", label: "Discovery Runs", icon: Compass },
  { href: "/hunter/opportunities", label: "Opportunities", icon: ClipboardList },
  { href: "/hunter/pipeline", label: "Pipeline CRM", icon: KanbanSquare },
  { href: "/hunter/signals", label: "Signals & Monitoring", icon: Activity },
  { href: "/hunter/settings", label: "Hunter Settings", icon: Settings },
];

function isActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function NavLink({ item, unreadCount, compact }: { item: NavItem; unreadCount: number; compact?: boolean }) {
  const pathname = usePathname();
  const Icon = item.icon;
  const active = isActive(pathname, item);
  return (
    <Link
      href={item.href}
      className={cn(
        "group flex items-center justify-between rounded-md transition-colors",
        compact ? "shrink-0 gap-1.5 px-2.5 py-1.5 text-xs font-medium" : "px-2.5 py-2 text-sm",
        active
          ? "bg-primary/12 text-foreground shadow-[inset_0_0_0_1px_rgba(96,165,250,0.18)]"
          : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
      )}
    >
      <span className="flex items-center gap-2.5">
        <Icon
          className={cn(
            compact ? "h-3.5 w-3.5" : "h-4 w-4",
            active ? "text-primary" : "text-muted-foreground group-hover:text-foreground",
          )}
        />
        {item.label}
      </span>
      {item.badge === "notifications" && unreadCount > 0 ? (
        <span
          className={cn(
            "rounded-full bg-primary font-semibold leading-none text-primary-foreground",
            compact ? "px-1 text-[9px] leading-4" : "px-1.5 py-0.5 text-[10px]",
          )}
        >
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      ) : null}
    </Link>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-2.5 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
      {children}
    </div>
  );
}

export function SidebarNav({ unreadCount, platformName }: { unreadCount: number; platformName: string }) {
  const pathname = usePathname();
  const app = currentApp(pathname);
  return (
    <div className="px-2 py-3">
      <div className="px-1 pb-2">
        <AppSwitcher platformName={platformName} />
      </div>
      <SectionLabel>Platform</SectionLabel>
      <nav className="flex flex-col gap-0.5">
        {GLOBAL_ITEMS.map((item) => (
          <NavLink key={item.href} item={item} unreadCount={unreadCount} />
        ))}
      </nav>
      <SectionLabel>Applications</SectionLabel>
      <nav className="flex flex-col gap-0.5">
        <NavLink
          item={{ href: "/hotcoin", label: "Hotcoin Prospector", icon: Radar, exact: true }}
          unreadCount={0}
        />
        <NavLink
          item={{ href: "/hunter", label: "Web3 Opportunity Hunter", icon: Sparkles, exact: true }}
          unreadCount={0}
        />
      </nav>
      {app.id === "hotcoin" ? (
        <>
          <SectionLabel>Hotcoin Prospector</SectionLabel>
          <nav className="flex flex-col gap-0.5">
            {HOTCOIN_ITEMS.map((item) => (
              <NavLink key={item.href} item={item} unreadCount={unreadCount} />
            ))}
          </nav>
        </>
      ) : null}
      {app.id === "hunter" ? (
        <>
          <SectionLabel>Opportunity Hunter</SectionLabel>
          <nav className="flex flex-col gap-0.5">
            {HUNTER_ITEMS.map((item) => (
              <NavLink key={item.href} item={item} unreadCount={unreadCount} />
            ))}
          </nav>
        </>
      ) : null}
    </div>
  );
}

export function MobileNav({ unreadCount }: { unreadCount: number }) {
  const pathname = usePathname();
  const app = currentApp(pathname);
  const items =
    app.id === "hunter"
      ? [...GLOBAL_ITEMS.slice(0, 1), ...HUNTER_ITEMS.slice(0, 5)]
      : app.id === "hotcoin"
        ? [...GLOBAL_ITEMS.slice(0, 1), ...HOTCOIN_ITEMS.slice(0, 4)]
        : GLOBAL_ITEMS;
  return (
    <nav className="flex items-center gap-1 overflow-x-auto pb-1">
      {items.map((item) => (
        <NavLink key={item.href} item={item} unreadCount={unreadCount} compact />
      ))}
      <Link
        href={app.id === "hunter" ? "/hunter" : app.id === "hotcoin" ? "/hotcoin" : "/"}
        className="ml-auto flex shrink-0 items-center gap-1 rounded-md border border-border/70 px-2 py-1 text-[10px] text-muted-foreground"
      >
        <Globe2 className="h-3 w-3" />
        {app.name}
      </Link>
    </nav>
  );
}
