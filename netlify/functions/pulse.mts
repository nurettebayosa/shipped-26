// POST /api/pulse { builder, deploys, agentRuns, nightShare } -> where this year sits among everyone who unwrapped
// GET  /api/pulse                                              -> totals for the landing page
// `builder` is a one-way hash made in the browser from the Netlify user id; it only stops double counting.
import type { Config } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { body, json } from "../lib/http";

export default async (req: Request) => {
  const db = getDatabase();
  if (req.method === "GET") {
    const [t] = await db.sql<{ builders: number; deploys: number; agents: number }>`
      SELECT COUNT(*)::int AS builders, COALESCE(SUM(deploys),0)::int AS deploys, COALESCE(SUM(agent_runs),0)::int AS agents FROM pulse`;
    return json(t, 200, { "cache-control": "public, max-age=60" });
  }
  if (req.method !== "POST") return json({ error: "Use GET or POST." }, 405);
  let b;
  try { b = await body(req, 500); } catch { return json({ error: "Send JSON." }, 400); }
  const ok = typeof b.builder === "string" && /^[a-f0-9]{32}$/.test(b.builder)
    && Number.isInteger(b.deploys) && b.deploys >= 0 && b.deploys < 1e6
    && Number.isInteger(b.agentRuns) && b.agentRuns >= 0 && b.agentRuns < 1e6
    && typeof b.nightShare === "number" && b.nightShare >= 0 && b.nightShare <= 1;
  if (!ok) return json({ error: "That doesn't look like a year of deploys." }, 400);

  await db.sql`INSERT INTO pulse (builder, deploys, agent_runs, night_share) VALUES (${b.builder}, ${b.deploys}, ${b.agentRuns}, ${b.nightShare})
    ON CONFLICT (builder) DO UPDATE SET deploys = EXCLUDED.deploys, agent_runs = EXCLUDED.agent_runs, night_share = EXCLUDED.night_share, updated_at = NOW()`;
  const [r] = await db.sql<{ builders: number; below: number; owls: number; agentFolk: number }>`
    SELECT COUNT(*)::int AS builders,
           COUNT(*) FILTER (WHERE deploys < ${b.deploys})::int AS below,
           COUNT(*) FILTER (WHERE night_share > ${b.nightShare})::int AS owls,
           COUNT(*) FILTER (WHERE agent_runs > 0)::int AS "agentFolk"
    FROM pulse`;
  const others = r.builders - 1;
  return json({ builders: r.builders, shippedMoreThan: others > 0 ? r.below / others : null, agentFolk: r.agentFolk });
};

export const config: Config = { path: "/api/pulse" };
