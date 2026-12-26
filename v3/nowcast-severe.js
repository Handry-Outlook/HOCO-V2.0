// HOCO Nowcast: severe flags for storms that already exist. Radar finds and follows the cells, lightning shows a storm ramping up,
// and a sounding (fetched only beside strong active storms) says whether the air supports the hazard. A flag needs at least two of them to agree.
import * as N from './nowcast-core.js?v=88';
const clip = (x, a, b) => x < a ? a : x > b ? b : x, hyp = Math.hypot;

// Storm cells: strong echo (45 dBZ+) joined up, split at separate cores. Each with its peak, size, centre and shape.
export function cells(G, z, min = 45) { const { NC, NR, n } = G, id = new Int32Array(n), out = []; if (!z) return out; const order = []; for (let k = 0; k < n; k++) if (z[k] >= min) order.push(k); order.sort((a, b) => z[b] - z[a]);
  const R = Math.max(2, Math.round(14 / G.KM)); for (const k of order) { if (id[k]) continue; const r = (k / NC) | 0, c = k % NC; let near = 0; for (let i = -R; i <= R && !near; i++) for (let j = -R; j <= R; j++) { const y = r + i, x = c + j; if (y >= 0 && y < NR && x >= 0 && x < NC && id[y * NC + x] && i * i + j * j <= R * R) { near = id[y * NC + x]; break; } } if (near) { id[k] = near; continue; } out.push({ k: [], id: out.length + 1 }); id[k] = out.length; }
  for (const k of order) out[id[k] - 1].k.push(k); for (const o of out) { let sw = 0, x = 0, y = 0, xx = 0, yy = 0, xy = 0, pk = 0; for (const k of o.k) { const w = z[k] - 40, r = (k / NC) | 0, c = k % NC; sw += w; x += w * c; y += w * r; pk = Math.max(pk, z[k]); } x /= sw; y /= sw; for (const k of o.k) { const w = (z[k] - 40) / sw, r = ((k / NC) | 0) - y, c = k % NC - x; xx += w * c * c; yy += w * r * r; xy += w * c * r; } const t = Math.sqrt((xx - yy) ** 2 / 4 + xy * xy), a = (xx + yy) / 2 + t, b = (xx + yy) / 2 - t; Object.assign(o, { x, y, peak: pk, n: o.k.length, a50: o.k.filter(k => z[k] >= 50).length, len: 4 * Math.sqrt(a + .1) * G.KM, wid: 4 * Math.sqrt(Math.max(0, b) + .1) * G.KM }); } return out; }

// Follow today's cells back through the earlier frames (15 minutes apart), using the storm movement to know where to look.
export function track(D, S) { const { G } = D, fr = [0, 15, 30, 45, 60].map(m => N.echo(D, (S.T - (S.lag + m) * 60) * 1000)), C = fr.map(z => cells(G, z)), out = []; for (const c of C[0]) { if (c.peak < 50) continue; const p = [c]; for (let i = 1; i < fr.length; i++) { if (!fr[i]) break; const q = p.at(-1), k = clip(Math.round(q.y), 0, G.NR - 1) * G.NC + clip(Math.round(q.x), 0, G.NC - 1), ex = q.x - S.mot.u[k], ey = q.y - S.mot.v[k]; let b = null, bd = 18 / G.KM; for (const o of C[i]) { const d = hyp(o.x - ex, o.y - ey); if (d < bd) { bd = d; b = o; } } if (!b) break; p.push(b); }
    const m = p.length > 1 ? [(p[0].x - p.at(-1).x) / (p.length - 1), (p[0].y - p.at(-1).y) / (p.length - 1)] : null; out.push({ ...c, path: p, age: (p.length - 1) * 15, m }); } return out; }

