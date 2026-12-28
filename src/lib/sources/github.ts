import { prisma } from "@/lib/prisma";
import { fetchWithStatus } from "@/lib/http";
import { getProviderKey, recordProviderResult } from "@/lib/integrations";
import { inferCategory, type Candidate } from "@/lib/providers";

const GITHUB_API = "https://api.github.com";
const USER_AGENT = "ORBIT-Intelligence/1.0";

export interface GitHubTarget {
  owner: string;
  repo?: string;
  kind: "repo" | "org" | "user";
}

export function parseGitHubUrl(url: string | null | undefined): GitHubTarget | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  let path = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      if (!/(^|\.)github\.com$/i.test(u.hostname)) return null;
      path = u.pathname;
    } catch {
      return null;
    }
  } else if (/^github\.com\//i.test(trimmed)) {
    path = trimmed.replace(/^github\.com\//i, "");
  } else if (!/^[A-Za-z0-9_.-]+\/?[A-Za-z0-9_.-]*$/.test(trimmed)) {
    return null;
  }
  const segments = path.split("/").filter(Boolean);
  if (segments.length === 0) return null;
  const owner = segments[0];
  const reserved = ["orgs", "users", "topics", "search", "explore", "features", "marketplace", "sponsors"];
  if (reserved.includes(owner.toLowerCase())) {
    if ((owner.toLowerCase() === "orgs" || owner.toLowerCase() === "users") && segments[1]) {
      return { owner: segments[1], kind: owner.toLowerCase() === "orgs" ? "org" : "user" };
    }
    return null;
  }
  if (segments.length >= 2 && !["repositories", "projects", "packages"].includes(segments[1].toLowerCase())) {
    const repo = segments[1].replace(/\.git$/i, "");
    return { owner, repo, kind: "repo" };
  }
  return { owner, kind: "user" };
}

async function githubHeaders(): Promise<Record<string, string>> {
  const key = await getProviderKey("github");
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": USER_AGENT,
  };
  if (key) headers.Authorization = `Bearer ${key}`;
  return headers;
}

async function githubGet<T>(
  path: string,
  opts: { ttlMs?: number; timeoutMs?: number } = {},
): Promise<{ ok: boolean; data?: T; status: number; error?: string; rateLimited?: boolean }> {
  const headers = await githubHeaders();
  const res = await fetchWithStatus<T>(`${GITHUB_API}${path}`, {
    headers,
    timeoutMs: opts.timeoutMs ?? 15_000,
    ttlMs: opts.ttlMs ?? 10 * 60_000,
    retries: 1,
  });
  await recordProviderResult("github", {
    ok: res.ok,
    status: res.status,
    error: res.ok ? undefined : res.error,
    latencyMs: res.latencyMs,
  });
  return { ok: res.ok, data: res.data, status: res.status, error: res.error, rateLimited: res.status === 403 || res.status === 429 };
}

export interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  description: string | null;
  homepage: string | null;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  subscribers_count?: number;
  language: string | null;
  archived: boolean;
  fork: boolean;
  pushed_at: string | null;
  created_at: string | null;
  topics?: string[];
  license?: { spdx_id?: string | null; name?: string } | null;
  owner?: { login?: string; type?: string; avatar_url?: string };
}

export interface GitHubUser {
  login: string;
  name?: string | null;
  company?: string | null;
  blog?: string | null;
  location?: string | null;
  email?: string | null;
  bio?: string | null;
  twitter_username?: string | null;
  html_url: string;
  type?: string;
}

interface GitHubCommit {
  sha: string;
  html_url?: string;
  commit?: {
    message?: string;
    author?: { name?: string; date?: string };
  };
  author?: { login?: string; html_url?: string } | null;
}

interface GitHubContributor {
  login?: string;
  html_url?: string;
  contributions?: number;
  type?: string;
}

interface GitHubRelease {
  tag_name?: string;
  name?: string;
  html_url?: string;
  published_at?: string;
  prerelease?: boolean;
}

