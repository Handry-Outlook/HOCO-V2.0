// New Year Watch: draws what scripts/new-year/build.py makes. The newest files are on the branch new-year-data;
// the copies in data/new-year/ are only used when that branch cannot be read.
import { contours } from './vendor-d3-contour.js';
import { lens, through, zoomable, whole } from './new-year-zoom.js?v=1';

const LIVE = 'https://raw.githubusercontent.com/Handry-Outlook/HOCO-V2.0/new-year-data/', HERE = 'data/new-year/';
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const PATHS = {
  channel: { name: 'Along the Channel', col: '#e0a100', on: '#16233a', head: 'along the Channel', mid: 49.3 },
  south: { name: 'Southern England and Wales', col: '#c8443c', on: '#fff', head: 'across southern England and Wales', mid: 51.9 },
  north: { name: 'Northern England', col: '#2f6db3', on: '#fff', head: 'across northern England', mid: 54.6 },
  scotland: { name: 'Scotland or further north', col: '#1f9d8a', on: '#fff', head: 'over Scotland or further north', mid: 58 },
  none: { name: 'No clear low', col: '#7d8a99', on: '#fff', head: 'nowhere clear' },
};
const IDS = Object.keys(PATHS);
const GUST = [[30, '#f1dff2'], [40, '#dcb2e0'], [50, '#bd7cc9'], [60, '#9547aa'], [70, '#672381'], [80, '#3b0d4f']];
const FALL = [[1, '#d3eff6'], [2, '#9bd9ea'], [5, '#4fb8d5'], [10, '#178bb0'], [20, '#0a5270']];
const MEANS = {      // by: see SCALE in build.py
  gust: { name: 'Highest gust', hour: 'Gusts', k: 'gust', unit: 'mph', by: 2, cols: GUST },
  snow: { name: 'Snowfall', hour: 'Snow so far', k: 'fall', unit: 'cm', by: 5, cols: FALL },
};
const SPOTS = [['Plymouth', -4.1, 50.45], ['London', -.1, 51.5], ['Cardiff', -3.2, 51.55], ['Norwich', 1.2, 52.65], ['Birmingham', -1.9, 52.5], ['Leeds', -1.5, 53.8], ['Newcastle', -1.7, 55], ['Dublin', -6.4, 53.35], ['Cork', -8.5, 51.95], ['Belfast', -6, 54.6], ['Glasgow', -4.2, 55.85], ['Aberdeen', -2.3, 57.2], ['Inverness', -4.2, 57.45]];
const CHANCE = [[5, '#d9e7f8'], [20, '#b3cff0'], [40, '#7fade4'], [60, '#4682d0'], [80, '#1f56a6']];
const LAYERS = { gust50: ['Gusts 50+ mph', 'gusts of 50 mph or more'], gust60: ['60+ mph', 'gusts of 60 mph or more'], gust70: ['70+ mph', 'gusts of 70 mph or more'], snow2: ['Snow 2+ cm', '2 cm or more of snow falling'], snow5: ['5+ cm', '5 cm or more of snow falling'], rain20: ['Rain 20+ mm', '20 mm or more of rain'] };
const INK = '#16233a', FONT = 'Inter, system-ui, sans-serif';

let D, coast, scenes = null, frame = null, picked = null, sel = null, what = 'gust', layer = 'gust50', timer = 0, mode = 'mean';
const css = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- time ----------
const at = (h) => new Date(Date.parse(D.start) + h * 36e5);
const fmt = (d, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...o }).format(d);
const clock = (d) => fmt(d, { hour: '2-digit', minute: '2-digit', hour12: false });
const day = (d) => fmt(d, { day: 'numeric', month: 'short' }).replace(' ', '\u00a0');
const stamp = (h) => `${clock(at(h))} ${fmt(at(h), { weekday: 'short' })} ${day(at(h))}`;
const runName = (iso) => `${iso.slice(11, 13)}z ${day(new Date(iso))}`;
const brief = (h) => `${clock(at(h))} ${day(at(h))}`;
const between = ([a, , b]) => day(at(a)) === day(at(b)) ? (a === b ? brief(a) : `${clock(at(a))} to ${clock(at(b))}, ${day(at(b))}`) : `${brief(a)} to ${brief(b)}`;
const member = (o, m) => { const M = D.models.find(x => x.id === o); return `${M.name} ${m ? 'member ' + m : o === 'ifs' ? 'main run' : 'control'}`; };

// ---------- maps ----------
const rad = Math.PI / 180, my = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * rad / 2)) / rad;
/** Mercator centred on the box: it covers w x h, or with whole the box fits inside. */
function view(w, h, [lon0, lat0, lon1, lat1], whole = false) {
  const k = Math[whole ? 'min' : 'max'](w / (lon1 - lon0), h / (my(lat1) - my(lat0))), cx = (lon0 + lon1) / 2, cy = (my(lat0) + my(lat1)) / 2;
  const x = (lon) => w / 2 + (lon - cx) * k, y = (lat) => h / 2 - (my(lat) - cy) * k;
  return { w, h, k, x, y, lon: (px) => cx + (px - w / 2) / k, lat: (py) => (2 * Math.atan(Math.exp((cy - (py - h / 2) / k) * rad)) - Math.PI / 2) / rad };
}
const near = (v, Z) => Z ? through(v, Z) : v;
function sheet(cv) {
  const r = cv.getBoundingClientRect(), s = Math.min(2.5, devicePixelRatio || 1), w = Math.round(r.width), h = Math.round(r.height);
  if (cv.width !== Math.round(w * s) || cv.height !== Math.round(h * s)) { cv.width = Math.round(w * s); cv.height = Math.round(h * s); }
  const c = cv.getContext('2d'); c.setTransform(s, 0, 0, s, 0, 0); c.clearRect(0, 0, w, h);
  return [c, w, h];
}
function land(c, v, from = 0, to = coast.rings.length) {
  c.beginPath();
  for (let i = from; i < to; i++) { const r = coast.rings[i]; for (let j = 0; j < r.length; j += 2) c[j ? 'lineTo' : 'moveTo'](v.x(r[j]), v.y(r[j + 1])); c.closePath(); }
}
/** Lines and areas on a lon-lat grid: [lon0, lat0, step, nx, ny], rows from north to south. */
const shapes = (z, [lon0, lat0, st, nx, ny], levels) => contours().size([nx, ny]).thresholds(levels)(z).map(g => ({ value: g.value, rings: g.coordinates.flat().map(r => r.map(([x, y]) => [lon0 + (x - .5) * st, lat0 - (y - .5) * st])), nx, ny, lon0, lat0, st }));
function area(c, v, g, col) {
  c.beginPath();
  for (const r of g.rings) { r.forEach(([a, b], i) => c[i ? 'lineTo' : 'moveTo'](v.x(a), v.y(b))); c.closePath(); }
  c.fillStyle = col; c.fill('evenodd');
}
const fine = (z, nx, ny, f) => {      // smoother shapes: the grid drawn f times finer
  const w = (nx - 1) * f + 1, h = (ny - 1) * f + 1, o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = Math.min(nx - 2, x / f | 0), b = Math.min(ny - 2, y / f | 0), p = x / f - a, q = y / f - b, i = b * nx + a;
    o[y * w + x] = (1 - q) * ((1 - p) * z[i] + p * z[i + 1]) + q * ((1 - p) * z[i + nx] + p * z[i + nx + 1]);
  }
  return o;
};
function soft(z, nx, ny, times = 1) {
  let a = Float32Array.from(z);
  for (let t = 0; t < times; t++) { const b = a.slice();
    for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) { const i = y * nx + x; b[i] = (4 * a[i] + 2 * (a[i - 1] + a[i + 1] + a[i - nx] + a[i + nx]) + a[i - nx - 1] + a[i - nx + 1] + a[i + nx - 1] + a[i + nx + 1]) / 16; }
    a = b; }
  return a;
}
function halo(c, text, x, y, col, back = '#fff', wide = 4) { c.lineJoin = 'round'; c.lineWidth = wide; c.strokeStyle = back; c.strokeText(text, x, y); c.fillStyle = col; c.fillText(text, x, y); }

