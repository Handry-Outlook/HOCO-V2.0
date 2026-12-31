// New Year Watch, the scenarios left: snow on a 1 km grid, made by scripts/new-year/finesnow.py.
import { $, el, view, sheet, halo, page, ready, keep, clock, day, tip, open, started, LIVE, HERE, INK, SOFT, FONT, M, CHANCE } from './new-year.js?v=10';
import { lens, through, zoomable, whole } from './new-year-zoom.js?v=1';

const ROUTES = {
  one: { name: 'Strictly north of the M4', short: 'Strictly north', col: '#2f6db3', small: 'Snow for much of the land north of the motorway. Mostly rain along it and to the south.' },
  mid: { name: 'In between', short: 'In between', col: '#c78500', small: 'The snow only reaches parts of the M4: 1 cm or more on 20 to 60% of the land within 15 km of it.' },
  two: { name: 'Along the M4 and around it', short: 'Along the M4', col: '#c8443c', small: 'Snow on most of it: 1 cm or more on at least 60% of the land within 15 km of the motorway.' },
  none: { name: 'No widespread snow', short: 'No snow', col: '#7d8a99', small: 'Either the low stays too far south and it is mostly dry here, or it is too mild and it rains. Some hills can still get snow.' },
};
const IDS = Object.keys(ROUTES), SNOWY = IDS.slice(0, 3);
const DEPTH = [[.5, '#d5eff6'], [1, '#aedfed'], [2, '#7fcae0'], [4, '#4db0cf'], [6, '#258cb2'], [10, '#106988'], [15, '#083f57']];
const AREAS = [['All of the area', [-5.2, 50.25, 1.8, 53.05]], ['South Wales', [-4.35, 51.2, -2.55, 52.05]], ['Bristol, Bath and Swindon', [-3.05, 51.1, -1.55, 51.75]], ['Cotswolds and Oxford', [-2.5, 51.4, -.9, 52.2]], ['London and the Thames Valley', [-1.5, 51.05, .45, 51.95]], ['Kent and East Anglia', [-.6, 50.75, 1.8, 53]]];
const FIRST = ['Bristol', 'London', 'Birmingham', 'Cardiff', 'Oxford', 'Norwich', 'Swindon', 'Canterbury', 'Cambridge', 'Reading', 'Brecon', 'Hereford', 'Bath', 'Gloucester'];      // named first where there is little room
const WORDS = { likely: 'Most probable snow', over1: 'Chance of 1 cm or more', over5: 'Chance of 5 cm or more' }, KINDS = { fall: 'falling', lie: 'settling' };
const FORM = 4;
let S, blob, relief, coast, base, news = null, versions = [], seen = '',      // seen: the update that is shown, '' for the newest
  what = 'likely', kind = 'fall', zoom = 0;

