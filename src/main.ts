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
    if (!p || !p.builders) return;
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

async function tellStory(pub: PublicStats): Promise<Story> {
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
  const story = await tellStory(pub);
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
      tellStory(pub),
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

type Slide = { key: string; html: () => string; after?: (root: HTMLElement) => void };

function slides(y: Year): Slide[] {
  const { stats: s, story: st } = y;
  const line = (k: keyof Story["lines"]) => esc(fill(st.lines[k], y.pub));
  const tracking = `S26-${String(s.deploys).padStart(4, "0")}-${MONTHS[peak(s.months)].toUpperCase()}`;
  const head = (n: string) => `<header class="head"><div class="row"><span class="tiny">${n}</span><span class="tiny">${y.sample ? "Sample year" : esc(tracking)}</span></div><div class="rule"></div></header>`;
  const streakRange = (): [number, number] | undefined => {
    if (!s.streakEnd) return;
    const end = Math.round((new Date(s.streakEnd + "T00:00:00").getTime() - new Date(s.year, 0, 1).getTime()) / 864e5);
    return [end - s.longestStreak + 1, end];
  };
  const list: Slide[] = [
    { key: "cover", html: () => `${head("Your year")}
        <h1 class="title">Shipped<br>'26</h1>
        <div class="address"><b>To</b><span>${esc(y.firstName)}</span><b>Contents</b><span>${fmt(s.deploys)} ${plural(s.deploys, "deploy")}, ${fmt(s.agents.runs)} agent ${plural(s.agents.runs, "run")}</span></div>
        <div class="grow"></div>
        ${yearCodeSvg(s.daily)}
        <p class="fine">That's your ${s.year}. Each bar is a day you shipped something, wider on busier days. Tap to unwrap it.</p>` },
    { key: "volume", html: () => {
        const parts = [["Production", s.production, "var(--ink)"], ["Deploy previews", s.previews, "var(--airmail)"], ["Branch deploys", s.branchDeploys, "var(--kraft-deep)"]] as const;
        const total = Math.max(1, s.production + s.previews + s.branchDeploys);
        return `${head("Volume")}
        <div><div class="big">${fmt(s.deploys)}</div><div class="unit">${plural(s.deploys, "deploy")} in ${s.year}</div></div>
        <p class="caption">${line("volume")}</p>
        <div class="grow"></div>
        <div class="split" aria-hidden="true">${parts.filter(p => p[1]).map(p => `<i style="flex:${p[1] / total};background:${p[2]}"></i>`).join("")}</div>
        <div class="legend">${parts.map(p => `<i class="sw" style="background:${p[2]}"></i><span>${p[0]}</span><span class="n">${fmt(p[1])}</span>`).join("")}</div>`; } },
    { key: "calendar", html: () => {
        const top = peak(s.months), max = Math.max(1, ...s.months);
        return `${head("Calendar")}
        <div><div class="big word">${MONTHS_LONG[top]}</div><div class="unit">${fmt(s.months[top])} deploys, your busiest month</div></div>
        <p class="caption">${line("calendar")}</p>
        <div class="grow"></div>
        <div class="bars" role="img" aria-label="Deploys per month">${s.months.map((v, i) => `<i class="${i === top ? "hi" : ""}" style="height:${(v / max) * 100}%"></i>`).join("")}</div>
        <div class="axis tiny">${MONTHS.map(m => `<span>${m[0]}</span>`).join("")}</div>`; } },
    { key: "clock", html: () => {
        const h = peak(s.hours), max = Math.max(1, ...s.hours);
        return `${head("Clock")}
        <div><div class="big word">${hourLabel(h)}</div><div class="unit">your favourite hour to ship</div></div>
        <p class="caption">${line("clock")}</p>
        <div class="grow"></div>
        <div class="bars" role="img" aria-label="Deploys by hour of day">${s.hours.map((v, i) => `<i class="${i === h ? "hi" : ""}" style="height:${(v / max) * 100}%"></i>`).join("")}</div>
        <div class="axis tiny"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
        <p class="fine">${pct(s.nightShare)} between midnight and 6 a.m. ${pct(s.weekendShare)} on weekends.</p>`; } },
    { key: "streak", html: () => `${head("Streak")}
        <div><div class="big">${fmt(s.longestStreak)}</div><div class="unit">${plural(s.longestStreak, "day")} in a row</div></div>
        <p class="caption">${line("streak")}</p>
        <div class="grow"></div>
        ${yearCodeSvg(s.daily, streakRange())}
        <p class="fine">You shipped on ${fmt(s.activeDays)} of ${s.daily.length} days.${s.busiestDay ? ` Busiest: ${new Date(s.busiestDay.date + "T00:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric" })}, ${fmt(s.busiestDay.count)} deploys.` : ""}</p>` },
    { key: "rescues", html: () => `${head("Rescues")}
        <div><div class="big">${fmt(s.rescues)}</div><div class="unit">broken ${plural(s.rescues, "build")} you brought back</div></div>
        ${s.rescues ? `<span class="stamp landed">Fixed</span>` : `<span class="stamp landed">Never broke</span>`}
        <p class="caption">${line("rescues")}</p>
        <div class="grow"></div>
        <p class="fine">${fmt(s.failed)} failed ${plural(s.failed, "deploy")} all year${s.rescueMedianMin !== null ? `. Median time to a green deploy: ${fmt(s.rescueMedianMin)} min` : ""}${s.medianBuildSec ? `. Median build: ${fmt(s.medianBuildSec)} s` : ""}.</p>` },
    { key: "stack", html: () => `${head("Stack")}
        <div><div class="big word">${esc(s.frameworks[0]?.name ?? "Plain files")}</div><div class="unit">ran most of your deploys</div></div>
        <p class="caption">${line("stack")}</p>
        <div class="grow"></div>
        ${countList("Frameworks", s.frameworks)}
        ${countList(y.sample || y.coverage ? "Most shipped projects" : "", s.topSites.filter(t => t.name))}` },
    { key: "agents", html: () => {
        const a = s.agents, tot = Math.max(1, a.sessions);
        const colors = ["var(--ink)", "var(--airmail)", "var(--stamp)", "var(--kraft-deep)"];
        return `${head("Agents")}
        <div><div class="big">${fmt(a.runs)}</div><div class="unit">agent ${plural(a.runs, "run")} on Netlify</div></div>
        <p class="caption">${line("agents")}</p>
        <div class="grow"></div>
        ${a.sessions ? `<div class="split" aria-hidden="true">${a.byAgent.map((x, i) => `<i style="flex:${x.count / tot};background:${colors[i % 4]}"></i>`).join("")}</div>
        <div class="legend">${a.byAgent.map((x, i) => `<i class="sw" style="background:${colors[i % 4]}"></i><span>${esc(agentName(x.name))}</span><span class="n">${fmt(x.count)} ${plural(x.count, "session")}</span>`).join("")}</div>
        <p class="fine">${fmt(a.merged)} of those runs were merged. ${a.tokens ? `${a.tokens >= 1e6 ? (a.tokens / 1e6).toFixed(1) + " million" : fmt(Math.round(a.tokens / 1000)) + " thousand"} tokens between them.` : ""}</p>` :
        `<p class="fine">Agent Runners can build a feature from a prompt and hand you a deploy preview. Your ${s.year + 1} label has room.</p>`}`; } },
    { key: "persona", html: () => `${head("Verdict")}
        <span class="stamp landed">Inspected</span>
        <div class="big word">${esc(st.persona.title)}</div>
        <p class="caption">${esc(fill(st.persona.line, y.pub))}</p>
        <div class="grow"></div>
        <div class="rule thin"></div>
        <p class="caption">${line("forecast")}</p>
        <p class="tiny">${st.by === "template" ? "Captions: hand-written templates" : `Captions: written by ${esc(st.by)} through Netlify AI Gateway. Numbers: counted by this page.`}</p>` },
    { key: "pulse", html: () => {
        const p = y.pulse;
        if (y.sample) return `${head("You and everyone")}
          <div class="big word">Your turn.</div>
          <p class="caption">This was Robin's year, and Robin doesn't exist. Sign in with Netlify to print your own label and see where you land among everyone who unwrapped theirs.</p>
          <div class="grow"></div>${CLIENT_ID ? `<button class="btn" id="signin2">Sign in with Netlify</button>` : ""}`;
        if (!p || p.shippedMoreThan === null) return `${head("You and everyone")}
          <div class="big word">First in line.</div>
          <p class="caption">You're one of the first ${p ? fmt(p.builders) : ""} builders to unwrap ${s.year}. The comparison fills in as more people print their labels.</p>`;
        return `${head("You and everyone")}
          <div><div class="big">${pct(p.shippedMoreThan)}</div><div class="unit">of builders who unwrapped shipped less than you</div></div>
          <p class="caption">${fmt(p.builders)} builders have printed their ${s.year} so far. ${fmt(p.agentFolk)} of them shipped with agents.</p>`; },
      after: root => root.querySelector("#signin2")?.addEventListener("click", () => { history.pushState(null, "", "/"); landing(); document.getElementById("signin")?.click(); }) },
    { key: "share", html: () => shareHtml(y), after: root => wireShare(root, y) },
  ];
  return list;
}