/** The averages of one scenario at one time: gusts or snow so far, with the pressure and the mean place of the low.
 *  s: size of text and lines (1 on the page, larger on the picture). */
function part(sc, k, f) {
  const [, , , nx, ny, nt] = D.grid.scene, [, , , ux, uy] = D.grid.uk, n = nx * ny, u = ux * uy, at = sc.hour.at + (k === 'msl' ? f * n : nt * n + (k === 'fall' ? nt * u : 0) + f * u);
  return scenes.subarray(at, at + (k === 'msl' ? n : u));
}
function weather(c, v, sc, f, what, s = 1, names = true) {
  const [lon0, lat0, st, nx, ny] = D.grid.scene, M = MEANS[what];
  c.save(); c.beginPath(); c.rect(0, 0, v.w, v.h); c.clip();
  shade(c, v, part(sc, M.k, f), M, s);
  // isobars every 4 hPa, without the frame that closes a shape at the edge of the grid
  const G3 = [lon0, lat0, st / 3, (nx - 1) * 3 + 1, (ny - 1) * 3 + 1], p = soft(part(sc, 'msl', f), nx, ny, 2);
  const iso = shapes(fine(p, nx, ny, 3), G3, Array.from({ length: 30 }, (_, i) => (932 + 4 * i - 930) * 2));
  c.font = `600 ${10 * s}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  const east = lon0 + (nx - 1) * st, south = lat0 - (ny - 1) * st, put = [], edge = ([a, b]) => a <= lon0 + .01 || a >= east - .01 || b >= lat0 - .01 || b <= south + .01;
  c.lineWidth = 1.1 * s; c.strokeStyle = '#27364d'; c.beginPath();
  for (const g of iso) for (const ring of g.rings) {
    let on = false, len = 0, last = null;
    for (const q of ring) {
      if (edge(q)) { on = false; continue; }
      const x = v.x(q[0]), y = v.y(q[1]); c[on ? 'lineTo' : 'moveTo'](x, y);
      if (on) len += Math.hypot(x - last[0], y - last[1]);
      if (len > 60 * s && x > 18 * s && y > 12 * s && x < v.w - 18 * s && y < v.h - 12 * s && !put.some(o => Math.hypot(o[0] - x, o[1] - y) < 46 * s)) { put.push([x, y, g.value / 2 + 930]); len = -260 * s; }
      on = true; last = [x, y];
    }
  }
  c.stroke();
  const t = sc.hour.low, low = t.find(a => a[0] === D.frames[f]), L = low && [v.x(low[1]), v.y(low[2])];
  if (names) for (const [x, y, n] of put) if (!L || Math.hypot(x - L[0] - 12 * s, y - L[1]) > 34 * s) halo(c, String(n), x, y, '#27364d', '#fff', 3.5 * s);
  if (t.length > 1) { c.lineWidth = 3 * s; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = 'rgba(22,35,58,.38)'; curve(c, t.map(a => [v.x(a[1]), v.y(a[2])])); c.stroke(); }
  if (L) {
    c.beginPath(); c.arc(L[0], L[1], 11 * s, 0, 7); c.fillStyle = INK; c.fill(); c.lineWidth = 2 * s; c.strokeStyle = '#fff'; c.stroke();
    c.font = `800 ${13 * s}px ${FONT}`; c.textAlign = 'center'; c.fillStyle = '#fff'; c.fillText('L', L[0], L[1] + .5 * s);
    const right = L[0] < v.w - 50 * s; c.textAlign = right ? 'left' : 'right'; halo(c, String(Math.round(low[3])), L[0] + (right ? 15 : -15) * s, L[1], INK, '#fff', 4 * s);
  }
  c.restore();
}
/** Land with one of the averages on it. */
function shade(c, v, z, M, s) {
  const [lon0, lat0, st, nx, ny] = D.grid.uk;
  c.fillStyle = '#fff'; c.fillRect(0, 0, v.w, v.h); land(c, v); c.fillStyle = '#eef1f5'; c.fill('evenodd');
  c.save(); land(c, v, coast.other); c.clip('evenodd');
  shapes(fine(z, nx, ny, 3), [lon0, lat0, st / 3, (nx - 1) * 3 + 1, (ny - 1) * 3 + 1], M.cols.map(a => a[0] * M.by)).forEach((g, i) => area(c, v, g, M.cols[i][1])); c.restore();
  land(c, v); c.lineWidth = .8 * s; c.strokeStyle = '#7c8798'; c.stroke();
}
/** The average over all members of one scenario: the highest gust, or all the snow that falls. */
function average(c, v, sc, f, s = 1, names = true) {
  const M = MEANS[f], z = grids[sc.id + f] ??= bytes(sc.mean[f].grid);
  c.save(); c.beginPath(); c.rect(0, 0, v.w, v.h); c.clip(); shade(c, v, z, M, s);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  if (names) for (const [n, lon, lat] of SPOTS) { const x = v.x(lon), y = v.y(lat); c.font = `800 ${15 * s}px ${FONT}`; halo(c, String(Math.round(value(z, lon, lat) / M.by)), x, y, INK, '#fff', 4 * s); c.font = `600 ${10.5 * s}px ${FONT}`; halo(c, n, x, y + 13 * s, INK, '#fff', 3 * s); }
  c.restore();
}
function value(z, lon, lat) { const [lon0, lat0, st, nx, ny] = D.grid.uk, i = Math.round((lon - lon0) / st), j = Math.round((lat0 - lat) / st); return i < 0 || j < 0 || i >= nx || j >= ny ? null : z[j * nx + i]; }
function curve(c, q) { c.beginPath(); c.moveTo(...q[0]); for (let i = 1; i < q.length - 1; i++) c.quadraticCurveTo(q[i][0], q[i][1], (q[i][0] + q[i + 1][0]) / 2, (q[i][1] + q[i + 1][1]) / 2); c.lineTo(...q.at(-1)); }


// ---------- the top of the page ----------
function headline() {
  const s = IDS.map(i => [i, D.chance[i]]).sort((a, b) => b[1] - a[1]), n = D.models.reduce((a, m) => a + (m.n || 0), 0), k = D.models.filter(m => m.run).length;
  const over = Date.now() > +at(D.last), [a, b] = s; sel ??= a[0];
  $('head').textContent = over ? 'How the ensembles saw Storm Eric' : a[1] >= 50 ? `Storm Eric is most likely to go ${PATHS[a[0]].head}` : 'The path of Storm Eric is still open';
  $('lead').textContent = `“${PATHS[a[0]].name}” leads with ${a[1]}%, then “${PATHS[b[0]].name}” with ${b[1]}%. ${a[1] >= 50 ? '' : 'No path has better than even odds. '}Built from ${n} forecasts by ${k} ensembles.`;
  $('odds').replaceChildren(...IDS.map(i => {
    const btn = el('button', { type: 'button', onclick: () => { picked = picked === i ? null : i; if (picked) sel = i; marks(); tracks(); detail(); draw(); } }), dot = el('i'); dot.style.background = PATHS[i].col; btn.dataset.id = i;
    btn.append(dot, el('b', { textContent: D.chance[i] + '%' }), PATHS[i].name); return el('li', {}, btn);
  })); marks(); fresh();
}
const marks = () => { $('odds').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === picked)); $('thumbs').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === sel)); };
function due(m) {      // when the next run should be on the page
  if (!m.run) return null;
  return new Date(Math.ceil((Date.parse(m.next) + 9e5) / 18e5) * 18e5);
}
function fresh() {
  const now = Date.now(), made = new Date(D.made), next = D.models.map(m => [m, due(m)]).filter(x => x[1]).sort((a, b) => a[1] - b[1]);
  const end = +at(D.last), n = next.find(x => +x[1] > now) || next[0];
  $('fresh').textContent = `Updated ${clock(made)}, ${day(made)}. ` + (now > end ? 'The low has passed, so this page no longer updates.' : n ? (+n[1] > now ? `Next expected: ${n[0].name}, about ${clock(n[1])}.` : `A new ${n[0].name} run is due any time now.`) : '');
}
/** Where a member's low crosses 2 degrees W, or its last place if it never gets there. */
function crossing(t) {
  for (let i = t.length - 4; i >= 4; i -= 4) { const a = t[i - 3], b = t[i + 1]; if (a <= -2 && b > -2) return t[i - 2] + (t[i + 2] - t[i - 2]) * (-2 - a) / (b - a); }
  return t.at(-2);
}
/** Every member's track, and beside it, on the same latitudes, how much of the odds crosses at each half degree. */
function paint(c, w, h, s, Z = null) {
  const mw = Math.round(w * .7), v = near(view(mw, h, [2.8 - (my(61.6) - my(47.6)) * mw / h, 47.6, 2.8, 61.6]), Z), segs = [], size = Object.fromEntries(D.models.map(m => [m.id, m.n])), k = D.models.filter(m => m.run).length;
  c.save(); c.beginPath(); c.rect(0, 0, mw, h); c.clip();
  c.fillStyle = '#e6eef6'; c.fillRect(0, 0, mw, h); land(c, v); c.fillStyle = '#fff'; c.fill('evenodd'); c.lineWidth = .8 * s; c.strokeStyle = '#93a5ba'; c.stroke();
  c.lineJoin = c.lineCap = 'round';
  for (const t of D.tracks.filter(t => t.t.length > 7).sort((a, b) => (a.s === picked) - (b.s === picked))) {
    const q = []; for (let i = 0; i < t.t.length; i += 4) q.push([v.x(t.t[i + 1]), v.y(t.t[i + 2])]);
    c.globalAlpha = picked ? (t.s === picked ? .9 : .07) : .5; c.lineWidth = (picked === t.s ? 1.7 : 1.25) * s; c.strokeStyle = PATHS[t.s].col; curve(c, q); c.stroke(); segs.push([t, q]);
  }
  c.globalAlpha = 1; c.setLineDash([5 * s, 5 * s]); c.lineWidth = 1.2 * s; c.strokeStyle = INK; c.beginPath(); c.moveTo(v.x(-2), 0); c.lineTo(v.x(-2), h); c.stroke(); c.setLineDash([]);
  c.font = `700 ${11.5 * s}px ${FONT}`; c.textAlign = 'right'; c.textBaseline = 'alphabetic'; halo(c, '2°W', v.x(-2) - 6 * s, 18 * s, INK, '#fff', 3 * s); c.restore();
  // the odds by latitude
  const bins = {}; let top = 0;
  for (const t of D.tracks) if (t.s !== 'none' && t.t.length > 3) { const b = Math.floor(crossing(t.t) * 2) / 2, o = bins[b] ??= {}; o[t.s] = (o[t.s] || 0) + 100 / k / size[t.o]; }
  for (const o of Object.values(bins)) top = Math.max(top, Object.values(o).reduce((a, b) => a + b, 0));
  c.save(); c.beginPath(); c.rect(mw, 0, w - mw, h); c.clip(); c.fillStyle = '#fff'; c.fillRect(mw, 0, w - mw, h);
  const x0 = mw + 10 * s, long = w - x0 - 62 * s;
  c.strokeStyle = '#d3dde8'; c.lineWidth = s; for (const e of [50.6, 53.2, 56]) { c.beginPath(); c.moveTo(mw, v.y(e)); c.lineTo(w, v.y(e)); c.stroke(); }
  for (const [b, o] of Object.entries(bins)) { let x = x0; for (const i of IDS) if (o[i]) { const l = long * o[i] / top; c.globalAlpha = picked && picked !== i ? .2 : 1; c.fillStyle = PATHS[i].col; c.fillRect(x, v.y(+b + .5) + s, l, v.y(+b) - v.y(+b + .5) - 2 * s); x += l; } }
  c.globalAlpha = 1; c.textAlign = 'right'; c.textBaseline = 'middle';
  for (const i of IDS) if (PATHS[i].mid && (!Z || Z.s === 1 || (v.y(PATHS[i].mid) > 12 * s && v.y(PATHS[i].mid) < h - 12 * s))) { c.font = `800 ${21 * s}px ${FONT}`; halo(c, D.chance[i] + '%', w - 10 * s, Math.min(h - 16 * s, v.y(PATHS[i].mid)), INK, '#fff', 4 * s); }
  c.restore(); return segs;
}
let segs = [];
function tracks() { const [c, w, h] = sheet($('tracks')); segs = paint(c, w, h, w < 480 ? .8 : 1, ZT); }
const ZT = lens(() => tracks(), 5), ZB = lens(() => big(), 5), ZC = lens(() => chance(), 5);      // the tracks, the large map of one path, the chances
zoomable($('tracks'), ZT, .7); zoomable($('big'), ZB); zoomable($('chance'), ZC);
$('tracks').addEventListener('pointermove', (e) => {
  const r = $('tracks').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = null, d = 14;
  if (x < r.width * .7) for (const [t, q] of segs) if (!picked || t.s === picked) q.forEach((p, i) => { if (!i) return; const o = q[i - 1], l = (p[0] - o[0]) ** 2 + (p[1] - o[1]) ** 2 || 1, k = Math.max(0, Math.min(1, ((x - o[0]) * (p[0] - o[0]) + (y - o[1]) * (p[1] - o[1])) / l)), z = Math.hypot(x - o[0] - k * (p[0] - o[0]), y - o[1] - k * (p[1] - o[1])); if (z < d) { d = z; best = [t, k > .5 ? i : i - 1]; } });
  if (!best) return void ($('tip').hidden = true);
  const [t, i] = best; tip($('tip'), x, y, r, el('b', { textContent: member(t.o, t.m) }), `${PATHS[t.s].name}. ${t.t[i * 4 + 3]} hPa at ${stamp(t.t[i * 4])}`);
});
$('tracks').addEventListener('pointerleave', () => { $('tip').hidden = true; });
function tip(t, x, y, r, ...kids) { t.replaceChildren(...kids); t.hidden = false; t.style.left = Math.max(4, Math.min(r.width - t.offsetWidth - 4, x + 14)) + 'px'; t.style.top = (y > r.height / 2 ? y - t.offsetHeight - 12 : y + 16) + 'px'; }

// ---------- what each path would bring ----------
const range = (q, unit) => q[0] === q[2] ? `${q[1]} ${unit}` : `${q[0]} to ${q[2]} ${unit}`;
const NAMES = ['Crosses the UK', 'Lowest pressure', 'Strongest gusts', 'Most snow', 'Most rain'];
/** One answer for each of NAMES; null when there is none. */
function facts(sc) {
  const names = D.regions.map(r => r.name), top = (f) => { let b = -1; sc[f]?.forEach((q, i) => { if (q && (b < 0 || q[1] > sc[f][b][1])) b = i; }); return b; }, g = top('gust'), s = top('snow'), w = top('rain');
  return [sc.cross ? between(sc.cross.hours) : null, sc.p ? range(sc.p, 'hPa') : null, g < 0 ? null : `${range(sc.gust[g], 'mph')}, ${names[g]}`,
    s < 0 ? null : sc.snow[s][1] >= 1 ? `${range(sc.snow[s], 'cm')}, ${names[s]}` : 'Little or none', w < 0 ? null : `${range(sc.rain[w], 'mm')}, ${names[w]}`];
}
const frameOf = (sc) => { const h = sc.cross ? sc.cross.hours[1] : 48; return frame ?? D.frames.reduce((b, x, i) => Math.abs(x - h) < Math.abs(D.frames[b] - h) ? i : b, 0); };
const hourOf = (sc) => D.frames[frameOf(sc)];
const UK = [-10.7, 49.8, 1.9, 59.3], WIDE = [-14, 48.3, 4.5, 60.2], count = (sc, f) => mode === 'mean' ? sc.mean[f]?.n || 0 : scenes ? sc.hour[MEANS[f].k] : 0;
const current = () => D.scenarios.find(x => x.id === sel), title = (f) => mode === 'mean' ? MEANS[f].name : MEANS[f].hour;
const plot = (c, w, h, sc, f, s, names, Z = null) => mode === 'mean' ? average(c, near(view(w, h, UK, true), Z), sc, f, s, names) : weather(c, near(view(w, h, WIDE, true), Z), sc, frameOf(sc), f, s, names);
/** The row of small maps that chooses the path, and the table that puts them side by side. */
function thumbs() {
  $('thumbs').replaceChildren(...D.scenarios.map(sc => {
    const b = el('button', { type: 'button', onclick: () => { sel = sc.id; if (picked) { picked = sel; tracks(); } marks(); detail(); draw(); } }), P = PATHS[sc.id]; b.dataset.id = sc.id; b.style.setProperty('--c', P.col);
    b.append(el('b', { textContent: D.chance[sc.id] + '%' }), el('span', { textContent: P.name }), el('canvas', { ariaHidden: 'true' })); return b;
  }));
  const th = (t, s) => { const x = el('th', { textContent: t }); x.scope = s; return x; };
  $('compare').replaceChildren(el('thead', {}, el('tr', {}, th('Path', 'col'), th('Chance', 'col'), ...NAMES.map(n => th(n, 'col')))),
    el('tbody', {}, ...D.scenarios.map(sc => { const h = th('', 'row'), i = el('i'); i.style.background = PATHS[sc.id].col; h.append(i, PATHS[sc.id].name); return el('tr', {}, h, el('td', { textContent: D.chance[sc.id] + '%', className: 'hot' }), ...(sc.members ? facts(sc) : NAMES.map(() => null)).map(t => el('td', { textContent: t ?? '–' }))); })));
  const lead = D.scenarios.reduce((a, b) => D.chance[b.id] > D.chance[a.id] ? b : a); $('fiveSay').textContent = `${D.chance[lead.id]}% of the odds are on one path now: ${PATHS[lead.id].name}. Open to see the gusts and snow on every path.`;
  marks(); detail();
}
$('five').ontoggle = () => { if (D && $('five').open) draw(); };
function detail() {
  const sc = current(), P = PATHS[sel], M = MEANS[what], n = count(sc, what), mean = mode === 'mean', dl = el('dl'); $('side').style.setProperty('--c', P.col);
  (sc.members ? facts(sc) : []).forEach((t, i) => t && dl.append(el('dt', { textContent: NAMES[i] }), el('dd', { textContent: t })));
  $('side').replaceChildren(el('h3', { textContent: P.name }), el('p', { className: 'big', textContent: D.chance[sel] + '%' }), el('p', { className: 'who', textContent: `${sc.members} of ${D.tracks.length} members take this path` }), dl);
  $('mapName').textContent = `Average ${title(what).toLowerCase()}, ${M.unit}`; $('big').ariaLabel = `${P.name}: average ${title(what).toLowerCase()}`;
  $('mapWho').textContent = n ? `From the ${n} members that give it` : sc.members ? 'Not given by the members on this path' : 'No member goes this way in the newest runs';
  $('key').replaceChildren(...M.cols.map(([v, col], i) => { const x = el('i'); x.style.background = col; return el('span', {}, x, i === M.cols.length - 1 ? `${v}+` : `${v}`); }));
  $('mapNote').textContent = mean ? 'From 00:00 on 1 January to 00:00 on 3 January.' : (what === 'gust' ? 'Gusts in the 3 hours before. ' : 'Snow since 00:00 on 1 January. ') + 'Black lines: average pressure, every 4 hPa. L: average place of the low, with its average central pressure in hPa. The members differ in where and when the low passes, so the averaged lines are weaker than in any one member.';
}
function show(m, f) { if (m !== mode) { stop(); whole(ZB); } mode = m; what = f; for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.v === m); for (const b of $('kinds').children) b.setAttribute('aria-pressed', b.dataset.f === f); $('clock').hidden = m === 'mean'; detail(); draw(); }
for (const b of $('views').children) b.onclick = () => D && show(b.dataset.v, what);
for (const b of $('kinds').children) b.onclick = () => D && show(mode, b.dataset.f);
function draw() {
  $('near').setAttribute('aria-pressed', frame === null);
  $('timeOut').textContent = stamp(hourOf(current())); $('time').setAttribute('aria-valuetext', $('timeOut').textContent); $('time').value = frameOf(current());
  if (!$('five').open) return;      // folded: there is nothing to draw on
  for (const cv of $('thumbs').querySelectorAll('canvas')) { const sc = D.scenarios.find(x => x.id === cv.parentNode.dataset.id), [c, w, h] = sheet(cv); if (count(sc, what)) plot(c, w, h, sc, what, .75, false); }
  big();
}
function big() { if (!$('five').open) return; const [c, w, h] = sheet($('big')); if (count(current(), what)) plot(c, w, h, current(), what, w < 480 ? .85 : 1.25, true, ZB); }
$('big').addEventListener('pointermove', (e) => {
  const sc = D && current(), M = MEANS[what]; if (!sc || !count(sc, what)) return;
  const r = $('big').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, v = near(view(r.width, r.height, mode === 'mean' ? UK : WIDE, true), ZB), z = value(mode === 'mean' ? grids[sel + what] : part(sc, M.k, frameOf(sc)), v.lon(x), v.lat(y));
  if (z === null) return void ($('tip3').hidden = true); tip($('tip3'), x, y, r, el('b', { textContent: `${Math.round(z / M.by)} ${M.unit}` }), `average ${title(what).toLowerCase()}`);
});
$('big').addEventListener('pointerleave', () => { $('tip3').hidden = true; });
const stop = () => { clearInterval(timer); timer = 0; $('play').ariaLabel = 'Play'; $('play').querySelector('path').setAttribute('d', 'M2 1l11 6-11 6z'); };
$('near').onclick = () => { stop(); frame = null; draw(); };
$('time').oninput = (e) => { stop(); frame = +e.target.value; draw(); };
$('play').onclick = () => {
  if (timer) return stop();
  if (frame === null || frame >= +$('time').max) frame = 0;
  $('play').ariaLabel = 'Pause'; $('play').querySelector('path').setAttribute('d', 'M2 1h3.5v12H2zM8.5 1H12v12H8.5z'); draw();
  timer = setInterval(() => { if (frame >= +$('time').max) return stop(); frame++; draw(); }, css.matches ? 1200 : 420);
};

// ---------- chances ----------
let cvw, grids = {};
const bytes = (b) => Uint8Array.from(atob(b), x => x.charCodeAt(0));
function chance() {
  const keys = Object.keys(LAYERS).filter(k => D.layers[k]); if (!keys.includes(layer)) layer = keys[0];
  $('layers').replaceChildren(...keys.map(k => { const b = el('button', { type: 'button', className: 'btn', textContent: LAYERS[k][0], onclick: () => { layer = k; chance(); } }); b.setAttribute('aria-pressed', k === layer); return b; }));
  const [c, w, h] = sheet($('chance')), [lon0, lat0, st, nx, ny] = D.grid.uk; cvw = near(view(w, h, [-10.8, 49.7, 2.1, 60.95], true), ZC);
  c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); land(c, cvw); c.fillStyle = '#eef1f5'; c.fill('evenodd');
  const z = grids[layer] ??= bytes(D.layers[layer].grid);
  c.save(); land(c, cvw, coast.other); c.clip('evenodd');
  shapes(fine(soft(z, nx, ny), nx, ny, 3), [lon0, lat0, st / 3, (nx - 1) * 3 + 1, (ny - 1) * 3 + 1], CHANCE.map(a => a[0] * 2)).forEach((g, i) => area(c, cvw, g, CHANCE[i][1])); c.restore();
  land(c, cvw); c.lineWidth = .8; c.strokeStyle = '#7c8798'; c.stroke();
  $('chance').ariaLabel = `Map of the chance of ${LAYERS[layer][1]}`;
  const all = D.models.filter(m => m.run).length, by = D.layers[layer].models; $('from').textContent = by < all ? `From the ${by} of ${all} ensembles that give this.` : `From all ${all} ensembles.`;
  $('ramp').replaceChildren(...[[0, '#eef1f5'], ...CHANCE].map(([v, col], i, a) => { const x = el('i'); x.style.background = col; return el('span', {}, x, i === a.length - 1 ? `${v}% or more` : `${v} to ${a[i + 1][0]}%`); }));
}
$('chance').addEventListener('pointermove', (e) => {
  const r = $('chance').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, [lon0, lat0, st, nx, ny] = D.grid.uk, i = Math.round((cvw.lon(x) - lon0) / st), j = Math.round((lat0 - cvw.lat(y)) / st);
  if (i < 0 || j < 0 || i >= nx || j >= ny) return void ($('tip2').hidden = true);
  tip($('tip2'), x, y, r, el('b', { textContent: Math.round(grids[layer][j * nx + i] / 2) + '%' }), `chance of ${LAYERS[layer][1]}`);
});
$('chance').addEventListener('pointerleave', () => { $('tip2').hidden = true; });
function regions() {
  const cols = [['gust50', 'Gusts 50+ mph'], ['gust60', 'Gusts 60+ mph'], ['gust70', 'Gusts 70+ mph'], ['snow2', 'Snow 2+ cm'], ['rain20', 'Rain 20+ mm']].filter(([k]) => D.regions[0][k] != null);
  const th = (t, s) => { const x = el('th', { textContent: t }); x.scope = s; return x; };
  $('regions').replaceChildren(el('thead', {}, el('tr', {}, th('Region', 'col'), ...cols.map(c => th(c[1], 'col')))), el('tbody', {}, ...D.regions.map(r => el('tr', {}, th(r.name, 'row'), ...cols.map(([k]) => el('td', { textContent: r[k] === 0 ? '0%' : r[k] < 1 ? '<1%' : r[k] + '%', className: r[k] >= 50 ? 'hot' : '' }))))));
}

// ---------- ensembles and trend ----------
const parts = (share) => IDS.filter(i => Math.round(share[i]) > 0).map(i => { const x = el('span', { title: `${PATHS[i].name}: ${Math.round(share[i])}%` }); x.style.background = PATHS[i].col; x.style.color = PATHS[i].on; x.style.flex = `${share[i]} 1 0`; x.dataset.v = share[i]; return x; });
const names = () => el('div', { className: 'legend' }, ...IDS.map(i => { const x = el('i'); x.style.background = PATHS[i].col; return el('span', {}, x, PATHS[i].name); }));
let past = {}, when = '', who = '';      // past: the odds of every run kept, by ensemble; when: '' for the newest runs; who: '' for all together
const say = (share) => IDS.map(i => `${PATHS[i].name} ${Math.round(share[i])}%`).join(', ');
/** What the ensembles said at a run time: the newest run each had then, no more than 12 hours older, as in trend() in build.py. */
function rows() {
  const on = D.models.filter(m => m.run), kind = (m) => m.kind === 'ai' ? 'AI model' : 'physics model';
  if (!when) return [{ name: 'All together', small: `${on.length} ensembles, ${on.reduce((a, m) => a + m.n, 0)} members`, share: D.chance, note: '' },
    ...on.map(m => { const n = due(m); return { id: m.id, name: m.name, small: `${m.n} members, ${kind(m)}`, share: m.share, run: m.run, note: `Run ${runName(m.run)}. Next about ${clock(n)}, ${day(n)}` }; })];
  const t = D.trend.find(x => x.run === when);
  return [{ name: 'All together', small: `${t.models} ensembles`, share: t.chance, note: '' }, ...D.models.filter(m => past[m.id]).map(m => {
    const run = Object.keys(past[m.id]).filter(r => r <= when && Date.parse(when) - Date.parse(r) <= 432e5).sort().at(-1);
    return { id: m.id, name: m.name, small: kind(m), share: run && past[m.id][run], run, note: run ? `Run ${runName(run)}` : 'No run kept from this time' };
  })];
}
function models() {
  const row = (r, k) => {
    const st = el('div', { className: 'stack' }, ...(r.share ? parts(r.share) : [])); st.childNodes.forEach(x => { if (+x.dataset.v >= 7) x.textContent = Math.round(x.dataset.v) + '%'; });
    if (r.share) { st.role = 'img'; st.ariaLabel = say(r.share); } else st.classList.add('empty');
    const more = el('button', { type: 'button', className: 'more', textContent: 'Past runs', ariaLabel: `Past runs of ${k ? r.name : 'all together'}` });
    more.onclick = () => { who = r.id || ''; trend(); $('h-trend').scrollIntoView({ behavior: css.matches ? 'auto' : 'smooth' }); };
    return el('div', { className: 'model' + (k ? '' : ' total') }, el('div', {}, el('b', { textContent: r.name }), el('small', { textContent: r.small })), st, el('div', { className: 'foot' }, ...(r.note ? [el('small', { textContent: r.note })] : []), more));
  };
  const times = D.trend.map(t => t.run).reverse(); if (when && !times.includes(when)) when = '';
  $('when').replaceChildren(el('option', { value: '', textContent: 'Newest runs' }), ...times.map(t => el('option', { value: t, textContent: `As of ${runName(t)}` }))); $('when').value = when;
  $('older').disabled = $('when').selectedIndex >= times.length; $('newer').disabled = !when;
  $('models').replaceChildren(...rows().map(row), names());
}
const go = (d) => { $('when').selectedIndex += d; when = $('when').value; models(); };
$('when').onchange = () => go(0); $('older').onclick = () => go(1); $('newer').onclick = () => go(-1);

/** The columns of the trend: the total, or one ensemble's own runs. */
const steps = () => who ? Object.keys(past[who]).sort().map(run => ({ run, chance: past[who][run] })) : D.trend;
const whose = () => who ? D.models.find(m => m.id === who).name : 'All together';
const about = () => who ? `Each column is one run of ${whose()}, by itself.` : 'The total after each run time. Each column uses the newest run that every ensemble had by then.';
function trend() {
  if (who && !past[who]) who = '';
  $('who').replaceChildren(...[['', 'All together'], ...D.models.filter(m => past[m.id]).map(m => [m.id, m.name])].map(([id, name]) => { const b = el('button', { type: 'button', className: 'btn', textContent: name }); b.setAttribute('aria-pressed', id === who); b.onclick = () => { who = id; trend(); [...$('who').children].find(x => x.getAttribute("aria-pressed") === "true").focus({ preventScroll: true }); }; return b; }));
  $('trendSub').textContent = about(); const T = steps();
  $('trend').replaceChildren(...T.map((t, k) => { const bar = el('div', { className: 'bar' }, ...parts(t.chance)); bar.role = 'img'; bar.ariaLabel = `${runName(t.run)}: ${say(t.chance)}`; bar.childNodes.forEach(x => { if (+x.dataset.v >= 8) x.textContent = Math.round(x.dataset.v); }); return el('div', { className: 'col' }, bar, el('span', {}, t.run.slice(11, 13) + 'z', el('br'), k && T[k - 1].run.slice(0, 10) === t.run.slice(0, 10) ? '\u00a0' : day(new Date(t.run)))); }));
  $('trend').scrollLeft = 1e5; $('trend').parentNode.querySelector('.legend')?.remove(); $('trend').after(names());
  const th = (x, s) => { const e = el('th', { textContent: x }); e.scope = s; return e; };
  $('trendTable').replaceChildren(el('thead', {}, el('tr', {}, th('Run', 'col'), ...IDS.map(i => th(PATHS[i].name, 'col')), ...(who ? [] : [th('Ensembles', 'col')]))), el('tbody', {}, ...T.slice().reverse().map(t => el('tr', {}, th(runName(t.run), 'row'), ...IDS.map(i => el('td', { textContent: Math.round(t.chance[i]) + '%' })), ...(who ? [] : [el('td', { textContent: t.models })])))));
}

// ---------- the pictures ----------
const M = 44, SOFT = '#5a6b82';
const NAVY = '#283673', logo = new Image(); logo.src = 'icons/icon-512.png';      // the logo's own background colour
const ready = () => Promise.all([document.fonts.ready, logo.decode().catch(() => { })]);
function page(W, H, sub, made = D.made) {      // a sheet with HOCO's head and the Handry Outlook logo on it
  const cv = el('canvas', { width: W, height: H }), c = cv.getContext('2d'), F = (w, s) => { c.font = `${w} ${s}px ${FONT}`; };
  const text = (t, x, y, col, al = 'left') => { c.textAlign = al; c.textBaseline = 'alphabetic'; c.fillStyle = col; c.fillText(t, x, y); };
  const fit = (w, s, t, room) => { F(w, s); F(w, s * Math.min(1, room / c.measureText(t).width)); };
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.fillStyle = NAVY; c.fillRect(0, 0, W, 196); const lw = 350, x = W - M - lw - 56;
  if (logo.naturalWidth) c.drawImage(logo, 45, 181, 422, 145, W - M - lw, 38, lw, lw * 145 / 422); else { F(700, 40); text('Handry Outlook', W - M, 108, '#fff', 'right'); }
  F(900, 44); text('HOCO', x, 88, '#fff', 'right'); const t = `Updated ${clock(new Date(made))}, ${day(new Date(made))}`; F(500, 25); text(t, x, 152, '#dbe8f5', 'right'); const room = x - c.measureText(t).width - 30 - M;
  F(900, 78); text('New Year Watch', M, 100, '#fff'); fit(500, 29, sub, room); text(sub, M, 152, '#dbe8f5');
  return { cv, c, F, text, fit };
}
const keep = (cv, name) => cv.toBlob(b => { const a = el('a', { href: URL.createObjectURL(b), download: `new-year-watch${name}-${D.made.slice(0, 16).replace(/[:T]/g, '-')}.png` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2e4); }, 'image/png');
function colours({ c, F, text }, y) {      // the key, in one line
  let x = M; F(600, 22); for (const i of IDS) { c.fillStyle = PATHS[i].col; c.beginPath(); c.roundRect(x, y - 18, 20, 20, 4); c.fill(); text(PATHS[i].name, x + 29, y, INK); x += 29 + c.measureText(PATHS[i].name).width + 34; }
}
/** One stacked bar. Lying it reads left to right, standing from the bottom up, in the order of PATHS. */
function stack({ c, F, text }, share, x, y, w, h, up, size, unit = '') {
  const on = IDS.filter(i => Math.round(share[i]) > 0), sum = on.reduce((a, i) => a + share[i], 0), long = (up ? h : w) - 3 * (on.length - 1); let p = up ? y + h : x;
  for (const i of on) {
    const s = long * share[i] / sum, t = Math.round(share[i]) + unit; c.fillStyle = PATHS[i].col; up ? c.fillRect(x, p - s, w, s) : c.fillRect(p, y, s, h); F(700, size);
    if (up ? s > size * 1.25 && c.measureText(t).width < w - 2 : s > c.measureText(t).width + 12) text(t, up ? x + w / 2 : p + s / 2, (up ? p - s / 2 : y + h / 2) + size * .36, PATHS[i].on, 'center');
    p += up ? -s - 3 : s + 3;
  }
}
$('saveModels').onclick = async () => {
  await ready(); const R = rows(), W = 1600, H = 366 + R.length * 92 + 74, P = page(W, H, 'Where each ensemble takes Storm Eric'), { c, F, text } = P;
  F(800, 34); text('What each ensemble says', M, 256, INK); F(600, 25); text(when ? `As of ${runName(when)}` : 'Newest runs', W - M, 256, INK, 'right'); colours(P, 304);
  R.forEach((r, k) => {
    const y = 336 + k * 92 + (k ? 14 : 0); F(k ? 700 : 900, 27); text(r.name, M, y + 30, INK); F(500, 20); text(r.run ? `Run ${runName(r.run)}` : k ? r.note : r.small, M, y + 58, SOFT);
    if (r.share) stack(P, r.share, 400, y, W - M - 400, 68, false, 26, '%'); else { c.fillStyle = '#eef3f8'; c.fillRect(400, y, W - M - 400, 68); }
    if (!k) { c.fillStyle = '#b9c8da'; c.fillRect(M, y + 84, W - 2 * M, 3); }
  });
  F(500, 19.5); text('Share of each ensemble\'s members. Each one counts the same in the total. Paths are set by where the low crosses 2°W.', M, H - 34, SOFT);
  keep(P.cv, '-ensembles' + (when ? '-' + when.slice(0, 13).replace('T', '-') + 'z' : ''));
};
$('saveTrend').onclick = async () => {
  await ready(); const T = steps(), W = 1600, H = 1000, P = page(W, H, 'How the odds for Storm Eric have moved'), { F, text } = P;
  F(800, 34); text(whose(), M, 256, INK); F(600, 25); text(T.length > 1 ? `${runName(T[0].run)} to ${runName(T.at(-1).run)}` : runName(T[0].run), W - M, 256, INK, 'right'); colours(P, 304);
  const gap = T.length > 24 ? 6 : 12, w = Math.min(150, (W - 2 * M - gap * (T.length - 1)) / T.length), s = Math.min(26, w * .42), x0 = M;
  T.forEach((t, k) => { const x = x0 + k * (w + gap); stack(P, t.chance, x, 340, w, 520, true, s); F(700, Math.min(22, w * .4)); text(t.run.slice(11, 13) + 'z', x + w / 2, 890, INK, 'center'); if (!k || t.run.slice(0, 10) !== T[k - 1].run.slice(0, 10)) { F(500, 20); text(day(new Date(t.run)), x + (w < 60 ? 0 : w / 2), 918, SOFT, w < 60 ? 'left' : 'center'); } });
  P.fit(500, 19.5, about(), W - 2 * M); text(`${about()} Numbers are percent.`, M, H - 34, SOFT);
  keep(P.cv, '-odds' + (who ? '-' + who : ''));
};
$('save').onclick = async () => {
  if (!D) return; await ready();
  const W = 1600, { cv, c, F, text } = page(W, 2000, 'Where Storm Eric could go, and what it could bring'), on = D.models.filter(m => m.run);
  c.save(); c.translate(0, 196); const was = picked; picked = null; paint(c, W, 640, 1.75); picked = was; c.restore();
  F(700, 23); c.lineJoin = 'round'; c.lineWidth = 7; c.strokeStyle = '#fff'; c.textAlign = 'left'; c.strokeText(`${on.reduce((a, m) => a + m.n, 0)} forecasts, ${on.length} ensembles`, M, 810); text(`${on.reduce((a, m) => a + m.n, 0)} forecasts, ${on.length} ensembles`, M, 810, INK);
  const gap = 18, cw = (W - 2 * M - 4 * gap) / 5, row = (f, y) => {
    const Q = MEANS[f]; F(800, 26); text(`Average ${Q.name.toLowerCase()}, ${Q.unit}`, M, y, INK); let x = W - M;
    for (const [v, col] of Q.cols.slice().reverse()) { F(600, 22); const t = v === Q.cols.at(-1)[0] ? v + '+' : String(v); text(t, x, y, INK, 'right'); x -= c.measureText(t).width + 8; c.fillStyle = col; c.fillRect(x - 36, y - 18, 36, 20); x -= 54; }
    D.scenarios.forEach((sc, k) => { const x = M + k * (cw + gap); c.save(); c.translate(x, y + 16); if (sc.mean[f]) average(c, view(cw, 390, UK, true), sc, f, 1.2, false); else { F(500, 21); text('Not given', 10, 40, '#5a6b82'); } c.restore(); });
  };
  D.scenarios.forEach((sc, k) => {
    const x = M + k * (cw + gap), P = PATHS[sc.id]; c.fillStyle = P.col; c.fillRect(x, 862, cw, 10); F(900, 56); text(D.chance[sc.id] + '%', x, 930, INK); F(700, 23);
    const words = P.name.split(' '); let line = '', y = 964; for (const q of words) { if (c.measureText(line + q).width > cw && line) { text(line.trim(), x, y, INK); line = ''; y += 28; } line += q + ' '; } text(line.trim(), x, y, INK);
  });
  row('gust', 1048); row('snow', 1492);
  F(500, 19.5); text('Averages over the members on each path, 1 and 2 January. Not every ensemble gives gusts and snow. Paths are set by where the low crosses 2°W.', M, 1944, '#5a6b82');
  const from = `Contains data from ${on.map(m => `${m.name} ${m.run.slice(11, 13)}z`).join(', ')}`; F(500, 19.5 * Math.min(1, (W - 2 * M) / c.measureText(from).width)); text(from, M, 1974, '#5a6b82');
  keep(cv, '');
};

// ---------- loading ----------
async function open(name, kind, base) {
  const r = await fetch(base + name, { cache: base === LIVE && kind === 'json' ? 'no-cache' : 'default' }); if (!r.ok) throw new Error(`${r.status} ${name}`);
  return kind === 'json' ? r.json() : new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
async function load() {
  let d = null, base = LIVE;
  const local = new URLSearchParams(location.search).has('local');      // for work on the page: only the copies here
  try { if (local) throw 0; d = await open('latest.json', 'json', LIVE); if (!d.frames) throw 0; } catch (e) { if (D) return; base = HERE; d = await open('latest.json', 'json', HERE); }
  if (D && D.made === d.made) return fresh();
  coast ??= await open('coast.json', 'json', HERE);
  const [maps, runs] = await Promise.all([open(d.scenes, 'gzip', base).catch(() => null), open('history.json', 'json', base).catch(() => ({}))]);
  for (const m of d.models) if (m.run) (runs[m.id] ??= {})[m.run] = m.share;
  past = runs; D = d; scenes = maps; grids = {}; $('main').hidden = false; $('time').max = D.frames.length - 1;
  headline(); thumbs(); regions(); models(); trend(); all();
  $('credit').textContent = 'Contains data from ECMWF (CC BY 4.0), NOAA' + (D.models.some(m => m.id === 'mogreps' && m.run) ? ', the Met Office (© Crown copyright, CC BY-SA 4.0)' : '') + (D.models.some(m => m.id === 'geps' && m.run) ? ', Environment and Climate Change Canada' : '') + (D.models.some(m => m.id === 'icon' && m.run) ? ', Deutscher Wetterdienst (CC BY 4.0)' : '') + '. Changed by HOCO. Coastlines: Natural Earth.';
}
const all = () => { tracks(); draw(); chance(); };
let wait = 0; addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => D && all(), 120); });
document.fonts?.ready.then(() => D && all());
const started = load().catch(() => { $('lead').textContent = 'The forecasts could not be loaded. Try again in a few minutes.'; });
const abroad = (c, v) => land(c, v, 0, coast.other);      // all but Britain and Ireland
export { $, el, view, sheet, land, abroad, shapes, soft, fine as finer, halo, page, ready, keep, clock, day, tip, open, started, LIVE, HERE, INK, SOFT, FONT, M, CHANCE };      // for new-year-snow.js and new-year-live.js
setInterval(() => { if (!document.hidden) load().catch(() => { }); }, 3e5);
document.addEventListener('visibilitychange', () => { if (!document.hidden && D && Date.now() - Date.parse(D.made) > 6e5) load().catch(() => { }); });
