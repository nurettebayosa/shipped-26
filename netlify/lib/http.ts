import { createHash } from "node:crypto";
import type { PublicStats } from "../../src/stats";

export const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });

/** A visitor id that changes every day and can't be turned back into an IP address. */
export const visitor = (ip: string) => createHash("sha256").update(`${new Date().toISOString().slice(0, 10)}|${ip}|shipped26`).digest("hex").slice(0, 24);

const isNum = (x: unknown, max = 1e7) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= max;
const isCounts = (x: unknown, n: number) => Array.isArray(x) && x.length === n && x.every(v => isNum(v));
const isList = (x: unknown) => Array.isArray(x) && x.length <= 6 && x.every((c: any) => c && typeof c.name === "string" && c.name.length <= 60 && isNum(c.count));

/** Accept only the numeric shape the browser computes. Anything else is rejected, never stored. */
export function checkStats(s: any): s is PublicStats {
  if (!s || typeof s !== "object") return false;
  const nums = ["deploys", "production", "previews", "branchDeploys", "failed", "rescues", "activeDays", "longestStreak", "sites"];
  if (!nums.every(k => isNum(s[k]))) return false;
  if (!(s.year >= 2020 && s.year <= 2100)) return false;
  if (!(isCounts(s.daily, 365) || isCounts(s.daily, 366))) return false;
  if (!isCounts(s.months, 12) || !isCounts(s.hours, 24) || !isCounts(s.weekdays, 7)) return false;
  if (!["nightShare", "weekendShare", "fixShare"].every(k => isNum(s[k], 1))) return false;
  if (!(s.rescueMedianMin === null || isNum(s.rescueMedianMin))) return false;
  if (!isList(s.frameworks) || !isList(s.topSites)) return false;
  const a = s.agents;
  if (!a || !["runs", "sessions", "merged"].every(k => isNum(a[k])) || !isNum(a.tokens, 1e13) || !isList(a.byAgent) || !isList(a.byModel)) return false;
  return JSON.stringify(s).length < 9000;
}

export async function body(req: Request, max = 12000): Promise<any> {
  const t = await req.text();
  if (t.length > max) throw new Error("too large");
  return JSON.parse(t);
}
