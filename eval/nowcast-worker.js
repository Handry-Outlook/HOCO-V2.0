// HOCO Nowcast: does all the work off the page's main thread, so the map stays smooth. Nothing is sent to a server.
import * as N from './nowcast-core.js';
import { severe, soundings } from './nowcast-severe.js';
import { flashes } from './nowcast-sat.js';
const DATA = 'https://handry-outlook.github.io/HOCO-V2.0/v3-next/data/nowcast/';
const FS = 'https://firestore.googleapis.com/v1/projects/hoco-3b23e/databases/(default)/documents', ST = 'https://firebasestorage.googleapis.com/v0/b/hoco-3b23e.firebasestorage.app/o/', UKWX = 'https://ukwx.duckdns.org/lightning';
const pad = (n) => String(n).padStart(2, '0'), iso = (s) => new Date(s * 1000).toISOString(), val = (f) => f == null ? null : f.stringValue ?? f.timestampValue ?? f.booleanValue ?? f.integerValue ?? f.doubleValue ?? null;
const keep = (m, k, v, max) => { m.set(k, v); while (m.size > max) m.delete(m.keys().next().value); return v; };
const grids = {}, grid = (r, f = 1) => grids[r + f] ??= N.makeGrid(r, f), strikes = new Map(), frames = new Map(), hours = new Map(), lists = new Map(); let W = null, demos = null, jobs = {};
const say = (id, m, slot) => postMessage({ id, slot, step: m });
const again = async (u, o) => { for (let i = 0; ; i++) try { return await fetch(u, o); } catch (e) { if (i > 1) throw e; await new Promise(r => setTimeout(r, 700 * (i + 1))); } };

// UK and Ireland days up to 21 Dec 2026 are kept here as small files; anything else comes from the full European file
let small = null; async function dayUK(d) { small ??= fetch(DATA + 'strikes/index.json').then(r => r.json()).then(j => j.days).catch(() => ({})); const n = (await small)[d]; if (n == null) return null; if (!n) return []; const r = await again(`${DATA}strikes/${d}.bin`); if (!r.ok) return null; const b = new DataView(await r.arrayBuffer()), t0 = Date.parse(d + 'T06:00Z') / 1000, u = (i) => b.getUint16(i * 2, true); return Array.from({ length: n }, (_, i) => ({ t: t0 + 2 * u(i), lon: u(n + i) / 65535 * 18 - 11.5, lat: u(2 * n + i) / 65535 * 13 + 48 })); }
let uk = true; async function dayStrikes(d, live) {
  if (!live && uk) { const k = 'uk' + d; if (!strikes.has(k)) { const p = await dayUK(d).catch(() => null); if (p) keep(strikes, k, { p, src: 'UK archive' }, 6); } if (strikes.has(k)) return strikes.get(k); }   // archive files run 06:00 to 06:00 UTC; only the UK part is kept
  const c = strikes.get(d); if (c && (!live || Date.now() - c.at < 45000)) return c;
  const r = await again(live ? UKWX + '/europe' : `${UKWX}/archive/europe/${d}.json`, live ? { cache: 'no-cache' } : {}); if (!r.ok) throw Error('No lightning data for this time.');
  const j = await r.json(), p = []; for (const q of j.points || []) if (q.lon > -12 && q.lon < 29.5 && q.lat > 40.5 && q.lat < 61.5) p.push(q); return keep(strikes, d, { p, at: Date.now(), to: Date.parse(j.fetched_at) / 1000, src: live ? 'UKWX Europe (live)' : 'UKWX Europe (archive)' }, 3); }
async function frame(region, fine, ms, live) { const k = region + fine + ms; if (frames.has(k)) return frames.get(k); const G = grid(region, fine); let z = await N.radarFrame(G, ms, live); if (!z && live) z = await N.radarFrame(G, ms, false); return z ? keep(frames, k, z, 40) : null; }

