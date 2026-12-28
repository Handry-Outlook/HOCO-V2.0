// The level of the chances in Germany, France, Poland and the Baltics. The Nowcast learned from days in the UK and Ireland, where air that looks the same gives far more storms than it does on the continent: there its chances were nearly twice too high.
// So the log odds x of each chance become a + b x + w (c + d x), with w 1 within 35 km of a strike in the last hour and 0 from 65 km. Learned from 32 starts on 29 days (May to September 2026) in all four regions, and checked by leaving days out:
// skill 0.23 to 0.41 in hour 1, 0.09 to 0.22 in hour 2, -0.04 to 0.13 in hour 3; better in every region and hour. The strikes it learned from miss no more lightning there than in England (compared with the satellite's).
export const WHERE = ['Germany', 'France', 'Poland', 'Baltics'];
const FIT = [[-1.389, 1.026, .175, -.145], [-1.008, 1.056, .028, -.309], [-.943, 1, -.283, -.472]];   // a, b, c, d for hours 1, 2 and 3
// maps: one hour each, starting every 15 minutes; isNew: 0 beside live storms to 1 where nothing has come
export function level(maps, isNew) {
  return maps.map((p, i) => { if (!p) return p; const h = Math.min(2, i / 4), n = Math.floor(h), f = h - n, [a, b, c, d] = FIT[n].map((v, j) => v * (1 - f) + FIT[Math.min(2, n + 1)][j] * f), o = new Float32Array(p.length);
    for (let k = 0; k < p.length; k++) { if (p[k] < .002) continue; const v = Math.min(.999, p[k]), x = Math.log(v / (1 - v)), w = 1 - isNew[k]; o[k] = 1 / (1 + Math.exp(-(a + b * x + w * (c + d * x)))); } return o; });
}
// The UK in the cold half of the year. The Nowcast learned from storm days, so in winter showers its chances were several times too high (181 starts from January to March and October to December 2026, checked by leaving days out).
// There the log odds x of a chance become a + b x: every chance shrinks, high ones beside real storms least. At full strength from 15 October to 15 March, fading to nothing by 15 April and up to 15 September, so the storm season stays as it was tested.
const COLD = [[-.84, 1.13], [-.46, 1.22], [-.12, 1.54]];
export function winter(T) { const t = new Date(T * 1000), d = (T - Date.UTC(t.getUTCFullYear(), 0, 1) / 1000) / 86400, up = (a, b) => Math.min(1, Math.max(0, (d - a) / (b - a))); return Math.max(1 - up(74, 105), up(257, 287)); }
export function cold(p, i, s) { if (!p || !s) return p; const h = Math.min(2, i / 4), n = Math.floor(h), f = h - n, [a, b] = COLD[n].map((v, j) => v * (1 - f) + COLD[Math.min(2, n + 1)][j] * f), o = new Float32Array(p.length);
  for (let k = 0; k < p.length; k++) { if (p[k] < .002) { o[k] = p[k] * (1 - s); continue; } const v = Math.min(.999, p[k]), x = Math.log(v / (1 - v)); o[k] = 1 / (1 + Math.exp(-(x + s * Math.min(0, a + (b - 1) * x)))); } return o; }
// Quiet days in the UK, the rest of the year. Where nothing has come yet the chances were about 6 times too high in hour 1 on days that stayed quiet, and more in hours 2 and 3 (283 starts on 123 days, April to October 2026).
// So on a quiet day the log odds x of a chance become a + b x there, only ever lower. Quiet: fewer than 100 strikes on the map in the last 3 hours (fading out by 300), and the other forecast gives 10% or more nowhere (fading out by 0.5% of the map, over the 3 hours).
// That second half keeps the early signal: 11 of the 26 quiet starts that turned stormy within 3 hours are left exactly as they were, 26 May, 3 August, 26 August and 30 August among them, while at least 9 in 10 of the ones that stayed quiet had nothing in it.
// Checked by leaving days out, on the days that stayed quiet: error 1.28 to 1.14 in hour 1, 1.25 to 1.10 in hour 2, 1.29 to 1.09 in hour 3; the area given 10% or more falls to about a third in hour 1 and half in hours 2 and 3. The price: storms that neither the strikes nor the other forecast announce get a lower chance too.
const QUIET = [[-1.81, 1.08], [-.71, 1.24], [-.89, 1.19]];
export function quiet(G, P, second, T) { const u = [second[0], second[4], second[8] || second[7]]; if (!u.every(Boolean)) return 0; let n = 0; for (const p of P) if (p.t >= T - 10800 && p.t < T) { const k = G.cell(p.lat, p.lon); if (k >= 0 && G.isIn(k)) n++; }
  const few = Math.min(1, Math.max(0, (300 - n) / 200)); if (!few) return 0; let all = 0, high = 0; for (const m of u) for (const v of m) if (v >= 0) { all++; if (v >= .1) high++; } return all ? few * Math.max(0, 1 - 100 * high / all / .5) : 0; }
export function calm(p, i, s, isNew) { if (!p || !s) return p; const h = Math.min(2, i / 4), n = Math.floor(h), f = h - n, [a, b] = QUIET[n].map((v, j) => v * (1 - f) + QUIET[Math.min(2, n + 1)][j] * f), o = new Float32Array(p.length);
  for (let k = 0; k < p.length; k++) { const w = s * isNew[k]; if (p[k] < .002) { o[k] = p[k] * (1 - w); continue; } const v = Math.min(.999, p[k]), x = Math.log(v / (1 - v)); o[k] = 1 / (1 + Math.exp(-(x + w * Math.min(0, a + (b - 1) * x)))); } return o; }
