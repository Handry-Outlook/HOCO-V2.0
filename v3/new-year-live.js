// New Year Watch, the live part: where the low is, the radar, and how far off each model is.
// live.json and tracks.json come from scripts/new-year/live.py; the radar pictures come straight from DTN, as on RadarLoop.
import { $, el, view, sheet, land, abroad, shapes, soft, finer, halo, page, ready, keep, clock, day, tip, open, started, LIVE, HERE, INK, SOFT, FONT, M } from './new-year.js?v=10';
import { lens, through, zoomable, whole } from './new-year-zoom.js?v=1';

const NAMES = { ifs: ['ECMWF ENS', 'ECMWF'], aifs: ['ECMWF AIFS', 'AIFS'], mogreps: ['Met Office MOGREPS-G', 'MOGREPS'], gefs: ['NOAA GEFS', 'GEFS'], aigefs: ['NOAA AIGEFS', 'AIGEFS'], icon: ['German ICON-EPS', 'ICON'], geps: ['Canadian GEPS', 'GEPS'] };
const IDS = Object.keys(NAMES);
// the deterministic run of the same centre: name, name on the map
const SINGLE = { ifs: ['ECMWF IFS', 'ECMWF'], aifs: ['ECMWF AIFS Single', 'AIFS'], mogreps: ['Met Office Global', 'Met Office'], gefs: ['NOAA GFS', 'GFS'], aigefs: ['NOAA AIGFS', 'AIGFS'], icon: ['German ICON', 'ICON'], geps: ['Canadian GDPS', 'GDPS'] };
const BOTH = { ifs: 'ECMWF: IFS, ENS', aifs: 'ECMWF AI: AIFS', mogreps: 'Met Office: Global, MOGREPS-G', gefs: 'NOAA: GFS, GEFS', aigefs: 'NOAA AI: AIGFS, AIGEFS', icon: 'Germany: ICON, ICON-EPS', geps: 'Canada: GDPS, GEPS' };
const called = (r) => (r.k === 'det' ? SINGLE : NAMES)[r.id];
// One fixed colour a model, wherever it appears. Every pair is far apart for normal and for colour-blind eyes; the lines have a white edge because gold and lilac are light.
const COL = { ifs: '#0011ff', aifs: '#0088aa', mogreps: '#ee0077', gefs: '#cc8800', aigefs: '#883300', icon: '#8800aa', geps: '#bb77ff' };
const BOX = { sea: [-58, 45, 9, 65], isles: [-19, 47.6, 6, 60.8] }, RAD = [-10.9, 49.6, 2.3, 59.4];
const PLACES = [['Galway', -9.05, 53.27], ['Kerry', -10.2, 52], ['Cork', -8.47, 51.9], ['Dublin', -6.26, 53.35], ['Belfast', -5.93, 54.6], ['Land\'s End', -5.71, 50.07], ['Plymouth', -4.14, 50.37], ['Pembroke', -4.91, 51.67], ['Cardiff', -3.18, 51.48], ['Bristol', -2.59, 51.45], ['Southampton', -1.4, 50.9], ['London', -.12, 51.5], ['Dover', 1.31, 51.13], ['Norwich', 1.3, 52.63], ['Birmingham', -1.9, 52.48], ['Aberystwyth', -4.08, 52.42], ['Liverpool', -2.98, 53.4], ['Leeds', -1.55, 53.8], ['Hull', -.33, 53.75], ['Newcastle', -1.61, 54.98], ['Edinburgh', -3.19, 55.95], ['Glasgow', -4.25, 55.86], ['Aberdeen', -2.1, 57.15], ['Inverness', -4.22, 57.48], ['Stornoway', -6.39, 58.2], ['Lerwick', -1.14, 60.15], ['Brest', -4.49, 48.39], ['Cherbourg', -1.62, 49.64], ['Calais', 1.86, 50.95], ['Amsterdam', 4.9, 52.37]];
let L = null, R = {}, start = 0, hour = null, area = null, asOf = null, kind = 'det', on = '';      // hour: null for now; asOf: the run time compared, null for the usual one; on: the model picked out

// ---------- places and tracks ----------
const rad = Math.PI / 180, median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
/** East and north in km from a to b, both [lon, lat]. */
const from = (a, b) => [(b[0] - a[0]) * Math.cos((a[1] + b[1]) / 2 * rad) * 111.2, (b[1] - a[1]) * 111.2];
const far = (a, b) => Math.hypot(...from(a, b));
const WAYS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const way = ([e, n]) => WAYS[Math.round(((Math.atan2(e, n) / rad + 360) % 360) / 45) % 8];
/** [lon, lat, hPa] at hour h of [[hour, lon, lat, hPa], ...], or null outside it or in a gap of over 12 hours. */
function pos(t, h) {
  for (let i = 1; i < t.length; i++) { const a = t[i - 1], b = t[i]; if (h >= a[0] && h <= b[0] && b[0] - a[0] <= 12) { const f = (h - a[0]) / (b[0] - a[0]); return [1, 2, 3].map(k => a[k] + f * (b[k] - a[k])); } }
  return t.length === 1 && t[0][0] === h ? t[0].slice(1, 4) : null;
}
let drawnBy = [], ref = '';                          // the marks on the forecasters' charts: [hour, lon, lat, issued]; what the table compares with
let real = [];                                           // the low's path: the hours that have it
const nowHour = () => (Date.now() - start) / 36e5;
/** The time the page calls now: the real one, or the last hour of the data when that has not come for a while. */
const present = () => real.length ? Math.min(nowHour(), real.at(-1)[0]) : nowHour();
const checked = () => real.length && L.analysed != null ? L.analysed : null;      // the last hour with an analysis
const at = (h) => new Date(start + h * 36e5), stamp = (h) => `${clock(at(h))}, ${day(at(h))}`, hpa = (p) => Math.round(p) + '\u00a0hPa';
const runHour = (r) => (Date.parse(r) - start) / 36e5, runName = (r) => `${r.slice(11, 13)}z ${day(new Date(r))}`;
function where(p) {
  const [name, d, w] = PLACES.map(q => { const v = from([q[1], q[2]], p); return [q[0], Math.hypot(...v), way(v)]; }).sort((a, b) => a[1] - b[1])[0];
  return d < 25 ? `Close to ${name}` : `${(Math.round(d / 10) * 10).toLocaleString('en-GB')}\u00a0km ${w} of ${name}`;
}
/** How the low moves at hour h, in km an hour: east, north. */
function motion(h) { const a = pos(real, Math.max(real[0][0], h - 3)), z = Math.min(real.at(-1)[0], h + 3), b = pos(real, z), t = z - Math.max(real[0][0], h - 3); return a && b && t >= 2 ? from(a, b).map(v => v / t) : null; }

