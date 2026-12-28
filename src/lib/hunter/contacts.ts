import type { Contact, Project } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { discoverGitHubContacts, type GitHubAnalysisResult } from "@/lib/sources/github";
import type { CoinPaprikaEnrichment } from "@/lib/sources/coinpaprika";
import { xProfileUrl } from "@/lib/utils";

const DECISION_MAKER_RE =
  /\b(founder|co-?founder|ceo|cto|coo|cmo|cpo|chief|president|owner|partner|managing director|head of|vp|vice president|director|product manager|design lead|marketing (manager|lead)|growth (manager|lead)|community (manager|lead)|bd (manager|lead)|business development)\b/i;

const ROLE_RULES: { category: string; re: RegExp }[] = [
  { category: "Founder", re: /\b(founder|co-?founder|ceo|owner|president)\b/i },
  { category: "Technology Leadership", re: /\b(cto|coo|chief technology|chief operating|engineering|developer|blockchain developer)\b/i },
  { category: "Product", re: /\b(product manager|product lead|product|head of product|pm)\b/i },
  { category: "Design", re: /\b(design lead|designer|creative director|head of design|brand)\b/i },
  { category: "Marketing", re: /\b(cmo|marketing|growth lead|growth manager|head of growth|content)\b/i },
  { category: "Community", re: /\b(community manager|community lead|moderator|social media)\b/i },
  { category: "Business Development", re: /\b(bd manager|business development|partnerships|head of bd|bd lead)\b/i },
  { category: "Operations", re: /\b(coo|operations|ops)\b/i },
];

export function classifyRoleCategory(position: string | null | undefined): string {
  if (!position) return "Other";
  for (const rule of ROLE_RULES) {
    if (rule.re.test(position)) return rule.category;
  }
  return "Other";
}

export function isDecisionMakerPosition(position: string | null | undefined): boolean {
  if (!position) return false;
  return DECISION_MAKER_RE.test(position);
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

async function findExistingContact(projectId: string, input: { name?: string; xUsername?: string | null; sourceUrl?: string | null; email?: string | null }): Promise<Contact | null> {
  const ors: Record<string, unknown>[] = [];
  if (input.xUsername) ors.push({ xUsername: { equals: input.xUsername.replace(/^@/, ""), mode: "insensitive" } });
  if (input.sourceUrl) ors.push({ sourceUrl: input.sourceUrl });
  if (input.email) ors.push({ email: { equals: input.email, mode: "insensitive" } });
  if (input.name) {
    ors.push({ name: { contains: input.name, mode: "insensitive" } });
    ors.push({ name: { equals: input.name, mode: "insensitive" } });
  }
  if (ors.length === 0) return null;
  const candidates = await prisma.contact.findMany({ where: { projectId, OR: ors as never }, take: 5 });
  if (input.name) {
    const target = normalizeName(input.name);
    const exact = candidates.find((c) => normalizeName(c.name) === target);
    if (exact) return exact;
    const nameMatch = candidates.find((c) => normalizeName(c.name).includes(target) || target.includes(normalizeName(c.name)));
    if (nameMatch) return nameMatch;
  }
  return candidates[0] ?? null;
}

export interface ContactSyncSummary {
  created: number;
  updated: number;
  githubProfilesChecked: number;
  upCopaprikaTeamConsidered: number;
  errors: string[];
}

export async function syncHunterContacts(
  project: Project,
  sources: {
    github?: GitHubAnalysisResult | null;
    coinpaprika?: CoinPaprikaEnrichment | null;
    discoverGitHubProfiles?: boolean;
  } = {},
): Promise<ContactSyncSummary> {
  const summary: ContactSyncSummary = {
    created: 0,
    updated: 0,
    githubProfilesChecked: 0,
    upCopaprikaTeamConsidered: 0,
    errors: [],
  };
  const now = new Date();

  if (sources.github && (sources.discoverGitHubProfiles ?? true)) {
    try {
      const hints = await discoverGitHubContacts(sources.github, 3);
      summary.githubProfilesChecked = hints.length;
      for (const hint of hints) {
        const existing = await findExistingContact(project.id, {
          name: hint.name,
          xUsername: hint.xUsername,
          sourceUrl: hint.githubUrl,
        });
        if (existing) {
          const patch: Record<string, unknown> = {};
          if (!existing.xUsername && hint.xUsername) {
            patch.xUsername = hint.xUsername;
            patch.xProfileUrl = hint.xProfileUrl;
          }
          if (!existing.email && hint.email) patch.email = hint.email;
          if (!existing.sourceUrl) patch.sourceUrl = hint.githubUrl;
          if (!existing.position && hint.isDecisionMaker) patch.position = "Founder / Executive (per GitHub bio)";
          if (hint.isDecisionMaker && !existing.isDecisionMaker) {
            patch.isDecisionMaker = true;
            patch.roleCategory = hint.roleCategory;
          }
          if (Object.keys(patch).length > 0) {
            await prisma.contact.update({ where: { id: existing.id }, data: patch });
            summary.updated += 1;
          }
          continue;
        }
        await prisma.contact.create({
          data: {
            projectId: project.id,
            name: hint.name,
            position: hint.isDecisionMaker ? "Founder / Executive (per GitHub bio)" : null,
            roleCategory: hint.roleCategory,
            isDecisionMaker: hint.isDecisionMaker,
            xUsername: hint.xUsername ?? null,
            xProfileUrl: hint.xProfileUrl ?? (hint.xUsername ? xProfileUrl(hint.xUsername) : null),
            email: hint.email ?? null,
            otherContact: hint.githubUrl,
            sourceUrl: hint.githubUrl,
            sourceName: "GitHub public profile",
            verificationStatus: "UNVERIFIED",
            dmStatus: "UNKNOWN",
            notes:
              "Contact extracted from a public GitHub contributor profile (name, optional X/email from the public profile). Verify role and relevance before outreach.",
            lastCheckedAt: now,
            verifiedAt: null,
          },
        });
        summary.created += 1;
      }
    } catch (err) {
      summary.errors.push(`GitHub contact discovery failed: ${(err as Error).message}`);
    }
  }

  if (sources.coinpaprika && sources.coinpaprika.team.length > 0) {
    for (const member of sources.coinpaprika.team.slice(0, 8)) {
      summary.upCopaprikaTeamConsidered += 1;
      const position = member.position ?? null;
      const existing = await findExistingContact(project.id, { name: member.name, sourceUrl: sources.coinpaprika.sourceUrl });
      if (existing) {
        if (!existing.position && position) {
          await prisma.contact.update({
            where: { id: existing.id },
            data: {
              position,
              roleCategory: classifyRoleCategory(position),
              isDecisionMaker: existing.isDecisionMaker || isDecisionMakerPosition(position),
              lastCheckedAt: now,
            },
          });
          summary.updated += 1;
        }
        continue;
      }
      await prisma.contact.create({
        data: {
          projectId: project.id,
          name: member.name,
          position,
          roleCategory: classifyRoleCategory(position),
          isDecisionMaker: isDecisionMakerPosition(position),
          sourceUrl: sources.coinpaprika.sourceUrl,
          sourceName: "CoinPaprika directory",
          verificationStatus: "UNVERIFIED",
          dmStatus: "UNKNOWN",
          notes:
            "Team member listed on CoinPaprika's public project directory. Third-party directory data — verify role and contact route independently.",
          lastCheckedAt: now,
          verifiedAt: null,
        },
      });
      summary.created += 1;
    }
  }

  return summary;
}
