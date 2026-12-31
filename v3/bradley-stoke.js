// The Bradley Stoke weather diary: readings typed in by hand, kept in this browser (and, signed in, on every device: bradley-stoke-sync.js), and graphs of them.
import { TYPES, FORCE, CALM, H, DAY, clock, date, dated, weekday, num, midnight, fell, wetbulb, daily, plan, nearest, paint } from './bradley-stoke-chart.js?v=2';
import { merge, start, sync, signIn, signOut, wake, signedIn } from './bradley-stoke-sync.js?v=1';
import { table as rowsOf } from './bradley-stoke-file.js?v=1';

const $ = (id) => document.getElementById(id), el = (tag, o = {}, ...kids) => { const e = Object.assign(document.createElement(tag), o); e.append(...kids); return e; };
const KEY = 'hoco-my-weather-1', NUMS = { T: ['Temperature', -30, 45], r: ['Rain', 0, 300], d: ['Snow depth', 0, 300], lo: ['Lowest temperature', -30, 45], hi: ['Highest temperature', -30, 45], h: ['Humidity', 0, 100], p: ['Pressure', 900, 1070], w: ['Wind', 0, 200], g: ['Strongest gust', 0, 200] };
const SPANS = [['24 hours', 1], ['3 days', 3], ['7 days', 7], ['30 days', 30], ['1 year', 365], ['All', 0], ['Dates', -1]];
let items = [], kind = '', force = 0, edit = null, own = false, span = 1, back = 0, L = null, on = null, rows = 15, undoing = null, duo = false, own2 = null;