// Flashes per minute near the cell, 5 minutes at a time along its own track, newest first; and whether that has just jumped.
export function flashes(D, S, c) { const { G } = D, R = 12 / G.KM, v = c.m || (() => { const k = Math.round(c.y) * G.NC + Math.round(c.x); return [S.mot.u[k] || 0, S.mot.v[k] || 0]; })(), o = []; for (let j = 0; j < 9; j++) { const s = (S.lag + 2.5 - (j * 5 + 2.5)) / 15, x = c.x + v[0] * s, y = c.y + v[1] * s; let q = 0; for (const k of D.bins[S.b0 - 1 - j] || []) if (hyp(k % G.NC + .0 - x, ((k / G.NC) | 0) - y) <= R) q++; o.push(q / 5); }
  const now = (o[0] + o[1]) / 2, ds = []; for (let i = 1; i < 7; i++) ds.push(((o[i] + o[i + 1]) - (o[i + 1] + o[i + 2])) / 2); const m = ds.reduce((a, b) => a + b, 0) / ds.length, sd = Math.sqrt(ds.reduce((a, b) => a + (b - m) ** 2, 0) / ds.length), step = now - (o[1] + o[2]) / 2, before = (o[2] + o[3] + o[4]) / 3; return { rate: now, jump: now >= 4 && (step > Math.max(2, 2 * sd) || now > 2.5 * before + 2), series: o }; }