function land(c, v) { c.beginPath(); for (const r of coast.rings) { for (let j = 0; j < r.length; j += 2) c[j ? 'lineTo' : 'moveTo'](v.x(r[j]), v.y(r[j + 1])); c.closePath(); } }
const field = (g, k, w) => { const n = S.grid[4] * S.grid[5], i = S.layers.indexOf(`${g}-${k}-${w}`); return i < 0 ? null : blob.subarray(i * n, (i + 1) * n); };
const scale = (w) => w === 'likely' ? DEPTH : CHANCE, by = (w) => w === 'likely' ? 10 : 1;
const rgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function hills() {      // light from the north-west
  const [, , , , nx, ny] = S.grid, n = nx * ny, h = blob.subarray((S.layers.length - 1) * n), o = new Float32Array(n).fill(1);
  for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) { const i = y * nx + x, d = (h[i + 1] - h[i - 1] + h[i + nx] - h[i - nx]) * 4; o[i] = Math.max(.7, Math.min(1.09, 1 - d / 900)); }
  return o;
}
/** Every pixel by itself: the depth or chance there, in steps, on shaded hills. */
function ground(c, v, z, w, sharp) {
  const W = Math.round(v.w * sharp), H = Math.round(v.h * sharp), im = new ImageData(W, H), [lon0, lat0, dx, dy, nx, ny] = S.grid, Q = scale(w).map(([a, b]) => [a * by(w), rgb(b)]);
  const X = Float32Array.from({ length: W }, (_, i) => Math.max(0, Math.min(nx - 1.001, (v.lon((i + .5) / sharp) - lon0) / dx)));
  for (let j = 0, p = 0; j < H; j++) {
    const y = Math.max(0, Math.min(ny - 1.001, (lat0 - v.lat((j + .5) / sharp)) / dy)), b = y | 0, f = y - b;
    for (let i = 0; i < W; i++, p += 4) {
      const a = X[i] | 0, e = X[i] - a, k = b * nx + a, mix = (q) => (1 - f) * ((1 - e) * q[k] + e * q[k + 1]) + f * ((1 - e) * q[k + nx] + e * q[k + nx + 1]);
      const t = mix(z), s = mix(relief); let col = [240, 242, 239]; for (const [q, r] of Q) { if (t >= q) col = r; else break; }
      im.data[p] = col[0] * s; im.data[p + 1] = col[1] * s; im.data[p + 2] = col[2] * s; im.data[p + 3] = 255;
    }
  }
  const cv = el('canvas', { width: W, height: H }); cv.getContext('2d').putImageData(im, 0, 0);
  c.fillStyle = '#d3e0eb'; c.fillRect(0, 0, v.w, v.h); c.save(); land(c, v); c.clip('evenodd'); c.drawImage(cv, 0, 0, v.w, v.h); c.restore();
}
function read(z, lon, lat) { const [lon0, lat0, dx, dy, nx, ny] = S.grid, i = Math.round((lon - lon0) / dx), j = Math.round((lat0 - lat) / dy); return i < 0 || j < 0 || i >= nx || j >= ny ? null : z[j * nx + i]; }
const cm = (v) => v < .5 ? '0' : v < 1 ? '<1' : String(Math.round(v)), value = (p, g, k, w) => !p[g] ? '' : w === 'likely' ? cm(p[g][k][0][1]) : p[g][k][w === 'over1' ? 1 : 2] + '%';
function map(c, v, g, w, k, s = 1, sharp = 2) {
  const z = field(g, k, w); if (!z) return; c.save(); c.beginPath(); c.rect(0, 0, v.w, v.h); c.clip();
  ground(c, v, z, w, sharp); land(c, v); c.lineWidth = .9 * s; c.strokeStyle = '#64758b'; c.stroke();
  const line = (q) => { c.beginPath(); q.forEach(([a, b], i) => c[i ? 'lineTo' : 'moveTo'](v.x(a), v.y(b))); };
  c.lineJoin = c.lineCap = 'round'; line(S.m4); c.lineWidth = 5 * s; c.strokeStyle = '#fff'; c.stroke(); c.lineWidth = 2.4 * s; c.strokeStyle = '#1b4fa3'; c.stroke();
  const T = (S.track[g] || []).map(q => [q[1], q[2]]), used = s === 1 ? [[80, 20, 80], [80, 42, 80]] : [], free = (x, y, r) => !used.some(u => Math.abs(u[0] - x) < u[2] + r && Math.abs(u[1] - y) < 17 * s);
  const seen = T.length > 1 && T.map(q => [v.x(q[0]), v.y(q[1])]);
  if (seen) { c.setLineDash([9 * s, 7 * s]); line(T); c.lineWidth = 4.5 * s; c.strokeStyle = '#ffffffcc'; c.stroke(); c.lineWidth = 2.2 * s; c.strokeStyle = '#1a2a44'; c.stroke(); c.setLineDash([]); }
  c.textBaseline = 'middle'; c.textAlign = 'center';
  const r = S.m4.map(([a, b]) => [v.x(a), v.y(b)]).filter(([x, y]) => x > 24 * s && x < v.w - 24 * s && y > 14 * s && y < v.h - 14 * s), m = r[Math.floor(r.length * .72)] || r[0];
  if (m) { c.fillStyle = '#1b4fa3'; c.beginPath(); c.roundRect(m[0] - 15 * s, m[1] - 9 * s, 30 * s, 18 * s, 4 * s); c.fill(); c.font = `800 ${11.5 * s}px ${FONT}`; c.fillStyle = '#fff'; c.fillText('M4', m[0], m[1] + .5 * s); used.push([m[0], m[1], 17 * s]); }
  if (seen) for (let x = v.w * .3; x < v.w * .95; x += v.w * .08) {      // the name of the track, where there is room for it
    const i = seen.findIndex((q, n) => n && seen[n - 1][0] <= x && q[0] > x); if (i < 1) continue; const [a, b] = [seen[i - 1], seen[i]], y = a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]) + 14 * s;
    if (y > v.h - 12 * s || y < 12 * s || !free(x, y, 40 * s)) continue; c.font = `800 ${11.5 * s}px ${FONT}`; halo(c, 'Path of the low', x, y, '#1a2a44', '#ffffffe6', 4 * s); used.push([x, y, 46 * s]); break;
  }
  for (const p of [...S.places].sort((a, b) => (FIRST.indexOf(a.name) + 99) % 99 - (FIRST.indexOf(b.name) + 99) % 99)) {
    const [x, y] = [v.x(p.at[0]), v.y(p.at[1])]; if (x < 34 * s || x > v.w - 34 * s || y < 20 * s || y > v.h - 14 * s) continue;
    const t = value(p, g, k, w); c.font = `800 ${13 * s}px ${FONT}`; const n = c.measureText(t).width; c.font = `600 ${11.5 * s}px ${FONT}`; const wide = Math.max(n, c.measureText(p.name).width) / 2;
    if (!free(x, y - 8 * s, wide) || !free(x, y + 8 * s, wide)) continue; used.push([x, y - 8 * s, wide], [x, y + 8 * s, wide]);
    halo(c, p.name, x, y - 7 * s, INK, '#ffffffd9', 3.5 * s); c.font = `800 ${13 * s}px ${FONT}`; halo(c, t, x, y + 7.5 * s, INK, '#ffffffd9', 3.5 * s);
  }
  c.restore();
}
const hour = (h) => clock(new Date(Date.parse(S.start) + h * 36e5));
const cross = (g) => S.cross[g] ? S.cross[g][0] : null;
const about = (g) => [S.when[g] && `Most of it falls from ${hour(S.when[g][0])} to ${hour(S.when[g][1])} on 1 January.`, cross(g) && `The low crosses 2°W at about ${cross(g).toFixed(1)}°N.`].filter(Boolean).join(' ');
const key = (w) => scale(w).map(([a, col], i, q) => { const x = el('i'); x.style.background = col; return el('span', {}, x, a + (i === q.length - 1 ? '+' : '') + (i ? '' : w === 'likely' ? ' cm' : '%')); });
const boxOf = () => AREAS[zoom][1];
function say() {
  const a = cross('one'), b = cross('two'), km = a && b ? Math.round((a - b) * 111 / 5) * 5 : 0;
  return (km >= 20 ? `The low's track differs by about ${km} km between the most northern and the most southern of the three snowy scenarios. ` : 'Three snowy scenarios are left. ') + `In ${S.odds.none}% of the forecasts there is no widespread snow: the low stays too far south, or it rains.`;
}
// the forecast: the member that agrees most with the others on the most likely snowy scenario; in older updates the middle value of that scenario
const leading = () => S.best?.route || SNOWY.filter(g => S.layers.includes(`${g}-fall-likely`)).sort((a, b) => S.odds[b] - S.odds[a])[0];
const top = () => S.best ? 'best' : leading();
const range = (q) => { const [a, , b] = q.map(cm); return a === b ? `(${a})` : `(${a}–${b})`; };
const bestWhen = () => { const w = S.best?.when || S.when[leading()]; return `Midnight on 1 January to 06:00 on 2 January.${w ? ` Most of it falls from ${hour(w[0])} to ${hour(w[1])}${w[0] >= 24 ? ' on 2 January' : w[1] > 24 ? ' the next day' : ''}.` : ''}`; };
function best() {
  const g = leading(); $('best').hidden = !g; if (!g) return; const R = ROUTES[g], b = S.best, none = S.odds.none > S.odds[g];
  if (b) S.track.best = b.track || S.track[g];
  $('bestSay').textContent = `${none ? `No widespread snow is still the most likely single outcome, at ${S.odds.none}%. If it does snow, the most likely scenario is` : 'The most likely scenario is'} “${R.name}”, at ${S.odds[g]}%. ` + (b ? `The map is the one forecast in it that agrees most with the others.` : 'The map is the middle value of the forecasts in it.') + (S.odds[g] < 50 ? ' That is less than an even chance, so expect changes.' : '');
  $('bestName').textContent = `Snow that ${kind === 'fall' ? 'falls' : 'settles'}, cm${seen ? ` (update of ${stamp(S.made)})` : ''}`; $('bestWhen').textContent = bestWhen(); $('bestKey').replaceChildren(...key('likely'));
  const dl = el('dl'), put = (t, d) => dl.append(el('dt', { textContent: t }), el('dd', { textContent: d }));
  if (b) { put('Forecast shown', `${b.name}, member ${b.m}`); put('Agreement', `On average the others agree with it on ${b.agree}% of the land about whether 1 cm falls`); }
  put('Other scenarios', IDS.filter(i => i !== g).map(i => `${ROUTES[i].short} ${S.odds[i]}%`).join(', '));
  $('bestSide').style.setProperty('--c', R.col); $('bestSide').replaceChildren(el('h3', { textContent: R.name }), el('p', { className: 'big', textContent: S.odds[g] + '%' }), el('p', { className: 'who', textContent: `${S.count[g]} of ${S.members} forecasts, each ensemble counted the same` }), dl);
  $('bestHead').textContent = `Place by place: snow that ${kind === 'fall' ? 'falls' : 'settles'}`;
  $('bestSpots').replaceChildren(...S.places.map(p => { const q = p[top()][kind][0]; return el('li', {}, p.name, el('b', { textContent: cm(q[1]) + ' cm' }), el('span', { textContent: range(q) })); }));
  for (const x of $('bestKind').children) x.setAttribute('aria-pressed', x.dataset.k === kind);
}
$('bestKind').onclick = (e) => { const b = e.target.closest('button'); if (b) $('snowKind').querySelector(`[data-k=${b.dataset.k}]`).click(); };
$('saveBest').onclick = async () => {
  await ready(); const g = leading(), W = 1600, mh = 1000, rows = Math.ceil(S.places.length / 3), H = 196 + 170 + mh + 90 + rows * 40 + 112, P = page(W, H, 'Storm Eric: most probable snow forecast' + (seen ? ' (earlier update)' : ''), S.made), { c, F, text } = P, R = ROUTES[g];
  c.fillStyle = R.col; c.fillRect(M, 226, 12, 104); F(900, 62); text(S.odds[g] + '%', M + 32, 278, INK); const x1 = M + 32 + c.measureText(S.odds[g] + '%').width + 24; F(800, 34); text(R.name, x1, 264, INK);
  const others = `The most likely ${S.odds.none > S.odds[g] ? 'snowy ' : ''}scenario. Others: ` + IDS.filter(i => i !== g).map(i => `${ROUTES[i].short.toLowerCase()} ${S.odds[i]}%`).join(', '); P.fit(500, 23, others, W - M - x1); text(others, x1, 300, SOFT);
  F(700, 24); text(`Snow that ${kind === 'fall' ? 'falls' : 'settles'} (cm). ${bestWhen()}`, M + 32, 332, INK);
  c.save(); c.translate(0, 356); map(c, seenBy(W, mh), top(), 'likely', kind, 1.9, 1); c.restore();
  let y = 356 + mh + 44; F(600, 22); let q = W - M; for (const [v, col] of DEPTH.slice().reverse()) { const t = v + (v === DEPTH.at(-1)[0] ? '+' : ''); text(t, q, y, INK, 'right'); q -= c.measureText(t).width + 8; c.fillStyle = col; c.fillRect(q - 34, y - 18, 34, 20); q -= 50; }
  F(800, 26); text('Place by place, with the low to high range', M, y, INK); const cw = (W - 2 * M - 80) / 3;
  S.places.forEach((p, k) => { const x = M + Math.floor(k / rows) * (cw + 40), Y = y + 48 + k % rows * 40, v = p[top()][kind][0]; if (k % rows % 2 === 0) { c.fillStyle = '#f1f5f9'; c.fillRect(x - 8, Y - 27, cw + 16, 40); } F(600, 23); text(p.name, x, Y, INK); F(800, 23); text(cm(v[1]) + ' cm', x + cw - 110, Y, INK, 'right'); F(500, 21); text(range(v), x + cw, Y, SOFT, 'right'); });
  const foot = (t, Y) => { P.fit(500, 19, t, W - 2 * M); text(t, M, Y, SOFT); };
  foot((S.best ? `The map is the one forecast that agrees most with the ${S.count[g]} in this scenario (${S.best.name}, member ${S.best.m})` : `The map is the middle value of the ${S.count[g]} forecasts in this scenario`) + `, out of ${S.members} in all.`, H - 78);
  foot('1 km squares, partly estimated from the height of the land. Small changes in the track make a big difference.', H - 51);
  foot(`Contains data from ${S.models.map(m => m.name).join(', ')}`, H - 24);
  keep(P.cv, '-snow-forecast' + (seen ? '-update-' + seen.slice(0, 16).replace(/[T:]/g, '-') : ''));
};
const Z = lens((fast) => draw(fast), 10), seenBy = (w, h) => through(view(w, h, boxOf(), false), Z);      // one lens: the four maps move together
function draw(fast = false) {
  const sharp = fast ? .7 : 2;
  if (!fast) best();
  for (const g of SNOWY) { const cv = $('snow-' + g); if (cv) { const [c, w, h] = sheet(cv); map(c, seenBy(w, h), g, what, kind, 1, sharp); cv.ariaLabel = `${WORDS[what]}, ${KINDS[kind]}: ${ROUTES[g].name}`; } }
  if (leading()) { const [c, w, h] = sheet($('snowBest')); map(c, seenBy(w, h), top(), 'likely', kind, 1, sharp); $('snowBest').ariaLabel = `Most probable snow forecast, ${KINDS[kind]}`; }
  const w2 = what === 'likely' ? 'over1' : what, [c, w, h] = sheet($('snowAll')); map(c, seenBy(w, h), 'all', w2, kind, 1, sharp);
  if (fast) return;
  $('snowAll').ariaLabel = `${WORDS[w2]}, ${KINDS[kind]}, over all forecasts`; $('snowAllSay').textContent = `${WORDS[w2]} ${KINDS[kind]}, the ones without snow included`;
  for (const k of $('snowRoutes').querySelectorAll('.one .key')) k.replaceChildren(...key(what)); $('snowAllKey').replaceChildren(...key(w2));
}
function build() {
  $('snow').hidden = false; $('snowSay').textContent = say();
  const ids = IDS; $('snowOdds').style.gridTemplateColumns = ids.map(i => `minmax(140px,${Math.max(S.odds[i], 1)}fr)`).join(' ');
  $('snowOdds').replaceChildren(...ids.map(i => { const x = el('div', {}, el('b', { textContent: S.odds[i] + '%' }), el('strong', { textContent: ROUTES[i].name }), el('small', { textContent: ROUTES[i].small })); x.style.setProperty('--c', ROUTES[i].col); return x; }));
  $('snowRoutes').querySelectorAll('.one').forEach(f => f.remove()); $('snowRoutes').prepend(...SNOWY.filter(g => S.layers.includes(`${g}-fall-likely`)).map(g => {
    const t = el('div', { className: 'tip', hidden: true }), cv = el('canvas', { id: 'snow-' + g }); cv.role = 'img'; point(cv, t, g);
    const f = el('figure', { className: 'route one' }, el('figcaption', {}, el('b', { textContent: `${ROUTES[g].name}: ${S.odds[g]}%` }), el('span', { textContent: about(g) })), el('div', { className: 'hold' }, cv, t), el('div', { className: 'key', ariaLabel: 'Map key' })); f.style.setProperty('--c', ROUTES[g].col); zoomable(cv, Z); return f;
  }));
  const th = (x, s) => { const e = el('th', { textContent: x }); e.scope = s; return e; }, td = (x, hot) => el('td', { textContent: x, className: hot ? 'hot' : '' });
  $('snowPlaces').replaceChildren(el('thead', {}, el('tr', {}, ...['Place', ...SNOWY.map(g => 'If ' + ROUTES[g].short[0].toLowerCase() + ROUTES[g].short.slice(1)), 'Chance 1+ cm falls', 'Chance 1+ cm settles'].map(x => th(x, 'col')))),
    el('tbody', {}, ...S.places.map(p => el('tr', {}, th(p.name, 'row'), ...SNOWY.map(g => td(p[g] ? cm(p[g].fall[0][1]) + ' cm' : '')), td(p.all.fall[1] + '%', p.all.fall[1] >= 40), td(p.all.lie[1] + '%', p.all.lie[1] >= 40)))));
  $('snowModels').replaceChildren(el('thead', {}, el('tr', {}, ...['Ensemble', 'Run', 'Members', ...IDS.map(i => ROUTES[i].short)].map(x => th(x, 'col')))),
    el('tbody', {}, ...S.models.map(m => el('tr', {}, th(m.name, 'row'), td(`${m.run.slice(11, 13)}z ${day(new Date(m.run))}`), td(m.n), ...ids.map(i => td(m.share[i] + '%'))))));
  const uk = S.models.find(m => m.id === 'mogrepsuk');
  $('snowNote').textContent = `From 00:00 on 1 January to 06:00 on 2 January. ${uk ? `${uk.n} of the ${S.members} forecasts come from the Met Office's 2 km ensemble. The other ${S.members - uk.n} are coarser and` : `The ${S.members} forecasts are coarse and`} have been fitted to the height of the land in 1 km squares, so their detail is an estimate. The line of the M4 is approximate. “Most probable” is the middle value: half of the forecasts in that scenario have more, half less. Snow is counted at 1 cm for each millimetre of water. Each ensemble counts the same. Land heights: Terrain Tiles by Mapzen, with data from the Environment Agency, Copernicus EU-DEM and NASA SRTM. ${S.rebuilt ? 'As of' : 'Updated'} ${stamp(S.made)}.`;
}
function point(cv, t, g) {      // g: null for the forecast
  cv.onpointermove = cv.onpointerdown = (e) => {
    if (!S) return; const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, v = seenBy(r.width, r.height), lon = v.lon(x), lat = v.lat(y), get = (w, q = g || leading()) => { const z = field(q, kind, w); return z && read(z, lon, lat); };
    if (get('over1') === null) { t.hidden = true; return; } const n = S.grid[4] * S.grid[5], up = read(blob.subarray((S.layers.length - 1) * n), lon, lat) * 4;
    tip(t, x, y, r, el('b', { textContent: g ? `Most probable: ${cm(get('likely') / 10)} cm` : `Forecast: ${cm(get('likely', top()) / 10)} cm` }), el('div', { textContent: `1+ cm: ${get('over1')}%, 5+ cm: ${get('over5')}%${g ? '' : ' in this scenario'}` }), el('div', { textContent: `About ${up} m high` }));
  };
  cv.onpointerleave = () => { t.hidden = true; };
}
for (const [id, k, set] of [['snowWhat', 'w', x => { what = x; }], ['snowKind', 'k', x => { kind = x; }]]) $(id).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; set(b.dataset[k]); for (const q of $(id).children) q.setAttribute('aria-pressed', q === b); draw(); };
$('snowZoom').replaceChildren(...AREAS.map(([n], i) => el('option', { value: i, textContent: n }))); $('snowZoom').onchange = () => { zoom = +$('snowZoom').value; whole(Z); draw(); };
point($('snowBest'), $('snowBest').parentNode.querySelector('.tip'), null); zoomable($('snowBest'), Z);
point($('snowAll'), $('snowAll').parentNode.querySelector('.tip'), 'all'); zoomable($('snowAll'), Z);

