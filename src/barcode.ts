// Real barcodes, drawn as SVG: a scannable Code 128 for tracking numbers, and the "year code":
// one slot per day, a bar wherever you shipped, thicker on busy days.

const C128 = [
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213","221312","231212","112232","122132","122231","113222","123122","123221","223211","221132","221231","213212","223112","312131","311222","321122","321221","312212","322112","322211","212123","212321","232121","111323","131123","131321","112313","132113","132311","211313","231113","231311","112133","112331","132131","113123","113321","133121","313121","211331","231131","213113","213311","213131","311123","311321","331121","312113","312311","332111","314111","221411","431111","111224","111422","121124","121421","141122","141221","112214","112412","122114","122411","142112","142211","241211","221114","413111","241112","134111","111242","121142","121241","114212","124112","124211","411212","421112","421211","212141","214121","412121","111143","111341","131141","114113","114311","411113","411311","113141","114131","311141","411131","211412","211214","211232","2331112",
];

/** Code 128 set B. Returns bar/space module widths, quiet zones excluded. */
export function code128(text: string): number[] {
  const codes = [104];
  for (const ch of text) {
    const v = ch.charCodeAt(0) - 32;
    if (v < 0 || v > 94) throw new Error("Code 128B: printable ASCII only");
    codes.push(v);
  }
  codes.push(codes.reduce((sum, c, i) => sum + c * (i || 1), 0) % 103, 106);
  return codes.flatMap(c => [...C128[c]].map(Number));
}

export function code128Svg(text: string, height = 44): string {
  const w = code128(text);
  const total = w.reduce((a, b) => a + b, 0);
  let x = 0, rects = "";
  w.forEach((m, i) => { if (i % 2 === 0) rects += `<rect x="${x}" width="${m}" height="${height}"/>`; x += m; });
  return `<svg class="c128" viewBox="0 0 ${total} ${height}" preserveAspectRatio="none" role="img" aria-label="Barcode ${text}" fill="currentColor" width="100%" height="${height}">${rects}</svg>`;
}

/** One slot per day. Empty days are gaps; busy days get wider bars (log scale, so one wild day doesn't flatten the rest). */
export function yearCodeSvg(daily: number[], highlight?: [number, number]): string {
  const max = Math.max(1, ...daily);
  let rects = "";
  daily.forEach((n, i) => {
    if (!n) return;
    const w = 0.28 + 0.72 * Math.log1p(n) / Math.log1p(max);
    const hot = highlight && i >= highlight[0] && i <= highlight[1];
    rects += `<rect x="${(i + (1 - w) / 2).toFixed(2)}" width="${w.toFixed(2)}" height="60"${hot ? ' class="hot"' : ""}/>`;
  });
  return `<svg class="yearcode" viewBox="0 0 ${daily.length} 60" preserveAspectRatio="none" aria-hidden="true" fill="currentColor"><style>.hot{fill:#C42B1C}</style>${rects}</svg>`;
}
