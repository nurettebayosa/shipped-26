import "./style.css";
import { computeStats, publicStats, peak, type Stats, type PublicStats, type Count } from "./stats";
import { sampleYear } from "./sample";
import { authorizeUrl, builderHash, readYear, LIMITS } from "./netlify";
import { fallbackStory, fill, type Story } from "./story";
import { code128Svg, yearCodeSvg } from "./barcode";
import { saveImage } from "./card";

const YEAR = 2026;
const CLIENT_ID = import.meta.env.VITE_NETLIFY_CLIENT_ID as string | undefined;
const app = document.getElementById("app")!;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const fmt = (n: number) => n.toLocaleString("en-US");
const pct = (x: number) => `${Math.round(x * 100)}%`;
const hourLabel = (h: number) => (h === 0 ? "midnight" : h === 12 ? "noon" : h < 12 ? `${h} a.m.` : `${h - 12} p.m.`);
const plural = (n: number, one: string, many = one + "s") => (n === 1 ? one : many);
const agentName = (a: string) => ({ claude: "Claude", codex: "Codex", gemini: "Gemini" } as Record<string, string>)[a] ?? a[0].toUpperCase() + a.slice(1);

export interface Year {
  stats: Stats; pub: PublicStats; story: Story; firstName: string; sample: boolean;
  builder?: string; pulse?: { builders: number; shippedMoreThan: number | null; agentFolk: number } | null;
  coverage?: { read: number; total: number };
}

/* ---------------- routing ---------------- */

async function boot() {
  const path = location.pathname;
  const m = path.match(/^\/y\/([a-z0-9]{8})\/?$/);
  if (m) return showCard(m[1]);
  if (path === "/sample") return runSample();

  const hash = new URLSearchParams(location.hash.slice(1));
  const token = hash.get("access_token");
  if (token || hash.get("error")) {
    const ok = hash.get("state") && hash.get("state") === sessionStorage.getItem("oauth_state");
    history.replaceState(null, "", "/");               // the token never stays in the address bar
    sessionStorage.removeItem("oauth_state");
    if (token && ok) return runReal(token);
    return landing(hash.get("error") === "access_denied" ? "You cancelled the Netlify sign-in. Nothing was read." : "That sign-in didn't come from this page, so it was ignored. Try again.");
  }
  landing();
}

/* ---------------- landing ---------------- */

function landing(error?: string) {
  const signIn = CLIENT_ID
    ? `<button class="btn" id="signin">Sign in with Netlify</button>`
    : `<button class="btn" disabled title="Sign-in isn't configured on this deploy">Sign in with Netlify</button>`;
  app.innerHTML = `
    <section class="landing">
      <article class="label">
        <header class="head"><div class="row"><span class="tiny">Parcel 1 of 1</span><span class="tiny">Handle with care</span></div><div class="rule"></div></header>
        <h1 class="title">Shipped<br>'26</h1>
        <p class="caption">Everything you shipped on Netlify this year, printed on one label: deploys, rescues, late nights and the agents that helped.</p>
        <div class="address">
          <b>From</b><span>You, ${YEAR}</span>
          <b>To</b><span>You, ${YEAR + 1}</span>
        </div>
        ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
        <div class="actions">
          ${signIn}
          <a class="btn ghost" href="/sample" id="sample">See a sample year</a>
        </div>
        <div class="rule thin"></div>
        <div class="tiny">${code128Svg("SHIPPED-26", 36)}</div>
      </article>
      <p class="pulse-line" id="pulse" hidden></p>
      <p class="note">Your Netlify sign-in token stays in this browser tab. The page reads your deploys from Netlify directly and only sends anonymous totals to our server. <a href="/privacy">How your data is used</a></p>
    </section>`;
  document.getElementById("signin")?.addEventListener("click", () => {
    const state = crypto.randomUUID();
    sessionStorage.setItem("oauth_state", state);
    location.href = authorizeUrl(CLIENT_ID!, state);
  });
  document.getElementById("sample")!.addEventListener("click", e => { e.preventDefault(); history.pushState(null, "", "/sample"); runSample(); });
  fetch("/api/pulse").then(r => (r.ok ? r.json() : null)).then(p => {
    if (!p || p.builders < 10) return; // a counter that reads "1 builder" looks empty; wait for a crowd
    const el = document.getElementById("pulse")!;
    el.textContent = `${fmt(p.builders)} ${plural(p.builders, "builder has", "builders have")} unwrapped ${fmt(p.deploys)} deploys so far.`;
    el.hidden = false;
  }).catch(() => {});
}

