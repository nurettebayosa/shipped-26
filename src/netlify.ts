// Reads the signed-in user's year straight from api.netlify.com, in the browser.
// The OAuth token never leaves this tab: our own functions only ever see the aggregate numbers.
import type { RawAgentRun, RawDeploy } from "./stats";

const API = "https://api.netlify.com/api/v1";
export const LIMITS = { sites: 60, deployPagesPerSite: 12, runs: 120 };

export interface Progress { sites: number; sitesDone: number; deploys: number; runs: number; note: string }
export interface Me { id: string; firstName: string; avatar?: string }

export function authorizeUrl(clientId: string, state: string) {
  const u = new URL("https://app.netlify.com/authorize");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("response_type", "token");
  u.searchParams.set("redirect_uri", location.origin + "/");
  u.searchParams.set("state", state);
  return u.toString();
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function get<T>(token: string, path: string, tries = 4): Promise<T> {
  for (let i = 0; ; i++) {
    const r = await fetch(API + path, { headers: { authorization: `Bearer ${token}` } });
    if (r.ok) return r.json();
    if (r.status === 401) throw new Error("Your Netlify sign-in expired. Sign in again to continue.");
    if ((r.status === 429 || r.status >= 500) && i < tries) {
      await sleep(Number(r.headers.get("retry-after")) * 1000 || 1500 * 2 ** i);
      continue;
    }
    if (r.status === 404 || r.status === 403) return [] as unknown as T; // a feature this team doesn't have
    throw new Error(`Netlify answered ${r.status} for ${path.split("?")[0]}.`);
  }
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

export async function readYear(token: string, year: number, onProgress: (p: Progress) => void) {
  const p: Progress = { sites: 0, sitesDone: 0, deploys: 0, runs: 0, note: "Finding your projects" };
  const tick = (note?: string) => { if (note) p.note = note; onProgress({ ...p }); };
  tick();

  const user = await get<any>(token, "/user");
  const me: Me = { id: String(user.id), firstName: String(user.full_name || user.slug || "").split(/\s+/)[0] || "you", avatar: user.avatar_url };
  const start = new Date(year, 0, 1).getTime(), end = new Date(year + 1, 0, 1).getTime();

  // Sites, most recently touched first. Only the ones updated this year can have deploys this year.
  const sites: any[] = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await get<any[]>(token, `/sites?filter=all&per_page=100&page=${page}`);
    sites.push(...batch);
    if (batch.length < 100) break;
  }
  const active = sites.filter(s => Date.parse(s.updated_at) >= start)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, LIMITS.sites);
  p.sites = active.length; tick(active.length ? "Reading your deploys" : "No projects touched this year");

  const deploys: RawDeploy[] = [];
  await pool(active, 4, async site => {
    for (let page = 1; page <= LIMITS.deployPagesPerSite; page++) {
      const batch = await get<any[]>(token, `/sites/${site.id}/deploys?per_page=100&page=${page}`);
      let older = false;
      for (const d of batch) {
        const t = Date.parse(d.created_at);
        if (t < start) { older = true; continue; }
        if (t >= end) continue;
        deploys.push({
          site: site.name, state: d.state, context: d.context, created_at: d.created_at, published_at: d.published_at,
          deploy_time: d.deploy_time, framework: d.framework, title: d.title, skipped: d.skipped, error_message: d.error_message,
        });
      }
      p.deploys = deploys.length; tick();
      if (older || batch.length < 100) break;
    }
    p.sitesDone++; tick();
  });

  // Agent Runners: runs on every team you belong to, then the sessions (which agent, which model, how many tokens).
  tick("Counting your agent runs");
  const accounts = await get<any[]>(token, "/accounts");
  const runs: RawAgentRun[] = [];
  const siteName = new Map(sites.map(s => [s.id, s.name]));
  for (const acc of accounts) {
    for (let page = 1; page <= 5 && runs.length < LIMITS.runs; page++) {
      const batch = await get<any[]>(token, `/agent_runners?account_id=${acc.id}&from=${Math.floor(start / 1000)}&to=${Math.floor(end / 1000)}&per_page=50&page=${page}`);
      for (const r of batch) {
        if (r.user?.id && String(r.user.id) !== me.id) continue; // your runs, not your teammates'
        if (Date.parse(r.created_at) < start || Date.parse(r.created_at) >= end) continue;
        runs.push({ site: siteName.get(r.site_id) ?? "a project", created_at: r.created_at, state: r.state, pr_state: r.pr_state, merge_commit_sha: r.merge_commit_sha, sessions: [] });
        (runs[runs.length - 1] as any)._id = r.id;
      }
      p.runs = runs.length; tick();
      if (batch.length < 50) break;
    }
  }
  await pool(runs, 4, async run => {
    const sessions = await get<any[]>(token, `/agent_runners/${(run as any)._id}/sessions?per_page=50`);
    run.sessions = sessions.map(s => ({
      agent: s.agent_config?.agent, model: s.agent_config?.model, tokens: s.usage?.total_tokens, created_at: s.created_at, state: s.state,
    }));
    delete (run as any)._id;
  });

  tick("Done");
  return { me, deploys, runs, sitesRead: active.length, sitesTotal: sites.length };
}

/** One-way, so the pulse can count each builder once without knowing who they are. */
export async function builderHash(id: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`shipped26|${id}`));
  return [...new Uint8Array(buf)].slice(0, 16).map(b => b.toString(16).padStart(2, "0")).join("");
}
