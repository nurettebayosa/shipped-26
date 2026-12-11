import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanLine, fill, mergeStory, placeholders, storyKey, fallbackStory } from "../src/story.ts";
import { computeStats, publicStats } from "../src/stats.ts";
import { sampleYear } from "../src/sample.ts";

const s = publicStats(computeStats(sampleYear().deploys, sampleYear().runs, 2026));
const known = placeholders(s);

test("a model line with its own number is thrown away", () => {
  assert.equal(cleanLine("You shipped 900 times.", known), null);
  assert.equal(cleanLine("You shipped {deploys} times.", known), "You shipped {deploys} times.");
});

test("unknown placeholders, links and long lines are thrown away", () => {
  assert.equal(cleanLine("You beat {everyone}.", known), null);
  assert.equal(cleanLine("See https://x.y", known), null);
  assert.equal(cleanLine("a".repeat(141), known), null);
});

test("em dashes become commas", () => {
  assert.equal(cleanLine("Late nights — good ones.", known), "Late nights, good ones.");
});

test("merge keeps good lines and falls back for bad ones", () => {
  const st = mergeStory({ persona: { title: "The {deploys} Club", line: "Calm under pressure." },
    lines: { volume: "{deploys} deploys, give or take none.", calendar: "In 2026 you peaked." } }, s, "m");
  assert.equal(st.by, "m");
  assert.equal(st.persona.line, "Calm under pressure.");
  assert.notEqual(st.persona.title, "The {deploys} Club");       // no placeholders in a title
  assert.equal(st.lines.volume, "{deploys} deploys, give or take none.");
  assert.equal(st.lines.calendar, fallbackStory(s).lines.calendar); // had a digit
});

test("garbage from the model gives the template story", () => {
  assert.equal(mergeStory(null, s, "m").by, "template");
  assert.equal(mergeStory({ lines: "nope" }, s, "m").by, "template");
});

test("fill puts the real numbers in", () => {
  assert.equal(fill("{deploys} deploys", s), `${s.deploys.toLocaleString("en-US")} deploys`);
});

test("similar years share a cache key, different years do not", () => {
  const near = { ...s, deploys: s.deploys + 3 };
  const far = { ...s, deploys: s.deploys * 3 };
  assert.equal(storyKey(near), storyKey(s));
  assert.notEqual(storyKey(far), storyKey(s));
});