/* ---------------- printing (loading) ---------------- */

function printer() {
  app.innerHTML = `
    <section class="printer" aria-busy="true">
      <div class="slot" aria-hidden="true"></div>
      <div class="paper-out"><article class="label"><header class="head"><div class="tiny">Printing your year</div><div class="rule thin"></div></header><div class="log" id="log"></div></article></div>
    </section>`;
  const log = document.getElementById("log")!;
  const seen = new Set<string>();
  return (line: string, key = line) => {
    let el = log.querySelector<HTMLElement>(`[data-k="${CSS.escape(key)}"]`);
    if (!el) { el = document.createElement("div"); el.dataset.k = key; log.append(el); seen.add(key); }
    el.textContent = line;
  };
}

// The AI caption call takes 10 to 15 s, so the printer counts the seconds instead of looking stuck.
async function tellStory(pub: PublicStats, print?: (line: string, key?: string) => void): Promise<Story> {
  const t0 = Date.now();
  const tick = print && setInterval(() => print(`Writing the captions (${Math.round((Date.now() - t0) / 1000)} s)`, "story"), 1000);
  try {
    return await askStory(pub);
  } finally {
    if (tick) clearInterval(tick);
  }
}

async function askStory(pub: PublicStats): Promise<Story> {
  try {
    const r = await fetch("/api/story", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stats: pub }), signal: AbortSignal.timeout(25000) });
    if (r.ok) return (await r.json()).story as Story;
  } catch { /* fall through */ }
  return fallbackStory(pub);
}

async function runSample() {
  const print = printer();
  print("Unpacking a sample year");
  const { deploys, runs, name } = sampleYear(YEAR);
  const stats = computeStats(deploys, runs, YEAR);
  const pub = publicStats(stats);
  await new Promise(r => setTimeout(r, 500));
  print(`${fmt(stats.deploys)} deploys across ${stats.sites} projects`);
  print("Writing the captions", "story");
  const story = await tellStory(pub, print);
  print(story.by === "template" ? "Captions ready" : "Captions written by AI", "story");
  await new Promise(r => setTimeout(r, 350));
  startStory({ stats, pub, story, firstName: name, sample: true });
}

async function runReal(token: string) {
  const print = printer();
  try {
    const data = await readYear(token, YEAR, p => {
      print(p.note, "note");
      if (p.sites) print(`${fmt(p.sitesDone)} of ${fmt(p.sites)} projects read`, "sites");
      if (p.deploys) print(`${fmt(p.deploys)} deploys found`, "deploys");
      if (p.runs) print(`${fmt(p.runs)} agent ${plural(p.runs, "run")} found`, "runs");
    });
    const stats = computeStats(data.deploys, data.runs, YEAR);
    if (!stats.deploys && !stats.agents.runs) return empty(data.me.firstName);
    const pub = publicStats(stats);
    print("Writing the captions", "story");
    const builder = await builderHash(data.me.id);
    const [story, pulse] = await Promise.all([
      tellStory(pub, print),
      fetch("/api/pulse", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ builder, deploys: stats.deploys, agentRuns: stats.agents.runs, nightShare: stats.nightShare }) })
        .then(r => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    print(story.by === "template" ? "Captions ready" : "Captions written by AI", "story");
    startStory({ stats, pub, story, firstName: data.me.firstName, sample: false, builder, pulse, coverage: { read: data.sitesRead, total: data.sitesTotal } });
  } catch (e) {
    landing((e as Error).message || "Netlify didn't answer. Try again in a minute.");
  }
}

function empty(name: string) {
  app.innerHTML = `
    <article class="label">
      <header class="head"><div class="row"><span class="tiny">Parcel 0 of 0</span><span class="tiny">${YEAR}</span></div><div class="rule"></div></header>
      <h1 class="big word">Nothing shipped yet, ${esc(name)}.</h1>
      <p class="caption">We couldn't find a deploy or an agent run from ${YEAR} on this Netlify account. Deploy anything at all, then come back and it will be on your label.</p>
      <div class="actions"><a class="btn" href="https://app.netlify.com/start">Start a project on Netlify</a><a class="btn ghost" href="/sample">See a sample year</a></div>
    </article>`;
}