export interface GitHubAnalysisResult {
  snapshotId: string | null;
  identifier: string | null;
  org: string | null;
  repo: string | null;
  repoUrl: string | null;
  description: string | null;
  stars: number | null;
  forks: number | null;
  openIssues: number | null;
  primaryLanguage: string | null;
  license: string | null;
  archived: boolean | null;
  pushedAt: Date | null;
  createdAt: Date | null;
  commitsLast30d: number | null;
  commitsLast90d: number | null;
  contributorsCount: number | null;
  topContributors: { login: string; url?: string; contributions?: number }[];
  recentReleases: { tag?: string; name?: string; url?: string; publishedAt?: string }[];
  recentCommits: { sha?: string; message?: string; date?: string; url?: string; author?: string }[];
  frontendRepos: { name: string; url: string; language?: string | null; pushedAt?: string | null; description?: string | null }[];
  activityLevel: string;
  error?: string;
  rateLimited?: boolean;
}

function toDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function isFrontendRepo(repo: GitHubRepo): boolean {
  const text = `${repo.name} ${repo.description ?? ""} ${(repo.topics ?? []).join(" ")}`.toLowerCase();
  if (/(frontend|front-end|web|website|landing|ui|dashboard|app|site|docs)/.test(text)) return true;
  return ["TypeScript", "JavaScript", "Vue", "Svelte", "HTML", "CSS", "Astro"].includes(repo.language ?? "");
}

function activityLevelFor(commits30: number | null, pushedAt: Date | null): string {
  if (commits30 !== null && commits30 >= 10) return "HIGH";
  if (commits30 !== null && commits30 >= 1) return "MEDIUM";
  if (pushedAt) {
    const days = (Date.now() - pushedAt.getTime()) / 86_400_000;
    if (days <= 30) return "MEDIUM";
    if (days <= 90) return "LOW";
    return "INACTIVE";
  }
  if (commits30 !== null) return "INACTIVE";
  return "UNKNOWN";
}

function sinceIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

