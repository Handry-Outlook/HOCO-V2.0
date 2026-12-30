// Draw a snow graphic by hand. What is drawn is what a place at the usual height of its surroundings gets;
// higher and lower places move up or down from there, by how marginal the air is at that distance from the low.
import { publishing } from './snow-publish.js?v=2';
import { lens, through, zoomable, whole } from './new-year-zoom.js?v=2';

const $ = (id) => document.getElementById(id), INK = '#16233a', FONT = 'Inter, system-ui, sans-serif';
const KINDS = [null, ['Risk of sleet or snow', '#c9d3ee'], ['Risk of 0–2 cm of snow', '#6fa3dc'], ['Risk of 2–4 cm of snow', '#1f4f9c'], ['Risk of over 4 cm of snow', '#3a0f66']];
// The level behind the kinds goes by the logarithm of the snow: a step is 3.16 times as much, 2 cm is at 2.5 and 4 cm at FOUR. HAND is what each kind is drawn as, and FROM
// and TO are the levels that the height of the land may move it to: one kind at most.
const FOUR = 3.117, HAND = [0, 1, 2, 2.8, 3.55], FROM = [0, 0, .5, 1.5, 2.5], TO = [1.499, 2.499, 3.116, 4, 4], kind = (l) => l >= FOUR ? 4 : Math.min(3, Math.round(l));
const AREAS = [['England and Wales', [-6.1, 49.95, 2, 55.85]], ['Southern England and Wales', [-5.75, 50, 1.95, 53.6]], ['Northern England and the Midlands', [-4.6, 52, 1, 55.6]], ['Scotland', [-7.8, 54.6, -.6, 60.8]], ['The UK and Ireland', [-10.7, 49.9, 2.1, 60.9]]];
const PLACES = [['London', -.12, 51.51], ['Birmingham', -1.9, 52.48], ['Cardiff', -3.18, 51.48], ['Manchester', -2.24, 53.48], ['Edinburgh', -3.19, 55.95], ['Glasgow', -4.25, 55.86], ['Belfast', -5.93, 54.6], ['Dublin', -6.26, 53.35], ['Newcastle', -1.61, 54.98], ['Bristol', -2.59, 51.45], ['Norwich', 1.3, 52.63], ['Plymouth', -4.14, 50.38], ['Leeds', -1.55, 53.8], ['Inverness', -4.22, 57.48], ['Aberdeen', -2.1, 57.15], ['Oxford', -1.26, 51.75], ['Southampton', -1.4, 50.91], ['Cambridge', .12, 52.2], ['Nottingham', -1.15, 52.95], ['Aberystwyth', -4.08, 52.41], ['Cork', -8.47, 51.9], ['Galway', -9.05, 53.27], ['Exeter', -3.53, 50.72], ['Canterbury', 1.08, 51.28], ['Swansea', -3.94, 51.62], ['Lincoln', -.54, 53.23], ['Carlisle', -2.94, 54.89], ['Brighton', -.14, 50.83], ['Hereford', -2.72, 52.06], ['Swindon', -1.78, 51.56], ['Liverpool', -2.98, 53.41], ['Bangor', -4.13, 53.23], ['York', -1.08, 53.96], ['Ipswich', 1.15, 52.06], ['Stornoway', -6.39, 58.21], ['Brecon', -3.39, 51.95], ['Buxton', -1.91, 53.26], ['Reading', -.97, 51.45], ['Luton', -.42, 51.88], ['Bath', -2.36, 51.38], ['Gloucester', -2.24, 51.86], ['Shrewsbury', -2.75, 52.71], ['Peterborough', -.24, 52.57], ['Taunton', -3.1, 51.02], ['Salisbury', -1.8, 51.07]];
// Smaller places: where there is room, so more of them as you zoom in.
const TOWNS = [['Milton Keynes', -.76, 52.04], ['Northampton', -.9, 52.24], ['Leicester', -1.13, 52.64], ['Coventry', -1.51, 52.41], ['Worcester', -2.22, 52.19], ['Cheltenham', -2.08, 51.9], ['Stoke-on-Trent', -2.18, 53], ['Derby', -1.48, 52.92], ['Sheffield', -1.47, 53.38], ['Hull', -.34, 53.74], ['Portsmouth', -1.09, 50.8], ['Bournemouth', -1.88, 50.72], ['Weymouth', -2.45, 50.61], ['Yeovil', -2.63, 50.94], ['Barnstaple', -4.06, 51.08], ['Truro', -5.05, 50.26], ['Penzance', -5.54, 50.12], ['Newquay', -5.07, 50.41], ['Bude', -4.54, 50.83], ['Launceston', -4.36, 50.64], ['Okehampton', -4, 50.74], ['Torquay', -3.53, 50.46], ['Tiverton', -3.49, 50.9], ['Minehead', -3.48, 51.2], ['Weston-super-Mare', -2.97, 51.35], ['Wells', -2.65, 51.21], ['Frome', -2.32, 51.23], ['Shaftesbury', -2.2, 51], ['Dorchester', -2.44, 50.71], ['Chippenham', -2.12, 51.46], ['Marlborough', -1.73, 51.42], ['Devizes', -1.99, 51.35], ['Newbury', -1.32, 51.4], ['Basingstoke', -1.09, 51.27], ['Andover', -1.48, 51.21], ['Winchester', -1.31, 51.06], ['Newport (IoW)', -1.29, 50.7], ['Chichester', -.78, 50.84], ['Guildford', -.57, 51.24], ['Aldershot', -.76, 51.25], ['Crawley', -.19, 51.11], ['Horsham', -.33, 51.06], ['Tunbridge Wells', .26, 51.13], ['Sevenoaks', .19, 51.27], ['Hastings', .57, 50.86], ['Eastbourne', .28, 50.77], ['Ashford', .87, 51.15], ['Maidstone', .52, 51.27], ['Dover', 1.31, 51.13], ['Margate', 1.39, 51.38], ['Southend', .71, 51.54], ['Chelmsford', .47, 51.74], ['Colchester', .9, 51.89], ['Stevenage', -.2, 51.9], ['St Albans', -.34, 51.75], ['Watford', -.4, 51.66], ['High Wycombe', -.75, 51.63], ['Aylesbury', -.81, 51.82], ['Bicester', -1.15, 51.9], ['Banbury', -1.34, 52.06], ['Witney', -1.49, 51.79], ['Stow-on-the-Wold', -1.72, 51.93], ['Cirencester', -1.97, 51.72], ['Stroud', -2.22, 51.75], ['Evesham', -1.95, 52.09], ['Stratford-upon-Avon', -1.71, 52.19], ['Warwick', -1.58, 52.28], ['Rugby', -1.26, 52.37], ['Kettering', -.72, 52.4], ['Bedford', -.47, 52.14], ['Huntingdon', -.18, 52.33], ['Ely', .26, 52.4], ['Bury St Edmunds', .71, 52.25], ['Thetford', .75, 52.41], ["King's Lynn", .4, 52.75], ['Cromer', 1.3, 52.93], ['Great Yarmouth', 1.73, 52.61], ['Lowestoft', 1.74, 52.48], ['Southwold', 1.67, 52.33], ['Skegness', .33, 53.14], ['Boston', -.03, 52.98], ['Grantham', -.64, 52.91], ['Newark', -.81, 53.08], ['Stamford', -.48, 52.65], ['Burton', -1.64, 52.8], ['Stafford', -2.12, 52.81], ['Telford', -2.45, 52.68], ['Wolverhampton', -2.13, 52.59], ['Kidderminster', -2.25, 52.39], ['Ludlow', -2.72, 52.37], ['Leominster', -2.74, 52.23], ['Ross-on-Wye', -2.58, 51.91], ['Monmouth', -2.72, 51.81], ['Abergavenny', -3.02, 51.82], ['Newport', -3, 51.59], ['Chepstow', -2.68, 51.64], ['Merthyr Tydfil', -3.38, 51.75], ['Ebbw Vale', -3.21, 51.78], ['Bridgend', -3.58, 51.5], ['Neath', -3.8, 51.66], ['Llandovery', -3.8, 51.99], ['Carmarthen', -4.31, 51.86], ['Llanelli', -4.16, 51.68], ['Tenby', -4.7, 51.67], ['Haverfordwest', -4.97, 51.8], ['Fishguard', -4.98, 51.99], ['Cardigan', -4.66, 52.08], ['Lampeter', -4.08, 52.11], ['Builth Wells', -3.4, 52.15], ['Llandrindod Wells', -3.38, 52.24], ['Rhayader', -3.51, 52.3], ['Newtown', -3.31, 52.51], ['Welshpool', -3.15, 52.66], ['Machynlleth', -3.85, 52.59], ['Dolgellau', -3.89, 52.74], ['Bala', -3.6, 52.91], ['Wrexham', -2.99, 53.05], ['Chester', -2.89, 53.19], ['Llandudno', -3.83, 53.32], ['Holyhead', -4.63, 53.31], ['Pwllheli', -4.41, 52.89], ['Oswestry', -3.05, 52.86], ['Crewe', -2.44, 53.1], ['Preston', -2.7, 53.76], ['Blackpool', -3.05, 53.82], ['Lancaster', -2.8, 54.05], ['Kendal', -2.74, 54.33], ['Keswick', -3.13, 54.6], ['Penrith', -2.75, 54.66], ['Whitehaven', -3.59, 54.55], ['Skipton', -2.02, 53.96], ['Harrogate', -1.54, 53.99], ['Middlesbrough', -1.23, 54.57], ['Darlington', -1.55, 54.52], ['Durham', -1.57, 54.78], ['Whitby', -.61, 54.49], ['Scarborough', -.4, 54.28], ['Doncaster', -1.13, 53.52], ['Scunthorpe', -.65, 53.59], ['Grimsby', -.08, 53.57], ['Hexham', -2.1, 54.97], ['Alnwick', -1.71, 55.41], ['Berwick', -2, 55.77], ['Dumfries', -3.61, 55.07], ['Stranraer', -5.03, 54.9], ['Ayr', -4.63, 55.46], ['Hawick', -2.79, 55.42], ['Stirling', -3.94, 56.12], ['Perth', -3.43, 56.4], ['Dundee', -2.97, 56.46], ['Oban', -5.47, 56.41], ['Fort William', -5.1, 56.82], ['Aviemore', -3.83, 57.19], ['Braemar', -3.4, 57.01], ['Elgin', -3.32, 57.65], ['Ullapool', -5.16, 57.9], ['Wick', -3.09, 58.44], ['Portree', -6.19, 57.41], ['Derry', -7.32, 55], ['Omagh', -7.3, 54.6], ['Enniskillen', -7.64, 54.35], ['Newry', -6.34, 54.18], ['Sligo', -8.47, 54.27], ['Athlone', -7.94, 53.42], ['Limerick', -8.63, 52.66], ['Waterford', -7.11, 52.26], ['Wexford', -6.46, 52.34], ['Kilkenny', -7.25, 52.65], ['Killarney', -9.51, 52.06], ['Westport', -9.52, 53.8], ['Dundalk', -6.4, 54]];
// Km north of the low's path, and the height where half of what falls is snow there: from 165 members of five
// ensembles for 1 January 2027 (runs of 00z and 06z, 30 December 2026). SHARP, in metres, fits the Met Office's 2 km
// ensemble: about twice the snow 100 m above the land around, a quarter to a third of it 100 m below.
const LINE = [[-125, 690], [-75, 575], [-25, 470], [25, 360], [75, 245], [125, 210]], SHARP = 80, PER_DEGREE = 154, STEP = Math.log(3.16), MOST = 1.4;
const FIRST = { ops: [], path: [], runPath: false, over: false, how: 'area', size: 25, force: 100, air: 0, drop: false, name: 'Storm Eric', title: 'Storm Eric', sub: "Snow risk for New Year's Day, Friday 1 January 2027", foot: '', where: 0 };
const KEY = 'hoco-snow-draw-1';