// ---------- the models ----------
const times = () => [...new Set(IDS.flatMap(i => Object.keys(R[i] || {})))].sort();
/** The run each model had at a run time: the newest one, no more than 12 hours older. */
/** What the table compares: the deterministic runs, or the averages of the ensembles (and those too as long as there are no others). */
const sort = () => kind === 'det' && IDS.some(i => Object.values(R[i] || {}).some(r => r.det?.length > 1)) ? 'det' : 'avg';
function runs(T, k = sort()) {
  const o = []; for (const i of IDS) { const r = Object.keys(R[i] || {}).filter(r => r <= T && Date.parse(T) - Date.parse(r) <= 432e5 && R[i][r][k]?.length > 1).sort().at(-1); if (r) o.push({ id: i, run: r, k, t: R[i][r][k] }); }
  return o;
}
/** Every line of the map: the averages first, the deterministic runs on top. */
const lots = (T) => [...runs(T, 'avg'), ...runs(T, 'det')];
/** The run time shown at first: a day before the last analysis, so that the models had something to forecast; the newest until then. */
function usual() { const T = times(), c = Math.max(...nearUK(), ...drawnBy.map(p => p[0]), checked() ?? -99); if (c === -99) return T.at(-1); const old = T.filter(t => runHour(t) <= c - 24 && runs(t).length > 3); return old.at(-1) || T.find(t => runs(t).length > 3) || T[0]; }
const chosen = () => asOf && times().includes(asOf) ? asOf : usual();
/** The run time of the lines on the map: the newest, unless one was picked; the picture of the comparison shows what it compares. */
let same = false;
const drawn = () => same || (asOf && times().includes(asOf)) ? chosen() : times().at(-1);
const drawnName = () => drawn() === times().at(-1) ? 'Latest run of each model' : `Runs from ${runName(drawn())}`;
/** The hour the tables compare: the one on the map, or the last analysis when that has not come yet. */
/** The hours with an analysis of the Met Office's 2 km model. Out at sea our position is made from the models themselves, so only these and the charts can be used to check them. */
const nearUK = () => real.filter(p => p[4] === 'ukv' && p[5] === 0).map(p => p[0]);
function against() {
  if (charted()) { const H = shownHour(); return drawnBy.reduce((a, b) => Math.abs(b[0] - H) < Math.abs(a[0] - H) ? b : a)[0]; }
  const a = nearUK(); return a.length ? Math.max(a[0], Math.min(a.at(-1), Math.round(hour ?? a.at(-1)))) : null;
}
const charted = () => { const a = nearUK(); return drawnBy.length > 0 && (!a.length || (ref ? ref === 'chart' : hour !== null && hour < a[0])); };
/** Where the low was, for the table: on the forecasters' chart, or by our tracker. */
const truth = (h) => { if (!charted()) return pos(real, h); const q = drawnBy.find(p => p[0] === h); return q ? [q[1], q[2], null] : null; };
/** A model against the low at hour h: km off, east and north; its part along the path in hours and across it in km; hPa. */
function off(t, h, a = truth(h)) {
  const b = pos(t, h); if (!a || !b) return null;
  const v = from(a, b), m = motion(h), s = m && Math.hypot(...m), o = { km: Math.hypot(...v), way: way(v), p: a[2] === null ? null : Math.round(b[2]) - Math.round(a[2]), at: b };
  if (s > 15) { o.hours = (v[0] * m[0] + v[1] * m[1]) / s / s; const x = [-m[1] / s, m[0] / s]; o.side = v[0] * x[0] + v[1] * x[1]; o.sideWay = way(o.side > 0 ? x : x.map(q => -q)); }
  return o;
}
function compare(T, h) {
  const list = runs(T).map(r => ({ ...r, now: runHour(r.run) < h ? off(r.t, h) : null })), H = [];
  // the average over the hours that all of them have: those of the charts, or of the 2 km analyses
  const hours = []; if (charted()) hours.push(...drawnBy.map(p => p[0])); else hours.push(...nearUK());
  for (const x of hours) { const q = list.map(r => runHour(r.run) < x ? off(r.t, x) : null); if (q.length && q.every(Boolean)) H.push(q); }
  list.forEach((r, i) => { r.mean = H.length ? H.reduce((a, q) => a + q[i].km, 0) / H.length : null; }); list.hours = H.length;
  return list.sort((a, b) => (a.mean ?? a.now?.km ?? 1e9) - (b.mean ?? b.now?.km ?? 1e9));
}

// ---------- the map of the low ----------
const formed = () => real.length && pos(real, present()) !== null;
const ZL = lens(() => low(), 8), shownHour = () => hour ?? (formed() ? present() : Math.max(present(), median(runs(drawn()).map(r => r.t[0][0]))));      // before it forms: when most models have it
const inBox = () => area || (real.length && pos(real, present())?.[0] > -17 ? 'isles' : 'sea');
let spots = [];

// ---------- isobars from measurements ----------
const LINES = '#5b6878'; let O = null, isoOn = true; const lines = new Map();      // O: isobars.json
/** The hour of measurements that belongs to a time on the map: the same hour, or for now the newest one of the last 2 hours. */
function sounding(H) { if (!O) return null; const x = O.hours.filter(q => q.h <= H + .6 && q.h > H - 2.1).at(-1); return x && (hour === null || Math.abs(x.h - H) < .6) ? x : null; }
function isobars(q) {
  const k = q.h + ':' + Object.keys(q.p).length + q.error; if (lines.has(k)) return lines.get(k);
  const [lon0, lat0, st, nx, ny] = O.grid, z = soft(Uint8Array.from(atob(q.z), c => c.charCodeAt(0)), nx, ny, 1), G = [lon0, lat0, st / 3, (nx - 1) * 3 + 1, (ny - 1) * 3 + 1];
  const levels = []; for (let p = Math.ceil(q.base / 2) * 2; p < q.base + 63; p += 2) if (p > q.base) levels.push((p - q.base) * 4);
  const o = { edge: ([a, b]) => a <= lon0 + .01 || a >= lon0 + (nx - 1) * st - .01 || b >= lat0 - .01 || b <= lat0 - (ny - 1) * st + .01, sets: shapes(finer(z, nx, ny, 3), G, levels).map(g => ({ p: g.value / 4 + q.base, rings: g.rings })) };
  lines.set(k, o); return o;
}
function drawIso(c, v, q, s, dark) {
  const all = v.k > 17 * s, sets = isobars(q), put = [], at = Object.keys(q.p).map(i => O.places[i]).filter(Boolean); c.save(); c.beginPath();
  for (const [, lo, la] of at) { const x = v.x(lo), y = v.y(la), rx = 1.8 / Math.cos(la * rad) * v.k, r = Math.abs(rx); c.moveTo(x + r, y); c.arc(x, y, r, 0, 7); } c.clip();
  for (const { p, rings } of sets.sets) {
    const major = p % 4 === 0; if (!major && !all) continue; c.beginPath(); 
    for (const r of rings) { let pen = false, since = 60 * s; r.forEach((a, i) => { if (i && !(sets.edge(a) && sets.edge(r[i - 1]))) { const x = v.x(a[0]), y = v.y(a[1]), x0 = v.x(r[i - 1][0]), y0 = v.y(r[i - 1][1]); if (!pen) c.moveTo(x0, y0); c.lineTo(x, y); pen = true; since += Math.hypot(x - x0, y - y0); if (major && since > 150 * s && x > 14 * s && y > 10 * s && x < v.w - 14 * s && y < v.h - 10 * s && at.some(([, lo, la]) => Math.hypot(v.x(lo) - x, v.y(la) - y) < 1.2 / Math.cos(la * rad) * v.k)) { put.push([x, y, p]); since = 0; } } else pen = false; }); }
    if (dark) { c.lineWidth = (major ? 3.6 : 2.4) * s; c.strokeStyle = '#0b142470'; c.stroke(); }
    c.lineWidth = (major ? 1.7 : .9) * s; c.strokeStyle = dark ? (major ? '#ffffff' : '#ffffffb0') : LINES + (major ? 'cc' : '80'); c.stroke();
  }
  c.restore(); return put;
}

