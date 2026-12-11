// A fictional builder's year, generated from a fixed seed so everyone sees the same sample.
// Dates are built in the viewer's local time, so "favourite hour" reads the same in every timezone.
import type { RawAgentRun, RawDeploy } from "./stats";

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SITES: [string, string, number][] = [
  // name, framework, weight
  ["pantry-ledger", "astro", 30],
  ["moth-and-lamp", "next", 22],
  ["tidepool-docs", "docusaurus", 16],
  ["side-quest-api", "vite", 12],
  ["grandmas-recipes", "eleventy", 8],
  ["fern-status", "sveltekit", 7],
  ["wedding-rsvp", "unknown", 5],
];
const TITLES = [
  "Add pantry search", "fix: date parsing on Safari", "Copy tweaks", "Bump deps", "hotfix: broken nav on mobile",
  "New pricing table", "Refactor auth", "fix typo", "Dark mode", "Image CDN for thumbnails", "Agent: add RSS feed",
  "Move to Netlify Database", "WIP", "fix: 404 on trailing slash", "Holiday banner",
];

export function sampleYear(year = 2026): { deploys: RawDeploy[]; runs: RawAgentRun[]; name: string } {
  const r = rng(2026_12);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const total = SITES.reduce((s, x) => s + x[2], 0);
  const siteOf = () => { let x = r() * total; for (const s of SITES) if ((x -= s[2]) < 0) return s; return SITES[0]; };
  // A busier spring launch and a quiet August.
  const monthWeight = [6, 7, 11, 14, 10, 8, 7, 3, 8, 10, 9, 7];
  // Mostly evenings, a real night-owl streak.
  const hourWeight = [5, 4, 2, 1, 0, 0, 0, 1, 2, 4, 6, 6, 4, 5, 6, 7, 7, 6, 7, 9, 11, 12, 11, 8];
  const weighted = (w: number[]) => { let x = r() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < w.length; i++) if ((x -= w[i]) < 0) return i; return 0; };

  // Active days first (about half the days, busier months more often), then deploys land on them.
  const activeDays: Date[] = [];
  for (let d = new Date(year, 0, 1); d < new Date(year, 11, 11); d.setDate(d.getDate() + 1)) {
    if (r() < 0.16 + monthWeight[d.getMonth()] * 0.03 - (d.getDay() % 6 === 0 ? 0.2 : 0)) activeDays.push(new Date(d));
  }
  const deploys: RawDeploy[] = [];
  for (let i = 0; i < 640; i++) {
    const [site, framework] = siteOf();
    const day = activeDays[Math.floor(r() * activeDays.length)];
    const created = new Date(day.getFullYear(), day.getMonth(), day.getDate(), weighted(hourWeight), Math.floor(r() * 60), Math.floor(r() * 60));
    const ctxRoll = r();
    const context = ctxRoll < 0.27 ? "production" : ctxRoll < 0.9 ? "deploy-preview" : "branch-deploy";
    const failed = r() < 0.06;
    deploys.push({
      site, framework, context,
      state: failed ? "error" : "ready",
      created_at: created.toISOString(),
      deploy_time: failed ? null : Math.round(18 + r() * r() * 160),
      title: pick(TITLES),
    });
  }
  // A 23-day streak in April before a launch.
  for (let d = 0; d < 23; d++) {
    deploys.push({ site: "pantry-ledger", framework: "astro", context: "deploy-preview", state: "ready",
      created_at: new Date(year, 3, 2 + d, 21, 10 + d).toISOString(), deploy_time: 41, title: "Launch prep" });
  }
  // Every failure gets fixed a little later, like real life.
  for (const d of deploys.filter(x => x.state === "error")) {
    const t = new Date(Date.parse(d.created_at) + (6 + r() * 40) * 6e4);
    if (t.getFullYear() === year) deploys.push({ ...d, state: "ready", created_at: t.toISOString(), deploy_time: 37, title: "fix: build" });
  }

  const agents = ["claude", "claude", "claude", "codex", "gemini"];
  const models: Record<string, string> = { claude: "claude-sonnet-5-5", codex: "gpt-6.1-sol", gemini: "gemini-3.8-flash" };
  const runs: RawAgentRun[] = [];
  for (let i = 0; i < 64; i++) {
    const m = 4 + weighted([1, 2, 3, 4, 5, 6, 8, 9]);
    const created = new Date(year, Math.min(m, 11), 1 + Math.floor(r() * 27), 10 + Math.floor(r() * 12));
    const n = 1 + Math.floor(r() * 3);
    const agent = pick(agents);
    runs.push({
      site: siteOf()[0], created_at: created.toISOString(), state: "done",
      merge_commit_sha: r() < 0.7 ? "x" : null,
      sessions: Array.from({ length: n }, () => ({ agent, model: models[agent], tokens: Math.round(20000 + r() * 160000), created_at: created.toISOString(), state: "done" })),
    });
  }
  return { deploys, runs, name: "Robin" };
}
