// Who draws the pictures of the Radar Nowcast (nowcast-paint.js): one or two helpers on other cores, so that the page does not stop while a picture is made, and the next ones can be made ahead while it plays.
// Where a browser cannot do that, the page draws them itself as before.
// Pictures that were drawn once stay ready while nothing they depend on changes, so playing them again or going back costs nothing. Kept as numbers (2 bytes a pixel), the colours come last.
// For the last three views (playing and standing still have their own sharpness), 96 MB at most: when that is full the oldest view goes, and the rest of the present one is drawn each time.
import { picture } from './nowcast-paint.js?v=1';
export const DRAWN = []; const ROOM = 96e6, NEXT = 6; let nView = 0, nJob = 0, nThing = 0;
const used = () => DRAWN.reduce((n, d) => n + d.size, 0);
// on: everything the pictures depend on; make(): what is needed to draw them
export function viewOf(on, make) { let v = DRAWN.find(d => d.on.length === on.length && d.on.every((x, i) => x === on[i])); if (v) DRAWN.splice(DRAWN.indexOf(v), 1); else v = { k: ++nView, on, p: new Map(), made: new Map(), size: 0, d: make() }; DRAWN.unshift(v); for (const o of DRAWN.splice(3)) forget(o); return v; }
function keep(v, lead, I) { while (used() + I.byteLength > ROOM && DRAWN.length > 1 && DRAWN[DRAWN.length - 1] !== v) forget(DRAWN.pop()); if (!DRAWN.includes(v) || used() + I.byteLength > ROOM) return false; if (!v.p.has(lead)) { v.p.set(lead, I); v.size += I.byteLength; } return true; }
function forget(v) { calm(v); for (const w of crew || []) if (w.views.delete(v.k)) w.postMessage({ gone: v.k }); }

let crew, list = []; const ids = new WeakMap(), idOf = (x) => { if (!x) return 0; if (!ids.has(x)) ids.set(x, ++nThing); return ids.get(x); };
function helpers() { if (crew === undefined) { crew = null; try { crew = Array.from({ length: (navigator.hardwareConcurrency || 2) >= 4 ? 2 : 1 }, () => { const w = new Worker(new URL('./nowcast-painter.js?v=1', import.meta.url), { type: 'module' }); w.has = new Set(); w.views = new Set(); w.job = null; w.onmessage = ({ data: m }) => { const j = w.job; if (!j || j.n !== m.n) return; w.job = null; clearTimeout(j.late); done(j, m.I); next(); }; w.onerror = (e) => { e.preventDefault?.(); quit(); }; return w; }); } catch { crew = null; } } return crew; }
// the helpers do not work here: the page takes over
function quit() { const c = crew || [], left = [...c.map(w => w.job).filter(Boolean), ...list]; crew = null; list = []; for (const w of c) w.terminate(); for (const j of left) { clearTimeout(j.late); if (j.now) done(j, null); else { j.v.made.delete(j.lead); j.ok(null); } } }
function done(j, I) { if (!I) { if (!j.now) { j.v.made.delete(j.lead); return j.ok(null); } I = picture(j.v.d, j.lead); } if (keep(j.v, j.lead, I)) j.v.made.delete(j.lead); if (!DRAWN.includes(j.v)) forget(j.v); j.ok(I); }
function send(w, j) { const v = j.v, d = v.d, big = [d.T, d.second, d.fit].filter(Boolean);
  if (!w.views.has(v.k)) { for (const x of big) if (!w.has.has(idOf(x))) { w.postMessage({ put: idOf(x), x }); w.has.add(idOf(x)); }
    const slim = ({ sim, sim0, root, mem, ...f }) => f, flow = d.flow.mem ? { ...slim(d.flow), root: slim(d.flow.root), mem: { ...d.flow.mem, flow: null } } : slim(d.flow); w.postMessage({ view: v.k, v: { ...d, flow, T: idOf(d.T), second: idOf(d.second), fit: idOf(d.fit) } }); w.views.add(v.k);
    while (w.has.size > 9) { const id = w.has.values().next().value; w.has.delete(id); w.postMessage({ drop: id }); } }   // after the view, which holds on to what it needs
  w.job = j; j.late = setTimeout(quit, 15000); w.postMessage({ n: j.n, k: v.k, lead: j.lead }); }
function next() { for (const w of crew || []) { if (w.job || !list.length) continue; const i = Math.max(0, list.findIndex(j => j.now)), j = list.splice(i, 1)[0]; try { send(w, j); } catch { w.job = j; return quit(); } } }
// the picture at this lead. now: somebody is waiting for it, so it goes first
export function ask(v, lead, now = true) { const I = v.p.get(lead); if (I) return Promise.resolve(I); let j = v.made.get(lead); if (j) { j.now ||= now; if (now) next(); return j.p; }
  if (!helpers()) { if (!now) return Promise.resolve(null); const I = picture(v.d, lead); keep(v, lead, I); return Promise.resolve(I); }
  j = { n: ++nJob, v, lead, now }; j.p = new Promise(ok => { j.ok = ok; }); v.made.set(lead, j); list.push(j); next(); return j.p; }
// nothing more ahead of time (for one view, or all)
export function calm(v) { list = list.filter(j => { if (j.now || (v && j.v !== v)) return true; j.v.made.delete(j.lead); j.ok(null); return false; }); }
// While it plays: the pictures after this one, as many as there is room for, 6 at least. Those there is no room for are thrown away once they have been shown.
export function ahead(v, lead, step, last) { for (const [l, j] of v.made) if (j.now === false && (l <= lead || l > lead + NEXT * step) && !list.includes(j) && !crew?.some(w => w.job === j)) v.made.delete(l);
  let n = Math.max(NEXT, Math.floor((ROOM - v.size) / (v.d.W * v.d.H * 2))); for (let l = lead + step; l <= last && n > 0; l += step, n--) if (!v.p.has(l)) ask(v, l, false); }
export const shown = (v, lead) => { if (!v.p.has(lead)) v.made.delete(lead); };