$('saveSnow').onclick = async () => {
  await ready(); const W = 1600, H = 2240, P = page(W, H, 'Storm Eric: how far south will the New Year\'s Day snow get?' + (seen ? ' (earlier update)' : ''), S.made), { c, F, text } = P, gap = 24, cw = (W - 2 * M - gap) / 2, ch = 496;
  let x = M; const room = W - 2 * M - 18, big = IDS.map(i => Math.max(S.odds[i], 24)), sum = big.reduce((a, b) => a + b);
  IDS.forEach((i, k) => { const w = room * big[k] / sum; c.fillStyle = ROUTES[i].col; c.fillRect(x, 226, w, 12); F(900, 62); text(S.odds[i] + '%', x, 302, INK); P.fit(700, 25, ROUTES[i].name, w - 14); text(ROUTES[i].name, x, 338, INK); x += w + 6; });
  const legend = (w, x1, y) => { let q = x1; for (const [v, col] of scale(w).slice().reverse()) { F(600, 20); const t = v + (v === scale(w).at(-1)[0] ? '+' : ''); text(t, q, y, INK, 'right'); q -= c.measureText(t).width + 7; c.fillStyle = col; c.fillRect(q - 30, y - 16, 30, 18); q -= 44; } };
  const w2 = what === 'likely' ? 'over1' : what; F(800, 26); text(`${WORDS[what]}, ${KINDS[kind]}${what === 'likely' ? ' (cm)' : ' (%)'}`, M, 396, INK); legend(what, W - M, 396);
  [...SNOWY, 'all'].forEach((g, k) => {
    const x0 = M + k % 2 * (cw + gap), y0 = 416 + (k >> 1) * 606, w = g === 'all' ? w2 : what, name = g === 'all' ? 'All the forecasts together' : `${ROUTES[g].name}: ${S.odds[g]}%`;
    c.fillStyle = '#eef2f6'; c.fillRect(x0, y0 + 46, cw, ch); c.save(); c.translate(x0, y0 + 46); map(c, seenBy(cw, ch), g, w, kind, 1.45, 1); c.restore();
    if (!S.layers.includes(`${g}-${kind}-${w}`)) { F(600, 24); text('Too few forecasts for a map', x0 + cw / 2, y0 + 46 + ch / 2, SOFT, 'center'); }
    c.fillStyle = g === 'all' ? INK : ROUTES[g].col; c.fillRect(x0, y0, cw, 46); F(800, 24); text(name, x0 + 14, y0 + 32, '#fff');
    if (g === 'all') { F(500, 21); text(w === 'over1' ? 'Chance of 1+ cm (%)' : 'Chance of 5+ cm (%)', x0, y0 + 574, SOFT); legend(w, x0 + cw, y0 + 574); } else { P.fit(500, 21, about(g), cw); text(about(g), x0, y0 + 574, SOFT); }
  });
  const top = 1664, rows = Math.ceil(S.places.length / 2); F(800, 26); text('Place by place', M, top, INK); F(500, 21); text(`Most probable snow, ${KINDS[kind]}, in each scenario (cm), and the chance of 1+ cm over all forecasts`, M + 200, top, SOFT);
  [0, 1].forEach(q => {
    const x0 = M + q * (cw + gap), cols = [330, 460, 580, cw].map(v => x0 + v); F(700, 18); ['North', 'Between', 'M4', '1+ cm'].forEach((t, k) => text(t, cols[k], top + 36, SOFT, 'right'));
    S.places.slice(q * rows, (q + 1) * rows).forEach((p, k) => { const y = top + 68 + k * 31; if (k % 2 === 0) { c.fillStyle = '#f1f5f9'; c.fillRect(x0 - 8, y - 22, cw + 16, 31); } F(600, 21); text(p.name, x0, y, INK); F(700, 21); SNOWY.forEach((g, i) => text(p[g] ? cm(p[g][kind][0][1]) : '', cols[i], y, INK, 'right')); text(p.all[kind][1] + '%', cols[3], y, INK, 'right'); });
  });
  const uk = S.models.find(m => m.id === 'mogrepsuk'), foot = (t, y) => { P.fit(500, 19, t, W - 2 * M); text(t, M, y, SOFT); };
  foot(`1 January to 06:00 on 2 January, 1 km squares. ${S.members} forecasts from ${S.models.length} ensembles${uk ? `, ${uk.n} of them at 2 km` : ''}; the rest fitted to the height of the land. Most probable: the middle value. 1 cm for each mm of water.`, H - 78);
  foot('Part of the land within 15 km of the M4, Newport to London, that gets 1+ cm: under 20% is strictly north, 20 to 60% in between, 60% or more along the M4.', H - 51);
  foot(`Contains data from ${S.models.map(m => m.name).join(', ')}`, H - 24);
  keep(P.cv, '-snow' + (seen ? '-update-' + seen.slice(0, 16).replace(/[T:]/g, '-') : ''));
};