const RUNS = 'https://raw.githubusercontent.com/Handry-Outlook/HOCO-V2.0/new-year-data/', SEEDS = 'data/snow-draw/', runs = {};      // runs: AROME's snow by run, once read
let G, high, rings, far, mask, usual, C = null, moved = null;      // grid, heights, coasts, land, the usual height around each place, what each place gets
let D = { ...FIRST, ...stored() }, tool = 1, raw = false, live = null, past = [], next = [], base = null;
function stored() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch { /* a private window: it is just not kept */ } };

// ---------- grid work: Q is 1 km (half of the heights' grid), and W is 2 km ----------
function blur(z, nx, ny, r, times) {
  const o = new Float32Array(z.length), n = 2 * r + 1;
  for (let t = 0; t < times; t++) {
    for (let y = 0; y < ny; y++) { const a = y * nx; let s = z[a] * (r + 1); for (let i = 1; i <= r; i++) s += z[a + Math.min(nx - 1, i)]; for (let x = 0; x < nx; x++) { o[a + x] = s / n; s += z[a + Math.min(nx - 1, x + r + 1)] - z[a + Math.max(0, x - r)]; } }
    for (let x = 0; x < nx; x++) { let s = o[x] * (r + 1); for (let i = 1; i <= r; i++) s += o[Math.min(ny - 1, i) * nx + x]; for (let y = 0; y < ny; y++) { z[y * nx + x] = s / n; s += o[Math.min(ny - 1, y + r + 1) * nx + x] - o[Math.max(0, y - r) * nx + x]; } }
  }
  return z;
}
const plate = (nx, ny) => { const cv = document.createElement('canvas'); cv.width = nx; cv.height = ny; return cv.getContext('2d', { willReadFrequently: true }); };
function prepare() {
  const { nx, ny } = G, qx = nx / 2, qy = ny / 2, c = plate(qx, qy); c.fillStyle = '#fff'; c.beginPath();
  for (const r of rings) { for (let j = 0; j < r.length; j += 2) c[j ? 'lineTo' : 'moveTo']((r[j] - G.lon) / G.dx / 2, (G.lat - r[j + 1]) / G.dy / 2); c.closePath(); } c.fill('evenodd');
  const d = c.getImageData(0, 0, qx, qy).data; mask = new Uint8Array(qx * qy); for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4] > 127 ? 1 : 0;
  const wx = nx / 4, wy = ny / 4, h = new Float32Array(wx * wy), w = new Float32Array(wx * wy);      // the mean height of the land around, within some 25 km
  for (let y = 0; y < wy; y++) for (let x = 0; x < wx; x++) { let a = 0, n = 0; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (mask[(y * 2 + j) * qx + x * 2 + i]) { n++; a += high[(y * 4 + j * 2) * nx + x * 4 + i * 2] * G.m; } h[y * wx + x] = a; w[y * wx + x] = n; }
  blur(h, wx, wy, 15, 2); blur(w, wx, wy, 15, 2); usual = h.map((a, i) => w[i] > .02 ? a / w[i] : 0);
}
const run = () => D.ops[0]?.run ? D.ops[0] : null;
/** What was drawn, 0 to 3, on Q: the run of AROME as it is, and soft edges on what is drawn by hand. And where that is. */
function drawn(ops) {
  const qx = G.nx / 2, qy = G.ny / 2, c = plate(qx, qy); c.fillStyle = '#000'; c.fillRect(0, 0, qx, qy); c.lineCap = c.lineJoin = 'round';
  for (const o of ops) {
    if (o.run) { const m = runs[o.run]; if (m) c.drawImage(m, o.x / G.dx / 2, -o.y / G.dy / 2); continue; }      // red: the level, 60 for each step; green: by hand
    const shape = (col, how) => { c.globalCompositeOperation = how; c.fillStyle = c.strokeStyle = col; trail(c, o.p.map(([a, b]) => [(a - G.lon) / G.dx / 2, (G.lat - b) / G.dy / 2]), !o.w); if (o.w) { c.lineWidth = o.w; c.stroke(); } else c.fill(); };
    shape(`rgb(${HAND[o.k] * 60},255,0)`, o.k && !o.r ? 'lighten' : 'source-over');
  }
  const d = c.getImageData(0, 0, qx, qy).data, z = new Float32Array(qx * qy), hand = new Float32Array(qx * qy); for (let i = 0; i < z.length; i++) { z[i] = d[i * 4] / 60; hand[i] = d[i * 4 + 1] ? 1 : 0; }
  const soft = blur(z.slice(), qx, qy, 2, 2), near = blur(hand, qx, qy, 2, 2); for (let i = 0; i < z.length; i++) { const m = near[i] = Math.min(1, near[i] * 3); z[i] += (soft[i] - z[i]) * m; }
  return [z, near];
}
/** A smooth line through points, or a closed shape. */
function trail(c, p, closed) {
  c.beginPath(); if (p.length < 3) { c.moveTo(...p[0]); c.lineTo(...(p[1] || p[0])); return; }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (closed) { c.moveTo(...mid(p.at(-1), p[0])); p.forEach((q, i) => c.quadraticCurveTo(...q, ...mid(q, p[(i + 1) % p.length]))); c.closePath(); }
  else { c.moveTo(...p[0]); for (let i = 1; i < p.length - 1; i++) c.quadraticCurveTo(...p[i], ...(i === p.length - 2 ? p[i + 1] : mid(p[i], p[i + 1]))); }
}
/** Km from the path, above 0 to the north of it. */
function away(lon, lat) {
  const kx = 111.2 * Math.cos(lat * Math.PI / 180), P = D.path; let best = 1e9;
  for (let i = 1; i < P.length; i++) {
    const ax = (P[i - 1][0] - lon) * kx, ay = (P[i - 1][1] - lat) * 111.2, ux = (P[i][0] - P[i - 1][0]) * kx, uy = (P[i][1] - P[i - 1][1]) * 111.2, k = Math.max(0, Math.min(1, -(ax * ux + ay * uy) / (ux * ux + uy * uy || 1)));
    best = Math.min(best, Math.hypot(ax + k * ux, ay + k * uy));
  }
  let i = 1; while (i < P.length - 1 && P[i][0] < lon) i++; const a = P[i - 1], b = P[i], t = Math.max(0, Math.min(1, (lon - a[0]) / (b[0] - a[0] || 1)));      // the path runs from west to east
  return lat >= a[1] + (b[1] - a[1]) * t ? best : -best;
}
/** The height where half of what falls is snow, so many km from the path. */
function snowline(km) { let i = 1; while (i < LINE.length - 1 && km > LINE[i][0]) i++; const [a, b] = [LINE[i - 1], LINE[i]], t = Math.max(0, Math.min(1, (km - a[0]) / (b[0] - a[0]))); return a[1] + t * (b[1] - a[1]) + D.air * PER_DEGREE; }
const has = () => D.path.length > 1;

