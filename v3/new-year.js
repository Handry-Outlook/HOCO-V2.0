// New Year's Day low: draws what scripts/new-year/build.py makes. The newest files are on the branch new-year-data;
// the copies in data/new-year/ are only used when that branch cannot be read.
import { contours } from './vendor-d3-contour.js';

const LIVE = 'https://raw.githubusercontent.com/Handry-Outlook/HOCO-V2.0/new-year-data/', HERE = 'data/new-year/';
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const PATHS = {
  channel: { n: 1, name: 'Along the Channel', col: '#12a5b8', head: 'along the Channel' },
  south: { n: 2, name: 'Southern England and Wales', col: '#2459c9', head: 'across southern England and Wales' },
  north: { n: 3, name: 'Northern England', col: '#e58a1f', head: 'across northern England' },
  scotland: { n: 4, name: 'Scotland or further north', col: '#a23fb8', head: 'over Scotland or further north' },
  none: { n: 5, name: 'No clear low', col: '#7d8a99', head: 'nowhere clear' },
};
const IDS = Object.keys(PATHS);
const WIND = [[30, '#fbe0b4'], [40, '#f5bd78'], [50, '#e58b4c'], [60, '#c95a34']];
const SNOW = [[1, '#c9dcf6'], [2, '#94b8ec'], [5, '#4f83d6'], [10, '#23479c']];
const GUST = [[30, '#fdeccb'], [40, '#f9cf94'], [50, '#f0a55f'], [60, '#dd7440'], [70, '#b8442c'], [80, '#7d1f24']];
const FALL = [[1, '#dbe8f9'], [2, '#b0cdf1'], [5, '#74a3e2'], [10, '#3b6fc6'], [20, '#1b3b86']];
const MEANS = { gust: { name: 'Highest gust', unit: 'mph', by: 2, cols: GUST }, snow: { name: 'Snowfall', unit: 'cm', by: 5, cols: FALL } };      // by: see SCALE in build.py
const SPOTS = [['Plymouth', -4.1, 50.45], ['London', -.1, 51.5], ['Birmingham', -1.9, 52.5], ['Leeds', -1.5, 53.8], ['Belfast', -6, 54.6], ['Glasgow', -4.2, 55.85], ['Inverness', -4.2, 57.45]];
const CHANCE = [[5, '#d9e7f8'], [20, '#b3cff0'], [40, '#7fade4'], [60, '#4682d0'], [80, '#1f56a6']];
const LAYERS = { gust50: ['Gusts 50+ mph', 'gusts of 50 mph or more'], gust60: ['60+ mph', 'gusts of 60 mph or more'], gust70: ['70+ mph', 'gusts of 70 mph or more'], snow2: ['Snow 2+ cm', '2 cm or more of snow falling'], snow5: ['5+ cm', '5 cm or more of snow falling'], rain20: ['Rain 20+ mm', '20 mm or more of rain'] };
const INK = '#16233a', FONT = 'Inter, system-ui, sans-serif';

