"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, Orbit, Radar, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

const APPS = [
  {
    id: "platform",
    name: "ORBIT Platform",
    subtitle: "Unified workspace",
    href: "/",
    icon: Orbit,
  },
  {
    id: "hotcoin",
    name: "Hotcoin Prospector",
    subtitle: "Exchange listing intelligence",
    href: "/hotcoin",
    icon: Radar,
  },
  {
    id: "hunter",
    name: "Web3 Opportunity Hunter",
    subtitle: "Client & service opportunity intelligence",
    href: "/hunter",
    icon: Sparkles,
  },
] as const;

export function currentApp(pathname: string): (typeof APPS)[number] {
  if (pathname === "/hunter" || pathname.startsWith("/hunter/")) return APPS[2];
  if (
    pathname === "/hotcoin" ||
    pathname.startsWith("/hotcoin/") ||
    pathname === "/pipeline" ||
    pathname === "/alerts" ||
    pathname.startsWith("/projects/")
  ) {
    return APPS[1];
  }
  return APPS[0];
}

export function AppSwitcher({ platformName }: { platformName: string }) {
  const pathname = usePathname();
  const active = currentApp(pathname);
  const Icon = active.icon;

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded-md border border-border/80 bg-card/80 px-2.5 py-2 text-left transition-colors hover:border-primary/40 hover:bg-card"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-primary/35 bg-primary/12 text-primary">
            <Icon className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[11px] font-semibold leading-tight text-foreground">{active.name}</span>
            <span className="block truncate text-[9.5px] leading-tight text-muted-foreground">{active.subtitle}</span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          className="z-50 w-64 rounded-lg border border-border bg-popover p-1.5 text-foreground shadow-xl"
        >
          <DropdownMenu.Label className="px-2 py-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            Switch application
          </DropdownMenu.Label>
          {APPS.map((app) => {
            const AppIcon = app.icon;
            const isActive = app.id === active.id;
            return (
              <DropdownMenu.Item key={app.id} asChild>
                <Link
                  href={app.href}
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-2 text-xs outline-none transition-colors",
                    isActive ? "bg-primary/12" : "hover:bg-muted",
                  )}
                >
                  <AppIcon className={cn("mt-0.5 h-4 w-4 shrink-0", isActive ? "text-primary" : "text-muted-foreground")} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 font-medium">
                      {app.name}
                      {isActive ? <Check className="h-3 w-3 text-primary" /> : null}
                    </span>
                    <span className="mt-0.5 block text-[10.5px] text-muted-foreground">{app.subtitle}</span>
                  </span>
                </Link>
              </DropdownMenu.Item>
            );
          })}
          <DropdownMenu.Separator className="my-1 h-px bg-border/70" />
          <div className="px-2 py-1 text-[10px] text-muted-foreground">{platformName} workspace</div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