// ---------- the readings ----------
function read() { try { const d = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(d?.items) ? d.items : []; } catch { return []; } }
function write() { try { localStorage.setItem(KEY, JSON.stringify({ v: 1, items })); return true; } catch { return false; } }
/** Another tab may have written since: join first, so that nothing gets lost. */
function change(list) { items = merge(merge(read(), items), list); const ok = write(); show(); sync(); return ok; }
const live = () => items.filter(q => !q.x).sort((a, b) => a.t < b.t ? -1 : a.t > b.t ? 1 : 0), stamp = () => new Date().toISOString(), id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- the form ----------
const pad = (n) => String(n).padStart(2, '0'), local = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const ORDER = ['clear', 'cloud', 'drizzle', 'rain', 'sleet', 'snow', 'pellets', 'hail', 'ice', 'dry'];      // 'dry' only for older readings that have it
for (const k of ORDER) { const b = el('button', { type: 'button' }), i = el('i'); i.style.background = TYPES[k][1]; b.dataset.k = k; b.append(i, TYPES[k][0]); b.onclick = () => { kind = kind === k ? '' : k; if (!kind || CALM.has(kind)) force = 0; chips(); }; $('types').append(b); }
FORCE.slice(1).forEach((n, i) => { const b = el('button', { type: 'button', textContent: n }); b.onclick = () => { force = force === i + 1 ? 0 : i + 1; chips(); }; $('force').append(b); });
function chips() { for (const b of $('types').children) { b.setAttribute('aria-pressed', b.dataset.k === kind); if (b.dataset.k === 'dry') b.hidden = kind !== 'dry'; } [...$('force').children].forEach((b, i) => b.setAttribute('aria-pressed', force === i + 1)); $('forceRow').hidden = !kind || CALM.has(kind); }
function tick() { if (!own && !edit) $('t').value = local(Date.now()); $('tNow').hidden = !own || !!edit; }
$('t').oninput = () => { own = true; tick(); }; $('tNow').onclick = () => { own = false; tick(); }; setInterval(tick, 15e3);
for (const b of document.querySelectorAll('.sign')) b.onclick = () => { const f = $(b.dataset.for), v = f.value.trim(); f.value = /^[-−]/.test(v) ? v.slice(1) : '-' + v; f.focus(); };
function blank() { edit = null; own = false; kind = ''; force = 0; for (const k of [...Object.keys(NUMS), 'n', 'wd']) $(k).value = ''; wrong(''); $('form').classList.remove('edit'); $('formTitle').textContent = 'Add a reading'; $('save').textContent = 'Save reading'; $('cancel').hidden = true; chips(); tick(); }
function wrong(t, f) { $('err').textContent = t; for (const k of [...Object.keys(NUMS), 't']) { $(k).classList.toggle('bad', k === f); $(k).toggleAttribute('aria-invalid', k === f); } if (f) { if ($('more').contains($(f))) $('more').open = true; $(f).focus(); } return null; }
/** What was typed as a reading, or null after saying what is wrong. */
function typed() {
  const q = {}; if (!$('t').value) return wrong('Choose a date and time.', 't'); const t = new Date($('t').value); if (!(t > new Date('2000-01-01'))) return wrong('That date is too long ago.', 't'); if (+t > Date.now() + 5 * 6e4) return wrong('That time has not come yet.', 't'); q.t = t.toISOString();
  for (const [k, [name, a, b]] of Object.entries(NUMS)) { const v = $(k).value.trim().replace('−', '-').replace(',', '.'); if (!v) continue; const x = Number(v); if (!Number.isFinite(x)) return wrong(`${name}: type a number.`, k); if (x < a || x > b) return wrong(`${name}: it should be between ${num(a)} and ${num(b)}.`, k); q[k] = Math.round(x * 100) / 100; }
  if (q.lo != null && q.hi != null && q.lo > q.hi) return wrong('The lowest temperature is above the highest.', 'lo'); if (kind) q.k = kind; if (force) q.s = force; if ($('n').value.trim()) q.n = $('n').value.trim(); const any = Object.keys(q).length > 1; if ($('wd').value) q.wd = $('wd').value;
  if (!any && !q.wd) return wrong('Fill in at least one thing.'); wrong(''); return q;
}
$('form').onsubmit = (e) => {
  e.preventDefault(); const q = typed(); if (!q) return; const was = edit, ok = change([{ id: was || id(), ...q, u: stamp(), wait: 1 }]);
  toast(ok ? `${was ? 'Changed' : 'Saved'}: ${[clock(q.t), q.T != null ? num(q.T) + '°C' : '', fell(q).toLowerCase(), q.d != null ? num(q.d) + ' cm of snow' : ''].filter(Boolean).join(', ')}.` : 'This browser does not let the page keep anything. Save your readings as a file before you close it.');
  blank(); if (+new Date(q.t) < range()[0] || back) { back = 0; if (+new Date(q.t) < range()[0]) span = SPANS.findIndex(([, n]) => !n || Date.now() - new Date(q.t) < n * DAY); show(); }
};
$('cancel').onclick = blank;
$('again').onclick = () => { const q = live().at(-1); if (!q) return; for (const k of ['T', 'd']) $(k).value = q[k] ?? ''; kind = q.k || ''; force = q.s || 0; chips(); $('T').focus(); $('T').select(); };
function change0(q) { blank(); edit = q.id; for (const k of [...Object.keys(NUMS), 'n', 'wd']) $(k).value = q[k] ?? ''; $('t').value = local(q.t); kind = q.k || ''; force = q.s || 0; chips(); $('more').open = ['lo', 'hi', 'h', 'p', 'w', 'g', 'wd'].some(k => q[k] != null); $('form').classList.add('edit'); $('formTitle').textContent = 'Change this reading'; $('save').textContent = 'Save change'; $('cancel').hidden = false; tick(); $('form').scrollIntoView({ block: 'center' }); $('T').focus({ preventScroll: true }); }
function remove(q) { if (edit === q.id) blank(); change([{ id: q.id, t: q.t, x: 1, u: stamp(), wait: 1 }]); toast(`Deleted the reading of ${clock(q.t)}, ${date(q.t)}.`, () => change([{ ...q, u: stamp(), wait: 1 }])); }
let gone; function toast(t, undo) { const b = $('toast'); b.firstElementChild.textContent = t; b.lastElementChild.hidden = !undo; undoing = undo; b.hidden = false; clearTimeout(gone); gone = setTimeout(() => { b.hidden = true; }, undo ? 9e3 : 4500); }
$('toast').lastElementChild.onclick = () => { undoing?.(); $('toast').hidden = true; };

