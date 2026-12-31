// The graphs of the Bradley Stoke weather diary (bradley-stoke.html): panels under each other on one time axis. The same code draws the page and the picture to save.
// A reading: { id, t (ISO time), T temperature, lo, hi, r rain since the reading before in mm, k type, s how heavy (1 to 3), d snow depth in cm, h humidity, p pressure, w wind, g gust, wd direction, n note, u changed, x deleted }
export const TYPES = { snow: ['Snow', '#0b93ad'], pellets: ['Snow pellets', '#6f8a12'], sleet: ['Sleet', '#7a52c9'], ice: ['Freezing rain', '#c22f5a'], hail: ['Hail', '#c56a00'], rain: ['Rain', '#1f66c7'], drizzle: ['Drizzle', '#6ba3e0'], cloud: ['Cloudy', '#8b98a8'], clear: ['Clear', '#e0b02c'], dry: ['Dry', '#aab4c0'] };
export const CALM = new Set(['cloud', 'clear', 'dry']);      // nothing is falling
export const FORCE = ['', 'Light', 'Moderate', 'Heavy'], H = 36e5, DAY = 24 * H;
const INK = '#16233a', SOFT = '#5a6b82', HOT = '#d9480f', SNOW = '#0b93ad', RULE = '#dde6f0', FONT = 'Inter, system-ui, sans-serif', RIGHT = 14;
const fmt = (o) => { const f = new Intl.DateTimeFormat('en-GB', o); return (t) => f.format(new Date(t)); };
export const clock = fmt({ hour: '2-digit', minute: '2-digit', hour12: false }), date = fmt({ day: 'numeric', month: 'short' }), dated = fmt({ day: 'numeric', month: 'short', year: 'numeric' }), weekday = fmt({ weekday: 'short', day: 'numeric', month: 'short' }), month = fmt({ month: 'short' });
export const num = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toFixed(d).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace(/^-0$/, '0').replace('-', '−');
export const midnight = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return +d; };
const next = (t, n = 1) => { const d = new Date(t); d.setDate(d.getDate() + n); return +d; };
/** What fell, in words: "Light snow". */
export const fell = (q) => { const n = q.k && TYPES[q.k] ? TYPES[q.k][0] : ''; return n && q.s && !CALM.has(q.k) ? `${FORCE[q.s]} ${n.toLowerCase()}` : n; };
/** The wet-bulb temperature from temperature and humidity (Stull 2011, good to some 0.3°C between 5 and 99%). */
export const wetbulb = (T, h) => T * Math.atan(.151977 * Math.sqrt(h + 8.313659)) + Math.atan(T + h) - Math.atan(h - 1.676331) + .00391838 * h ** 1.5 * Math.atan(.023101 * h) - 4.686035;

/** The readings put together by day, oldest first. */
export function daily(items) {
  const m = new Map();
  for (const q of items) {
    const t = midnight(q.t), o = m.get(t) || { t, n: 0, hi: null, lo: null, r: null, d: null, g: null, ps: [], hs: [], k: {} }; m.set(t, o); o.n++;
    for (const x of [q.T, q.lo, q.hi]) if (x != null) { o.hi = o.hi == null ? x : Math.max(o.hi, x); o.lo = o.lo == null ? x : Math.min(o.lo, x); }
    if (q.r != null) o.r = (o.r || 0) + q.r; for (const k of ['d', 'g']) if (q[k] != null) o[k] = o[k] == null ? q[k] : Math.max(o[k], q[k]);
    if (q.p != null) o.ps.push(q.p); if (q.h != null) o.hs.push(q.h); if (q.k) o.k[q.k] = (o.k[q.k] || 0) + 1;
  }
  const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; return [...m.values()].sort((a, b) => a.t - b.t).map(o => ({ ...o, p: mean(o.ps), h: mean(o.hs) }));
}

