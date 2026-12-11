// The words of the story. The model (through Netlify AI Gateway) may write them, but it never writes a number:
// it writes {placeholders}, and this file fills them from the stats. Anything that breaks the rules falls back
// to a hand-written line, so a bad model answer can never put a wrong number on someone's year.
import type { PublicStats } from "./stats";

export const LINE_KEYS = ["volume", "calendar", "clock", "streak", "rescues", "stack", "agents", "forecast"] as const;
export type LineKey = typeof LINE_KEYS[number];
export interface Story { persona: { title: string; line: string }; lines: Record<LineKey, string>; by: string }

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fmt = (n: number) => n.toLocaleString("en-US");
const hourName = (h: number) => (h === 0 ? "midnight" : h === 12 ? "noon" : h < 12 ? `${h} a.m.` : `${h - 12} p.m.`);
const argmax = (xs: number[]) => xs.reduce((b, v, i) => (v > xs[b] ? i : b), 0);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const agentName = (a?: string) => ({ claude: "Claude", codex: "Codex", gemini: "Gemini" } as Record<string, string>)[a ?? ""] ?? (a ? a[0].toUpperCase() + a.slice(1) : "an agent");

export function placeholders(s: PublicStats): Record<string, string> {
  return {
    deploys: fmt(s.deploys), production: fmt(s.production), previews: fmt(s.previews), failed: fmt(s.failed),
    rescues: fmt(s.rescues), rescueMinutes: s.rescueMedianMin === null ? "a while" : `${fmt(s.rescueMedianMin)} minutes`,
    month: MONTHS[argmax(s.months)], hour: hourName(argmax(s.hours)), streak: `${fmt(s.longestStreak)} ${s.longestStreak === 1 ? "day" : "days"}`,
    activeDays: fmt(s.activeDays), sites: fmt(s.sites), framework: s.frameworks[0]?.name ?? "plain files",
    nightShare: pct(s.nightShare), weekendShare: pct(s.weekendShare), fixShare: pct(s.fixShare),
    agentRuns: fmt(s.agents.runs), topAgent: agentName(s.agents.byAgent[0]?.name), merged: fmt(s.agents.merged),
    year: String(s.year), nextYear: String(s.year + 1),
  };
}

const clockLine = (h: number) => h >= 20 || h < 5 ? "When most people log off, you open a pull request." :
  h < 12 ? "Coffee first, then production. In that order, mostly." : "Afternoons were for shipping. Mornings were for thinking about it.";

/** Hand-written lines, used when the model is off, over budget, or breaks a rule. */
export function fallbackStory(s: PublicStats): Story {
  const night = s.nightShare >= 0.15, rescuer = s.rescues >= 10, agentic = s.agents.runs >= 10;
  const title = agentic ? "The Agent Wrangler" : night ? "The Night Shipper" : rescuer ? "The Fixer" : s.deploys > 300 ? "The Steady Hand" : "The Careful Shipper";
  return {
    by: "template",
    persona: {
      title,
      line: agentic ? "You ran a small crew of agents this year and kept them on a short leash." :
        night ? "Your best work went out after dark, when the notifications were quiet." :
        rescuer ? "Things broke. You were the one who made them work again." : "You shipped on a rhythm, and the rhythm held.",
    },
    lines: {
      volume: s.previews === 0 ? "No previews this year. Everything went straight to production." :
        s.previews >= s.production ? "Most of it went out as previews first. {production} made it all the way to production." :
        "Mostly straight to production, with a preview first when it mattered.",
      calendar: "Whatever you were building in {month}, it kept you busy.",
      clock: clockLine(argmax(s.hours)),
      streak: s.longestStreak < 2 ? "One good day at a time. The long streak can wait for {nextYear}." : "That is {streak} straight of something new going out the door.",
      rescues: s.rescues ? "{rescues} builds broke, and each time you had it fixed in a median of {rescueMinutes}." : s.failed === 0 ? "Nothing broke this year, so nothing needed saving." : "{failed} builds broke, and none got a green deploy within two days.",
      stack: "You picked a stack and stuck with it. Your future self says thanks.",
      agents: s.agents.runs ? "{agentRuns} agent runs. {topAgent} did most of the typing." : "No agent runs yet. There is always {nextYear}.",
      forecast: night ? "Forecast for {nextYear}: fewer late nights, same number of deploys. Probably." : "Forecast for {nextYear}: more deploys, same sensible hours. Probably.",
    },
  };
}

const PH = /\{([a-zA-Z]+)\}/g;