// ---------- the graphs ----------
SPANS.forEach(([n], i) => { const b = el('button', { type: 'button', textContent: n }); b.onclick = () => { if (SPANS[i][1] < 0) pick(...range()); else { span = i; back = 0; on = null; show(); } }; $('spans').append(b); });
/** Shows the time from a to b, chosen by hand. */
function pick(a, b) { own2 = [+a, +b]; span = SPANS.length - 1; back = 0; on = null; $('from').value = local(a); $('to').value = local(b); $('dateSay').textContent = ''; show(); }
$('from').onchange = $('to').onchange = () => { const a = new Date($('from').value), b = new Date($('to').value); if (!(+a && +b)) return; if (b - a < 6e5) { $('dateSay').textContent = 'The end has to be after the start.'; return; } pick(a, b); };
for (const b of $('views').children) b.onclick = () => { duo = b.dataset.v === 'duo'; on = null; show(); };
/** From when to when. Longer times are whole days. */
function range() {
  if (SPANS[span][1] < 0 && own2) { const d = (own2[1] - own2[0]) * back; return [own2[0] - d, own2[1] - d]; }
  const n = SPANS[span][1], a = live(), now = Date.now(); if (!n) { const t = a.length ? midnight(a[0].t) : midnight(now); return now - t < 2 * DAY ? [t, now + H / 2] : [t, midnight(now) + DAY]; }
  const end = n > 8 ? midnight(now) + DAY : now + n * H / 4, to = end - back * n * DAY; return [to - n * DAY, to];
}
$('older').onclick = () => { back++; on = null; show(); }; $('newer').onclick = () => { back = Math.max(0, back - 1); on = null; show(); };
function graph() {
  const cv = $('graph'), w = cv.parentElement.clientWidth, [a, b] = range(), all = live(); const wide = b - a > 8.1 * DAY; L = plan(all, a, b, w, duo && !wide ? w < 520 ? 230 : 330 : 0); $('views').hidden = wide; $('dates').hidden = SPANS[span][1] >= 0; for (const x of $('views').children) x.setAttribute('aria-pressed', (x.dataset.v === 'duo') === duo); const s = Math.min(3, devicePixelRatio || 1), empty = !L.P.length;
  cv.hidden = empty; $('pic').disabled = empty; $('tip').hidden = true; $('empty').textContent = !empty ? '' : L.items.length ? 'No temperature or snow depth in this time.' : all.length ? 'No readings in this time. Go back with ‹ or choose other dates.' : 'Your graphs appear here after your first reading.';
  if (!empty) { cv.width = Math.round(w * s); cv.height = Math.round(L.h * s); cv.style.height = L.h + 'px'; ink(); }
  $('older').disabled = !SPANS[span][1] || !all.length || +new Date(all[0].t) >= a; $('newer').disabled = !back; [...$('spans').children].forEach((x, i) => x.setAttribute('aria-pressed', i === span)); $('spanSay').textContent = words(a, b);
  const k = L.P.some(p => p.id === 'k'), two = duo && !L.byDay; $('key').hidden = empty; $('key').textContent = (L.byDay ? '' : `Dotted lines: more than ${two ? 3 : 6} hours between readings.${two ? ' Thicker strip: heavier.' : ''}`) + (k && !L.byDay ? ' Bigger dots: heavier. Bars join readings of the same kind up to 3 hours apart.' : '') + (L.byDay ? 'One value for each day you made a reading.' : '');
}
const words = (a, b) => { const e = Math.max(a, Math.min(b - 1, Date.now())), Y = (t) => new Date(t).getFullYear(), y = Y(a) !== Y(e) || Y(e) !== Y(Date.now()), f = y || b - a > 40 * DAY ? dated : date; return midnight(a) === midnight(e) ? y ? dated(a) : weekday(a) : `${f(a)} to ${f(e)}`; };
function ink() { const cv = $('graph'), c = cv.getContext('2d'), s = cv.width / L.w; c.setTransform(s, 0, 0, s, 0, 0); c.fillStyle = '#fff'; c.fillRect(0, 0, L.w, L.h); paint(c, L, on); }
/** Everything about one reading, or one day, line by line. */
function lines(q) {
  if (L.byDay) return [weekday(q.t), q.hi != null ? `${num(q.lo)} to ${num(q.hi)}°C` : '', q.r != null ? `Rain ${num(q.r)} mm` : '', q.d != null ? `Snow up to ${num(q.d)} cm deep` : '', Object.keys(q.k).map(k => TYPES[k]?.[0]).filter(Boolean).join(', '), q.g != null ? `Gusts to ${num(q.g, 0)} mph` : '', q.p != null ? `${num(q.p)} hPa on average` : '', `${q.n} ${q.n === 1 ? 'reading' : 'readings'}`];
  return [`${clock(q.t)}, ${weekday(q.t)}`, q.T != null ? `${num(q.T)}°C${q.h != null && q.h >= 5 && q.h <= 99 ? `, wet-bulb about ${num(wetbulb(q.T, q.h))}°C` : ''}` : '', q.lo != null || q.hi != null ? [q.lo != null ? `Lowest ${num(q.lo)}°C` : '', q.hi != null ? `highest ${num(q.hi)}°C` : ''].filter(Boolean).join(', ').replace(/^./, x => x.toUpperCase()) : '', fell(q), q.r != null ? `Rain ${num(q.r, 2)} mm` : '', q.d != null ? `Snow ${num(q.d)} cm deep` : '', q.w != null || q.g != null || q.wd ? ['Wind', q.wd ? 'from ' + q.wd : '', q.w != null ? num(q.w, 0) + ' mph' : '', q.g != null ? `gusts ${num(q.g, 0)} mph` : ''].filter(Boolean).join(' ') : '', q.p != null ? `${num(q.p)} hPa` : '', q.h != null ? `Humidity ${num(q.h, 0)}%` : '', q.n || ''];
}
function point(q, y = 40) { on = q; ink(); const t = $('tip'); t.hidden = !q; if (!q) return; const [a, ...b] = lines(q).filter(Boolean); t.replaceChildren(el('b', { textContent: a }), ...b.map(x => el('span', { textContent: x }))); const x = L.x(L.byDay ? q.t + DAY / 2 : q.t), w = t.offsetWidth; t.style.left = (x + w + 16 > L.w ? Math.max(0, x - w - 12) : x + 12) + 'px'; t.style.top = Math.max(0, Math.min(L.h - t.offsetHeight, y - t.offsetHeight / 2)) + 'px'; }
$('graph').onpointermove = $('graph').onpointerdown = (e) => { const r = $('graph').getBoundingClientRect(), q = nearest(L, e.clientX - r.left); if (q) point(q, e.clientY - r.top); };
$('graph').onpointerleave = (e) => { if (e.pointerType === 'mouse') point(null); }; $('graph').onblur = () => point(null);
$('graph').onkeydown = (e) => { if (e.key === 'Escape') return point(null); const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d || !L?.rows.length) return; e.preventDefault(); const i = on ? L.rows.indexOf(on) + d : d > 0 ? 0 : L.rows.length - 1; point(L.rows[Math.max(0, Math.min(L.rows.length - 1, i))]); };
let sized; addEventListener('resize', () => { clearTimeout(sized); sized = setTimeout(() => { on = null; graph(); }, 120); });

