// HOCO Nowcast: does all the work off the page's main thread, so the map stays smooth. Nothing is sent to a server.
import * as N from './nowcast-core.js?v=92';
import { contours } from './vendor-d3-contour.js';
import { severe, soundings, soundingStatus, soundingsLate } from './nowcast-severe.js?v=94';
import { image, flashes, stability, cumulus, terrain, sunUp } from './nowcast-sat.js?v=93';
import * as SH from './nowcast-showers.js?v=93';
import * as CL from './nowcast-clouds.js?v=100';
import { zaps, room, bend, life, leant } from './radar-nowcast.js?v=32';
import * as TU from './nowcast-tune.js?v=14';
import * as GR from './nowcast-grow.js?v=13';
import * as MV from './nowcast-main.js?v=105';
import * as LK from './nowcast-luck.js?v=4';
import * as CF from './nowcast-field.js?v=91';
import * as SE from './nowcast-second.js?v=13';
import * as LN from './nowcast-learn.js?v=9';
import * as AX from './nowcast-extra.js?v=4';
import * as LV from './nowcast-level.js?v=3';
import * as MS from './nowcast-strikes.js?v=1';
const FS = 'https://firestore.googleapis.com/v1/projects/hoco-3b23e/databases/(default)/documents', ST = 'https://firebasestorage.googleapis.com/v0/b/hoco-3b23e.firebasestorage.app/o/', UKWX = 'https://ukwx.duckdns.org/lightning';
const pad = (n) => String(n).padStart(2, '0'), iso = (s) => new Date(s * 1000).toISOString(), val = (f) => f == null ? null : f.stringValue ?? f.timestampValue ?? f.booleanValue ?? f.integerValue ?? f.doubleValue ?? null;
const keep = (m, k, v, max) => { m.set(k, v); while (m.size > max) m.delete(m.keys().next().value); return v; };
const grids = {}, grid = (r, f = 1) => grids[r + f] ??= N.makeGrid(r, f), wide = {}, gridW = (r, f = 1) => wide[r + f] ??= N.makeGrid(r, f, undefined, N.MARGIN), strikes = new Map(), frames = new Map(), hours = new Map(), lists = new Map(); let W = null, demos = null, jobs = {};
const say = (id, m, slot) => postMessage({ id, slot, step: m });
// the hourly maps are kept at 2.5 km for the region; back to 0-1 on the wider 5 km grid
const wideOf = (GW, G, G2) => (m) => { const o = new Float32Array(GW.n), { r0, c0 } = GW.inner; for (let r = 0; r < G.NR; r++) for (let c = 0; c < G.NC; c++) o[(r + r0) * GW.NC + c + c0] = m[(2 * r + 1) * G2.NC + 2 * c + 1] / 250; return o; };
const again = async (u, o) => { for (let i = 0; ; i++) try { return await fetch(u, o); } catch (e) { if (i > 1) throw e; await new Promise(r => setTimeout(r, 700 * (i + 1))); } };

// UK and Ireland days up to 21 Dec 2026 are kept here as small files; anything else comes from the full European file
let small = null; async function dayUK(d) { small ??= fetch('data/nowcast/strikes/index.json').then(r => r.json()).then(j => j.days).catch(() => ({})); const n = (await small)[d]; if (n == null) return null; if (!n) return []; const r = await again(`data/nowcast/strikes/${d}.bin`); if (!r.ok) return null; const b = new DataView(await r.arrayBuffer()), t0 = Date.parse(d + 'T06:00Z') / 1000, u = (i) => b.getUint16(i * 2, true); return Array.from({ length: n }, (_, i) => ({ t: t0 + 2 * u(i), lon: u(n + i) / 65535 * 18 - 11.5, lat: u(2 * n + i) / 65535 * 13 + 48 })); }
let uk = true; async function dayStrikes(d, live) {
  if (!live && uk) { const k = 'uk' + d; if (!strikes.has(k)) { const p = await dayUK(d).catch(() => null); if (p) keep(strikes, k, { p, src: 'UK archive' }, 6); } if (strikes.has(k)) return strikes.get(k); }   // archive files run 06:00 to 06:00 UTC; only the UK part is kept
  const c = strikes.get(d); if (c && (!live || Date.now() - c.at < 45000)) return c;
  const r = await again(live ? UKWX + '/europe' : `${UKWX}/archive/europe/${d}.json`, live ? { cache: 'no-cache' } : {}); if (!r.ok) throw Error('No lightning data for this time.');
  const j = await r.json(), p = []; for (const q of j.points || []) if (q.lon > -12 && q.lon < 40 && q.lat > 38 && q.lat < 66) p.push(q); return keep(strikes, d, { p, at: Date.now(), to: Date.parse(j.fetched_at) / 1000, src: live ? 'UKWX Europe (live)' : 'UKWX Europe (archive)' }, 3); }