/* ---------------- the story ---------------- */

// Every slide is the same artboard with the same five zones, so nothing jumps between slides:
// head (label + rule) / hero (the big thing) / caption / viz (chart, list, barcode) / foot (fine print).
type Zones = { hero: string; caption?: string; viz?: string; foot?: string; extra?: string };
type Slide = { key: string; title: string; zones: () => Zones; after?: (root: HTMLElement) => void };

const hero = (big: string, unit: string, word = false) =>
  `<div class="hero"><div class="big${word ? " word" : ""}">${big}</div><div class="unit">${unit}</div></div>`;

function slides(y: Year): Slide[] {
  const { stats: s, story: st } = y;
  const line = (k: keyof Story["lines"]) => esc(fill(st.lines[k], y.pub));
  const streakRange = (): [number, number] | undefined => {
    if (!s.streakEnd) return;
    const end = Math.round((new Date(s.streakEnd + "T00:00:00").getTime() - new Date(s.year, 0, 1).getTime()) / 864e5);
    return [end - s.longestStreak + 1, end];
  };
  const bars = (xs: number[], top: number, label: string, axis: string) => {
    const max = Math.max(1, ...xs);
    return `<div class="bars" role="img" aria-label="${label}">${xs.map((v, i) => `<i class="${i === top ? "hi" : ""}" style="height:${Math.max(2, (v / max) * 100)}%"></i>`).join("")}</div><div class="axis tiny">${axis}</div>`;
  };
  const legend = (rows: [string, string, string][]) =>
    `<div class="legend">${rows.map(([c, k, v]) => `<i class="sw" style="background:${c}"></i><span>${k}</span><span class="n">${v}</span>`).join("")}</div>`;
  const split = (parts: [number, string][]) => {
    const total = Math.max(1, parts.reduce((a, p) => a + p[0], 0));
    return `<div class="split" aria-hidden="true">${parts.filter(p => p[0]).map(p => `<i style="flex:${p[0] / total};background:${p[1]}"></i>`).join("")}</div>`;
  };
  const AG = ["var(--ink)", "var(--airmail)", "var(--stamp)", "var(--kraft-deep)"];

  return [
    { key: "cover", title: "Your year", zones: () => ({
        hero: `<h1 class="title">Shipped<br>'26</h1>`,
        caption: `<div class="address"><b>To</b><span>${esc(y.firstName)}</span><b>Contents</b><span>${fmt(s.deploys)} ${plural(s.deploys, "deploy")}, ${fmt(s.agents.runs)} agent ${plural(s.agents.runs, "run")}</span></div>`,
        viz: yearCodeSvg(s.daily),
        foot: `Each bar is a day in ${s.year} you shipped something, wider on busier days. Tap to unwrap.` }) },
    { key: "volume", title: "Volume", zones: () => ({
        hero: hero(fmt(s.deploys), `${plural(s.deploys, "deploy")} in ${s.year}`),
        caption: line("volume"),
        viz: split([[s.production, "var(--ink)"], [s.previews, "var(--airmail)"], [s.branchDeploys, "var(--kraft-deep)"]]) +
          legend([["var(--ink)", "Production", fmt(s.production)], ["var(--airmail)", "Deploy previews", fmt(s.previews)], ["var(--kraft-deep)", "Branch deploys", fmt(s.branchDeploys)]]) }) },
    { key: "calendar", title: "Calendar", zones: () => {
        const top = peak(s.months);
        return { hero: hero(MONTHS_LONG[top], `${fmt(s.months[top])} deploys, your busiest month`, true), caption: line("calendar"),
          viz: bars(s.months, top, "Deploys per month", MONTHS.map(m => `<span>${m[0]}</span>`).join("")) }; } },
    { key: "clock", title: "Clock", zones: () => {
        const h = peak(s.hours);
        return { hero: hero(hourLabel(h), "your favourite hour to ship", true), caption: line("clock"),
          viz: bars(s.hours, h, "Deploys by hour of day", "<span>00</span><span>06</span><span>12</span><span>18</span><span>23</span>"),
          foot: `${pct(s.nightShare)} of deploys between midnight and 6 a.m. ${pct(s.weekendShare)} on weekends.` }; } },
    { key: "streak", title: "Streak", zones: () => ({
        hero: hero(fmt(s.longestStreak), `${plural(s.longestStreak, "day")} in a row`), caption: line("streak"),
        viz: yearCodeSvg(s.daily, streakRange()),
        foot: `You shipped on ${fmt(s.activeDays)} of ${s.daily.length} days.${s.busiestDay ? ` Busiest: ${new Date(s.busiestDay.date + "T00:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric" })}, ${fmt(s.busiestDay.count)} deploys.` : ""}` }) },
    { key: "rescues", title: "Rescues", zones: () => ({
        hero: hero(fmt(s.rescues), `broken ${plural(s.rescues, "build")} you brought back`), caption: line("rescues"),
        viz: `<span class="stamp landed big-stamp">${s.rescues ? "Fixed" : "Never broke"}</span>`,
        foot: `${fmt(s.failed)} failed ${plural(s.failed, "deploy")} all year${s.rescueMedianMin !== null ? `. Median time to a green deploy: ${fmt(s.rescueMedianMin)} min` : ""}${s.medianBuildSec ? `. Median build: ${fmt(s.medianBuildSec)} s` : ""}.` }) },
    { key: "stack", title: "Stack", zones: () => {
        const top = s.topSites.filter(t => t.name)[0];
        return { hero: hero(esc(s.frameworks[0]?.name ?? "Plain files"), "ran most of your deploys", true), caption: line("stack"),
          viz: countList(s.frameworks.slice(0, 3)),
          foot: top ? `Most shipped project: ${esc(top.name)}, ${fmt(top.count)} deploys.` : "" }; } },
    { key: "agents", title: "Agents", zones: () => {
        const a = s.agents;
        if (!a.sessions) return { hero: hero(fmt(a.runs), `agent ${plural(a.runs, "run")} on Netlify`), caption: line("agents"),
          foot: `Agent Runners can build a feature from a prompt and hand you a deploy preview. Your ${s.year + 1} label has room.` };
        const tokens = a.tokens >= 1e6 ? `${(a.tokens / 1e6).toFixed(1)} million` : `${fmt(Math.round(a.tokens / 1000))} thousand`;
        return { hero: hero(fmt(a.runs), `agent ${plural(a.runs, "run")} on Netlify`), caption: line("agents"),
          viz: split(a.byAgent.map((x, i) => [x.count, AG[i % 4]] as [number, string])) + legend(a.byAgent.map((x, i) => [AG[i % 4], esc(agentName(x.name)), `${fmt(x.count)} ${plural(x.count, "session")}`])),
          foot: `${fmt(a.merged)} of those runs were merged.${a.tokens ? ` ${tokens} tokens between them.` : ""}` }; } },
    { key: "persona", title: "Verdict", zones: () => ({
        hero: `<div class="hero"><span class="stamp landed small">Inspected</span><div class="big persona">${esc(st.persona.title)}</div></div>`,
        caption: esc(fill(st.persona.line, y.pub)),
        viz: `<div class="forecast"><span class="tiny">Forecast for ${s.year + 1}</span><p>${line("forecast").replace(/^Forecast for \d+:\s*/i, "").replace(/^./, c => c.toUpperCase())}</p></div>`,
        foot: st.by === "template" ? "Captions: hand-written. Numbers: counted by this page." : `Captions: ${esc(st.by)} through Netlify AI Gateway. Numbers: counted by this page.` }) },
    { key: "pulse", title: "You and everyone", zones: () => {
        const p = y.pulse;
        if (y.sample) return { hero: hero("Your turn.", "this was a sample year", true),
          caption: "This was Robin's year, and Robin doesn't exist. Sign in with Netlify to print your own label and see where you land among everyone who unwrapped theirs.",
          viz: CLIENT_ID ? `<button class="btn" id="signin2">Sign in with Netlify</button>` : "" };
        if (!p || p.shippedMoreThan === null) return { hero: hero("First in line.", "the comparison fills in as people unwrap", true),
          caption: `${p && p.builders > 1 ? `You're one of the first ${fmt(p.builders)} builders` : "You're the first builder"} to print their ${s.year}. Come back later to see where you land.` };
        return { hero: hero(pct(p.shippedMoreThan), "of builders who unwrapped shipped less than you"),
          caption: `${fmt(p.builders)} builders have printed their ${s.year} so far. ${fmt(p.agentFolk)} of them shipped with agents.` }; },
      after: root => root.querySelector("#signin2")?.addEventListener("click", () => { history.pushState(null, "", "/"); landing(); document.getElementById("signin")?.click(); }) },
    { key: "share", title: "Your label", zones: () => ({
        hero: `<div class="hero"><div class="unit">${esc(y.firstName)} shipped</div><div class="big">${fmt(s.deploys)}</div><div class="unit">${plural(s.deploys, "deploy")} in ${s.year}</div></div>`,
        caption: esc(fill(st.persona.line, y.pub)),
        viz: `<span class="stamp small">${esc(st.persona.title)}</span>` + legend([["var(--ink)", "Longest streak", `${fmt(s.longestStreak)} ${plural(s.longestStreak, "day")}`], ["var(--stamp)", "Rescues", fmt(s.rescues)], ["var(--airmail)", "Agent runs", fmt(s.agents.runs)]]) + yearCodeSvg(s.daily),
        foot: `<span class="share-foot">${y.sample ? "" : `<label class="toggle"><input type="checkbox" id="names"> Show my project names on the shared link</label>`}<span class="status" id="shareout" role="status">Create a link to share this label, or save it as an image.</span></span>`,
        extra: `<div class="airmail" aria-hidden="true"></div>` }) },
  ];
}