const steps = (lo, hi, n = 4) => { const raw = (hi - lo) / n || 1, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw * .999); const a = []; for (let v = Math.ceil(lo / s - 1e-9) * s; v <= hi + s * 1e-6; v += s) a.push(+v.toFixed(6)); return a; };
/** The times to write under the graphs: [time, text, whether it is a midnight]. */
function times(from, to, wide) {
  const span = to - from, a = [];
  if (span <= 4.1 * DAY) {
    const room = Math.max(2, Math.floor(wide / 62)), every = [.25, .5, 1, 2, 3, 6, 12, 24].find(h => span / H / h <= room) || 24;
    for (let t = midnight(from); t <= to; t = next(t)) for (let h = 0; h < 24; h += every) { const d = new Date(t); d.setMinutes(h * 60); const u = +d; if (u >= from && u <= to) a.push([u, h ? clock(u) : date(u), !h]); }
  } else if (span <= 100 * DAY) {
    const every = [1, 2, 3, 7, 14, 28].find(n => span / DAY / n <= Math.floor(wide / 56)) || 28; let i = 0; for (let t = midnight(from); t <= to; t = next(t), i++) if (t >= from && i % every === 0) a.push([t, date(t), true]);
  } else {
    const d = new Date(from); d.setDate(1); d.setHours(0, 0, 0, 0); const n = span / DAY / 30.4, every = [1, 2, 3, 6, 12].find(k => n / k <= Math.floor(wide / 50)) || 12;
    for (; +d <= to; d.setMonth(d.getMonth() + 1)) if (+d >= from && d.getMonth() % every === 0) a.push([+d, d.getMonth() ? month(d) : String(d.getFullYear()), true]);
  }
  return a;
}

/** Which graphs there are and where. Up to eight days show every reading; a longer time shows a value for each day. */
export function plan(all, from, to, w, duo = 0) {      // duo: snow depth and temperature in one graph, this tall
  const byDay = to - from > 8.1 * DAY, items = all.filter(q => { const t = +new Date(q.t); return t >= from && t <= to; }), rows = byDay ? daily(items) : items.map(q => ({ ...q, t: +new Date(q.t) })), has = (k) => rows.some(q => q[k] != null), P = [];
  const add = (id, title, h, more = {}) => P.push({ id, title, h, ...more });
  const both = duo && !byDay, kinds = Object.keys(TYPES).filter(k => items.some(q => q.k === k)), lanes = both ? [] : kinds;
  if (both) { if (has('T') || has('d')) { add('duo', '', duo); if (kinds.length) { add('band', 'Weather', 46); let a = 0, y = 0; const at = kinds.map(k => { const n = 34 + TYPES[k][0].length * 7; if (a + n > w - 60) { a = 0; y += 20; } const o = { k, x: a, y }; a += n; return o; }); P.names = at; P.more = y + 20; } } }
  else {
  if (byDay ? has('hi') : has('T')) add('T', byDay ? 'Temperature, °C: lowest to highest of each day' : 'Temperature, °C', 170);
  if (lanes.length) add('k', 'Weather', lanes.length * 24 + 6, { lanes });
  if (has('r')) { add('r', byDay ? 'Rain each day, mm' : 'Rain at each reading, mm', 110); if (rows.filter(q => q.r).length > 1) add('sum', 'Rain added up, mm', 100); }
  if (has('d')) add('d', 'Snow depth, cm', 110); if (has('p')) add('p', 'Pressure, hPa', 100); if (has('g') || !byDay && has('w')) add('g', !byDay && has('w') ? 'Wind (line) and gusts (dots), mph' : 'Strongest gust, mph', 100); if (has('h')) add('h', 'Humidity, %', 90);
  }
  let y = 0; for (const p of P) { p.y = y + 30; y = p.y + p.h + 14; } const end = y; if (P.names) y += P.more + 6; const left = lanes.length ? 84 : 46, inner = w - left - RIGHT;      // room for the names of what was falling
  return { end, names: P.names, left, w, h: P.length ? y + 26 : 0, from, to, byDay, rows, items, P, inner, x: (t) => left + (t - from) / (to - from) * inner, ticks: times(from, to, inner) };
}
/** The reading, or the day, nearest to a point. */
export const nearest = (L, px) => { let b = null, m = 1e9; for (const q of L.rows) { const a = Math.abs(L.x(L.byDay ? q.t + DAY / 2 : q.t) - px); if (a < m) { m = a; b = q; } } return b; };

