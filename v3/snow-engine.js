// The maps drawn by hand (snow, gusts, thunderstorms): from what was drawn to the category of every 500 m square, and the maps themselves.
// Used by the drawing page (snow-draw.js) and by the map that visitors open (snow-view.js), so that both give the same.
// What is drawn is what a place at the usual height of its surroundings gets; higher and lower places move up or down from there,
// by how marginal the air is at that distance from the low.
export const INK = '#16233a', FONT = 'Inter, system-ui, sans-serif';
export const KINDS = [null, ['Risk of sleet or snow', '#c9d3ee'], ['Risk of 0–2 cm of snow', '#6fa3dc'], ['Risk of 2–4 cm of snow', '#1f4f9c'], ['Risk of 4–6 cm of snow', '#3a0f66'], ['Risk of over 6 cm of snow', '#ff4d9d']];
// The level behind the kinds goes by the logarithm of the snow: a step is 3.16 times as much, 2 cm is at 2.5, 4 cm at FOUR and 6 cm at SIX. HAND is what each kind is drawn as, and FROM
// and TO are the levels that the height of the land may move it to: one kind at most.
export const FOUR = 3.117, SIX = 3.47, HAND = [0, 1, 2, 2.8, 3.3, 3.8], FROM = [0, 0, .5, 1.5, 2.5, FOUR], TO = [1.499, 2.499, 3.116, 3.469, 4, 4], kind = (l) => l >= SIX ? 5 : l >= FOUR ? 4 : Math.min(3, Math.round(l));
// Gusts: a step of the level is 10 mph, and 40 mph is at .5. In the Met Office's 2 km ensemble for 1 January 2027 (54 fields, inland) the gusts are
// some 3.5% stronger for each 100 m above the land around, and 10% weaker for each 100 m below it.
export const GUSTS = [null, ['Risk of 40–50 mph gusts', '#d793bd'], ['Risk of 50–60 mph gusts', '#bd5a99'], ['Risk of 60–70 mph gusts', '#8a286d'], ['Risk of gusts over 70 mph', '#4a0a3a']];
// Thunderstorms: the categories and colours of HOCO's outlooks (manual-outlook.js). The height of the land does not matter here.
export const STORMS = [null, ...[['Low', '#67c6ac'], ['Slight', '#ffea00'], ['Enhanced', '#ff7a21'], ['Moderate', '#f91522'], ['High', '#b23cc7']].map(([n, c]) => [n + ' risk of thunderstorms', c])];
/** The three maps. ops: where D keeps what was drawn; short: the names in a key; none: a place outside every area. */
export const MAPS = {
  snow: { name: 'Snow', ops: 'ops', kinds: KINDS, short: ['Sleet or snow', '0–2 cm', '2–4 cm', '4–6 cm', 'Over 6 cm'], none: 'No snow risk on this map', hand: HAND, from: FROM, to: TO, kind, top: 4 },
  gust: { name: 'Gusts', ops: 'gust', kinds: GUSTS, short: ['40–50 mph', '50–60 mph', '60–70 mph', 'Over 70 mph'], none: 'No risk of 40 mph gusts on this map', hand: [0, 1, 2, 3, 4], from: [0, .5, .5, 1.5, 2.5], to: [1.499, 2.499, 3.499, 4.4, 4.4], kind: (l) => Math.min(4, Math.round(l)), top: 4.4 },
  storm: { name: 'Thunderstorms', ops: 'storm', kinds: STORMS, short: ['Low', 'Slight', 'Enhanced', 'Moderate', 'High'], none: 'No thunderstorm risk on this map' },
};
/** The snow map as it was until the over 6 cm category came, with over 4 cm as its highest: for graphics published before that, so that they stay as they were. */
const NOW = MAPS.snow, BEFORE = { ...NOW, kinds: [...KINDS.slice(0, 4), ['Risk of over 4 cm of snow', '#3a0f66']], short: [...NOW.short.slice(0, 3), 'Over 4 cm'], hand: [0, 1, 2, 2.8, 3.55], from: [0, 0, .5, 1.5, 2.5], to: [1.499, 2.499, 3.116, 4, 4], kind: (l) => l >= FOUR ? 4 : Math.min(3, Math.round(l)) };
export function scale(old) { MAPS.snow = old ? BEFORE : NOW; TINTS.snow = tint(MAPS.snow.kinds); }
export const TORNADO = 'Risk of tornado';
/** The maps that something was drawn on. */
export const used = () => Object.keys(MAPS).filter(k => D[MAPS[k].ops].length || (k === 'storm' && D.torn.length));
/** Black or white, whichever is easier to read on a colour. */
export const onto = (col) => { const [r, g, b] = [1, 3, 5].map(i => (parseInt(col.slice(i, i + 2), 16) / 255) ** 2.2); return .2126 * r + .7152 * g + .0722 * b > .215 ? INK : '#fff'; };
export const AREAS = [['England and Wales', [-6.1, 49.95, 2, 55.85]], ['Southern England and Wales', [-5.75, 50, 1.95, 53.6]], ['Northern England and the Midlands', [-4.6, 52, 1, 55.6]], ['Scotland', [-7.8, 54.6, -.6, 60.8]], ['The UK and Ireland', [-10.7, 49.9, 2.1, 60.9]]];
export const PLACES = [['London', -.12, 51.51], ['Birmingham', -1.9, 52.48], ['Cardiff', -3.18, 51.48], ['Manchester', -2.24, 53.48], ['Edinburgh', -3.19, 55.95], ['Glasgow', -4.25, 55.86], ['Belfast', -5.93, 54.6], ['Dublin', -6.26, 53.35], ['Newcastle', -1.61, 54.98], ['Bristol', -2.59, 51.45], ['Norwich', 1.3, 52.63], ['Plymouth', -4.14, 50.38], ['Leeds', -1.55, 53.8], ['Inverness', -4.22, 57.48], ['Aberdeen', -2.1, 57.15], ['Oxford', -1.26, 51.75], ['Southampton', -1.4, 50.91], ['Cambridge', .12, 52.2], ['Nottingham', -1.15, 52.95], ['Aberystwyth', -4.08, 52.41], ['Cork', -8.47, 51.9], ['Galway', -9.05, 53.27], ['Exeter', -3.53, 50.72], ['Canterbury', 1.08, 51.28], ['Swansea', -3.94, 51.62], ['Lincoln', -.54, 53.23], ['Carlisle', -2.94, 54.89], ['Brighton', -.14, 50.83], ['Hereford', -2.72, 52.06], ['Swindon', -1.78, 51.56], ['Liverpool', -2.98, 53.41], ['Bangor', -4.13, 53.23], ['York', -1.08, 53.96], ['Ipswich', 1.15, 52.06], ['Stornoway', -6.39, 58.21], ['Brecon', -3.39, 51.95], ['Buxton', -1.91, 53.26], ['Reading', -.97, 51.45], ['Luton', -.42, 51.88], ['Bath', -2.36, 51.38], ['Gloucester', -2.24, 51.86], ['Shrewsbury', -2.75, 52.71], ['Peterborough', -.24, 52.57], ['Taunton', -3.1, 51.02], ['Salisbury', -1.8, 51.07]];
// Smaller places: where there is room, so more of them as you zoom in.
export const TOWNS = [['Milton Keynes', -.76, 52.04], ['Northampton', -.9, 52.24], ['Leicester', -1.13, 52.64], ['Coventry', -1.51, 52.41], ['Worcester', -2.22, 52.19], ['Cheltenham', -2.08, 51.9], ['Stoke-on-Trent', -2.18, 53], ['Derby', -1.48, 52.92], ['Sheffield', -1.47, 53.38], ['Hull', -.34, 53.74], ['Portsmouth', -1.09, 50.8], ['Bournemouth', -1.88, 50.72], ['Weymouth', -2.45, 50.61], ['Yeovil', -2.63, 50.94], ['Barnstaple', -4.06, 51.08], ['Truro', -5.05, 50.26], ['Penzance', -5.54, 50.12], ['Newquay', -5.07, 50.41], ['Bude', -4.54, 50.83], ['Launceston', -4.36, 50.64], ['Okehampton', -4, 50.74], ['Torquay', -3.53, 50.46], ['Tiverton', -3.49, 50.9], ['Minehead', -3.48, 51.2], ['Weston-super-Mare', -2.97, 51.35], ['Wells', -2.65, 51.21], ['Frome', -2.32, 51.23], ['Shaftesbury', -2.2, 51], ['Dorchester', -2.44, 50.71], ['Chippenham', -2.12, 51.46], ['Marlborough', -1.73, 51.42], ['Devizes', -1.99, 51.35], ['Newbury', -1.32, 51.4], ['Basingstoke', -1.09, 51.27], ['Andover', -1.48, 51.21], ['Winchester', -1.31, 51.06], ['Newport (IoW)', -1.29, 50.7], ['Chichester', -.78, 50.84], ['Guildford', -.57, 51.24], ['Aldershot', -.76, 51.25], ['Crawley', -.19, 51.11], ['Horsham', -.33, 51.06], ['Tunbridge Wells', .26, 51.13], ['Sevenoaks', .19, 51.27], ['Hastings', .57, 50.86], ['Eastbourne', .28, 50.77], ['Ashford', .87, 51.15], ['Maidstone', .52, 51.27], ['Dover', 1.31, 51.13], ['Margate', 1.39, 51.38], ['Southend', .71, 51.54], ['Chelmsford', .47, 51.74], ['Colchester', .9, 51.89], ['Stevenage', -.2, 51.9], ['St Albans', -.34, 51.75], ['Watford', -.4, 51.66], ['High Wycombe', -.75, 51.63], ['Aylesbury', -.81, 51.82], ['Bicester', -1.15, 51.9], ['Banbury', -1.34, 52.06], ['Witney', -1.49, 51.79], ['Stow-on-the-Wold', -1.72, 51.93], ['Cirencester', -1.97, 51.72], ['Stroud', -2.22, 51.75], ['Evesham', -1.95, 52.09], ['Stratford-upon-Avon', -1.71, 52.19], ['Warwick', -1.58, 52.28], ['Rugby', -1.26, 52.37], ['Kettering', -.72, 52.4], ['Bedford', -.47, 52.14], ['Huntingdon', -.18, 52.33], ['Ely', .26, 52.4], ['Bury St Edmunds', .71, 52.25], ['Thetford', .75, 52.41], ["King's Lynn", .4, 52.75], ['Cromer', 1.3, 52.93], ['Great Yarmouth', 1.73, 52.61], ['Lowestoft', 1.74, 52.48], ['Southwold', 1.67, 52.33], ['Skegness', .33, 53.14], ['Boston', -.03, 52.98], ['Grantham', -.64, 52.91], ['Newark', -.81, 53.08], ['Stamford', -.48, 52.65], ['Burton', -1.64, 52.8], ['Stafford', -2.12, 52.81], ['Telford', -2.45, 52.68], ['Wolverhampton', -2.13, 52.59], ['Kidderminster', -2.25, 52.39], ['Ludlow', -2.72, 52.37], ['Leominster', -2.74, 52.23], ['Ross-on-Wye', -2.58, 51.91], ['Monmouth', -2.72, 51.81], ['Abergavenny', -3.02, 51.82], ['Newport', -3, 51.59], ['Chepstow', -2.68, 51.64], ['Merthyr Tydfil', -3.38, 51.75], ['Ebbw Vale', -3.21, 51.78], ['Bridgend', -3.58, 51.5], ['Neath', -3.8, 51.66], ['Llandovery', -3.8, 51.99], ['Carmarthen', -4.31, 51.86], ['Llanelli', -4.16, 51.68], ['Tenby', -4.7, 51.67], ['Haverfordwest', -4.97, 51.8], ['Fishguard', -4.98, 51.99], ['Cardigan', -4.66, 52.08], ['Lampeter', -4.08, 52.11], ['Builth Wells', -3.4, 52.15], ['Llandrindod Wells', -3.38, 52.24], ['Rhayader', -3.51, 52.3], ['Newtown', -3.31, 52.51], ['Welshpool', -3.15, 52.66], ['Machynlleth', -3.85, 52.59], ['Dolgellau', -3.89, 52.74], ['Bala', -3.6, 52.91], ['Wrexham', -2.99, 53.05], ['Chester', -2.89, 53.19], ['Llandudno', -3.83, 53.32], ['Holyhead', -4.63, 53.31], ['Pwllheli', -4.41, 52.89], ['Oswestry', -3.05, 52.86], ['Crewe', -2.44, 53.1], ['Preston', -2.7, 53.76], ['Blackpool', -3.05, 53.82], ['Lancaster', -2.8, 54.05], ['Kendal', -2.74, 54.33], ['Keswick', -3.13, 54.6], ['Penrith', -2.75, 54.66], ['Whitehaven', -3.59, 54.55], ['Skipton', -2.02, 53.96], ['Harrogate', -1.54, 53.99], ['Middlesbrough', -1.23, 54.57], ['Darlington', -1.55, 54.52], ['Durham', -1.57, 54.78], ['Whitby', -.61, 54.49], ['Scarborough', -.4, 54.28], ['Doncaster', -1.13, 53.52], ['Scunthorpe', -.65, 53.59], ['Grimsby', -.08, 53.57], ['Hexham', -2.1, 54.97], ['Alnwick', -1.71, 55.41], ['Berwick', -2, 55.77], ['Dumfries', -3.61, 55.07], ['Stranraer', -5.03, 54.9], ['Ayr', -4.63, 55.46], ['Hawick', -2.79, 55.42], ['Stirling', -3.94, 56.12], ['Perth', -3.43, 56.4], ['Dundee', -2.97, 56.46], ['Oban', -5.47, 56.41], ['Fort William', -5.1, 56.82], ['Aviemore', -3.83, 57.19], ['Braemar', -3.4, 57.01], ['Elgin', -3.32, 57.65], ['Ullapool', -5.16, 57.9], ['Wick', -3.09, 58.44], ['Portree', -6.19, 57.41], ['Derry', -7.32, 55], ['Omagh', -7.3, 54.6], ['Enniskillen', -7.64, 54.35], ['Newry', -6.34, 54.18], ['Sligo', -8.47, 54.27], ['Athlone', -7.94, 53.42], ['Limerick', -8.63, 52.66], ['Waterford', -7.11, 52.26], ['Wexford', -6.46, 52.34], ['Kilkenny', -7.25, 52.65], ['Killarney', -9.51, 52.06], ['Westport', -9.52, 53.8], ['Dundalk', -6.4, 54]];
// Km north of the low's path, and the height where half of what falls is snow there: from 165 members of five
// ensembles for 1 January 2027 (runs of 00z and 06z, 30 December 2026). SHARP, in metres, fits the Met Office's 2 km
// ensemble: about twice the snow 100 m above the land around, a quarter to a third of it 100 m below.
const LINE = [[-125, 690], [-75, 575], [-25, 470], [25, 360], [75, 245], [125, 210]], SHARP = 80, PER_DEGREE = 154, STEP = Math.log(3.16), MOST = 1.4;
export const FIRST = { cur: 'snow', ops: [], gust: [], storm: [], torn: [], lift: 100, path: [], runPath: false, over: false, how: 'area', size: 25, force: 100, air: 0, drop: false, buff: 1, name: 'Storm Eric', title: 'Storm Eric', sub: "Snow risk for New Year's Day, Friday 1 January 2027", foot: '', where: 0 };

