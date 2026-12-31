// Every member by itself: its snow on the 1 km grid and the path of its low. The files are made by scripts/new-year/members.py.
import { lens, through, zoomable, whole } from './new-year-zoom.js?v=2';

const $ = (id) => document.getElementById(id), INK = '#16233a', SOFT = '#5a6b82', FONT = 'Inter, system-ui, sans-serif';
const LIVE = 'https://raw.githubusercontent.com/Handry-Outlook/HOCO-V2.0/new-year-data/members/', HERE = 'data/new-year/members/';
const ROUTES = { one: ['Strictly north of the M4', '#2f6db3'], mid: ['In between', '#c78500'], two: ['Along the M4 and around it', '#c8443c'], none: ['No widespread snow', '#7d8a99'] };
const DEPTH = [[.5, '#d5eff6'], [1, '#aedfed'], [2, '#7fcae0'], [4, '#4db0cf'], [6, '#258cb2'], [10, '#106988'], [15, '#083f57']];
const FIRST = ['Bristol', 'London', 'Birmingham', 'Cardiff', 'Oxford', 'Norwich', 'Swindon', 'Canterbury', 'Cambridge', 'Reading', 'Brecon', 'Hereford', 'Bath', 'Gloucester'];
const BOX = [-5.2, 50.25, 1.8, 53.05], WIDE = [-15, 47.5, 8, 59.5];
const el = (tag, props = {}, ...kids) => { const x = Object.assign(document.createElement(tag), props); x.append(...kids); return x; };
const rgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), TINT = DEPTH.map(([a, b]) => [a, rgb(b)]);
const uk = (t, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...o }).format(new Date(t)), clock = (t) => uk(t, { hour: '2-digit', minute: '2-digit', hour12: false }), day = (t) => uk(t, { day: 'numeric', month: 'short' });
const runName = (r) => `${r.slice(11, 13)}z ${+r.slice(8, 10)} Dec`;

let I, base, relief, fine, coast;      // the list of runs, where the files are, shaded hills, coasts
let ens = 'mogrepsuk', run = '', want = 'fall', show = 'fall', only = '', place = 0;      // want: the view that was asked for; show: the one this run has      // run: '' for the newest
let R = null, bytes = {}, rows = [], open1 = null;      // the members of the run, their snow, the ones shown, the one that is open
const cache = new Map();