function countList(title: string, items: Count[]) {
  if (!title || !items.length) return "";
  return `<div class="list"><span class="tiny">${esc(title)}</span>${items.map(i => `<div class="item"><span>${esc(i.name)}</span><span>${fmt(i.count)}</span></div>`).join("")}</div>`;
}

function startStory(y: Year) {
  const all = slides(y);
  let i = 0;
  app.innerHTML = `
    <section class="story">
      <div class="progress" aria-hidden="true">${all.map(() => "<i></i>").join("")}</div>
      <div class="stage"></div>
      <div class="nav"><button class="btn ghost" id="back">Back</button><button class="btn" id="next">Next</button></div>
    </section>`;
  const stage = app.querySelector<HTMLElement>(".stage")!;
  const bars = [...app.querySelectorAll<HTMLElement>(".progress i")];
  const back = document.getElementById("back") as HTMLButtonElement, next = document.getElementById("next") as HTMLButtonElement;

  const show = (n: number) => {
    i = Math.max(0, Math.min(all.length - 1, n));
    const slide = all[i];
    const last = i === all.length - 1;
    stage.innerHTML = `
      <article class="label tall enter" aria-roledescription="slide" aria-label="${i + 1} of ${all.length}">${slide.html()}</article>
      ${last ? "" : `<button class="tap prev" aria-label="Previous"></button><button class="tap next" aria-label="Next"></button>`}`;
    bars.forEach((b, k) => b.classList.toggle("on", k <= i));
    back.disabled = i === 0;
    next.textContent = last ? "Start over" : i === all.length - 2 ? "Make my label" : "Next";
    stage.querySelector(".tap.prev")?.addEventListener("click", () => show(i - 1));
    stage.querySelector(".tap.next")?.addEventListener("click", () => show(i + 1));
    slide.after?.(stage);
  };
  back.onclick = () => show(i - 1);
  next.onclick = () => (i === all.length - 1 ? show(0) : show(i + 1));
  document.onkeydown = e => {
    if ((e.target as HTMLElement).closest("input,textarea")) return;
    if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); show(i + 1); }
    if (e.key === "ArrowLeft") show(i - 1);
  };
  let x0 = 0;
  stage.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; }, { passive: true });
  stage.addEventListener("touchend", e => { const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) show(i + (dx < 0 ? 1 : -1)); });
  show(0);
}