let D, coast, scenes = null, frame = null, picked = null, layer = 'gust50', timer = 0, mode = 'mean';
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
function sheet(cv) {
  const r = cv.getBoundingClientRect(), s = Math.min(2.5, devicePixelRatio || 1), w = Math.round(r.width), h = Math.round(r.height);
  if (cv.width !== Math.round(w * s) || cv.height !== Math.round(h * s)) { cv.width = Math.round(w * s); cv.height = Math.round(h * s); }
  const c = cv.getContext('2d'); c.setTransform(s, 0, 0, s, 0, 0); c.clearRect(0, 0, w, h);
  return [c, w, h];
}
function land(c, v, from = 0) {
  c.beginPath();
  for (let i = from; i < coast.rings.length; i++) { const r = coast.rings[i]; for (let j = 0; j < r.length; j += 2) c[j ? 'lineTo' : 'moveTo'](v.x(r[j]), v.y(r[j + 1])); c.closePath(); }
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

/** One scenario at one time. s: size of text and lines (1 on the page, larger on the picture). */
function weather(c, v, sc, f, s = 1) {
  const [lon0, lat0, st, nx, ny, nt] = D.grid.scene, [ulon, ulat, ust, unx, uny] = D.grid.uk, n = nx * ny, r = sc.rep, all = n * nt;
  c.save(); c.beginPath(); c.rect(0, 0, v.w, v.h); c.clip();
  c.fillStyle = '#fff'; c.fillRect(0, 0, v.w, v.h);
  land(c, v); c.fillStyle = '#e9edf2'; c.fill('evenodd');
  const p = soft(scenes.subarray(r.at + f * n, r.at + (f + 1) * n), nx, ny, 2), w = soft(scenes.subarray(r.at + all + f * n, r.at + all + (f + 1) * n), nx, ny, 1);
  const G3 = [lon0, lat0, st / 3, (nx - 1) * 3 + 1, (ny - 1) * 3 + 1];
  c.globalAlpha = .85; shapes(fine(w, nx, ny, 3), G3, WIND.map(a => a[0] * 2)).forEach((g, i) => area(c, v, g, WIND[i][1])); c.globalAlpha = 1;
  const un = unx * uny, sn = scenes.subarray(r.at + 2 * all + f * un, r.at + 2 * all + (f + 1) * un);
  if (sn.some(x => x >= 5)) {
    c.save(); land(c, v, coast.other); c.clip('evenodd');
    shapes(fine(sn, unx, uny, 2), [ulon, ulat, ust / 2, (unx - 1) * 2 + 1, (uny - 1) * 2 + 1], SNOW.map(a => a[0] * .5 * 10)).forEach((g, i) => area(c, v, g, SNOW[i][1]));
    c.restore();
  }
  land(c, v); c.lineWidth = .8 * s; c.strokeStyle = '#7c8798'; c.stroke();
  // isobars every 4 hPa, without the frame that closes a shape at the edge of the grid
  const iso = shapes(fine(p, nx, ny, 3), G3, Array.from({ length: 30 }, (_, i) => (932 + 4 * i - 930) * 2));
  c.font = `600 ${10.5 * s}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  const east = lon0 + (nx - 1) * st, south = lat0 - (ny - 1) * st, put = [], edge = ([a, b]) => a <= lon0 + .01 || a >= east - .01 || b >= lat0 - .01 || b <= south + .01;
  c.lineWidth = 1.25 * s; c.strokeStyle = '#27364d'; c.beginPath();
  for (const g of iso) for (const ring of g.rings) {
    let on = false, len = 0, last = null;
    for (const q of ring) {
      if (edge(q)) { on = false; continue; }
      const x = v.x(q[0]), y = v.y(q[1]); c[on ? 'lineTo' : 'moveTo'](x, y);
      if (on) len += Math.hypot(x - last[0], y - last[1]);
      if (len > 95 * s && x > 26 * s && y > 16 * s && x < v.w - 26 * s && y < v.h - 16 * s && !put.some(o => Math.hypot(o[0] - x, o[1] - y) < 62 * s)) { put.push([x, y, g.value / 2 + 930]); len = -260 * s; }
      on = true; last = [x, y];
    }
  }
  c.stroke();
  const low = sc.id !== 'none' && position(sc, f * 3), L = low && [v.x(low[1]), v.y(low[2])];
  for (const [x, y, t] of put) if (!L || Math.hypot(x - L[0] - 18 * s, y - L[1]) > 44 * s) halo(c, String(t), x, y, '#27364d', '#fff', 3.5 * s);
  if (r.t.length > 1 && sc.id !== 'none') {
    const q = r.t.map(a => [v.x(a[1]), v.y(a[2])]);
    c.lineWidth = 4 * s; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = 'rgba(22,35,58,.38)'; curve(c, q); c.stroke();
    const [a, b] = q.slice(-2), z = Math.atan2(b[1] - a[1], b[0] - a[0]);
    c.beginPath(); c.moveTo(b[0] + 9 * s * Math.cos(z), b[1] + 9 * s * Math.sin(z)); for (const d of [2.5, -2.5]) c.lineTo(b[0] + 9 * s * Math.cos(z + d), b[1] + 9 * s * Math.sin(z + d)); c.closePath(); c.fillStyle = 'rgba(22,35,58,.6)'; c.fill();
  }
  if (L) {
    c.font = `900 ${32 * s}px ${FONT}`; halo(c, 'L', L[0], L[1], '#c8202c', '#fff', 6 * s);
    c.font = `700 ${14 * s}px ${FONT}`; const right = L[0] < v.w - 90 * s; c.textAlign = right ? 'left' : 'right'; halo(c, `${low[3]} hPa`, L[0] + (right ? 14 : -14) * s, L[1] + 15 * s, '#c8202c', '#fff', 4 * s);
  }
  c.restore();
}
/** The average over all members of one scenario: the highest gust, or all the snow that falls. */
function average(c, v, sc, f, s = 1) {
  const [lon0, lat0, st, nx, ny] = D.grid.uk, M = MEANS[f], z = grids[sc.id + f] ??= bytes(sc.mean[f].grid);
  c.save(); c.beginPath(); c.rect(0, 0, v.w, v.h); c.clip(); c.fillStyle = '#fff'; c.fillRect(0, 0, v.w, v.h);
  land(c, v); c.fillStyle = '#eef1f5'; c.fill('evenodd');
  c.save(); land(c, v, coast.other); c.clip('evenodd');
  shapes(fine(z, nx, ny, 3), [lon0, lat0, st / 3, (nx - 1) * 3 + 1, (ny - 1) * 3 + 1], M.cols.map(a => a[0] * M.by)).forEach((g, i) => area(c, v, g, M.cols[i][1])); c.restore();
  land(c, v); c.lineWidth = .8 * s; c.strokeStyle = '#7c8798'; c.stroke();
  c.font = `800 ${12.5 * s}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const [, lon, lat] of SPOTS) halo(c, String(Math.round(value(z, lon, lat) / M.by)), v.x(lon), v.y(lat), INK, '#fff', 3.5 * s);
  c.restore();
}
function value(z, lon, lat) { const [lon0, lat0, st, nx, ny] = D.grid.uk, i = Math.round((lon - lon0) / st), j = Math.round((lat0 - lat) / st); return i < 0 || j < 0 || i >= nx || j >= ny ? null : z[j * nx + i]; }
const UK = [-10.7, 49.8, 1.9, 59.3], has = (sc, f) => sc.mean?.[f];
function curve(c, q) { c.beginPath(); c.moveTo(...q[0]); for (let i = 1; i < q.length - 1; i++) c.quadraticCurveTo(q[i][0], q[i][1], (q[i][0] + q[i + 1][0]) / 2, (q[i][1] + q[i + 1][1]) / 2); c.lineTo(...q.at(-1)); }
const position = (sc, h) => sc.rep.t.find(p => p[0] === h) || null;