const warm = (T) => T <= 0 ? '#1668d6' : T < 2 ? '#7a7f9b' : T < 12 ? '#e08a1e' : '#d13b1f';
export function paint(c, L, on = null) {
  const { P: Q, x, rows, byDay, inner, w, left: LEFT } = L, P = L.names ? [...Q, { id: 'names', title: '', at: L.names, y: L.end + 26 + 26, h: 0 }] : Q, R = LEFT + inner, F = (weight, size) => { c.font = `${weight} ${size}px ${FONT}`; }, text = (t, a, b, col = SOFT, how = 'left') => { c.fillStyle = col; c.textAlign = how; c.textBaseline = 'middle'; c.fillText(t, a, b); };
  const day = inner / ((L.to - L.from) / DAY), mid = (q) => x(byDay ? q.t + DAY / 2 : q.t), apart = byDay ? [] : rows.slice(1).map((q, i) => x(q.t) - x(rows[i].t)).filter(a => a > .5).sort((a, b) => a - b), gap = apart.length ? apart[apart.length >> 2] : 99,      // the usual distance between readings
    bar = byDay ? Math.max(2, Math.min(26, day * .68)) : Math.max(2.5, Math.min(14, gap * .8, inner / Math.max(12, rows.length * 1.6))), clip = (p, f) => { c.save(); c.beginPath(); c.rect(LEFT - 7, p.y - 9, inner + 14, p.h + 18); c.clip(); f(); c.restore(); };
  c.lineCap = c.lineJoin = 'round';
  for (const p of P) {
    F(700, 13.5); text(p.title, 0, p.y - 17, INK); const v = p.id === 'sum' ? [] : rows.filter(q => q[p.id === 'T' && byDay ? 'hi' : p.id] != null), last = v.at(-1);
    const dots = (list, get, col, r = 3.6) => { for (const q of list) { c.beginPath(); c.arc(mid(q), get(q), r, 0, 7); c.fillStyle = typeof col === 'function' ? col(q) : col; c.fill(); c.lineWidth = 1.6; c.strokeStyle = '#fff'; c.stroke(); } };
    /** A line through the readings; dotted where nothing was read for more than six hours. */
    const put = (t, a, y) => { const h = c.measureText(t).width / 2 + 3, q = Math.max(LEFT + h, Math.min(R - h, a)); c.lineWidth = 4; c.strokeStyle = '#ffffffe6'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.strokeText(t, q, y); text(t, q, y, INK, 'center'); };
    const line = (list, get, col, wide = 2.2, far = byDay ? 1.6 * DAY : 6.2 * H) => { for (let i = 1; i < list.length; i++) { const a = list[i - 1], b = list[i]; c.beginPath(); c.moveTo(mid(a), get(a)); c.lineTo(mid(b), get(b)); c.setLineDash(b.t - a.t > far ? [1, wide * 2.6] : []); c.lineWidth = wide; c.strokeStyle = col; c.stroke(); } c.setLineDash([]); };
    if (p.id === 'duo') {      // snow depth and temperature in one graph, on one scale of numbers
      const A = rows.filter(q => q.T != null), S = rows.filter(q => q.d != null), nums = [0, 1, ...A.map(q => q.T), ...S.map(q => q.d)]; let lo = Math.min(...nums), hi = Math.max(...nums); hi += (hi - lo) * .13; if (lo < 0) lo -= (hi - lo) * .08;
      const Y = (a) => p.y + p.h - (a - lo) / (hi - lo) * p.h, zero = Y(0); let a = 0; F(700, 13.5);
      if (A.length) { c.beginPath(); c.moveTo(1, p.y - 17); c.lineTo(19, p.y - 17); c.lineWidth = 3.2; c.strokeStyle = HOT; c.stroke(); text('Temperature, °C', 26, p.y - 17, INK); a = 26 + c.measureText('Temperature, °C').width + 20; } if (S.length) { c.fillStyle = SNOW; c.beginPath(); c.roundRect(a, p.y - 23, 14, 12, 3); c.fill(); text('Snow depth, cm', a + 21, p.y - 17, INK); }
      F(500, 11.5); for (const n of steps(lo, hi, 6)) { const y = Y(n); c.beginPath(); c.moveTo(LEFT, y); c.lineTo(R, y); c.lineWidth = n ? 1 : 1.5; c.strokeStyle = n ? RULE : '#8fa3ba'; c.stroke(); text(num(n, 1), LEFT - 8, y, SOFT, 'right'); }
      clip(p, () => {
        if (S.length) { const top = () => { c.beginPath(); S.forEach((q, i) => i ? c.lineTo(mid(q), Y(q.d)) : c.moveTo(mid(q), Y(q.d))); }; top(); c.lineTo(mid(S.at(-1)), zero); c.lineTo(mid(S[0]), zero); c.closePath(); const g = c.createLinearGradient(0, p.y, 0, zero); g.addColorStop(0, SNOW + 'd0'); g.addColorStop(1, SNOW + '70'); c.fillStyle = g; c.fill(); top(); c.lineWidth = 2.4; c.strokeStyle = SNOW; c.stroke(); if (S.length === 1) dots(S, q => Y(q.d), SNOW); }
        line(A, q => Y(q.T), '#fff', 6.5, 3.2 * H); line(A, q => Y(q.T), HOT, 3.2, 3.2 * H); if (gap > 13 || A.length === 1) dots(A, q => Y(q.T), HOT);
      });
      F(800, 12.5); const most = (l, k, s) => { const m = l.reduce((x, y) => (y[k] - x[k]) * s > 0 ? y : x)[k], i = l.findIndex(q => q[k] === m); let j = i; while (l[j + 1]?.[k] === m && l[j + 1].t - l[j].t < 3.2 * H) j++; return l[(i + j) >> 1]; };      // the middle of the stretch with it
      if (A.length) { const u = most(A, 'T', 1), d = most(A, 'T', -1); put(num(u.T) + '°', mid(u), Y(u.T) - 14); if (u.T !== d.T) put(num(d.T) + '°', mid(d), Y(d.T) + (Y(d.T) + 24 < p.y + p.h ? 15 : -14)); } if (S.length) { const u = most(S, 'd', 1); if (u.d) put(num(u.d) + ' cm', mid(u), Y(u.d) - 13); } continue;
    }
    if (p.id === 'band') {      // the weather along the time: a strip, with names where they fit
      const l = rows.filter(q => q.k && TYPES[q.k]), seg = [], y = p.y + 9; l.forEach((q, i) => { const n = l[i + 1], b = n && n.t - q.t <= 3.2 * H ? n.t : q.t, z = seg.at(-1); if (z && z.k === q.k && z.s === (q.s || 0) && z.b >= q.t) z.b = b; else seg.push({ k: q.k, s: q.s || 0, a: q.t, b, q }); });
      F(600, 11); for (const z of seg) {
        const a = x(z.a), w = Math.max(4, x(z.b) - a), h = [9, 5, 9, 15][z.s]; c.fillStyle = TYPES[z.k][1]; c.beginPath(); c.roundRect(a, y - h / 2, Math.max(3, w - 1), h, 2); c.fill();
        const s = fell(z.q), fits = (t) => c.measureText(t).width <= w - 4, i = s.indexOf(' '); if (fits(s)) text(s, a + w / 2, y + 20, INK, 'center'); else if (i > 0 && fits(s.slice(0, i)) && fits(s.slice(i + 1))) { text(s.slice(0, i), a + w / 2, y + 20, INK, 'center'); text(s.slice(i + 1), a + w / 2, y + 33, INK, 'center'); }
      } continue;
    }
    if (p.id === 'names') { F(600, 12); for (const { k, x: a, y } of p.at) { c.fillStyle = TYPES[k][1]; c.beginPath(); c.arc(LEFT + a + 5, p.y - 22 + y, 5, 0, 7); c.fill(); text(TYPES[k][0], LEFT + a + 15, p.y - 22 + y, INK); } continue; }
    if (p.id === 'k') {
      p.lanes.forEach((k, i) => {
        const y = p.y + i * 24 + 12, col = TYPES[k][1]; c.fillStyle = i % 2 ? '#fff' : '#f4f7fb'; c.fillRect(LEFT, y - 12, inner, 24);
        clip(p, () => {
          if (byDay) { for (const q of rows) if (q.k[k]) { c.fillStyle = col; c.beginPath(); c.roundRect(mid(q) - bar / 2, y - 7, bar, 14, 3); c.fill(); } }
          else { const q = rows.filter(a => a.k); q.forEach((a, n) => { if (a.k !== k) return; const b = q[n + 1]; if (b && b.k === k && b.t - a.t <= 3 * H) { c.beginPath(); c.moveTo(mid(a), y); c.lineTo(mid(b), y); c.lineWidth = 9; c.globalAlpha = .45; c.strokeStyle = col; c.stroke(); c.globalAlpha = 1; } }); q.forEach((a) => { if (a.k === k) dots([a], () => y, col, Math.min(gap < 9 ? 3.4 : 9, CALM.has(k) ? 4 : [5, 4.4, 6, 7.6][a.s || 0])); }); }
        });
        F(600, 11.5); text(TYPES[k][0], LEFT - 8, y, INK, 'right');
      }); continue;
    }
    let vals = v.flatMap(q => p.id === 'T' ? byDay ? [q.hi, q.lo] : [q.T, q.lo, q.hi].filter(a => a != null) : [q[p.id]]), sum = [], S = 0; if (p.id === 'g' && !byDay) vals = rows.flatMap(q => [q.g, q.w]).filter(a => a != null);
    if (p.id === 'sum') { sum = rows.filter(q => q.r != null).map(q => ({ t: q.t, v: S += q.r })); vals = sum.map(q => q.v); }
    let lo = Math.min(...vals), hi = Math.max(...vals); if (['r', 'sum', 'd', 'g'].includes(p.id)) { lo = 0; hi = Math.max(hi * 1.12, p.id === 'g' ? 20 : p.id === 'd' ? 1 : .5); } else if (p.id === 'h') { hi = 100; lo = Math.min(lo - 5, 60); } else { const m = Math.max((hi - lo) * .16, p.id === 'p' ? 2 : 1); lo -= m; hi += m; if (p.id === 'T' && lo > 0 && lo < 3) lo = -.5; }
    const Y = (a) => p.y + p.h - (a - lo) / (hi - lo) * p.h, zero = p.y + p.h; F(500, 11.5);
    for (const a of steps(lo, hi, p.h > 140 ? 5 : 3)) { const y = Y(a); c.beginPath(); c.moveTo(LEFT, y); c.lineTo(R, y); c.lineWidth = 1; c.strokeStyle = RULE; c.stroke(); text(num(a, 1), LEFT - 8, y, SOFT, 'right'); }
    if (p.id === 'T' && lo < 0 && hi > 0) { const y = Y(0); c.fillStyle = '#1668d612'; c.fillRect(LEFT, y, inner, p.y + p.h - y); c.beginPath(); c.moveTo(LEFT, y); c.lineTo(R, y); c.lineWidth = 1.4; c.strokeStyle = '#1668d6'; c.stroke(); const cold = (a, b) => v.some(q => (byDay ? q.lo : q.T) < .8 && mid(q) > a && mid(q) < b), at = !cold(LEFT - 9, LEFT + 66) ? 'left' : !cold(R - 66, R + 9) ? 'right' : ''; if (at && y + 14 < p.y + p.h) { F(600, 11); text('Freezing', at === 'left' ? LEFT + 5 : R - 5, y + 9, '#1257b3', at); } }
    clip(p, () => {
      if (p.id === 'T') {
        const g = c.createLinearGradient(0, Y(Math.max(hi, 13)), 0, Y(Math.min(lo, -1))), at = (T) => Math.max(0, Math.min(1, (Math.max(hi, 13) - T) / (Math.max(hi, 13) - Math.min(lo, -1)))); for (const [T, col] of [[14, '#d13b1f'], [8, '#e08a1e'], [1.5, '#7a7f9b'], [0, '#1668d6']]) g.addColorStop(at(T), col);
        if (byDay) for (const q of v) { const a = Y(q.hi), b = Y(q.lo); c.fillStyle = g; c.beginPath(); c.roundRect(mid(q) - bar / 2, Math.min(a, b - 5), bar, Math.max(5, b - a), Math.min(5, bar / 2)); c.fill(); }
        else {
          for (const q of rows) if (q.lo != null || q.hi != null) { const a = [q.lo, q.hi, q.T].filter(z => z != null); c.beginPath(); c.moveTo(mid(q), Y(Math.max(...a))); c.lineTo(mid(q), Y(Math.min(...a))); c.lineWidth = 5; c.globalAlpha = .28; c.strokeStyle = g; c.stroke(); c.globalAlpha = 1; }
          line(v, q => Y(q.T), g, 3); if (v.length < 90 && gap > 8) dots(v, q => Y(q.T), q => warm(q.T));
        }
      } else if (p.id === 'r') { for (const q of v) if (q.r > 0) { const y = Y(q.r); c.fillStyle = '#1f66c7'; c.beginPath(); c.roundRect(mid(q) - bar / 2, Math.min(y, zero - 2), bar, Math.max(2, zero - y), [Math.min(4, bar / 2), Math.min(4, bar / 2), 0, 0]); c.fill(); } }
      else if (p.id === 'sum') { c.beginPath(); c.moveTo(LEFT, zero); let y = zero; for (const q of sum) { c.lineTo(mid(q), y); y = Y(q.v); c.lineTo(mid(q), y); } const end = Math.min(R, mid(sum.at(-1)) + (byDay ? bar : 0)); c.lineTo(end, y); c.lineTo(end, zero); c.closePath(); c.fillStyle = '#1f66c724'; c.fill(); c.beginPath(); c.moveTo(LEFT, zero); y = zero; for (const q of sum) { c.lineTo(mid(q), y); y = Y(q.v); c.lineTo(mid(q), y); } c.lineTo(end, y); c.lineWidth = 2.4; c.strokeStyle = '#1f66c7'; c.stroke(); }
      else if (p.id === 'd') { if (byDay) for (const q of v) { const y = Y(q.d); c.fillStyle = '#0b93ad'; c.beginPath(); c.roundRect(mid(q) - bar / 2, y, bar, Math.max(q.d ? 2 : 0, zero - y), [3, 3, 0, 0]); c.fill(); } else { if (v.length > 1) { c.beginPath(); c.moveTo(mid(v[0]), zero); for (const q of v) c.lineTo(mid(q), Y(q.d)); c.lineTo(mid(last), zero); c.closePath(); const g = c.createLinearGradient(0, p.y, 0, zero); g.addColorStop(0, '#0b93ad66'); g.addColorStop(1, '#0b93ad12'); c.fillStyle = g; c.fill(); } line(v, q => Y(q.d), '#0b93ad', 2.6); if (gap > 8) dots(v, q => Y(q.d), '#0b93ad'); } }
      else if (p.id === 'g') { const W = byDay ? [] : rows.filter(q => q.w != null), G = rows.filter(q => q.g != null); line(W, q => Y(q.w), '#5d6f2f'); dots(W, q => Y(q.w), '#5d6f2f', 2.6); if (byDay) line(G, q => Y(q.g), '#a8501a', 1.6); dots(G, q => Y(q.g), '#a8501a', byDay ? 3 : 4.4); }
      else { const col = p.id === 'p' ? '#4b3f8f' : '#2d7d5a'; line(v, q => Y(q[p.id]), col); if (v.length < 90 && gap > 8) dots(v, q => Y(q[p.id]), col, 3); }
    });
    // the numbers that matter: the highest and lowest temperature, the total, the most
    F(800, 12.5);
    if (p.id === 'T') { const up = v.reduce((a, b) => (byDay ? b.hi > a.hi : b.T > a.T) ? b : a), dn = v.reduce((a, b) => (byDay ? b.lo < a.lo : b.T < a.T) ? b : a), A = byDay ? up.hi : up.T, B = byDay ? dn.lo : dn.T; put(num(A) + '°', mid(up), Math.max(p.y - 2, Y(A) - 14)); if (B !== A) put(num(B) + '°', mid(dn), Math.min(p.y + p.h + 3, Y(B) + 14)); }
    if (p.id === 'r' && v.length) { const m = v.reduce((a, b) => b.r > a.r ? b : a); if (m.r) put(num(m.r), mid(m), Y(m.r) - 9); } if (p.id === 'sum') { F(800, 13.5); text(`${num(S)} mm`, R, p.y - 17, INK, 'right'); } if (p.id === 'd' && v.length) { const m = v.reduce((a, b) => b.d > a.d ? b : a); if (m.d) put(num(m.d) + ' cm', mid(m), Y(m.d) - 13); }
  }
  if (!P.length) return; const top = P[0].y, end = Q.at(-1).y + Q.at(-1).h;
  if (!byDay) for (const [t, , m] of L.ticks) if (m) { c.beginPath(); c.moveTo(x(t), top); c.lineTo(x(t), end); c.lineWidth = 1; c.strokeStyle = '#b9c8da'; c.setLineDash([3, 4]); c.stroke(); c.setLineDash([]); }
  for (const [t, s, m] of L.ticks) { F(m ? 700 : 500, 11.5); const h = c.measureText(s).width / 2, a = x(t); if (a - h < LEFT - 24 || a + h > w) continue; text(s, a, end + 18, m ? INK : SOFT, 'center'); }
  if (on) { const a = mid(on); c.beginPath(); c.moveTo(a, top); c.lineTo(a, end); c.lineWidth = 1.5; c.strokeStyle = INK; c.stroke(); }
}
