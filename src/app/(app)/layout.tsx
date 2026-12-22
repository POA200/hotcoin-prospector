import { redirect } from "next/navigation";
import { Search, LogOut } from "lucide-react";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { logoutAction } from "./actions";
import { MobileNav, SidebarNav } from "@/components/layout/nav";
import { inputClass } from "@/components/ui";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const unreadCount = await prisma.notification
    .count({ where: { isRead: false } })
    .catch(() => 0);

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[1800px]">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-border/80 bg-card/40 md:flex">
        <div className="flex h-14 items-center gap-2.5 border-b border-border/70 px-4">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-primary/40 bg-primary/15 text-[10px] font-bold text-primary">
            HP
          </div>
          <div className="leading-tight">
            <div className="text-[13px] font-semibold tracking-tight">Hotcoin Prospector</div>
            <div className="text-[10px] text-muted-foreground">Listing intelligence</div>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          <SidebarNav unreadCount={unreadCount} />
        </div>
        <div className="border-t border-border/70 px-3 py-3">
          <div className="mb-2 truncate text-[11px] text-muted-foreground" title={session.user.email ?? ""}>
            {session.user.email}
          </div>
          <form action={logoutAction}>
            <button
              type="submit"
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </form>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-border/80 bg-background/85 backdrop-blur">
          <div className="flex h-14 items-center gap-3 px-4 md:px-6">
            <form action="/projects" className="relative flex-1 max-w-xl">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                name="q"
                placeholder="Search projects, tickers, contracts, founders, X usernames…"
                className={`${inputClass} h-8 pl-8 text-xs`}
              />
            </form>
            <div className="ml-auto hidden items-center gap-2 text-[11px] text-muted-foreground sm:flex">
              <span className="rounded-md border border-border/70 px-2 py-1">Hotcoin listing partner</span>
            </div>
          </div>
          <div className="border-t border-border/60 px-4 py-1.5 md:hidden">
            <MobileNav unreadCount={unreadCount} />
          </div>
        </header>
        <main className="flex-1 px-4 py-5 md:px-6 md:py-6">{children}</main>
        <footer className="border-t border-border/60 px-4 py-3 text-[10px] text-muted-foreground md:px-6">
          Data is sourced from connected public APIs and manual research. Verify before outreach. AI analysis is clearly separated from verified facts.
        </footer>
      </div>
    </div>
  );
}
