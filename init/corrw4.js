// corr.js in a worker, so that the page stays free. Messages: { tab }, { cv: opt, K, name }, { score: name or 'p', by: source of a function (i, f, dn) }, { final: [days left out for the first set], opt }
import * as C from './corr4.js';
let Q = null, dn = []; const PV = {};
export const strip = (Q, M) => M;
onmessage = async ({ data: q }) => { try { let r = 1;
  if (q.tab) { Q = C.prep(q.tab); dn = q.days; r = Q.n; }
  else if (q.cv) { PV[q.name] = await C.cv(Q, q.cv, q.K || 8); }
  else if (q.score) { const F = Object.fromEntries(C.X.map((n, i) => [n, Q.F[i]])), fn = new Function('i', 'F', 'Q', 'dn', q.by); r = {}; for (const s of [].concat(q.score)) r[s] = C.score(Q, s === 'p' ? Q.p : PV[s], i => fn(i, F, Q, dn)); }
  else if (q.map) { const fn = new Function('i', 'F', 'Q', 'dn', 'v', q.map), F = Object.fromEntries(C.X.map((n, i) => [n, Q.F[i]])), v = PV[q.of]; PV[q.name] = Float32Array.from({ length: Q.n }, (_, i) => fn(i, F, Q, dn, v)); }
  else if (q.final) { const pack = (M) => { const out = []; for (const t of M) { const sp = new Uint8Array(14).fill(255), lf = new Int8Array(8), go = (a, pos, d) => { const v = t[a]; if (d === 3) { lf[pos - 7] = Math.max(-127, Math.min(127, Math.round(v[0] / .004))); return; } if (v.length === 1) { const fill = (p, e) => { if (e === 3) lf[p - 7] = Math.max(-127, Math.min(127, Math.round(v[0] / .004))); else { fill(2 * p + 1, e + 1); fill(2 * p + 2, e + 1); } }; fill(pos, d); return; } sp[2 * pos] = v[0]; sp[2 * pos + 1] = v[1]; go(2 * a + 1, 2 * pos + 1, d + 1); go(2 * a + 2, 2 * pos + 2, d + 1); }; go(0, 0, 0); out.push(...sp, ...new Uint8Array(lf.buffer)); } let b = ''; for (const x of out) b += String.fromCharCode(x); return { z0: 0, n: M.length, depth: 3, data: btoa(b) }; }; const no = new Set(q.final.map(d => dn.indexOf(d))), held = C.train(Q, i => !no.has(Q.day[i]), q.opt).M, all = C.train(Q, () => true, q.opt).M; r = { edges: Q.edges.map(e => e.map(x => +x.toPrecision(5))), q: .004, signs: C.X, held: pack(held), all: pack(all) }; }
  postMessage({ id: q.id, r }); } catch (e) { postMessage({ id: q.id, err: String(e.stack || e) }); } };
postMessage({ ready: 1 });