// ---- Hourcast: stored maps for the demo storms, else the automatic runs issued by then, else the daily map with a typical daily cycle
const normRegion = (r) => { const rr = String(r || 'UK').trim(); return (rr === 'UK' || rr.startsWith('England')) ? 'England' : rr.startsWith('Scotland') ? 'Scotland' : rr; };
const query = async (from, to) => {
  const k = from + '|' + to; if (lists.has(k)) return lists.get(k);
  const r = await again(FS + ':runQuery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: {
    from: [{ collectionId: 'hoco_requests' }],
    select: { fields: ['region', 'status', 'stormHour', 'geojsonPath', 'geojsonUrl', 'type', 'createdAt', 'cancelled'].map(fieldPath => ({ fieldPath })) },
    where: { compositeFilter: { op: 'AND', filters: [
      { fieldFilter: { field: { fieldPath: 'createdAt' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: new Date(from).toISOString() } } },
      { fieldFilter: { field: { fieldPath: 'createdAt' }, op: 'LESS_THAN_OR_EQUAL', value: { timestampValue: new Date(to).toISOString() } } },
    ] } },
    orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
    limit: 400,
  } }) });
  if (!r.ok) return [];
  const o = (await r.json()).filter?.(x => x.document).map(x => {
    const f = x.document.fields || {}, id = x.document.name.split('/').pop();
    const type = val(f.type);
    if (val(f.cancelled) === true) return null;
    if (type ? type !== 'automated' : !id.startsWith('AUTO-')) return null;
    const region = normRegion(val(f.region));
    const crMs = Date.parse(val(f.createdAt) || ''), autoMs = +id.split('-')[1];
    const issued = Number.isFinite(crMs) ? crMs / 1000 : Number.isFinite(autoMs) ? autoMs / 1000 : 0;
    return {
      id, i: issued + 900, region,
      hour: val(f.stormHour) === true, st: val(f.status),
      url: val(f.geojsonUrl) || null,
      path: val(f.geojsonPath) || `forecasts/${id}.geojson`,
      day: /-Day(\d)/.exec(id)?.[1] || '0',
    };
  }).filter(Boolean) || [];
  return keep(lists, k, o, 12);
};
async function pts(url) { if (hours.has(url)) return hours.get(url); const r = await again(url); if (!r.ok) return null; return keep(hours, url, N.pointsOf(await r.json()), 60); }
const DIURNAL = (() => { const c = Array.from({ length: 24 }, (_, h) => 0.35 + Math.exp(-(((h + 0.5 - 15.5) / 3.2) ** 2))), s = c.reduce((a, b) => a + b, 0) * 4; return c.map(x => x / s); })();
// nothing saved for that time: a low, even chance that follows the time of day, so radar, lightning and satellite do the work
const flat = (G, T) => { const t0 = Math.floor(T / 3600) * 3600 - 7200, g = new Float32Array(G.n).fill(1); return { hc: Array.from({ length: 7 }, (_, i) => { const f = 0.02 * 24 * 4 * DIURNAL[new Date((t0 + i * 3600) * 1000).getUTCHours()]; return { a: t0 + i * 3600, b: t0 + (i + 1) * 3600, i: 0, g: g.map(() => f) }; }), src: 'None', note: 'no HOCO forecast was saved for this time and region, so it runs on radar, lightning and satellite alone' }; };
// is a place inside Hourcast's severe outline for the hour? null when there is no outline to look at
const outlines = new Map(); async function outline(hc, T) { const m = hc.find(w => T >= w.a && T < w.b); if (!m || !('sv' in m)) return () => null; if (!m.sv) return () => false; if (!outlines.has(m.sv)) try { keep(outlines, m.sv, await (await again(m.sv)).json(), 12); } catch (e) { return () => null; } const P = (outlines.get(m.sv).features || []).filter(f => f.properties?.feature_type === 'severity_polygon' && f.geometry && +f.properties.level >= 1).flatMap(f => f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);
  const inR = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }; return (la, lo) => P.some(p => inR(p[0], lo, la) && !p.slice(1).some(h => inR(h, lo, la))); }
