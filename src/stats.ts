// Pure functions: raw Netlify API records in, aggregate year stats out.
// Runs in the browser (and in node tests). Nothing here talks to the network.

export interface RawDeploy {
  site: string;            // site name (stays in the browser unless the user chooses to show names)
  state: string;           // ready | error | building | skipped ...
  context?: string | null; // production | deploy-preview | branch-deploy
  created_at: string;
  published_at?: string | null;
  deploy_time?: number | null; // seconds
  framework?: string | null;
  title?: string | null;   // commit message
  skipped?: boolean | null;
  error_message?: string | null;
}

export interface RawAgentSession {
  agent?: string | null;   // claude | codex | gemini ...
  model?: string | null;
  tokens?: number | null;
  created_at: string;
  state?: string | null;
}

export interface RawAgentRun {
  site: string;
  created_at: string;
  state?: string | null;
  pr_state?: string | null;
  merge_commit_sha?: string | null;
  sessions: RawAgentSession[];
}

export interface Count { name: string; count: number }

export interface Stats {
  year: number;
  deploys: number;
  production: number;
  previews: number;
  branchDeploys: number;
  failed: number;
  rescues: number;
  rescueMedianMin: number | null;
  months: number[];      // 12, local time
  hours: number[];       // 24, local time
  weekdays: number[];    // 7, Monday first
  daily: number[];       // one entry per day of the year, local time
  activeDays: number;
  longestStreak: number;
  streakEnd: string | null; // YYYY-MM-DD
  busiestDay: { date: string; count: number } | null;
  sites: number;
  topSites: Count[];     // names: only shown/shared when the user allows it
  frameworks: Count[];
  medianBuildSec: number | null;
  fastestBuildSec: number | null;
  nightShare: number;    // 0..1, deploys between 00:00 and 05:59
  weekendShare: number;  // 0..1
  fixShare: number;      // 0..1, commit titles that say fix
  firstDeploy: string | null; // ISO
  agents: {
    runs: number;
    sessions: number;
    merged: number;
    tokens: number;
    byAgent: Count[];
    byModel: Count[];
  };
}

const pad = (n: number) => String(n).padStart(2, "0");
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function tally(xs: string[], limit = 5): Count[] {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, limit);
}

export function longestStreak(days: string[]): { length: number; end: string | null } {
  const set = [...new Set(days)].sort();
  let best = 0, end: string | null = null, run = 0, prev: number | null = null;
  for (const k of set) {
    const t = Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) / 864e5;
    run = prev !== null && t - prev === 1 ? run + 1 : 1;
    if (run > best) { best = run; end = k; }
    prev = t;
  }
  return { length: best, end };
}

const FRAMEWORK_NAMES: Record<string, string> = {
  next: "Next.js", nextjs: "Next.js", astro: "Astro", "react-router": "React Router", remix: "Remix",
  nuxt: "Nuxt", sveltekit: "SvelteKit", vite: "Vite", gatsby: "Gatsby", hugo: "Hugo", eleventy: "Eleventy",
  "tanstack-start": "TanStack Start", angular: "Angular", "create-react-app": "Create React App",
  docusaurus: "Docusaurus", qwik: "Qwik", solid: "SolidStart", vue: "Vue", unknown: "Plain files",
};
export const frameworkName = (f?: string | null) => {
  const k = (f || "unknown").toLowerCase();
  return FRAMEWORK_NAMES[k] ?? k.replace(/(^|[-_ ])(\w)/g, (_, s, c) => (s ? " " : "") + c.toUpperCase());
};

/** A rescue: a failed deploy on a site, followed by a successful deploy of the same site within 48 h. */
function rescues(deploys: RawDeploy[]): number[] {
  const bySite = new Map<string, RawDeploy[]>();
  for (const d of deploys) (bySite.get(d.site) ?? bySite.set(d.site, []).get(d.site)!).push(d);
  const minutes: number[] = [];
  for (const list of bySite.values()) {
    list.sort((a, b) => a.created_at.localeCompare(b.created_at));
    let brokeAt: number | null = null;
    for (const d of list) {
      const t = Date.parse(d.created_at);
      if (d.state === "error") { if (brokeAt === null) brokeAt = t; }
      else if (d.state === "ready" && brokeAt !== null) {
        const m = (t - brokeAt) / 6e4;
        if (m <= 48 * 60) minutes.push(m);
        brokeAt = null;
      }
    }
  }
  return minutes;
}

