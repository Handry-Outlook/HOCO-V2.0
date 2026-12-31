// Draw the maps of snow, gusts and thunderstorms by hand. The maps themselves are in snow-engine.js.
import { D, G, C, high, usual, mask, moved, raw, setRaw, runs, INK, FONT, MAPS, AREAS, used, onto, level, twister, dots, rad, run, has, trail, away, snowline, solve, view, paint, marks, unpack, land0, pack, source, turned } from './snow-engine.js?v=6';
import { publishing } from './snow-publish.js?v=5';
import { lens, through, zoomable, whole } from './new-year-zoom.js?v=2';

const $ = (id) => document.getElementById(id);
const BUFFS = [.2, .3, .4, .5, .6, .7, .8, .9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];      // the stops of the slider that nerfs or buffs the snow
const KEY = 'hoco-snow-draw-1', RUNS = 'https://raw.githubusercontent.com/Handry-Outlook/HOCO-V2.0/new-year-data/', SEEDS = 'data/snow-draw/';

let tool = 1, live = null, past = [], next = [], base = null;
function stored() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
Object.assign(D, stored());
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch { /* a private window: it is just not kept */ } };

const cv = $('map'), Z = lens((fast) => draw(fast), 10), seen = () => through(view(cv.clientWidth, cv.clientHeight, AREAS[D.where][1]), Z);
function draw(fast = false) {
  if (!G) return; const s = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; base ??= document.createElement('canvas'); base.width = w * s; base.height = h * s;
  const c = base.getContext('2d'); c.setTransform(s, 0, 0, s, 0, 0); paint(c, seen(), 1, fast ? .6 : s, D.cur); if (cv.width !== base.width || cv.height !== base.height) { cv.width = base.width; cv.height = base.height; } over();
}
/** The finished map with the line that is being drawn, and the names. */
function over() {
  const s = cv.width / cv.clientWidth, c = cv.getContext('2d'), v = seen(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(base, 0, 0); c.setTransform(s, 0, 0, s, 0, 0);
  if (live && live.torn) dots(c, live.p.map(([a, b]) => [v.x(a), v.y(b)]), 1); else if (live) {
    const q = (live.shift ? [live.p[0], live.p.at(-1)] : live.p).map(([a, b]) => [v.x(a), v.y(b)]); c.lineCap = c.lineJoin = 'round'; trail(c, q, !live.w && !live.path && !live.shift); const col = live.path || live.shift ? INK : live.k ? MAPS[D.cur].kinds[live.k][1] : '#fff';
    if (live.w) { c.globalAlpha = .75; c.lineWidth = live.w / 111.2 * v.k / Math.cos(v.lat(q[0][1]) * rad); c.strokeStyle = col; c.stroke(); c.globalAlpha = 1; } else { if (!live.path && !live.shift) { c.globalAlpha = .55; c.fillStyle = col; c.fill(); c.globalAlpha = 1; } c.lineWidth = 4.5; c.strokeStyle = '#fff'; c.stroke(); c.lineWidth = 2.2; c.strokeStyle = INK; c.stroke(); }
  }
  marks(c, v, cv.clientWidth < 520 ? .8 : 1, true, D.cur);
}

// ---------- drawing ----------
const where = (e) => { const r = cv.getBoundingClientRect(), v = seen(); return [+v.lon(Math.max(0, Math.min(r.width, e.clientX - r.left))).toFixed(4), +v.lat(Math.max(0, Math.min(r.height, e.clientY - r.top))).toFixed(4)]; };
const down = new Set();
zoomable(cv, Z, 1, () => tool === 'move');
cv.addEventListener('pointerdown', (e) => {
  down.add(e.pointerId); if (down.size > 1) { live = null; over(); return; } if (!G || tool === 'move' || (e.pointerType === 'mouse' && e.button)) return;
  try { cv.setPointerCapture(e.pointerId); } catch { /* it has just gone */ } live = { p: [where(e)], ...(tool === 'path' ? { path: 1 } : tool === 'shift' ? { shift: 1 } : tool === 'torn' ? { torn: 1 } : { k: tool, ...(D.how === 'brush' ? { w: D.size } : {}) }), at: [e.clientX, e.clientY], long: 0 }; over();
});
cv.addEventListener('pointermove', (e) => {
  if (!live) return void look(e); const d = Math.hypot(e.clientX - live.at[0], e.clientY - live.at[1]); if (d < 3) return; live.p.push(where(e)); live.long += d; live.at = [e.clientX, e.clientY]; if (live.shift) $('read').textContent = `Let go to shift the snow ${far2(live.p[0], live.p.at(-1))}.`; requestAnimationFrame(() => live && over());
});
for (const k of ['pointerup', 'pointercancel']) addEventListener(k, (e) => {
  if (!down.delete(e.pointerId) || !live) return; const o = live; live = null; if (k === 'pointercancel' || (o.long < 14 && !o.w)) return void over();
  if (o.shift) { const x = o.p.at(-1)[0] - o.p[0][0], y = o.p.at(-1)[1] - o.p[0][1], r = run(); if (r) change({ ops: [{ ...r, x: r.x + x, y: r.y + y }, ...D.ops.slice(1)], ...(D.runPath ? { path: D.path.map(([a, b]) => [+(a + x).toFixed(4), +(b + y).toFixed(4)]) } : {}) }); else over(); return; }
  if (o.torn) return void change({ torn: [...D.torn, { p: thin(o.p, .004) }] });
  if (o.path) { let p = thin(o.p, .02); if (p.at(-1)[0] < p[0][0]) p = p.reverse(); change({ path: p, runPath: false }); } else change({ [MAPS[D.cur].ops]: [...D[MAPS[D.cur].ops], { k: o.k, p: thin(o.p, .004), ...(o.w ? { w: o.w } : {}), ...(D.over && o.k ? { r: 1 } : {}) }] });
});
/** How far from a to b, in words. */
function far2(a, b) { const y = (b[1] - a[1]) * 111.2, x = (b[0] - a[0]) * 111.2 * Math.cos(a[1] * Math.PI / 180), w = [[y, 'north', 'south'], [x, 'east', 'west']].filter(q => Math.abs(q[0]) >= 3).map(q => `${Math.round(Math.abs(q[0]))} km ${q[q[0] > 0 ? 1 : 2]}`); return w.join(' and ') || 'less than 3 km'; }
/** Fewer points for the same line. */
function thin(p, e) {
  if (p.length < 3) return p; const [a, b] = [p[0], p.at(-1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]); let far = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) { const d = L > 1e-6 ? Math.abs((b[0] - a[0]) * (p[i][1] - a[1]) - (b[1] - a[1]) * (p[i][0] - a[0])) / L : Math.hypot(p[i][0] - a[0], p[i][1] - a[1]); if (d > far) { far = d; at = i; } }
  return far > e ? [...thin(p.slice(0, at + 1), e).slice(0, -1), ...thin(p.slice(at), e)] : [a, b];
}
const work = (cur = D.cur) => ({ cur, ops: D.ops, gust: D.gust, storm: D.storm, torn: D.torn, path: D.path, runPath: D.runPath });
function change(o) { past.push(work()); next = []; Object.assign(D, o); again(D.cur); if (o.path && D.cur !== 'snow') solve('snow'); }
function again(which) { subline(); keep(); keepRun(); solve(which); draw(); say(); }
/** The second line names the maps that are drawn, until it is changed by hand. */
const TELL = { snow: 'snow', gust: 'gust', storm: 'thunderstorm' }, OWN = /^(Snow|Gust|Thunderstorm)[a-z, ]* risk for New Year's Day, Friday 1 January 2027$/;
function subline() {
  if (!OWN.test(D.sub)) return; const w = used().map(k => TELL[k]); if (!w.length) w.push('snow'); const t = w.length > 1 ? w.slice(0, -1).join(', ') + ' and ' + w.at(-1) : w[0];
  D.sub = `${t[0].toUpperCase()}${t.slice(1)} risk for New Year's Day, Friday 1 January 2027`; $('sub').value = D.sub;
}
function look(e) {
  if (!G || e.pointerType === 'touch') return; const [lon, lat] = where(e), x = Math.round((lon - G.lon) / G.dx), y = Math.round((G.lat - lat) / G.dy); if (x < 0 || y < 0 || x >= G.nx || y >= G.ny || !mask[(y >> 1) * (G.nx / 2) + (x >> 1)]) return say();
  const M = MAPS[D.cur], c = level(D.cur, lon, lat), here = c ? M.kinds[c][0] : 'Nothing here'; if (D.cur === 'storm') { $('read').textContent = `${here}.${twister(lon, lat) ? ' Risk of tornado.' : ''}`; return; }
  const u = usual[(y >> 2) * (G.nx / 4) + (x >> 2)], km = has() && D.cur === 'snow' ? Math.round(away(lon, lat)) : null;
  $('read').textContent = `${here}. About ${high[y * G.nx + x] * G.m} m high; the land around it is about ${Math.round(u / 10) * 10} m.` + (km === null ? '' : ` ${Math.abs(km)} km ${km < 0 ? 'south' : 'north'} of the path.`);
}
function say() {
  $('undo').disabled = !past.length; $('redo').disabled = !next.length; const M = MAPS[D.cur], mine = D[M.ops], snow = D.cur === 'snow', storm = D.cur === 'storm', up = moved[D.cur]; $('clear').disabled = !mine.length && !(storm && D.torn.length); $('noPath').disabled = !has();
  $('read').textContent = !mine.length && !(storm && D.torn.length) ? 'Pick a colour above and draw around an area. Pinch or use + to zoom in.' : storm ? 'The height of the land does not change this map.' : raw ? D.buff === 1 || !snow ? 'This is exactly what you drew, without the height of the land.' : `This is what you drew with the snow ${D.buff < 1 ? 'nerfed' : 'buffed'}, without the height of the land.` : up ? `The height of the land moved ${up[0]}% of your area up a step and ${up[1]}% down a step.` : '';
  $('buffRow').hidden = !snow; $('buff').value = BUFFS.indexOf(D.buff); $('buffOut').textContent = $('buff').ariaValueText = D.buff === 1 ? 'No change' : `${D.buff < 1 ? 'Nerfed' : 'Buffed'}: ${D.buff} times the snow`; $('buffNone').disabled = D.buff === 1; $('sizeOut').textContent = D.size + ' km'; const force = snow ? D.force : D.lift; $('force').value = force; $('forceOut').textContent = force ? force + '%' : 'Not at all'; $('airOut').textContent = D.air ? `${Math.abs(D.air)}°C ${D.air < 0 ? 'colder' : 'warmer'}` : 'The same'; $('sizeRow').hidden = D.how !== 'brush'; $('over').checked = D.over; for (const b of $('tabs').children) { b.setAttribute('aria-pressed', b.dataset.m === D.cur); const n = D[MAPS[b.dataset.m].ops].length || (b.dataset.m === 'storm' && D.torn.length); b.classList.toggle('has', !!n); }
  for (const b of $('tools').children) { const k = +b.dataset.t; if (k) { b.hidden = !M.kinds[k]; if (M.kinds[k]) { b.lastChild.textContent = M.short[k - 1]; b.querySelector('i').style.background = M.kinds[k][1]; } } }
  $('tools').querySelector('[data-t=shift]').hidden = !run() || !snow; $('tools').querySelector('[data-t=torn]').hidden = !storm; if ($('tools').querySelector(`[data-t="${tool}"]`).hidden) tool = 1;
  $('fromRun').hidden = !snow; $('land').hidden = storm; for (const id of ['airRow', 'dropRow']) $(id).hidden = !snow; $('noTorn').hidden = !D.torn.length || !storm; const w = used().map(k => MAPS[k].name.toLowerCase());
  $('what').textContent = w.length > 1 ? `The picture and HOCO will show ${w.length} maps side by side: ${w.slice(0, -1).join(', ')} and ${w.at(-1)}.` : 'Draw on more than one map and the picture shows them side by side. Maps you leave empty are left out.'; about();
  const m = (km) => Math.max(0, Math.round(snowline(km) / 10) * 10); $('line').textContent = !snow ? 'In the Met Office 2 km ensemble, gusts are about 3.5% stronger for each 100 m above the land around, and 10% weaker for each 100 m below it.' : has() ? `Half of what falls is snow at about ${m(100)} m, 100 km north of the path; ${m(0)} m on it; ${m(-75)} m, 75 km south of it.` : `Draw the path of the low to set where the snow line is. Until then it is about ${m(75)} m everywhere.`;
  for (const b of $('tools').children) b.setAttribute('aria-pressed', b.dataset.t === String(tool)); for (const b of $('how').children) b.setAttribute('aria-pressed', b.dataset.h === D.how); $('raw').setAttribute('aria-pressed', raw); cv.classList.toggle('move', tool === 'move');
}
for (const b of $('tools').children) { b.onclick = () => { tool = /\d/.test(b.dataset.t) ? +b.dataset.t : b.dataset.t; say(); }; }
for (const b of $('tabs').children) b.onclick = () => { D.cur = b.dataset.m; live = null; keep(); draw(); say(); };
for (const b of $('how').children) b.onclick = () => { D.how = b.dataset.h; keep(); say(); };
$('undo').onclick = () => { if (past.length) { const o = past.pop(); next.push(work(o.cur)); Object.assign(D, o); again(); } };      // it goes to the map that changes
$('redo').onclick = () => { if (next.length) { const o = next.pop(); past.push(work(o.cur)); Object.assign(D, o); again(); } };
$('clear').onclick = () => change({ [MAPS[D.cur].ops]: [], ...(D.cur === 'storm' ? { torn: [] } : {}) }); $('noTorn').onclick = () => change({ torn: [] }); $('noPath').onclick = () => change({ path: [], runPath: false });
$('over').onchange = () => { D.over = $('over').checked; keep(); };
$('raw').onclick = () => { setRaw(!raw); again(); };
addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !/^(text|select-one)$/.test(e.target.type || '')) { e.preventDefault(); $(e.shiftKey ? 'redo' : 'undo').click(); } });
let wait = 0; const soon = (f, ms) => { clearTimeout(wait); wait = setTimeout(f, ms); };
for (const id of ['size', 'force', 'air']) { $(id).value = D[id]; $(id).oninput = () => { D[id === 'force' && D.cur === 'gust' ? 'lift' : id] = +$(id).value; say(); if (id === 'size') keep(); else soon(() => again(D.cur), 60); }; }
$('buff').oninput = () => { D.buff = BUFFS[+$('buff').value]; say(); soon(() => again('snow'), 60); }; $('buffNone').onclick = () => { D.buff = 1; again('snow'); };
$('drop').checked = D.drop; $('drop').onchange = () => { D.drop = $('drop').checked; again(); };
for (const id of ['name', 'title', 'sub', 'foot']) { $(id).value = D[id]; $(id).oninput = () => { D[id] = $(id).value; keep(); if (id === 'name' && base) over(); }; }
$('where').replaceChildren(...AREAS.map(([n], i) => new Option(n, i))); $('where').value = D.where; $('where').onchange = () => { D.where = +$('where').value; keep(); whole(Z); draw(); };
addEventListener('resize', () => soon(() => draw(), 140));