// ---------- files ----------
async function get(name, from = base) {
  const json = name.endsWith('.json'), r = await fetch(from + name, { cache: from === LIVE && json ? 'no-cache' : 'default' }); if (!r.ok) throw new Error(`${r.status} ${name}`);
  return json ? r.json() : new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
/** Snow files are large, so only the last few stay. */
async function snow(file, kind) {
  const n = `${file}-${kind}.bin.gz`; if (!cache.has(n)) { cache.set(n, get(n)); if (cache.size > 6) cache.delete(cache.keys().next().value); }
  try { return await cache.get(n); } catch (e) { cache.delete(n); throw e; }
}
async function list() {
  let d, from = LIVE; try { if (new URLSearchParams(location.search).has('local')) throw 0; d = await get('index.json', LIVE); if (d.form !== 1) throw 0; } catch (e) { if (I) return false; from = HERE; d = await get('index.json', HERE); }
  const same = I && JSON.stringify(I) === JSON.stringify(d); I = d; base = from; return !same;
}

// ---------- maps ----------
const rad = Math.PI / 180, my = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * rad / 2)) / rad;
function view(w, h, [lon0, lat0, lon1, lat1]) {
  const k = Math.max(w / (lon1 - lon0), h / (my(lat1) - my(lat0))), cx = (lon0 + lon1) / 2, cy = (my(lat0) + my(lat1)) / 2;
  return { w, h, k, x: (lon) => w / 2 + (lon - cx) * k, y: (lat) => h / 2 - (my(lat) - cy) * k, lon: (px) => cx + (px - w / 2) / k, lat: (py) => (2 * Math.atan(Math.exp((cy - (py - h / 2) / k) * rad)) - Math.PI / 2) / rad };
}
function sheet(cv, most = 2) {
  const w = cv.clientWidth, h = cv.clientHeight, s = Math.min(most, devicePixelRatio || 1), W = Math.round(w * s), H = Math.round(h * s); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const c = cv.getContext('2d'); c.setTransform(s, 0, 0, s, 0, 0); return [c, w, h, s];
}
const land = (c, v, rings) => { c.beginPath(); for (const r of rings) { for (let j = 0; j < r.length; j += 2) c[j ? 'lineTo' : 'moveTo'](v.x(r[j]), v.y(r[j + 1])); c.closePath(); } };
const halo = (c, t, x, y, size, weight, s) => { c.font = `${weight} ${size * s}px ${FONT}`; c.lineJoin = 'round'; c.lineWidth = 3.5 * s; c.strokeStyle = '#ffffffe0'; c.strokeText(t, x, y); c.fillStyle = INK; c.fillText(t, x, y); };
const slice = (kind, m) => { const n = I.grid[4] * I.grid[5]; return bytes[kind].subarray(m.n * n, (m.n + 1) * n); };
function ground(c, v, z, sharp) {
  const W = Math.round(v.w * sharp), H = Math.round(v.h * sharp), im = new ImageData(W, H), P = im.data, [lon0, lat0, dx, dy, nx, ny] = I.grid, L = Float32Array.from(I.levels);
  const X = Float32Array.from({ length: W }, (_, i) => Math.max(0, Math.min(nx - 1.001, (v.lon((i + .5) / sharp) - lon0) / dx)));
  for (let j = 0, p = 0; j < H; j++) {
    const y = Math.max(0, Math.min(ny - 1.001, (lat0 - v.lat((j + .5) / sharp)) / dy)), b = y | 0, f = y - b;
    for (let i = 0; i < W; i++, p += 4) {
      const a = X[i] | 0, e = X[i] - a, k = b * nx + a, A = (1 - f) * (1 - e), B = (1 - f) * e, C = f * (1 - e), D = f * e;
      const t = A * L[z[k]] + B * L[z[k + 1]] + C * L[z[k + nx]] + D * L[z[k + nx + 1]], s = A * relief[k] + B * relief[k + 1] + C * relief[k + nx] + D * relief[k + nx + 1];
      let q = 240, r = 242, u = 239; if (t >= .5) { let g = TINT.length - 1; while (t < TINT[g][0]) g--; [q, r, u] = TINT[g][1]; }
      P[p] = q * s; P[p + 1] = r * s; P[p + 2] = u * s; P[p + 3] = 255;
    }
  }
  const o = el('canvas', { width: W, height: H }); o.getContext('2d').putImageData(im, 0, 0);
  c.fillStyle = '#d3e0eb'; c.fillRect(0, 0, v.w, v.h); c.save(); land(c, v, fine); c.clip('evenodd'); c.drawImage(o, 0, 0, v.w, v.h); c.restore();
}
const line = (c, v, q) => { c.beginPath(); q.forEach(([a, b], i) => c[i ? 'lineTo' : 'moveTo'](v.x(a), v.y(b))); };
function path(c, v, t, s) {
  if (!t || t.length < 2) return; c.lineJoin = c.lineCap = 'round'; line(c, v, t.map(p => [p[1], p[2]])); c.setLineDash([8 * s, 6 * s]); c.lineWidth = 4 * s; c.strokeStyle = '#ffffffd0'; c.stroke(); c.lineWidth = 2 * s; c.strokeStyle = '#1a2a44'; c.stroke(); c.setLineDash([]);
}
/** The snow of one member. names: with places and what they get. */
function snowMap(c, v, m, kind, s, sharp, names, corner = false) {
  c.save(); c.beginPath(); c.rect(0, 0, v.w, v.h); c.clip(); ground(c, v, slice(kind, m), sharp); land(c, v, fine); c.lineWidth = .8 * s; c.strokeStyle = '#64758b'; c.stroke();
  c.lineJoin = c.lineCap = 'round'; line(c, v, I.m4); c.lineWidth = (names ? 4.6 : 2.8) * s; c.strokeStyle = '#fff'; c.stroke(); c.lineWidth = (names ? 2.3 : 1.3) * s; c.strokeStyle = '#1b4fa3'; c.stroke(); path(c, v, m.t, names ? 1.1 * s : .7 * s);
  if (names) {
    const used = corner ? [[80, 20, 80], [80, 42, 80]] : [], free = (x, y, r) => !used.some(u => Math.abs(u[0] - x) < u[2] + r && Math.abs(u[1] - y) < 16 * s); c.textAlign = 'center'; c.textBaseline = 'middle';
    const q = I.m4.map(([a, b]) => [v.x(a), v.y(b)]).filter(([x, y]) => x > 24 * s && x < v.w - 24 * s && y > 14 * s && y < v.h - 14 * s), a = q[Math.floor(q.length * .72)];
    if (a) { c.fillStyle = '#1b4fa3'; c.beginPath(); c.roundRect(a[0] - 15 * s, a[1] - 9 * s, 30 * s, 18 * s, 4 * s); c.fill(); c.font = `800 ${11.5 * s}px ${FONT}`; c.fillStyle = '#fff'; c.fillText('M4', a[0], a[1] + .5 * s); used.push([a[0], a[1], 17 * s]); }
    for (const k of I.places.map((_, k) => k).sort((a, b) => (FIRST.indexOf(I.places[a][0]) + 99) % 99 - (FIRST.indexOf(I.places[b][0]) + 99) % 99)) {
      const [n, lon, lat] = I.places[k], x = v.x(lon), y = v.y(lat); if (x < 34 * s || x > v.w - 34 * s || y < 20 * s || y > v.h - 14 * s) continue; c.font = `600 ${11.5 * s}px ${FONT}`; const w = c.measureText(n).width / 2;
      if (!free(x, y - 7 * s, w) || !free(x, y + 8 * s, w)) continue; used.push([x, y - 7 * s, w], [x, y + 8 * s, w]); halo(c, n, x, y - 7 * s, 11.5, 600, s); halo(c, cm(m[kind][k]), x, y + 7.5 * s, 13, 800, s);
    }
  }
  c.restore();
}
/** The path of the low of one member, over the British Isles. */
function lowMap(c, v, m, s, names) {
  c.save(); c.beginPath(); c.rect(0, 0, v.w, v.h); c.clip(); c.fillStyle = '#d3e0eb'; c.fillRect(0, 0, v.w, v.h); land(c, v, coast.rings); c.fillStyle = '#f1f3f0'; c.fill('evenodd'); c.lineWidth = .8 * s; c.strokeStyle = '#8b99a8'; c.stroke();
  path(c, v, m.t, names ? 1.3 * s : 1.1 * s); const used = [], T = (m.t || []).map(p => [v.x(p[1]), v.y(p[2]), p[0], p[3]]).filter(p => p[0] > 0 && p[0] < v.w && p[1] > 0 && p[1] < v.h); c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const [x, y, h, p] of T) if (h % 6 === 0) {
    c.beginPath(); c.arc(x, y, (names ? 4.2 : 2.6) * s, 0, 7); c.fillStyle = '#1a2a44'; c.fill(); c.lineWidth = 1.5 * s; c.strokeStyle = '#fff'; c.stroke(); if (!names) continue;
    const at = [-1, 1].map(d => [x, y + d * 21 * s]).find(q => q[1] > 18 * s && q[1] < v.h - 18 * s && x > 30 * s && x < v.w - 30 * s && !used.some(u => Math.abs(u[0] - q[0]) < 50 * s && Math.abs(u[1] - q[1]) < 28 * s)); if (!at) continue; used.push(at);
    const t = Date.parse(I.zero) + h * 36e5; halo(c, String(p), at[0], at[1] - 6 * s, 12.5, 800, s); halo(c, `${uk(t, { weekday: 'short' })} ${clock(t)}`, at[0], at[1] + 7 * s, 10.5, 600, s);
  }
  if (!T.length) { c.textAlign = 'center'; halo(c, 'No clear low', v.w / 2, v.h / 2, 13, 700, s); } c.restore();
}

