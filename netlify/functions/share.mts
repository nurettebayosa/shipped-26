// POST /api/share { stats, story, firstName?, sample }  -> { id }
// GET  /api/share?id=abc123                               -> { card }
// Share cards live in Netlify Database. Project names are only in `stats.topSites` if the owner switched them on.
import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { randomBytes } from "node:crypto";
import { body, checkStats, json, visitor } from "../lib/http";
import { LINE_KEYS, mergeStory } from "../../src/story";

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const newId = () => [...randomBytes(8)].map(b => ALPHABET[b % ALPHABET.length]).join("");
const cleanName = (x: unknown) => (typeof x === "string" ? x.replace(/[^\p{L}\p{M}' -]/gu, "").trim().slice(0, 24) : "") || null;

export default async (req: Request, context: Context) => {
  const db = getDatabase();
  if (req.method === "GET") {
    const id = new URL(req.url).searchParams.get("id") ?? "";
    if (!/^[a-z0-9]{8}$/.test(id)) return json({ error: "That share link is not valid." }, 400);
    const rows = await db.sql`SELECT id, created_at, first_name, sample, stats, story FROM cards WHERE id = ${id}`;
    if (!rows[0]) return json({ error: "No year with that link. It may have been mistyped." }, 404);
    return json({ card: rows[0] }, 200, { "cache-control": "public, max-age=300" });
  }
  if (req.method !== "POST") return json({ error: "Use GET or POST." }, 405);

  let b;
  try { b = await body(req); } catch { return json({ error: "Send JSON." }, 400); }
  if (!checkStats(b.stats)) return json({ error: "Those stats don't look like a year of deploys." }, 400);
  if (!b.story || typeof b.story !== "object" || !LINE_KEYS.every(k => typeof b.story.lines?.[k] === "string")) return json({ error: "Missing the story." }, 400);
  const story = mergeStory(b.story, b.stats, String(b.story.by ?? "template").slice(0, 40));

  const who = visitor(context.ip || "unknown");
  const [{ n }] = await db.sql<{ n: number }>`SELECT COUNT(*)::int AS n FROM cards WHERE created_at > NOW() - INTERVAL '1 hour' AND stats->>'_v' = ${who}`;
  if (n >= 10) return json({ error: "That's a lot of shares in an hour. Try again later." }, 429);

  const id = newId();
  const stats = { ...b.stats, _v: who };
  await db.sql`INSERT INTO cards (id, first_name, sample, stats, story) VALUES (${id}, ${cleanName(b.firstName)}, ${!!b.sample}, ${JSON.stringify(stats)}::jsonb, ${JSON.stringify(story)}::jsonb)`;
  return json({ id });
};

export const config: Config = { path: "/api/share" };
