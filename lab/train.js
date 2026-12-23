// loaded with the core as window.N
const N = window.N, { C, db, auth } = window.FB;
const idb = () => new Promise((ok, no) => { const q = indexedDB.open('hoco-nc-lab', 1); q.onupgradeneeded = () => q.result.createObjectStore('r'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
const DB = await idb(), get = (k) => new Promise((ok) => { const q = DB.transaction('r').objectStore('r').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ok(undefined); }), put = (k, v) => new Promise((ok) => { const t = DB.transaction('r', 'readwrite'); t.objectStore('r').put(v, k); t.oncomplete = ok; t.onerror = ok; });
const again = async (u, n = 4) => { for (let i = 0; ; i++) try { return await fetch(u); } catch (e) { if (i >= n) throw e; await new Promise(r => setTimeout(r, 1500 * (i + 1))); } };
const LT = {}; const light = (d) => LT[d] ??= again(`https://ukwx.duckdns.org/lightning/archive/europe/${d}.json`).then(r => { if (!r.ok) throw Error('strikes ' + d); return r.json(); }).then(j => j.points);
const iso = (s) => new Date(s * 1000).toISOString(), nap = () => new Promise(r => setTimeout(r, 0));
export async function load(cfg, log) {   // cfg: {key, region, from, to (ISO), run?: private id}
  const G = N.makeGrid(cfg.region), a = Date.parse(cfg.from) / 1000, b = Date.parse(cfg.to) / 1000, t0 = Date.parse(cfg.from.slice(0, 10) + 'T00:00:00Z') / 1000, NB = Math.ceil((b - t0) / 300);
  const days = []; for (let t = a - 7200 - 21600; t < b - 21600 + 86400; t += 86400) { const d = iso(t).slice(0, 10); if (!days.includes(d) && Date.parse(d + 'T06:00:00Z') / 1000 < b) days.push(d); }
  const pts = []; for (const d of days) { const now = Date.now() / 1000, st = Date.parse(d + 'T06:00:00Z') / 1000; for (const p of now < st + 86400 + 900 ? (await (await fetch('https://ukwx.duckdns.org/lightning/europe')).json()).points : await light(d)) pts.push(p); }
  const D = { G, cfg, t0, NB, a, b, ...N.binStrikes(G, pts, t0, NB), radar: new Map(), hc: [] };
  const hours = async (W, i) => { for (const w of W) { const url = w.geojsonUrl, k = 'h|' + cfg.region + '|' + url.split('?')[0]; let p = await get(k); if (!p) { const r = await again(url); if (!r.ok) continue; p = N.pointsOf(await r.json()); await put(k, p); } D.hc.push({ a: w.validFrom.toMillis() / 1000, b: w.validTo.toMillis() / 1000, i, g: N.hourGrid(G, p) }); } };
  if (cfg.run) { const r = (await C.getDoc(C.doc(db, 'users', auth.currentUser.uid, 'hourcast_runs', cfg.run))).data(); if (!r?.windows) throw Error('no hourly maps ' + cfg.key); await hours(r.windows, 0); }
  else for (const d of new Set([iso(a - 21600).slice(0, 10), iso(a).slice(0, 10), iso(b).slice(0, 10)])) for (const r of (await window.autoRuns(d)).filter(x => x.sh && x.reg === cfg.region && /Day[01]-/.test(x.id))) { const i = +r.id.split('-')[1] / 1000 + 900; if (i > b || i < a - 21600) continue; const m = (await C.getDoc(C.doc(db, 'system_stats', 'storm_timing_run_' + r.id))).data(); if (m?.windows) await hours(m.windows.filter(w => w.validTo.toMillis() / 1000 > a - 7200), i); }
  const fr = []; for (let t = a - 1800; t <= b; t += 900) fr.push((t - N.RLAG * 60) * 1000); let ok = 0, q = fr.slice();
  const work = async () => { while (q.length) { const ms = q.shift(), k = 'r|' + cfg.region + '|' + ms; let z = await get(k); if (!z) { z = await N.radarFrame(G, ms); if (z) await put(k, z); } if (z) { D.radar.set(ms, z); ok++; } log?.(`${cfg.key} radar ${ok}/${fr.length}`); } };
  await Promise.all([work(), work(), work(), work()]); D.frames = [ok, fr.length]; return D;
}
export const issues = (D, step = 3) => { const o = []; for (let b0 = Math.ceil((D.a - D.t0) / 300 / 3) * 3; D.t0 + b0 * 300 <= D.b - 900; b0 += step) if (b0 >= 9) o.push(b0); return o; };
// rows: [lead][rule] -> {x: Float32[], y, w}
export async function sample(D, log, pn = 1 / 40, pp = 0.5) {
  const nx = N.NF, out = N.LEADS.map(() => [0, 1].map(() => ({ x: [], y: [], w: [] }))), clim = N.LEADS.map(() => [0, 0]), x = new Float64Array(N.NF); let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32; D.mot = null;
  for (const b0 of issues(D)) { const S = N.state(D, b0);
    N.LEADS.forEach((L, li) => { if (b0 + L / 5 > D.NB) return; const F = N.fields(D, S, L); if (!F) return; const o = N.footprint(D.G, D.bins, b0 + L / 5 - 3, b0 + L / 5);
      for (let k = 0; k < D.G.n; k++) { clim[li][0]++; const y = o[k]; if (y) clim[li][1]++; const pr = y ? pp : pn; if (rnd() >= pr) continue; const rule = N.row(F, S, k, x) ? 0 : 1, q = out[li][rule]; for (let i = 0; i < nx; i++) q.x.push(x[i]); q.y.push(y); q.w.push(1 / pr); } });
    log?.(`${D.cfg.key} sampling ${iso(S.T).slice(5, 16)}`); await nap(); }
  for (const l of out) for (const q of l) { q.x = Float32Array.from(q.x); q.y = Uint8Array.from(q.y); q.w = Float32Array.from(q.w); }
  return { key: D.cfg.key, grp: D.cfg.grp || D.cfg.key, out, clim };
}
export const RIDGE = { v: 3000 };
export function fit(sets, li, rule, use, dayW = true) {   // weighted ridge logistic; use: which inputs may enter. Days count equally in lightning area.
  const m = use.length, w = new Float64Array(m); w[0] = -2; const pos = sets.map(s => { const q = s.out[li][rule]; let a = 0; for (let i = 0; i < q.y.length; i++) if (q.y[i]) a += q.w[i]; return a; }), mean = pos.reduce((a, b) => a + b, 0) / sets.length;
  for (let it = 0; it < 30; it++) { const g = new Float64Array(m), A = Array.from({ length: m }, () => new Float64Array(m)); let tot = 0;
    sets.forEach((s, si) => { const q = s.out[li][rule], c = dayW ? Math.sqrt(mean / Math.max(pos[si], mean / 20)) : 1; for (let i = 0; i < q.y.length; i++) { const o = i * N.NF; let z = 0; for (let j = 0; j < m; j++) z += w[j] * q.x[o + use[j]]; const p = N.sg(z), v = q.w[i] * c, r = v * (q.y[i] - p), h = v * p * (1 - p); tot += v; for (let j = 0; j < m; j++) { const a = q.x[o + use[j]]; g[j] += r * a; for (let l = 0; l <= j; l++) A[j][l] += h * a * q.x[o + use[l]]; } } });
    for (let j = 0; j < m; j++) { for (let l = 0; l < j; l++) A[l][j] = A[j][l]; if (j) { g[j] -= RIDGE.v * w[j]; A[j][j] += RIDGE.v; } A[j][j] += 1e-6; }
    const M = A.map((r, i) => [...r, g[i]]); for (let i = 0; i < m; i++) { const pv = M[i][i]; for (let j = i; j <= m; j++) M[i][j] /= pv; for (let r = 0; r < m; r++) if (r !== i) { const f = M[r][i]; for (let j = i; j <= m; j++) M[r][j] -= f * M[i][j]; } }
    let mx = 0; for (let j = 0; j < m; j++) mx = Math.max(mx, Math.abs(M[j][m])); const sc = mx > 1.5 ? 1.5 / mx : 1; for (let j = 0; j < m; j++) w[j] += sc * M[j][m]; if (mx < 1e-4) break; }
  const full = new Array(N.NF).fill(0); use.forEach((u, j) => full[u] = +w[j].toFixed(4)); return full; }
export const SETS = { live: [[0, 1], [0]], hour: [[0, 2], [0, 1]], old: [[0, 1, 2], [0, 1]], past: [[0, 1, 2, 7], [0, 1, 6]], 'new': [[0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 2, 3, 4, 5, 6, 7]] };
export const fitAll = (sets, use) => Object.fromEntries(N.LEADS.map((L, li) => [L, { near: fit(sets, li, 0, use[0]), none: fit(sets, li, 1, use[1]) }]));
export async function cross(S, names, log) { const eng = S.filter(s => !/Scot/.test(s.key)), R = {}, W1 = {}; for (const nm of names) for (const g of [...new Set(eng.map(s => s.grp)), 'Scot']) { const tr = g === 'Scot' ? eng : eng.filter(s => s.grp !== g), te = g === 'Scot' ? S.filter(s => /Scot/.test(s.key)) : eng.filter(s => s.grp === g), W = {};
  for (let li = 0; li < N.LEADS.length; li++) { W[N.LEADS[li]] = { near: fit(tr, li, 0, SETS[nm][0]), none: fit(tr, li, 1, SETS[nm][1]) }; await nap(); } if (g === 'Scot') W1[nm] = W; for (const s of te) (R[s.key] ??= {})[nm] = test(s, W); log?.('fit ' + nm + ' ' + g); } return { R, W: W1 }; }
export const table = (R, i) => { const ks = Object.keys(R), o = {}; for (const g of ['England', 'Scotland']) { const K = ks.filter(k => /Scot/.test(k) === (g === 'Scotland')); for (const nm of Object.keys(R[ks[0]])) o[g + ' ' + nm] = N.LEADS.map((_, li) => (K.reduce((a, k) => a + R[k][nm][li][i], 0) / K.length).toFixed(3)).join(' '); } return o; };
export function test(s, W) {   // skill per lead, and for places with no strikes upstream
  return N.LEADS.map((L, li) => { let bs = 0, b1 = 0, o1 = 0, n1 = 0; [0, 1].forEach(rule => { const q = s.out[li][rule], w = rule ? W[L].none : W[L].near; for (let i = 0; i < q.y.length; i++) { let z = 0; for (let j = 0; j < N.NF; j++) z += w[j] * q.x[i * N.NF + j]; const e = q.w[i] * (N.sg(z) - q.y[i]) ** 2; bs += e; if (rule) { b1 += e; o1 += q.w[i] * q.y[i]; n1 += q.w[i]; } } });
    const [n, o] = s.clim[li], c = o / n, c1 = o1 / n1; return [1 - bs / (n * c * (1 - c)), 1 - b1 / (n1 * c1 * (1 - c1)), o1 / o]; }); }
