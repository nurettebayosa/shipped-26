import { test } from "node:test";
import assert from "node:assert/strict";
import { computeStats, longestStreak, median, publicStats, type RawDeploy } from "../src/stats.ts";
import { sampleYear } from "../src/sample.ts";

const d = (over: Partial<RawDeploy>): RawDeploy => ({ site: "a", state: "ready", context: "production", created_at: "2026-03-01T10:00:00", ...over });

test("median", () => {
  assert.equal(median([]), null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
});

test("longest streak counts consecutive days across months", () => {
  assert.deepEqual(longestStreak(["2026-01-30", "2026-01-31", "2026-02-01", "2026-02-03"]), { length: 3, end: "2026-02-01" });
  assert.deepEqual(longestStreak([]), { length: 0, end: null });
});

test("only the chosen year counts, skipped deploys do not", () => {
  const s = computeStats([d({}), d({ created_at: "2025-12-31T23:00:00" }), d({ skipped: true }), d({ state: "skipped" })], [], 2026);
  assert.equal(s.deploys, 1);
});

test("a rescue is a failure followed by a success on the same site", () => {
  const s = computeStats([
    d({ state: "error", created_at: "2026-05-01T10:00:00" }),
    d({ state: "error", created_at: "2026-05-01T10:05:00" }),
    d({ site: "b", state: "ready", created_at: "2026-05-01T10:06:00" }),
    d({ state: "ready", created_at: "2026-05-01T10:20:00" }),
  ], [], 2026);
  assert.equal(s.failed, 2);
  assert.equal(s.rescues, 1);
  assert.equal(s.rescueMedianMin, 20);
});

test("a failure that is never fixed is not a rescue", () => {
  const s = computeStats([d({ state: "error" }), d({ site: "b" })], [], 2026);
  assert.equal(s.rescues, 0);
  assert.equal(s.rescueMedianMin, null);
});

test("contexts, night and fix shares", () => {
  const s = computeStats([
    d({ context: "deploy-preview", created_at: "2026-06-06T02:00:00", title: "fix: nav" }),
    d({ context: "branch-deploy", created_at: "2026-06-08T14:00:00", title: "Add a prefix" }),
    d({ context: null, created_at: "2026-06-09T14:00:00" }),
  ], [], 2026);
  assert.deepEqual([s.production, s.previews, s.branchDeploys], [1, 1, 1]);
  assert.equal(s.nightShare, 1 / 3);
  assert.equal(s.fixShare, 1 / 3);   // "prefix" must not count as a fix
  assert.equal(s.weekendShare, 1 / 3); // 6 June 2026 is a Saturday
});

test("agent runs and sessions", () => {
  const s = computeStats([], [
    { site: "a", created_at: "2026-07-01T10:00:00", merge_commit_sha: "abc", sessions: [{ agent: "Claude", tokens: 100, created_at: "2026-07-01T10:00:00" }, { agent: "codex", tokens: 50, created_at: "2026-07-01T10:00:00" }] },
    { site: "a", created_at: "2025-07-01T10:00:00", sessions: [{ agent: "claude", tokens: 999, created_at: "2025-07-01T10:00:00" }] },
  ], 2026);
  assert.equal(s.agents.runs, 1);
  assert.equal(s.agents.merged, 1);
  assert.equal(s.agents.tokens, 150);
  assert.deepEqual(s.agents.byAgent.map(x => x.name), ["claude", "codex"]);
});

test("public stats carry no site names", () => {
  const { deploys, runs } = sampleYear();
  const p = publicStats(computeStats(deploys, runs, 2026));
  assert.ok(p.topSites.every(t => t.name === ""));
  assert.ok(!JSON.stringify(p).includes("pantry-ledger"));
});

test("the sample year is stable and looks like a real year", () => {
  const a = computeStats(sampleYear().deploys, sampleYear().runs, 2026);
  const b = computeStats(sampleYear().deploys, sampleYear().runs, 2026);
  assert.deepEqual(a, b);
  assert.ok(a.deploys > 500 && a.longestStreak >= 23 && a.longestStreak < 35 && a.rescues > 20 && a.agents.runs === 64);
  assert.equal(a.months.reduce((x, y) => x + y, 0), a.deploys);
  assert.equal(a.daily.length, 365);
  assert.equal(a.daily.reduce((x, y) => x + y, 0), a.deploys);
  assert.equal(a.daily.filter(x => x > 0).length, a.activeDays);
});