const logo = new Image(), LOGO = [45, 181, 422, 145]; logo.src = 'icons/icon-512.png';      // the part of the file with the mark on it
$('pic').onclick = async () => {
  await Promise.all([document.fonts.ready, logo.decode().catch(() => { })]); const [a, b] = range(), two = duo && b - a <= 8.1 * DAY, W = two ? 960 : 800, M = 26, P = plan(live(), a, b, W - 2 * M, two ? 236 : 0), top = 88, o = document.createElement('canvas'), c = o.getContext('2d'); o.width = W * 2; o.height = Math.round((top + 22 + P.h + 44) * 2); c.scale(2, 2);
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, o.height); c.fillStyle = '#283673'; c.fillRect(0, 0, W, top); const lw = 160, lh = lw * LOGO[3] / LOGO[2]; if (logo.naturalWidth) c.drawImage(logo, ...LOGO, W - M - lw, (top - lh) / 2, lw, lh);
  c.fillStyle = '#fff'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.font = '900 30px Inter, system-ui, sans-serif'; c.fillText(two ? 'Bradley Stoke: snow and temperature' : 'Bradley Stoke weather', M, 46); c.font = '500 16px Inter, system-ui, sans-serif'; c.fillText(words(a, b), M, 70);
  c.save(); c.translate(M, top + 22); paint(c, P); c.restore(); c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = '#4d5e75'; c.font = '500 12.5px Inter, system-ui, sans-serif'; c.fillText(`My own readings in Bradley Stoke, Bristol: ${P.items.length} of them. Saved ${clock(Date.now())}, ${dated(Date.now())}.`, M, top + 22 + P.h + 26);
  o.toBlob(x => give(x, `bradley-stoke-weather-${local(Date.now()).slice(0, 16).replace(/[:T]/g, '-')}.png`), 'image/png');
};
function give(blob, name) { const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2e4); }