// ---- soundings: at most a dozen points on a half-degree grid, one request, kept in memory + IndexedDB (with ±1h reuse, dedup, spacing, 429 & daily-limit backoff)
// Each request brings the whole day for a place, for the same cost as a few hours. Every start time that day, and places half a degree away, then
// reuse it, so moving the time slider asks for nothing new. Days still to come or under way are refreshed after 3 hours.
const LV = [925, 850, 700, 500], VARS = [...LV.flatMap(p => [`temperature_${p}hPa`, `relative_humidity_${p}hPa`, `wind_speed_${p}hPa`, `wind_direction_${p}hPa`]), 'cape', 'convective_inhibition', 'lifted_index', 'freezing_level_height', 'temperature_2m', 'dew_point_2m', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'], air = new Map(), inflight = new Map();
const MIN_GAP_MS = 1200;
let lastReqAt = 0, backoffUntil = 0, dailyLimitUntil = 0, lastStatus = 'ok';
let idbPromise = null;
function openSndDb() {
  if (idbPromise || typeof indexedDB === 'undefined') return idbPromise;
  idbPromise = new Promise((ok) => {
    try {
      const req = indexedDB.open('hoco-nc-soundings-v1', 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('air')) req.result.createObjectStore('air'); };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => ok(null);
    } catch { ok(null); }
  });
  return idbPromise;
}
async function idbGet(k) {
  const db = await openSndDb();
  if (!db) return undefined;
  return new Promise((ok) => {
    try {
      const q = db.transaction('air', 'readonly').objectStore('air').get(k);
      q.onsuccess = () => ok(q.result);
      q.onerror = () => ok(undefined);
    } catch { ok(undefined); }
  });
}
async function idbPut(k, v) {
  const db = await openSndDb();
  if (!db) return;
  try {
    const tx = db.transaction('air', 'readwrite');
    tx.objectStore('air').put(v, k);
  } catch { /* ignore quota/private-mode errors */ }
}
let late = null; export const soundingsLate = () => inflight.size ? late : null;   // the request still on its way, if any
export function soundingStatus() {
  const now = Date.now();
  if (now < dailyLimitUntil) return { status: 'daily_limit', until: dailyLimitUntil };
  if (now < backoffUntil) return { status: 'rate_limited', until: backoffUntil };
  return { status: lastStatus, until: 0 };
}
const days = new Map(), dayKey = (la, lo, T) => `d|${(+la).toFixed(1)}|${(+lo).toFixed(1)}|${Math.floor(Math.round(T / 3600) / 24)}`;
const goodDay = (b, T) => b && b.h && (Date.now() - b.at < 3 * 3600e3 || (Math.floor(T / 86400) + 1.25) * 864e5 < b.at);
async function dayOf(la, lo, T) {   // the day already held for this place, else for a neighbour half a degree away
  for (const [i, j] of [[0, 0], [0, .5], [0, -.5], [.5, 0], [-.5, 0]]) { const k = dayKey(+la + i, +lo + j, T); let b = days.get(k); if (!b) { b = await idbGet(k); if (b) days.set(k, b); } if (goodDay(b, T)) return b; }
  return null;
}
const cut = (b, T) => { const i = Math.round(T / 3600) - Math.floor(Math.round(T / 3600) / 24) * 24; return Object.fromEntries(Object.entries(b.h).map(([k, v]) => [k, v.slice(i, i + 10)])); };   // a day starts 6 hours early, so this is 6 hours before to 3 after
export const airKey = (la, lo, T) => `${(Math.round(la * 2) / 2).toFixed(1)}|${(Math.round(lo * 2) / 2).toFixed(1)}|${Math.round(T / 3600)}`;
function cachedAir(la, lo, T) {
  const lat = (Math.round(la * 2) / 2).toFixed(1), lon = (Math.round(lo * 2) / 2).toFixed(1), h = Math.round(T / 3600);
  for (const d of [0, -1, 1]) {
    const k = `${lat}|${lon}|${h + d}`;
    if (air.has(k)) return air.get(k);
  }
  return undefined;
}
export async function soundings(pts, T, { maxPts = 12, timeoutMs = 4500 } = {}) {
  if (!pts.length) return [];
  // Hydrate persistent daily-limit timestamp once per session
  if (!dailyLimitUntil) {
    const dl = await idbGet('__meta_dailyLimitUntil');
    if (Number.isFinite(dl) && dl > Date.now()) dailyLimitUntil = dl;
  }
  // Hydrate any missing points from IndexedDB before touching the network
  for (const p of pts) {
    if (cachedAir(p[0], p[1], T) !== undefined) continue;
    const k = airKey(p[0], p[1], T);
    const saved = await idbGet(k);
    if (saved?.val && 'sv' in saved.val) { air.set(k, saved.val); continue; }
    const [la, lo] = k.split('|'), b = await dayOf(la, lo, T); if (b) { const v = parseSounding(cut(b, T)); if (v) air.set(k, v); } if (!air.has(k) && saved?.val) air.set(k, saved.val);   // saved before humidity was kept: still good, and no new request
  }
  const misses = [], waitInflight = [];
  for (const p of pts) {
    if (cachedAir(p[0], p[1], T) !== undefined) continue;
    const k = airKey(p[0], p[1], T);
    if (inflight.has(k)) waitInflight.push(inflight.get(k));
    else if (!misses.includes(k)) misses.push(k);
  }
  if (waitInflight.length) await Promise.race([Promise.all(waitInflight), new Promise(r => setTimeout(r, timeoutMs))]);
  const need = misses.filter(k => !air.has(k) && !inflight.has(k)).slice(0, maxPts);
  const blockedUntil = Math.max(backoffUntil, dailyLimitUntil);
  if (need.length && Date.now() >= blockedUntil) {
    const job = (async () => {
      const wait = MIN_GAP_MS - (Date.now() - lastReqAt);
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      if (Date.now() < Math.max(backoffUntil, dailyLimitUntil)) return;
      lastReqAt = Date.now();
      const P = need.map(k => k.split('|')), h = Math.floor(Math.round(T / 3600) / 24) * 86400, iso = (m) => new Date((h + m * 3600) * 1000).toISOString().slice(0, 13) + ':00', base = Date.now() / 1000 - T > 80 * 86400 ? 'https://historical-forecast-api.open-meteo.com' : 'https://api.open-meteo.com';
      const ac = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ac ? setTimeout(() => ac.abort(), 30000) : null;   // past days take about a second a place: let it finish, for the next look
      try {
        const r = await fetch(`${base}/v1/forecast?${new URLSearchParams({ latitude: P.map(p => p[0]).join(), longitude: P.map(p => p[1]).join(), hourly: VARS.join(), timezone: 'GMT', wind_speed_unit: 'ms', start_hour: iso(-6), end_hour: iso(27) })}`, ac ? { signal: ac.signal } : undefined);
        if (r.status === 429) {
          const txt = await r.text().catch(() => '');
          if (/daily|day/i.test(txt)) {
            const nowD = new Date();
            dailyLimitUntil = Date.UTC(nowD.getUTCFullYear(), nowD.getUTCMonth(), nowD.getUTCDate() + 1);
            lastStatus = 'daily_limit';
            idbPut('__meta_dailyLimitUntil', dailyLimitUntil);
          } else {
            backoffUntil = Date.now() + 60000;
            lastStatus = 'rate_limited';
          }
          throw Error(r.status);
        }
        if (r.status >= 500) {
          backoffUntil = Date.now() + 60000;
          lastStatus = 'unavailable';
          throw Error(r.status);
        }
        if (!r.ok) { lastStatus = 'unavailable'; throw Error(r.status); }
        const j = await r.json();
        lastStatus = 'ok';
        (Array.isArray(j) ? j : [j]).forEach((x, i) => {
          const b = { at: Date.now(), h: Object.fromEntries(VARS.map(v => [v, x.hourly?.[v] || []])) }, dk = dayKey(P[i][0], P[i][1], T); if (b.h.cape.length) { days.set(dk, b); idbPut(dk, b); while (days.size > 80) days.delete(days.keys().next().value); }
          const parsed = parseSounding(cut(b, T));
          air.set(need[i], parsed);
          if (parsed) idbPut(need[i], { at: Date.now(), val: parsed });
        });
        while (air.size > 200) air.delete(air.keys().next().value);
      } catch (e) {
        if (Date.now() >= Math.max(backoffUntil, dailyLimitUntil)) lastStatus = 'unavailable';
        for (const k of need) if (!air.has(k)) air.set(k, null);
        setTimeout(() => need.forEach(k => { if (!air.get(k)) air.delete(k); }), 60000);
      } finally {
        if (timer) clearTimeout(timer);
        need.forEach(k => inflight.delete(k));
      }
    })();
    need.forEach(k => inflight.set(k, job)); late = job;
    await Promise.race([job, new Promise(r => setTimeout(r, timeoutMs))]);
  } else if (need.length && Date.now() < blockedUntil) {
    lastStatus = Date.now() < dailyLimitUntil ? 'daily_limit' : 'rate_limited';
  }
  return pts.map(p => cachedAir(p[0], p[1], T) || null);
}
// Instability higher up, for storms at night that do not start from the ground: air from 925, 850 and 700 hPa lifted to 500 hPa (dry until it is saturated, then moist), how much colder than its surroundings it arrives there; the lowest
// of the three. For the next 3 hours, each the lower of its start and its end. From data the sounding holds anyway.
const esat = (t) => 6.112 * Math.exp(17.67 * t / (t + 243.5));
export function liftTo(p, t, rh, to = 500) { let T = t; const e = esat(t) * Math.max(3, Math.min(100, rh)) / 100, w = .622 * e / (p - e); let wet = false; for (let q = p; q > to; q -= 5) { const K = T + 273.15, r = .622 * esat(T) / (q - esat(T)); if (r <= w) wet = true; let g = .2857 * K / q; if (wet) { const L = 2.5e6 - 2370 * T; g = (287 * K + L * r) / (1004 + L * L * r * .622 / (287 * K * K)) / q; } T -= g * 5; } return T; }
function above(h, i) { const g = (k) => h[k]?.[i], t5 = g('temperature_500hPa'); if (!Number.isFinite(t5)) return null; let o = null; for (const p of [925, 850, 700]) { const t = g(`temperature_${p}hPa`), rh = g(`relative_humidity_${p}hPa`); if (Number.isFinite(t) && Number.isFinite(rh)) { const d = t5 - liftTo(p, t, rh); if (o == null || d < o) o = d; } } return o; }
export function parseSounding(h) {
  const len = h?.cape?.length || h?.temperature_2m?.length || 0;
  if (!len) return null;
  const nowIdx = Math.min(6, len - 1);
  const g = (k, i = nowIdx) => h?.[k]?.[i];
  const pastCape = (h?.cape || [0]).slice(0, nowIdx + 1).map(x => Number.isFinite(x) ? x : 0);
  const cape = Math.max(0, ...pastCape);   // storms use up the energy the model shows, so the most in the last 6 hours counts
  const uv = (s, d) => s == null || d == null ? null : [-s * Math.sin(d / N.R2D), -s * Math.cos(d / N.R2D)];
  const w = { s: uv(g('wind_speed_10m'), g('wind_direction_10m')) };
  for (const p of LV) w[p] = uv(g(`wind_speed_${p}hPa`), g(`wind_direction_${p}hPa`));
  if (!w.s || !w[500] || g('cape') == null) return null;
  const sh = (a, b) => hyp(a[0] - b[0], a[1] - b[1]), mean = [0, 1].map(i => (w[850][i] + w[700][i] + w[500][i]) / 3), d = [w[500][0] - w.s[0], w[500][1] - w.s[1]], L = hyp(...d) || 1, rm = [mean[0] + 7.5 * d[1] / L, mean[1] - 7.5 * d[0] / L];
  let srh = 0; const seq = [w.s, w[925], w[850], w[700]].filter(Boolean); for (let i = 1; i < seq.length; i++) { const [a, b] = [seq[i - 1], seq[i]]; srh += (b[0] - rm[0]) * (a[1] - rm[1]) - (a[0] - rm[0]) * (b[1] - rm[1]); }
  // water in the air column, from humidity at each level (mm)
  const es = (t) => 6.112 * Math.exp(17.67 * t / (t + 243.5)), q = (t, rh, p) => { const e = es(t) * rh / 100; return .622 * e / (p - e); }, qs = [[1000, .622 * es(g('dew_point_2m')) / 1000], ...LV.map(p => [p, q(g(`temperature_${p}hPa`), g(`relative_humidity_${p}hPa`), p)]), [300, 0]];
  let pw = 0; for (let i = 1; i < qs.length; i++) pw += (qs[i - 1][1] + qs[i][1]) / 2 * (qs[i - 1][0] - qs[i][0]) * 100 / 9.81;

  // Physics-derived hourly initiation potential I(t) across T..T+3h (no heuristic scoring weights)
  const Rd = 287.05, Rv = 461.5, GRAV = 9.80665, Cp = 1004.7, Lv = 2.501e6;
  const GAMMA_D = (GRAV / Cp) * 1000;          // dry adiabatic lapse rate (~9.761 K/km)
  const CAPE_0 = 0.5 * 20 * 20;                // kinetic energy scale for 20 m/s charge-separation updraft (200 J/kg)
  const moistAdiabat = (tC, pHpa) => {
    const tK = tC + 273.15, eSat = es(tC);
    const rs = Math.max(0, 0.622 * eSat / Math.max(10, pHpa - eSat));
    return GAMMA_D * (1 + (Lv * rs) / (Rd * tK)) / (1 + (Lv * Lv * rs) / (Cp * Rv * tK * tK));
  };
  const layerLapse = (t1, p1, t2, p2) => {
    if (!Number.isFinite(t1) || !Number.isFinite(t2)) return null;
    const tAvgC = 0.5 * (t1 + t2), tAvgK = tAvgC + 273.15;
    const dzKm = (Rd * tAvgK / GRAV) * Math.log(p1 / p2) / 1000;
    const gammaEnv = (t1 - t2) / dzKm;
    const gammaM = moistAdiabat(tAvgC, 0.5 * (p1 + p2));
    const frac = clip((gammaEnv - gammaM) / Math.max(0.1, GAMMA_D - gammaM), 0, 1);
    return { gammaEnv, gammaM, frac };
  };

  const fIdx = []; for (let i = nowIdx; i < len; i++) fIdx.push(i);
  const rawInitCurve = [], rawInitUncappedCurve = [], rawBuoyCurve = [], rawMaintCurve = [], rawMaintUncappedCurve = [], rawCinCurve = [];
  let capeMax3h = 0, cinMin3h = null, liMin3h = null, lapseMax = 0, gammaMRef = 5.5, lclMin3h = Infinity, spreadMin3h = Infinity, shearMax3h = 0;
  for (const i of fIdx) {
    const cVal = Number.isFinite(g('cape', i)) ? Math.max(0, g('cape', i)) : 0;
    if (cVal > capeMax3h) capeMax3h = cVal;
    const pCape = cVal / (cVal + CAPE_0);
    const liVal = g('lifted_index', i);
    const pLi = Number.isFinite(liVal) ? 1 / (1 + Math.exp(liVal / 2)) : pCape;
    const pBuoy = Math.max(pCape, Math.sqrt(pCape * pLi));
    if (Number.isFinite(liVal)) liMin3h = liMin3h == null ? liVal : Math.min(liMin3h, liVal);

    const cinRaw = g('convective_inhibition', i);
    const cinAbs = Number.isFinite(cinRaw) ? Math.abs(cinRaw) : null;
    if (cinAbs != null && i > nowIdx) cinMin3h = cinMin3h == null ? cinAbs : Math.min(cinMin3h, cinAbs);
    const eBL = 60 + 0.12 * cVal;              // boundary-layer kinetic energy scale (J/kg)
    const pCap = cinAbs != null ? Math.exp(-cinAbs / eBL) : 1;

    const l85 = layerLapse(g('temperature_850hPa', i), 850, g('temperature_500hPa', i), 500);
    const l75 = layerLapse(g('temperature_700hPa', i), 700, g('temperature_500hPa', i), 500);
    const bestL = (l85 && (!l75 || l85.frac >= l75.frac)) ? l85 : l75;
    const pElev = bestL ? clip((bestL.gammaEnv - bestL.gammaM) / Math.max(0.1, 0.5 * (GAMMA_D - bestL.gammaM)), 0, 1) : 0;
    if (bestL && bestL.gammaEnv > lapseMax) { lapseMax = bestL.gammaEnv; gammaMRef = bestL.gammaM; }

    const t2 = g('temperature_2m', i), td2 = g('dew_point_2m', i);
    const spread = Number.isFinite(t2) && Number.isFinite(td2) ? Math.max(0, t2 - td2) : 8;
    const zLcl = 125 * spread;                 // Espy's LCL approximation (m)
    if (spread < spreadMin3h) spreadMin3h = spread;
    if (zLcl < lclMin3h) lclMin3h = zLcl;
    const fzH = Number.isFinite(g('freezing_level_height', i)) ? Math.max(1500, g('freezing_level_height', i)) : 3000;
    const rh850 = g('relative_humidity_850hPa', i), rh700 = g('relative_humidity_700hPa', i);
    const rhMid = Number.isFinite(rh850) && Number.isFinite(rh700) ? clip(0.5 * (rh850 + rh700) / 100, 0, 1) : 0.5;
    const pInst = Math.max(pBuoy, 0.7 * pElev * Math.sqrt(rhMid));
    const pBL = Math.exp(-Math.max(0, zLcl / fzH - 0.6));

    const initUncappedT = clip(pInst * pBL, 0, 1);
    const initT = clip(initUncappedT * pCap, 0, 1);
    rawInitCurve.push(initT);
    rawInitUncappedCurve.push(initUncappedT);
    rawBuoyCurve.push(pBuoy);
    rawCinCurve.push(cinAbs != null ? cinAbs : 0);

    // Post-initiation storm maintenance / longevity potential (free of surface CIN once the cap is broken)
    const wSi = uv(g('wind_speed_10m', i), g('wind_direction_10m', i)) || w.s;
    const w5i = uv(g('wind_speed_500hPa', i), g('wind_direction_500hPa', i)) || w[500];
    const sh6 = sh(w5i, wSi);
    if (sh6 > shearMax3h) shearMax3h = sh6;
    const pShear = (sh6 * sh6) / (sh6 * sh6 + 14 * 14);
    const srhBonus = sh6 >= 10 && srh > 0 ? 0.20 * (srh / (srh + 150)) : 0;
    const pOrg = clip(pShear + srhBonus, 0, 1);
    const eStorm = 200 + 0.35 * cVal;
    const pCapStorm = cinAbs != null ? Math.exp(-cinAbs / eStorm) : 1;
    const pFuel = Math.max(pBuoy * pCapStorm, 0.75 * pElev * Math.sqrt(rhMid));
    const pFuelUncapped = Math.max(pBuoy, 0.75 * pElev * Math.sqrt(rhMid));
    const maintT = clip(pFuel * (0.45 + 0.55 * pOrg), 0, 1);
    const maintUncappedT = clip(pFuelUncapped * (0.45 + 0.55 * pOrg), 0, 1);
    rawMaintCurve.push(maintT);
    rawMaintUncappedCurve.push(maintUncappedT);
  }
  const pad4 = (arr, fb) => { const base = arr.length ? arr : [fb]; return Array.from({ length: 4 }, (_, k) => base[Math.min(k, base.length - 1)]); };
  const initCurve = pad4(rawInitCurve, 0);
  const initUncappedCurve = pad4(rawInitUncappedCurve, 0);
  const buoyCurve = pad4(rawBuoyCurve, 0);
  const maintCurve = pad4(rawMaintCurve, 0);
  const maintUncappedCurve = pad4(rawMaintUncappedCurve, 0);
  const cinCurve = pad4(rawCinCurve, 0);
  const capeNow = Number.isFinite(g('cape')) ? Math.max(0, g('cape')) : 0;
  const cinRawNow = g('convective_inhibition');
  const cinNow = Number.isFinite(cinRawNow) ? Math.abs(cinRawNow) : null;
  if (cinMin3h == null) cinMin3h = cinNow;
  if (!Number.isFinite(spreadMin3h)) spreadMin3h = 8;
  if (!Number.isFinite(lclMin3h)) lclMin3h = 1000;
  const initNow = initCurve[0];
  const initPeak = Math.max(...initCurve);
  const initScore = initPeak;
  const maintNow = maintCurve[0];
  const maintPeak = Math.max(...maintCurve);

  return {
    cape, fz: g('freezing_level_height'), shear: sh(w[500], w.s), low: sh(w[850], w.s), srh, pw, sv: [+(w[500][0] - w.s[0]).toFixed(1), +(w.s[1] - w[500][1]).toFixed(1)],
    dry: 100 - Math.min(g('relative_humidity_700hPa'), g('relative_humidity_500hPa')), w700: hyp(...w[700]), gust: g('wind_gusts_10m'), steer: mean,
    capeNow, capeMax3h, cinNow, cinMin3h, liMin3h, lapseMax, gammaM: gammaMRef, lclMin3h, spreadMin3h, shearMax3h,
    initCurve, initUncappedCurve, buoyCurve, maintCurve, maintUncappedCurve, cinCurve, rh7: g('relative_humidity_700hPa') ?? null, el: (() => { const e = [0, 1, 2, 3].map(q => above(h, nowIdx + q)); return [0, 1, 2].map(q => { const v = [e[q], e[q + 1]].filter(x => x != null); return v.length ? +Math.min(...v).toFixed(2) : null; }); })(), initNow, initPeak, initScore, maintNow, maintPeak,
  };
}