function countList(items: Count[]) {
  if (!items.length) return "";
  return `<div class="list">${items.map(i => `<div class="item"><span>${esc(i.name)}</span><span>${fmt(i.count)}</span></div>`).join("")}</div>`;
}

function labelHtml(y: Year, sl: Slide, n: number, total: number) {
  const z = sl.zones();
  const s = y.stats;
  const tracking = `S26-${String(s.deploys).padStart(4, "0")}-${MONTHS[peak(s.months)].toUpperCase()}`;
  const right = y.sample ? "Sample year" : esc(tracking);
  return `<article class="label tall ${sl.key === "share" ? "share" : ""}" aria-roledescription="slide" aria-label="${n} of ${total}: ${esc(sl.title)}">
      ${z.extra ?? ""}
      <header class="head"><div class="row"><span class="tiny">${esc(sl.title)}</span><span class="tiny">${right}</span></div><div class="rule"></div></header>
      ${z.hero}
      <div class="caption">${z.caption ?? ""}</div>
      <div class="viz">${z.viz ?? ""}</div>
      <div class="fine">${z.foot ?? ""}</div>
    </article>`;
}

function startStory(y: Year) {
  const all = slides(y);
  let i = 0;
  app.innerHTML = `
    <section class="story">
      <div class="progress" aria-hidden="true">${all.map(() => "<i></i>").join("")}</div>
      <div class="stage"></div>
      <div class="controls" id="controls"></div>
    </section>`;
  const stage = app.querySelector<HTMLElement>(".stage")!;
  const controls = document.getElementById("controls")!;
  const bars = [...app.querySelectorAll<HTMLElement>(".progress i")];

  const show = (n: number) => {
    i = Math.max(0, Math.min(all.length - 1, n));
    const slide = all[i], last = i === all.length - 1;
    stage.innerHTML = labelHtml(y, slide, i + 1, all.length) +
      (last ? "" : `<button class="tap prev" aria-label="Previous"></button><button class="tap next" aria-label="Next"></button>`);
    stage.firstElementChild!.classList.add("enter");
    bars.forEach((b, k) => b.classList.toggle("on", k <= i));
    controls.innerHTML = last ? shareControls() :
      `<div class="nav"><button class="btn ghost" id="back" ${i === 0 ? "disabled" : ""}>Back</button><button class="btn" id="next">${i === all.length - 2 ? "Make my label" : "Next"}</button></div>`;
    controls.querySelector("#back")?.addEventListener("click", () => show(i - 1));
    controls.querySelector("#next")?.addEventListener("click", () => show(i + 1));
    stage.querySelector(".tap.prev")?.addEventListener("click", () => show(i - 1));
    stage.querySelector(".tap.next")?.addEventListener("click", () => show(i + 1));
    slide.after?.(stage);
    if (last) wireShare(app, y);
  };
  document.onkeydown = e => {
    if ((e.target as HTMLElement).closest("input,textarea,button")) return;
    if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); show(i + 1); }
    if (e.key === "ArrowLeft") show(i - 1);
  };
  let x0 = 0;
  stage.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; }, { passive: true });
  stage.addEventListener("touchend", e => { const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) show(i + (dx < 0 ? 1 : -1)); });
  show(0);
}