// ---------- the satellite ----------
// EUMETSAT's own map server, as on the full map (sat-layer.js), in squares of 512 pixels. It follows the time on the map.
const SATS = {
  clouds: { layer: 'mtg_fd:rgb_geocolour', step: 10, say: 'Clouds as you would see them by day; by night, low cloud is blue and high cloud is white.' },
  air: { layer: 'msg_fes:rgb_airmass', step: 15, say: 'Red and orange: dry air sinking from high up, which can make a low deepen fast. Blue and violet: cold air. Green: warm air. White: thick, high cloud. Colours are less reliable towards the far north and west.' },
};
let sat = 'clouds', satBad = false, satLast = ''; const satNew = {}, sats = new Map(), SMAX = 6, MERC = 20037508.342789;
try { const k = localStorage.getItem('hocoStormSat'); if (k === 'off' || SATS[k]) sat = k; } catch { /* a private window */ }
/** The time of the picture for an hour on the map: the last one before it, or 0 when that hour has none yet. */
function satTime(H) { const S = SATS[sat], n = satNew[sat]; if (!S || !n) return 0; const t = start + H * 36e5; return t > n + 5.4e6 ? 0 : Math.min(n, Math.floor(t / S.step / 6e4) * S.step * 6e4); }
let satOut = 0; const satQueue = [];                      // no more than 6 squares at a time: the server slows down whoever asks for more
const satNext = () => { while (satOut < 6 && satQueue.length) { satOut++; satQueue.pop()(); } };
function satTile(kind, t, z, x, y, tries = 0) {
  const k = `${kind}/${t}/${z}/${x}/${y}`; let q = sats.get(k); if (q) return q; const m = 2 * MERC / 2 ** z, box = [x * m - MERC, MERC - (y + 1) * m, (x + 1) * m - MERC, MERC - y * m].map(a => a.toFixed(1));
  q = { img: new Image(), ok: null }; q.img.crossOrigin = 'anonymous'; const over = () => { if (!q.over) { q.over = 1; satOut--; satNext(); } };
  q.done = new Promise(r => { q.img.onload = () => { q.ok = true; over(); r(true); }; q.img.onerror = () => { q.ok = false; over(); r(false); setTimeout(() => { sats.delete(k); if (tries < 3) satTile(kind, t, z, x, y, tries + 1).done.then(() => soonLow()); }, tries < 3 ? 2500 : 3e4); }; });
  const url = `https://view.eumetsat.int/geoserver/wms?service=WMS&version=1.3.0&request=GetMap&layers=${SATS[kind].layer}&styles=&crs=EPSG:3857&bbox=${box}&width=512&height=512&format=image/jpeg&time=${new Date(t).toISOString()}`;
  satQueue.push(() => { q.img.src = url; setTimeout(over, 8e3); }); satNext(); sats.set(k, q); if (sats.size > 500) for (const o of sats.keys()) { if (sats.size <= 400) break; sats.delete(o); } return q;
}
function satCover(v, sharp) {
  const z = Math.max(2, Math.min(SMAX, Math.round(Math.log2(v.k * sharp * 360 / 512) + .2))), n = 2 ** z, X = (lon) => Math.floor((lon + 180) / 360 * n), Y = (lat) => Math.floor((180 - Math.log(Math.tan(Math.PI / 4 + lat * rad / 2)) / rad) / 360 * n), o = [];
  for (let x = X(Math.max(-80, v.lon(0))); x <= X(Math.min(45, v.lon(v.w))); x++) for (let y = Y(Math.min(76, v.lat(0))); y <= Y(Math.max(25, v.lat(v.h))); y++) o.push([z, x, y]); return o;
}
/** The squares of zoom 3 behind those of a view. */
const coarse = (need) => [...new Set(need.filter(p => p[0] > 3).map(([z, x, y]) => `${x >> z - 3}/${y >> z - 3}`))].map(k => k.split('/').map(Number));
/** Draws the picture of time t; where a square is not here yet, part of a coarser one, or the picture that was shown before. How many squares are here, and how many it needs. */
function drawSat(c, v, t, sharp) {
  const need = satCover(v, sharp), key = `${sat}/${t}`; let have = 0; c.imageSmoothingQuality = 'high';
  const put = (id, [z, x, y]) => { const a = v.x(lonOf(x, z)), b = v.y(latOf(y, z)), W = v.x(lonOf(x + 1, z)) - a + .4, H = v.y(latOf(y + 1, z)) - b + .4; for (let d = 0; d <= z - 2; d++) { const q = sats.get(`${id}/${z - d}/${x >> d}/${y >> d}`); if (q?.ok) { const n = 512 >> d; c.drawImage(q.img, (x & (1 << d) - 1) * n, (y & (1 << d) - 1) * n, n, n, a, b, W, H); return true; } } return false; };
  for (const p of need) { const q = satTile(sat, t, ...p); if (q.ok) have++; else if (q.ok === null) q.done.then(() => soonLow()); if (!put(key, p) && satLast) put(satLast, p); }
  for (const [x, y] of coarse(need)) { const q = satTile(sat, t, 3, x, y); if (q.ok === null) q.done.then(() => soonLow()); }      // asked last, so sent first: they fill in for slow ones
  if (have === need.length) satLast = key; return [have, need.length];
}
let nextLow = 0; const soonLow = () => { nextLow ||= setTimeout(() => { nextLow = 0; low(); }, 60); };
/** The newest picture there is: tried from 15 minutes ago backwards. */
async function latestSat() {
  const k = sat, S = SATS[k]; if (!S || !L) return; const st = S.step * 6e4, t0 = Math.floor((Date.now() - 9e5) / st) * st;
  if (!satNew[k]) for (const i of [1, 2]) satTile(k, t0 - i * st, 3, 3, 2, 9);      // the first time, the next two are asked for as well
  for (let i = 0; i < 9; i++) { const t = t0 - i * st; if (t <= (satNew[k] || 0)) return; if (await satTile(k, t, 3, 3, 2, 9).done) { satNew[k] = t; satBad = false; if (sat === k) { low(); satWords(); } return; } if (sat !== k) return; }
  if (!satNew[k]) { satBad = true; satWords(); }
}
let satState = [1, 1];
function satWords() {
  for (const b of $('satKind').children) b.setAttribute('aria-pressed', b.dataset.s === sat); const S = SATS[sat], t = S && satTime(shownHour()); $('satSay').hidden = !S; if (!S) return;
  $('satSay').textContent = satBad && !satNew[sat] ? 'The satellite pictures cannot be reached at the moment. They are tried again every minute.' : !satNew[sat] ? 'Loading the satellite picture…' : !t ? 'No satellite picture for a time that is still to come.' : `Satellite picture of ${stamp((t - start) / 36e5)}${satState[0] < satState[1] ? ', loading…' : ''}. ${S.say} © EUMETSAT`;
}
for (const b of $('satKind').children) b.onclick = () => { sat = b.dataset.s; satLast = ''; try { localStorage.setItem('hocoStormSat', sat); } catch { /* a private window */ } low(); keys(); latestSat(); };

function drawLow(c, w, h, s, Z = null) {
  const base = view(w, h, BOX[inBox()], true), v = Z ? through(base, Z) : base, H = shownHour(), T = drawn(), list = lots(T), here = real.length ? pos(real, H) : null, taken = [];
  c.save(); c.beginPath(); c.rect(0, 0, w, h); c.clip(); c.fillStyle = '#dfe9f3'; c.fillRect(0, 0, w, h); land(c, v); c.fillStyle = '#fff'; c.fill('evenodd');
  const photo = same ? 0 : satTime(H); if (photo) { satState = drawSat(c, v, photo, Math.min(1.5, c.getTransform().a)); land(c, v); c.lineWidth = 2.4 * s; c.strokeStyle = '#0b142480'; c.stroke(); } c.lineWidth = (photo ? 1.1 : .8) * s; c.strokeStyle = photo ? '#ffe27a' : '#93a5ba'; c.stroke();
  c.lineJoin = c.lineCap = 'round'; spots = [];
  const line = (t, col, wide, dash = []) => { c.beginPath(); t.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](v.x(p[1]), v.y(p[2]))); c.lineWidth = wide * s; c.strokeStyle = col; c.setLineDash(dash.map(d => d * s)); c.stroke(); c.setLineDash([]); };
  const free = (b) => taken.every(t => b[2] < t[0] || b[0] > t[2] || b[3] < t[1] || b[1] > t[3]);
  const seen = isoOn ? sounding(H) : null, tags = seen ? drawIso(c, v, seen, s, !!photo) : [];
  const pick = list.some(r => r.id === on), DOTS = [.1, 5];      // solid: the deterministic run; dotted: the average of the ensemble
  for (const r of list) line(r.t, photo ? '#ffffffe6' : '#ffffffb0', photo ? 4.6 : 4);
  for (const r of list) if (!pick || r.id !== on) line(r.t, COL[r.id] + (pick ? '4d' : ''), r.k === 'avg' ? 2.6 : 2, r.k === 'avg' ? DOTS : []);
  if (pick) for (const r of list) if (r.id === on) { line(r.t, '#fff', 6.5); line(r.t, COL[on], r.k === 'avg' ? 4 : 3.6, r.k === 'avg' ? [.1, 7.5] : []); }
  // the lines answer the pointer too, not only the dots
  for (const r of list) for (let h = r.t[0][0]; h <= r.t.at(-1)[0]; h += .25) { const q = pos(r.t, h); if (q) spots.push([v.x(q[0]), v.y(q[1]), { ...r, p: q, h }]); }
  if (real.length) { const c0 = checked() ?? -99, a = real.filter(p => p[0] <= c0), b = real.filter(p => p[0] >= c0 && p[0] <= Math.max(c0, Math.ceil(present()))); if (photo) { if (b.length > 1) line(b, '#fff', 6); if (a.length > 1) line(a, '#fff', 6.4); } if (b.length > 1) line(b, INK, 3, [2, 6]); if (a.length > 1) line(a, INK, 3.4); for (const p of a) if (p[0] % 6 === 0) { c.beginPath(); c.arc(v.x(p[1]), v.y(p[2]), 3.4 * s, 0, 7); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 2 * s; c.strokeStyle = INK; c.stroke(); } }
  // the low itself first, so that its number is never hidden
  const K = sort(), all = list.map(r => ({ ...r, p: pos(r.t, H) })).filter(r => r.p), minor = all.filter(r => r.k !== K && all.some(q => q.id === r.id && q.k === K));
  const marks = all.filter(r => !minor.includes(r)).sort((a, b) => (b.id === on) - (a.id === on)), dot = (p, r) => [v.x(p[0]) - r * s, v.y(p[1]) - r * s, v.x(p[0]) + r * s, v.y(p[1]) + r * s];
  if (here) taken.push(dot(here, 9)); for (const m of marks) taken.push(dot(m.p, 4));
  if (here && pick) { const q = marks.find(m => m.id === on); if (q) { c.beginPath(); c.moveTo(v.x(here[0]), v.y(here[1])); c.lineTo(v.x(q.p[0]), v.y(q.p[1])); c.lineWidth = 2 * s; c.strokeStyle = COL[on]; c.setLineDash([5 * s, 4 * s]); c.stroke(); c.setLineDash([]); } }
  for (const m of minor) { c.beginPath(); c.arc(v.x(m.p[0]), v.y(m.p[1]), 2.6 * s, 0, 7); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 1.6 * s; c.strokeStyle = COL[m.id] + (pick && m.id !== on ? '66' : ''); c.stroke(); spots.push([v.x(m.p[0]), v.y(m.p[1]), m]); }
  for (const m of marks.slice().reverse()) { c.beginPath(); c.arc(v.x(m.p[0]), v.y(m.p[1]), (m.id === on ? 5.2 : 3.6) * s, 0, 7); c.fillStyle = COL[m.id]; c.fill(); c.lineWidth = 1.3 * s; c.strokeStyle = '#fff'; c.stroke(); spots.push([v.x(m.p[0]), v.y(m.p[1]), m]); }
  for (const p of drawnBy) if (p[0] <= Math.max(H, present())) {      // the forecasters' charts
    const x = v.x(p[1]), y = v.y(p[2]), r = (Math.abs(p[0] - H) < .6 ? 7 : 5.4) * s; c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.lineWidth = 3.4 * s; c.strokeStyle = INK; c.stroke(); c.fillStyle = '#ffe27a'; c.fill(); spots.push([x, y, null, null, null, null, p]);
  }
  if (here) {
    const x = v.x(here[0]), y = v.y(here[1]); c.beginPath(); c.arc(x, y, 7.5 * s, 0, 7); c.fillStyle = INK; c.fill(); c.lineWidth = 1.8 * s; c.strokeStyle = '#fff'; c.stroke(); c.fillStyle = '#fff'; c.font = `900 ${9.5 * s}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('L', x, y + .5 * s); spots.push([x, y, null, here]);
  }
  c.font = `800 ${11 * s}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const [x, y, p] of tags) { const b = [x - 15 * s, y - 8 * s, x + 15 * s, y + 8 * s]; if (free(b)) { taken.push([b[0] - 24 * s, b[1] - 14 * s, b[2] + 24 * s, b[3] + 14 * s]); halo(c, String(p), x, y, LINES, '#fff', 4 * s); } }
  // measured pressure, once there is room for it
  if (seen && v.k > 38 * s) for (const [i, p] of Object.entries(seen.p)) { const [name, lo, la] = O.places[i] || []; if (!name) continue; const x = v.x(lo), y = v.y(la); if (x < 0 || y < 0 || x > w || y > h) continue; const b = [x - 14 * s, y - 8 * s, x + 14 * s, y + 8 * s]; if (!free(b)) continue; taken.push(b); c.font = `600 ${11 * s}px ${FONT}`; c.textAlign = 'center'; halo(c, String(Math.round(p)), x, y, '#33475f', '#fff', 3 * s); spots.push([x, y, null, null, name, p]); }
  c.restore();
}
function low() { const [c, w, h] = sheet($('lowMap')); if (L && w) drawLow(c, w, h, w < 420 ? .9 : 1, ZL); satWords(); }
zoomable($('lowMap'), ZL);
$('lowMap').addEventListener('pointermove', (e) => {
  const r = $('lowMap').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, b = spots.map(s => [Math.hypot(s[0] - x, s[1] - y) + (s[2]?.h != null ? 6 : 0), s]).sort((a, b) => a[0] - b[0])[0]; if (!b || b[0] > 18) return void ($('lowTip').hidden = true);
  const [, , m, here, name, p, chart] = b[1], T = $('lowTip'), H = m?.h ?? shownHour();
  if (chart) { const q = pos(real, chart[0]); return tip(T, x, y, r, el('b', { textContent: 'On the forecasters\u2019 chart (DWD)' }), `${stamp(chart[0])}${q ? `: ${apart(q, chart)}` : ''}`); }
  if (name) return tip(T, x, y, r, el('b', { textContent: name }), `${Math.round(p)} hPa measured`);
  if (here) return tip(T, x, y, r, el('b', { textContent: `Storm Eric, ${hpa(here[2])}` }), `${where(here)} at ${stamp(H)}`);
  const o = real.length && H <= Math.ceil(present()) ? off(m.t, H, pos(real, H)) : null; tip(T, x, y, r, el('b', {}, swatch(m.id), called(m)[0] + (m.k === 'avg' ? ', average' : '')), `${stamp(H)}, run ${runName(m.run)}: ${hpa(m.p[2])}${o ? `, ${Math.round(o.km)} km ${o.way} of the low` : ''}`);
});
$('lowMap').addEventListener('pointerleave', () => { $('lowTip').hidden = true; });