// the hours of one Hourcast run, from its public list
const runs = new Map(); async function runHours(id) { if (!runs.has(id)) { const d = await (await again(`${FS}/system_stats/storm_timing_run_${encodeURIComponent(id)}`)).json(), f = d.fields; keep(runs, id, f && { id, region: val(f.region), issued: Date.parse(val(f.issuedAt)) / 1000 || null, windows: (f.windows?.arrayValue?.values || []).map(x => x.mapValue.fields).map(x => ({ a: Date.parse(val(x.validFrom)) / 1000, b: Date.parse(val(x.validTo)) / 1000, u: val(x.geojsonUrl), sv: val(x.severity?.mapValue?.fields?.geojsonUrl) })).filter(x => x.b > x.a && x.u).sort((x, y) => x.a - y.a) }, 8); } return runs.get(id); }
// the Hourcast that was open on the map (or chosen by the user) when Nowcast was opened, if it covers this time
async function opened(base, region, G, T) { if (!base || !base.windows?.length || normRegion(base.region) !== region || !base.windows.some(x => T + 1800 >= x.a && T + 1800 < x.b)) return null; const hc = (await Promise.all(base.windows.filter(x => x.b > T - 7200 && x.a < T + 10800).map(async x => { const p = await pts(x.u).catch(() => null), hrs = (x.b - x.a) / 3600, k = hrs > 1 ? hrs ** -0.8 : 1; if (!p) return null; const g = N.hourGrid(G, p); return { a: x.a, b: x.b, i: 0, sv: x.sv, g: k < 1 ? g.map(v => v * k) : g }; }))).filter(Boolean);
  const when = base.issued ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(base.issued * 1000) : null;
  const kind = base.manual ? 'Manual Hourcast' : 'Hourcast';
  return hc.some(x => T + 1800 >= x.a && T + 1800 < x.b) ? { hc, src: kind, note: `${base.label || (base.manual ? 'your linked manual Hourcast run' : 'the run you had open')}${when ? `, issued ${when}` : ''}`, id: base.id || null, issued: base.issued || null, manual: !!base.manual } : null; }