/** Keep a model line only if it is short, has no digits of its own, and uses only known placeholders. */
export function cleanLine(line: unknown, known: Record<string, string>, max = 140): string | null {
  if (typeof line !== "string") return null;
  const t = line.trim().replace(/\s+/g, " ").replace(/\s*[–—]\s*/g, ", ");
  if (!t || t.length > max) return null;
  if (/\d/.test(t.replace(PH, ""))) return null;          // a number the code did not provide
  for (const [, k] of t.matchAll(PH)) if (!(k in known)) return null;
  if (/[<>]|https?:/i.test(t)) return null;
  return t;
}

export function mergeStory(model: any, s: PublicStats, by: string): Story {
  const base = fallbackStory(s), known = placeholders(s);
  const title = cleanLine(model?.persona?.title, known, 40);
  const pline = cleanLine(model?.persona?.line, known);
  const lines = { ...base.lines };
  let used = 0;
  for (const k of LINE_KEYS) {
    const c = cleanLine(model?.lines?.[k], known);
    if (c) { lines[k] = c; used++; }
  }
  return { by: used ? by : "template", persona: { title: title && !title.includes("{") ? title : base.persona.title, line: pline ?? base.persona.line }, lines };
}

export const fill = (line: string, s: PublicStats) => {
  const known = placeholders(s);
  return line.replace(PH, (m, k) => known[k] ?? m);
};

/** The model sees rounded, name-free numbers, so similar years share one cached story. */
export function storyKey(s: PublicStats): string {
  const r = (n: number) => (n < 20 ? n : n < 200 ? Math.round(n / 10) * 10 : Math.round(n / 50) * 50);
  return JSON.stringify([
    "v2", s.year, r(s.deploys), r(s.production), r(s.rescues), argmax(s.months), argmax(s.hours), r(s.longestStreak),
    Math.round(s.nightShare * 10), Math.round(s.weekendShare * 10), Math.round(s.fixShare * 10),
    s.frameworks[0]?.name ?? "", r(s.agents.runs), s.agents.byAgent[0]?.name ?? "",
  ]);
}

// What each placeholder means, so the model can't misread a median as a total.
const MEANING: Record<string, string> = {
  deploys: "all deploys this year", production: "deploys that went to production", previews: "deploy previews",
  failed: "builds that failed", rescues: "failed builds followed by a green deploy of the same project within two days",
  rescueMinutes: "median time from a failed build to the next green one (a typical fix, not a total)",
  month: "busiest month", hour: "the hour of day with the most deploys", streak: "longest run of consecutive days with a deploy",
  activeDays: "days with at least one deploy", sites: "projects deployed", framework: "most used framework",
  nightShare: "share of deploys between midnight and 6 a.m.", weekendShare: "share of deploys on weekends",
  fixShare: "share of commit messages that look like fixes", agentRuns: "Netlify agent runs started",
  topAgent: "agent used most", merged: "agent runs whose changes were merged", year: "this year", nextYear: "next year",
};

export function prompt(s: PublicStats): string {
  const k = placeholders(s);
  const facts = Object.entries(k).map(([a, b]) => `{${a}} = ${b}  (${MEANING[a] ?? a})`).join("\n");
  return `You write the captions for a developer's year-in-review of what they shipped on Netlify in ${s.year}.
Voice: warm, dry, specific, a little funny. Plain words. Talk to them as "you". No hype, no exclamation marks, no emoji, no em dashes.

Facts, as placeholders:
${facts}
Extra context (do not quote these numbers): deploy previews ${k.previews}, failed builds ${k.failed}, active days ${k.activeDays}, projects ${k.sites}.

Rules:
- Use only these facts. Do not invent habits, moods, drinks, people or events that are not in them.
- Use each placeholder only for its meaning in brackets.
- Never write a digit. When you need a number, write its {placeholder} exactly as listed.
- Each line is one or two short sentences, at most 120 characters.
- persona.title is 2 to 4 words, like a nickname earned from these facts ("The Night Shipper"). No placeholders in it.
- If there are no agent runs, the agents line gently invites them to try one.
- Each slide already shows its headline number in big type (volume: deploys, calendar: month, clock: hour, streak: streak, rescues: rescues, stack: framework, agents: agentRuns). The caption adds colour; do not repeat that headline.

Return only JSON: {"persona":{"title":"","line":""},"lines":{"volume":"","calendar":"","clock":"","streak":"","rescues":"","stack":"","agents":"","forecast":""}}`;
}