// ---------- the picture ----------
const NAVY = '#283673', LOGO = [45, 181, 422, 145], logo = new Image(); logo.src = 'icons/icon-512.png';      // the logo's own background, and the part of the file with the mark on it
/** The finished picture as a canvas, and when it was made: one map as a tall picture, or two or three side by side. */
async function picture() {
  if (!G) return null; await Promise.all([document.fonts.ready, logo.decode().catch(() => { })]); const show = used().length ? used() : ['snow'], n = show.length, one = n === 1, gap = one ? 0 : 24, M = one ? 52 : 40, wide = one ? 1600 : 757;
  const W = one ? 1600 : 2 * M + n * wide + (n - 1) * gap, top = one ? 190 : 176, name = one ? 0 : 74, tall = one ? 1520 : 920, H = one ? 2000 : top + name + tall + 86 + (D.foot ? 62 : 18) + 88, o = document.createElement('canvas'); o.width = W; o.height = H;
  const c = o.getContext('2d'), F = (w, s) => { c.font = `${w} ${s}px ${FONT}`; };
  const text = (t, x, y, col, al = 'left') => { c.textAlign = al; c.textBaseline = 'alphabetic'; c.fillStyle = col; c.fillText(t, x, y); }, fit = (w, s, t, room) => { F(w, s); F(w, s * Math.min(1, room / Math.max(1, c.measureText(t).width))); };
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); const lw = one ? 350 : 320, lh = lw * LOGO[3] / LOGO[2], room = W - 2 * M - lw - 60; c.fillStyle = NAVY; c.fillRect(0, 0, W, top);
  if (logo.naturalWidth) c.drawImage(logo, ...LOGO, W - M - lw, (top - lh) / 2, lw, lh); else { F(700, 40); text('Handry Outlook', W - M, 108, '#fff', 'right'); }
  F(900, 46); text('HOCO', W - M - lw - 56, one ? 92 : 86, '#fff', 'right'); fit(900, one ? 80 : 76, D.title, room - 200); text(D.title, M, one ? 98 : 92, '#fff'); fit(500, 33, D.sub, room); text(D.sub, M, one ? 154 : 144, '#e4eef8');
  const y = top + name + tall; show.forEach((k, i) => {
    const X = one ? 0 : M + i * (wide + gap), m = MAPS[k], s = one ? 1.9 : 1.2, x0 = one ? M : X, all = one ? W - 2 * M : wide, g = one ? 16 : 8, N = m.kinds.length - 1, cw = (all - (N - 1) * g) / N, two = one && k === 'snow', names = one && !two && k !== 'storm' ? m.kinds.slice(1).map(q => q[0]) : m.short, longest = [...names].sort((a, b) => b.length - a.length)[0];
    if (!one) { F(800, 40); text(m.name, X, top + 52, INK); }
    c.save(); c.translate(X, top + name); c.beginPath(); c.rect(0, 0, wide, tall); c.clip(); const v = through(view(wide, tall, AREAS[D.where][1]), Z); paint(c, v, s, 1, k); marks(c, v, s, false, k); c.restore();
    names.forEach((t, j) => { const x = x0 + j * (cw + g), h = one ? 84 : 58, yy = y + (one ? 34 : 16), col = m.kinds[j + 1][1]; c.fillStyle = col; c.beginPath(); c.roundRect(x, yy, cw, h, one ? 14 : 10); c.fill(); fit(800, one ? 34 : 25, longest, cw - (one ? 30 : 14)); c.textBaseline = 'middle'; c.textAlign = 'center'; c.fillStyle = onto(col); c.fillText(t, x + cw / 2, yy + h / 2 + (two ? 17 : 2)); if (two) { F(600, 23); c.fillText('Risk of', x + cw / 2, yy + 23); } });      // the longest one sets the size of them all
  });
  if (D.foot) { fit(600, 28, D.foot, W - 2 * M); text(D.foot, M, one ? y + 176 : y + 122, INK); } const now = new Date(), f = (x) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...x }).format(now); F(500, 24);
  const by = `Drawn by Handry Outlook, ${f({ hour: '2-digit', minute: '2-digit', hour12: false })} on ${f({ day: 'numeric', month: 'long' })}` + (run() ? `, ${one ? '' : 'the snow '}starting from ${source(run())}${turned()}` : ''); fit(500, 24, by, W - 2 * M); text(by, M, H - 62, '#4d5e75'); F(500, 24);
  const data = run()?.data ? `Contains data from ${run().data}. ` : '', fitted = !raw && ((show.includes('snow') && D.force) || (show.includes('gust') && D.lift)); const last = data + (fitted ? `${one ? 'Edges' : 'Edges of ' + show.filter(k => k !== 'storm' && (k === 'snow' ? D.force : D.lift)).map(k => MAPS[k].name.toLowerCase()).join(' and ')} fitted to the height of the land on 500 m squares. ` : '') + 'Land height: Terrain Tiles on AWS'; fit(500, 24, last, W - 2 * M); text(last, M, H - 28, '#4d5e75');
  return [o, now];
}
$('save').onclick = async () => {
  const got = await picture(); if (!got) return; const [o, now] = got;
  o.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `hoco-${used().length > 1 ? 'maps' : used()[0] || 'snow'}-${now.toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2e4); }, 'image/png');
};

/** All that another browser needs to make this map again: see snow-view.js. */
function recipe() {
  const more = D.gust.length || D.storm.length || D.torn.length;      // version 3: snow up to over 6 cm; before that, over 4 cm was the highest; version 4: with the snow nerfed or buffed
  const m = { ...(D.buff === 1 ? { v: 3 } : { v: 4, buff: D.buff }), ...(more ? { gust: D.gust, storm: D.storm, torn: D.torn, lift: D.lift } : {}), ops: D.ops, path: D.path, name: D.name, force: D.force, air: D.air, drop: D.drop, raw, where: D.where, z: [Z.s, Z.x, Z.y] };
  if (run()) { let k = null; try { k = JSON.parse(packs[run().run] || localStorage.getItem(KEY + '-run')); } catch { /* below */ } if (!k || k.id !== run().run) return null; m.run = k; } return JSON.stringify(m);
}
publishing(picture, () => ({ title: D.title, sub: D.sub, note: D.foot }), () => !used().length, recipe);

// ---------- AROME ----------
const inUK = (o) => (t) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...o }).format(new Date(t.replace(/T(\d\d)Z$/, 'T$1:00Z'))), dayOf = inUK({ day: 'numeric', month: 'short' }), timeOf = inUK({ hour: '2-digit', minute: '2-digit', hour12: false });
const runName = (t) => `${t.slice(11, 13)}z ${dayOf(t)}`, clockDay = (t) => `${timeOf(t)} on ${dayOf(t)}`;
const packs = {}; let kept = null;      // the runs in memory, packed to be kept or published, and the one that this browser has kept
let list = null, from = RUNS;
function about() {
  const r = run(), n = $('runNote'); n.classList.toggle('warn', !!r && !r.whole);
  if (r?.best && runs[r.run]) { n.textContent = `The most probable snow forecast of ${clockDay(r.made)} is loaded: ${r.best}, ${r.odds}%. It has the snow from 00:00 on 1 Jan to 06:00 on 2 Jan, for southern England, the Midlands and most of Wales only; further north, draw it yourself. Shift it, paint over it or rub parts out.`; return; }
  if (r?.member && runs[r.run]) { n.textContent = `${r.data}, ${r.member}, is loaded: ${r.g}. It is one possible outcome, not the forecast. It has the snow from 00:00 on 1 Jan to 06:00 on 2 Jan, for southern England, the Midlands and most of Wales only.${r.low ? '' : ' It has no path of the low, so draw one or pick one below.'} Shift it, paint over it or rub parts out.`; return; }
  n.textContent = r ? (runs[r.run] ? `${runName(r.run)} is loaded, with the snow from 00:00 on 1 Jan up to ${clockDay(r.until)}.` + (r.whole ? '' : ' The run ends there, so later snow is missing.') + ' Shift it, paint over it or rub parts out.' : 'The snow of this run could not be loaded.')
    : 'Loads the most probable snow forecast of New Year Watch, one run of Météo-France\'s 1.3 km model, or any ensemble member, with its path of the low, for you to change. It replaces your drawing; Undo brings that back.';
}
const readJson = async (u) => { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw 0; return r.json(); };
let snow = null, snowFrom = RUNS;      // New Year Watch's newest snow update
const NAMES = { one: 'strictly north of the M4', mid: 'in between', two: 'along the M4 and around it' };
/** Its most likely snowy scenario: the forecast picked for it or, without one, the middle value of its forecasts. */
const leading = () => { const g = snow.best?.route || Object.keys(NAMES).filter(k => snow.layers.includes(`${k}-fall-likely`)).sort((a, b) => snow.odds[b] - snow.odds[a])[0]; return g && { g, layer: snow.best ? 'best-fall-likely' : `${g}-fall-likely`, path: (snow.best?.track || snow.track[g] || []).map(q => [+q[1].toFixed(3), +q[2].toFixed(3)]) }; };
async function runList() {
  const arome = async (b) => { const j = await readJson(b + 'arome.json'); if (j.form !== 1 || !j.runs.length) throw 0; return j; }, watch = async (b) => { const j = await readJson(b + 'snow.json'); if (j.form !== 4) throw 0; return j; };
  await Promise.all([(async () => { try { list = await arome(RUNS); from = RUNS; } catch { if (!list) try { list = await arome(SEEDS); from = SEEDS; } catch { /* said below */ } } })(),
    (async () => { try { snow = await watch(RUNS); snowFrom = RUNS; } catch { if (!snow) try { snow = await watch('data/new-year/'); snowFrom = 'data/new-year/'; } catch { /* said below */ } } })()]);
  const group = (label, o) => { const g = document.createElement('optgroup'); g.label = label; g.append(...o); return g; }, L = snow && leading();
  if (!list && !L) { $('run').replaceChildren(new Option('The forecasts could not be loaded', '')); return; }
  $('run').replaceChildren(new Option('Choose a forecast', ''), ...(L ? [group('New Year Watch', [new Option(`Most probable snow: ${NAMES[L.g]}, ${snow.odds[L.g]}% (${clockDay(snow.made)})`, 'best')])] : []),
    ...(list ? [group('AROME, Météo-France', list.runs.map((r, i) => new Option(`${runName(r.run)}${i ? '' : ', newest'} (snow to ${timeOf(r.until)}, ${dayOf(r.until)})`, r.run)))] : []));
}
/** Unpacks a run. Only the runs that the drawing, Undo and Redo use stay in memory. */
async function loaded(id, m) {
  const used = new Set([D, ...past, ...next].map(o => o.ops[0]?.run)); for (const k in runs) if (!used.has(k)) { delete runs[k]; delete packs[k]; }
  runs[id] = await unpack(m.gz, m.top, m.wide, m.tall, m.by); let s = ''; for (const x of m.gz) s += String.fromCharCode(x); packs[id] = JSON.stringify({ id, top: m.top, wide: m.wide, tall: m.tall, by: m.by, gz: btoa(s) });
}
/** Keeps the run of the drawing in this browser. */
function keepRun() { const id = run()?.run; if (!id || id === kept || !packs[id]) return; try { localStorage.setItem(KEY + '-run', packs[id]); kept = id; } catch { /* a private window */ } }
/** The snow at a point, from a grid of 1 km; below 0 outside it. */
const reader = ([lon0, lat0, dx, dy, nx, ny], z) => (lon, lat) => { const x = (lon - lon0) / dx, y = (lat0 - lat) / dy; if (x < 0 || y < 0 || x >= nx - 1 || y >= ny - 1) return -1; const i = x | 0, j = y | 0, e = x - i, f = y - j, a = j * nx + i; return (1 - f) * ((1 - e) * z(a) + e * z(a + 1)) + f * ((1 - e) * z(a + nx) + e * z(a + nx + 1)); };
const south = () => { D.over = true; if (D.where !== 1) { D.where = 1; $('where').value = 1; whole(Z); } };
async function loadBest() {
  const S = snow, L = leading(), id = 'best-' + S.made, q = await fetch(snowFrom + S.file); if (!q.ok) throw 0;
  const all = new Uint8Array(await new Response(q.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), [lon0, lat0, dx, dy, nx, ny] = S.grid, k = S.layers.indexOf(L.layer), z = all.subarray(k * nx * ny, (k + 1) * nx * ny);
  if (z.length !== nx * ny) throw 0;
  await loaded(id, await pack(reader(S.grid, i => z[i] / 10), L.path)); south();
  change({ ops: [{ run: id, best: NAMES[L.g], odds: S.odds[L.g], made: S.made, data: S.best ? S.best.name : S.models.map(m => m.name).join(', '), until: S.end, whole: true, x: 0, y: 0 }], ...(L.path.length > 1 ? { path: L.path, runPath: true } : {}) });
}
$('run').onchange = async () => {
  const id = $('run').value, r = list && list.runs.find(x => x.run === id); $('run').value = ''; if (!r && id !== 'best' || !G) return; $('runNote').textContent = 'Loading the forecast…';
  try {
    if (id === 'best') return void await loadBest();
    if (!runs[id]) { const q = await fetch(from + r.file); if (!q.ok) throw 0; const [top, wide, tall] = list.grid; await loaded(id, { gz: new Uint8Array(await q.arrayBuffer()), top, wide, tall, by: list.by }); }
    D.over = true; change({ ops: [{ run: id, until: r.until, whole: r.whole, x: 0, y: 0 }], ...(r.path.length > 1 ? { path: r.path, runPath: true } : {}) });
  } catch { $('runNote').textContent = 'That forecast could not be loaded. Try again in a moment.'; }
};
/** The run of a drawing from before, kept in this browser because the server only has the newest ones. */
async function again0() { const r = run(); if (!r) return; try { const t = localStorage.getItem(KEY + '-run'), k = JSON.parse(t); if (k.id !== r.run) return; packs[k.id] = t; kept = k.id; runs[k.id] = await unpack(Uint8Array.from(atob(k.gz), x => x.charCodeAt(0)), k.top, k.wide, k.tall, k.by); } catch { /* said on the page */ } }

// ---------- any member of an ensemble ----------
const SCENES = { two: 'along the M4 and around it', mid: 'in between', one: 'strictly north of the M4', none: 'no widespread snow' }, big = (t) => t[0].toUpperCase() + t.slice(1);
let I = null, memFrom = RUNS, book = null, turn = 0, laid = null, page = null;      // the list of runs, the members of the run that is chosen, the path that came with a member, the last file of snow
const ensNow = () => I.models.find(m => m.id === $('ens').value), runNow = () => ensNow().runs.find(r => r.file === $('ensRun').value), keyOf = (m) => (m.r ? m.r.slice(11, 13) + 'z' : '') + m.m;
const memName = (m) => `${m.r ? m.r.slice(11, 13) + 'z, ' : ''}${m.m ? 'member ' + m.m : book.id === 'ifs' ? 'main run' : 'control run'}`, amount = (v) => v < .05 ? '0' : v < 1 ? 'under 1' : String(Math.round(v));
async function members() {
  let d, f = RUNS; const get = async (b) => { const j = await readJson(b + 'members/index.json'); if (j.form !== 1) throw 0; return j; };
  try { d = await get(RUNS); } catch { if (I) return; f = 'data/new-year/'; d = await get(f); }
  const was = I && $('ens').value, place = I ? $('ensPlace').value : null; I = d; memFrom = f; I.models = I.models.map(m => ({ ...m, runs: m.runs.filter(r => r.snow) })).filter(m => m.runs.length);
  $('ens').replaceChildren(...I.models.map(m => new Option(m.name, m.id))); if (I.models.some(m => m.id === was)) $('ens').value = was; $('ensPlace').replaceChildren(...I.places.map((p, i) => new Option(p[0], i))); $('ensPlace').value = place ?? Math.max(0, I.places.findIndex(p => p[0] === 'Bristol')); return true;
}
function ensRuns(want) { const M = ensNow(); $('ensRun').replaceChildren(...M.runs.map((r, i) => new Option(`${runName(r.run.slice(0, 13) + 'Z')}${i ? '' : ', newest'}`, r.file))); if (M.runs.some(r => r.file === want)) $('ensRun').value = want; }
function names(want = $('member').value) {
  const p = +$('ensPlace').value, n = I.places[p][0]; $('member').replaceChildren(new Option('Choose a member', ''), ...Object.keys(SCENES).map(g => {
    const q = book.members.filter(m => m.g === g).sort((a, b) => b.fall[p] - a.fall[p]), o = document.createElement('optgroup'); o.label = `${big(SCENES[g])}: ${q.length} of ${book.members.length}`; o.append(...q.map(m => new Option(`${big(memName(m))}: ${n} ${amount(m.fall[p])} cm`, keyOf(m)))); return o; }).filter(o => o.children.length)); $('member').value = want; if ($('member').selectedIndex < 0) $('member').value = ''; steps();
}
const steps = () => { const i = $('member').selectedIndex; $('memPrev').disabled = i < 2; $('memNext').disabled = i < 0 || i >= $('member').length - 1; };
async function ensBook(want) {
  const mine = ++turn, r = runNow(); $('member').disabled = true; $('member').replaceChildren(new Option('Loading the members…', '')); $('memPrev').disabled = $('memNext').disabled = true; $('ensAll').href = `new-year-members.html#${ensNow().id}/${r.file.slice(-10)}`;
  try { const d = await readJson(`${memFrom}members/${r.file}.json`); if (mine !== turn) return false; book = { ...d, file: r.file, name: ensNow().name, members: d.members.filter(m => m.fall) }; $('member').disabled = false; names(want ?? ''); return true; } catch { if (mine === turn) { book = null; $('member').replaceChildren(new Option('They could not be loaded', '')); } return false; }
}
/** Loads one member. Going from one to the next does not fill Undo: it goes back to what was drawn before the first. */
async function loadMember(key) {
  const B = book, m = B?.members.find(x => keyOf(x) === key); if (!m || !G) return; const mine = ++turn, id = `${B.file}-${key}`; $('runNote').textContent = 'Loading the member…';
  try {
    const track = (m.t || []).map(q => [q[1], q[2]]), own = D.path.length > 1 && !D.runPath && D.path !== laid, path = track.length > 1 ? track : own ? D.path : [];      // without a path of its own, one that was drawn by hand stays
    if (!runs[id]) {
      if (page?.file !== B.file) { const q = await fetch(`${memFrom}members/${B.file}-fall.bin.gz`); if (!q.ok) throw 0; page = { file: B.file, z: new Uint8Array(await new Response(q.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) }; }
      const n = I.grid[4] * I.grid[5], at = m.n * n, z = page.z, L = I.levels; if (page.file !== B.file || z.length < at + n) throw 0; await loaded(id, await pack(reader(I.grid, i => L[z[at + i]]), path)); if (mine !== turn) return;
    }
    const o = D.ops[0], only = !!o?.member && D.ops.length === 1 && !o.x && !o.y && D.path === laid; south(); const r = (m.r || B.run).slice(0, 13) + 'Z';
    change({ ops: [{ run: id, member: `${runName(r)}, ${m.m ? 'member ' + m.m : B.id === 'ifs' ? 'main run' : 'control run'}`, g: SCENES[m.g], low: track.length > 1, data: B.name, until: I.end.slice(0, 13) + 'Z', whole: true, x: 0, y: 0 }], path, runPath: track.length > 1 }); laid = D.path; if (only) { past.pop(); say(); }
  } catch { if (mine === turn) $('runNote').textContent = 'That member could not be loaded. Try again in a moment.'; }
}
const start = async () => { if (I) return true; try { await members(); } catch { $('member').replaceChildren(new Option('They could not be loaded', '')); return false; } ensRuns(); return true; };
$('any').ontoggle = async () => { if ($('any').open && !I && await start() && !book) ensBook(); };
$('ens').onchange = () => { ensRuns(); ensBook(); }; $('ensRun').onchange = () => ensBook(); $('ensPlace').onchange = () => book && names(); $('member').onchange = () => { steps(); if ($('member').value) loadMember($('member').value); };
for (const [b, d] of [['memPrev', -1], ['memNext', 1]]) $(b).onclick = () => { $('member').selectedIndex += d; steps(); loadMember($('member').value); };
/** A member that was picked on the page with all of them: #gefs/2026123100/24. */
async function linked() {
  const [e, r, k] = location.hash.slice(1).split('/'); if (!k) return; history.replaceState(null, '', location.pathname + location.search); if (!await start()) return;
  const M = I.models.find(m => m.id === e), q = M?.runs.find(x => x.file.endsWith('-' + r)); if (!q) { $('runNote').textContent = 'That member is no longer kept. Pick another one below.'; $('any').open = true; return; }
  $('ens').value = e; ensRuns(q.file); $('any').open = true; if (await ensBook(k)) await loadMember(k);
}
addEventListener('hashchange', linked);
/** New runs come into the lists; what is chosen stays. */
async function newRuns() { if (!I || !$('any').open) return; const was = $('ensRun').value, first = $('ensRun').selectedIndex === 0, picked = $('member').value; try { if (!await members()) return; } catch { return; } ensRuns(was); if ($('ensRun').value !== was || (first && !picked && $('ensRun').selectedIndex)) { if (!picked) $('ensRun').selectedIndex = 0; ensBook(); } }

// ---------- the paths in the forecasts ----------
const ROUTES = { one: 'Snow strictly north of the M4', mid: 'In between', two: 'Snow along the M4' }; let tracks = {};
$('from').onchange = () => { const t = tracks[$('from').value]; $('from').value = ''; if (t) change({ path: t, runPath: false }); };
async function forecasts() {
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw 0; return r.json(); }; let s; try { s = await get('https://raw.githubusercontent.com/Handry-Outlook/HOCO-V2.0/new-year-data/snow.json'); } catch { s = await get('data/new-year/snow.json'); }
  for (const g in ROUTES) { const t = (s.track[g] || []).map(q => [+q[1].toFixed(3), +q[2].toFixed(3)]); if (t.length > 1) { tracks[g] = t; $('from').append(new Option(ROUTES[g], g)); } }
}
(async () => {
  say(); $('read').textContent = 'Loading the land heights…';
  await land0();
  await again0(); solve(); await document.fonts.ready; draw(); say(); forecasts().catch(() => { }); runList(); linked(); setInterval(() => { if (!document.hidden) { runList(); newRuns(); } }, 3e5);
})().catch(() => { $('read').textContent = 'The land heights could not be loaded. Refresh the page to try again.'; });