// ---------- words ----------
/** The mark on a chart against our own position. */
const apart = (q, p) => { const k = far(q, [p[1], p[2]]); return k < 15 ? 'in the same place as our tracker' : `${Math.round(k / 5) * 5} km ${way(from(q, [p[1], p[2]]))} of our tracker`; };
function words() {
  const facts = [], put = (a, b, c = '') => facts.push(el('div', {}, el('dt', { textContent: a }), el('dd', {}, b, el('small', { textContent: c })))), h = present(), p = real.length ? pos(real, h) : null, late = nowHour() - h > 1.5;
  if (!p) {
    const N = runs(times().at(-1)), first = N.map(r => r.t[0]), reach = N.map(r => { for (let x = r.t[0][0]; x <= r.t.at(-1)[0]; x += .5) if (pos(r.t, x)?.[0] >= -10) return x; return null; }).filter(x => x !== null);
    $('liveSay').textContent = `Storm Eric has not formed yet. ${real.length && real[0][0] > h ? `It should appear about ${stamp(real[0][0])}, far out in the Atlantic. ` : ''}${first.length ? `The models have it in the middle of the Atlantic by ${stamp(median(first.map(q => q[0])))}` : ''}${reach.length ? `, and at the west coast of Ireland about ${stamp(median(reach))}` : ''}. Tracking starts by itself when the low appears. Until then, the map shows where the models expect it.`;
  } else {
    const m = motion(h), sp = m && Math.hypot(...m) / 1.609, b = pos(real, h - 3), d = b && Math.round(p[2]) - Math.round(b[2]), sea = real.findLast(q => q[0] <= h && q[4] === 'five'), near = L.measured.filter(q => far([q[1], q[2]], p) < 300 && Math.abs(q[4] / 60 - h) < 2.5).sort((a, b) => a[3] - b[3])[0], c = checked();
    $('liveSay').textContent = `${where(p)}${late ? '' : ' now'}. ${sea && sea === real.findLast(q => q[0] <= h) ? `That is the middle of where ${sea[8]} models have it, by their newest runs. Near the UK, the Met Office\u2019s 2 km model takes over.` : `The last analysis is from ${c == null ? 'before the low formed' : stamp(c)}; after that it is a forecast of a few hours.`}`;
    put(late ? `Position at ${stamp(h)}` : 'Position now', where(p), `Estimate for ${stamp(h)}`);
    put('Pressure in the middle', hpa(p[2]), d == null ? '' : d ? `${Math.abs(d)} hPa ${d < 0 ? 'deeper' : 'weaker'} than 3 hours ago` : 'The same as 3 hours ago');
    const dir = way(m)[0].toUpperCase() + way(m).slice(1);
    if (sp > 75) put('Moving', dir, 'Too early for a speed: its middle still jumps while it forms'); else put('Moving', sp > 5 ? `${dir} at ${Math.round(sp / 5) * 5} mph` : 'Hardly moving', '');
    if (sea && sea === real.findLast(q => q[0] <= h)) put('The models agree', `To within ${Math.max(10, Math.round(sea[6] / 10) * 10)} km`, `The furthest of the ${sea[8]} from the middle`);
    const C = drawnBy.at(-1), at0 = C && h - C[0] < 14 && pos(real, C[0]); if (at0) { const t = apart(at0, C); put('On the forecasters\u2019 chart', t[0].toUpperCase() + t.slice(1), `Deutscher Wetterdienst, ${stamp(C[0])}`); }
    const q = O?.hours.filter(q => q.h <= h + .1 && q.h > h - 2.1).at(-1), w = q?.low && pos(real, q.h);
    if (w) put('Middle by measurements alone', hpa(q.low[2]), `${far(w, q.low) < 15 ? 'In the same place' : `${Math.round(far(w, q.low) / 5) * 5} km ${way(from(w, q.low))} of the tracked position`}, ${clock(at(q.h))}`);
    else put('Lowest pressure measured nearby', near ? hpa(near[3]) : 'None yet', near ? `${near[0]}, ${clock(at(near[4] / 60))}` : 'No airport or buoy within 300 km lately');
  }
  $('liveFacts').replaceChildren(...facts);
}
const signed = (v, a, b) => v ? `${v} ${a}` : b;
function table() {
  const T = chosen(), all = times(), h = against(), list = h == null ? [] : compare(T, h), top = Math.max(1, ...list.map(r => r.now?.km || 0)), th = (t, s) => { const x = el('th', { textContent: t }); x.scope = s; return x; };
  $('offWhen').replaceChildren(...all.slice().reverse().map(t => { const o = el('option', { value: t, textContent: `Runs from ${runName(t)}` }); o.selected = t === T; return o; }));
  const i = all.indexOf(T); $('offOlder').disabled = i <= 0; $('offNewer').disabled = i >= all.length - 1;
  $('offRef').hidden = !drawnBy.length || !nearUK().length; for (const x of $('offRef').children) x.setAttribute('aria-pressed', (x.dataset.r === 'chart') === charted()); $('offTable').hidden = $('saveOff').hidden = $('offKind').hidden = h == null || !list.length;
  if (h == null) { $('offGrid').hidden = true; $('offSay').textContent = 'There is nothing to compare yet. The models are checked against the forecasters\u2019 charts, and against the Met Office\u2019s 2 km model once the low is near the UK. You can already choose which runs the map shows.'; return; }
  const best = list.filter(r => r.now).sort((a, b) => a.now.km - b.now.km)[0];
  $('offSay').textContent = `${charted() ? `At ${stamp(h)}, forecasters at Deutscher Wetterdienst marked the low ${where(truth(h)).replace(/^C/, 'c')}. The page reads that off their chart, to about 30 km; a chart has no exact pressure.` : `At ${stamp(h)}, the Met Office\u2019s 2 km model had the low at ${hpa(pos(real, h)[2])}, ${where(pos(real, h)).replace(/^C/, 'c')}.`} ${best ? `The closest ${best.k === 'det' ? 'was' : 'average was'} ${called(best)[0]}, ${Math.round(best.now.km)} km off.` : kind === 'avg' ? 'The averages have no position for that hour yet: they start at 06:00 on 31 December, once most members have the low.' : 'These runs have no position for that hour.'}${asOf ? '' : ' These are runs from about a day before, so that they had something to forecast; the map shows the newest ones.'} Move the time under the low's map to compare another hour. Choose a model to pick it out on the map.${list.hours ? ` The average so far is over ${charted() ? 'the charts' : 'the hours'} that all of these runs have (${list.hours} so far).` : ''}${charted() ? ' There is a chart every 6 hours, so this is the closest one to the hour on the map.' : hour !== null && hour > h ? ' The hour on the map has no analysis yet, so this is the last one that has.' : ''}`;
  $('offTable').replaceChildren(el('thead', {}, el('tr', {}, ...['Model', 'Run', `Off at ${clock(at(h))}`, 'Direction', 'Timing', 'Side of the path', ...(charted() ? [] : ['Pressure']), 'Average so far'].map(t => th(t, 'col')))), el('tbody', {}, ...list.map(r => {
    const o = r.now, b = el('button', { type: 'button', textContent: called(r)[0] }), head = th('', 'row'), bar = el('i'), tr = el('tr'); b.prepend(swatch(r.id)); bar.style.background = COL[r.id]; head.append(b); b.setAttribute('aria-pressed', r.id === on); if (r.id === on) tr.dataset.on = '1';
    tr.onclick = () => { choose(r.id); [...$('offTable').querySelectorAll('button')].find(x => x.textContent === called(r)[0])?.focus({ preventScroll: true }); };
    const t = (x) => el('td', { textContent: x }); if (o) bar.style.width = 74 * o.km / top + 'px'; const hrs = o?.hours == null ? 0 : Math.round(Math.abs(o.hours) * 2) / 2, side = o?.side == null ? 0 : Math.round(Math.abs(o.side) / 5) * 5;
    tr.append(head, t(runName(r.run)), ...(o ? [el('td', {}, el('div', { className: 'km' }, bar, `${Math.round(o.km)} km`)), t(o.km < 15 ? 'On the spot' : `Too far ${o.way}`), t(o.hours == null ? '–' : hrs ? `${hrs} h ${o.hours > 0 ? 'too fast' : 'too slow'}` : 'On time'), t(o.side == null ? '–' : side >= 15 ? `${side} km too far ${o.sideWay}` : 'On the path'), ...(charted() ? [] : [t(signed(Math.abs(o.p), `hPa too ${o.p > 0 ? 'weak' : 'deep'}`, 'About right'))])] : (charted() ? [0, 0, 0, 0] : [0, 0, 0, 0, 0]).map(() => t('–'))), t(r.mean == null ? '–' : `${Math.round(r.mean)} km`));
    return tr;
  })));
  grid(h, th);
}
const SHADE = [[0, '#e4eef8', INK], [50, '#bcd3eb', INK], [100, '#8cb2da', INK], [200, '#4d84bd', '#fff'], [400, '#1f5288', '#fff']];
const shade = (km) => SHADE.findLast(s => km >= s[0]);
/** Every run of every model against the same hour. */
function grid(h, th) {
  const T = times().filter(t => runHour(t) < h), has = IDS.filter(i => T.some(t => R[i]?.[t]?.[sort()]?.length > 1)); $('offGrid').hidden = !has.length;
  $('offGridSay').textContent = `Km off at ${stamp(h)}, by run. From left to right, the runs get newer and closer to that hour. A dash means the model has no run at that time here, or no low at that hour.`;
  $('offRuns').replaceChildren(el('thead', {}, el('tr', {}, th('Model', 'col'), ...T.map((t, k) => { const x = th('', 'col'); x.append(t.slice(11, 13) + 'z', el('br'), k && T[k - 1].slice(0, 10) === t.slice(0, 10) ? '\u00a0' : day(new Date(t))); return x; }))),
    el('tbody', {}, ...has.map(i => el('tr', {}, el('th', { scope: 'row' }, swatch(i), called({ id: i, k: sort() })[0]), ...T.map(t => { const q = R[i][t]?.[sort()], o = q && off(q, h), d = el('td', { textContent: o ? Math.round(o.km) : '–' }); if (o) { const [, a, b] = shade(o.km); d.style.background = a; d.style.color = b; } return d; })))));
  $('offRuns').parentNode.scrollLeft = 1e5;
}
const swatch = (id) => { const i = el('i', { className: 'mc' }); i.style.background = COL[id]; return i; };
const shownIds = () => IDS.filter(i => lots(drawn()).some(r => r.id === i));
function choose(id) { on = on === id ? '' : id; low(); table(); keys(); }
function keys() {
  $('lowModels').replaceChildren(el('span', { textContent: `${drawnName()}:` }), ...shownIds().map(id => { const r = { id }, b = el('button', { type: 'button', title: `Pick out ${BOTH[id]}` }, swatch(id), BOTH[id]); b.setAttribute('aria-pressed', r.id === on); b.onclick = () => { choose(r.id); [...$('lowModels').querySelectorAll('button')].find(x => x.textContent === BOTH[id])?.focus({ preventScroll: true }); }; return b; }));
  const it = (col, t, dash) => { const i = el('i'); i.style.background = dash ? `repeating-linear-gradient(90deg,${col} 0 4px,transparent 4px 8px)` : col; return el('span', {}, i, t); };
  const dots = `radial-gradient(circle,${INK} 1.5px,transparent 1.9px) 0 50%/6px 100%`, avg = it(INK, 'Average of the ensemble'), one = it(INK, 'Deterministic run'); avg.firstChild.style.background = dots; avg.firstChild.className = 'dot'; one.firstChild.style.height = '2px';
  const round = (fill, t) => { const x = it(INK, t); x.firstChild.className = 'spot'; x.firstChild.style.background = fill; return x; };
  $('lowKey').replaceChildren(...(lots(drawn()).some(r => r.k === 'det') ? [one] : []), avg, round(INK, 'Where a run has the low at this time'), round('#fff', 'The same, for an average'), ...(real.length ? [(() => { const x = el('span', {}, el('b', { className: 'low', textContent: 'L' }), 'The low itself'); return x; })(), it(INK, 'The low so far'), it(INK, 'Estimated since the last analysis', true)] : []), ...(drawnBy.length ? [(() => { const x = it(INK, 'On the forecasters\u2019 chart (DWD), every 6 hours'); x.firstChild.className = 'chartmark'; x.firstChild.style.background = ''; return x; })()] : []), ...(isoOn && O?.hours.length ? [it(LINES, `Isobars from measurements, hPa${SATS[sat] ? ' (white on the satellite)' : ''}`)] : []));
}
/** The picker of runs next to the satellite: the newest ones, or those from an earlier run time. The comparison below follows it. */
function runPick() {
  const T = times(), now = drawn(), i = T.indexOf(now), S = $('lowRun'), key = T.join(); $('lowRunOlder').disabled = i <= 0; $('lowRunNewer').disabled = i >= T.length - 1;
  if (S.dataset.key !== key) { S.dataset.key = key; S.replaceChildren(...T.slice().reverse().map((t, k) => el('option', { value: t, textContent: k ? `Runs from ${runName(t)}` : 'Latest runs' }))); }
  S.value = now;
}
function clockLow() {
  runPick();
  const a = real.length ? real[0][0] : Math.min(...lots(drawn()).map(r => r.t[0][0])), z = Math.max(...lots(drawn()).map(r => r.t.at(-1)[0]), Math.ceil(present())), H = shownHour(); $('lowTime').min = Math.min(Math.floor(a), Math.floor(present())); $('lowTime').max = z; $('lowTime').value = Math.round(H);
  $('lowOut').textContent = stamp(H); $('lowTime').setAttribute('aria-valuetext', stamp(H)); const q = sounding(H); $('lowNow').hidden = !formed() && !O?.hours.length; $('lowNow').setAttribute('aria-pressed', formed() ? hour === null : hour !== null && Math.abs(hour - present()) < 1);
  $('isoOn').hidden = !O?.hours.length; $('isoOn').setAttribute('aria-pressed', isoOn); $('isoSay').hidden = !O?.hours.length || !isoOn;
  $('isoSay').textContent = q ? `Isobars: ${Object.keys(q.p).length} measurements at ${stamp(q.h)}, every 2 hPa close up. At a place left out, they are usually ${q.error.toFixed(1)} hPa off.` : 'No measurements for this hour, so no isobars.'; $('lowBack').disabled = H <= +$('lowTime').min; $('lowOn').disabled = H >= +$('lowTime').max;
  const c = checked(), here = real.length && pos(real, H); $('lowSay').textContent = here ? `${stamp(H)}: ${hpa(here[2])}, ${c != null && H <= c ? 'up to the last analyses' : 'estimated'}` : real.length ? `${stamp(H)}: ${H > present() ? 'still to come, only the models' : 'not formed yet, only the models'}` : `${stamp(H)}: not formed yet, only the models`;
  $('lowMap').ariaLabel = `Map of the low and the models at ${$('lowSay').textContent}`; for (const b of $('lowArea').children) b.setAttribute('aria-pressed', b.dataset.a === inBox());
}
function all() { words(); clockLow(); low(); table(); keys(); }
const go = (h) => { hour = h; clockLow(); low(); table(); };
$('lowTime').oninput = (e) => go(+e.target.value); $('lowNow').onclick = () => go(formed() ? null : Math.floor(present()));
$('isoOn').onclick = () => { isoOn = !isoOn; clockLow(); low(); keys(); };
$('lowBack').onclick = () => go(Math.max(+$('lowTime').min, Math.ceil(shownHour()) - 1)); $('lowOn').onclick = () => go(Math.min(+$('lowTime').max, Math.floor(shownHour()) + 1));
for (const b of $('lowArea').children) b.onclick = () => { area = b.dataset.a; whole(ZL); clockLow(); low(); };
for (const b of $('offKind').children) b.onclick = () => { kind = b.dataset.k; for (const x of $('offKind').children) x.setAttribute('aria-pressed', x === b); all(); };
for (const b of $('offRef').children) b.onclick = () => { ref = b.dataset.r; table(); };
const pickRun = (t) => { asOf = t; clockLow(); low(); table(); keys(); }, stepRun = (d) => { const T = times(); pickRun(T[Math.max(0, Math.min(T.length - 1, T.indexOf(chosen()) + d))]); };
const pickLow = (t) => pickRun(t === times().at(-1) ? null : t), stepLow = (d) => { const T = times(); pickLow(T[Math.max(0, Math.min(T.length - 1, T.indexOf(drawn()) + d))]); };
$('lowRun').onchange = (e) => pickLow(e.target.value); $('lowRunOlder').onclick = () => stepLow(-1); $('lowRunNewer').onclick = () => stepLow(1);
$('offWhen').onchange = (e) => pickRun(e.target.value); $('offOlder').onclick = () => stepRun(-1); $('offNewer').onclick = () => stepRun(1);