// ---------- words ----------
const cm = (v) => v < .05 ? '0' : v < 1 ? v.toFixed(1) : v < 10 ? String(Math.round(v * 2) / 2) : String(Math.round(v));
const model = () => I.models.find(m => m.id === ens), top = (M) => M.runs.find(r => r.snow) || M.runs[0], nowRun = () => model().runs.find(r => r.run === run) || top(model());      // top: the newest with snow; the lows of a run can be here before its snow
const name = (m) => `${m.r ? m.r.slice(11, 13) + 'z, ' : ''}${m.m ? (m.r ? 'member ' : 'Member ') + m.m : ens === 'ifs' ? 'Main run' : m.r ? 'control run' : 'Control run'}`;
const lowSay = (m) => m.t === undefined ? '' : !m.t.length ? 'No clear low' : [m.p && `Low ${m.p} hPa near the UK`, m.c && `crosses 2°W at ${m.c[1].toFixed(1)}°N`].filter(Boolean).join(', ') || 'The low stays away from the UK';
const kindNow = () => show === 'lie' ? 'lie' : 'fall', snowy = () => R.snow && show !== 'low';
const legend = (box) => box.replaceChildren(...DEPTH.map(([a], i) => { const x = el('i'); x.style.background = DEPTH[i][1]; return el('span', {}, x, a + (i === DEPTH.length - 1 ? '+ cm' : '')); }));