// ---------- the top of the page ----------
function headline() {
  const s = IDS.map(i => [i, D.chance[i]]).sort((a, b) => b[1] - a[1]), n = D.models.reduce((a, m) => a + (m.n || 0), 0), k = D.models.filter(m => m.run).length;
  const over = Date.now() > +at(D.last), [a, b] = s;
  $('head').textContent = over ? 'New Year\'s Day low: how the ensembles saw it' : a[1] >= 50 ? `New Year's Day low: most likely ${PATHS[a[0]].head}` : 'New Year\'s Day low: still more than one way to go';
  $('lead').textContent = a[1] >= 50 ? `${a[1]}% of the odds are on this path. Next is “${PATHS[b[0]].name}” at ${b[1]}%. From ${n} forecasts by ${k} ensembles.`
    : `No path has better than even odds. “${PATHS[a[0]].name}” leads with ${a[1]}%, then “${PATHS[b[0]].name}” with ${b[1]}%. From ${n} forecasts by ${k} ensembles.`;
  $('odds').replaceChildren(...IDS.map(i => {
    const btn = el('button', { type: 'button', onclick: () => { picked = picked === i ? null : i; odds(); tracks(); } }), bar = el('i');
    bar.style.background = PATHS[i].col; bar.style.width = D.chance[i] * 100 / Math.max(...Object.values(D.chance)) + '%'; btn.dataset.id = i;
    btn.append(el('b', { textContent: D.chance[i] + '%' }), el('span', { textContent: PATHS[i].name }), bar); return el('li', {}, btn);
  })); odds(); fresh();
}
const odds = () => $('odds').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === picked));
function due(m) {      // when the next run should be on the page
  if (!m.run) return null;
  return new Date(Math.ceil((Date.parse(m.next) + 9e5) / 18e5) * 18e5);
}
function fresh() {
  const now = Date.now(), made = new Date(D.made), next = D.models.map(m => [m, due(m)]).filter(x => x[1]).sort((a, b) => a[1] - b[1]);
  const end = +at(D.last), n = next.find(x => +x[1] > now) || next[0];
  $('fresh').textContent = `Updated ${clock(made)}, ${day(made)}. ` + (now > end ? 'The low has passed, so this page no longer updates.' : n ? (+n[1] > now ? `Next expected: ${n[0].name}, about ${clock(n[1])}.` : `A new ${n[0].name} run is due any time now.`) : '');
}
let tv, segs = [];
function tracks() {
  const [c, w, h] = sheet($('tracks')); tv = view(w, h, [-33, 46.2, 14, 63.5]);
  c.fillStyle = '#0b1526'; c.fillRect(0, 0, w, h);
  land(c, tv); c.fillStyle = '#22324d'; c.fill('evenodd'); c.lineWidth = .7; c.strokeStyle = '#48597a'; c.stroke();
  c.setLineDash([5, 5]); c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,255,.4)'; c.beginPath(); c.moveTo(tv.x(-2), 0); c.lineTo(tv.x(-2), h); c.stroke(); c.setLineDash([]);
  c.font = `600 12px ${FONT}`; c.fillStyle = 'rgba(255,255,255,.75)'; c.textAlign = 'left'; c.fillText('2°W', tv.x(-2) + 6, 18);
  segs = []; c.lineJoin = c.lineCap = 'round';
  const order = D.tracks.filter(t => t.t.length > 7).sort((a, b) => (a.s === picked) - (b.s === picked));
  for (const t of order) {
    const q = []; for (let i = 0; i < t.t.length; i += 4) q.push([tv.x(t.t[i + 1]), tv.y(t.t[i + 2])]);
    c.globalAlpha = picked ? (t.s === picked ? .95 : .08) : .55; c.lineWidth = picked === t.s ? 1.7 : 1.3; c.strokeStyle = bright(t.s); curve(c, q); c.stroke(); segs.push([t, q]);
  }
  c.globalAlpha = 1;
}
const bright = (s) => ({ channel: '#35c9dc', south: '#6b9bff', north: '#ffad4a', scotland: '#d983ee', none: '#a9b5c4' })[s];
$('tracks').addEventListener('pointermove', (e) => {
  const r = $('tracks').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = null, d = 14;
  for (const [t, q] of segs) if (!picked || t.s === picked) q.forEach((p, i) => { if (!i) return; const o = q[i - 1], l = (p[0] - o[0]) ** 2 + (p[1] - o[1]) ** 2 || 1, k = Math.max(0, Math.min(1, ((x - o[0]) * (p[0] - o[0]) + (y - o[1]) * (p[1] - o[1])) / l)), z = Math.hypot(x - o[0] - k * (p[0] - o[0]), y - o[1] - k * (p[1] - o[1])); if (z < d) { d = z; best = [t, k > .5 ? i : i - 1]; } });
  if (!best) return void ($('tip').hidden = true);
  const [t, i] = best; tip($('tip'), x, y, r, el('b', { textContent: member(t.o, t.m) }), `${PATHS[t.s].name}. ${t.t[i * 4 + 3]} hPa at ${stamp(t.t[i * 4])}`);
});
$('tracks').addEventListener('pointerleave', () => { $('tip').hidden = true; });
function tip(t, x, y, r, ...kids) { t.replaceChildren(...kids); t.hidden = false; t.style.left = Math.max(4, Math.min(r.width - t.offsetWidth - 4, x + 14)) + 'px'; t.style.top = (y > r.height / 2 ? y - t.offsetHeight - 12 : y + 16) + 'px'; }

