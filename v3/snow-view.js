// The published snow map as a map to zoom, move and tap. It is made again in the visitor's browser from what the forecaster drew (the recipe
// of snow-draw.js) and the heights of the land, so it is sharp at every zoom. Loaded by snow-graphic.js once somebody asks for it.
import { D, G, C, high, mask, INK, KINDS, AREAS, PLACES, TOWNS, kind, runs, solve, view, paint, marks, unpack, land0, setRaw } from './snow-engine.js?v=1';
import { lens, through, zoomable } from './new-year-zoom.js?v=2';

const bytes = (t) => Uint8Array.from(atob(t), x => x.charCodeAt(0));
let ready = null;
/** Puts the map in box. text: the recipe, from the published record. */
// Loaded at once when the published graphic has a map.
export async function open(box, text) {
  const m = JSON.parse(text); if (m.v !== 1 || !Array.isArray(m.ops)) throw Error('unknown map');
  await (ready ??= land0().catch(e => { ready = null; throw e; }));
  if (m.run && !runs[m.run.id]) runs[m.run.id] = await unpack(bytes(m.run.gz), m.run.top, m.run.wide, m.run.tall, m.run.by);
  Object.assign(D, { ops: m.ops, path: m.path, name: m.name, force: m.force, air: m.air, drop: m.drop, where: AREAS[m.where] ? m.where : 0 }); setRaw(!!m.raw); solve(); await document.fonts.ready;

  const hold = document.createElement('div'), cv = document.createElement('canvas'), tip = document.createElement('div'), key = document.createElement('ul'), help = document.createElement('p'), say = document.createElement('p');
  hold.className = 'sg-hold'; tip.className = 'tip'; tip.hidden = true; key.className = 'sg-key'; help.className = 'sg-help'; say.className = 'sg-say'; say.setAttribute('role', 'status'); cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Snow map. The key is below it.');
  help.textContent = matchMedia('(pointer:coarse)').matches ? 'Pinch or press + to zoom in, then drag to move. Tap a place to see what it may get.' : 'Press + or double-click to zoom in, then drag to move. Point at a place to see what it may get.';
  const uk = (t, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...o }).format(new Date(t.replace(/T(\d\d)Z$/, 'T$1:00Z'))), day = (t) => uk(t, { day: 'numeric', month: 'long' }), r0 = m.ops[0] && m.ops[0].run ? m.ops[0] : null, from0 = document.createElement('p');
  from0.className = 'sg-help'; from0.textContent = (r0 ? `Started from Météo-France's AROME of ${r0.run.slice(11, 13)}z on ${day(r0.run)}, with its snow up to ${uk(r0.until, { hour: '2-digit', minute: '2-digit', hour12: false })} on ${day(r0.until)}, and changed by hand. ` : '') + (m.raw || !m.force ? 'Land height: Terrain Tiles on AWS.' : 'Edges fitted to the height of the land on 500 m squares. Land height: Terrain Tiles on AWS.');
  for (const [name, colour] of KINDS.slice(1)) { const li = document.createElement('li'), i = document.createElement('i'); i.style.background = colour; li.append(i, name.replace('Risk of ', '').replace(/^./, x => x.toUpperCase())); key.append(li); }
  hold.append(cv, tip); box.replaceChildren(hold, key, help, from0, say);

  const Z = lens((fast) => draw(fast), 12), now = () => through(view(cv.clientWidth, cv.clientHeight, AREAS[D.where][1]), Z); let pin = null;
  if (Array.isArray(m.z) && m.z[0] > 1) Object.assign(Z, { s: Math.min(Z.max, m.z[0]), x: m.z[1], y: m.z[2] });
  function draw(fast) {
    if (!cv.clientWidth) return; const s = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * s), h = Math.round(cv.clientHeight * s); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const c = cv.getContext('2d'), v = now(); c.setTransform(s, 0, 0, s, 0, 0); paint(c, v, 1, fast ? .6 : s); marks(c, v, cv.clientWidth < 520 ? .8 : 1, true);
    if (pin) { const x = v.x(pin[0]), y = v.y(pin[1]); if (x > 0 && y > 0 && x < v.w && y < v.h) { c.beginPath(); c.arc(x, y, 7, 0, 7); c.lineWidth = 5; c.strokeStyle = '#fff'; c.stroke(); c.lineWidth = 2.5; c.strokeStyle = INK; c.stroke(); } }
  }
  /** What the point gets, with the nearest place. */
  function about(lon, lat) {
    const x = Math.round((lon - G.lon) / G.dx), y = Math.round((G.lat - lat) / G.dy); if (x < 0 || y < 0 || x >= G.nx || y >= G.ny || !mask[(y >> 1) * (G.nx / 2) + (x >> 1)]) return null;
    const k = kind(C[y * G.nx + x]); let best = null; for (const [n, a, b] of [...PLACES, ...TOWNS]) { const d = Math.hypot((a - lon) * 111.2 * Math.cos(lat * Math.PI / 180), (b - lat) * 111.2); if (!best || d < best[1]) best = [n, d]; }
    return [k ? KINDS[k][0] : 'No snow risk on this map', `${best[1] < 3 ? best[0] : `${Math.round(best[1])} km from ${best[0]}`}, about ${high[y * G.nx + x] * G.m} m high`];
  }
  function show(e, tapped) {
    const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, v = now(), p = [v.lon(px), v.lat(py)], t = about(...p);
    if (tapped) { pin = t ? p : null; draw(false); say.textContent = t ? t.join('. ') + '.' : ''; }
    if (!t) { tip.hidden = true; return; } const b = document.createElement('b'); b.textContent = t[0]; tip.replaceChildren(b, t[1]); tip.hidden = false;
    tip.style.left = Math.max(6, Math.min(r.width - tip.offsetWidth - 6, px - tip.offsetWidth / 2)) + 'px'; tip.style.top = (py > tip.offsetHeight + 24 ? py - tip.offsetHeight - 16 : py + 22) + 'px';
  }
  zoomable(cv, Z); cv.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons) show(e); }); cv.addEventListener('pointerleave', () => { tip.hidden = true; });
  let from = null; cv.addEventListener('pointerdown', (e) => { from = from ? [0, 0, 0] : [e.clientX, e.clientY, e.timeStamp]; }); cv.addEventListener('click', (e) => { const f = from; from = null; if (f && Math.hypot(e.clientX - f[0], e.clientY - f[1]) < 8) show(e, true); }); cv.addEventListener('pointercancel', () => { from = null; });
  new ResizeObserver(() => { tip.hidden = true; draw(false); }).observe(cv); draw(false);
}