export const runs = {};      // AROME's snow by run, once read
export let G, high, usual, mask, raw = false;      // grid, heights, the usual height around each place, land
export const C = {}, moved = {};      // what each place gets on the maps of snow and gusts, and how much the height moved
let rings, far;      // coasts
export const D = { ...FIRST }, setRaw = (x) => { raw = x; };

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
export const run = () => D.ops[0]?.run ? D.ops[0] : null;
/** What was drawn, 0 to 3, on Q: the run of AROME as it is, and soft edges on what is drawn by hand. And where that is. */
function drawn(ops, HAND) {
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
export function trail(c, p, closed) {
  c.beginPath(); if (p.length < 3) { c.moveTo(...p[0]); c.lineTo(...(p[1] || p[0])); return; }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (closed) { c.moveTo(...mid(p.at(-1), p[0])); p.forEach((q, i) => c.quadraticCurveTo(...q, ...mid(q, p[(i + 1) % p.length]))); c.closePath(); }
  else { c.moveTo(...p[0]); for (let i = 1; i < p.length - 1; i++) c.quadraticCurveTo(...p[i], ...(i === p.length - 2 ? p[i + 1] : mid(p[i], p[i + 1]))); }
}
/** Km from the path, above 0 to the north of it. */
export function away(lon, lat, P = D.path) {
  const kx = 111.2 * Math.cos(lat * Math.PI / 180); let best = 1e9;
  for (let i = 1; i < P.length; i++) {
    const ax = (P[i - 1][0] - lon) * kx, ay = (P[i - 1][1] - lat) * 111.2, ux = (P[i][0] - P[i - 1][0]) * kx, uy = (P[i][1] - P[i - 1][1]) * 111.2, k = Math.max(0, Math.min(1, -(ax * ux + ay * uy) / (ux * ux + uy * uy || 1)));
    best = Math.min(best, Math.hypot(ax + k * ux, ay + k * uy));
  }
  let i = 1; while (i < P.length - 1 && P[i][0] < lon) i++; const a = P[i - 1], b = P[i], t = Math.max(0, Math.min(1, (lon - a[0]) / (b[0] - a[0] || 1)));      // the path runs from west to east
  return lat >= a[1] + (b[1] - a[1]) * t ? best : -best;
}
/** The height where half of what falls is snow, so many km from the path. */
export function snowline(km) { let i = 1; while (i < LINE.length - 1 && km > LINE[i][0]) i++; const [a, b] = [LINE[i - 1], LINE[i]], t = Math.max(0, Math.min(1, (km - a[0]) / (b[0] - a[0]))); return a[1] + t * (b[1] - a[1]) + D.air * PER_DEGREE; }
export const has = () => D.path.length > 1;

export function solve(which) {
  if (!which) { solve('snow'); solve('gust'); return; } if (which === 'storm') return; const M = MAPS[which], ops = D[M.ops], F = C[which] ??= new Float32Array(G.nx * G.ny), { kind, from, to } = M, snow = which === 'snow'; F.fill(0); moved[which] = null;
  if (!ops.length) return; const { nx, ny } = G, qx = nx / 2, qy = ny / 2, wx = nx / 4, wy = ny / 4, [L, hand] = drawn(ops, M.hand);
  const at = new Float32Array(wx * wy), force = raw ? 0 : (snow ? D.force : D.lift) / 100, plain = snowline(75), gain = snow ? Math.log(D.buff) / STEP : 0;      // buff: so many times the snow, on the whole map
  if (snow) for (let y = 0; y < wy; y++) for (let x = 0; x < wx; x++) at[y * wx + x] = has() ? snowline(away(G.lon + (x * 4 + 1.5) * G.dx, G.lat - (y * 4 + 1.5) * G.dy)) : plain;
  let up = 0, down = 0, all = 0;
  for (let y = 0; y < ny; y++) {
    const q = Math.min(qy - 1.001, y / 2), j = q | 0, f = q - j, v = Math.max(0, Math.min(wy - 1.001, (y - 1.5) / 4)), m = v | 0, g = v - m;
    for (let x = 0; x < nx; x++) {
      const p = Math.min(qx - 1.001, x / 2), i = p | 0, e = p - i, a = j * qx + i, l0 = (1 - f) * ((1 - e) * L[a] + e * L[a + 1]) + f * ((1 - e) * L[a + qx] + e * L[a + qx + 1]); if (l0 < .02) continue; const l = Math.max(0, l0 + gain * Math.min(1, l0));
      const u = Math.max(0, Math.min(wx - 1.001, (x - 1.5) / 4)), n = u | 0, s = u - n, b = m * wx + n, get = (z) => (1 - g) * ((1 - s) * z[b] + s * z[b + 1]) + g * ((1 - s) * z[b + wx] + s * z[b + wx + 1]);
      const k = y * nx + x, h = high[k] * G.m, r = get(usual), S = snow ? get(at) : 0, more = !snow ? (35 + 10 * l) / 10 * (Math.exp((h > r ? .00035 : .001) * (h - r)) - 1) * force : Math.log((1 + Math.exp((S - r) / SHARP)) / (1 + Math.exp((S - h) / SHARP))) / STEP * force;
      let c = l + Math.max(-MOST, Math.min(MOST, more)) * Math.min(1, l); if (!(snow && D.drop) && l0 > .5 && hand[a] > .5) c = Math.max(c, Math.min(l0, 1)); if (hand[a] > .5) { const A = kind(l); c = Math.max(from[A], Math.min(to[A], c)); } F[k] = c = Math.max(0, Math.min(M.top, c));
      if (!(x & 1) && !(y & 1) && mask[a] && l >= .5) { all++; const A = kind(l), B = kind(c); if (B > A) up++; else if (B < A) down++; }
    }
  }
  if (all) moved[which] = [Math.round(up / all * 100), Math.round(down / all * 100)];
}

/** The kind that a point of the grid gets on one of the maps, and whether it is inside a tornado line. */
const probe = () => plate(1, 1), inQ = (p) => p.map(([a, b]) => [(a - G.lon) / G.dx / 2, (G.lat - b) / G.dy / 2]);
export function level(which, lon, lat) {
  if (which !== 'storm') { const x = Math.round((lon - G.lon) / G.dx), y = Math.round((G.lat - lat) / G.dy); return MAPS[which].kind(C[which][y * G.nx + x]); }
  const c = probe(), [[x, y]] = inQ([[lon, lat]]); let k = 0; c.lineCap = c.lineJoin = 'round';
  for (const o of D.storm) { trail(c, inQ(o.p), !o.w); if (o.w) c.lineWidth = o.w; if (o.w ? c.isPointInStroke(x, y) : c.isPointInPath(x, y)) k = o.k && !o.r ? Math.max(k, o.k) : o.k; } return k;
}
export const twister = (lon, lat) => { const c = probe(), [[x, y]] = inQ([[lon, lat]]); return D.torn.some(o => { trail(c, inQ(o.p), true); return c.isPointInPath(x, y); }); };

// ---------- the map ----------
export const rad = Math.PI / 180, my = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * rad / 2)) / rad;
export function view(w, h, [lon0, lat0, lon1, lat1]) {
  const k = Math.min(w / (lon1 - lon0), h / (my(lat1) - my(lat0))), cx = (lon0 + lon1) / 2, cy = (my(lat0) + my(lat1)) / 2;
  return { w, h, k, x: (lon) => w / 2 + (lon - cx) * k, y: (lat) => h / 2 - (my(lat) - cy) * k, lon: (px) => cx + (px - w / 2) / k, lat: (py) => (2 * Math.atan(Math.exp((cy - (py - h / 2) / k) * rad)) - Math.PI / 2) / rad };
}
const land = (c, v, R) => { c.beginPath(); for (const r of R) { for (let j = 0; j < r.length; j += 2) c[j ? 'lineTo' : 'moveTo'](v.x(r[j]), v.y(r[j + 1])); c.closePath(); } };
const halo = (c, t, x, y, col, wide) => { c.lineJoin = 'round'; c.lineWidth = wide; c.strokeStyle = '#ffffffe0'; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
const tint = (kinds) => [[241, 243, 240], ...kinds.slice(1).map(k => [1, 3, 5].map(i => parseInt(k[1].slice(i, i + 2), 16)))], TINTS = { snow: tint(KINDS), gust: tint(GUSTS), storm: tint(STORMS) };
/** The areas of the thunderstorm map with sharp edges at any zoom: each category over the one below it. */
function areas(c, v, sharp) {
  const W = Math.round(v.w * sharp), H = Math.round(v.h * sharp), m = plate(W, H); c.save(); c.globalCompositeOperation = 'multiply'; const flat = plate(W, H);
  for (let k = 1; k < STORMS.length; k++) {
    if (!D.storm.some(o => o.k >= k)) break; m.setTransform(1, 0, 0, 1, 0, 0); m.globalCompositeOperation = 'source-over'; m.clearRect(0, 0, W, H); m.setTransform(sharp, 0, 0, sharp, 0, 0); m.lineCap = m.lineJoin = 'round'; m.fillStyle = m.strokeStyle = STORMS[k][1];
    for (const o of D.storm) {
      if (o.k < k && o.k && !o.r) continue; m.globalCompositeOperation = o.k < k ? 'destination-out' : 'source-over'; trail(m, o.p.map(([a, b]) => [v.x(a), v.y(b)]), !o.w);
      if (o.w) { m.lineWidth = o.w / 111.2 * v.k / Math.cos(o.p[0][1] * rad); m.stroke(); } else m.fill();
    }
    flat.globalCompositeOperation = 'source-over'; flat.drawImage(m.canvas, 0, 0);
  }
  c.drawImage(flat.canvas, 0, 0, v.w, v.h); c.restore();
}
export function paint(c, v, s, sharp, which = 'snow') {
  const F = C[which], TINT = TINTS[which], kind = MAPS[which].kind;
  const W = Math.round(v.w * sharp), H = Math.round(v.h * sharp), im = new ImageData(W, H), { nx, ny } = G, X = Float32Array.from({ length: W }, (_, i) => (v.lon((i + .5) / sharp) - G.lon) / G.dx), light = Math.min(2.4, 60 / v.k + .9);
  for (let j = 0, p = 0; j < H; j++) {
    const y = (G.lat - v.lat((j + .5) / sharp)) / G.dy, b = y | 0, f = y - b; if (y < 1 || y >= ny - 2) { p += W * 4; continue; }
    for (let i = 0; i < W; i++, p += 4) {
      const x = X[i]; if (x < 1 || x >= nx - 2) continue; const a = x | 0, e = x - a, k = b * nx + a, c0 = F ? (1 - f) * ((1 - e) * F[k] + e * F[k + 1]) + f * ((1 - e) * F[k + nx] + e * F[k + nx + 1]) : 0;
      const slope = (1 - f) * (high[k + 1] - high[k - 1] + high[k + nx] - high[k - nx]) + f * (high[k + nx + 1] - high[k + nx - 1] + high[k + 2 * nx] - high[k]), t = TINT[F ? kind(c0) : 0], q = Math.max(.72, Math.min(1.1, 1 - slope * G.m / 700 * light));
      im.data[p] = t[0] * q; im.data[p + 1] = t[1] * q; im.data[p + 2] = t[2] * q; im.data[p + 3] = 255;
    }
  }
  const o = document.createElement('canvas'); o.width = W; o.height = H; o.getContext('2d').putImageData(im, 0, 0);
  c.fillStyle = '#d3e0eb'; c.fillRect(0, 0, v.w, v.h); land(c, v, far); c.fillStyle = '#e4e8e9'; c.fill('evenodd'); c.lineWidth = .8 * s; c.strokeStyle = '#8b99a8'; c.stroke();
  c.save(); land(c, v, rings); c.clip('evenodd'); c.drawImage(o, 0, 0, v.w, v.h); if (which === 'storm') areas(c, v, sharp); c.restore(); land(c, v, rings); c.lineWidth = .9 * s; c.strokeStyle = '#5b6b80'; c.stroke();
}
/** A dotted line around the areas with a risk of a tornado. */
export function dots(c, q, s, closed = true) {
  c.save(); c.lineCap = c.lineJoin = 'round'; trail(c, q, closed); c.setLineDash([.01, 9.5 * s]); c.lineWidth = 7.5 * s; c.strokeStyle = '#fff'; c.stroke(); c.lineWidth = 4.8 * s; c.strokeStyle = '#111'; c.stroke(); c.restore();
}
export function marks(c, v, s, page, which = 'snow') {
  const used = page ? [[80, 20, 80], [80, 42, 80]] : [], free = (x, y, r) => !used.some(u => Math.abs(u[0] - x) < u[2] + r && Math.abs(u[1] - y) < 17 * s); c.textBaseline = 'middle'; c.textAlign = 'center';
  if (which === 'storm') for (const o of D.torn) {
    const q = o.p.map(([a, b]) => [v.x(a), v.y(b)]); dots(c, q, s); c.font = `800 ${15 * s}px ${FONT}`; const wide = c.measureText(TORNADO).width / 2, ys = q.map(p => p[1]), t = q[ys.indexOf(Math.min(...ys))], b = q[ys.indexOf(Math.max(...ys))], mid = [q.reduce((n, p) => n + p[0], 0) / q.length, q.reduce((n, p) => n + p[1], 0) / q.length];
    const at = [[t[0], t[1] - 17 * s], [b[0], b[1] + 18 * s], mid].map(([x, y]) => [Math.max(wide + 8 * s, Math.min(v.w - wide - 8 * s, x)), y]).find(([x, y]) => y > 14 * s && y < v.h - 14 * s && free(x, y, wide));
    if (at && q.some(p => p[0] > 0 && p[0] < v.w && p[1] > 0 && p[1] < v.h)) { halo(c, TORNADO, ...at, INK, 5 * s); used.push([...at, wide]); }
  }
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
/** The bytes of one run as a picture on Q. */
export async function unpack(gz, top, wide, tall, by) {
  const b = new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), c = plate(G.nx / 2, G.ny / 2), im = c.createImageData(wide, tall);
  c.fillStyle = '#000'; c.fillRect(0, 0, G.nx / 2, G.ny / 2); for (let i = 0; i < b.length; i++) { im.data[i * 4] = b[i] * 60 / by; im.data[i * 4 + 3] = 255; } c.putImageData(im, 0, top); return c.canvas;
}
/** Where a run that was loaded comes from, for the small print. */
export function source(o) {
  const f = (t, x) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...x }).format(new Date(t.replace(/T(\d\d)Z$/, 'T$1:00Z'))), day = (t) => f(t, { day: 'numeric', month: 'short' }), at = (t) => f(t, { hour: '2-digit', minute: '2-digit', hour12: false });
  return o.member ? `one member of ${o.data} (${o.member})` : o.best ? `HOCO's most probable snow forecast of ${at(o.made)} on ${day(o.made)} (${o.best}, ${o.odds}%)` : `Météo-France's AROME of ${o.run.slice(11, 13)}z ${day(o.run)}, with its snow up to ${at(o.until)} on ${day(o.until)}`;
}
/** What the slider did to the snow of a run that was loaded, for the small print. */
export const turned = () => D.buff === 1 ? '' : `, snow × ${D.buff}`;
/** A map of snow as a run to load, packed: cm(lon, lat) is the snow there, below 0 where the map has nothing. As areas() in scripts/snow-draw/arome.py: what a place
 *  at the usual height around it would get, with the map's own hills and valleys taken out, because solve() puts the height back: 86% of the places get the map's own category. */
