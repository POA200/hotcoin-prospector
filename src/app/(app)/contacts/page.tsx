import Link from "next/link";
import {
  AtSign,
  BriefcaseBusiness,
  CheckCircle2,
  ExternalLink,
  Globe,
  Mail,
  Search,
  Send,
  Users,
} from "lucide-react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  Badge,
  Card,
  EmptyState,
  buttonClass,
  dmTone,
  inputClass,
  selectClass,
} from "@/components/ui";
import { TokenLogo } from "@/components/token-logo";
import { DM_LABELS, formatDate, timeAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 40;

function param(sp: Record<string, string | string[] | undefined>, key: string): string | undefined {
  const v = sp[key];
  const raw = Array.isArray(v) ? v[0] : v;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

export default async function UnifiedContactsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = param(sp, "q");
  const app = param(sp, "app") ?? "ALL";
  const page = Math.max(1, Math.floor(Number(param(sp, "page") ?? "1")) || 1);

  const and: Prisma.ContactWhereInput[] = [];
  if (q) {
    and.push({
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { position: { contains: q, mode: "insensitive" } },
        { roleCategory: { contains: q, mode: "insensitive" } },
        { xUsername: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { telegramUsername: { contains: q, mode: "insensitive" } },
        { project: { name: { contains: q, mode: "insensitive" } } },
      ],
    });
  }
  if (app === "DECISION_MAKERS") and.push({ isDecisionMaker: true });
  if (app === "OPEN_DM") and.push({ dmStatus: "OPEN" });
  if (app === "HUNTER") {
    and.push({ OR: [{ hunterOutreaches: { some: {} } }, { hunterDeals: { some: {} } }] });
  }
  if (app === "HOTCOIN") {
    and.push({ outreach: { some: {} } });
  }
  if (app === "BOTH") {
    and.push({ outreach: { some: {} } });
    and.push({ OR: [{ hunterOutreaches: { some: {} } }, { hunterDeals: { some: {} } }] });
  }
  const where: Prisma.ContactWhereInput = and.length ? { AND: and } : {};

  const [contacts, total, totalAll, decisionMakers, openDms] = await Promise.all([
    prisma.contact.findMany({
      where,
      orderBy: [{ isDecisionMaker: "desc" }, { updatedAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        project: { select: { id: true, name: true, ticker: true, logoUrl: true } },
        hunterDeals: { select: { id: true, stage: true } },
        hunterOutreaches: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, status: true, createdAt: true } },
        outreach: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, status: true, createdAt: true } },
      },
    }),
    prisma.contact.count({ where }),
    prisma.contact.count(),
    prisma.contact.count({ where: { isDecisionMaker: true } }),
    prisma.contact.count({ where: { dmStatus: "OPEN" } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const pageLink = (p: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (app !== "ALL") params.set("app", app);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/contacts?${qs}` : "/contacts";
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight md:text-2xl">
            <Users className="h-5 w-5 text-primary" />
            Unified Contacts
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            One shared contact database across Hotcoin Prospector and Opportunity Hunter. The same founder can be
            relevant for an exchange conversation in one application and a design engagement in the other — outreach
            histories remain strictly separate per application.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge tone="muted">{totalAll} contacts</Badge>
          <Badge tone="info">{decisionMakers} decision-makers</Badge>
          <Badge tone="success">{openDms} verified open DM{openDms === 1 ? "" : "s"}</Badge>
        </div>
      </div>

      <Card>
        <form method="get" action="/contacts" className="flex flex-wrap items-end gap-3 p-4">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input name="q" defaultValue={q ?? ""} placeholder="Name, role, project, X handle, email…" className={`${inputClass} pl-8`} />
          </div>
          <select name="app" defaultValue={app} className={`${selectClass} w-56`}>
            <option value="ALL">All contacts</option>
            <option value="DECISION_MAKERS">Decision-makers</option>
            <option value="OPEN_DM">Verified open DM</option>
            <option value="HUNTER">In Hunter CRM</option>
            <option value="HOTCOIN">In Hotcoin outreach</option>
            <option value="BOTH">Active in both apps</option>
          </select>
          <button type="submit" className={buttonClass({ variant: "primary", size: "sm" })}>
            Filter
          </button>
          <Link href="/contacts" className={buttonClass({ variant: "ghost", size: "sm" })}>
            Reset
          </Link>
          <span className="ml-auto text-[11px] text-muted-foreground">{total} matching</span>
        </form>
      </Card>

      <Card>
        {contacts.length === 0 ? (
          <EmptyState
            title="No contacts match"
            description="Contacts are discovered from public GitHub profiles, project directories, manual research and the Hotcoin Prospector workflow."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-xs">
              <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Contact</th>
                  <th className="px-4 py-2.5 font-medium">Project</th>
                  <th className="px-4 py-2.5 font-medium">Public channels</th>
                  <th className="px-4 py-2.5 font-medium">Accessibility</th>
                  <th className="px-4 py-2.5 font-medium">App activity</th>
                  <th className="px-4 py-2.5 font-medium">Last checked</th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((c) => {
                  const hunterActive = c.hunterDeals.length > 0 || c.hunterOutreaches.length > 0;
                  const hotcoinActive = c.outreach.length > 0;
                  return (
                    <tr key={c.id} className="border-b border-border/40 align-top hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <div className="font-medium text-foreground">{c.name}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {c.position ?? "Role unknown"}
                          {c.roleCategory ? ` · ${c.roleCategory}` : ""}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {c.isDecisionMaker ? <Badge tone="info">Decision-maker</Badge> : null}
                          <Badge tone={c.verificationStatus === "VERIFIED" ? "success" : "muted"}>{c.verificationStatus}</Badge>
                          {c.sourceName ? <span className="text-[10px] text-muted-foreground">via {c.sourceName}</span> : null}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Link href={`/projects/${c.project.id}`} className="flex items-center gap-2 hover:text-primary">
                          <TokenLogo src={c.project.logoUrl} name={c.project.name} size={22} />
                          <span>
                            <span className="block font-medium">{c.project.name}</span>
                            {c.project.ticker ? <span className="block font-mono text-[10px] text-muted-foreground">${c.project.ticker}</span> : null}
                          </span>
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-2 text-[11px]">
                          {c.xUsername ? (
                            <a href={c.xProfileUrl ?? `https://x.com/${c.xUsername}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                              <AtSign className="h-3 w-3" />
                              {c.xUsername}
                            </a>
                          ) : null}
                          {c.email ? (
                            <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 text-primary hover:underline">
                              <Mail className="h-3 w-3" />
                              {c.email}
                            </a>
                          ) : null}
                          {c.telegramUsername ? (
                            <a href={c.telegramUrl ?? `https://t.me/${c.telegramUsername}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                              <Send className="h-3 w-3" />
                              {c.telegramUsername}
                            </a>
                          ) : null}
                          {c.linkedinUrl ? (
                            <a href={c.linkedinUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                              <BriefcaseBusiness className="h-3 w-3" />
                              LinkedIn
                            </a>
                          ) : null}
                          {c.contactFormUrl ? (
                            <a href={c.contactFormUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                              <Globe className="h-3 w-3" />
                              Contact form
                            </a>
                          ) : null}
                          {c.sourceUrl ? (
                            <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                              <ExternalLink className="h-3 w-3" />
                              Source
                            </a>
                          ) : null}
                          {!c.xUsername && !c.email && !c.telegramUsername && !c.linkedinUrl && !c.contactFormUrl ? (
                            <span className="text-muted-foreground">No public channel recorded</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={dmTone(c.dmStatus)}>{DM_LABELS[c.dmStatus] ?? c.dmStatus}</Badge>
                        {c.dmEvidenceUrl ? (
                          <a href={c.dmEvidenceUrl} target="_blank" rel="noreferrer" className="mt-1 block text-[10px] text-primary hover:underline">
                            DM evidence
                          </a>
                        ) : (
                          <div className="mt-1 text-[10px] text-muted-foreground">No DM evidence recorded</div>
                        )}
                        <div className="mt-1 text-[10px] text-muted-foreground">
                          {c.verifiedAt ? `Verified ${formatDate(c.verifiedAt)}` : "Not verified"}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5">
                            <Badge tone={hotcoinActive ? "info" : "muted"}>Hotcoin</Badge>
                            <span className="text-[10px] text-muted-foreground">
                              {hotcoinActive ? `Outreach: ${c.outreach[0]?.status ?? "logged"} · ${timeAgo(c.outreach[0]?.createdAt)}` : "No Hotcoin outreach"}
                            </span>
                            <Link href={`/projects/${c.project.id}?tab=contacts`} className="text-[10px] text-primary hover:underline">
                              Open
                            </Link>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Badge tone={hunterActive ? "purple" : "muted"}>Hunter</Badge>
                            <span className="text-[10px] text-muted-foreground">
                              {c.hunterDeals[0] ? `Deal: ${c.hunterDeals[0].stage.replace(/_/g, " ").toLowerCase()}` : c.hunterOutreaches[0] ? `Draft/outreach: ${c.hunterOutreaches[0].status.toLowerCase()}` : "No Hunter outreach"}
                            </span>
                            <Link href={`/hunter/opportunities/${c.project.id}?tab=contacts`} className="text-[10px] text-primary hover:underline">
                              Open
                            </Link>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                        {c.lastCheckedAt ? timeAgo(c.lastCheckedAt) : "—"}
                        <div className="text-[10px]">{c.updatedAt ? timeAgo(c.updatedAt) : ""}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {totalPages > 1 ? (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Link href={pageLink(page - 1)} className={buttonClass({ variant: "outline", size: "sm" })}>
                Previous
              </Link>
            ) : null}
            {page < totalPages ? (
              <Link href={pageLink(page + 1)} className={buttonClass({ variant: "outline", size: "sm" })}>
                Next
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      <Card className="p-3 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
          Relationship separation
        </span>{" "}
        A single contact record can be used by both applications, but conversations, deal stages and outreach history
        are stored separately per application. Never assume a Hotcoin listing conversation implies the same relationship
        for a design or development pitch — check each app&apos;s history individually.
      </Card>
    </div>
  );
}