/* ---------------- share ---------------- */

function shareControls() {
  return `<div class="nav three"><button class="btn ghost" id="back">Back</button><button class="btn" id="mklink">Create link</button><button class="btn ghost" id="png">Save image</button></div>`;
}

function wireShare(root: HTMLElement, y: Year) {
  const out = root.querySelector<HTMLElement>("#shareout")!;
  const names = root.querySelector<HTMLInputElement>("#names");
  root.querySelector("#png")!.addEventListener("click", async () => { out.textContent = "Drawing your label"; await saveImage(y); out.textContent = "Saved. Check your downloads."; });
  root.querySelector<HTMLButtonElement>("#mklink")!.addEventListener("click", async e => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true; out.textContent = "Printing your link";
    const stats = { ...y.pub, topSites: names?.checked ? y.stats.topSites : y.pub.topSites };
    try {
      const r = await fetch("/api/share", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stats, story: y.story, firstName: y.firstName, sample: y.sample }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      const url = `${location.origin}/y/${j.id}`;
      out.innerHTML = `<a href="${url}">${esc(url.replace(/^https?:\/\//, ""))}</a>`;
      try { await navigator.clipboard.writeText(url); out.innerHTML += " copied"; } catch { /* clipboard blocked */ }
      if (navigator.share) navigator.share({ title: "Shipped '26", url }).catch(() => {});
    } catch (err) {
      out.textContent = (err as Error).message || "The link couldn't be saved. Try again.";
    } finally { btn.disabled = false; }
  });
}