function solve() {
  const { nx, ny } = G, qx = nx / 2, qy = ny / 2, wx = nx / 4, wy = ny / 4, [L, hand] = drawn(D.ops); C ??= new Float32Array(nx * ny); C.fill(0); moved = null;
  if (!D.ops.length) return;
  const at = new Float32Array(wx * wy), force = raw ? 0 : D.force / 100, plain = snowline(75);
  for (let y = 0; y < wy; y++) for (let x = 0; x < wx; x++) at[y * wx + x] = has() ? snowline(away(G.lon + (x * 4 + 1.5) * G.dx, G.lat - (y * 4 + 1.5) * G.dy)) : plain;
  let up = 0, down = 0, all = 0;
  for (let y = 0; y < ny; y++) {
    const q = Math.min(qy - 1.001, y / 2), j = q | 0, f = q - j, v = Math.max(0, Math.min(wy - 1.001, (y - 1.5) / 4)), m = v | 0, g = v - m;
    for (let x = 0; x < nx; x++) {
      const p = Math.min(qx - 1.001, x / 2), i = p | 0, e = p - i, a = j * qx + i, l = (1 - f) * ((1 - e) * L[a] + e * L[a + 1]) + f * ((1 - e) * L[a + qx] + e * L[a + qx + 1]); if (l < .02) continue;
      const u = Math.max(0, Math.min(wx - 1.001, (x - 1.5) / 4)), n = u | 0, s = u - n, b = m * wx + n, get = (z) => (1 - g) * ((1 - s) * z[b] + s * z[b + 1]) + g * ((1 - s) * z[b + wx] + s * z[b + wx + 1]);
      const k = y * nx + x, S = get(at), h = high[k] * G.m, r = get(usual), more = Math.log((1 + Math.exp((S - r) / SHARP)) / (1 + Math.exp((S - h) / SHARP))) / STEP * force;
      let c = l + Math.max(-MOST, Math.min(MOST, more)) * Math.min(1, l); if (!D.drop && l > .5 && hand[a] > .5) c = Math.max(c, Math.min(l, 1)); if (hand[a] > .5) { const A = kind(l); c = Math.max(FROM[A], Math.min(TO[A], c)); } C[k] = c = Math.max(0, Math.min(4, c));
      if (!(x & 1) && !(y & 1) && mask[a] && l >= .5) { all++; const A = kind(l), B = kind(c); if (B > A) up++; else if (B < A) down++; }
    }
  }
  if (all) moved = [Math.round(up / all * 100), Math.round(down / all * 100)];
}

