// HOCO Nowcast: does all the work off the page's main thread, so the map stays smooth. Nothing is sent to a server.
import * as N from './nowcast-core.js?v=2';
const FS = 'https://firestore.googleapis.com/v1/projects/hoco-3b23e/databases/(default)/documents', ST = 'https://firebasestorage.googleapis.com/v0/b/hoco-3b23e.firebasestorage.app/o/', UKWX = 'https://ukwx.duckdns.org/lightning';
const pad = (n) => String(n).padStart(2, '0'), iso = (s) => new Date(s * 1000).toISOString(), val = (f) => f == null ? null : f.stringValue ?? f.timestampValue ?? f.booleanValue ?? f.integerValue ?? f.doubleValue ?? null;
const keep = (m, k, v, max) => { m.set(k, v); while (m.size > max) m.delete(m.keys().next().value); return v; };
const grids = {}, grid = (r, f = 1) => grids[r + f] ??= N.makeGrid(r, f), strikes = new Map(), frames = new Map(), hours = new Map(), lists = new Map(); let W = null, demos = null, job = 0;
const say = (id, m) => postMessage({ id, step: m });
const again = async (u, o) => { for (let i = 0; ; i++) try { return await fetch(u, o); } catch (e) { if (i > 1) throw e; await new Promise(r => setTimeout(r, 700 * (i + 1))); } };

async function dayStrikes(d, live) {   // archive files run 06:00 to 06:00 UTC; only the UK part is kept
  const c = strikes.get(d); if (c && (!live || Date.now() - c.at < 45000)) return c;
  const r = await again(live ? UKWX + '/europe' : `${UKWX}/archive/europe/${d}.json`, live ? { cache: 'no-cache' } : {}); if (!r.ok) throw Error('No lightning data for this time.');
  const j = await r.json(), p = []; for (const q of j.points || []) if (q.lon > -11 && q.lon < 4 && q.lat > 49 && q.lat < 61.5) p.push(q); return keep(strikes, d, { p, at: Date.now(), to: Date.parse(j.fetched_at) / 1000 }, 4); }
async function frame(region, fine, ms, live) { const k = region + fine + ms; if (frames.has(k)) return frames.get(k); const G = grid(region, fine); let z = await N.radarFrame(G, ms, live); if (!z && live) z = await N.radarFrame(G, ms, false); return z ? keep(frames, k, z, 40) : null; }

// ---- Hourcast: stored maps for the demo storms, else the automatic runs issued by then, else the daily map with a typical daily cycle
const query = async (from, to) => { const k = from + '|' + to; if (lists.has(k)) return lists.get(k); const ref = (s) => ({ referenceValue: `projects/hoco-3b23e/databases/(default)/documents/hoco_requests/AUTO-${s}` });
  const r = await again(FS + ':runQuery', { method: 'POST', body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'hoco_requests' }], select: { fields: ['region', 'status', 'stormHour', 'geojsonPath'].map(fieldPath => ({ fieldPath })) },
    where: { compositeFilter: { op: 'AND', filters: [{ fieldFilter: { field: { fieldPath: 'public' }, op: 'EQUAL', value: { booleanValue: true } } }, { fieldFilter: { field: { fieldPath: '__name__' }, op: 'GREATER_THAN', value: ref(from) } }, { fieldFilter: { field: { fieldPath: '__name__' }, op: 'LESS_THAN', value: ref(to) } }] } }, orderBy: [{ field: { fieldPath: '__name__' } }], limit: 400 } }) });
  const o = (await r.json()).filter?.(x => x.document).map(x => { const f = x.document.fields || {}, id = x.document.name.split('/').pop(); return { id, i: +id.split('-')[1] / 1000 + 900, region: String(val(f.region) || 'England').startsWith('England') ? 'England' : val(f.region), hour: val(f.stormHour) === true, st: val(f.status), path: val(f.geojsonPath) || `forecasts/${id}.geojson`, day: /-Day(\d)/.exec(id)?.[1] || '0' }; }) || []; return keep(lists, k, o, 12); };