/* ---------------- a shared label ---------------- */

async function showCard(id: string) {
  app.innerHTML = `<article class="label"><p class="caption">Opening the parcel</p></article>`;
  try {
    const r = await fetch(`/api/share?id=${id}`);
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    const c = j.card;
    const stats = c.stats as Stats;
    const y: Year = { stats, pub: stats as PublicStats, story: c.story, firstName: c.first_name || "Someone", sample: c.sample };
    const s = stats;
    app.innerHTML = `
      <section class="landing">
        <article class="label share card">
          <div class="airmail" aria-hidden="true"></div>
          <header class="head"><div class="row"><span class="tiny">${c.sample ? "Sample year" : `Shipped on Netlify in ${s.year}`}</span><span class="tiny">${esc(id.toUpperCase())}</span></div><div class="rule"></div></header>
          <div><div class="unit">${esc(y.firstName)} shipped</div><div class="big">${fmt(s.deploys)}</div><div class="unit">${plural(s.deploys, "deploy")} in ${s.year}</div></div>
          <span class="stamp landed">${esc(y.story.persona.title)}</span>
          <p class="caption">${esc(fill(y.story.persona.line, y.pub))}</p>
          <div class="legend">
            <i class="sw" style="background:var(--ink)"></i><span>Busiest month</span><span class="n">${MONTHS_LONG[peak(s.months)]}</span>
            <i class="sw" style="background:var(--ink)"></i><span>Favourite hour</span><span class="n">${hourLabel(peak(s.hours))}</span>
            <i class="sw" style="background:var(--ink)"></i><span>Longest streak</span><span class="n">${fmt(s.longestStreak)} ${plural(s.longestStreak, "day")}</span>
            <i class="sw" style="background:var(--stamp)"></i><span>Rescues</span><span class="n">${fmt(s.rescues)}</span>
            <i class="sw" style="background:var(--airmail)"></i><span>Agent runs</span><span class="n">${fmt(s.agents.runs)}</span>
          </div>
          ${countList((s.topSites || []).filter((t: Count) => t.name))}
          
          ${yearCodeSvg(s.daily)}
          <div class="tiny">${code128Svg(`S26-${id.toUpperCase()}`, 30)}</div>
        </article>
        <a class="btn" href="/">Print your own year</a>
      </section>`;
  } catch (e) {
    app.innerHTML = `<article class="label"><p class="error">${esc((e as Error).message || "That label couldn't be opened.")}</p><a class="btn" href="/">Print your own year</a></article>`;
  }
}

window.addEventListener("popstate", () => location.reload());
boot();
export { LIMITS };