// ---------- the map ----------
const rad = Math.PI / 180, my = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * rad / 2)) / rad;
function view(w, h, [lon0, lat0, lon1, lat1]) {
  const k = Math.min(w / (lon1 - lon0), h / (my(lat1) - my(lat0))), cx = (lon0 + lon1) / 2, cy = (my(lat0) + my(lat1)) / 2;
  return { w, h, k, x: (lon) => w / 2 + (lon - cx) * k, y: (lat) => h / 2 - (my(lat) - cy) * k, lon: (px) => cx + (px - w / 2) / k, lat: (py) => (2 * Math.atan(Math.exp((cy - (py - h / 2) / k) * rad)) - Math.PI / 2) / rad };
}
const land = (c, v, R) => { c.beginPath(); for (const r of R) { for (let j = 0; j < r.length; j += 2) c[j ? 'lineTo' : 'moveTo'](v.x(r[j]), v.y(r[j + 1])); c.closePath(); } };
const halo = (c, t, x, y, col, wide) => { c.lineJoin = 'round'; c.lineWidth = wide; c.strokeStyle = '#ffffffe0'; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
const TINT = [[241, 243, 240], ...KINDS.slice(1).map(k => [1, 3, 5].map(i => parseInt(k[1].slice(i, i + 2), 16)))];
function paint(c, v, s, sharp) {
  const W = Math.round(v.w * sharp), H = Math.round(v.h * sharp), im = new ImageData(W, H), { nx, ny } = G, X = Float32Array.from({ length: W }, (_, i) => (v.lon((i + .5) / sharp) - G.lon) / G.dx), light = Math.min(2.4, 60 / v.k + .9);
  for (let j = 0, p = 0; j < H; j++) {
    const y = (G.lat - v.lat((j + .5) / sharp)) / G.dy, b = y | 0, f = y - b; if (y < 1 || y >= ny - 2) { p += W * 4; continue; }
    for (let i = 0; i < W; i++, p += 4) {
      const x = X[i]; if (x < 1 || x >= nx - 2) continue; const a = x | 0, e = x - a, k = b * nx + a, c0 = (1 - f) * ((1 - e) * C[k] + e * C[k + 1]) + f * ((1 - e) * C[k + nx] + e * C[k + nx + 1]);
      const slope = (1 - f) * (high[k + 1] - high[k - 1] + high[k + nx] - high[k - nx]) + f * (high[k + nx + 1] - high[k + nx - 1] + high[k + 2 * nx] - high[k]), t = TINT[kind(c0)], q = Math.max(.72, Math.min(1.1, 1 - slope * G.m / 700 * light));
      im.data[p] = t[0] * q; im.data[p + 1] = t[1] * q; im.data[p + 2] = t[2] * q; im.data[p + 3] = 255;
    }
  }
  const o = document.createElement('canvas'); o.width = W; o.height = H; o.getContext('2d').putImageData(im, 0, 0);
  c.fillStyle = '#d3e0eb'; c.fillRect(0, 0, v.w, v.h); land(c, v, far); c.fillStyle = '#e4e8e9'; c.fill('evenodd'); c.lineWidth = .8 * s; c.strokeStyle = '#8b99a8'; c.stroke();
  c.save(); land(c, v, rings); c.clip('evenodd'); c.drawImage(o, 0, 0, v.w, v.h); c.restore(); land(c, v, rings); c.lineWidth = .9 * s; c.strokeStyle = '#5b6b80'; c.stroke();
}
function marks(c, v, s, page) {
  const used = page ? [[80, 20, 80], [80, 42, 80]] : [], free = (x, y, r) => !used.some(u => Math.abs(u[0] - x) < u[2] + r && Math.abs(u[1] - y) < 17 * s); c.textBaseline = 'middle'; c.textAlign = 'center';
  if (has()) {
    const q = D.path.map(([a, b]) => [v.x(a), v.y(b)]); c.lineCap = 'round'; c.setLineDash([13 * s, 10 * s]); trail(c, q, false); c.lineWidth = 8 * s; c.strokeStyle = '#ffffffe0'; c.stroke(); c.lineWidth = 4 * s; c.strokeStyle = INK; c.stroke(); c.setLineDash([]);
    let n = q.length - 1; while (n > 1 && (q[n][0] > v.w - 14 * s || q[n][0] < 14 * s || q[n][1] < 14 * s || q[n][1] > v.h - 14 * s)) n--; let m = n - 1; while (m > 0 && Math.hypot(q[n][0] - q[m][0], q[n][1] - q[m][1]) < 26 * s) m--;
    c.save(); c.translate(...q[n]); c.rotate(Math.atan2(q[n][1] - q[m][1], q[n][0] - q[m][0])); c.beginPath(); c.moveTo(15 * s, 0); c.lineTo(-9 * s, -11 * s); c.lineTo(-9 * s, 11 * s); c.closePath(); c.fillStyle = INK; c.strokeStyle = '#fff'; c.lineWidth = 2.5 * s; c.stroke(); c.fill(); c.restore();
    if (D.name) { c.font = `800 ${17 * s}px ${FONT}`; const wide = c.measureText(D.name).width / 2; let best = null; for (const p of q) for (const side of [-1, 1]) { const x = p[0], y = p[1] + side * 24 * s; if (x < wide + 8 * s || x > v.w - wide - 8 * s || y < 16 * s || y > v.h - 16 * s || !free(x, y, wide)) continue; const near = Math.min(...q.map(o => Math.abs(o[0] - x) < wide ? Math.abs(o[1] - y) : 99)), z = Math.min(near, 22 * s) * 30 - Math.abs(x - v.w * .3); if (!best || z > best[0]) best = [z, x, y]; } if (best) { halo(c, D.name, best[1], best[2], INK, 5 * s); used.push([best[1], best[2], wide]); } }
  }
  const put = (list, size, weight, dot, gap) => {
    c.font = `${weight} ${size * s}px ${FONT}`;
    for (const [n, lon, lat] of list) {
      const x = v.x(lon), y = v.y(lat), wide = c.measureText(n).width / 2 + gap * s, r = 7 * s; if (x < wide + 4 * s || x > v.w - wide - 4 * s || y < 14 * s || y > v.h - 24 * s || !free(x, y, r)) continue;
      const at = [13, -12].map(d => y + d * s).find(q => q > 10 * s && free(x, q, wide)); if (at === undefined) continue; used.push([x, at, wide], [x, y, r]);      // the name below its dot, or above it
      c.beginPath(); c.arc(x, y, dot * s, 0, 7); c.fillStyle = INK; c.fill(); c.lineWidth = 1.6 * s; c.strokeStyle = '#fff'; c.stroke(); halo(c, n, x, at, INK, 3.4 * s);
    }
  };
  put(PLACES, 13.5, 700, 3.2, 5); put(TOWNS, 11.5, 600, 2.3, 6);
}
const cv = $('map'), Z = lens((fast) => draw(fast), 10), seen = () => through(view(cv.clientWidth, cv.clientHeight, AREAS[D.where][1]), Z);
function draw(fast = false) {
  if (!G) return; const s = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; base ??= document.createElement('canvas'); base.width = w * s; base.height = h * s;
  const c = base.getContext('2d'); c.setTransform(s, 0, 0, s, 0, 0); paint(c, seen(), 1, fast ? .6 : s); if (cv.width !== base.width || cv.height !== base.height) { cv.width = base.width; cv.height = base.height; } over();
}
/** The finished map with the line that is being drawn, and the names. */
function over() {
  const s = cv.width / cv.clientWidth, c = cv.getContext('2d'), v = seen(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(base, 0, 0); c.setTransform(s, 0, 0, s, 0, 0);
  if (live) {
    const q = (live.shift ? [live.p[0], live.p.at(-1)] : live.p).map(([a, b]) => [v.x(a), v.y(b)]); c.lineCap = c.lineJoin = 'round'; trail(c, q, !live.w && !live.path && !live.shift); const col = live.path || live.shift ? INK : live.k ? KINDS[live.k][1] : '#fff';
    if (live.w) { c.globalAlpha = .75; c.lineWidth = live.w / 111.2 * v.k / Math.cos(v.lat(q[0][1]) * rad); c.strokeStyle = col; c.stroke(); c.globalAlpha = 1; } else { if (!live.path && !live.shift) { c.globalAlpha = .55; c.fillStyle = col; c.fill(); c.globalAlpha = 1; } c.lineWidth = 4.5; c.strokeStyle = '#fff'; c.stroke(); c.lineWidth = 2.2; c.strokeStyle = INK; c.stroke(); }
  }
  marks(c, v, cv.clientWidth < 520 ? .8 : 1, true);
}

// ---------- drawing ----------
const where = (e) => { const r = cv.getBoundingClientRect(), v = seen(); return [+v.lon(Math.max(0, Math.min(r.width, e.clientX - r.left))).toFixed(4), +v.lat(Math.max(0, Math.min(r.height, e.clientY - r.top))).toFixed(4)]; };
const down = new Set();
zoomable(cv, Z, 1, () => tool === 'move');
cv.addEventListener('pointerdown', (e) => {
  down.add(e.pointerId); if (down.size > 1) { live = null; over(); return; } if (!G || tool === 'move' || (e.pointerType === 'mouse' && e.button)) return;
  try { cv.setPointerCapture(e.pointerId); } catch { /* it has just gone */ } live = { p: [where(e)], ...(tool === 'path' ? { path: 1 } : tool === 'shift' ? { shift: 1 } : { k: tool, ...(D.how === 'brush' ? { w: D.size } : {}) }), at: [e.clientX, e.clientY], long: 0 }; over();
});
cv.addEventListener('pointermove', (e) => {
  if (!live) return void look(e); const d = Math.hypot(e.clientX - live.at[0], e.clientY - live.at[1]); if (d < 3) return; live.p.push(where(e)); live.long += d; live.at = [e.clientX, e.clientY]; if (live.shift) $('read').textContent = `Let go to shift AROME ${far2(live.p[0], live.p.at(-1))}.`; requestAnimationFrame(() => live && over());
});
for (const k of ['pointerup', 'pointercancel']) addEventListener(k, (e) => {
  if (!down.delete(e.pointerId) || !live) return; const o = live; live = null; if (k === 'pointercancel' || (o.long < 14 && !o.w)) return void over();
  if (o.shift) { const x = o.p.at(-1)[0] - o.p[0][0], y = o.p.at(-1)[1] - o.p[0][1], r = run(); if (r) change({ ops: [{ ...r, x: r.x + x, y: r.y + y }, ...D.ops.slice(1)], ...(D.runPath ? { path: D.path.map(([a, b]) => [+(a + x).toFixed(4), +(b + y).toFixed(4)]) } : {}) }); else over(); return; }
  if (o.path) { let p = thin(o.p, .02); if (p.at(-1)[0] < p[0][0]) p = p.reverse(); change({ path: p, runPath: false }); } else change({ ops: [...D.ops, { k: o.k, p: thin(o.p, .004), ...(o.w ? { w: o.w } : {}), ...(D.over && o.k ? { r: 1 } : {}) }] });
});
/** How far from a to b, in words. */
function far2(a, b) { const y = (b[1] - a[1]) * 111.2, x = (b[0] - a[0]) * 111.2 * Math.cos(a[1] * Math.PI / 180), w = [[y, 'north', 'south'], [x, 'east', 'west']].filter(q => Math.abs(q[0]) >= 3).map(q => `${Math.round(Math.abs(q[0]))} km ${q[q[0] > 0 ? 1 : 2]}`); return w.join(' and ') || 'less than 3 km'; }
/** Fewer points for the same line. */
function thin(p, e) {
  if (p.length < 3) return p; const [a, b] = [p[0], p.at(-1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]); let far = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) { const d = L > 1e-6 ? Math.abs((b[0] - a[0]) * (p[i][1] - a[1]) - (b[1] - a[1]) * (p[i][0] - a[0])) / L : Math.hypot(p[i][0] - a[0], p[i][1] - a[1]); if (d > far) { far = d; at = i; } }
  return far > e ? [...thin(p.slice(0, at + 1), e).slice(0, -1), ...thin(p.slice(at), e)] : [a, b];
}
const work = () => ({ ops: D.ops, path: D.path, runPath: D.runPath });
function change(o) { past.push(work()); next = []; Object.assign(D, o); again(); }
function again() { keep(); solve(); draw(); say(); }
function look(e) {
  if (!G || e.pointerType === 'touch') return; const [lon, lat] = where(e), x = Math.round((lon - G.lon) / G.dx), y = Math.round((G.lat - lat) / G.dy); if (x < 0 || y < 0 || x >= G.nx || y >= G.ny || !mask[(y >> 1) * (G.nx / 2) + (x >> 1)]) return say();
  const c = kind(C[y * G.nx + x]), u = usual[(y >> 2) * (G.nx / 4) + (x >> 2)], km = has() ? Math.round(away(lon, lat)) : null;
  $('read').textContent = `${c ? KINDS[c][0] : 'Nothing here'}. About ${high[y * G.nx + x] * G.m} m high; the land around it is about ${Math.round(u / 10) * 10} m.` + (km === null ? '' : ` ${Math.abs(km)} km ${km < 0 ? 'south' : 'north'} of the path.`);
}
function say() {
  $('undo').disabled = !past.length; $('redo').disabled = !next.length; $('clear').disabled = !D.ops.length && !has(); $('noPath').disabled = !has();
  $('read').textContent = !D.ops.length ? 'Pick a colour above and draw around an area. Pinch or use + to zoom in.' : raw ? 'This is exactly what you drew, without the height of the land.' : moved ? `The height of the land moved ${moved[0]}% of your area up a step and ${moved[1]}% down a step.` : '';
  $('sizeOut').textContent = D.size + ' km'; $('forceOut').textContent = D.force ? D.force + '%' : 'Not at all'; $('airOut').textContent = D.air ? `${Math.abs(D.air)}°C ${D.air < 0 ? 'colder' : 'warmer'}` : 'The same'; $('sizeRow').hidden = D.how !== 'brush'; $('over').checked = D.over; $('tools').querySelector('[data-t=shift]').hidden = !run(); if (!run() && tool === 'shift') tool = 1; about();
  const m = (km) => Math.max(0, Math.round(snowline(km) / 10) * 10); $('line').textContent = has() ? `Half of what falls is snow at about ${m(100)} m, 100 km north of the path; ${m(0)} m on it; ${m(-75)} m, 75 km south of it.` : `Draw the path of the low to set where the snow line is. Until then it is about ${m(75)} m everywhere.`;
  for (const b of $('tools').children) b.setAttribute('aria-pressed', b.dataset.t === String(tool)); for (const b of $('how').children) b.setAttribute('aria-pressed', b.dataset.h === D.how); $('raw').setAttribute('aria-pressed', raw); cv.classList.toggle('move', tool === 'move');
}
for (const b of $('tools').children) { b.onclick = () => { tool = /\d/.test(b.dataset.t) ? +b.dataset.t : b.dataset.t; say(); }; const i = b.querySelector('i'); if (i) i.style.background = KINDS[b.dataset.t][1]; }
for (const b of $('how').children) b.onclick = () => { D.how = b.dataset.h; keep(); say(); };
$('undo').onclick = () => { if (past.length) { next.push(work()); Object.assign(D, past.pop()); again(); } };
$('redo').onclick = () => { if (next.length) { past.push(work()); Object.assign(D, next.pop()); again(); } };
$('clear').onclick = () => change({ ops: [], path: [], runPath: false }); $('noPath').onclick = () => change({ path: [], runPath: false });
$('over').onchange = () => { D.over = $('over').checked; keep(); };
$('raw').onclick = () => { raw = !raw; again(); };
addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !/^(text|select-one)$/.test(e.target.type || '')) { e.preventDefault(); $(e.shiftKey ? 'redo' : 'undo').click(); } });
let wait = 0; const soon = (f, ms) => { clearTimeout(wait); wait = setTimeout(f, ms); };
for (const id of ['size', 'force', 'air']) { $(id).value = D[id]; $(id).oninput = () => { D[id] = +$(id).value; say(); if (id === 'size') keep(); else soon(again, 60); }; }
$('drop').checked = D.drop; $('drop').onchange = () => { D.drop = $('drop').checked; again(); };
for (const id of ['name', 'title', 'sub', 'foot']) { $(id).value = D[id]; $(id).oninput = () => { D[id] = $(id).value; keep(); if (id === 'name' && base) over(); }; }
$('where').replaceChildren(...AREAS.map(([n], i) => new Option(n, i))); $('where').value = D.where; $('where').onchange = () => { D.where = +$('where').value; keep(); whole(Z); draw(); };
addEventListener('resize', () => soon(() => draw(), 140));

