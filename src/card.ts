// Draws the share label as a 1080x1350 PNG with canvas, using the page's own fonts.
import { peak } from "./stats";
import { fill } from "./story";
import type { Year } from "./main";

const C = { kraft: "#B98B5E", kraftDeep: "#7A5534", paper: "#FAFAF6", ink: "#1E1D1B", soft: "#5E5A54", stamp: "#C42B1C", air: "#1D4E9E" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fmt = (n: number) => n.toLocaleString("en-US");

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number) {
  let line = "";
  for (const w of text.split(" ")) {
    const t = line ? line + " " + w : w;
    if (ctx.measureText(t).width > max && line) { ctx.fillText(line, x, y); y += lh; line = w; } else line = t;
  }
  if (line) ctx.fillText(line, x, y);
  return y + lh;
}

export async function saveImage(y: Year) {
  await document.fonts.ready;
  const W = 1080, H = 1350, s = y.stats;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d")!;
  ctx.fillStyle = C.kraft; ctx.fillRect(0, 0, W, H);
  // cardboard grain
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = `rgba(90,60,30,${Math.random() * 0.12})`;
    ctx.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 40, 1);
  }
  // label with airmail border
  const L = { x: 90, y: 80, w: 900, h: 1190 };
  ctx.save(); ctx.shadowColor = "rgba(60,35,12,.45)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 18;
  ctx.fillStyle = C.paper; ctx.fillRect(L.x, L.y, L.w, L.h); ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.rect(L.x, L.y, L.w, L.h); ctx.rect(L.x + 18, L.y + 18, L.w - 36, L.h - 36); ctx.clip("evenodd");
  for (let k = -L.h; k < L.w + L.h; k += 88) {
    [[C.stamp, 0], [C.air, 44]].forEach(([col, off]) => {
      ctx.fillStyle = col as string; ctx.beginPath();
      const x0 = L.x + k + (off as number);
      ctx.moveTo(x0, L.y); ctx.lineTo(x0 + 28, L.y); ctx.lineTo(x0 + 28 - L.h, L.y + L.h); ctx.lineTo(x0 - L.h, L.y + L.h); ctx.fill();
    });
  }
  ctx.restore();

  const X = L.x + 70, R = L.x + L.w - 70;
  ctx.fillStyle = C.soft; ctx.font = "500 24px 'IBM Plex Mono'";
  ctx.fillText(y.sample ? "Sample year" : `Shipped on Netlify in ${s.year}`, X, L.y + 100);
  ctx.textAlign = "right"; ctx.fillText("shipped26", R, L.y + 100); ctx.textAlign = "left";
  ctx.fillStyle = C.ink; ctx.fillRect(X, L.y + 124, R - X, 4);

  ctx.font = "650 44px 'Archivo Variable'";
  ctx.fillText(`${y.firstName} shipped`, X, L.y + 200);
  ctx.font = "850 230px 'Archivo Variable'";
  ctx.fillText(fmt(s.deploys), X - 8, L.y + 400);
  ctx.font = "650 44px 'Archivo Variable'";
  ctx.fillText(`deploys in ${s.year}`, X, L.y + 462);

  // persona stamp
  ctx.save(); ctx.translate(X + 10, L.y + 560); ctx.rotate(-0.08);
  ctx.font = "850 46px 'Archivo Variable'";
  const tw = ctx.measureText(y.story.persona.title).width;
  ctx.strokeStyle = C.stamp; ctx.lineWidth = 6; ctx.strokeRect(-18, -52, tw + 36, 70);
  ctx.fillStyle = C.stamp; ctx.fillText(y.story.persona.title, 0, 0);
  ctx.restore();

  ctx.fillStyle = C.ink; ctx.font = "450 34px 'Archivo Variable'";
  let yy = wrap(ctx, fill(y.story.persona.line, y.pub), X, L.y + 660, R - X, 44);

  const rows: [string, string][] = [
    ["Busiest month", MONTHS[peak(s.months)]],
    ["Longest streak", `${fmt(s.longestStreak)} days`],
    ["Rescues", fmt(s.rescues)],
    ["Agent runs", fmt(s.agents.runs)],
  ];
  yy += 20;
  for (const [k, v] of rows) {
    ctx.font = "600 32px 'Archivo Variable'"; ctx.fillStyle = C.ink; ctx.fillText(k, X, yy);
    ctx.font = "500 28px 'IBM Plex Mono'"; ctx.textAlign = "right"; ctx.fillText(v, R, yy); ctx.textAlign = "left";
    ctx.fillStyle = "rgba(30,29,27,.2)"; ctx.fillRect(X, yy + 16, R - X, 2);
    yy += 58;
  }
  // year code
  const max = Math.max(1, ...s.daily), slot = (R - X) / s.daily.length, top = L.y + L.h - 200;
  ctx.fillStyle = C.ink;
  s.daily.forEach((n, i) => {
    if (!n) return;
    const w = slot * (0.28 + 0.72 * Math.log1p(n) / Math.log1p(max));
    ctx.fillRect(X + i * slot + (slot - w) / 2, top, w, 100);
  });
  ctx.fillStyle = C.soft; ctx.font = "500 22px 'IBM Plex Mono'";
  ctx.fillText(`Each bar is a day in ${s.year}`, X, top + 140);

  const a = document.createElement("a");
  a.download = `shipped-${s.year}.png`;
  a.href = cv.toDataURL("image/png");
  a.click();
}