// ---------- the numbers around them ----------
function show() {
  const a = live(), days = daily(a), today = days.find(o => o.t === midnight(Date.now())), last = a.at(-1), of = (k) => a.findLast(q => q[k] != null), ago = (t) => midnight(t) === midnight(Date.now()) ? `at ${clock(t)}` : `${clock(t)}, ${date(t)}`;
  $('again').hidden = !last || Date.now() - new Date(last.t) > 6 * H; $('now').textContent = last ? `Last reading ${ago(last.t)}${fell(last) ? `: ${fell(last).toLowerCase()}` : ''}.` : 'Write down what you see and measure. The graphs draw themselves.';
  const T = of('T'), d = of('d'), week = days.filter(o => o.t > midnight(Date.now() - 6.5 * DAY)), rain = week.filter(o => o.r != null).reduce((n, o) => n + o.r, 0), tile = (n, v, s) => el('div', {}, el('dt', { textContent: n }), el('dd', {}, v, el('small', { textContent: s })));
  $('tiles').hidden = !a.length; $('tiles').replaceChildren(...[T && tile('Temperature', num(T.T) + '°C', ago(T.t)), today?.hi != null && tile('Today so far', today.hi === today.lo ? num(today.hi) + '°C' : `${num(today.lo)} to ${num(today.hi)}°C`, 'lowest to highest'), a.some(q => q.r != null) && tile('Rain today', num(today?.r || 0) + ' mm', `${num(rain)} mm in the last 7 days`), d && tile('Snow depth', num(d.d) + ' cm', ago(d.t))].filter(Boolean));
  graph();
  const seen = L.items.filter(q => q.k), n = {}; for (const q of seen) n[q.k] = (n[q.k] || 0) + 1; const top = Object.entries(n).sort((x, y) => y[1] - x[1]); $('fellCard').hidden = !top.length; $('fellSay').textContent = `Number of readings with each, ${words(L.from, L.to)}.`;
  $('fell').replaceChildren(...top.map(([k, v]) => { const i = el('i'); i.style.cssText = `background:${TYPES[k]?.[1] || '#888'};width:${v / top[0][1] * 80}%`; return el('li', {}, TYPES[k]?.[0] || k, el('span', {}, i, String(v))); }));
  const best = (list, k, up) => list.filter(o => o[k] != null).reduce((x, y) => !x || (up ? y[k] > x[k] : y[k] < x[k]) ? y : x, null), R = []; const rec = (name, o, k, unit) => { if (o && !(k !== 'lo' && k !== 'hi' && !o[k])) R.push(el('div', {}, el('dt', { textContent: name }), el('dd', { textContent: num(o[k]) + unit }), el('dd', { textContent: dated(o.t) }))); };
  rec('Highest temperature', best(days, 'hi', 1), 'hi', '°C'); rec('Lowest temperature', best(days, 'lo', 0), 'lo', '°C'); rec('Wettest day', best(days, 'r', 1), 'r', ' mm'); rec('Deepest snow', best(days, 'd', 1), 'd', ' cm'); rec('Strongest gust', best(days, 'g', 1), 'g', ' mph'); rec('Lowest pressure', best(a, 'p', 0), 'p', ' hPa');
  const snowy = days.filter(o => o.k.snow || o.k.pellets).length; if (snowy) R.push(el('div', {}, el('dt', { textContent: 'Days with snow falling' }), el('dd', { textContent: snowy }), el('dd'))); $('best').replaceChildren(...R); $('bestCard').hidden = !R.length;
  table(a);
}
const COLS = [['Time', q => `${clock(q.t)}, ${dated(q.t)}`], ['Temperature', q => q.T != null ? num(q.T) + '°C' : '', 'T'], ['Weather', fell, 'k'], ['Rain', q => q.r != null ? num(q.r, 2) + ' mm' : '', 'r'], ['Snow depth', q => q.d != null ? num(q.d) + ' cm' : '', 'd'], ['Lowest', q => q.lo != null ? num(q.lo) + '°C' : '', 'lo'], ['Highest', q => q.hi != null ? num(q.hi) + '°C' : '', 'hi'], ['Humidity', q => q.h != null ? num(q.h, 0) + '%' : '', 'h'], ['Pressure', q => q.p != null ? num(q.p) + ' hPa' : '', 'p'], ['Wind', q => [q.wd, q.w != null ? num(q.w, 0) + ' mph' : ''].filter(Boolean).join(' '), 'w', 'wd'], ['Gust', q => q.g != null ? num(q.g, 0) + ' mph' : '', 'g'], ['Note', q => q.n || '', 'n']];
function table(a) {
  $('listCard').hidden = !a.length; const cols = COLS.filter(([, , ...k]) => !k.length || a.some(q => k.some(z => q[z] != null))), side = (n) => ['Time', 'Weather', 'Note', 'Wind'].includes(n) ? n === 'Note' ? 'note' : '' : 'num';
  $('cols').replaceChildren(...cols.map(([n]) => el('th', { scope: 'col', textContent: n, className: side(n) })), el('td'));
  $('list').replaceChildren(...a.slice(-rows).reverse().map(q => { const b = (t, f) => { const x = el('button', { type: 'button', className: 'btn', textContent: t, onclick: f }); x.setAttribute('aria-label', `${t} the reading of ${clock(q.t)}, ${date(q.t)}`); return x; }; return el('tr', {}, ...cols.map(([n, f]) => { const x = el('td', { textContent: f(q), className: side(n) }); x.dataset.l = n; return x; }), el('td', {}, b('Change', () => change0(q)), b('Delete', () => remove(q)))); })); $('moreRows').hidden = a.length <= rows;
}
$('moreRows').onclick = () => { rows += 50; table(live()); };