const loading = new Map(); function frame(region, fine, ms, live) { const k = region + fine + ms; if (frames.has(k)) return Promise.resolve(frames.get(k)); const id = k + !!live; if (!loading.has(id)) loading.set(id, frame1(region, fine, ms, live, k).finally(() => loading.delete(id))); return loading.get(id); }
async function frame1(region, fine, ms, live, k) { const G = gridW(region, fine); let z = await N.radarFrame(G, ms, live); if (!z && live) z = await N.radarFrame(G, ms, false); return z ? (z.part ? z : keep(frames, k, z, 40)) : null; }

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
      const u = Math.max(0, Math.min(1, edge / 10));
      const taper = 0.5 - 0.5 * Math.cos(Math.PI * u);
      out[k] = bg + taper * (interp - bg);
    }
  }
  return out;
}
// Latest full-box Day 0 HOCO forecast mapped onto hourly probabilities via the diurnal curve (fitted factor 2.3).
async function dayFallbackGrid(R, G, dayFallback = null) {
  const makeGridObj = (id, issued, day) => ({
    id,
    issued,
    gridAt: (a) => {
      const exp = 2.3 * 4 * DIURNAL[new Date(a * 1000).getUTCHours()];
      return day.map(x => 1 - (1 - Math.min(0.98, x)) ** exp);
    },
  });
  if (dayFallback?.geo) {
    const day = N.geoToGrid(G, dayFallback.geo);
    if (day.some(v => v > 0)) return makeGridObj(dayFallback.id || 'day0', dayFallback.issued || null, day);
  }
  const D = R.filter(r => r.day === '0' && !r.hour).sort((a, b) => b.i - a.i)[0] || R.filter(r => r.day === '0').sort((a, b) => b.i - a.i)[0];
  if (!D) return null;
  let geo = null;
  // Prefer Firebase Storage alt=media URL because GCS signed URLs expire after 7 days.
  for (const u of [ST + encodeURIComponent(D.path) + '?alt=media', D.url]) {
    if (!u) continue;
    try { const res = await again(u); if (res.ok) { geo = await res.json(); break; } } catch { geo = null; }
  }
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
  demos ??= await fetch('data/nowcast/index.json').then(r => r.ok ? r.json() : []).catch(() => []);
  const d = own === region && demos.find(x => x.region === region && T >= x.a && T <= x.b - 1800);
  if (d) {
    const k = 'demo2-' + d.id + '-' + G.NC + 'x' + G.NR + '-' + (dayBg?.id || 'flr');
    if (!hours.has(k)) {
      const b = new Uint8Array(await new Response((await fetch(`data/nowcast/${d.id}.bin`)).body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), nw = b.length / (d.nc * d.nr), dHc = [];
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
      note: dayBg ? 'saved archive demo for England & Wales; daily outlook used for Ireland, Scotland and the North Sea' : 'saved archive demo for England & Wales; diurnal floor outside legacy box',
      dayMapNote: dayBg ? 'Ireland, Scotland & North Sea use the daily outlook' : null,
      id: `demo-${d.id}`, issued: d.a, manual: false,
    };
  }
  if (!dayBg) return flat(G, T);
  const t0 = Math.floor(T / 3600) * 3600 - 7200;
  return {
    hc: Array.from({ length: 7 }, (_, i) => { const a = t0 + i * 3600; return { a, b: a + 3600, i: 0, g: dayBg.gridAt(a) }; }),
    src: 'Daily map',
    note: 'no Hourcast was saved for this time, so the daily outlook with a typical daily cycle is used for the whole region',
    dayMapNote: 'Whole region uses the daily outlook',
    id: dayBg.id || null, issued: dayBg.issued || null, manual: false,
  };
}

const LE = N.SLOTS, set = (T, region) => { const g = region === 'England' && W.held.find(h => T >= h.a && T < h.b); return g ? g.set : 'all'; };
const pick = (T, region) => { const k = set(T, region), q = W.radar; return [N.fillWeights(q.sets[k]), q.hour[k]]; };
// The ensemble: 19 more versions of the Radar Nowcast, made when the page asks for them. Everything slow is shared; each version picks its own clouds and places for new storms, and is a bit faster or slower,
// turned left or right, stronger or weaker, and its big systems fade sooner or later. How much: from the errors on past days (SPREAD).
const ENS = {}, TONE = (s) => s <= 60 ? .9 - .4 * s / 60 : .5 - .2 * Math.min(1, (s - 60) / 60), SPREAD = { speed: .2, turn: 14, dz: 2.5, fade: .5, go: 1, late: 22, e: 4.5, lone: .9 };   // rain areas after 1 and 2 hours on past days: half of them more than 13 and 27% too fast or slow, 9 and 17 degrees off; their size off by a third and a half (about 2.5 dBZ an hour)
// Seven of them also go by rules from before today's changes (Handry, 25 December: a bit more difference, use the versions from before the improvements). Each of these was a little worse on past days on
// average, but on a single day any of them can be the right one.
const OLDER = { 3: ['storms may crowd', { crowd: 1 }], 5: ['new storms outside the risk areas too', { risk: 1 }], 8: ['no check of the sounding or the cloud shield', { air: 1 }], 11: ['big storms do not fade', { keep: 1 }], 14: ['rain turned to the right', { turn: 1 }], 16: ['unstable air alone is enough', { trigger: 1, risk: 1 }], 18: ['storms may crowd and do not fade', { crowd: 1, keep: 1 }] };
function versions(E, n = 19) { if (E.out) return E.out; const out = [];
  for (let z = 1; z <= n; z++) { let sd = z * 48271 + 11; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647, g = () => { rnd(); return Math.max(-2.2, Math.min(2.2, Math.sqrt(-2 * Math.log(rnd() || .5)) * Math.cos(6.2832 * rnd()))); };
    const m = { z, s: +(1 + SPREAD.speed * g()).toFixed(3), a: +(SPREAD.turn * g() * Math.PI / 180).toFixed(3), dz: +(SPREAD.dz * g()).toFixed(2), f: +Math.exp(SPREAD.fade * g()).toFixed(2), w: [rnd(), rnd(), rnd(), rnd()].map(v => +(6.2832 * v).toFixed(2)), go: +Math.exp(SPREAD.go * g() - SPREAD.go ** 2 / 2).toFixed(2), late: Math.round(SPREAD.late * g()), e: +(SPREAD.e * g()).toFixed(1), l: +Math.exp(SPREAD.lone * g()).toFixed(2), q: [rnd(), rnd(), rnd()].map(v => +(6.2832 * v).toFixed(2)) }, o = OLDER[z]; if (o) { m.how = o[0]; if (o[1].keep) m.f = .1; if (o[1].turn) m.a = +(m.a + .17).toFixed(3); }
    m.rain = MV.start(E.grow(z, o?.[1]), m, E.wide).map(s => { const [c, k] = bend(m, s.la, s.lo); return { ...s, vx: s.vx * c - s.vy * k, vy: s.vx * k + s.vy * c, k: Math.min(2, (s.k ?? .6) * m.f) }; }); if (E.near) m.rain = m.rain.concat(E.near(m.rain, m).map(s => { const [c, k] = bend(m, s.la, s.lo); return { ...s, vx: s.vx * c - s.vy * k, vy: s.vx * k + s.vy * c }; })); m.rain = leant(m.rain, E.air); out.push(m); }
  return E.out = out; }
// the luck of each version: which of the storms that could form in new places do (nowcast-luck.js). The main version does not use it, nor does the density map, whose numbers were set with the showers from before (base)
function fated(E) { const L = versions(E), F = E.fate; if (!F) return L; return E.dealt ??= L.map(m => { try { return { ...m, rain: LK.lucky(F.G, m.z, F.T, F.P(), F.fresh, m.rain, F.mot), base: m.rain }; } catch { return m; } }); }
function members({ id, slot = 'a' }) { const E = ENS[slot]; postMessage({ id, slot, ens: E && E.id === id ? fated(E) : null }); }
// ---- everything the Nowcast will need, asked for at once. It used to wait for the lightning, then for one radar picture after another, and only then for the satellite: 9 seconds before the slowest pictures were even asked for.
// The times are worked out as below; a picture asked for twice comes once. One that turns out not to be needed does no harm.
function ahead(q, GW) { const live = q.t == null, now = Date.now() / 1000, T = Math.floor((live ? now : q.t) / 300) * 300, R = live ? Math.min(T - 300, Math.floor((now - 400) / 300) * 300) : T, region = q.region; if (T > now) return; try { helper(); LN.model(region); } catch { /* old browser */ }
  for (const m of [0, 5, 10, 15, 20, 30, 40, 45, 50, 60, 75]) frame(region, 1, (R - m * 60) * 1000, live).catch(() => null);
  if (q.plain !== 1) AX.load(T, region); if ((LN.covers(T, region) || LN.abroad(region)) && q.plain !== 1) LN.pictures(GW, T, image).catch(() => null); stability(GW, T).catch(() => null);
  if (SH.daytime((T / 3600) % 24) > 0) { const at = SH.satTimes(R, 0), l = CL.fresh(at.m, T, live), day = (l) => CL.daylight(GW, at.m, l).catch(() => null), C = CL.times(at.m, l).map(t => SH.cold(GW, t).catch(() => null)); day(l); if (live) Promise.all(C.slice(0, 2)).then(([a, b]) => { if (!a || SH.twin(a, b)) day(l + 10); }); for (const t of at.cold) SH.cold(GW, t).catch(() => null); for (const t of at.flash) SH.flash(GW, t).catch(() => null); }
  for (const a of [20, 60]) SH.cold(GW, (Math.floor((T / 60 - 5) / 10) * 10 - a) * 60000).catch(() => null); }
// ---- the trained models on another core (nowcast-helper.js), or here where the browser cannot do that. key: what went in; the same again gives the last answer
let aide, asks = 0, last = null; const waiting = new Map();
function helper() { if (aide === undefined) { try { aide = new Worker(new URL('./nowcast-helper.js?v=2', import.meta.url), { type: 'module' }); aide.onmessage = ({ data: m }) => { const w = waiting.get(m.id); waiting.delete(m.id); w?.(m); }; aide.onerror = (e) => { e.preventDefault?.(); aide = null; for (const w of waiting.values()) w({}); waiting.clear(); }; aide.postMessage({}); } catch { aide = null; } } return aide; }
async function chances(GW, region, T, key, g, maps) { key = [region, T, ...key]; if (last && last.key.length === key.length && last.key.every((v, i) => v === key[i])) return last.Q; const C = maps(), a = helper(); let Q = null;
  if (a) { const id = ++asks, m = await new Promise(ok => { waiting.set(id, ok); a.postMessage({ id, region, T, C, F: g.F }); setTimeout(() => ok({}), 25000); }); waiting.delete(id); if (m.Q) { Q = m.Q; Q.mix = m.mix; } }
  Q ||= LN.chances(GW, g.J, C, T, g.F); last = { key, Q }; return Q; }
// a moment for messages from the helper and for pictures that have come in
const breathe = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
onmessage = async ({ data: q }) => { if (q.ens) return members(q); const slot = q.slot || 'a', id = jobs[slot] = (jobs[slot] || 0) + 1, dead = () => id !== jobs[slot], tm = {}; let asked = 0, got = 0; const tk = (p) => { asked++; const f = () => { got++; if (!dead()) postMessage({ id: q.id, slot, prog: q.retry || q.again ? .92 : Math.min(.86, .06 + .8 * got / Math.max(34, asked)) }); }; Promise.resolve(p).then(f, f); return p; }, rest = []; try {
  const begun = performance.now(), G0 = gridW(q.region); if (!q.retry && !q.again) ahead(q, G0); if (!W) { const more = Promise.all(['showers', 'clouds', 'rain', 'daylight', 'field', 'tune'].map(n => fetch(`data/nowcast/${n}.json?v=3`).then(r => r.ok ? r.json() : null).catch(() => null))), [a, c, f] = await Promise.all([fetch('data/nowcast/weights.json?v=20').then(r => r.json()), fetch('data/nowcast/clutter.json?v=19').then(r => r.json()), fetch('data/nowcast/new-storms.json?v=5').then(r => r.json()).catch(() => null)]); W = a; W.fresh = f; [W.showers, W.clouds, W.rain, W.daylight, W.field, W.tune] = await more; W.echoes = Object.keys(c).filter(g => Array.isArray(c[g])).flatMap(g => { const from = N.makeGrid(g === 'England' ? N.LEGACY_ENGLAND : g, 1); return c[g].map(k => [from.lat((k / from.NC) | 0), from.lon(k % from.NC)]); }); } const { region, fine } = q, GW = gridW(region), G = grid(region); if (!GW.clutter) { const m = new Uint8Array(GW.n); for (const [la, lo] of W.echoes) { const k = GW.cell(la, lo); if (k >= 0) m[k] = 1; } GW.clutter = gridW(region, 2).clutter = m; } uk = ['England', 'Scotland', 'Ireland'].includes(region); const live = q.t == null; say(q.id, 'Loading lightning…', slot);
  let T, P = [], strikeSrcs = new Set(); const nowS = Date.now() / 1000; if (live) { const metSoon = uk ? MS.recent(nowS - 9900, nowS) : null, c = await dayStrikes('live', true).catch(async e => { if (!(await metSoon)?.length) throw e; return { p: [], to: Date.now() / 1000 - 60, src: '' }; }); T = Math.floor(c.to / 300) * 300; P = c.p; if (c.src) strikeSrcs.add(c.src); const st = Math.floor((T - 21600) / 86400) * 86400 + 21600; if (T - st < 9000) { const c2 = await dayStrikes(iso(st - 86400).slice(0, 10)); P = P.concat(c2.p); if (c2.src) strikeSrcs.add(c2.src); } const met = await metSoon; if (met?.length && !MS.late(P, met, T + 60)) { P = MS.join(P, met); strikeSrcs.add('Met Office (live)'); } }
  else { T = Math.round(q.t / 300) * 300; const now = Date.now() / 1000; if (T > now) throw Error('That time is in the future. Pick an earlier one, or use Live.'); const st = (t) => Math.floor((t - 21600) / 86400) * 86400; for (const s of new Set([st(T - 9000), st(T), Math.min(st(T + 10800), st(now))])) { const cs = now < s + 108000 + 600 ? await dayStrikes('live', true) : await dayStrikes(iso(s).slice(0, 10)); P = P.concat(cs.p); if (cs.src) strikeSrcs.add(cs.src); } const met = uk ? await MS.recent(T - 9000, Math.min(T + 10800, now)) : null; if (met?.length && !MS.late(P, met, Math.min(T + 10800, now))) { P = MS.join(P, met); strikeSrcs.add('Met Office'); } }
  if (dead()) return; let base = live ? null : q.base || null; if (!live && !base && q.run) { base = await runHours(q.run).catch(() => null); if (dead()) return; if (base) postMessage({ id: q.id, slot, base: { id: base.id, region: base.region, windows: base.windows.map(x => ({ a: x.a, b: x.b })) } }); } say(q.id, 'Loading radar…', slot); const t0 = Math.floor(T / 86400) * 86400 - 86400, NB = 3 * 288, B = N.binStrikes(GW, P, t0, NB); let lag = 0;
  const hourSoon = tk(hourcast(region, GW, T, base, q.dayFallback || null)); hourSoon.catch(() => {}); if (W.fresh?.terrain) terrain(GW).catch(() => null);   // neither needs the radar, so they do not wait for it
  // a radar picture is there at once under its time, but at first it is a copy of the one before; the real one comes 6.5 minutes after its time (measured on 26 December 2026)
  if (live) { for (lag = 5; lag <= 30; lag += 5) if (Date.now() / 1000 - (T - lag * 60) >= 400 && await frame(region, 1, (T - lag * 60) * 1000, true)) break; if (lag > 30) lag = 10; }
  // how many minutes the picture with this time is a copy of an older one (null: longer than 2 hours)
  const held = async (ms) => { for (let k = 0; k <= 120; k += 5) { if (k && k % 15 === 5) for (let j = 5; j <= 15; j += 5) frame(region, 1, ms - (k + j) * 60000, live).catch(() => null); if (!N.copied(await frame(region, 1, ms - k * 60000, live), await frame(region, 1, ms - (k + 5) * 60000, live))) return k; } return null; };
  const hang = await held((T - lag * 60) * 1000); if (dead()) return; if (hang) lag += hang;   // the last real picture, as old as it is: everything after it is worked out with the movement before the feed hung
  const D = { G: GW, t0, NB, bins: B.bins, radar: new Map(), lag, hc: [] }, rf = [0, 15, 30, 45, 60, 75].map(m => (T - (lag + m) * 60) * 1000);   // the older frames steady the movement and let it check its last forecast
  const early = Promise.all([...[lag, lag + 5, lag + 10, lag + 15, lag + 30].map(m => tk(frame(region, 1, (T - m * 60) * 1000, live))), tk(stability(GW, T).catch(() => null)), W.fresh?.terrain ? terrain(GW) : null]);
  const [h] = await Promise.all([hourSoon, ...rf.map(async ms => { const z = await tk(frame(region, 1, ms, live)); if (z && hang !== null) D.radar.set(ms, z); })]); if (dead()) return; if (!h.hc) throw Error('No HOCO forecast was saved for this time and region.'); D.hc = h.hc;
  // the feed is back, but some of the older pictures are copies: in their place the last real one, moved on to that time
  let hung = null; if (hang !== null) for (let i = rf.length - 2; i > 0; i--) if (N.copied(D.radar.get(rf[i]), D.radar.get(rf[i + 1]))) { const a = rf[i + 1], k = await held(a); if (k === null || dead()) break; const m0 = a - k * 60000, R = new Map(); for (const m of [0, 15, 30, 45]) { const z = await frame(region, 1, m0 - m * 60000, live); if (z) R.set(m0 - m * 60000, z); } const src = R.get(m0); if (!src) break; const mv = N.state({ ...D, lag: T / 60 - m0 / 60000, radar: R, mot: null }, (T - t0) / 300).mot; let end = m0; for (let j = i + 1; j > 0; j--) { const ms = rf[j], z = D.radar.get(ms); if (ms <= m0 || (j <= i && !N.copied(z, src) && !N.copied(z, frames.get(region + 1 + a)))) continue; const o = Uint8Array.from(N.carry(GW, src, mv, (ms - m0) / 60000), Math.round); if (src.rain) o.rain = N.carry(GW, src.rain, mv, (ms - m0) / 60000); D.radar.set(ms, o); end = Math.max(end, ms); } hung = [m0, end]; break; }
  const heard = P; { const raw = P; P = await N.dropStrays(GW, P, T, live ? T + 1 : Math.min(T + 10800, Date.now() / 1000), lag, ms => D.radar.has(ms) ? D.radar.get(ms) : frame(region, 1, ms, live)); if (dead()) return; if (P !== raw) D.bins = N.binStrikes(GW, P, t0, NB).bins; }
  const b0Init = (T - t0) / 300; let S = N.state(D, b0Init);
  // a lightning feed that has stopped would look like every storm dying at once
  let europe = null; if (live) { let last = 0, before = 0; for (const p of P) if (p.t <= T && p.t > last) last = p.t; for (const p of P) if (p.t <= last && p.t > last - 3600) before++; europe = { gap: T - last, before }; }
  const gap = N.feedGap(D, b0Init, europe); if (gap) { D.bins = N.holdStrikes(D, b0Init, gap, S.mot); D.slot = null; S = N.state(D, b0Init); }
  // every shower on its own: radar 10 minutes apart for the last hour, cloud tops and lightning from the satellite
  // the newest cloud pictures there are: when live, one that may just have come in is tried first
  // (asked for a picture that is not there yet, the service sends the one before it, under the new time: then two pictures are the same, no cloud would seem to grow, and the one before is taken as the newest)
  let dayLag; const lagSoon = new Promise(r => { dayLag = r; }), cl0 = (m) => CL.fresh(m, T, live), newest = async (m, get) => { let l = cl0(m); if (live) for (let i = 0; i < 2; i++) { const [a, b] = await Promise.all(CL.times(m, l).slice(0, 2).map(get)); if (a && !SH.twin(a, b)) break; l += 10; } if (live) dayLag(l); const o = await Promise.all(CL.times(m, l).map(get)); o.lag = l; return o; }, newDay = async (m) => { const l = live ? await lagSoon : cl0(m); return await CL.daylight(GW, m, l) || (live ? CL.daylight(GW, m, l + 10) : null); };
  const shSoon = W.showers && SH.daytime((T / 3600) % 24) > 0 ? (async () => { const at = SH.satTimes(T, lag), wait = (p, ms) => tk(Promise.race([p.catch(() => null), new Promise(r => setTimeout(() => r(null), ms))])), [z, ir, L, tops, sun] = await Promise.all([Promise.all([0, 10, 20, 30, 40, 50, 60].map(m => tk(frame(region, 1, (T - (lag + m) * 60) * 1000, live).then(z => { const ms = (T - (lag + m) * 60) * 1000; return hang === null || (hung && ms > hung[0] && ms <= hung[1]) ? null : z; }).catch(() => null)))), Promise.all(at.cold.map(t => wait(SH.cold(GW, t), 6000))), Promise.all(at.flash.map((t, i) => wait(SH.flash(GW, t), 6000).then(f => [10 * (i + 1), f]))), W.clouds ? newest(at.m, t => wait(SH.cold(GW, t), 6000)) : null, W.clouds && W.daylight ? wait(newDay(at.m), Math.max(3000, 14000 - performance.now() + begun)) : null]); return { z, ir, L, tops, sun }; })().catch(() => null) : null;
  const coldSoon = W.tune ? Promise.all([20, 60].map(a => tk(Promise.race([SH.cold(GW, (Math.floor((T / 60 - 5) / 10) * 10 - a) * 60000).catch(() => null), new Promise(r => setTimeout(() => r(null), 8000))])))) : Promise.resolve([]);   // cloud tops, by night too
  if (q.plain !== 1) AX.load(T, region);
  const learnSoon = LN.covers(T, region) && q.plain !== 1 ? Promise.all([LN.pictures(GW, T, image), LN.model().then(async J => { if (!J) return null; const late = hang === null || hang > 20 || hung, near = late ? null : LN.fresh(GW, await Promise.all(LN.FRESH.map(m => frame(region, 1, (T - (lag + m) * 60) * 1000, live).catch(() => null))), J.cal); return { J, F: near?.F, Z: LN.FRESH.map(m => frames.get(region + 1 + (T - (lag + m) * 60) * 1000)), wet: near?.wet || await LN.rain(GW, T, J.radar) }; })]).catch(() => null) : Promise.resolve(null);
  const secondSoon = region in SE.MAPS ? Promise.race([(T - 3.55 * 3600 < SE.FIRST ? SE.past(T, SE.MAPS[region]) : SE.load(T, SE.MAPS[region])).catch(() => null), new Promise(r => setTimeout(() => r(null), 6000))]) : Promise.resolve(null);
  const seconds = secondSoon.then(guide => ({ guide, second: N.STARTS.map(s => guide && q.plain !== 1 ? SE.at(GW, guide, T, s) : null) })), third = (S2) => S2[8] || S2[7] || S2[6] || S2[5];
  // the trained models need nothing from the calculation below, so they start as soon as their pictures are here
  const abroadSoon = LN.abroad(region) && q.plain !== 1 && !(hang === null || hang > 20 || hung) ? Promise.all([LN.pictures(GW, T, image), LN.model(region), ...[0, 30].map(m => frame(region, 1, (T - (lag + m) * 60) * 1000, live).catch(() => null))]).then(async ([pics, J, a, b]) => { if (dead() || !pics || !J || !a?.rain || !b?.rain || a.part || b.part) return null; return { J, Q: await chances(GW, region, T, [...pics, a, b, heard.length], { J }, () => LN.mapsAbroad(GW, T, pics, [a, b], heard)) }; }).catch(() => null) : Promise.resolve(null);
  const learnedSoon = Promise.all([learnSoon, seconds]).then(async ([a, { guide, second: S2 }]) => { const [pics, g] = a || []; if (dead() || !pics || !g?.wet || !S2[0] || !S2[4] || !third(S2)) return null; return { J: g.J, Q: await chances(GW, region, T, [...pics, ...g.Z, ...(g.F ? [] : g.wet), guide.t0, heard.length], g, () => LN.maps(GW, T, pics, g.wet, heard, [S2[0], S2[4], third(S2)])) }; }).catch(() => null);
  const cuSoon = W.fresh?.cumulus ? cumulus(G, GW, T, S.mot).catch(() => null) : Promise.resolve(null);   // only when the trees in use know about cumulus
  const hot = N.initiationHotspots(D, S);
  const night = sunUp(GW, T)[(GW.NR >> 1) * GW.NC + (GW.NC >> 1)] <= .05; let airUp = [];   // the soundings asked for anyway also say how unstable the air is higher up, for storms at night
  let env = null, airNear = [], init = null, thin = false;   // thin: some soundings had not arrived in time
  if (hot.points.length) {
    say(q.id, 'Checking sounding…', slot);
    const airs = await soundings(hot.points.map(p => [p.lat, p.lon]), T, { maxPts: hot.points.length, timeoutMs: 4000 });
    if (dead()) return; airUp = hot.points.map((p, i) => ({ lat: p.lat, lon: p.lon, air: airs[i] })).filter(p => p.air);
    const samples = hot.points.map((p, idx) => ({ ...p, air: airs[idx] })).filter(s => s.air); thin = samples.length < hot.points.length; airNear = samples;
    env = samples.length ? N.soundingField(GW, samples, hot.sigmaKm) : null;
    if (samples.length) {
      const quiet = samples.filter(s => s.kind === 'quiet'), stormSamples = samples.filter(s => s.kind === 'storm'), use = quiet.length ? quiet : samples;
      const avg = (fn) => use.reduce((a, s) => a + fn(s.air), 0) / use.length;
      const initNowMax = Math.max(...use.map(s => s.air.initNow ?? s.air.initScore ?? 0));
      const initPeakMax = Math.max(...use.map(s => s.air.initPeak ?? s.air.initScore ?? 0));
      const maintMax = Math.round(Math.max(...samples.map(s => s.air.maintPeak ?? 0)) * 100);
      const shearMax = Math.round(Math.max(...samples.map(s => s.air.shearMax3h ?? s.air.shear ?? 0)));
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
      const stormLongNote = stormSamples.length > 0 && maintMax >= 55
        ? `Active storm inflow supports longevity (${maintMax}%, shear up to ${shearMax} m/s).`
        : '';
      const baseNote = !quiet.length
        ? (stormLongNote || `Non-electrified radar core${samples.length > 1 ? 's' : ''} relaxed initially via buoyancy (CAPE up to ${capeMax} J/kg).`)
        : rising
          ? `Little radar sign yet, but sounding potential rises ${pctNow}%→${pctPeak}% over 3 h${cinNow != null && cinMin3h != null && cinMin3h < cinNow ? ` (CIN ${cinNow}→${cinMin3h} J/kg)` : ''} — keeping Hourcast's focused initiation area.`
          : initPeakMax >= 0.50
            ? `Little radar sign yet, but sounding supports initiation (${pctNow}%→${pctPeak}%, CAPE up to ${capeMax} J/kg) — preserving Hourcast's focused area.`
            : `Sounding initiation potential ${pctNow}%→${pctPeak}% (CAPE up to ${capeMax} J/kg${cinNow != null ? `, CIN ${cinNow} J/kg` : ''}) — damping quiet areas smoothly from Hourcast.`;
      const note = quiet.length && stormLongNote ? `${baseNote} ${stormLongNote}` : baseNote;
      init = {
        checked: hot.quietCount, coresChecked: hot.coreCount, stormChecked: hot.stormCount || 0, got: samples.length, quietGot: quiet.length, stormGot: stormSamples.length,
        initNow: pctNow, initPeak: pctPeak, score: pctPeak, maintMax, shearMax,
        capeMax, cinNow, cinMin3h, liMin, lapse, gammaM, lclMin, spread,
        sigmaKm: Math.round(hot.sigmaKm), pThresh: Math.round(hot.pThresh * 100), note,
      };
    } else {
      const stSnd = soundingStatus();
      init = {
        unavailable: true, status: stSnd.status,
        checked: hot.quietCount, coresChecked: hot.coreCount, stormChecked: hot.stormCount || 0, got: 0,
        note: stSnd.status === 'daily_limit' ? 'Soundings unavailable (daily limit reached) — using neutral atmosphere.' : soundingsLate() ? 'Soundings are still loading — the map will update when they arrive.' : 'Soundings unavailable — using neutral atmosphere.',
      };
    }
  }
  say(q.id, 'Working it out…', slot); const b0 = (T - t0) / 300; let c = performance.now(); const [w, hw] = pick(T, region), G2 = grid(region, 2), out = [], F = [];
  // the forecast itself, on 5 km cells. Where we are less sure it is also smoothed more.
  for (const L of LE) { const f = N.fields(D, S, L); F.push(f); if (!f) { out.push(null); continue; } out.push(N.predict(D, S, L, w, f, env)); }
  await breathe(); if (dead()) return;
  // the hour view, on the same measure as Hourcast: within 20 km, in the hour from each start time
  const check = N.selfCheck(D, b0, w), at = (s) => { const i = s / 30, a = hw[Math.floor(i)], b = hw[Math.ceil(i)], f = i % 1; return a.map((x, j) => x * (1 - f) + b[j] * f); };
  const E5 = await early; if (dead()) return; const land = E5.pop(), li = E5.pop(), RR = N.hourRadar(D, S), HH = N.STARTS.map(s => N.hcAt(D, T + s * 60 + 1800, T)), first = N.STARTS.map((s, i) => { const u = N.unionOf(GW, out, i), h = HH[i]; return u && h ? N.hourMap(GW, N.hourInputs(GW, u, h, RR, S, s), check, at(s)) : null; });
  // new storms, from radar, Hourcast, satellite instability and building cumulus
  let topsNow = null, lit1 = [], shown = null, cloudy = [], newRain = [], sprout = () => [], alive = null, litNear = null, roof = null, trig = CL.trigger(GW, P, T, []); if (shSoon) { const g = await shSoon; if (dead()) return; topsNow = g?.tops; if (g?.z[0]) { const tidy = g.z.map((z, i) => z && (N.echo(D, (T - (lag + 10 * i) * 60) * 1000) || SH.tidy(GW, z))); shown = SH.find(GW, { T: (T / 60 - lag) * 60, z: tidy, ir: g.ir, li, H: [30, 90, 150].map(m => N.hcAt(D, T + m * 60, T)), P: P.filter(p => p.t <= T), L: g.L, hill: land?.hill }); const J = W.held.some(h => T >= h.a && T < h.b) ? 'held' : 'all'; for (const c of shown) c.p = SH.chances(W.showers, J, c);
    // clouds that are growing before radar shows a shower
    if (g.tops?.[0] && sunUp(GW, T)[(GW.NR >> 1) * GW.NC + (GW.NC >> 1)] > 0.1) { roof = CL.shield(GW, g.tops[0]); cloudy = CL.find(GW, { T: (T / 60 - lag) * 60, ir: g.tops, z0: tidy[0], z20: tidy[2], li, H: [30, 90, 150].map(m => N.hcAt(D, T + m * 60, T)), P: P.filter(p => p.t <= T), L: g.L, hill: land?.hill, coast: land?.coast, lag: g.tops.lag }); for (const c of cloudy) c.p = CL.chances(W.clouds, J, c); CL.byDay(GW, cloudy, g.sun, W.daylight, J, W.rain); CL.loaded(cloudy); const fast = CL.growers(GW, tidy[0], tidy[2], cloudy); trig = CL.trigger(GW, P, T, fast); sprout = (z) => CL.sprouts(GW, cloudy.filter(c => GW.isIn(c.k)), W.rain, J, fast, trig, 24, z); newRain = sprout(0);   // all of this was learned from clouds in daylight, so it needs the sun up, not just a daytime clock
      if (g.sun) { litNear = CF.lit(GW, D, S); alive = CF.field(GW, { day: g.sun, top: g.tops[0], top20: g.tops[2], li, z0: tidy[0], z20: tidy[2], H: [30, 90, 150].map(m => N.hcAt(D, T + m * 60, T)), P, S: cloudy, T: (T / 60 - lag) * 60, hill: land?.hill, coast: land?.coast }, W.field, J); } } } }
  const day = SH.daytime((T / 3600) % 24), withShowers = (p, i) => { const o = shown ? SH.blend(GW, p, shown, 15 * i, day) : p; return CF.finish(GW, CF.between(CF.mix(GW, o, alive, 15 * i, litNear, false, o), CF.mix(GW, o, alive, 15 * i, litNear, true, o), q.tone ?? TONE(15 * i)), 15 * i); };
  const [topNow, topWas] = await coldSoon, { guide, second } = await seconds; if (dead()) return;
  const learned = await learnedSoon, abroad = await abroadSoon; if (dead()) return;
  // where nothing has developed yet; with the trained models Scotland follows England's rules, without them its own (see nowcast-second.js)
  const extra = q.plain === 1 ? null : await AX.load(T, region); if (dead()) return;
  const isNew = region === 'England' || learned ? SE.fresh(GW, P, T) : null, rule = learned ? 'England' : region;
  // elsewhere in Europe the lightning feeds do not see every storm: there what the satellite saw in the last hour counts too
  const isFresh = isNew || (extra ? SE.fresh(GW, P.concat((await Promise.all(SH.satTimes(T, lag).flash.slice(0, 6).map(t => Promise.race([SH.flash(GW, t).catch(() => null), new Promise(r => setTimeout(() => r(null), 5000))]).then(o => Array.from(o || [], k => ({ t: Math.min(T - 1, t / 1000 + 600), lat: GW.lat((k / GW.NC) | 0), lon: GW.lon(k % GW.NC) })))))).flat()), T) : null); if (dead()) return;
  const calm = LV.WHERE.includes(region) && q.plain !== 1 ? SE.fresh(GW, P, T) : null;   // on the continent the chances shown are brought to the right level; the moving radar and the simulated strikes keep the ones they were tested with (steer)
  const withNew = (cu) => { const E = N.newSigns(D, S, E5, li, cu, land), full = N.newStorms(D, S, E, first, HH, W.fresh, W.held.some(h => T >= h.a && T < h.b) ? 'held' : 'all').map(withShowers), fix = W.tune && topNow && S.z0 && q.plain !== 1 ? TU.correction(GW, { z: S.z0, top: topNow, top2: topWas, li, fl: N.footprint(GW, D.bins, S.b0 - 12, S.b0), t: T, H: [0, 60, 120].map(s => N.hcStep(D, T + s * 60 + 1799, T)?.g), P: [full[0], full[4], full[8]], was: N.echo(D, (T - (lag + 30) * 60) * 1000), tops: topsNow, day, mot: N.steady(GW, S.mot, S.z0), high: night ? TU.above(GW, airUp) : null }, W.tune, W.held.some(h => T >= h.a && T < h.b) ? 'held' : 'all') : null, own = (lit1 = fix?.sparks || [], full).map((p, i) => TU.apply(p, fix, 15 * i)), chill = ['England', 'Scotland'].includes(region) && q.plain !== 1 ? LV.winter(T) : 0, still = isNew && chill < 1 && ['England', 'Scotland'].includes(region) && q.plain !== 1 ? LV.quiet(GW, heard, second, T) * (1 - chill) : 0, draw = (p, i) => p && Uint8Array.from(N.upsample(GW.crop(LV.calm(LV.cold(p, i, chill), i, still, isNew)), G, G2), x => Math.round(250 * x)), guided = own.map((p, i) => isNew && i > 4 ? SE.forming(GW, SE.blend(p, second[i], 15 * i, rule, isNew), p, second[i], second[i - 4], 15 * i, isNew, N.hcStep(D, T + 900 * i + 1799, T)?.g, h.src === 'Hourcast') : SE.blend(p, second[i], 15 * i, rule, isNew)), best = AX.move(GW, learned ? LN.join(GW, guided, learned.Q, learned.J, isNew) : guided, extra, isFresh, T), steer = calm && best.map(draw), hourly = calm ? (abroad ? LN.join(GW, best, abroad.Q, abroad.J, calm) : LV.level(best, calm)).map(draw) : best.map(draw), plain = second.some(Boolean) || learned ? own.map(draw) : steer || hourly, storms = isNew && plain !== hourly ? own.map((p, i) => draw(SE.blend(p, second[i], 15 * i, rule, isNew, SE.STORMS), i)) : plain;
    let early = null; if (E) { let c = 0, u = 0, t = 0, r = 0; for (let k = 0; k < GW.n; k++) if (GW.isIn(k)) { if (E.F.gmax[k] > .5 && E.near[k] < .3) { c++; if (li && li[k] < -3) u++; } if (E.beside[k] < .1 && HH[0]?.[k] >= .05) { if (E.F.cuTow[k] > .3 && E.F.cuGrow[k] > .08 && !(li && li[k] > 0)) t++; if (E.F.areaUp[k] > .7 && E.F.area[k] > .015) r++; } } early = { cells: c, unstable: u, li: !!li, towers: t, spreading: r, cu: cu ? cu.at : null }; } return { hourly, steer, plain, storms, early, E }; };
  const slots = (hourly) => { const c = N.calibrateSlots15(G, out, hourly); return c ? c.map(p => Uint8Array.from(N.upsample(Float32Array.from(p, x => x / 250), G, G2), x => Math.round(250 * x))) : null; };
  // pictures of the cumulus can take a few seconds: the forecast is shown without them first and then redrawn
  const cu = await Promise.race([cuSoon, new Promise(r => setTimeout(() => r(undefined), 8000))]); if (dead()) return; const { hourly, steer, plain, storms, early: earlyInfo, E: EA } = withNew(cu);
  tm.base = Math.round(performance.now() - c); c = performance.now(); for (let i = 0; i < out.length; i++) out[i] = GW.crop(out[i]); const sure = F.map((f, i) => f && GW.crop(N.certainty(f, GW, LE[i]))), soft = out.map((p, i) => { if (!p) return null; const w = G.blur(p, 5 + LE[i] / 18), o = new Float32Array(G.n); for (let k = 0; k < G.n; k++) { const m = 0.35 + 0.65 * Math.min(1, sure[i][k] * 1.4); o[k] = m * p[k] + (1 - m) * w[k]; } return o; }),
    mix = (i, sharp) => { if (!out[i]) return null; const b = N.upsample(soft[i], G, G2), s = sharp && N.upsample(sure[i], G, G2), o = new Uint8Array(G2.n); for (let k = 0; k < G2.n; k++) { const a = sharp ? Math.min(1, s[k] * 1.4) : 0; o[k] = Math.round(250 * (sharp ? a * sharp[k] + (1 - a) * b[k] : b[k])); } return o; };
  const maps = LE.map((_, i) => mix(i)); tm.draw = Math.round(performance.now() - c); const show = (g) => g ? Uint8Array.from(N.upsample(g, G, G2), x => Math.round(250 * x)) : null, hc = LE.map(L => show(GW.crop(N.hcStep(D, T + L * 60 - 450, T)?.g))), hcHour = N.STARTS.map(s => show(GW.crop(N.hcStep(D, T + s * 60 + 1799, T)?.g)));
  const slots15 = slots(hourly), slotsOwn = plain === hourly ? slots15 : slots(plain), slotsNew = storms === plain ? slotsOwn : slots(storms);   // the radar picture and the simulated strikes: where storms start from storms, how many strikes from the Nowcast's own chances
  const known = live ? T : Math.min(Date.now() / 1000, T + 10800), near = (P.length ? P : []).filter(p => p.t >= T - 900 && p.t < (live ? T : T + 10800) && G.cell(p.lat, p.lon) >= 0).map(p => [p.lon, p.lat, p.t]), allBins = live ? null : N.binStrikes(G2, P, t0, NB).bins, hitHour = live ? null : N.STARTS.map(s => T + s * 60 + 3600 <= known ? Uint8Array.from(G2.dilate(N.footprint(G2, allBins, b0 + s / 5, b0 + s / 5 + 12))) : null), hit = live ? null : LE.map(L => T + L * 60 <= known ? Uint8Array.from(N.footprint(G2, allBins, b0 + L / 5 - 3, b0 + L / 5)) : null);
  const radarFrames = [...D.radar.keys()].sort((a, b) => b - a);
  const stTimes = N.satTimes(T);
  const meta = {
    radarFrames, radarExpected: rf.length, lag,
    strikesWindow: [T - 900, T], strikesCount15m: near.filter(s => s[2] < T).length,
    strikesTrustWindow: [T - 7200, T], strikesSource: [...strikeSrcs].join(' + ') || 'UKWX',
    hourcast: { src: h.src, note: h.note, dayMapNote: h.dayMapNote || null, id: h.id || null, issued: h.issued || null, manual: !!h.manual, windows: h.hc.length },
    sat: { liTimes: null, irTimes: stTimes.ir || [] },
    initiation: init,
    extra: !!extra, early: earlyInfo, learned: learned ? 1 + (learned.Q.mix !== learned.J.mix) : 0, second: second.some(Boolean) ? { run: guide.t0 - 10800 } : null,
    radarHung: hang === null ? -1 : hang ? T - lag * 60 : 0, feedGap: gap * 5, late: live && Date.now() / 1000 - T > 1200 ? Math.round((Date.now() / 1000 - T) / 60) : 0,
    soundings: { air: null, asked: null },
  };
  const dir = (Math.atan2(S.mot.g[0], -S.mot.g[1]) * 180 / Math.PI + 360) % 360, msg = { id: q.id, slot, T, region, live, lag, leads: LE, maps, hc, starts: N.STARTS, hourly, steer, slots15, hcHour, hitHour, check, strikes: near, lit: [...new Set((heard || []).filter(p => p.t >= T - 3600 && p.t < T).map(p => p.lat.toFixed(1) + ',' + p.lon.toFixed(1)))].map(x => x.split(',').map(Number)), hit, radar: GW.crop(S.z0), radarT: S.z0 ? T - lag * 60 : null, src: h.src, note: h.note, init, meta, held: set(T, region) !== 'all', trust: S.trust, speed: S.speed * 60, dir, tm, dim: [G2.NC, G2.NR, G.NC, G.NR], box: [G.W, G.north, G.east, G.south] };
  msg.growing = shown && SH.daytime((T / 3600) % 24) > 0 ? SH.growing(GW, shown) : [];
  msg.alive = CF.card(GW, alive);
  msg.building = day > 0 ? CL.building(GW, cloudy) : [];
  let steadyMot = null, allNew = [], grow = null; let big = null, fade = null; const lit30 = P.filter(p => p.t > T - 1800 && p.t <= T).map(p => [p.lat, p.lon]); if (S.z0) { big = CL.systems(GW, S.z0, lit30); fade = HH.filter((_, i) => i % 4 === 0).slice(0, 3).map((h, i) => h && CL.dying(GW, h, li, (T / 3600 + i + .5) % 24)); if (fade.length < 3 || fade.some(f => !f)) fade = null; steadyMot = N.finer(D, S, N.steady(GW, S.mot, S.z0)); { const P3 = [0, 4, 8].map(i => storms[i] && wideOf(GW, G, G2)(storms[i])), H3 = HH.filter((_, i) => i % 4 === 0), risk = (la, lo, m) => { const h = Math.min(2, Math.floor(m / 60)), k = GW.cell(la, lo); if (k < 0) return 0; let v = 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const j = k + y * GW.NC + x; v = Math.max(v, P3[h]?.[j] || 0, .3 * (H3[h]?.[j] || 0)); } return v; }; risk.hc = (la, lo, m) => { const k = GW.cell(la, lo); return k < 0 ? 0 : H3[Math.min(2, Math.floor(m / 60))]?.[k] ?? .1; }; const was = {}, dies = fade && ((la, lo, m) => { const k = GW.cell(la, lo); return k < 0 ? .6 : fade[Math.min(2, Math.floor(m / 60))][k]; });
    // the new storms of one version: 0 is the main one, 1 and up are the other members of the ensemble
    const trigS = lit1.length ? (r, c) => Math.max(trig(r, c), lit1.some(s => Math.hypot(s.r - r, s.c - c) < 16) ? .6 : 0) : trig;   // a spark counts as something that sets storms off
    grow = (z, old = {}) => { let L = z ? sprout(z) : newRain; L = CL.along(GW, L, steadyMot, S.z0); L = L.concat(CL.seeds(GW, P3, S.z0, steadyMot, L, li, H3, T, old.trigger ? () => .5 : trigS, z, was)); if (z) L = L.map(s => ({ ...s, z })); return room(GW, L, S.z0, steadyMot, old.air ? [] : airNear, old.air ? null : roof, old.risk ? null : risk, lit30, dies, z, !!old.crowd); }; allNew = grow(0); } }
  // the main version takes the new storms most of the versions agree on, and learns from the chance where storms get stronger or weaker
  const wet = grow && GW.blur(Float32Array.from(S.z0, v => v >= 18 ? 1 : 0), 40), wide = (s) => Math.max(0, Math.min(1, (wet[Math.max(0, Math.min(GW.NR - 1, s.r)) * GW.NC + Math.max(0, Math.min(GW.NC - 1, s.q))] - .3) / .2)), GRT = grow && steadyMot ? GR.rate(GW, { z: S.z0, was: N.echo(D, (T - (lag + 30) * 60) * 1000), li, H: HH.filter((_, i) => i % 4 === 0), sun: sunUp(GW, T), mot: steadyMot }) : null, ch = slotsNew && MV.chanceAt(slotsNew, msg.dim, msg.box), near1 = GRT && ((L, m) => MV.lively(GR.ordinary(GW, GRT, L, life, m), ch)), E = grow && { id: q.id, grow, wide, near: near1, air: airNear }; if (E && ch) { const t0 = performance.now(); allNew = MV.agreed(allNew, versions(E).map(m => m.rain.filter(s => !s.o)), ch, wide); if (near1) allNew = allNew.concat(near1(allNew)); allNew = leant(allNew, airNear); tm.agreed = Math.round(performance.now() - t0); }
  msg.air = CL.airOf(GW, li, HH.filter((_, i) => i % 4 === 0)); msg.left = CL.leftOf(GW, P, T);
  msg.flow = S.z0 ? { nc: GW.NC, nr: GW.NR, W: GW.W, yN: GW.yN, dlon: GW.DLON, step: GW.STEP, ...steadyMot, g: N.echoTrend(D, S), t: T - lag * 60, late: hang ? lag : 0, rain: allNew, d: CL.fading(GW, S.z0), b: big && CL.whole(GW, S.z0, big), j: CL.joins(GW, S.z0), k: fade, ...(() => { const fresh = zaps(allNew), n30 = new Array(7).fill(0); for (let i = 2; i < fresh.length; i += 3) if (GW.isIn(GW.cell(fresh[i - 2], fresh[i - 1]))) n30[Math.min(6, Math.floor(fresh[i] / 30))]++; const all = slotsOwn ? CL.many(GW, slotsOwn, G2.NC, near.filter(p => p[2] < T).length, T, li, HH.filter((_, i) => i % 4 === 0)) : () => 0, old = CL.simulate(GW, N.echo(D, (T - lag * 60) * 1000), steadyMot, slotsNew || [], G2.NC, T, big, fade, (m) => Math.max(.4 * all(m), all(m) - n30[Math.min(5, Math.floor((m - 1) / 30))] / 6)); return { simOld: old.length, sim: old.concat(fresh), q: ch ? MV.strength(GW, slotsNew, msg.dim) : null }; })() } : null;   // how the radar picture moves (cells per 15 minutes) and changes (dBZ)
  if (E) E.fate = { G: GW, T, mot: steadyMot, fresh: LK.untouched(GW, msg.lit), P: () => [0, 4, 8].map(i => hourly[i] && wideOf(GW, G, G2)(hourly[i])) };
  ENS[slot] = E; postMessage(msg); members({ id: q.id, slot }); if (dead()) return;
  // soundings that were still on their way: work it all out again when they are here (everything else is already loaded)
  // radar or satellite pictures that were too slow or got lost: fetch them again quietly, and if any arrive now, work it all out once more with nothing missing
  // the page draws once, when nothing that changes the map is still on its way ('ready')
  if (!q.retry) rest.push((async () => { const g = shSoon && await shSoon, at = SH.satTimes(T, lag), miss = []; for (const ms of new Set([...rf, ...(g ? g.z.map((_, i) => (T - (lag + 10 * i) * 60) * 1000) : [])])) if (!frames.has(region + 1 + ms)) miss.push(() => frame(region, 1, ms, live).then(z => z && !z.part));
    if (g) { g.ir.forEach((x, i) => { if (!x) miss.push(() => SH.cold(GW, at.cold[i])); }); g.tops?.forEach((x, i) => { if (!x) miss.push(() => SH.cold(GW, CL.times(at.m, g.tops.lag)[i])); }); if (g.tops && W.daylight && !g.sun) miss.push(() => CL.daylight(GW, at.m, g.tops.lag)); } if (!li) miss.push(() => stability(GW, T, 20000)); if (!miss.length) return; await new Promise(r => setTimeout(r, 1000)); if (dead()) return;
    const ok = await Promise.all(miss.map(f => f().catch(() => null))); if (!dead() && ok.some(Boolean)) onmessage({ data: { ...q, retry: true } }); })().catch(() => {}));
  const wait = env && !thin ? null : soundingsLate(); if (wait && !q.again) rest.push(Promise.race([wait.then(() => { if (!dead()) onmessage({ data: { ...q, again: true } }); }), new Promise(r => setTimeout(r, 12000))]));
  if (cu === undefined) rest.push(cuSoon.then(c => { if (!c || dead()) return; const n = withNew(c); postMessage({ id: q.id, slot, redo: true, hourly: n.hourly, steer: n.steer, slots15: slots(n.hourly), early: n.early }); }).catch(() => {}));
  // places to watch, from pictures of building cumulus (by day only; they take a few seconds, so they come after the map)
  const areasSoon = (W.fresh?.cumulus ? cuSoon : cumulus(G, GW, T, S.mot)).then(cu => { if (dead()) return; const w = N.watchMask(D, S, EA, HH, cu, li), areas = [];
    if (w) { const NC = G.NC, NR = G.NR, h = GW.crop(w.h), ice = GW.crop(w.ice), far = GW.crop(w.far), L = GW.crop(li), taken = new Uint8Array(G.n);
      for (const [mask, tier, size] of [[w.m, 1, 90], [w.low, 2, 110]]) { const raw = GW.crop(mask), v = G.blur(Float32Array.from(raw), 9), seen = new Uint8Array(G.n); for (let k0 = 0; k0 < G.n; k0++) { if (seen[k0] || v[k0] < 0.3) continue; const st = [k0], a = []; seen[k0] = 1; while (st.length) { const k = st.pop(); a.push(k); const c = k % NC; for (const j of [c ? k - 1 : -1, c < NC - 1 ? k + 1 : -1, k - NC, k + NC]) if (j >= 0 && j < G.n && !seen[j] && v[j] >= 0.3) { seen[j] = 1; st.push(j); } }
        const on = a.filter(k => raw[k]); if (a.length < size || on.length < 25 || (tier === 2 && a.filter(k => taken[k]).length > a.length * 0.4)) continue; if (tier === 1) for (const k of a) taken[k] = 1; const g = new Float64Array(NC * NR); for (const k of a) g[k] = v[k]; const C = contours().size([NC, NR]).thresholds([0.3])(g)[0]; let sx = 0, sy = 0, top = 0, un = 0, fr = 0, nr = 0; for (const k of on) { sx += k % NC; sy += (k / NC) | 0; top = Math.max(top, h[k]); un = Math.min(un, L[k]); if (ice[k] > 0.1) fr++; nr += far[k]; }
        let mid = on[0], md = 1e9; for (const k of on) { const d = (k % NC - sx / on.length) ** 2 + (((k / NC) | 0) - sy / on.length) ** 2; if (d < md) { md = d; mid = k; } } const ll = ([x, y]) => [+(G.W + x * G.DLON).toFixed(3), +G.lat(y - 0.5).toFixed(3)]; areas.push({ tier, poly: C.coordinates.map(p => p.map(r => r.map(ll))), la: G.lat((mid / NC) | 0), lo: G.lon(mid % NC), hc: Math.round(100 * top), li: Math.round(un), ice: fr > on.length * 0.15, near: nr > on.length * 0.05, n: a.length }); } } }
    postMessage({ id: q.id, slot, watch: areas.sort((a, b) => a.tier - b.tier || b.n - a.n), watchAt: cu ? cu.at : null }); }).catch(() => {}); if (W.fresh?.cumulus) rest.push(areasSoon); Promise.all(rest).then(() => { if (!dead()) postMessage({ id: q.id, slot, ready: true }); });
  // flashes the satellite saw: shown on the map only. At its 10 to 15 minute delay it did not make the forecast itself any better.
  flashes(G, T, live).then(f => { if (!dead()) postMessage({ id: q.id, slot, flash: f && f.map(k => [G.lon(k % G.NC), G.lat((k / G.NC) | 0)]), flashTimes: f?.times || [] }); });
  if (q.severe && S.z0) { const c = performance.now(); outline(h.hc, T + 900).then(o => severe(D, S, o)).then(r => { if (!dead()) postMessage({ id: q.id, slot, severe: r.flags.filter(f => G.cell(f.la, f.lo) >= 0), seen: r.cells, asked: r.asked, air: r.air, ms: Math.round(performance.now() - c) }); }).catch(e => postMessage({ id: q.id, slot, severe: [], failed: String(e.message || e) })); }
  if (!fine || dead() || !S.z0) return;
  // then sharpen the first 45 minutes to 2.5 km beside live storms, on devices with power to spare
  c = performance.now(); const GW2 = gridW(region, 2), D2 = { ...D, G: GW2, ...N.binStrikes(GW2, P, t0, NB), radar: new Map(), mot: null, slot: null, hc: D.hc.filter(x => x.b > T && x.a < T + 3600).map(x => ({ ...x, g: N.upsample(x.g, GW, GW2) })) }; await Promise.all(rf.slice(0, 3).map(async ms => { const z = await frame(region, 2, ms, live); if (z) D2.radar.set(ms, z); })); if (dead()) return; c = performance.now();
  const S2 = N.state(D2, b0, N.refine(S.mot, GW, GW2), S.trust); S2.speed = S.speed; const sharp = [0, 1, 2].map(i => { const p = N.predict(D2, S2, LE[i], w); return p && mix(i, GW2.crop(p)); }); postMessage({ id: q.id, slot, sharp, fineMs: Math.round(performance.now() - c) });
} catch (e) { if (!dead()) postMessage({ id: q.id, slot, error: String(e.message || e) }); } };