export async function pack(cm, path) {
  const { nx, ny } = G, top = 555, wide = nx / 2, tall = ny / 2 - top, by = 60, z = new Float32Array(wide * tall), wx = nx / 4, plain = snowline(75) - D.air * PER_DEGREE;
  for (let y = 0; y < tall; y++) for (let x = 0; x < wide; x++) {
    const Y = (y + top) * 2, lon = G.lon + (x * 2 + .5) * G.dx, lat = G.lat - (Y + .5) * G.dy, v = cm(lon, lat); if (v < .05) continue;
    const S = path.length > 1 ? snowline(away(lon, lat, path)) - D.air * PER_DEGREE : plain, k = Y * nx + x * 2, h = (high[k] + high[k + 1] + high[k + nx] + high[k + nx + 1]) / 4 * G.m, r = usual[(Y >> 2) * wx + (x >> 1)];
    const move = Math.max(-MOST, Math.min(MOST, Math.log((1 + Math.exp((S - r) / SHARP)) / (1 + Math.exp((S - h) / SHARP))) / STEP)), c = 1 + Math.log(v / .35) / STEP;
    z[y * wide + x] = Math.max(0, Math.min(4, c - move)) * Math.max(0, Math.min(1, (c + .4) / .6));
  }
  blur(z, wide, tall, 1, 2); const b = Uint8Array.from(z, a => Math.round(Math.max(0, Math.min(4, a)) * by));
  return { top, wide, tall, by, gz: new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()) };
}
/** The heights of the land and the coasts. */
export async function land0() {
  const need = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r; };
  const [a, b, d] = await Promise.all([need('data/snow-draw/height.bin.gz').then(r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), need('data/snow-draw/coast.json').then(r => r.json()), need('data/new-year/coast.json').then(r => r.json())]);
  const box = (r) => { let e = -99, s = 99; for (let j = 0; j < r.length; j += 2) { e = Math.max(e, r[j]); s = Math.min(s, r[j + 1]); } return [e, s]; };
  high = new Uint8Array(a); rings = b.rings.filter(r => { const [e, s] = box(r); return e < 2.05 && s > 49.8; }); far = d.rings.slice(0, d.other); G = { lon: b.grid[0], lat: b.grid[1], dx: b.grid[2], dy: b.grid[3], nx: b.grid[4], ny: b.grid[5], m: b.metres };
  prepare();
}