// ---------- the radar ----------
const FIVE = 3e5, url = (t, z, x, y) => { const i = new Date(t).toISOString().slice(0, 19) + 'Z'; return `https://tiles.meteoguard.dtn.com/tiles/radar-precip-type-uk-contours/${i}/${i}/${z}/${x}/${y}.png`; };
const STEP = { 3: 1, 6: 2, 12: 4, 24: 6 };              // frames of 5 minutes between two steps
const KEY = [['Rain', ['#86cb6b', '#66b348', '#327130', '#295825', '#ebda43', '#f58e1f', '#e12620']], ['Sleet or a mix', ['#ccc4df', '#a495c3', '#765da0', '#563587']], ['Snow', ['#a6dbe4', '#53b1c7', '#1981a3', '#064866']]];
let newest = 0, back = 0, span = 3, timer = 0, busy = 0; const tiles = new Map();      // back: how many steps before the newest one
const frames = () => span * 12 / STEP[span], shown = () => newest - back * STEP[span] * FIVE;
function tile(t, z, x, y) {
  const k = `${t}/${z}/${x}/${y}`; let q = tiles.get(k); if (q) return q;
  q = { img: new Image(), ok: null }; q.img.crossOrigin = 'anonymous'; q.done = new Promise(r => { q.img.onload = () => { q.ok = true; r(true); }; q.img.onerror = () => { q.ok = false; setTimeout(() => tiles.delete(k), 45e3); r(false); }; }); q.img.src = url(t, z, x, y); tiles.set(k, q);
  if (tiles.size > 1500) for (const o of tiles.keys()) { if (tiles.size <= 1200) break; tiles.delete(o); }
  return q;
}
const lonOf = (x, z) => x / 2 ** z * 360 - 180, latOf = (y, z) => (2 * Math.atan(Math.exp((180 - 360 * y / 2 ** z) * rad)) - Math.PI / 2) / rad;
/** The tiles a view needs. */
function cover(v, sharp) {
  const z = Math.max(4, Math.min(9, Math.round(Math.log2(v.k * sharp * 360 / 256)))), n = 2 ** z, X = (lon) => Math.floor((lon + 180) / 360 * n), Y = (lat) => Math.floor((180 - Math.log(Math.tan(Math.PI / 4 + lat * rad / 2)) / rad) / 360 * n), o = [];
  for (let x = X(Math.max(-14, v.lon(0))); x <= X(Math.min(6, v.lon(v.w))); x++) for (let y = Y(Math.min(62.5, v.lat(0))); y <= Y(Math.max(48, v.lat(v.h))); y++) o.push([z, x, y]);
  return o;
}
/** How many points of the picture there are for one of the page: a sharp screen needs more detail. */
const dense = () => navigator.connection?.saveData ? 1 : Math.min(2.5, devicePixelRatio || 1) * 1.4, lighter = () => Math.min(1.6, dense());
let calm = true, calmer = 0;                             // nothing is moving: time for the sharp tiles. While playing, dragging or zooming the lighter ones do
const hurry = () => { calm = false; clearTimeout(calmer); calmer = setTimeout(() => { calmer = 0; if (timer) return; calm = true; radar(); }, 220); };
const ZR = lens(() => { hurry(); radar(); }, 14), radView = (w, h, Z) => { const v = view(w, h, RAD, true); return Z ? through(v, Z) : v; };
let fine = null;                                         // the sharp coastline
const EDGE = [-10.62, 49.62, 2.45, 60.85], rim = (a, b) => a > EDGE[2] || b < EDGE[1];      // where the sharp coastline ends; the coarser one takes over outside it
/** Land white, coast dark: first the fill, later the line. */
function ashore(c, v, w, h, line) {
  const go = () => { if (line) c.stroke(); else c.fill('evenodd'); }; if (!fine) { land(c, v); return go(); }
  c.save(); c.beginPath(); c.rect(0, 0, w, h); const x = v.x(EDGE[0] - 3), y = v.y(EDGE[3] + 3); c.rect(x, y, v.x(EDGE[2]) - x, v.y(EDGE[1]) - y); c.clip('evenodd'); abroad(c, v); go(); c.restore();
  if (!line) { shore(c, v); return go(); }
  c.beginPath(); for (const r of fine.rings) for (let j = 2, on = false; j < r.length; j += 2) { if (rim(r[j], r[j + 1]) && rim(r[j - 2], r[j - 1])) { on = false; continue; } if (!on) c.moveTo(v.x(r[j - 2]), v.y(r[j - 1])); c.lineTo(v.x(r[j]), v.y(r[j + 1])); on = true; } go();
}
const shore = (c, v) => { c.beginPath(); for (const r of fine.rings) { for (let j = 0; j < r.length; j += 2) c[j ? 'lineTo' : 'moveTo'](v.x(r[j]), v.y(r[j + 1])); c.closePath(); } };
function drawRadar(c, w, h, s, Z, sharp, t, rush = false) {
  const v = radView(w, h, Z), need = cover(v, sharp), got = ([z, x, y]) => tiles.get(`${t}/${z}/${x}/${y}`), ask = (p) => { const q = tile(t, ...p); if (q.ok === null) q.done.then((ok) => { if (ok && t === shown()) soon(); }); return q; }, all = need.every(p => got(p)?.ok), light = all ? [] : cover(v, Math.min(sharp, lighter()));
  for (const p of light) ask(p); if (!rush) for (const p of need) ask(p);      // the light ones first: something to see while the sharp ones come
  c.save(); c.beginPath(); c.rect(0, 0, w, h); c.clip(); c.fillStyle = '#dfe6ec'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; ashore(c, v, w, h, false);
  c.imageSmoothingQuality = 'high';
  for (const [z, x, y] of need) for (let d = 0; d < 5; d++) { const q = got([z - d, x >> d, y >> d]); if (!q?.ok) continue; const n = q.img.naturalWidth / 2 ** d, a = v.x(lonOf(x, z)), b = v.y(latOf(y, z)); c.drawImage(q.img, (x & (1 << d) - 1) * n, (y & (1 << d) - 1) * n, n, n, a, b, v.x(lonOf(x + 1, z)) - a + .4, v.y(latOf(y + 1, z)) - b + .4); break; }
  const count = rush && !all ? light : need, have = count.filter(p => got(p)?.ok).length;
  c.lineWidth = s; c.strokeStyle = '#46566b'; ashore(c, v, w, h, true);
  c.font = `600 ${11.5 * s}px ${FONT}`; c.textAlign = 'left'; c.textBaseline = 'middle'; const put = [];
  for (const [n, lo, la] of ORDER) { const x = v.x(lo), y = v.y(la), b = [x - 6, y - 9 * s, x + 8 * s + c.measureText(n).width, y + 9 * s]; if (b[0] < 0 || b[2] > w || b[1] < 0 || b[3] > h || put.some(q => b[0] < q[2] + 14 && b[2] + 14 > q[0] && b[1] < q[3] + 10 && b[3] + 10 > q[1])) continue; put.push(b); c.beginPath(); c.arc(x, y, 2.4 * s, 0, 7); c.fillStyle = INK; c.fill(); halo(c, n, x + 6 * s, y, INK, '#ffffffd9', 3 * s); }
  const p = L && real.length ? pos(real, (t - start) / 36e5) : null; if (p) { const x = v.x(p[0]), y = v.y(p[1]); if (x > -20 && y > -20 && x < w + 20 && y < h + 20) { c.beginPath(); c.arc(x, y, 12 * s, 0, 7); c.fillStyle = INK; c.fill(); c.lineWidth = 2.5 * s; c.strokeStyle = '#fff'; c.stroke(); c.fillStyle = '#fff'; c.font = `900 ${14 * s}px ${FONT}`; c.textAlign = 'center'; c.fillText('L', x, y + .5 * s); } }
  c.restore(); return [have, count.length];
}
const ORDER = ['London', 'Glasgow', 'Dublin', 'Cardiff', 'Birmingham', 'Leeds', 'Inverness', 'Belfast', 'Plymouth', 'Norwich', 'Newcastle', 'Aberdeen', 'Cork', 'Bristol', 'Galway', 'Southampton', 'Liverpool', 'Aberystwyth', 'Stornoway', 'Edinburgh', 'Hull', 'Dover', 'Pembroke'].map(n => PLACES.find(p => p[0] === n));
let next = 0; const soon = () => { next ||= setTimeout(() => { next = 0; radar(); }, 60); };      // one drawing for tiles that come close together
function radar() {
  const cv = $('radMap'), [c, w, h] = sheet(cv); if (!w || !newest) return; const t = shown(), [have, need] = drawRadar(c, w, h, w < 420 ? .9 : 1, ZR, dense(), t, !calm || !!timer);
  $('radOut').textContent = stamp((t - start) / 36e5); $('radTime').max = frames(); $('radTime').value = frames() - back; $('radTime').setAttribute('aria-valuetext', $('radOut').textContent); $('radNow').setAttribute('aria-pressed', back === 0);
  const old = Math.round((Date.now() - t) / 6e4); $('radSay').textContent = have < need ? 'Loading…' : back ? 'Earlier picture' : `Newest picture, ${old} minutes old`;
}
zoomable($('radMap'), ZR);
/** The newest time that DTN has: tried from 5 minutes ago backwards. */
async function latest() {
  const t0 = Math.floor(Date.now() / FIVE) * FIVE;
  for (let k = 1; k <= 12; k++) { const t = t0 - k * FIVE; if (t <= newest) return; if (await tile(t, 6, 31, 20).done) { const moved = newest; newest = t; if (back && moved) back = Math.min(frames(), back + Math.round((t - moved) / FIVE / STEP[span])); radar(); return; } }
  if (!newest) $('radSay').textContent = 'The radar cannot be reached at the moment. It is tried again every minute.';
}
const halt = () => { busy++; clearTimeout(timer); timer = 0; if (!calmer) calm = true; $('radPlay').ariaLabel = 'Play'; $('radPlay').querySelector('path').setAttribute('d', 'M2 1l11 6-11 6z'); };
const load1 = (k) => { const r = $('radMap').getBoundingClientRect(); return Promise.all(cover(radView(r.width, r.height, ZR), lighter()).map(a => tile(newest - k * STEP[span] * FIVE, ...a).done)); };
$('radPlay').onclick = async () => {
  if (timer) { halt(); calm = true; return radar(); } if (!newest) return; const me = ++busy; timer = -1; $('radPlay').ariaLabel = 'Pause'; $('radPlay').querySelector('path').setAttribute('d', 'M2 1h3.5v12H2zM8.5 1H12v12H8.5z');
  if (!back) back = frames();
  while (me === busy) {
    await Promise.race([load1(back), new Promise(r => setTimeout(r, 4000))]); if (me !== busy) return; radar(); for (const k of [1, 2, 3, 4]) if (back - k >= 0) load1(back - k);      // the next ones are fetched ahead
    await new Promise(r => { timer = setTimeout(r, back ? (matchMedia('(prefers-reduced-motion: reduce)').matches ? 900 : 260) : 1400); }); if (me !== busy) return; if (!document.hidden) back = back ? back - 1 : frames();
  }
};
$('radTime').oninput = (e) => { halt(); hurry(); back = frames() - e.target.value; radar(); }; $('radNow').onclick = () => { halt(); calm = true; back = 0; radar(); };
for (const b of $('radSpan').children) b.onclick = () => { halt(); span = +b.dataset.h; back = 0; for (const x of $('radSpan').children) x.setAttribute('aria-pressed', x === b); radar(); };
$('radKey').replaceChildren(...KEY.map(([n, cols]) => el('div', {}, el('span', {}, ...cols.map(c => { const i = el('i'); i.style.background = c; return i; })), `${n}: light to heavy`)));