// ---------- the five maps ----------
const range = (q, unit) => q[0] === q[2] ? `${q[1]} ${unit}` : `${q[0]} to ${q[2]} ${unit}`;
function facts(sc) {
  const out = [], names = D.regions.map(r => r.name), top = (f) => { let b = -1; sc[f]?.forEach((q, i) => { if (q && (b < 0 || q[1] > sc[f][b][1])) b = i; }); return b; };
  if (sc.cross) out.push(['Crosses the UK', between(sc.cross.hours)]);
  if (sc.p) out.push(['Lowest pressure', range(sc.p, 'hPa')]);
  const g = top('gust'); if (g >= 0) out.push(['Strongest gusts', `${names[g]}, ${range(sc.gust[g], 'mph')}`]);
  const s = top('snow'); if (s >= 0) out.push(['Most snow', sc.snow[s][1] >= 1 ? `${names[s]}, ${range(sc.snow[s], 'cm')}` : 'Little or none']);
  const w = top('rain'); if (w >= 0 && sc.rain[w][1] >= 5) out.push(['Most rain', `${names[w]}, ${range(sc.rain[w], 'mm')}`]);
  return out;
}
const frameOf = (sc) => frame ?? sc.rep.show / 3;
function cards() {
  $('cards').replaceChildren(...D.scenarios.map(sc => {
    const P = PATHS[sc.id], n = el('span', { className: 'n', textContent: P.n }); n.style.background = P.col;
    const card = el('article', { className: 'card' }, el('header', {}, n, el('h3', { textContent: P.name }), el('span', { className: 'pc', textContent: D.chance[sc.id] + '%' }), el('span', { className: 'who' })));
    card.dataset.id = sc.id;
    if (mode === 'mean') card.append(sc.members ? pair(sc) : el('div', { className: 'empty', textContent: 'No member goes this way in the newest runs.' }));
    else if (sc.rep) card.append(el('canvas', { role: 'img', ariaLabel: `Weather map for ${P.name}` })); else card.append(el('div', { className: 'empty', textContent: sc.members ? 'No map: these members come from ensembles without wind and snow maps.' : 'No member goes this way in the newest runs.' }));
    const dl = el('dl'); for (const [a, b] of sc.members ? facts(sc) : []) dl.append(el('dt', { textContent: a }), el('dd', { textContent: b })); if (dl.children.length) card.append(dl);
    return card;
  }));
  const sw = (a) => { const f = document.createDocumentFragment(); a.forEach(([v, col], i) => { const x = el('i'); x.style.background = col; f.append(x, i === a.length - 1 ? `${v}+` : `${v}`); }); return f; };
  if (mode === 'mean') $('key').replaceChildren(el('span', {}, el('b', { textContent: 'Average highest gust, mph' }), sw(GUST)), el('span', {}, el('b', { textContent: 'Average snowfall, cm' }), sw(FALL)), el('span', { textContent: 'From 00:00 on 1 January to 00:00 on 3 January. Numbers are the values at seven cities.' }));
  else $('key').replaceChildren(el('span', {}, el('b', { textContent: 'Mean wind, mph' }), sw(WIND)), el('span', {}, el('b', { textContent: 'Snow since 1 January, cm' }), sw(SNOW)), el('span', { textContent: 'Isobars every 4 hPa. The grey line is the path of the low.' }));
}
function pair(sc) {
  return el('div', { className: 'pair' }, ...Object.entries(MEANS).map(([f, M]) => {
    const fig = el('figure', {}, el('figcaption', {}, el('b', { textContent: `${M.name}, ${M.unit}` }), has(sc, f) ? `Average of ${sc.mean[f].n} member${sc.mean[f].n > 1 ? 's' : ''}` : 'Not given by these members'));
    if (!has(sc, f)) return fig;
    const cv = el('canvas', { role: 'img', ariaLabel: `${PATHS[sc.id].name}: average ${M.name.toLowerCase()}. ` + SPOTS.map(([n, a, b]) => `${n} ${Math.round(value(grids[sc.id + f] ??= bytes(sc.mean[f].grid), a, b) / M.by)} ${M.unit}`).join(', ') }), t = el('div', { className: 'tip', hidden: true });
    cv.dataset.f = f; fig.append(cv, t);
    cv.onpointermove = (e) => { const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, v = view(r.width, r.height, UK, true), z = value(grids[sc.id + f], v.lon(x), v.lat(y)); if (z === null) return void (t.hidden = true); tip(t, x, y + cv.offsetTop, r, el('b', { textContent: `${Math.round(z / M.by)} ${M.unit}` }), `average ${M.name.toLowerCase()}`); };
    cv.onpointerleave = () => { t.hidden = true; };
    return fig;
  }));
}
function show(m) { stop(); mode = m; for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.v === m); $('clock').hidden = m === 'mean'; $('viewSub').textContent = m === 'mean' ? 'The highest gust and all the snow, averaged over the members that take each path. Not every ensemble gives both.' : 'One real member for each path, the one nearest the middle of its group.'; cards(); draw(); }
for (const b of $('views').children) b.onclick = () => D && show(b.dataset.v);
const BOX = [-19, 47.6, 8, 61.6];
function draw() {
  if (mode === 'mean') {
    for (const sc of D.scenarios) {
      const card = $('cards').querySelector(`[data-id=${sc.id}]`); card.querySelector('.who').textContent = `${sc.members} of ${D.tracks.length} members`;
      for (const cv of card.querySelectorAll('canvas')) { const [c, w, h] = sheet(cv); average(c, view(w, h, UK, true), sc, cv.dataset.f); }
    }
    return;
  }
  $('near').setAttribute('aria-pressed', frame === null);
  $('timeOut').textContent = frame === null ? 'Times differ' : stamp(frame * 3); $('time').setAttribute('aria-valuetext', $('timeOut').textContent);
  if (frame !== null) $('time').value = frame;
  for (const sc of D.scenarios) {
    const card = $('cards').querySelector(`[data-id=${sc.id}]`), cv = card.querySelector('canvas'); if (!sc.rep) continue;
    card.querySelector('.who').textContent = `${member(sc.rep.model, sc.rep.m)}, ${brief(frameOf(sc) * 3)}`;
    if (!scenes) continue;
    const [c, w, h] = sheet(cv); weather(c, view(w, h, BOX), sc, frameOf(sc));
  }
}
const stop = () => { clearInterval(timer); timer = 0; $('play').ariaLabel = 'Play'; $('play').querySelector('path').setAttribute('d', 'M2 1l11 6-11 6z'); };
$('near').onclick = () => { stop(); frame = null; draw(); };
$('time').oninput = (e) => { stop(); frame = +e.target.value; draw(); };
$('play').onclick = () => {
  if (timer) return stop();
  if (frame === null || frame >= +$('time').max) frame = 4;
  $('play').ariaLabel = 'Pause'; $('play').querySelector('path').setAttribute('d', 'M2 1h3.5v12H2zM8.5 1H12v12H8.5z'); draw();
  timer = setInterval(() => { if (frame >= +$('time').max) return stop(); frame++; draw(); }, css.matches ? 1200 : 420);
};