// ---------- the picture ----------
const NAVY = '#283673', LOGO = [45, 181, 422, 145], logo = new Image(); logo.src = 'icons/icon-512.png';      // the logo's own background, and the part of the file with the mark on it
/** The finished picture as a canvas, and when it was made. */
async function picture() {
  if (!G) return null; await Promise.all([document.fonts.ready, logo.decode().catch(() => { })]); const W = 1600, H = 2000, M = 52, top = 190, tall = 1520, o = document.createElement('canvas'); o.width = W; o.height = H; const c = o.getContext('2d'), F = (w, s) => { c.font = `${w} ${s}px ${FONT}`; };
  const text = (t, x, y, col, al = 'left') => { c.textAlign = al; c.textBaseline = 'alphabetic'; c.fillStyle = col; c.fillText(t, x, y); }, fit = (w, s, t, room) => { F(w, s); F(w, s * Math.min(1, room / Math.max(1, c.measureText(t).width))); };
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); const v = through(view(W, tall, AREAS[D.where][1]), Z); c.save(); c.translate(0, top); c.beginPath(); c.rect(0, 0, W, tall); c.clip(); paint(c, v, 1.9, 1); marks(c, v, 1.9, false); c.restore();
  const lw = 350, lh = lw * LOGO[3] / LOGO[2], room = W - 2 * M - lw - 60; c.fillStyle = NAVY; c.fillRect(0, 0, W, top);
  if (logo.naturalWidth) c.drawImage(logo, ...LOGO, W - M - lw, (top - lh) / 2, lw, lh); else { F(700, 40); text('Handry Outlook', W - M, 108, '#fff', 'right'); }
  F(900, 46); text('HOCO', W - M - lw - 56, 92, '#fff', 'right'); fit(900, 80, D.title, room - 200); text(D.title, M, 98, '#fff'); fit(500, 33, D.sub, room); text(D.sub, M, 154, '#e4eef8');
  const y = top + tall, gap = 16, cw = (W - 2 * M - 3 * gap) / 4; KINDS.slice(1).forEach(([n, col], i) => { const x = M + i * (cw + gap); c.fillStyle = col; c.beginPath(); c.roundRect(x, y + 34, cw, 84, 14); c.fill(); const t = n; fit(800, 34, KINDS[4][0], cw - 30);      // the longest one, so that all four are the same size
     c.textBaseline = 'middle'; c.textAlign = 'center'; c.fillStyle = i > 1 ? '#fff' : INK; c.fillText(t, x + cw / 2, y + 78); });
  let q = y + 176; if (D.foot) { fit(600, 28, D.foot, W - 2 * M); text(D.foot, M, q, INK); } const now = new Date(), f = (x) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...x }).format(now); F(500, 24);
  const by = `Drawn by Handry Outlook, ${f({ hour: '2-digit', minute: '2-digit', hour12: false })} on ${f({ day: 'numeric', month: 'long' })}` + (run() ? `, starting from Météo-France's AROME of ${runName(run().run)}, with its snow up to ${clockDay(run().until)}` : ''); fit(500, 24, by, W - 2 * M); text(by, M, H - 62, '#4d5e75'); F(500, 24); text(raw || !D.force ? 'Land height: Terrain Tiles on AWS' : 'Edges fitted to the height of the land on 500 m squares. Land height: Terrain Tiles on AWS', M, H - 28, '#4d5e75');
  return [o, now];
}
$('save').onclick = async () => {
  const got = await picture(); if (!got) return; const [o, now] = got;
  o.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `hoco-snow-${now.toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2e4); }, 'image/png');
};

publishing(picture, () => ({ title: D.title, sub: D.sub, note: D.foot }), () => !D.ops.length);

// ---------- AROME ----------
const inUK = (o) => (t) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...o }).format(new Date(t.replace(/T(\d\d)Z$/, 'T$1:00Z'))), dayOf = inUK({ day: 'numeric', month: 'short' }), timeOf = inUK({ hour: '2-digit', minute: '2-digit', hour12: false });
const runName = (t) => `${t.slice(11, 13)}z ${dayOf(t)}`, clockDay = (t) => `${timeOf(t)} on ${dayOf(t)}`;
let list = null, from = RUNS;
/** The bytes of one run as a picture on Q. */
async function unpack(gz, top, wide, tall, by) {
  const b = new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), c = plate(G.nx / 2, G.ny / 2), im = c.createImageData(wide, tall);
  c.fillStyle = '#000'; c.fillRect(0, 0, G.nx / 2, G.ny / 2); for (let i = 0; i < b.length; i++) { im.data[i * 4] = b[i] * 60 / by; im.data[i * 4 + 3] = 255; } c.putImageData(im, 0, top); return c.canvas;
}
function about() {
  const r = run(), n = $('runNote'); n.classList.toggle('warn', !!r && !r.whole);
  n.textContent = r ? (runs[r.run] ? `${runName(r.run)} is loaded, with the snow from 00:00 on 1 Jan up to ${clockDay(r.until)}.` + (r.whole ? '' : ' The run ends there, so later snow is missing.') + ' Shift it, paint over it or rub parts out.' : 'The snow of this run could not be loaded.')
    : 'Loads the snow of one run of Météo-France\'s 1.3 km model, and its path of the low, for you to change. It replaces your drawing; Undo brings that back.';
}
async function runList() {
  let d; const get = async (b) => { const r = await fetch(b + 'arome.json', { cache: 'no-cache' }); if (!r.ok) throw 0; const j = await r.json(); if (j.form !== 1 || !j.runs.length) throw 0; return j; };
  try { d = await get(RUNS); from = RUNS; } catch { if (list) return; try { d = await get(SEEDS); from = SEEDS; } catch { $('run').replaceChildren(new Option('The runs could not be loaded', '')); return; } }
  list = d; $('run').replaceChildren(new Option('Choose a run', ''), ...d.runs.map((r, i) => new Option(`${runName(r.run)}${i ? '' : ', newest'} (snow to ${timeOf(r.until)}, ${dayOf(r.until)})`, r.run)));
}
$('run').onchange = async () => {
  const id = $('run').value, r = list && list.runs.find(x => x.run === id); $('run').value = ''; if (!r || !G) return; $('runNote').textContent = 'Loading the run…';
  try {
    if (!runs[id]) { const q = await fetch(from + r.file); if (!q.ok) throw 0; const gz = new Uint8Array(await q.arrayBuffer()), [top, wide, tall] = list.grid; runs[id] = await unpack(gz, top, wide, tall, list.by); let s = ''; for (const x of gz) s += String.fromCharCode(x); try { localStorage.setItem(KEY + '-run', JSON.stringify({ id, top, wide, tall, by: list.by, gz: btoa(s) })); } catch { /* a private window */ } }
    D.over = true; change({ ops: [{ run: id, until: r.until, whole: r.whole, x: 0, y: 0 }], ...(r.path.length > 1 ? { path: r.path, runPath: true } : {}) });
  } catch { $('runNote').textContent = 'That run could not be loaded. Try again in a moment.'; }
};
/** The run of a drawing from before, kept in this browser because the server only has the newest ones. */
async function again0() { const r = run(); if (!r) return; try { const k = JSON.parse(localStorage.getItem(KEY + '-run')); if (k.id === r.run) runs[k.id] = await unpack(Uint8Array.from(atob(k.gz), x => x.charCodeAt(0)), k.top, k.wide, k.tall, k.by); } catch { /* said on the page */ } }

// ---------- the paths in the forecasts ----------
const ROUTES = { one: 'Snow strictly north of the M4', mid: 'In between', two: 'Snow along the M4' }; let tracks = {};
$('from').onchange = () => { const t = tracks[$('from').value]; $('from').value = ''; if (t) change({ path: t, runPath: false }); };
async function forecasts() {
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw 0; return r.json(); }; let s; try { s = await get('https://raw.githubusercontent.com/Handry-Outlook/HOCO-V2.0/new-year-data/snow.json'); } catch { s = await get('data/new-year/snow.json'); }
  for (const g in ROUTES) { const t = (s.track[g] || []).map(q => [+q[1].toFixed(3), +q[2].toFixed(3)]); if (t.length > 1) { tracks[g] = t; $('from').append(new Option(ROUTES[g], g)); } }
}
(async () => {
  say(); $('read').textContent = 'Loading the land heights…';
  const need = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r; };
  const [a, b, d] = await Promise.all([need('data/snow-draw/height.bin.gz').then(r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), need('data/snow-draw/coast.json').then(r => r.json()), need('data/new-year/coast.json').then(r => r.json())]);
  const box = (r) => { let e = -99, s = 99; for (let j = 0; j < r.length; j += 2) { e = Math.max(e, r[j]); s = Math.min(s, r[j + 1]); } return [e, s]; };
  high = new Uint8Array(a); rings = b.rings.filter(r => { const [e, s] = box(r); return e < 2.05 && s > 49.8; }); far = d.rings.slice(0, d.other); G = { lon: b.grid[0], lat: b.grid[1], dx: b.grid[2], dy: b.grid[3], nx: b.grid[4], ny: b.grid[5], m: b.metres };
  prepare(); await again0(); solve(); await document.fonts.ready; draw(); say(); forecasts().catch(() => { }); runList(); setInterval(() => { if (!document.hidden) runList(); }, 3e5);
})().catch(() => { $('read').textContent = 'The land heights could not be loaded. Refresh the page to try again.'; });