// ---------- pictures ----------
const foot = (P, W, H, a, b) => { P.fit(500, 19.5, a, W - 2 * M); P.text(a, M, H - 56, SOFT); P.fit(500, 19.5, b, W - 2 * M); P.text(b, M, H - 26, SOFT); };
/** How the tracker works, in a few lines on a picture, from height y down; short leaves out what only the map of the low needs. */
function how({ c, F, text, fit }, W, y, short = false) {
  const last = checked(), mark = (x, y) => { c.beginPath(); c.moveTo(x, y - 11); c.lineTo(x + 11, y); c.lineTo(x, y + 11); c.lineTo(x - 11, y); c.closePath(); c.lineWidth = 5; c.strokeStyle = INK; c.stroke(); c.fillStyle = '#ffe27a'; c.fill(); };
  F(800, 25); text('How the tracker works', M, y, INK);
  const L = [['line', `Dark line${last == null ? '' : `, up to ${stamp(last)}`}: the middle of five models (ECMWF IFS and AIFS, ICON, Met Office, GDPS). Near the UK: the Met Office 2 km model.`],
    ['dash', 'L: the low. Dotted: an estimate since then, a short forecast from the same models.'],
    ...(drawnBy.length ? [['mark', 'Yellow: where forecasters at Deutscher Wetterdienst mark the low on their chart, read to about 30 km.']] : []), ...(short ? [] : [['dot', 'Dots: where each run has the low at this time. Rings: the same, for an ensemble average.']])];
  L.forEach(([k, t], i) => {
    const Y = y + 40 + i * 34; c.fillStyle = INK; if (k === 'line') c.fillRect(M, Y - 11, 34, 6); else if (k === 'dash') for (const d of [0, 13, 26]) c.fillRect(M + d, Y - 11, 8, 6); else if (k === 'mark') mark(M + 17, Y - 8); else { c.beginPath(); c.arc(M + 9, Y - 8, 6, 0, 7); c.fill(); c.beginPath(); c.arc(M + 27, Y - 8, 5, 0, 7); c.lineWidth = 3; c.strokeStyle = INK; c.stroke(); }
    fit(500, 22, t, W - 2 * M - 50); text(t, M + 50, Y, SOFT);
  });
  return y + 40 + L.length * 34;
}
const howHigh = (short) => 40 + (2 + (drawnBy.length > 0) + !short) * 34;
const credit = (P, W, H, b) => { P.fit(500, 19.5, b, W - 2 * M); P.text(b, M, H - 26, SOFT); };
$('saveRadar').onclick = async () => {
  if (!newest) return; halt(); await ready(); const W = 1600, H = 2000, t = shown(), P = page(W, H, 'Storm Eric on the radar', t), { cv, c, F, text } = P, h = H - 196 - 230;
  const v = radView(W, h, ZR.s > 1 ? ZR : null); await Promise.race([Promise.all(cover(v, 1.4).map(a => tile(t, ...a).done)), new Promise(r => setTimeout(r, 9000))]);
  c.save(); c.translate(0, 196); drawRadar(c, W, h, 2, ZR.s > 1 ? ZR : null, 1.4, t); c.restore(); let x = M; const y = 196 + h + 42;
  F(800, 30); text(`Radar at ${stamp((t - start) / 36e5)}`, M, y + 8, INK); F(600, 23); for (const [n, cols] of KEY) { for (const col of cols) { c.fillStyle = col; c.fillRect(x, y + 36, 34, 24); x += 34; } text(n, x + 10, y + 56, INK); x += c.measureText(n).width + 50; }
  foot(P, W, H, 'L: the low by our tracker: the middle of five models, or the Met Office 2 km model near the UK. The split into rain, sleet and snow is an estimate too.', 'Radar: DTN. Coastlines: Natural Earth.'); keep(cv, '-radar');
};
$('saveLow').onclick = async () => {
  await ready(); const W = 1600, H = 1770 + howHigh(), H0 = shownHour(), P = page(W, H, 'Storm Eric: where the low is', L.made), { cv, c, F, text } = P, h = 1314, q = isoOn ? sounding(H0) : null;
  const photo = satTime(H0), base = view(W, h, BOX[inBox()], true), v = ZL.s > 1 ? through(base, ZL) : base; const B = $('saveLow'), after = (ms) => new Promise(r => setTimeout(r, ms));
  if (photo) {      // the whole satellite picture first; a square that failed is asked for again
    const need = satCover(v, 1), rough = coarse(need), get = async () => { for (let i = 0; i < 4; i++) { const a = [...need.map(p => satTile(sat, photo, ...p)), ...rough.map(p => satTile(sat, photo, 3, ...p))]; if ((await Promise.all(a.map(q => q.done))).every(Boolean)) return; await after(2700); } };
    B.disabled = true; B.textContent = 'Preparing the picture…'; await Promise.race([get(), after(1e4).then(() => Promise.all(rough.map(p => satTile(sat, photo, 3, ...p).done))), after(25e3)]); B.disabled = false; B.textContent = 'Save as a picture';
  }
  c.save(); c.translate(0, 196); drawLow(c, W, h, 2, ZL.s > 1 ? ZL : null); c.restore(); low(); const y = 196 + h + 46; F(800, 30); text($('lowSay').textContent, M, y, INK); let x = M;
  F(600, 22); for (const [col, t, yes] of [[INK, 'The low so far', real.length], [LINES, `${photo ? 'White isobars' : 'Isobars'}: ${q && Object.keys(q.p).length} measurements, ${q && clock(at(q.h))}`, q]]) if (yes) { c.fillStyle = col; c.fillRect(x, y + 34, 34, 6); text(t, x + 44, y + 45, INK); x += 44 + c.measureText(t).width + 38; }
  { const t = `${drawnName()}. Solid: deterministic; dotted: ensemble average`, X = real.length || q ? x : M; P.fit(600, 22, t, W - M - X); text(t, X, y + 45, SOFT); } shownIds().forEach((id, i) => { const X = M + [0, 370, 730, 1140][i % 4], Y = y + 92 + (i >> 2) * 38; c.fillStyle = COL[id]; c.fillRect(X, Y - 12, 34, 9); F(id === on ? 800 : 600, 22); text(BOTH[id], X + 46, Y, INK); });
  how(P, W, y + 184);
  credit(P, W, H, (photo ? `Satellite at ${stamp((photo - start) / 36e5)}: © EUMETSAT ${new Date(photo).getUTCFullYear()}. ` : '') + 'Contains data from ECMWF (CC BY 4.0), NOAA, the Met Office (© Crown copyright, CC BY-SA 4.0), ECCC and Deutscher Wetterdienst (CC BY 4.0). Changed by HOCO.'); keep(cv, '-low');
};
$('saveOff').onclick = async () => {
  const h = against(); if (h == null) return; await ready(); const T = chosen(), list = compare(T, h), W = 1600, mh = 900, H = 196 + mh + 100 + list.length * 58 + 100 + howHigh(true) + 34, P = page(W, H, 'Storm Eric: how far off are the models?', L.made), { cv, c, F, text } = P;
  const was = hour, box = area; hour = h; if (truth(h)[0] < -17) area = 'sea'; same = true; c.save(); c.translate(0, 196); drawLow(c, W, mh, 1.9); c.restore(); same = false; hour = was; area = box; low(); let y = 196 + mh + 52; const X = [M, 500, 670, 900, 1120, 1410];
  F(700, 23); ['Model', 'Run', `Off at ${clock(at(h))}`, 'Direction', charted() ? '' : 'Pressure', 'Avg so far'].forEach((t, i) => text(t, X[i], y, SOFT)); c.fillStyle = '#b9c8da'; c.fillRect(M, y + 16, W - 2 * M, 2);
  for (const r of list) { y += 58; const o = r.now; c.fillStyle = COL[r.id]; c.fillRect(X[0], y - 14, 26, 9); F(800, 27); text(called(r)[0], X[0] + 38, y, INK); F(500, 24); text(runName(r.run), X[1], y, SOFT); if (!o) { text('–', X[2], y, SOFT); continue; } F(800, 27); text(`${Math.round(o.km)} km`, X[2], y, INK); F(500, 25); text(o.km < 15 ? 'On the spot' : o.way, X[3], y, INK); if (o.p !== null) text(o.p ? `${Math.abs(o.p)} hPa too ${o.p > 0 ? 'weak' : 'deep'}` : 'About right', X[4], y, INK); text(r.mean == null ? '–' : `${Math.round(r.mean)} km`, X[5], y, INK); }
  { const t = charted() ? `Compared with the yellow mark of ${stamp(h)}. A chart gives no exact pressure. Small differences mean little.` : `Compared with the Met Office 2 km model\u2019s analysis of ${stamp(h)}. Small differences mean little.`; P.fit(500, 22, t, W - 2 * M); text(t, M, y + 52, SOFT); }
  how(P, W, y + 104, true); credit(P, W, H, 'Contains data from ECMWF (CC BY 4.0), NOAA, the Met Office (© Crown copyright, CC BY-SA 4.0), ECCC and Deutscher Wetterdienst (CC BY 4.0). Changed by HOCO.'); keep(cv, '-models-off');
};