// ---------- files ----------
const FILE = [['time', 't'], ['temperature_c', 'T'], ['weather', 'k'], ['heaviness_1_to_3', 's'], ['rain_mm', 'r'], ['snow_depth_cm', 'd'], ['lowest_c', 'lo'], ['highest_c', 'hi'], ['humidity_percent', 'h'], ['pressure_hpa', 'p'], ['wind_mph', 'w'], ['gust_mph', 'g'], ['wind_from', 'wd'], ['note', 'n'], ['id', 'id']];
$('csv').onclick = () => { const a = live(), cell = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; if (!a.length) { $('fileSay').textContent = 'There is nothing to save yet.'; return; } give(new Blob(['\ufeff' + [FILE.map(f => f[0]).join(','), ...a.map(q => FILE.map(([, k]) => cell(k === 't' ? local(q.t) : k === 'k' ? TYPES[q.k]?.[0] : q[k])).join(','))].join('\r\n')], { type: 'text/csv' }), `bradley-stoke-weather-${local(Date.now()).slice(0, 10)}.csv`); $('fileSay').textContent = `Saved ${a.length} ${a.length === 1 ? 'reading' : 'readings'}.`; };
$('load').onclick = () => $('file').click();
$('file').onchange = async () => {
  const f = $('file').files[0]; $('file').value = ''; if (!f) return; let body; try { body = await rowsOf(f); } catch (e) { console.warn(e); $('fileSay').textContent = 'This file could not be read. Use an Excel file (.xlsx) or a CSV file.'; return; }
  if (!body) { $('fileSay').textContent = 'This file has no column named “time” or “date”. Put the column names in the first row.'; return; }
  const have = new Map(live().map(q => [q.id, q])), times = new Set(live().map(q => local(q.t))), add = []; let bad = 0, same = 0;
  for (const r of body) {
    const q = r.t ? { t: r.t } : {}; if (r.id) q.id = r.id;
    for (const k in r) { const v = r[k]; if (NUMS[k]) { const x = Number(v.replace('−', '-').replace(',', '.')), [, a, b] = NUMS[k]; if (x >= a && x <= b) q[k] = Math.round(x * 100) / 100; } else if (k === 's') { if (/^[123]$/.test(v)) q.s = +v; } else if (k === 'wd' || k === 'n') q[k] = v.slice(0, 200); }
    if (r.k) { const m = /^(?:(light|moderate|heavy) )?(.+)$/.exec(r.k.toLowerCase().replace(/\s+/g, ' ')), t = Object.keys(TYPES).find(z => z === m[2] || TYPES[z][0].toLowerCase() === m[2]); if (!t) q.n = [r.k, q.n].filter(Boolean).join('. ').slice(0, 200); else { q.k = t; if (m[1] && !CALM.has(t)) q.s = FORCE.findIndex(z => z.toLowerCase() === m[1]); } }      // other weather, such as fog, is kept as a note
    if (!q.t || +new Date(q.t) > Date.now() + 3e5 || Object.keys(q).filter(k => k !== 'id').length < 2) { bad++; continue; } if (have.has(q.id) || times.has(local(q.t))) { same++; continue; } times.add(local(q.t)); add.push({ ...q, id: q.id && /^[a-z0-9]{6,30}$/.test(q.id) && !items.some(z => z.id === q.id) ? q.id : id(), u: stamp(), wait: 1 });
  }
  if (add.length) { change(add); const t = add.map(q => +new Date(q.t)), a = Math.min(...t), b = Math.max(...t), [f, u] = range(); if (a < f || b > u) { if (b - a < 8 * DAY) { duo = add.some(q => q.d) && add.some(q => q.T != null); pick(a - H / 4, b + H / 4); } else { span = SPANS.findIndex(z => !z[1]); show(); } } }
  $('fileSay').textContent = `Added ${add.length} ${add.length === 1 ? 'reading' : 'readings'}.${same ? ` ${same} were here already.` : ''}${bad ? ` ${bad} could not be read.` : ''}`;
};

