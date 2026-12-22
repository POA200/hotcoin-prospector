import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { matchesBlacklist, scoreProject } from "@/lib/scoring";
import { xProfileUrl } from "@/lib/utils";

function preferredLink(project: {
  contacts?: { isDecisionMaker: boolean; dmStatus: string; xUsername: string | null; xProfileUrl: string | null; email: string | null; contactFormUrl: string | null; telegramUrl: string | null; linkedinUrl: string | null }[];
  xAccount: string | null;
  telegram: string | null;
  discord: string | null;
  website: string | null;
}): { channel: string | null; url: string | null } {
  const contacts = [...(project.contacts ?? [])].sort((a, b) => {
    const dm = Number(b.isDecisionMaker) - Number(a.isDecisionMaker);
    if (dm !== 0) return dm;
    return Number(b.dmStatus === "OPEN") - Number(a.dmStatus === "OPEN");
  });
  for (const c of contacts) {
    if (c.xUsername || c.xProfileUrl) {
      return {
        channel: c.dmStatus === "OPEN" ? "X DM (verified open)" : "X profile",
        url: c.xProfileUrl ?? (c.xUsername ? xProfileUrl(c.xUsername) : null),
      };
    }
  }
  for (const c of contacts) {
    if (c.email) return { channel: "Email", url: `mailto:${c.email}` };
  }
  for (const c of contacts) {
    if (c.contactFormUrl) return { channel: "Contact form", url: c.contactFormUrl };
  }
  for (const c of contacts) {
    if (c.telegramUrl) return { channel: "Telegram", url: c.telegramUrl };
    if (c.linkedinUrl) return { channel: "LinkedIn", url: c.linkedinUrl };
  }
  if (project.xAccount) {
    return { channel: "Official X account", url: project.xAccount.startsWith("http") ? project.xAccount : xProfileUrl(project.xAccount) };
  }
  if (project.telegram) {
    return {
      channel: "Telegram",
      url: project.telegram.startsWith("http") ? project.telegram : `https://t.me/${project.telegram.replace(/^@/, "")}`,
    };
  }
  if (project.discord) return { channel: "Discord", url: project.discord.startsWith("http") ? project.discord : null };
  if (project.website) return { channel: "Website", url: project.website };
  return { channel: null, url: null };
}

export async function recalculateProjectScore(projectId: string) {
  const [project, blacklist, settings] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      include: {
        contacts: true,
        listings: true,
        alerts: true,
      },
    }),
    prisma.blacklistEntry.findMany(),
    getSettings(),
  ]);
  if (!project) return null;

  const blacklisted = matchesBlacklist(project, blacklist);
  const result = scoreProject({
    project,
    contacts: project.contacts,
    listings: project.listings,
    alerts: project.alerts,
    blacklisted,
    weights: settings.scoring,
  });

  const best = preferredLink(project);
  const openDms = project.contacts.filter((c) => c.dmStatus === "OPEN");
  const hasEmail = project.contacts.some((c) => c.email);
  const hasForm = project.contacts.some((c) => c.contactFormUrl);
  const hasDecisionMaker = project.contacts.some((c) => c.isDecisionMaker) || Boolean(project.contactPerson);
  const verifiedContacts = project.contacts.filter((c) => c.verificationStatus === "VERIFIED").length;

  let contactAccessibility = "UNKNOWN";
  if (openDms.length > 0) contactAccessibility = "DIRECT_CONTACT";
  else if (hasEmail) contactAccessibility = "EMAIL";
  else if (hasForm) contactAccessibility = "CONTACT_FORM";
  else if (project.xAccount || project.telegram || project.discord || project.contacts.length > 0) {
    contactAccessibility = "COMMUNITY_CONTACT";
  } else if (project.website) contactAccessibility = "NOT_VERIFIED";

  const exclusionReason = result.exclusionReason;

  const updated = await prisma.project.update({
    where: { id: projectId },
    data: {
      leadScore: result.total,
      prospectGrade: result.grade,
      classification: result.classification,
      classificationReason: result.classificationReason,
      scoreBreakdown: result.breakdown as unknown as object,
      qualified: result.qualified,
      exclusionReason,
      hasDecisionMaker,
      verifiedContacts,
      dmOpenCount: openDms.length,
      contactAccessibility,
      bestContactChannel: best.channel,
      bestContactUrl: best.url,
    },
  });
  return { project: updated, score: result };
}

export async function recalculateAllScores(): Promise<number> {
  const rows = await prisma.project.findMany({ select: { id: true } });
  let count = 0;
  for (let i = 0; i < rows.length; i += 8) {
    const batch = rows.slice(i, i + 8);
    await Promise.all(
      batch.map(async (row) => {
        await recalculateProjectScore(row.id);
        count += 1;
      }),
    );
  }
  return count;
}