// ---------- the page ----------
function sort() {
  const k = kindNow(), by = $('order').value, late = (v) => v === undefined || v === null ? 1e9 : v;
  rows = R.members.filter(m => !only || m.g === only); const f = { place: m => -m[k]?.[place], road: m => -m.road, south: m => late(m.c?.[1]), deep: m => late(m.p) }[by]; if (f) rows = rows.slice().sort((a, b) => f(a) - f(b));
}
function menus() {
  $('ens').replaceChildren(...I.models.filter(m => m.runs.length).map(m => { const b = el('button', { type: 'button', textContent: m.name }); b.setAttribute('aria-pressed', m.id === ens); b.onclick = () => { if (m.id !== ens) { ens = m.id; only = ''; load(); } }; return b; }));
  const M = model(), r = nowRun(), k = M.runs.indexOf(r); $('about').textContent = M.about + '.'; $('run').replaceChildren(...M.runs.map((x, i) => el('option', { value: x.run, textContent: (x === top(M) ? 'Newest: ' : '') + runName(x.run) + (!x.snow && top(M).snow ? ' (path only)' : '') }))); $('run').value = r.run; $('older').disabled = k >= M.runs.length - 1; $('newer').disabled = k <= 0;
}
function words() {
  const k = kindNow(), has = R.snow, all = R.members; for (const b of $('show').children) { b.disabled = b.dataset.v === 'low' ? !R.low : !has; b.setAttribute('aria-pressed', b.dataset.v === show); }
  for (const o of $('order').options) o.disabled = (o.value === 'place' || o.value === 'road') ? !has : o.value === 'm' ? false : !R.low; if ($('order').selectedOptions[0].disabled) $('order').value = 'm';
  $('placeBox').hidden = !has; $('chips').hidden = !has; $('key').hidden = !snowy();
  if (has) $('chips').replaceChildren(...[['', ['All', '']], ...Object.entries(ROUTES)].map(([g, [n, col]]) => { const c = g ? all.filter(m => m.g === g).length : all.length, i = el('i'); i.style.background = col; const b = el('button', { type: 'button', disabled: !c }, ...(g ? [i] : []), `${n}: ${c}`); b.setAttribute('aria-pressed', only === g); b.onclick = () => { only = g; draw(); [...$('chips').children].find(x => x.getAttribute('aria-pressed') === 'true')?.focus({ preventScroll: true }); }; return b; }));
  if (!has) { $('sum').textContent = `${all.length} members. ${R.id === 'aigefs' ? 'NOAA does not give the snow of this ensemble, so these are the paths of the low.' : 'The snow of this run is not here, so these are the paths of the low.'}`; }
  else {
    const v = all.map(m => m[k][place]).sort((a, b) => a - b), over = (x) => v.filter(q => q >= x).length, top = all.reduce((a, b) => b[k][place] > a[k][place] ? b : a), n = I.places[place][0], fair = v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
    $('sum').textContent = `${n}: 1 cm or more ${k === 'lie' ? 'settles' : 'falls'} in ${over(1)} of ${v.length} members, and 5 cm or more in ${over(5)}. The middle value is ${cm(fair)} cm` + (top[k][place] >= .05 ? `, the most ${cm(top[k][place])} cm (${name(top)}).` : '.');
  }
  const low = R.low ? 'The dashed line is the path of the low. ' : R.id === 'mogrepsuk' ? 'This ensemble covers only the UK, so its maps have no path of the low. ' : 'The path of the low is not here for this run. ';
  $('note').textContent = `${low}Snow is counted from 00:00 on 1 January to 06:00 on 2 January, at 1 cm for each millimetre of water. ${R.id === 'mogrepsuk' || !has ? '' : 'This ensemble is coarse and has been fitted to the height of the land in 1 km squares, so the fine detail is an estimate. '}One member is one possible outcome, not the forecast: every member is about as likely as the others. Contains data from ECMWF (CC BY 4.0), the Met Office (© Crown copyright, CC BY-SA 4.0), NOAA, Deutscher Wetterdienst (CC BY 4.0) and Environment and Climate Change Canada, changed by HOCO. Land heights: Terrain Tiles by Mapzen. Coastlines: Natural Earth.`;
}
const picture = (c, w, h, m, s, sharp) => snowy() ? snowMap(c, view(w, h, BOX), m, kindNow(), s, sharp, false) : lowMap(c, view(w, h, WIDE), m, s, false);
let job = 0;
function draw() {
  sort(); words(); hash(); const mine = ++job, box = $('cards'), said = (m) => snowy() || R.snow ? `${cm(m[kindNow()][place])} cm` : m.p ? `${m.p} hPa` : '';
  box.replaceChildren(...rows.map((m, i) => { const b = el('button', { type: 'button' }, el('p', { className: 'head' }, el('b', { textContent: name(m) }), el('span', { textContent: said(m), title: R.snow ? I.places[place][0] : '' })), el('canvas'), el('small', { textContent: [R.snow && ROUTES[m.g][0], lowSay(m)].filter(Boolean).join('. ') })); b.style.setProperty('--c', R.snow ? ROUTES[m.g][1] : '#2c6092'); b.onclick = () => look(i); return b; }));
  let i = 0; const some = () => { if (mine !== job) return; const t = performance.now(); while (i < rows.length && performance.now() - t < 24) { const cv = box.children[i].querySelector('canvas'), [c, w, h, s] = sheet(cv); picture(c, w, h, rows[i++], 1, Math.min(1.5, s)); } if (i < rows.length) requestAnimationFrame(some); else box.dataset.done = mine; }; some();
}
let turn = 0;
async function load(m) {
  const mine = ++turn; menus(); const r = nowRun(); $('sum').textContent = 'Loading the members…'; $('cards').classList.add('wait');
  try {
    const d = await get(r.file + '.json'); let s = want; if (!d.snow) s = 'low'; else if (!d.low && s === 'low') s = 'fall'; const b = d.snow ? { [s === 'lie' ? 'lie' : 'fall']: await snow(r.file, s === 'lie' ? 'lie' : 'fall') } : {};
    if (mine !== turn) return; d.file = r.file; R = d; bytes = b; show = s; draw(); if (m !== undefined) { const i = rows.findIndex(x => key(x) === m); if (i >= 0) look(i); }
  } catch (e) { if (mine !== turn) return; console.warn(e); $('cards').replaceChildren(); $('sum').textContent = 'These members could not be loaded. Try again in a moment.'; R = null; } finally { if (mine === turn) $('cards').classList.remove('wait'); }
}
const key = (m) => (m.r ? m.r.slice(11, 13) + 'z' : '') + m.m;
function hash() { history.replaceState(null, '', `#${ens}/${run ? R.file.slice(-10) : 'newest'}${open1 !== null ? '/' + key(rows[open1]) : ''}`); }