async function countCommits(owner: string, repo: string, days: number): Promise<number | null> {
  const res = await githubGet<GitHubCommit[]>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?since=${encodeURIComponent(sinceIso(days))}&per_page=100`,
    { ttlMs: 10 * 60_000 },
  );
  if (!res.ok || !Array.isArray(res.data)) return null;
  return res.data.length;
}

export async function analyzeGitHubForProject(
  projectId: string,
  githubUrl: string | null | undefined,
): Promise<GitHubAnalysisResult> {
  const result: GitHubAnalysisResult = {
    snapshotId: null,
    identifier: null,
    org: null,
    repo: null,
    repoUrl: null,
    description: null,
    stars: null,
    forks: null,
    openIssues: null,
    primaryLanguage: null,
    license: null,
    archived: null,
    pushedAt: null,
    createdAt: null,
    commitsLast30d: null,
    commitsLast90d: null,
    contributorsCount: null,
    topContributors: [],
    recentReleases: [],
    recentCommits: [],
    frontendRepos: [],
    activityLevel: "UNKNOWN",
  };
  const target = parseGitHubUrl(githubUrl);
  if (!target) {
    result.error = githubUrl ? `Unrecognised GitHub URL: ${githubUrl}` : "No GitHub URL available";
    return result;
  }
  result.org = target.owner;
  result.repo = target.repo ?? null;
  result.identifier = target.repo ? `${target.owner}/${target.repo}` : target.owner;

  let repo: GitHubRepo | null = null;
  let orgRepos: GitHubRepo[] = [];

  if (target.kind === "repo" && target.repo) {
    const res = await githubGet<GitHubRepo>(`/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}`);
    if (!res.ok || !res.data) {
      result.error = res.rateLimited
        ? "GitHub API rate limit reached (configure GITHUB_TOKEN to raise limits)."
        : `GitHub repository lookup failed: ${res.error ?? "unknown error"}`;
      result.rateLimited = res.rateLimited;
      await persistSnapshot(projectId, result);
      return result;
    }
    repo = res.data;
  } else {
    const orgRes = await githubGet<GitHubRepo[]>(
      target.kind === "org"
        ? `/orgs/${encodeURIComponent(target.owner)}/repos?sort=pushed&per_page=30&type=public`
        : `/users/${encodeURIComponent(target.owner)}/repos?sort=pushed&per_page=30&type=owner`,
    );
    if (orgRes.ok && Array.isArray(orgRes.data)) {
      orgRepos = orgRes.data.filter((r) => !r.fork && !r.archived);
      repo = [...orgRepos].sort((a, b) => (b.stargazers_count ?? 0) - (a.stargazers_count ?? 0))[0] ?? null;
      if (!repo) {
        result.error = "No public repositories found for this GitHub account";
      }
    } else {
      result.error = orgRes.rateLimited
        ? "GitHub API rate limit reached (configure GITHUB_TOKEN to raise limits)."
        : `GitHub account lookup failed: ${orgRes.error ?? "unknown error"}`;
      result.rateLimited = orgRes.rateLimited;
    }
  }

  if (repo) {
    const owner = repo.owner?.login ?? target.owner;
    const name = repo.name;
    result.repo = name;
    result.identifier = `${owner}/${name}`;
    result.repoUrl = repo.html_url;
    result.description = repo.description;
    result.stars = repo.stargazers_count ?? null;
    result.forks = repo.forks_count ?? null;
    result.openIssues = repo.open_issues_count ?? null;
    result.primaryLanguage = repo.language;
    result.license = repo.license?.spdx_id ?? repo.license?.name ?? null;
    result.archived = repo.archived;
    result.pushedAt = toDate(repo.pushed_at);
    result.createdAt = toDate(repo.created_at);

    const [commits30, commits90, contributors, releases] = await Promise.all([
      countCommits(owner, name, 30),
      countCommits(owner, name, 90),
      githubGet<GitHubContributor[]>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contributors?per_page=15`,
        { ttlMs: 30 * 60_000 },
      ),
      githubGet<GitHubRelease[]>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/releases?per_page=5`,
        { ttlMs: 30 * 60_000 },
      ),
    ]);

    result.commitsLast30d = commits30;
    result.commitsLast90d = commits90;
    if (contributors.ok && Array.isArray(contributors.data)) {
      result.contributorsCount = contributors.data.length;
      result.topContributors = contributors.data
        .filter((c) => c.login)
        .slice(0, 8)
        .map((c) => ({ login: c.login as string, url: c.html_url, contributions: c.contributions }));
    }
    if (releases.ok && Array.isArray(releases.data)) {
      result.recentReleases = releases.data.slice(0, 5).map((r) => ({
        tag: r.tag_name,
        name: r.name,
        url: r.html_url,
        publishedAt: r.published_at,
      }));
    }

    const commitsRes = await githubGet<GitHubCommit[]>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/commits?per_page=5`,
      { ttlMs: 10 * 60_000 },
    );
    if (commitsRes.ok && Array.isArray(commitsRes.data)) {
      result.recentCommits = commitsRes.data.slice(0, 5).map((c) => ({
        sha: c.sha?.slice(0, 8),
        message: c.commit?.message?.split("\n")[0]?.slice(0, 140),
        date: c.commit?.author?.date,
        url: c.html_url,
        author: c.author?.login ?? c.commit?.author?.name,
      }));
    }
  }

  const repoPool = target.kind === "repo" ? (repo ? [repo] : []) : orgRepos;
  result.frontendRepos = repoPool
    .filter(isFrontendRepo)
    .slice(0, 8)
    .map((r) => ({
      name: r.full_name,
      url: r.html_url,
      language: r.language,
      pushedAt: r.pushed_at,
      description: r.description,
    }));

  result.activityLevel = activityLevelFor(result.commitsLast30d, result.pushedAt);
  if (!result.error) result.error = undefined;
  await persistSnapshot(projectId, result);
  return result;
}

async function persistSnapshot(projectId: string, result: GitHubAnalysisResult): Promise<void> {
  try {
    const row = await prisma.hunterGitHubSnapshot.create({
      data: {
        projectId,
        identifier: result.identifier,
        org: result.org,
        repo: result.repo,
        repoUrl: result.repoUrl,
        description: result.description,
        stars: result.stars,
        forks: result.forks,
        openIssues: result.openIssues,
        primaryLanguage: result.primaryLanguage,
        license: result.license,
        archived: result.archived,
        repoCreatedAt: result.createdAt,
        pushedAt: result.pushedAt,
        commitsLast30d: result.commitsLast30d,
        commitsLast90d: result.commitsLast90d,
        contributorsCount: result.contributorsCount,
        topContributors: result.topContributors as unknown as object,
        recentCommits: result.recentCommits as unknown as object,
        recentReleases: result.recentReleases as unknown as object,
        frontendRepos: result.frontendRepos as unknown as object,
        activityLevel: result.activityLevel,
        sourceUrl: result.repoUrl,
        error: result.error ?? null,
      },
      select: { id: true },
    });
    result.snapshotId = row.id;
  } catch {
    result.snapshotId = null;
  }
}