// ---------- chances ----------
let cvw, grids = {};
const bytes = (b) => Uint8Array.from(atob(b), x => x.charCodeAt(0));
function chance() {
  const keys = Object.keys(LAYERS).filter(k => D.layers[k]); if (!keys.includes(layer)) layer = keys[0];
  $('layers').replaceChildren(...keys.map(k => { const b = el('button', { type: 'button', className: 'btn', textContent: LAYERS[k][0], onclick: () => { layer = k; chance(); } }); b.setAttribute('aria-pressed', k === layer); return b; }));
  const [c, w, h] = sheet($('chance')), [lon0, lat0, st, nx, ny] = D.grid.uk; cvw = view(w, h, [-10.8, 49.7, 2.1, 60.95], true);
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
const parts = (share) => IDS.filter(i => Math.round(share[i]) > 0).map(i => { const x = el('span', { title: `${PATHS[i].name}: ${Math.round(share[i])}%` }); x.style.background = PATHS[i].col; x.style.flex = `${share[i]} 1 0`; x.dataset.v = share[i]; return x; });
const names = () => el('div', { className: 'legend' }, ...IDS.map(i => { const x = el('i'); x.style.background = PATHS[i].col; return el('span', {}, x, PATHS[i].name); }));
function models() {
  const row = (cls, b, s, share, note) => { const st = el('div', { className: 'stack' }, ...parts(share)); st.childNodes.forEach(x => { if (+x.dataset.v >= 7) x.textContent = Math.round(x.dataset.v) + '%'; }); st.role = 'img'; st.ariaLabel = IDS.map(i => `${PATHS[i].name} ${Math.round(share[i])}%`).join(', '); return el('div', { className: 'model ' + cls }, el('div', {}, el('b', { textContent: b }), el('small', { textContent: s })), st, el('small', { textContent: note })); };
  const on = D.models.filter(m => m.run);
  $('models').replaceChildren(row('total', 'All together', `${on.length} ensembles, ${on.reduce((a, m) => a + m.n, 0)} members`, D.chance, ''),
    ...on.map(m => { const n = due(m); return row('', m.name, `${m.n} members, ${m.kind === 'ai' ? 'AI model' : 'physics model'}`, m.share, `Run ${runName(m.run)}. Next about ${clock(n)}, ${day(n)}`); }), names());
}
function trend() {
  $('trend').replaceChildren(...D.trend.map(t => { const bar = el('div', { className: 'bar' }, ...parts(t.chance)); bar.childNodes.forEach(x => { if (+x.dataset.v >= 8) x.textContent = x.dataset.v; }); return el('div', { className: 'col' }, bar, el('span', {}, t.run.slice(11, 13) + 'z', el('br'), day(new Date(t.run)))); }));
  $('trend').scrollLeft = 1e5; $('trend').parentNode.querySelector('.legend')?.remove(); $('trend').after(names());
  const th = (x, s) => { const e = el('th', { textContent: x }); e.scope = s; return e; };
  $('trendTable').replaceChildren(el('thead', {}, el('tr', {}, th('Run', 'col'), ...IDS.map(i => th(PATHS[i].name, 'col')), th('Ensembles', 'col'))), el('tbody', {}, ...D.trend.slice().reverse().map(t => el('tr', {}, th(runName(t.run), 'row'), ...IDS.map(i => el('td', { textContent: t.chance[i] + '%' })), el('td', { textContent: t.models })))));
}

// ---------- the picture ----------
$('save').onclick = async () => {
  const mean = mode === 'mean'; if (!D || !(mean || scenes)) return; await document.fonts.ready;
  const W = 2000, H = 2000, cv = el('canvas', { width: W, height: H }), c = cv.getContext('2d'), M = 50, F = (w, s) => { c.font = `${w} ${s}px ${FONT}`; };
  const box = (x, y, w, h, r, col) => { c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = col; c.fill(); };
  const text = (t, x, y, col, al = 'left') => { c.textAlign = al; c.textBaseline = 'alphabetic'; c.fillStyle = col; c.fillText(t, x, y); };
  const fit = (t, w) => { let s = t; while (c.measureText(s).width > w && s.length > 4) s = s.slice(0, -2).trimEnd() + '…'; return s; };
  c.fillStyle = '#f4f7fa'; c.fillRect(0, 0, W, H); c.fillStyle = '#111d33'; c.fillRect(0, 0, W, 258);
  F(800, 62); text('New Year\'s Day low: where will it go?', M, 92, '#fff');
  const on = D.models.filter(m => m.run); F(500, 27); text(`${on.reduce((a, m) => a + m.n, 0)} forecasts from ${on.length} ensembles. Updated ${clock(new Date(D.made))}, ${day(new Date(D.made))}`, M, 136, '#c3cfe0');
  F(800, 40); text('HOCO', W - M, 88, '#fff', 'right'); F(500, 24); text('Handry Outlook', W - M, 122, '#c3cfe0', 'right');
  let x = M; const live = IDS.filter(i => D.chance[i] > 0), wide = W - 2 * M - 4 * (live.length - 1);
  for (const i of live) { const w = wide * D.chance[i] / 100; box(x, 168, w, 60, 6, PATHS[i].col); F(800, 29); const t = `${PATHS[i].n}: ${D.chance[i]}%`; if (c.measureText(t).width < w - 10) text(t, x + w / 2, 208, '#fff', 'center'); x += w + 4; }
  D.scenarios.forEach((sc, k) => {
    const top = k < 3, w = top ? 620 : 940, x = M + (top ? k : k - 3) * (w + 20), y = top ? 282 : 1096, h = 794, P = PATHS[sc.id], mh = 508;
    box(x, y, w, h, 16, '#fff'); c.beginPath(); c.arc(x + 42, y + 45, 23, 0, 7); c.fillStyle = P.col; c.fill(); F(800, 26); text(P.n, x + 42, y + 54, '#fff', 'center');
    F(800, 46); const pc = D.chance[sc.id] + '%', pw = c.measureText(pc).width; text(pc, x + w - 24, y + 62, INK, 'right');
    let fs = 32; do { F(800, fs); fs -= 1; } while (c.measureText(P.name).width > w - 125 - pw); text(P.name, x + 78, y + 45, INK);
    F(500, 21); text(mean ? `${sc.members} of ${D.tracks.length} members` : sc.rep ? fit(`${member(sc.rep.model, sc.rep.m)}, ${brief(frameOf(sc) * 3)}`, w - 120 - pw) : 'No member', x + 78, y + 75, '#5a6b82');
    if (mean) Object.entries(MEANS).forEach(([f, Q], j) => {
      const half = w / 2, mx = x + j * half; F(700, 21); text(`Average ${Q.name.toLowerCase()}, ${Q.unit}`, mx + 24, y + 116, INK);
      if (has(sc, f)) { c.save(); c.translate(mx, y + 126); average(c, view(half, mh - 32, UK, true), sc, f, 1.75); c.restore(); } else { F(500, 21); text('Not given', mx + 24, y + 146, '#5a6b82'); }
    });
    else if (sc.rep) { c.save(); c.translate(x, y + 94); weather(c, view(w, mh, BOX), sc, frameOf(sc), 1.6); c.restore(); }
    (sc.members ? facts(sc) : []).slice(0, 5).forEach(([a, b], j) => { F(500, 22); text(a, x + 24, y + 640 + j * 33, '#5a6b82'); F(700, 22); text(fit(b, w - 236), x + 212, y + 640 + j * 33, INK); });
  });
  let kx = M; const key = (t, a) => { F(700, 23); text(t, kx, 1922, INK); kx += c.measureText(t).width + 14; a.forEach(([v, col], i) => { c.fillStyle = col; c.fillRect(kx, 1904, 34, 20); F(500, 23); const s = i === a.length - 1 ? v + '+' : String(v); text(s, kx + 41, 1922, INK); kx += 41 + c.measureText(s).width + 14; }); kx += 24; };
  if (mean) { key('Average highest gust, mph', GUST); key('Average snowfall, cm', FALL); } else { key('Mean wind, mph', WIND); key('Snow, cm', SNOW); F(500, 23); text('Isobars every 4 hPa', kx, 1922, '#5a6b82'); }
  F(500, 20); text(`Grouped by where the low crosses 2°W. ${mean ? '1 and 2 January, average of the members on each path that give it' : 'Each map is one typical member'}.`, M, 1958, '#5a6b82');
  text(`Contains data from ${on.map(m => `${m.name} ${m.run.slice(11, 13)}z`).join(', ')}`, M, 1984, '#5a6b82');
  cv.toBlob(b => { const a = el('a', { href: URL.createObjectURL(b), download: `new-year-low-${D.made.slice(0, 16).replace(/[:T]/g, '-')}.png` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2e4); }, 'image/png');
};

// ---------- loading ----------
async function open(name, kind, base) {
  const r = await fetch(base + name, { cache: base === LIVE && kind === 'json' ? 'no-cache' : 'default' }); if (!r.ok) throw new Error(`${r.status} ${name}`);
  return kind === 'json' ? r.json() : new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
async function load() {
  let d = null, base = LIVE;
  const local = new URLSearchParams(location.search).has('local');      // for work on the page: only the copies here
  try { if (local) throw 0; d = await open('latest.json', 'json', LIVE); } catch (e) { if (D) return; base = HERE; d = await open('latest.json', 'json', HERE); }
  if (D && D.made === d.made) return fresh();
  coast ??= await open('coast.json', 'json', HERE);
  const maps = await open(d.scenes, 'gzip', base).catch(() => null);
  D = d; scenes = maps; grids = {}; $('main').hidden = false; $('time').max = D.grid.scene[5] - 1;
  headline(); cards(); regions(); models(); trend(); all();
  $('credit').textContent = 'Contains data from ECMWF (CC BY 4.0), NOAA' + (D.models.some(m => m.id === 'mogreps' && m.run) ? ', the Met Office (© Crown copyright, CC BY-SA 4.0)' : '') + (D.models.some(m => m.id === 'geps' && m.run) ? ', Environment and Climate Change Canada' : '') + (D.models.some(m => m.id === 'icon' && m.run) ? ', Deutscher Wetterdienst (CC BY 4.0)' : '') + '. Changed by HOCO. Coastlines: Natural Earth.';
}
const all = () => { tracks(); draw(); chance(); };
let wait = 0; addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => D && all(), 120); });
document.fonts?.ready.then(() => D && all());
load().catch(() => { $('lead').textContent = 'The forecasts could not be loaded. Try again in a few minutes.'; });
setInterval(() => { if (!document.hidden) load().catch(() => { }); }, 3e5);
document.addEventListener('visibilitychange', () => { if (!document.hidden && D && Date.now() - Date.parse(D.made) > 6e5) load().catch(() => { }); });