// ---- rain over the last hour plus the next one, as storms pass over (mm). Uses the usual summer storm relation, capped so hail does not count as rain.
const rateOf = (z) => z.rain || Float32Array.from(z, x => N.MMH[Math.min(99, x)] * 0.35);
export function rain(D, S) { const { G } = D, n = G.n, o = new Float32Array(n), past = new Float32Array(n); if (!S.z0) return { next: o, past }; const R = rateOf(S.z0); for (let m = 2.5; m < 60; m += 5) { const f = N.carry(G, R, S.mot, m + S.lag), w = (5 / 60) * Math.exp(-m / 70); for (let k = 0; k < n; k++) o[k] += w * f[k]; } for (const m of [0, 15, 30, 45]) { const z = N.echo(D, (S.T - (S.lag + m) * 60) * 1000); if (z) { const r = rateOf(z); for (const s of [2.5, 7.5, 12.5]) { const f = N.carry(G, r, S.mot, -s); for (let k = 0; k < n; k++) past[k] += f[k] / 12; } } } return { next: o, past }; }

// ---- the flags
export const HAZ = { hail: 'Large hail', flood: 'Flash flooding', gust: 'Damaging gusts', spin: 'Possible rotation' };
export async function severe(D, S, inside = () => null) { const { G } = D, wet = ['England', 'Scotland', 'Ireland'].includes(G.region) ? 45 : 70,   // rain that would be unusual: storms on the continent are wetter
  T = track(D, S), ll = (c) => [G.lat(c.y), G.lon(c.x)], act = []; for (const c of T) { c.f = flashes(D, S, c); if (c.f.rate >= 1 || c.peak >= 58) act.push(c); } act.sort((a, b) => b.f.rate + b.peak - a.f.rate - a.peak); const A = act.slice(0, 40), airs = await soundings(A.map(ll), S.T), W = rain(D, S), out = [];
  const kmh = (m) => m ? hyp(...m) * G.KM * 4 : null, dir = (m) => Math.atan2(m[0], -m[1]) * N.R2D;
  A.forEach((c, i) => { const a = airs[i], p = c.path, v = c.m || [S.mot.u[Math.round(c.y) * G.NC + Math.round(c.x)], S.mot.v[Math.round(c.y) * G.NC + Math.round(c.x)]], sp = kmh(v), hard = p.filter(x => x.peak >= 57).length, was = p[1]?.peak || 0, hatch = inside(...ll(c)), need = hatch == null || hatch ? 2 : 3, H = {};
    // sig: what radar and lightning show. air: does the sounding allow it (null when there is none). Inside Hourcast's severe outline two signals are enough, outside it takes three or a very strong case.
    const say = (h, sig, air, strong) => { const on = sig.filter(s => s[1]).map(s => s[0]); if (air && !air[1]) return; if (air) on.push(air[0]); if (sig.filter(s => s[1]).length >= (strong ? 1 : 2) && on.length >= need) H[h] = { n: on.length, why: on }; };
    const ltg = c.f.jump || c.f.rate >= 5, tag = c.f.jump ? 'lightning just jumped' : 'very frequent lightning';
    const big = p.filter(x => x.peak >= 65).length;
    say('hail', [[`very strong core${big > 1 ? ` for ${15 * big - 15}+ min` : ''}`, c.peak >= 67 || (c.peak >= 64 && big >= 2)], [tag, ltg]], a && ['air supports large hail', a.cape >= 500 && a.fz < 4400 && a.shear >= 8], c.peak >= 72 && big >= 2);
    let mm = 0, nx = 0; for (const k of c.k) { const t = W.next[k] + W.past[k]; if (t > mm) { mm = t; nx = W.next[k]; } } const tail = Math.max(...[1, 2, 3].map(j => { const x = clip(Math.round(c.x + v[0] * j), 0, G.NC - 1), y = clip(Math.round(c.y + v[1] * j), 0, G.NR - 1), k = y * G.NC + x; return W.next[k] + W.past[k]; })); mm = Math.max(mm, tail);
    say('flood', [[`about ${Math.round(mm / 5) * 5} mm in two hours`, mm >= wet], ['slow moving', sp < 28]], a && ['very moist air', a.pw >= 24], mm >= wet * 1.45);
    say('gust', [[c.len > 60 && c.len > 2.2 * c.wid && sp >= 45 ? 'fast-moving line' : was >= 57 && c.peak <= was - 7 ? 'core just collapsed' : 'fast-moving storm', (c.len > 60 && c.len > 2.2 * c.wid && sp >= 45) || (was >= 57 && c.peak <= was - 7) || sp >= 70], [tag, ltg]], a && ['air supports strong gusts', a.cape >= 300 && (a.w700 >= 17 || (a.dry >= 50 && a.cape >= 800))], false);
    const others = T.filter(o => o !== c && hyp(o.x - c.x, o.y - c.y) * G.KM < 28 && o.peak >= c.peak - 5).length, ref = S.mot.g, turn = c.m && hyp(...ref) > .5 && hyp(...c.m) > .5 ? ((dir(c.m) - dir(ref) + 540) % 360) - 180 : 0;
    if (a && c.peak >= 58 && c.age >= 30) say('spin', [['long-lived, isolated storm', others === 0 && c.age >= 45], [`turning right of the others`, turn >= 15 && turn < 80], [tag, ltg]], ['wind shear supports rotation', (a.shear >= 18 && a.cape >= 500) || (a.shear >= 14 && a.srh >= 120 && a.cape >= 300)], false);
    if (H.flood) H.flood.mm = mm; const ks = Object.keys(H); if (ks.length) { const [la, lo] = ll(c), k = 4 / G.KM * 0; out.push({ la, lo, peak: c.peak, age: c.age, rate: +c.f.rate.toFixed(1), jump: c.f.jump, sp: Math.round(sp), v: [v[0] * G.DLON, v[1]], len: Math.round(c.len), h: H, air: a && { cape: Math.round(a.cape), shear: Math.round(a.shear), srh: Math.round(a.srh), fz: Math.round(a.fz), pw: Math.round(a.pw) }, hatch, path: [60, 45, 30, 15, 0].map(m => p[m / 15]).filter(Boolean).map(ll), ahead: [15, 30, 45].map(m => [G.lat(c.y + v[1] * (m + S.lag) / 15), G.lon(c.x + v[0] * (m + S.lag) / 15)]) }); } });
  // on very wet days only the six wettest storms keep a flood flag, so the ones that matter stand out
  out.filter(f => f.h.flood).sort((a, b) => b.h.flood.mm - a.h.flood.mm).slice(6).forEach(f => delete f.h.flood); for (let i = out.length - 1; i >= 0; i--) if (!Object.keys(out[i].h).length) out.splice(i, 1);
  return { flags: out, cells: T.length, asked: A.length, air: airs.filter(Boolean).length, rain: W }; }
