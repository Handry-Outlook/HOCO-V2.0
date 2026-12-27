// Test page only: a second source for the moving radar (England map, starts on the hour). The first half hour is the live radar's own; from then on the second source comes in, in two ways:
// a fifth of the rain where both have some, and its storms as they are where the moving radar has no rain within about 15 km. On 26 past starts that placed storms better 2 and 3 hours ahead, not in the first hour.
// Files (branch nowcast-extra): r<start>.bin, three pictures (1, 2 and 3 hours after the start) of 309 x 380 points, two numbers of 4 bits in each byte. Between the hours the storms move with the Nowcast's own movement.
import { mesh, sprout, meld } from './radar-nowcast.js?v=31';
const FILES = 'https://raw.githubusercontent.com/Handry-Outlook/HOCO-V2.0/nowcast-extra/', NR = 309, NC = 380, N = NR * NC, W = -10.234, E = 5.471, TOP = Math.asinh(Math.tan(56.578 * Math.PI / 180)), U = 188 / 56;
const clip = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (x) => { x = clip(x, 0, 1); return x * x * (3 - 2 * x); };
const between = (x, X, Y) => { if (x <= X[0]) return Y[0]; for (let i = 1; i < X.length; i++) if (x <= X[i]) return Y[i - 1] + (Y[i] - Y[i - 1]) * (x - X[i - 1]) / (X[i] - X[i - 1]); return Y[Y.length - 1]; };
// its rain is drawn weaker than radar shows it: 32 dBZ there is about 40 here
const RAW = Float32Array.from({ length: 16 }, (_, k) => k ? 12 + 3 * k : 0), AS = RAW.map(v => between(v, [0, 14, 20, 26, 32, 38, 44, 50, 60], [0, 20, 27, 34, 40, 46, 51, 55, 62]));
// a mix of two pictures is always duller than either: this gives the strong cores back (dBZ of the mix 1, 3, 5 ... 61)
const BACK = [0, 1, 1, 3, 7, 10, 13, 16, 19, 21, 24, 26, 29, 31, 34, 36, 38, 41, 43, 46, 48, 50, 52, 54, 57, 59, 62, 64, 66, 67, 69], back = (v) => { const x = clip((v - 1) / 2, 0, 29.99), k = x | 0; return BACK[k] + (BACK[k + 1] - BACK[k]) * (x - k); };
let list = null; const kept = new Map(), name = (t) => new Date(t * 1000).toISOString().slice(0, 13).replace(/\D/g, '');
export const load = (T, region) => region !== 'England' || !(T > 0) ? Promise.resolve(null) : Promise.race([new Promise(r => setTimeout(() => r(null), 6000)), (async () => {
  const t = Math.floor(T / 3600) * 3600, n = name(t), all = await (list ||= fetch(FILES + 'radar.json').then(r => r.json()).catch(() => list = null)); if (!all?.includes(n)) return null;
  if (!kept.has(n)) kept.set(n, fetch(`${FILES}r${n}.bin`).then(r => new Response(r.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()).then(b => b.byteLength === 3 * N ? { t, d: new Uint8Array(b) } : null).catch(() => { kept.delete(n); return null; }));
  return kept.get(n);
})().catch(() => null)]);

// at(gx, gy): the newest radar picture at a point of zoom z. Returns (i, j, v) => v for the screen pixels, all in the tiles' own units, or null when it changes nothing.
export function mixer(P, flow, lead, win, Wd, Hd, at) {
  if (!P) return null; const on = ease((lead - 30) / 60), lag = (P.t - flow.t) / 60; if (!on) return null;
  const { z, gx0, gx1, gy0, gy1 } = win, S = 256 * 2 ** z, ax = 360 / S / (E - W) * NC, bx = (-180 - W) / (E - W) * NC - .5, ky = NC / ((E - W) * Math.PI / 180), Y0 = (TOP - Math.PI) * ky - .5, ay = 2 * Math.PI / S * ky;   // from a point at zoom z to a place in the files
  if (gx1 * ax + bx < 0 || gx0 * ax + bx > NC || gy1 * ay + Y0 < 0 || gy0 * ay + Y0 > NR) return null;
  const px = (gx1 - gx0) / Wd, km = 40075 * .6 / S, s = Math.max(1, Math.min(12, Math.round(2.2 / (px * km)))), C = Math.ceil(Wd / s) + 2, R = Math.ceil(Hd / s) + 2, box = { z, gx0, gx1: gx0 + C * s * px, gy0, gy1: gy0 + R * s * px };
  // where the Nowcast's own moving rain is, on a coarse grid that reaches further than the screen
  const c = Math.max(2.8 / km, px), e = Math.ceil(16 / km / c) + 1, nc = Math.ceil((box.gx1 - gx0) / c) + 2 * e, nr = Math.ceil((box.gy1 - gy0) / c) + 2 * e, far = { z, gx0: gx0 - e * c, gy0: gy0 - e * c, gx1: gx0 - e * c + nc * c, gy1: gy0 - e * c + nr * c }, m = mesh(flow, lead, far, nc, nr), A = new Float32Array(nc), B = new Float32Array(nc), D = new Float32Array(nc), NEW = sprout(nc, nr, far, flow.rain, lead), I = new Float64Array((nc + 1) * (nr + 1));
  for (let j = 0; j < nr; j++) { m.x(j, A); m.y(j, B); m.z(j, D); let sum = 0; for (let i = 0; i < nc; i++) { let v = at(far.gx0 + (i + .5) * c - A[i], far.gy0 + (j + .5) * c - B[i]); v = meld(v + D[i] * Math.min(1, v / 40), NEW ? NEW[j * nc + i] : 0); sum += v >= 20 * U ? 1 : 0; I[(j + 1) * (nc + 1) + i + 1] = I[j * (nc + 1) + i + 1] + sum; } }
  const w = Math.max(1, Math.round(15 / km / c)), near = (gx, gy) => { const i = Math.floor((gx - far.gx0) / c), j = Math.floor((gy - far.gy0) / c), a = clip(i - w, 0, nc), b = clip(i + w + 1, 0, nc), d = clip(j - w, 0, nr), f = clip(j + w + 1, 0, nr), q = nc + 1; return b > a && f > d ? Math.min(1, 12 * (I[f * q + b] - I[d * q + b] - I[f * q + a] + I[d * q + a]) / (2 * w + 1) ** 2) : 0; };
  // the pictures before and after this time, each carried along to it, with a quick change halfway
  const h = clip((lead - lag) / 60 - 1, 0, 2), k0 = Math.min(1, Math.floor(h)), f1 = ease((h - k0 - .3) / .4), here = mesh(flow, lead, box, C, R), use = [[k0, 1 - f1], [k0 + 1, f1]].filter(x => x[1] > 0).map(([k, a]) => [k * N, a, mesh(flow, Math.max(1, Math.round(lag + 60 * (k + 1))), box, C, R)]);
  const F = new Float32Array(C * R), G = new Float32Array(C * R), O = new Float32Array(C * R), X0 = new Float32Array(C), Y1 = new Float32Array(C), X2 = new Float32Array(C), Y2 = new Float32Array(C); let any = false;
  for (let j = 0; j < R; j++) { here.x(j, X0); here.y(j, Y1); const gy = gy0 + (j * s + .5) * px;
    for (let i = 0; i < C; i++) { const x = (gx0 + (i * s + .5) * px) * ax + bx, y = gy * ay + Y0; O[j * C + i] = on * ease(Math.min(x, y, NC - 1 - x, NR - 1 - y) / 14); }   // fades out within 40 km of the edge of the files
    for (const [o, a, to] of use) { to.x(j, X2); to.y(j, Y2); for (let i = 0; i < C; i++) { const q = j * C + i; if (!O[q]) continue; const x = (gx0 + (i * s + .5) * px + X2[i] - X0[i]) * ax + bx, y = (gy + Y2[i] - Y1[i]) * ay + Y0, x0 = Math.floor(x), y0 = Math.floor(y); if (x0 < 0 || y0 < 0 || x0 > NC - 2 || y0 > NR - 2) continue;
      const p = o + y0 * NC + x0, u = x - x0, v = y - y0, d0 = P.d[p], d1 = P.d[p + 1], d2 = P.d[p + NC], d3 = P.d[p + NC + 1]; if (!(d0 | d1 | d2 | d3)) continue; const w0 = (1 - u) * (1 - v), w1 = u * (1 - v), w2 = (1 - u) * v, w3 = u * v; any = true;
      F[q] += a * (AS[d0 & 15] * w0 + AS[d1 & 15] * w1 + AS[d2 & 15] * w2 + AS[d3 & 15] * w3); G[q] += a * (RAW[d0 >> 4] * w0 + RAW[d1 >> 4] * w1 + RAW[d2 >> 4] * w2 + RAW[d3 >> 4] * w3); } }
    for (let i = 0; i < C; i++) { const q = j * C + i; if (G[q]) G[q] *= 1 - near(gx0 + (i * s + .5) * px, gy); } }
  if (!any) return null;
  return (i, j, v) => { const x = i / s, y = j / s, a = x | 0, b = y | 0, q = b * C + a, u = x - a, t = y - b, w0 = (1 - u) * (1 - t), w1 = u * (1 - t), w2 = (1 - u) * t, w3 = u * t, o = O[q] * w0 + O[q + 1] * w1 + O[q + C] * w2 + O[q + C + 1] * w3; if (!o) return v;
    const f = F[q] * w0 + F[q + 1] * w1 + F[q + C] * w2 + F[q + C + 1] * w3, g = G[q] * w0 + G[q + 1] * w1 + G[q + C] * w2 + G[q + C + 1] * w3, n = v / U; if (n < 1 && f < 3 && !g) return v; const mix = .8 * n + .2 * f; return ((1 - o) * n + o * Math.max(mix > .5 ? back(mix) : 0, g)) * U; };
}
