// POST /api/story  { stats }  ->  { story }
// Writes the captions with a model through Netlify AI Gateway. Cached in Netlify Database by rounded stats,
// capped per visitor and per day so the free credits last, and always falls back to hand-written lines.
import type { Config, Context } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { body, checkStats, json, visitor } from "../lib/http";
import { LINE_KEYS, fallbackStory, mergeStory, prompt, storyKey, type Story } from "../../src/story";

const MODEL = process.env.STORY_MODEL || "claude-haiku-5-5";
const DAILY_CAP = Number(process.env.STORY_DAILY_CAP || 150);
const PER_VISITOR = 6;

// The reply should be one JSON object; tolerate code fences or a sentence around it.
function firstJson(text: unknown) {
  const t = String(text ?? "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("no JSON in reply");
  return JSON.parse(t.slice(a, b + 1));
}

const str = { type: "string" };
const obj = (keys: readonly string[]) => ({ type: "object", properties: Object.fromEntries(keys.map(k => [k, str])), required: [...keys], additionalProperties: false });
// Structured output: the reply has to be exactly this shape.
const SCHEMA = { type: "object", properties: { persona: obj(["title", "line"]), lines: obj(LINE_KEYS) }, required: ["persona", "lines"], additionalProperties: false };

async function ask(text: string): Promise<{ raw: any; model: string }> {
  const ctrl = AbortSignal.timeout(20000);
  if (process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_BASE_URL !== "off") {
    const r = await fetch(`${process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com"}/v1/messages`, {
      method: "POST", signal: ctrl,
      headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      // Short captions need little reasoning: low effort, and room for thinking plus the JSON.
      body: JSON.stringify({ model: MODEL, max_tokens: 4000, output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } }, messages: [{ role: "user", content: text }] }),
    });
    if (!r.ok) throw new Error(`model ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const j = await r.json();
    if (j.stop_reason !== "end_turn") throw new Error(`stopped: ${j.stop_reason}`);
    return { raw: firstJson(j.content?.find((c: any) => c.type === "text")?.text), model: MODEL };
  }
  if (process.env.OPENAI_API_KEY) {
    const model = process.env.OPENAI_STORY_MODEL || "gpt-5-mini";
    const r = await fetch(`${process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/chat/completions`.replace("/v1/v1", "/v1"), {
      method: "POST", signal: ctrl,
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({ model, messages: [{ role: "user", content: text }], response_format: { type: "json_object" } }),
    });
    if (!r.ok) throw new Error(`model ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const j = await r.json();
    return { raw: firstJson(j.choices?.[0]?.message?.content), model };
  }
  throw new Error("no model configured");
}

export default async (req: Request, context: Context) => {
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  let stats;
  try { stats = (await body(req)).stats; } catch { return json({ error: "Send JSON with a stats object." }, 400); }
  if (!checkStats(stats)) return json({ error: "Those stats don't look like a year of deploys." }, 400);

  const db = getDatabase();
  const key = storyKey(stats);
  const cached = await db.sql<{ story: Story }>`SELECT story FROM stories WHERE key = ${key}`;
  if (cached[0]) return json({ story: mergeStory(cached[0].story, stats, cached[0].story.by), cached: true });

  const who = visitor(context.ip || "unknown");
  const [{ today, mine }] = await db.sql<{ today: number; mine: number }>`
    SELECT COUNT(*)::int AS today, COUNT(*) FILTER (WHERE visitor = ${who})::int AS mine
    FROM ai_calls WHERE at > NOW() - INTERVAL '1 day'`;
  if (today >= DAILY_CAP || mine >= PER_VISITOR) return json({ story: fallbackStory(stats), limited: true });

  const t0 = Date.now();
  try {
    const { raw, model } = await ask(prompt(stats));
    const story = mergeStory(raw, stats, model);
    await db.sql`INSERT INTO ai_calls (visitor, model, ok, ms) VALUES (${who}, ${model}, ${true}, ${Date.now() - t0})`;
    if (story.by !== "template") {
      // Store the placeholder version, so the cache never holds anyone's exact numbers.
      await db.sql`INSERT INTO stories (key, model, story) VALUES (${key}, ${model}, ${JSON.stringify(story)}::jsonb) ON CONFLICT (key) DO NOTHING`;
    }
    return json({ story });
  } catch (e) {
    await db.sql`INSERT INTO ai_calls (visitor, model, ok, ms) VALUES (${who}, ${MODEL}, ${false}, ${Date.now() - t0})`;
    console.error("story failed:", (e as Error).message);
    return json({ story: fallbackStory(stats), fallback: true });
  }
};

export const config: Config = { path: "/api/story" };