export interface GitHubContactHint {
  name: string;
  xUsername?: string;
  xProfileUrl?: string;
  email?: string;
  website?: string;
  githubUrl: string;
  roleCategory: string;
  isDecisionMaker: boolean;
  evidence: string;
}

const EXECUTIVE_RE = /\b(founder|co-?founder|ceo|cto|chief|coo|cmo|president|owner|partner|head of|vp|director)\b/i;

export async function discoverGitHubContacts(
  snapshot: Pick<GitHubAnalysisResult, "topContributors" | "org" | "repoUrl">,
  limit = 3,
): Promise<GitHubContactHint[]> {
  const logins = Array.from(new Set(snapshot.topContributors.map((c) => c.login))).slice(0, limit);
  if (logins.length === 0) return [];
  const hints: GitHubContactHint[] = [];
  for (const login of logins) {
    const res = await githubGet<GitHubUser>(`/users/${encodeURIComponent(login)}`, { ttlMs: 30 * 60_000 });
    if (!res.ok || !res.data) continue;
    const user = res.data;
    if (!user.name && !user.twitter_username && !user.email) continue;
    const bio = `${user.bio ?? ""} ${user.company ?? ""}`;
    const isExecutive = EXECUTIVE_RE.test(bio);
    hints.push({
      name: user.name ?? user.login,
      xUsername: user.twitter_username ?? undefined,
      xProfileUrl: user.twitter_username ? `https://x.com/${user.twitter_username}` : undefined,
      email: user.email ?? undefined,
      website: user.blog && /^https?:\/\//i.test(user.blog) ? user.blog : undefined,
      githubUrl: user.html_url,
      roleCategory: isExecutive ? "Founder / Executive" : "Developer / Contributor",
      isDecisionMaker: isExecutive,
      evidence: `Public GitHub profile @${user.login} (${user.html_url})`,
    });
  }
  return hints;
}

export async function discoverGitHubProjects(limit: number): Promise<{
  candidates: Candidate[];
  errors: string[];
  integrationOk: boolean;
}> {
  const errors: string[] = [];
  const since = new Date(Date.now() - 21 * 86_400_000).toISOString().slice(0, 10);
  const queries = [
    `topic:web3 pushed:>${since} stars:>=5`,
    `topic:defi pushed:>${since} stars:>=5`,
    `topic:dapp pushed:>${since} stars:>=5`,
  ];
  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  let integrationOk = false;
  for (const q of queries) {
    if (candidates.length >= limit) break;
    const res = await githubGet<{ items?: GitHubRepo[] }>(
      `/search/repositories?q=${encodeURIComponent(q)}&sort=updated&order=desc&per_page=${Math.min(30, Math.max(5, limit))}`,
      { ttlMs: 30 * 60_000 },
    );
    if (!res.ok || !res.data) {
      errors.push(
        res.rateLimited
          ? "GitHub repository search rate limit reached (configure GITHUB_TOKEN)."
          : `GitHub repository search failed: ${res.error ?? "unknown error"}`,
      );
      if (res.rateLimited) break;
      continue;
    }
    integrationOk = true;
    for (const repo of res.data.items ?? []) {
      if (seen.has(repo.full_name) || repo.fork || repo.archived) continue;
      seen.add(repo.full_name);
      const description = repo.description?.trim() || undefined;
      const website = repo.homepage && /^https?:\/\//i.test(repo.homepage) ? repo.homepage : undefined;
      const sourceUrl = repo.html_url;
      const name = repo.name.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
      const dataSources: Candidate["dataSources"] = [
        {
          field: "github",
          value: `${repo.full_name} · ★ ${repo.stargazers_count} · pushed ${repo.pushed_at?.slice(0, 10) ?? "?"}${description ? ` · ${description}` : ""}`,
          sourceName: "GitHub",
          sourceUrl,
        },
      ];
      if (website) {
        dataSources.push({ field: "website", value: website, sourceName: "GitHub", sourceUrl });
      }
      candidates.push({
        name,
        chains: [],
        category: inferCategory([description, (repo.topics ?? []).join(" "), repo.name]),
        website,
        githubUrl: repo.html_url,
        description,
        logoUrl: repo.owner?.avatar_url,
        tokenStatus: "NO_TOKEN",
        signals: ["github_active_repo"],
        dataSources,
        sources: ["GitHub"],
      });
      if (candidates.length >= limit) break;
    }
  }
  return { candidates, errors, integrationOk };
}