const go = (r) => { run = r === top(model()).run ? '' : r; load(); };
$('older').onclick = () => { const M = model(), k = M.runs.indexOf(nowRun()); go(M.runs[k + 1].run); }; $('newer').onclick = () => { const M = model(), k = M.runs.indexOf(nowRun()); go(M.runs[k - 1].run); };
$('run').onchange = () => go($('run').value); $('order').onchange = () => R && draw(); $('place').onchange = () => { place = +$('place').value; if (R) draw(); };
$('show').onclick = async (e) => {
  const b = e.target.closest('button'); if (!b || b.disabled || !R) return; const v = b.dataset.v, D = R; if (v !== 'low' && !bytes[v]) { try { const z = await snow(D.file, v); if (R !== D) return; bytes[v] = z; } catch { $('sum').textContent = 'That could not be loaded. Try again in a moment.'; return; } } want = show = v; draw();
};

// ---------- one member, large ----------
const Z = lens((fast) => big(fast), 10);
function big(fast = false) {
  if (open1 === null) return; const m = rows[open1]; if (R.snow) { const [c, w, h, s] = sheet($('big')); snowMap(c, through(view(w, h, BOX), Z), m, kindNow(), 1, fast ? .7 : s, true, true); }
  if (!fast && R.low) { const [c, w, h] = sheet($('low')); lowMap(c, view(w, h, WIDE), m, 1, true); }
}
const about = (m, run = true) => [run && !m.r && `Run of ${runName(R.run)}`, R.snow && `${kindNow() === 'lie' ? 'Snow that settles' : 'Snow that falls'}, cm. ${ROUTES[m.g][0]}`, lowSay(m)].filter(Boolean).join('. ') + '.';
function look(i) {
  open1 = i; const m = rows[i]; if (!$('one').open) { whole(Z); $('one').showModal(); } $('bigBox').hidden = !R.snow; $('lowBox').hidden = !R.low; $('one').querySelector('.two').classList.toggle('lone', !R.snow);
  $('oneName').textContent = `${model().name}, ${name(m)[0].toLowerCase() + name(m).slice(1)}`; $('oneSay').textContent = about(m);
  let draws = false; try { draws = !!localStorage.getItem('hoco-snow-draw-1'); } catch { /* a private window */ } $('toDraw').hidden = !draws || !R.snow; $('toDraw').href = `snow-draw.html#${ens}/${R.file.slice(-10)}/${key(m)}`;      // only for somebody who uses the drawing page
  $('prev').disabled = !i; $('next').disabled = i >= rows.length - 1; $('spots').hidden = !R.snow; $('big').ariaLabel = `Snow in ${$('oneName').textContent}`; $('low').ariaLabel = lowSay(m) || 'Path of the low';
  if (R.snow) { const th = (t, s) => { const x = el('th', { textContent: t }); x.scope = s; return x; }; $('spots').replaceChildren(el('thead', {}, el('tr', {}, th('Place', 'col'), th('Falls', 'col'), th('Settles', 'col'))), el('tbody', {}, ...I.places.map((p, n) => el('tr', {}, th(p[0], 'row'), el('td', { textContent: cm(m.fall[n]) + ' cm' }), el('td', { textContent: cm(m.lie[n]) + ' cm' }))))); }
  hash(); big();
}
$('prev').onclick = () => look(open1 - 1); $('next').onclick = () => look(open1 + 1); $('shut').onclick = () => $('one').close();
$('one').onclose = () => { const i = open1; open1 = null; if (R) hash(); $('cards').children[i]?.focus(); }; $('one').onclick = (e) => { if (e.target === $('one')) $('one').close(); };
$('one').onkeydown = (e) => { if (e.target.closest('.zoom')) return; if (e.key === 'ArrowLeft' && open1 > 0) look(open1 - 1); if (e.key === 'ArrowRight' && open1 < rows.length - 1) look(open1 + 1); };
{
  const cv = $('big'), t = cv.parentNode.querySelector('.tip');
  cv.onpointermove = cv.onpointerdown = (e) => {
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, v = through(view(r.width, r.height, BOX), Z), [lon0, lat0, dx, dy, nx, ny] = I.grid, i = Math.round((v.lon(x) - lon0) / dx), j = Math.round((lat0 - v.lat(y)) / dy), k = j * nx + i;
    if (i < 0 || j < 0 || i >= nx || j >= ny || !heights[k]) { t.hidden = true; return; } const q = I.levels[slice(kindNow(), rows[open1])[k]];
    t.replaceChildren(el('b', { textContent: q ? `About ${q < 1 ? q : cm(q)} cm` : 'No snow' }), el('div', { textContent: `About ${heights[k] * 4} m high` })); t.hidden = false; t.style.left = Math.max(4, Math.min(r.width - t.offsetWidth - 4, x + 14)) + 'px'; t.style.top = (y > r.height / 2 ? y - t.offsetHeight - 12 : y + 16) + 'px';
  };
  cv.onpointerleave = () => { t.hidden = true; }; zoomable(cv, Z);
}