// ---------- the same on every device ----------
const tell = (t, bad) => { $('syncSay').textContent = t; $('syncSay').classList.toggle('bad-say', !!bad); };
const asked = async (f) => { for (const b of $('keep').querySelectorAll('button')) b.disabled = true; try { await f(); } catch (e) { tell(e.message, true); } finally { for (const b of $('keep').querySelectorAll('button')) b.disabled = false; } };
$('wake').onclick = () => asked(async () => { tell('One moment…'); const on = await wake(); if (!on) { tell(''); $('login').hidden = false; $('wake').hidden = true; $('email').focus(); } });
$('loginNo').onclick = () => { $('login').hidden = true; $('wake').hidden = false; tell(''); };
$('login').onsubmit = (e) => { e.preventDefault(); asked(async () => { tell('Signing in…'); await signIn($('email').value.trim(), $('pass').value); $('pass').value = ''; }); };
$('out').onclick = () => asked(signOut);

addEventListener('storage', (e) => { if (e.key === KEY) { items = merge(items, read()); show(); } });
items = read(); blank(); show(); document.fonts?.ready.then(graph); setInterval(() => { if (!on && !document.hidden) show(); }, 3e5);
start({ get: () => merge(read(), items), put: (list) => { const seen = new Map(list.map(q => [q.id, q])); items = merge(read(), items).map(q => { const o = seen.get(q.id); return o && o.u >= q.u ? o : q; }); items = merge(items, list); write(); show(); }, say: tell, who: (u) => { $('who').textContent = u ? `Signed in as ${u.email}` : ''; $('out').hidden = !u; $('login').hidden = true; $('wake').hidden = !!u; } });
if (signedIn()) sync();
