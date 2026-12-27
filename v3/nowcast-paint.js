// One picture of the Radar Nowcast: every pixel is looked up once in the newest radar picture, back along the storm track. It uses nothing of the page, so it can also run in a helper (nowcast-painter.js).
import { mesh, sprout, meld, wane, tune, MIX, MELT } from './radar-nowcast.js?v=32';
import * as R2 from './nowcast-radar2.js?v=9';
import { joiner } from './nowcast-join.js?v=2';
const RING = [6, 2, 3, -7, -6, -4, -4, 7, 13, -8, -10, -12, -13, 9, 9, 13, 1, 16, 17, 3], WIDE = [14, 5, 6, -17, -15, -9, -10, 16, 24, -14, -19, 23, -25, -20, 20, 25, 1, 33, -34, 3];   // ten points 4 to 12 km away, and ten 11 to 25 km away, in radar pixels at the sharpest zoom
// every pixel of one picture of the Radar Nowcast (a function of its own: browsers make it faster)
function look({ m, sx, sy, X1, Y1, Z1, B1, Q1, NEW, JOIN, SEC, T, TW, maxX, maxY, z, Wd, Hd, I }) {
  const e = 2 ** (z - 7), ring = Int32Array.from(RING, v => Math.round(v * e)), broad = Int32Array.from(WIDE, v => Math.round(v * e)), val = (x, y) => x < 0 || y < 0 || x > maxX || y > maxY ? 0 : T[(y + 1) * TW + x + 1];
  for (let j = 0; j < Hd; j++) { m.x(j, X1); m.y(j, Y1); m.z(j, Z1); m.b(j, B1); m.q?.(j, Q1); const row = j * Wd, y1 = sy[j];
    for (let i = 0; i < Wd; i++) { const fx = sx[i] - X1[i], fy = y1 - Y1[i], x0 = Math.floor(fx), y0 = Math.floor(fy), nw = NEW ? NEW[row + i] : 0; let a = 0, b = 0, c = 0, d = 0; if (x0 >= -1 && y0 >= -1 && x0 <= maxX && y0 <= maxY) { const k = (y0 + 1) * TW + x0 + 1; a = T[k]; b = T[k + 1]; c = T[k + TW]; d = T[k + TW + 1]; }
      if (!SEC && !JOIN && !(a | b | c | d || nw > 0 || B1[i] > .1)) continue; let v = 0;
      if (a | b | c | d || nw > 0 || B1[i] > .01) { const wx = fx - x0, wy = fy - y0; v = (a * (1 - wx) + b * wx) * (1 - wy) + (c * (1 - wx) + d * wx) * wy;
      if (B1[i] > .01) { let s = 0; for (let q = 0; q < 20; q += 2) s += val(x0 + ring[q], y0 + ring[q + 1]); const f = Math.min(.75, B1[i] * MIX); v = v * (1 - f) + s / 10 * f; if (B1[i] * MELT > .05) { s = 0; for (let q = 0; q < 20; q += 2) s += val(x0 + broad[q], y0 + broad[q + 1]); s = 125 * (1 - Math.exp(-s / 500)) * Math.min(1, B1[i] * 3.5 * MELT); if (s > v) v = s; } }   // big systems: the cores melt into the rain around them
      v = meld(tune(wane(v + Z1[i] * Math.min(1, v / 40), B1[i]), Q1[i]), nw); }
      if (JOIN) v = JOIN(i, j, v); if (SEC) v = SEC(i, j, v); if (v >= .5) I[row + i] = Math.min(510, Math.round(v)); } }
}
// v: flow, second and fit (nowcast-radar2.js), win: what is on screen at zoom z, W x H pixels, T: the pieces of the newest radar picture as one with an empty edge, TW wide, the first piece being tx0, ty0. Answers numbers from 0 to 510 (R + G of the tiles)
export function picture({ flow, second, fit, win, W, H, T, TW, tx0, ty0, maxX, maxY }, lead) {
  const { z, gx0, gx1, gy0, gy1 } = win, sx = new Float64Array(W), sy = new Float64Array(H), I = new Uint16Array(W * H), val = (x, y) => x < 0 || y < 0 || x > maxX || y > maxY ? 0 : T[(y + 1) * TW + x + 1];
  for (let i = 0; i < W; i++) sx[i] = gx0 + (i + 0.5) / W * (gx1 - gx0) - 0.5 - tx0 * 256;
  for (let j = 0; j < H; j++) sy[j] = gy0 + (j + 0.5) / H * (gy1 - gy0) - 0.5 - ty0 * 256;
  const m = mesh(flow, lead, win, W, H), row = () => new Float32Array(W), NEW = sprout(W, H, win, flow.rain, lead), PIC = (x, y) => val(Math.floor(x) - tx0 * 256, Math.floor(y) - ty0 * 256), JOIN = flow.mem ? null : joiner(flow, lead, win, W, H, PIC), SEC = R2.mixer(second, flow, lead, win, W, H, PIC, fit);
  look({ m, sx, sy, X1: row(), Y1: row(), Z1: row(), B1: row(), Q1: row(), NEW, JOIN, SEC, T, TW, maxX, maxY, z, Wd: W, Hd: H, I }); return I;
}