// ---------- loading ----------
let place = LIVE;
async function load() {
  await started; place = LIVE; let l, t; const local = new URLSearchParams(location.search).has('local');
  try { if (local) throw 0; [l, t] = await Promise.all([open('live.json', 'json', LIVE), open('tracks.json', 'json', LIVE)]); if (l.form !== 1) throw 0; } catch { if (L) return; place = HERE;[l, t] = await Promise.all([open('live.json', 'json', HERE), open('tracks.json', 'json', HERE)]); }
  O = await open('isobars.json', 'json', place).then(o => o.form === 1 && o.hours.length ? o : O).catch(() => O);
  L = l; R = t.runs; for (const [i, q] of Object.entries(t.det || {})) for (const [r, det] of Object.entries(q)) (R[i] ||= {})[r] = { ...R[i][r], det }; start = Date.parse(l.start); real = l.low.filter(p => p[1] !== null); drawnBy = (l.chart || []).filter(p => p[1] !== null); $('live').hidden = false; all(); radar();
}
let wait = 0; addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => { if (L) { low(); radar(); } }, 120); });
document.fonts?.ready.then(() => { if (L) { low(); radar(); } });
load().then(() => { latest(); latestSat(); fetch('data/snow-draw/coast.json').then(r => r.json()).then(c => { fine = c; radar(); }).catch(() => { }); }).catch(() => { });
setInterval(() => { if (document.hidden || !L) return; latest(); latestSat(); if (hour === null) { words(); clockLow(); low(); } if (!back) radar(); }, 6e4);
setInterval(() => { if (!document.hidden) load().catch(() => { }); }, 3e5);
document.addEventListener('visibilitychange', () => { if (!document.hidden && L) { latest(); latestSat(); if (Date.now() - Date.parse(L.made) > 6e5) load().catch(() => { }); } });