/* ---------------- share ---------------- */

function shareHtml(y: Year) {
  const s = y.stats;
  return `<div class="airmail" aria-hidden="true"></div>
    <header class="head"><div class="row"><span class="tiny">Your label</span><span class="tiny">${y.sample ? "Sample year" : `${s.year}`}</span></div><div class="rule"></div></header>
    <div><div class="unit">${esc(y.firstName)} shipped</div><div class="big">${fmt(s.deploys)}</div><div class="unit">${plural(s.deploys, "deploy")} in ${s.year}</div></div>
    <div class="legend">
      <i class="sw" style="background:var(--stamp)"></i><span>${esc(y.story.persona.title)}</span><span></span>
      <i class="sw" style="background:var(--ink)"></i><span>Longest streak</span><span class="n">${fmt(s.longestStreak)} ${plural(s.longestStreak, "day")}</span>
      <i class="sw" style="background:var(--ink)"></i><span>Rescues</span><span class="n">${fmt(s.rescues)}</span>
      <i class="sw" style="background:var(--airmail)"></i><span>Agent runs</span><span class="n">${fmt(s.agents.runs)}</span>
    </div>
    ${yearCodeSvg(s.daily)}
    <div class="grow"></div>
    <label class="toggle"><input type="checkbox" id="names"> Show my project names on the shared link</label>
    <div class="actions">
      <button class="btn" id="mklink">Create share link</button>
      <button class="btn ghost" id="png">Save as image</button>
    </div>
    <p class="fine" id="shareout" role="status"></p>`;
}

function wireShare(root: HTMLElement, y: Year) {
  const out = root.querySelector<HTMLElement>("#shareout")!;
  const names = root.querySelector<HTMLInputElement>("#names")!;
  if (y.sample) { names.closest("label")!.remove(); }
  root.querySelector("#png")!.addEventListener("click", async () => { out.textContent = "Drawing your label"; await saveImage(y); out.textContent = "Saved. Check your downloads."; });
  root.querySelector<HTMLButtonElement>("#mklink")!.addEventListener("click", async e => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true; out.textContent = "Printing your link";
    const stats = { ...y.pub, topSites: names.checked ? y.stats.topSites : y.pub.topSites };
    try {
      const r = await fetch("/api/share", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stats, story: y.story, firstName: y.firstName, sample: y.sample }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      const url = `${location.origin}/y/${j.id}`;
      out.innerHTML = `Your link: <a href="${url}">${esc(url.replace(/^https?:\/\//, ""))}</a>`;
      try { await navigator.clipboard.writeText(url); out.innerHTML += " (copied)"; } catch { /* clipboard blocked */ }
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
        <article class="label share tall">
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
          ${countList("Most shipped projects", (s.topSites || []).filter((t: Count) => t.name))}
          <div class="grow"></div>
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
