// The published maps (snow, gusts, thunderstorms) to zoom, move and tap. They are made again in the visitor's browser from what the forecaster drew
// (the recipe of snow-draw.js) and the heights of the land, so they are sharp at every zoom. Loaded by snow-graphic.js when the published graphic has a map.
import { D, G, high, mask, INK, MAPS, TORNADO, AREAS, PLACES, TOWNS, used, level, twister, runs, solve, view, paint, marks, unpack, land0, setRaw } from './snow-engine.js?v=2';
import { lens, through, zoomable } from './new-year-zoom.js?v=2';

const bytes = (t) => Uint8Array.from(atob(t), x => x.charCodeAt(0));
let ready = null;
/** Puts the maps in box, and gives how many there are. text: the recipe, from the published record. */
export async function open(box, text) {
  const m = JSON.parse(text); if (![1, 2].includes(m.v) || !Array.isArray(m.ops)) throw Error('unknown map');
  await (ready ??= land0().catch(e => { ready = null; throw e; }));
  if (m.run && !runs[m.run.id]) runs[m.run.id] = await unpack(bytes(m.run.gz), m.run.top, m.run.wide, m.run.tall, m.run.by);
  Object.assign(D, { ops: m.ops, gust: m.gust || [], storm: m.storm || [], torn: m.torn || [], lift: m.lift ?? 100, path: m.path, name: m.name, force: m.force, air: m.air, drop: m.drop, where: AREAS[m.where] ? m.where : 0 }); setRaw(!!m.raw); solve(); await document.fonts.ready;

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const show = used().length ? used() : ['snow'], many = show.length > 1, help = el('p', 'sg-help'), say = el('p', 'sg-say'), tabs = el('div', 'sg-tabs'), row = el('div', 'sg-maps'); say.setAttribute('role', 'status'); tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', 'Which map');
  help.textContent = matchMedia('(pointer:coarse)').matches ? 'Pinch or press + to zoom in, then drag to move. Tap a place to see what it may get.' + (many ? ' The maps move together.' : '') : 'Press + or double-click to zoom in, then drag to move. Point at a place to see what it may get.' + (many ? ' The maps move together.' : '');
  const uk = (t, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...o }).format(new Date(t.replace(/T(\d\d)Z$/, 'T$1:00Z'))), day = (t) => uk(t, { day: 'numeric', month: 'long' }), r0 = m.ops[0] && m.ops[0].run ? m.ops[0] : null, from0 = document.createElement('p');
  from0.className = 'sg-help'; from0.textContent = (r0 ? `${many ? 'The snow started' : 'Started'} from Météo-France's AROME of ${r0.run.slice(11, 13)}z on ${day(r0.run)}, with its snow up to ${uk(r0.until, { hour: '2-digit', minute: '2-digit', hour12: false })} on ${day(r0.until)}, and changed by hand. ` : '') + (m.raw || !(show.includes('snow') && m.force || show.includes('gust') && m.lift) ? 'Land height: Terrain Tiles on AWS.' : (many ? 'Edges of snow and gusts' : 'Edges') + ' fitted to the height of the land on 500 m squares. Land height: Terrain Tiles on AWS.');
  const maps = show.map((k) => {
    const M = MAPS[k], part = el('div', 'sg-one'), hold = el('div', 'sg-hold'), cv = el('canvas'), tip = el('div', 'tip'), key = el('ul', 'sg-key'); tip.hidden = true; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', `${M.name} map. The key is below it.`);
    M.kinds.slice(1).forEach(([name, colour], i) => { const li = el('li'), b = el('i'); b.style.background = colour; li.append(b, many || k === 'storm' ? M.short[i] : name.replace('Risk of ', '').replace(/^./, x => x.toUpperCase())); key.append(li); });
    if (k === 'storm' && D.torn.length) { const li = el('li'); li.append(el('i', 'dot'), TORNADO); key.append(li); }
    hold.append(cv, tip); if (many) part.append(el('h3', '', M.name)); part.append(hold, key); row.append(part);
    const tab = el('button', '', M.name); tab.type = 'button'; tab.onclick = () => pick(k); tabs.append(tab); return { k, part, hold, cv, tip, tab };
  });
  /** On a phone one map shows at a time; on a computer all of them do, and there are no tabs. */
  function pick(k) { for (const o of maps) { o.part.classList.toggle('off', o.k !== k); o.tab.setAttribute('aria-pressed', o.k === k); o.tip.hidden = true; } }
  pick(show[0]); box.replaceChildren(...(many ? [tabs] : []), row, help, from0, say);

  const Z = lens((fast) => draw(fast), 12), now = (cv) => through(view(cv.clientWidth, cv.clientHeight, AREAS[D.where][1]), Z); let pin = null;
  if (Array.isArray(m.z) && m.z[0] > 1) Object.assign(Z, { s: Math.min(Z.max, m.z[0]), x: m.z[1], y: m.z[2] });
  function draw(fast) { for (const o of maps) put(o, fast); }
  function put({ k, cv }, fast) {
    if (!cv.clientWidth) return; const s = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * s), h = Math.round(cv.clientHeight * s); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const c = cv.getContext('2d'), v = now(cv); c.setTransform(s, 0, 0, s, 0, 0); paint(c, v, 1, fast ? .6 : s, k); marks(c, v, cv.clientWidth < 520 ? .8 : 1, true, k);
    if (pin) { const x = v.x(pin[0]), y = v.y(pin[1]); if (x > 0 && y > 0 && x < v.w && y < v.h) { c.beginPath(); c.arc(x, y, 7, 0, 7); c.lineWidth = 5; c.strokeStyle = '#fff'; c.stroke(); c.lineWidth = 2.5; c.strokeStyle = INK; c.stroke(); } }
  }
  /** What the point gets on every map, and the nearest place. */
  function about(lon, lat) {
    const x = Math.round((lon - G.lon) / G.dx), y = Math.round((G.lat - lat) / G.dy); if (x < 0 || y < 0 || x >= G.nx || y >= G.ny || !mask[(y >> 1) * (G.nx / 2) + (x >> 1)]) return null;
    let best = null; for (const [n, a, b] of [...PLACES, ...TOWNS]) { const d = Math.hypot((a - lon) * 111.2 * Math.cos(lat * Math.PI / 180), (b - lat) * 111.2); if (!best || d < best[1]) best = [n, d]; }
    const got = show.map(k => { const l = level(k, lon, lat); return l ? MAPS[k].kinds[l][0] : MAPS[k].none.replace(' on this map', many ? '' : ' on this map'); }); if (show.includes('storm') && twister(lon, lat)) got.push(TORNADO);
    return [got, `${best[1] < 3 ? best[0] : `${Math.round(best[1])} km from ${best[0]}`}, about ${high[y * G.nx + x] * G.m} m high`];
  }
  function look({ cv, tip }, e, tapped) {
    const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, v = now(cv), p = [v.lon(px), v.lat(py)], t = about(...p); for (const o of maps) if (o.tip !== tip) o.tip.hidden = true;
    if (tapped) { pin = t ? p : null; draw(false); say.textContent = t ? [...t[0], t[1]].join('. ') + '.' : ''; }
    if (!t) { tip.hidden = true; return; } tip.replaceChildren(...t[0].map(x => el('b', '', x)), t[1]); tip.hidden = false;
    tip.style.left = Math.max(6, Math.min(r.width - tip.offsetWidth - 6, px - tip.offsetWidth / 2)) + 'px'; tip.style.top = (py > tip.offsetHeight + 24 ? py - tip.offsetHeight - 16 : py + 22) + 'px';
  }
  for (const o of maps) {
    const { cv, tip } = o; zoomable(cv, Z); cv.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons) look(o, e); }); cv.addEventListener('pointerleave', () => { tip.hidden = true; });
    let from = null; cv.addEventListener('pointerdown', (e) => { from = from ? [0, 0, 0] : [e.clientX, e.clientY, e.timeStamp]; }); cv.addEventListener('click', (e) => { const f = from; from = null; if (f && Math.hypot(e.clientX - f[0], e.clientY - f[1]) < 8) look(o, e, true); }); cv.addEventListener('pointercancel', () => { from = null; });
    new ResizeObserver(() => { tip.hidden = true; put(o, false); }).observe(cv);
  }
  draw(false); return maps.length;
}