// ---------- the pictures ----------
const M = 44, logo = new Image(); logo.src = 'icons/icon-512.png'; const ready = () => Promise.all([document.fonts.ready, logo.decode().catch(() => { })]);
function page(W, H, title, sub) {
  const cv = el('canvas', { width: W, height: H }), c = cv.getContext('2d'), text = (t, x, y, w, size, col, room = 1e4, al = 'left') => { c.font = `${w} ${size}px ${FONT}`; c.font = `${w} ${size * Math.min(1, room / c.measureText(t).width)}px ${FONT}`; c.textAlign = al; c.textBaseline = 'alphabetic'; c.fillStyle = col; c.fillText(t, x, y); };
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.fillStyle = '#283673'; c.fillRect(0, 0, W, 170); const lw = 320; if (logo.naturalWidth) c.drawImage(logo, 45, 181, 422, 145, W - M - lw, 30, lw, lw * 145 / 422);
  text(title, M, 84, 900, 54, '#fff', W - 3 * M - lw); text(sub, M, 134, 500, 27, '#dbe8f5', W - 3 * M - lw); return { cv, c, text };
}
const keep = (cv, n) => cv.toBlob(b => { const a = el('a', { href: URL.createObjectURL(b), download: `storm-eric-${n}.png` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2e4); }, 'image/png');
function scale({ c, text }, x, y) { for (const [a, col] of DEPTH) { c.fillStyle = col; c.fillRect(x, y - 17, 34, 20); const t = a + (a === 15 ? '+ cm' : ''); text(t, x + 41, y, 600, 20, INK); x += 41 + c.measureText(t).width + 22; } }
const foot = () => `Snow from 00:00 on 1 January to 06:00 on 2 January, 1 cm for each mm of water.${R.id === 'mogrepsuk' || !R.snow ? '' : ' Fitted to the height of the land on 1 km squares.'} One member is one possible outcome. Contains data from ${model().name}`;
$('saveAll').onclick = async () => {
  if (!R || !rows.length) return; await ready(); const W = 1800, n = rows.length, cols = n > 24 ? 6 : n > 9 ? 5 : 3, gap = 14, cw = (W - 2 * M - (cols - 1) * gap) / cols, ch = cw / 1.55, line1 = 34, H = Math.round(252 + Math.ceil(n / cols) * (ch + line1 + gap) + 50);
  const P = page(W, H, `Storm Eric: ${model().name}, every member`, `Run of ${runName(R.run)}. ${snowy() ? (show === 'lie' ? 'Snow that settles' : 'Snow that falls') : 'Path of the low'}${only ? `. Only: ${ROUTES[only][0]}` : ''}`), { c, text } = P;
  if (snowy()) scale(P, M, 218); text(R.snow ? `Number on each map: ${I.places[place][0]}, cm` : 'Number on each map: lowest pressure near the UK, hPa', W - M, 218, 600, 22, SOFT, 700, 'right');
  rows.forEach((m, i) => { const x = M + i % cols * (cw + gap), y = 244 + (i / cols | 0) * (ch + line1 + gap); c.fillStyle = R.snow ? ROUTES[m.g][1] : '#2c6092'; c.fillRect(x, y, cw, line1); text(name(m), x + 10, y + 24, 800, 20, '#fff', cw - 100); text(R.snow ? cm(m[kindNow()][place]) : m.p || '', x + cw - 10, y + 24, 800, 20, '#fff', 90, 'right'); c.save(); c.translate(x, y + line1); picture(c, cw, ch, m, 1.25, 1); c.restore(); });
  text(foot(), M, H - 24, 500, 19, SOFT, W - 2 * M); keep(P.cv, `${ens}-${R.file.slice(-10)}-members`);
};
$('saveOne').onclick = async () => {
  await ready(); const m = rows[open1], W = 1600, H = R.snow ? 1356 : 1300, P = page(W, H, `Storm Eric: ${model().name}`, `${name(m)}${m.r ? '' : `, run of ${runName(R.run)}`}. One possible outcome of ${R.members.length}`), { c, text } = P, w = W - 2 * M, h = R.snow ? w / 1.5 : 1000;
  text(about(m, false), M, 214, 600, 25, INK, w); c.save(); c.translate(M, 236); if (R.snow) snowMap(c, through(view(w, h, BOX), Z), m, kindNow(), 1.8, 1, true); else lowMap(c, view(w, h, WIDE), m, 1.9, true); c.restore(); if (R.snow) scale(P, M, H - 76); text(foot(), M, H - 26, 500, 19, SOFT, w); keep(P.cv, `${ens}-${R.file.slice(-10)}-${key(m)}`);
};

// ---------- start ----------
let heights;
(async () => {
  await list(); const [a, b, d] = await Promise.all([get('height.bin.gz'), get('../coast-fine.json', HERE), get('../coast.json', HERE)]); heights = a; fine = b.rings; coast = d;
  const [, , , , nx, ny] = I.grid; relief = new Float32Array(nx * ny).fill(1); for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) { const i = y * nx + x; relief[i] = Math.max(.7, Math.min(1.09, 1 - (a[i + 1] - a[i - 1] + a[i + nx] - a[i - nx]) * 4 / 900)); }
  $('place').replaceChildren(...I.places.map((p, i) => el('option', { value: i, textContent: p[0] }))); place = I.places.findIndex(p => p[0] === 'Bristol'); $('place').value = place; legend($('key')); legend($('oneKey'));
  const [e, r, m] = location.hash.slice(1).split('/'); if (I.models.some(x => x.id === e && x.runs.length)) { ens = e; const q = model().runs.find(x => x.file.endsWith('-' + r)); if (q) run = q.run; } await load(m);
})().catch((e) => { console.warn(e); $('sum').textContent = 'The members could not be loaded. Refresh the page to try again.'; });
/** New runs: the list always, the maps only for somebody who looks at the newest one. */
setInterval(async () => { if (document.hidden || !I || open1 !== null) return; const was = nowRun(), low = was.low; try { if (!await list()) return; } catch { return; } const now = nowRun(); if (run && !model().runs.some(r => r.run === run)) run = ''; if (now.run !== was.run || now.low !== low) load(); else menus(); }, 3e5);
let wait = 0; addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => { if (R) { draw(); big(); } }, 160); });