async function pts(url) { if (hours.has(url)) return hours.get(url); const r = await again(url); if (!r.ok) return null; return keep(hours, url, N.pointsOf(await r.json()), 60); }
const DIURNAL = (() => { const c = Array.from({ length: 24 }, (_, h) => 0.35 + Math.exp(-(((h + 0.5 - 15.5) / 3.2) ** 2))), s = c.reduce((a, b) => a + b, 0) * 4; return c.map(x => x / s); })();
async function hourcast(region, G, T) {
  demos ??= await (await fetch('data/nowcast/index.json')).json(); const d = demos.find(x => x.region === region && T >= x.a + 7200 && T <= x.b - 1800);
  if (d) { const k = 'demo' + d.id; if (!hours.has(k)) { const b = new Uint8Array(await new Response((await fetch(`data/nowcast/${d.id}.bin`)).body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), nw = b.length / (d.nc * d.nr), hc = []; const half = { NC: d.nc, NR: d.nr }; for (let i = 0; i < nw; i++) { const p = new Float32Array(d.nc * d.nr); for (let q = 0; q < p.length; q++) p[q] = b[i * p.length + q] / 250; hc.push({ a: d.a + i * 3600, b: d.a + (i + 1) * 3600, i: 0, g: N.upsample(p, half, { ...G, fine: 2 }) }); } keep(hours, k, hc, 60); }
    return { hc: hours.get(k), src: 'Hourcast', note: 'made from data before the storm' }; }
  const R = (await query(Math.round((T - 30 * 3600) * 1000), Math.round(T * 1000))).filter(r => r.region === region && r.i <= T && (!r.st || r.st === 'completed'));
  const H = R.filter(r => r.hour && r.day !== '2').sort((a, b) => b.i - a.i || a.day - b.day), hc = [], need = [T - 7200, T + 3 * 3600], cover = new Set(); let first = null;
  for (const r of H) { if (need[0] >= r.i && first && cover.size >= 5) break; const doc = await (await again(`${FS}/system_stats/storm_timing_run_${r.id}`)).json(), w = (doc.fields?.windows?.arrayValue?.values || []).map(x => x.mapValue.fields).map(f => ({ a: Date.parse(val(f.validFrom)) / 1000, b: Date.parse(val(f.validTo)) / 1000, u: val(f.geojsonUrl) })).filter(x => x.b > need[0] && x.a < need[1] && x.b - x.a <= 7200);
    for (const x of w) { const h = Math.floor(x.a / 3600); if (cover.has(h)) continue; const p = await pts(x.u); if (!p) continue; cover.add(h); first ??= r; hc.push({ a: x.a, b: x.b, i: 0, g: N.hourGrid(G, p) }); } if (cover.size >= 6) break; }
  if (hc.some(w => T + 1800 >= w.a && T + 1800 < w.b)) return { hc, src: 'Hourcast', note: `issued ${iso(first.i - 900).slice(11, 16)} UTC` };
  const D = R.filter(r => r.day === '0').sort((a, b) => b.i - a.i)[0]; if (!D) return { hc: null };
  const p = await pts(ST + encodeURIComponent(D.path) + '?alt=media'); if (!p) return { hc: null }; const day = N.hourGrid(G, p), t0 = Math.floor(T / 3600) * 3600 - 7200;
  return { hc: Array.from({ length: 7 }, (_, i) => { const f = 4.4 * DIURNAL[new Date((t0 + i * 3600) * 1000).getUTCHours()] / N.HC_K; return { a: t0 + i * 3600, b: t0 + (i + 1) * 3600, i: 0, g: day.map(x => Math.min(0.95, x * f)) }; }), src: 'Daily map', note: 'no Hourcast was saved for this time, so the daily outlook with a typical daily cycle is used' }; }

const LE = Array.from({ length: 12 }, (_, i) => 15 * (i + 1));
function weights(T) { const g = W.held.find(h => T >= h.a && T < h.b), w = g ? W.sets[g.set] : W.sets.all; if (!w.full) { for (const L of LE) if (!w[L]) { const a = w[L - 15], b = w[L + 15], m = (x, y) => x.map((v, i) => (v + y[i]) / 2); w[L] = { near: m(a.near, b.near), none: m(a.none, b.none) }; } w.full = 1; } return w; }
onmessage = async ({ data: q }) => { const id = ++job, dead = () => id !== job, tm = {}; try {
  W ??= await (await fetch('data/nowcast/weights.json')).json(); const { region, fine } = q, G = grid(region), live = q.t == null; say(q.id, 'Loading lightning…');
  let T, P = []; if (live) { const c = await dayStrikes('live', true); T = Math.floor(c.to / 300) * 300; P = c.p; const st = Math.floor((T - 21600) / 86400) * 86400 + 21600; if (T - st < 9000) P = P.concat((await dayStrikes(iso(st - 86400).slice(0, 10))).p); }
  else { T = Math.round(q.t / 300) * 300; const now = Date.now() / 1000; if (T > now) throw Error('That time is in the future. Pick an earlier one, or use Live.'); const st = (t) => Math.floor((t - 21600) / 86400) * 86400; for (const s of new Set([st(T - 8000), st(T), Math.min(st(T + 10800), st(now))])) P = P.concat((now < s + 108000 + 600 ? await dayStrikes('live', true) : await dayStrikes(iso(s).slice(0, 10))).p); }
  if (dead()) return; say(q.id, 'Loading radar…'); const t0 = Math.floor(T / 86400) * 86400 - 86400, NB = 3 * 288, B = N.binStrikes(G, P, t0, NB); let lag = 0;
  if (live) { for (lag = 5; lag <= 30; lag += 5) if (await frame(region, 1, (T - lag * 60) * 1000, true)) break; if (lag > 30) lag = 10; }
  const D = { G, t0, NB, bins: B.bins, radar: new Map(), lag, hc: [] }, rf = [0, 15, 30].map(m => (T - (lag + m) * 60) * 1000);
  const [h] = await Promise.all([hourcast(region, G, T), ...rf.map(async ms => { const z = await frame(region, 1, ms, live); if (z) D.radar.set(ms, z); })]); if (dead()) return; if (!h.hc) throw Error('No HOCO forecast was saved for this time and region.'); D.hc = h.hc;
  say(q.id, 'Working it out…'); const b0 = (T - t0) / 300, w = weights(T); let c = performance.now(); const S = N.state(D, b0), G2 = grid(region, 2), out = [], F = [];
  // the forecast itself, on 5 km cells. Where we are less sure it is also smoothed more.
  for (const L of LE) { const f = N.fields(D, S, L); F.push(f); if (!f) { out.push(null); continue; } out.push(N.predict(D, S, L, w, f)); }
  tm.base = Math.round(performance.now() - c); c = performance.now(); const sure = F.map((f, i) => f && N.certainty(f, G, LE[i])), soft = out.map((p, i) => { if (!p) return null; const w = G.blur(p, 5 + LE[i] / 18), o = new Float32Array(G.n); for (let k = 0; k < G.n; k++) { const m = 0.35 + 0.65 * Math.min(1, sure[i][k] * 1.4); o[k] = m * p[k] + (1 - m) * w[k]; } return o; }),
    mix = (i, sharp) => { if (!out[i]) return null; const b = N.upsample(soft[i], G, G2), s = sharp && N.upsample(sure[i], G, G2), o = new Uint8Array(G2.n); for (let k = 0; k < G2.n; k++) { const a = sharp ? Math.min(1, s[k] * 1.4) : 0; o[k] = Math.round(250 * (sharp ? a * sharp[k] + (1 - a) * b[k] : b[k])); } return o; };
  const maps = LE.map((_, i) => mix(i)); tm.draw = Math.round(performance.now() - c); const hc = LE.map(L => { const g = N.hcAt(D, T + L * 60 - 450, T); return g ? Uint8Array.from(N.upsample(g, G, G2), x => Math.round(250 * x)) : null; });
  const known = live ? T : Math.min(Date.now() / 1000, T + 10800), near = (P.length ? P : []).filter(p => p.t >= T - 900 && p.t < (live ? T : T + 10800) && G.cell(p.lat, p.lon) >= 0).map(p => [p.lon, p.lat, p.t]), hit = live ? null : LE.map(L => T + L * 60 <= known ? Uint8Array.from(N.footprint(G2, N.binStrikes(G2, P, t0, NB).bins, b0 + L / 5 - 3, b0 + L / 5)) : null);
  const dir = (Math.atan2(S.mot.g[0], -S.mot.g[1]) * 180 / Math.PI + 360) % 360, msg = { id: q.id, T, region, live, lag, leads: LE, maps, hc, strikes: near, hit, radar: S.z0, radarT: S.z0 ? T - lag * 60 : null, src: h.src, note: h.note, held: !!W.held.find(x => T >= x.a && T < x.b), trust: S.trust, speed: S.speed * 60, dir, tm, dim: [G2.NC, G2.NR, G.NC, G.NR], box: [G.W, G.north, G.east, G.south] };
  postMessage(msg); if (!fine || dead() || !S.z0) return;
  // then sharpen the first 45 minutes to 2.5 km beside live storms, on devices with power to spare
  c = performance.now(); const D2 = { ...D, G: G2, ...N.binStrikes(G2, P, t0, NB), radar: new Map(), mot: null, slot: null, hc: D.hc.filter(x => x.b > T && x.a < T + 3600).map(x => ({ ...x, g: N.upsample(x.g, G, G2) })) }; await Promise.all(rf.map(async ms => { const z = await frame(region, 2, ms, live); if (z) D2.radar.set(ms, z); })); if (dead()) return; c = performance.now();
  const S2 = N.state(D2, b0, N.refine(S.mot, G, G2), S.trust); S2.speed = S.speed; const sharp = [0, 1, 2].map(i => { const p = N.predict(D2, S2, LE[i], w); return p && mix(i, p); }); postMessage({ id: q.id, sharp, fineMs: Math.round(performance.now() - c) });
} catch (e) { if (!dead()) postMessage({ id: q.id, error: String(e.message || e) }); } };