// Resample a legacy England demo .bin frame (nc x nr on LEGACY_ENGLAND) onto the unified HOCO England grid G, blending smoothly onto a scalar or full-box background grid.
function resampleLegacy(src, d, G, fillOrGrid) {
  const L = N.LEGACY_ENGLAND, my = (l) => Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360));
  const yN = my(L.N), yS = my(L.S), dx = (L.E - L.W) / d.nc, dy = (yN - yS) / d.nr, out = new Float32Array(G.n);
  const bgAt = typeof fillOrGrid === 'number' ? () => fillOrGrid : (k) => fillOrGrid[k];
  for (let r = 0; r < G.NR; r++) {
    const la = G.lat(r), y = my(la), fr = (yN - y) / dy - 0.5;
    for (let c = 0; c < G.NC; c++) {
      const lo = G.lon(c), fc = (lo - L.W) / dx - 0.5, k = r * G.NC + c, bg = bgAt(k);
      if (fr < 0 || fc < 0 || fr >= d.nr - 1 || fc >= d.nc - 1) { out[k] = bg; continue; }
      const r0 = fr | 0, c0 = fc | 0, a = fr - r0, b = fc - c0, q = r0 * d.nc + c0;
      const interp = (src[q] * (1 - b) + src[q + 1] * b) * (1 - a) + (src[q + d.nc] * (1 - b) + src[q + d.nc + 1] * b) * a;
      const edge = Math.min(fr, fc, d.nr - 1 - fr, d.nc - 1 - fc);
      const u = Math.max(0, Math.min(1, edge / 8));
      const taper = 0.5 - 0.5 * Math.cos(Math.PI * u);
      out[k] = bg + taper * (interp - bg);
    }
  }
  return out;
}
// Latest full-box Day 0 HOCO forecast mapped onto hourly probabilities via the diurnal curve.
async function dayFallbackGrid(R, G, dayFallback = null) {
  const makeGridObj = (id, issued, day) => ({
    id,
    issued,
    gridAt: (a) => {
      const exp = 4.5 * 4 * DIURNAL[new Date(a * 1000).getUTCHours()];
      return day.map(x => 1 - (1 - Math.min(0.98, x)) ** exp);
    },
  });
  if (dayFallback?.geo) {
    const day = N.geoToGrid(G, dayFallback.geo);
    if (day.some(v => v > 0)) return makeGridObj(dayFallback.id || 'day0', dayFallback.issued || null, day);
  }
  const D = R.filter(r => r.day === '0' && !r.hour).sort((a, b) => b.i - a.i)[0] || R.filter(r => r.day === '0').sort((a, b) => b.i - a.i)[0];
  if (!D) return null;
  const u = D.url || (ST + encodeURIComponent(D.path) + '?alt=media');
  let geo = null;
  try { const res = await again(u); if (res.ok) geo = await res.json(); } catch { geo = null; }
  if (!geo) return null;
  const day = N.geoToGrid(G, geo);
  if (!day.some(v => v > 0)) return null;
  return makeGridObj(D.id, D.i - 900, day);
}
async function hourcast(region, G, T, base, dayFallback = null) {
  const own = region; region = N.REGIONS[region].src || region; const mine = await opened(base, region, G, T).catch(() => null); if (mine) return mine;
  // Check Firestore automatic Hourcast runs FIRST (full unified region bounding box), before legacy demo .bin fallbacks.
  let R = [];
  try { R = (await query(Math.round((T - 30 * 3600) * 1000), Math.round(T * 1000))).filter(r => r.region === region && r.i <= T && (!r.st || r.st === 'completed')); } catch (e) { R = []; }
  const H = R.filter(r => r.hour && r.day !== '2').sort((a, b) => b.i - a.i || a.day - b.day), hc = [], need = [T - 7200, T + 3 * 3600], cover = new Set(); let first = null;
  for (const r of H) { if (need[0] >= r.i && first && cover.size >= 5) break; try { const doc = await (await again(`${FS}/system_stats/storm_timing_run_${r.id}`)).json(), w = (doc.fields?.windows?.arrayValue?.values || []).map(x => x.mapValue.fields).map(f => ({ a: Date.parse(val(f.validFrom)) / 1000, b: Date.parse(val(f.validTo)) / 1000, u: val(f.geojsonUrl), sv: val(f.severity?.mapValue?.fields?.geojsonUrl) })).filter(x => x.b > need[0] && x.a < need[1] && x.b - x.a <= 7200);
    for (const x of w) { const h = Math.floor(x.a / 3600); if (cover.has(h)) continue; const p = await pts(x.u); if (!p) continue; cover.add(h); first ??= r; hc.push({ a: x.a, b: x.b, i: 0, sv: x.sv, g: N.hourGrid(G, p) }); } if (cover.size >= 6) break; } catch (e) { /* try next run */ } }
  if (hc.some(w => T + 1800 >= w.a && T + 1800 < w.b)) return { hc, src: 'Hourcast', note: `issued ${iso(first.i - 900).slice(11, 16)} UTC`, id: first?.id || null, issued: first ? first.i - 900 : null, manual: false };
  // Legacy demo archive fallback (England core .bin) only when Firestore has no Hourcast windows covering T; blend with full-box Day 0 outside LEGACY_ENGLAND.
  const dayBg = await dayFallbackGrid(R, G, dayFallback);
  demos ??= await fetch(DATA + 'index.json').then(r => r.ok ? r.json() : []).catch(() => []);
  const d = own === region && demos.find(x => x.region === region && T >= x.a + 7200 && T <= x.b - 1800);
  if (d) {
    const k = 'demo2-' + d.id + '-' + G.NC + 'x' + G.NR + '-' + (dayBg?.id || 'flr');
    if (!hours.has(k)) {
      const b = new Uint8Array(await new Response((await fetch(`${DATA}${d.id}.bin`)).body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), nw = b.length / (d.nc * d.nr), dHc = [];
      for (let i = 0; i < nw; i++) {
        const p = new Float32Array(d.nc * d.nr); for (let q = 0; q < p.length; q++) p[q] = b[i * p.length + q] / 250;
        const a = d.a + i * 3600;
        const bg = dayBg ? dayBg.gridAt(a) : 0.02 * 24 * 4 * DIURNAL[new Date(a * 1000).getUTCHours()];
        dHc.push({ a, b: a + 3600, i: 0, g: resampleLegacy(p, d, G, bg) });
      }
      keep(hours, k, dHc, 60);
    }
    return {
      hc: hours.get(k), src: 'Hourcast',
      note: dayBg ? 'saved archive demo (England core; full-region Day 0 outside legacy box)' : 'saved archive demo (England core; diurnal outside legacy box)',
      id: `demo-${d.id}`, issued: d.a, manual: false,
    };
  }
  if (!dayBg) return flat(G, T);
  const t0 = Math.floor(T / 3600) * 3600 - 7200;
  return {
    hc: Array.from({ length: 7 }, (_, i) => { const a = t0 + i * 3600; return { a, b: a + 3600, i: 0, g: dayBg.gridAt(a) }; }),
    src: 'Daily map',
    note: 'no Hourcast was saved for this time, so the daily outlook with a typical daily cycle is used',
    id: dayBg.id || null, issued: dayBg.issued || null, manual: false,
  };
}

const LE = N.SLOTS, set = (T, region) => { const g = region === 'England' && W.held.find(h => T >= h.a && T < h.b); return g ? g.set : 'all'; };
const pick = (T, region) => { const k = set(T, region), q = W.radar; return [N.fillWeights(q.sets[k]), q.hour[k]]; };
onmessage = async ({ data: q }) => { const slot = q.slot || 'a', id = jobs[slot] = (jobs[slot] || 0) + 1, dead = () => id !== jobs[slot], tm = {}; try {
  if (!W) { const [a, c] = await Promise.all(['weights', 'clutter'].map(async f => (await fetch(`${DATA}${f}.json?v=19`)).json())); for (const g in c) if (N.REGIONS[g]) { const targetG = grid(g), m = new Uint8Array(targetG.n); if (g === 'England') { const oldG = N.makeGrid(N.LEGACY_ENGLAND, 1); for (const k of c[g]) { const nk = targetG.cell(oldG.lat((k / oldG.NC) | 0), oldG.lon(k % oldG.NC)); if (nk >= 0) m[nk] = 1; } } else { for (const k of c[g]) if (k >= 0 && k < m.length) m[k] = 1; } for (const f of [1, 2]) grid(g, f).clutter = m; } W = a; } const { region, fine } = q, G = grid(region); uk = ['England', 'Scotland', 'Ireland'].includes(region); const live = q.t == null; say(q.id, 'Loading lightning…', slot);
  let T, P = [], strikeSrcs = new Set(); if (live) { const c = await dayStrikes('live', true); T = Math.floor(c.to / 300) * 300; P = c.p; if (c.src) strikeSrcs.add(c.src); const st = Math.floor((T - 21600) / 86400) * 86400 + 21600; if (T - st < 9000) { const c2 = await dayStrikes(iso(st - 86400).slice(0, 10)); P = P.concat(c2.p); if (c2.src) strikeSrcs.add(c2.src); } }
  else { T = Math.round(q.t / 300) * 300; const now = Date.now() / 1000; if (T > now) throw Error('That time is in the future. Pick an earlier one, or use Live.'); const st = (t) => Math.floor((t - 21600) / 86400) * 86400; for (const s of new Set([st(T - 9000), st(T), Math.min(st(T + 10800), st(now))])) { const cs = now < s + 108000 + 600 ? await dayStrikes('live', true) : await dayStrikes(iso(s).slice(0, 10)); P = P.concat(cs.p); if (cs.src) strikeSrcs.add(cs.src); } }
  if (dead()) return; let base = live ? null : q.base || null; if (!live && !base && q.run) { base = await runHours(q.run).catch(() => null); if (dead()) return; if (base) postMessage({ id: q.id, slot, base: { id: base.id, region: base.region, windows: base.windows.map(x => ({ a: x.a, b: x.b })) } }); } say(q.id, 'Loading radar…', slot); const t0 = Math.floor(T / 86400) * 86400 - 86400, NB = 3 * 288, B = N.binStrikes(G, P, t0, NB); let lag = 0;
  if (live) { for (lag = 5; lag <= 30; lag += 5) if (await frame(region, 1, (T - lag * 60) * 1000, true)) break; if (lag > 30) lag = 10; }
  const D = { G, t0, NB, bins: B.bins, radar: new Map(), lag, hc: [] }, rf = [0, 15, 30, 45, 60, 75].map(m => (T - (lag + m) * 60) * 1000);   // the older frames steady the movement and let it check its last forecast
  const [h] = await Promise.all([hourcast(region, G, T, base, q.dayFallback || null), ...rf.map(async ms => { const z = await frame(region, 1, ms, live); if (z) D.radar.set(ms, z); })]); if (dead()) return; if (!h.hc) throw Error('No HOCO forecast was saved for this time and region.'); D.hc = h.hc;
  const b0Init = (T - t0) / 300, S = N.state(D, b0Init);
  D.align = N.alignHourcast(D, S);
  const alignInfo = D.align.km >= 12 && D.align.conf >= 0.15 ? { km: Math.round(D.align.km), dir: D.align.dir, conf: Math.round(D.align.conf * 100) } : null;
  const hot = N.initiationHotspots(D, S);
  let env = null, init = null;
  if (hot.points.length) {
    say(q.id, 'Checking sounding…', slot);
    const airs = await soundings(hot.points.map(p => [p.lat, p.lon]), T, { maxPts: hot.points.length, timeoutMs: 4000 });
    if (dead()) return;
    const samples = hot.points.map((p, idx) => ({ ...p, air: airs[idx] })).filter(s => s.air);
    env = samples.length ? N.soundingField(G, samples, hot.sigmaKm) : null;
    if (samples.length) {
      const quiet = samples.filter(s => s.kind === 'quiet'), use = quiet.length ? quiet : samples;
      const avg = (fn) => use.reduce((a, s) => a + fn(s.air), 0) / use.length;
      const initNowMax = Math.max(...use.map(s => s.air.initNow ?? s.air.initScore ?? 0));
      const initPeakMax = Math.max(...use.map(s => s.air.initPeak ?? s.air.initScore ?? 0));
      const capeMax = Math.round(Math.max(...use.map(s => s.air.capeMax3h ?? s.air.cape ?? 0)));
      const cinVals = use.map(s => s.air.cinNow).filter(Number.isFinite);
      const cinMinVals = use.map(s => s.air.cinMin3h).filter(Number.isFinite);
      const cinNow = cinVals.length ? Math.round(cinVals.reduce((a, b) => a + b, 0) / cinVals.length) : null;
      const cinMin3h = cinMinVals.length ? Math.round(cinMinVals.reduce((a, b) => a + b, 0) / cinMinVals.length) : null;
      const liVals = use.map(s => s.air.liMin3h).filter(Number.isFinite);
      const liMin = liVals.length ? +Math.min(...liVals).toFixed(1) : null;
      const lapse = +avg(a => a.lapseMax || 0).toFixed(1);
      const gammaM = +avg(a => a.gammaM || 5.5).toFixed(1);
      const lclMin = Math.round(Math.min(...use.map(s => s.air.lclMin3h ?? 1000)));
      const spread = +avg(a => a.spreadMin3h ?? 0).toFixed(1);
      const rising = initPeakMax - initNowMax > 0.12;
      const pctNow = Math.round(initNowMax * 100), pctPeak = Math.round(initPeakMax * 100);
      const note = !quiet.length
        ? `Non-electrified radar core${samples.length > 1 ? 's' : ''} relaxed initially via buoyancy (CAPE up to ${capeMax} J/kg).`
        : rising
          ? `Little radar sign yet, but sounding potential rises ${pctNow}%→${pctPeak}% over 3 h${cinNow != null && cinMin3h != null && cinMin3h < cinNow ? ` (CIN ${cinNow}→${cinMin3h} J/kg)` : ''} — keeping Hourcast's focused initiation area.`
          : initPeakMax >= 0.50
            ? `Little radar sign yet, but sounding supports initiation (${pctNow}%→${pctPeak}%, CAPE up to ${capeMax} J/kg) — preserving Hourcast's focused area.`
            : `Sounding initiation potential ${pctNow}%→${pctPeak}% (CAPE up to ${capeMax} J/kg${cinNow != null ? `, CIN ${cinNow} J/kg` : ''}) — damping quiet areas smoothly from Hourcast.`;
      init = {
        checked: hot.quietCount, coresChecked: hot.coreCount, got: samples.length, quietGot: quiet.length,
        initNow: pctNow, initPeak: pctPeak, score: pctPeak,
        capeMax, cinNow, cinMin3h, liMin, lapse, gammaM, lclMin, spread,
        sigmaKm: Math.round(hot.sigmaKm), pThresh: Math.round(hot.pThresh * 100), note,
      };
    }
  }
  // soundings ahead of live storms: where they will be in 90 minutes
  let env2 = null, pts2 = []; { const f = N.carry(G, G.blur(S.live, 15), S.mot, 90), o = Array.from({ length: G.n }, (_, k) => k).filter(k => f[k] > .1).sort((a, b) => f[b] - f[a]); for (const k of o) { if (pts2.length >= 10) break; const la = G.lat((k / G.NC) | 0), lo = G.lon(k % G.NC); if (pts2.every(p => Math.hypot((p.lat - la) * 111, (p.lon - lo) * 65) > 70)) pts2.push({ lat: la, lon: lo }); }
    if (pts2.length) { const airs = await soundings(pts2.map(p => [p.lat, p.lon]), T, { maxPts: 12, timeoutMs: 8000 }); pts2 = pts2.map((p, i) => ({ ...p, air: airs[i] })).filter(p => p.air); env2 = pts2.length ? N.soundingField(G, pts2, 70) : null; } }
  evaluate(q, D, S, T, region, env, h, P, t0, NB, env2, pts2); } catch (e) { postMessage({ id: q.id, error: String(e.stack || e) }); } };
const LA = [['Ireland', 51.3, 55.5, -10.7, -5.4], ['N England', 53.3, 55.7, -3.7, 0.4], ['Wales+Mids', 51.8, 53.3, -5.4, 1.9], ['S England', 49.9, 51.8, -5.9, 1.5]];
function evaluate(q, D, S, T, region, env, h, P, t0, NB, env2, pts2) {
  const G = D.G, G2 = grid(region, 2), n = G.n, b0 = (T - t0) / 300, [w, hw] = pick(T, region), align = D.align, res = [], bins = N.binStrikes(G2, P, t0, NB).bins;
  const near = G.dilate(G.dilate(N.footprint(G, D.bins, b0 - 6, b0))), lon = (k) => G.lon(k % G.NC), lat = (k) => G.lat((k / G.NC) | 0);
  const reg = Int8Array.from({ length: n }, (_, k) => LA.findIndex(r => lat(k) >= r[1] && lat(k) < r[2] && lon(k) >= r[3] && lon(k) < r[4]));
  // local trust: seen against expected in the last 2 hours, within ~100 km
  const lt = (() => { const o = new Float32Array(n), e = new Float32Array(n); for (let b = b0 - 21; b <= b0; b += 3) { const g = N.hcAt(D, D.t0 + b * 300 - 450, D.t0 + b * 300 - 900); if (!g) continue; const f = N.footprint(G, D.bins, b - 3, b); for (let k = 0; k < n; k++) { o[k] += f[k] / 8; e[k] += g[k] * N.HC_K / 8; } } const a = G.blur(o, 90), c = G.blur(e, 90); return Float32Array.from(a, (x, k) => Math.max(0.25, Math.min(4, (x + 0.01) / (c[k] + 0.01)))); })();
  const at = (s) => { const i = s / 30, a = hw[Math.floor(i)], b = hw[Math.ceil(i)], f = i % 1; return a.map((x, j) => x * (1 - f) + b[j] * f); };
  // strikes near each place: last 15 min against the 15 before (moved along), and ground struck 45 min to 3 h ago that is quiet now
  const cnt = (a, b) => { const o = new Float32Array(n); for (let i = a; i < b; i++) for (const k of D.bins[i] || []) o[k]++; return G.blur(o, 25); }, c1 = cnt(b0 - 3, b0), c2 = N.carry(G, cnt(b0 - 6, b0 - 3), S.mot, 15), gr = Float32Array.from(c1, (x, k) => Math.max(-1.5, Math.min(1.5, Math.log((x + .002) / (c2[k] + .002)))));
  const old = G.dilate(N.footprint(G, D.bins, b0 - 36, b0 - 9)), passed = G.blur(Float32Array.from(old, (x, k) => x > .3 && near[k] < .3 ? 1 : 0), 12);
  const cntL = (a, b) => { const o = new Float32Array(n); for (let i = a; i < b; i++) for (const k of D.bins[i] || []) o[k]++; return G.blur(o, 60); }, l1 = cntL(b0 - 6, b0), l2 = N.carry(G, cntL(b0 - 18, b0 - 6), S.mot, 45), grL = Float32Array.from(l1, (x, k) => Math.max(-1.5, Math.min(1.5, Math.log((x + .001) / (l2[k] / 2 + .001))))), grLC = new Map(), grLAt = (L) => { if (!grLC.has(L)) grLC.set(L, N.carry(G, G.blur(grL, 10), S.mot, L)); return grLC.get(L); };
  const HI = [0, 4, 8], truth = HI.map(i => { const s = N.STARTS[i], f = G2.dilate(N.footprint(G2, bins, b0 + s / 5, b0 + s / 5 + 12)); return Uint8Array.from({ length: n }, (_, k) => { const r = (k / G.NC) | 0, c = k % G.NC, a = r * 2 * G2.NC + c * 2; return f[a] >= .5 || f[a + 1] >= .5 || f[a + G2.NC] >= .5 || f[a + G2.NC + 1] >= .5 ? 1 : 0; }); });
  const raw = HI.map(i => N.hcAt(D, T + N.STARTS[i] * 60 + 1800, T)), mv = HI.map(i => N.carry(G, G.blur(near, 6 + N.STARTS[i] / 12), S.mot, N.STARTS[i] + 30));
  const strat = HI.map((_, j) => Int8Array.from({ length: n }, (_, k) => { const a = mv[j][k] > .3, x = raw[j]?.[k] || 0; return (a ? 0 : 4) + (x < .03 ? 0 : x < .1 ? 1 : x < .25 ? 2 : 3); }));
  const grM = HI.map(i => N.carry(G, G.blur(gr, 10), S.mot, N.STARTS[i] + 30));
  const cls = HI.map((_, j) => Int8Array.from({ length: n }, (_, k) => mv[j][k] > .3 ? (grM[j][k] > .4 ? 0 : grM[j][k] < -.4 ? 1 : 2) : passed[k] > .5 ? 3 : 4));
  const grC = new Map(), grAt = (L) => { if (!grC.has(L)) grC.set(L, N.carry(G, G.blur(gr, 10), S.mot, L)); return grC.get(L); };
  for (const [name, opt] of q.variants) { globalThis.OPT = opt; D.align = opt.noAlign ? { conf: 0 } : align; D.hca = null; const e = opt.noEnv ? null : env, S1 = { ...S, trust: opt.trustMin != null ? (D.slot = null, N.state(D, b0).trust) : S.trust, tf: opt.local ? Float32Array.from(lt, x => Math.max(opt.lmin || .25, Math.min(opt.lmax || 4, x ** (opt.lpow || 1)))) : null, adj: opt.air || opt.decay || opt.gone || opt.g2 ? (k, L) => { let z = 0; if (opt.g2) { const g = grAt(L)[k]; if (g > 0) z += opt.g2 * g * Math.exp(-L / 90); } const ramp = Math.max(0, Math.min(1, (L - 45) / 75)); if (opt.air && env2 && env2.w[k] > 0) { const h = Math.min(3, L / 60), i = Math.floor(h), j = Math.min(3, i + 1), v = env2.curve[i][k] * (1 - h + i) + env2.curve[j][k] * (h - i); z -= opt.air * env2.w[k] * Math.max(0, 1 - 2 * v) * ramp; } if (opt.decay) { const g = grLAt(L)[k]; if (g < 0) z += opt.decay * g * ramp; } if (opt.gone) z -= opt.gone * passed[k] * Math.exp(-L / 240); return z; } : opt.grow || opt.fade ? (k, L) => { const g = grAt(L)[k]; return g > 0 ? (opt.grow || 0) * g * Math.exp(-L / 90) : (opt.fade || 0) * g * Math.min(1, L / 60); } : null };
    const hc0 = D.hc; if (opt.passed) D.hc = hc0.map(x => ({ ...x, g: Float32Array.from(x.g, (v, k) => v * (1 - opt.passed * passed[k])) })); D.hcm = D.hcs = null;
    const F = N.LEADS15 ? null : LE.map(L => N.fields(D, S1, L)), out = LE.map((L, i) => F[i] ? N.predict(D, S1, L, w, F[i], e) : null), check = N.selfCheck(D, b0, w), RR = N.hourRadar(D, S1);
    const maps = HI.map(i => { const s = N.STARTS[i], u = N.unionOf(G, out, i), g = N.hcAligned(D, T + s * 60 + 1800, T); if (!u || !g) return null; const p = N.hourMap(G, N.hourInputs(G, u, g, RR, S1, s), check, at(s)); return N.refineHourMap(G, p, g, F.slice(i, i + 4), s, e, S1, check); });
    D.hc = hc0; res.push([name, score(maps), maps]); }
  globalThis.OPT = null; res.push(['hourcast', score(raw), raw]);
  function score(maps) { return maps.map((m, j) => { const o = {}; if (!m) return null; for (let k = 0; k < n; k++) { const r = reg[k]; if (r < 0) continue; const y = truth[j][k], p = Math.max(.001, Math.min(.999, m[k])); for (const key of ['R' + r, 'S' + strat[j][k], 'R' + r + 'C' + cls[j][k], 'C' + cls[j][k], 'C' + cls[j][k] + (strat[j][k] % 4 < 2 ? 'lo' : 'hi')]) { const a = o[key] ||= [0, 0, 0, 0, 0, 0, 0, 0]; a[0]++; a[1] += p; a[2] += y; a[3] += (p - y) ** 2; a[4] -= y ? Math.log(p) : Math.log(1 - p); if (p >= .2) { a[5]++; if (y) a[6]++; } } } return o; }); }
  const small = (m) => m && Uint8Array.from(m, x => Math.round(250 * x));
  postMessage({ id: q.id, T, src: h.src, note: h.note, hid: h.id, trust: S.trust, align: { km: align?.km, conf: align?.conf, dir: align?.dir }, env: !!env, dim: [G.NC, G.NR], box: [G.W, G.north, G.east, G.south], res: res.map(r => [r[0], r[1]]), airs: pts2.map(p => [p.lat.toFixed(1), p.lon.toFixed(1), Math.round(p.air.capeNow), Math.round(p.air.capeMax3h), p.air.cinNow, p.air.initCurve.map(x => +x.toFixed(2)).join()]), maps: q.maps ? Object.fromEntries(res.map(r => [r[0], r[2].map(small)])) : null, truth: q.maps ? truth : null, lt: q.maps ? small(lt.map(x => x / 4)) : null, near: q.maps ? small(near) : null, air: null });
}
postMessage({ ready: true });