// ---------- the updates ----------
const stamp = (t) => `${clock(new Date(t))}, ${day(new Date(t))}`;
async function show(d) { const b = await open(d.file, 'gzip', base); S = d; blob = b; relief ??= hills(); build(); draw(); updates(); }
async function load() {
  await started; let s, from = LIVE; const local = new URLSearchParams(location.search).has('local');
  try { if (local) throw 0; s = await open('snow.json', 'json', LIVE); if (s.form !== FORM) throw 0; } catch (e) { if (news) return; from = HERE; s = await open('snow.json', 'json', HERE); }
  if (news && news.made === s.made && versions.length === (s.versions || [s]).length) return;
  coast ??= await open('coast-fine.json', 'json', HERE); base = from; news = s; versions = s.versions || [{ made: s.made, odds: s.odds, models: s.models.length }];
  if (seen && !versions.some(v => v.made === seen)) seen = '';
  if (seen) updates(); else await show(s);
}
let turn = 0;
async function pick(made) {
  const mine = ++turn, was = seen, v = versions.find(x => x.made === made), last = !v || made === news.made; seen = last ? '' : made; updates();
  try { const d = last ? news : await open(v.file, 'json', base); if (mine === turn) await show(d); $('snowOld').classList.remove('bad'); }
  catch (e) { if (mine === turn) { seen = was; updates(); $('snowOld').hidden = false; $('snowOldSay').textContent = 'That update could not be loaded. Try again in a moment.'; } }
}
function updates() {
  const now = seen || news.made, k = versions.findIndex(v => v.made === now), v = versions[k];
  $('snowWhen').replaceChildren(...versions.slice().reverse().map((x, i) => el('option', { value: x.made, textContent: (i ? '' : 'Newest: ') + stamp(x.made) }))); $('snowWhen').value = now;
  $('snowOlder').disabled = k <= 0; $('snowNewer').disabled = k >= versions.length - 1; $('snowOld').hidden = !seen;
  if (seen) $('snowOldSay').textContent = `You are looking at an earlier update, from ${stamp(now)}.` + (v.rebuilt ? ' It was made afterwards, from the runs that were out by then, so it has no path of the low.' : '');
  $('snowTrend').replaceChildren(...versions.map((x, i) => {
    const say = IDS.map(g => `${ROUTES[g].short} ${x.odds[g]}%`).join(', '), bar = el('span', { className: 'bar' }, ...IDS.filter(g => x.odds[g] > 0).map(g => { const q = el('span', { textContent: x.odds[g] >= 8 ? x.odds[g] : '' }); q.style.background = ROUTES[g].col; q.style.color = g === 'mid' ? INK : '#fff'; q.style.flex = `${x.odds[g]} 1 0`; return q; }));
    const d = day(new Date(x.made)), b = el('button', { type: 'button', className: 'col', title: say, ariaLabel: `Show the update of ${stamp(x.made)}: ${say}` }, bar, el('span', {}, clock(new Date(x.made)), el('br'), i && day(new Date(versions[i - 1].made)) === d ? '\u00a0' : d));
    b.setAttribute('aria-pressed', x.made === now); b.onclick = async () => { await pick(x.made); $('snowTrend').children[i]?.focus({ preventScroll: true }); }; return b;
  }));
  const t = $('snowTrend'), c = t.children[k]; if (c) t.scrollLeft = c.offsetLeft - t.offsetLeft - t.clientWidth + c.offsetWidth + (k < versions.length - 1 ? 80 : 0);
}
const step = (n) => { const k = versions.findIndex(v => v.made === (seen || news.made)) + n; if (versions[k]) pick(versions[k].made); };
$('snowOlder').onclick = () => step(-1); $('snowNewer').onclick = () => step(1); $('snowWhen').onchange = () => pick($('snowWhen').value); $('snowBack').onclick = () => pick(news.made);
$('snowLegend').replaceChildren(...IDS.map(g => { const x = el('i'); x.style.background = ROUTES[g].col; return el('span', {}, x, ROUTES[g].name); }));

let wait = 0; addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => S && draw(), 140); });
load().then(() => document.fonts.ready).then(() => S && draw()).catch(() => { });      // without the files the section stays hidden
setInterval(() => { if (!document.hidden) load().catch(() => { }); }, 3e5);