export function computeStats(allDeploys: RawDeploy[], runs: RawAgentRun[], year: number): Stats {
  const inYear = (iso: string) => new Date(iso).getFullYear() === year;
  const deploys = allDeploys.filter(d => inYear(d.created_at) && !d.skipped && d.state !== "skipped");
  const months = Array(12).fill(0), hours = Array(24).fill(0), weekdays = Array(7).fill(0);
  const days: string[] = [];
  const daily = Array(new Date(year, 1, 29).getDate() === 29 ? 366 : 365).fill(0);
  const jan1 = new Date(year, 0, 1);
  let night = 0, weekend = 0, fix = 0;
  for (const d of deploys) {
    const t = new Date(d.created_at);
    months[t.getMonth()]++; hours[t.getHours()]++; weekdays[(t.getDay() + 6) % 7]++;
    days.push(dayKey(t));
    daily[Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() - jan1.getTime()) / 864e5)]++;
    if (t.getHours() < 6) night++;
    if (t.getDay() === 0 || t.getDay() === 6) weekend++;
    if (/\bfix(e[sd])?\b|\bhotfix\b|\bbug\b/i.test(d.title ?? "")) fix++;
  }
  const n = deploys.length;
  const dayCounts = tally(days, 1)[0];
  const streak = longestStreak(days);
  const ok = deploys.filter(d => d.state === "ready");
  const buildTimes = ok.map(d => d.deploy_time).filter((x): x is number => typeof x === "number" && x > 0);
  const rescueMin = rescues(deploys);
  const yrRuns = runs.filter(r => inYear(r.created_at));
  const sessions = yrRuns.flatMap(r => r.sessions);
  const ctx = (c?: string | null) => c ?? "production";
  return {
    year,
    deploys: n,
    production: deploys.filter(d => ctx(d.context) === "production").length,
    previews: deploys.filter(d => d.context === "deploy-preview").length,
    branchDeploys: deploys.filter(d => d.context === "branch-deploy").length,
    failed: deploys.filter(d => d.state === "error").length,
    rescues: rescueMin.length,
    rescueMedianMin: rescueMin.length ? Math.round(median(rescueMin)!) : null,
    months, hours, weekdays, daily,
    activeDays: new Set(days).size,
    longestStreak: streak.length,
    streakEnd: streak.end,
    busiestDay: dayCounts ? { date: dayCounts.name, count: dayCounts.count } : null,
    sites: new Set(deploys.map(d => d.site)).size,
    topSites: tally(deploys.map(d => d.site), 3),
    frameworks: tally(ok.map(d => frameworkName(d.framework)), 4),
    medianBuildSec: buildTimes.length ? Math.round(median(buildTimes)!) : null,
    fastestBuildSec: buildTimes.length ? Math.min(...buildTimes) : null,
    nightShare: n ? night / n : 0,
    weekendShare: n ? weekend / n : 0,
    fixShare: n ? fix / n : 0,
    firstDeploy: deploys.length ? deploys.map(d => d.created_at).sort()[0] : null,
    agents: {
      runs: yrRuns.length,
      sessions: sessions.length,
      merged: yrRuns.filter(r => r.merge_commit_sha || r.pr_state === "merged").length,
      tokens: sessions.reduce((s, x) => s + (x.tokens ?? 0), 0),
      byAgent: tally(sessions.map(s => (s.agent || "agent").toLowerCase()), 4),
      byModel: tally(sessions.map(s => s.model || "default"), 3),
    },
  };
}

/** The busiest index of a series (first one on ties). */
export const peak = (xs: number[]) => xs.reduce((best, v, i) => (v > xs[best] ? i : best), 0);

/** What leaves the browser for the AI narration and the community pulse: numbers only, no names, no titles. */
export function publicStats(s: Stats) {
  const { topSites, ...rest } = s;
  return { ...rest, topSites: topSites.map(t => ({ name: "", count: t.count })) };
}
export type PublicStats = ReturnType<typeof publicStats>;
