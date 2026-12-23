// Nowcast in the full map: the next 3 hours from live radar and lightning, drawn exactly like an Hourcast hour.
// The worker does the sums; this turns them into the same colour bands and points the other products use.
import { contours } from './vendor-d3-contour.js';
const UK = 'Europe/London', fmt = (s, o = { hour: '2-digit', minute: '2-digit' }) => new Intl.DateTimeFormat('en-GB', { timeZone: UK, ...o }).format(s * 1000);
export const ukLocal = (ms) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: UK, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
export const fromUK = (v) => { let t = Date.parse(v + ':00Z') / 1000; for (let i = 0; i < 2; i++) t += (Date.parse(v + ':00Z') - Date.parse(ukLocal(t * 1000) + ':00Z')) / 1000; return t; };
const my = (l) => Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360)), latOf = (y) => Math.atan(Math.exp(y)) * 360 / Math.PI - 90;
const ICON = { hail: '<circle cx="8" cy="15" r="3"/><circle cx="16" cy="17" r="3"/><circle cx="12" cy="7" r="3.4"/>', flood: '<path d="M3 9c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 16c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>', gust: '<path d="M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3"/>', spin: '<path d="M4 5h16M6 10h12M9 15h7M11 20h3"/>' }, NAME = { hail: 'Large hail possible', flood: 'Flash flooding possible', gust: 'Damaging gusts possible', spin: 'Possible rotation' }, SHORT = { hail: 'Hail', flood: 'Flooding', gust: 'Gusts', spin: 'Rotation' }, RANK = ['spin', 'hail', 'gust', 'flood'];
const FC = (features = []) => ({ type: 'FeatureCollection', features });

// ---- one map from one or two grids (England and Ireland are worked out separately and joined over the Irish Sea)
function joined(A, B) {
  const [nc, nr] = A.dim, [W, N, E, S] = A.box, dx = (E - W) / nc, y0 = my(N), dy = (y0 - my(S)) / nr, g = { nc, nr, W, y0, dx, dy };
  if (!B) return { ...g, take: (a) => a };
  const [bc, br] = B.dim, bW = B.box[0], by0 = my(B.box[1]), add = Math.round((W - bW) / dx), M = nc + add, over = bc - add, off = (y0 - by0) / dy;
  return { nc: M, nr, W: bW, y0, dx, dy, take: (a, b) => { const o = new Float32Array(M * nr); for (let r = 0; r < nr; r++) { const q = r + off, r0 = Math.floor(q), f = q - r0, ok = b && r0 >= 0 && r0 < br - 1; for (let c = 0; c < M; c++) { const x = c - add, v = x >= 0 ? a[r * nc + x] : 0, u = ok && c < bc ? b[r0 * bc + c] * (1 - f) + b[(r0 + 1) * bc + c] * f : -1, w = x < 0 ? 0 : u < 0 ? 1 : Math.min(1, x / over); o[r * M + c] = u < 0 ? v : v * w + u * (1 - w); } } return o; } };
}
const inside = ([px, py], ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c; } return c; };
const area = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return Math.abs(a / 2); };
// the ground between two levels, as polygons with holes: rings nested an even number deep are outsides, the others holes
function between(lo, hi) {
  const R = [...lo.coordinates, ...(hi?.coordinates || [])].flat().map(r => ({ r, a: area(r), out: null })).filter(x => x.a > 0.4).sort((p, q) => q.a - p.a), out = [];
  for (let i = 0; i < R.length; i++) { const x = R[i]; let d = 0, up = null; for (let j = 0; j < i; j++) if (inside(x.r[0], R[j].r)) { d++; up = R[j]; } if (d % 2 && up?.poly) up.poly.push(x.r); else if (d % 2 === 0) { x.poly = [x.r]; out.push(x.poly); } }
  return out;
}
// chances ease off over the outer 15 km of the area (sea or next-door countries), so it does not end in a straight line
function toGeo(v, g, bands) {
  const { nc, nr } = g, w = nc + 2, h = nr + 2, p = new Float64Array(w * h), F = []; let top = 0, at = 0;   // an empty border closes every shape
  for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) { const x = v[r * nc + c] / 2.5 * Math.min(1, (Math.min(r, c, nr - 1 - r, nc - 1 - c) + 1) / 6); p[(r + 1) * w + c + 1] = x; if (x > top) { top = x; at = r * nc + c; } }
  const use = bands.filter(b => b.min <= top), C = use.length ? contours().size([w, h]).thresholds(use.map(b => b.min))(p) : [], ll = ([x, y]) => [+(g.W + (x - 1) * g.dx).toFixed(4), +latOf(g.y0 - (y - 1) * g.dy).toFixed(4)];
  use.forEach((b, i) => { const P = between(C[i], C[i + 1]); if (P.length) F.push({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: P.map(q => q.map(r => r.map(ll))) }, properties: { feature_type: 'polygon', layout: 'band', risk: b.min, band_min: b.min, band_max: b.max, band_label: b.label, fill: b.fill, ...(b.low ? { low_band: true, m_color: b.fill } : {}) } }); });
  const put = (r, c) => F.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [+(g.W + (c + 0.5) * g.dx).toFixed(3), +latOf(g.y0 - (r + 0.5) * g.dy).toFixed(3)] }, properties: { feature_type: 'point', risk: +(v[r * nc + c] / 2.5).toFixed(1) } });
  if (top >= 0.5) { put((at / nc) | 0, at % nc); for (let r = 1; r < nr; r += 3) for (let c = 1; c < nc; c += 3) if (v[r * nc + c] >= 2) put(r, c); }
  return { type: 'FeatureCollection', properties: { hoco_layout: 'bands_v2' }, features: F };
}

export function createNowcast(X) {
  const { S, $ } = X, smooth = !matchMedia('(pointer:coarse)').matches && (navigator.hardwareConcurrency || 4) > 4, STEP = 900;
  const st = { live: true, day: null, t: 0, step: 0, base: null, run: null, id: 0, r: null, b: null, timer: null, play: null, tick: null, marks: [], severe: true, flash: false }, keep = new Map(); let worker = null, last = null;
  const now = () => Date.now() / 1000, today = () => ukLocal(Date.now()).slice(0, 10), dayStart = () => fromUK((st.day || today()) + 'T00:00'), slots = () => Math.round((fromUK(nextDay(st.day || today()) + 'T00:00') - dayStart()) / STEP), nextDay = (d) => new Date(Date.parse(d + 'T12:00Z') + 864e5).toISOString().slice(0, 10);
  const lastSlot = () => Math.min(slots() - 1, Math.floor((now() - 300 - dayStart()) / STEP)), bands = () => [{ min: 1, max: 5, fill: '#cdeee1', label: '1-5%', low: true }, ...X.BANDS.map((b, i) => ({ min: b.min, max: X.BANDS[i + 1]?.min ?? 100, fill: b.fill, label: X.bandLabel(b) }))];

  function start() {
    if (worker) return; worker = new Worker('nowcast-worker.js?v=19', { type: 'module' });
    worker.onerror = () => status('This browser is too old for the Nowcast. Try updating it.', true);
    worker.onmessage = ({ data: m }) => {
      if (!S.nowcast || m.id !== st.id) return; const second = m.slot === 'b';
      if (m.base) return;
      if (m.step) { if (!second && !st.r) { status(m.step); } return; }
      if (m.error) { if (!second) { status(m.error, true); $('sumPeak').textContent = '–'; $('sumWhere').textContent = 'No Nowcast for this time'; } return; }
      if ('flash' in m) { const r = second ? st.b : st.r; if (r) r.flash = m.flash; return extrasDraw(); }
      if ('severe' in m) { const r = second ? st.b : st.r; if (r) r.severe = m.severe; return extrasDraw(); }
      if (m.sharp) return;
      if (second) st.b = m; else { st.r = m; st.b = null; if (S.region === 'England') ask('b', 'Ireland'); }
      st.grid = joined(st.r, st.b); st.geo = new Map(); st.peak = null; if (!second) { if (st.live) st.t = m.T; dock(); } draw();
    };
  }
  const ask = (slot, region) => worker.postMessage({ id: st.id, slot, region, t: st.live ? null : st.t, fine: false, severe: true, base: st.base, run: st.run });
  function status(text, bad) { $('timingStatus').textContent = text || ''; $('nowPeriods').classList.toggle('loading', !!text && !bad); X.measureDock(); }
  function load(wait = 0) {
    clearTimeout(st.timer); stop(); st.id++; dock(); address(); notice(); $('nowPeriods').classList.add('loading');
    st.timer = setTimeout(() => { start(); status(st.r ? '' : 'Loading lightning…'); $('nowPeriods').classList.add('loading'); ask('a', S.region); }, wait);
    clearInterval(st.tick); if (st.live) st.tick = setInterval(() => { if (S.nowcast && st.live && !document.hidden && !st.play && now() - st.t > 420) load(); }, 60000);
  }
  function address() { const u = new URL(location.href); u.search = ''; u.searchParams.set('view', 'nowcast'); u.searchParams.set('region', S.region); if (!st.live) { u.searchParams.set('t', ukLocal(st.t * 1000)); if (st.run) u.searchParams.set('run', st.run); } history.replaceState(null, '', u); }
  function notice() { X.setNotice(st.live ? null : `Archive · ${fmt(st.t, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}`, 'Back to live', 'arch'); }

  // ---- the bottom bar: start time on top, forecast hour under it
  const from = () => st.r.T + st.step * 300;
  function dock() {
    const sl = $('nowStart'), n = st.live ? lastSlot() + 1 : st.day === today() ? lastSlot() + 1 : slots() - 1, v = st.live ? n : Math.round((st.t - dayStart()) / STEP);
    sl.max = Math.max(1, n); sl.value = v; sl.style.setProperty('--pct', Math.min(100, v / Math.max(1, n) * 100) + '%');
    $('nowLive').setAttribute('aria-selected', st.live); $('nowTime').textContent = st.live && !st.r ? 'Live' : fmt(st.live ? st.r.T : st.t); $('nowNote').textContent = st.live ? 'Live' : 'Start time'; $('nowNote').className = st.live ? '' : 'old';
    $('nowEarlier').disabled = !st.live && v <= 0 && st.day <= '2025-09-01'; $('nowLater').disabled = st.live;
    $('dateLabel').textContent = st.day && st.day !== today() ? fmt(dayStart() + 43200, { weekday: 'short', day: 'numeric', month: 'short' }) : 'Today'; $('dateBtn').classList.toggle('arch', !st.live);
    const h = $('nowSlider'); h.value = st.step; h.style.setProperty('--pct', st.step / 24 * 100 + '%'); $('nowPrev').disabled = st.step <= 0; $('nowNext').disabled = st.step >= 24;
    const a = st.r && st.r.T === st.t ? from() : (st.t || Math.floor(now() / 300) * 300) + st.step * 300; $('nowPreview').innerHTML = `${fmt(a)}–${fmt(a + 3600)}<span class="tz"> ${fmt(a, { timeZoneName: 'short' }).split(' ').pop()}</span>`; X.measureDock();
  }
  const setStep = (n, still) => { st.step = Math.max(0, Math.min(24, n)); dock(); draw(still); };
  function setStart(v) { const n = +$('nowStart').max; if ((st.day || today()) === today() && v >= n) return live(); const t = dayStart() + v * STEP; if (v < 0 || v > n) { st.day = ukLocal(t * 1000).slice(0, 10); } st.day ||= today(); st.live = false; st.t = Math.min(t, now() - 300); load(260); }
  function live() { st.live = true; st.day = null; st.t = 0; st.base = st.run = null; load(); }
  const nudge = (d) => { const v = st.live ? +$('nowStart').max : (st.t - dayStart()) / STEP; setStart(d < 0 ? Math.ceil(v) - 1 : Math.floor(v) + 1); };
  function stop() { clearInterval(st.play); st.play = null; $('nowPlay').setAttribute('aria-pressed', 'false'); }
  function play() { if (st.play) { stop(); draw(); return; } if (!st.r) return; $('nowPlay').setAttribute('aria-pressed', 'true'); const by = smooth ? 1 : 3; st.play = setInterval(() => setStep(st.step >= 24 ? 0 : Math.floor(st.step / by) * by + by, true), smooth ? 260 : 800); }

  // ---- the map and the card
  function values(step) { const i = Math.floor(step / 3), f = step % 3 / 3, mix = (r) => { const a = r?.hourly?.[i], b = f && r?.hourly?.[i + 1]; if (!a || !b) return a || null; const o = new Float32Array(a.length); for (let k = 0; k < o.length; k++) o[k] = a[k] * (1 - f) + b[k] * f; return o; }, a = mix(st.r); return a && st.grid.take(a, st.b && mix(st.b)); }
  function geo(step) { if (!st.geo.has(step)) { const v = values(step); st.geo.set(step, v ? toGeo(v, st.grid, bands()) : { ...FC(), properties: { hoco_layout: 'bands_v2' } }); } return st.geo.get(step); }
  function draw(quick) {
    const r = st.r; if (!r || !S.nowcast) return; const T0 = performance.now(), g = geo(st.step), T1 = performance.now(), a = from(), b = a + 3600; S.current = null; X.setGeo(g); const T2 = performance.now(); $('summary').classList.remove('hidden'); $('summary').classList.add('has-timed-map');
    X.renderSummaryPeak(g); const T3 = performance.now(); $('sumKicker').textContent = r.live ? `Nowcast · live ${fmt(r.T)}` : `Nowcast · from ${fmt(r.T)}`; $('sumTitle').textContent = `Lightning in the next 3 hours, ${S.region}`;
    $('sumValid').textContent = `${fmt(a, { weekday: 'short' })} ${fmt(a)} – ${fmt(b)}`; $('sumIssued').textContent = `${fmt(r.T, { weekday: 'short', day: 'numeric', month: 'short' })}, ${fmt(r.T)}`; if (!quick) { info(); obs(); } const T4 = performance.now(); extrasDraw(quick); (window.ncT ||= []).push([T1-T0,T2-T1,T3-T2,T4-T3,performance.now()-T4,g.features.length].map(Math.round)); if (r.T === st.t) { $('nowPeriods').classList.remove('loading'); if ($('timingStatus').textContent) status(''); }
  }
  function info() {
    const r = st.r, i = Math.round(st.step / 3), n = r.strikes.filter(s => s[2] < r.T).length, dir = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(r.dir / 45) % 8], L = [];
    L.push(`<b>At ${fmt(r.T)}:</b> ${n.toLocaleString('en-GB')} strike${n === 1 ? '' : 's'} in the last 15 minutes${r.speed > 4 ? `, ${n ? 'storms' : 'showers'} moving ${dir} at about ${Math.round(r.speed / 5) * 5} km/h` : ''}.${n && r.check > .15 ? ' Storms are holding up better than expected half an hour ago, so chances are raised.' : n && r.check < -.15 ? ' Storms are fading faster than expected half an hour ago, so chances are lowered.' : ''}`);
    L.push(`<b>Starts from:</b> ${r.src}, ${r.note}.${r.src === 'Hourcast' && Math.abs(r.trust - 1) > .08 ? ` The last 2 hours were ${r.trust > 1 ? 'busier than it expected, so it is raised' : 'quieter than it expected, so it is lowered'}.` : ''}${r.radarT ? '' : ' No radar for this time, so new showers cannot be spotted.'}${i > 4 ? ' This far ahead is less certain.' : ''}`);
    const H = r.hitHour?.[i], P = r.hourly?.[i]; if (H && P) { let o = 0, h = 0, f = 0, g = 0; for (let k = 0; k < H.length; k++) { const p = P[k] >= 50; if (H[k]) { o++; if (p) h++; } if (p) { f++; if (H[k]) g++; } } L.push(o ? `<b>How it did:</b> ${Math.round(100 * h / o)}% of the places that got lightning were in the 20%+ area.${f ? ` Lightning came within 20 km of ${Math.round(100 * g / f)}% of that area.` : ''}` : '<b>How it did:</b> no lightning in this hour.'); }
    $('nowInfo').innerHTML = L.map(x => `<p>${x}</p>`).join('');
  }
  // the radar and lightning bar: an hour that has begun shows what then happened, like Hourcast; otherwise the hour before now
  function obs() { const r = st.r, a = r.T + Math.round(st.step / 3) * 900, past = !r.live && a + 600 < now(), s = past ? a : r.T - 3600, e = past ? a + 3600 : r.T, k = `nowcast-${s}-${e}`; if (k === last) return; last = k; const at = (t) => ({ toDate: () => new Date(t * 1000), toMillis: () => t * 1000 }); X.extras().onShownOutlook({ id: k, type: 'nowcast', region: S.region, validFrom: at(s), validTo: at(e), createdAt: at(r.T) }); }
  // severe flags ride with their storm for 45 minutes; satellite flashes are off unless asked for
  function layers() { const map = X.map(); if (!map.isStyleLoaded() && !map.getSource('hoco')) return false; if (!map.getSource('nc-trk')) { const under = map.getLayer('strikes') ? 'strikes' : undefined; map.addSource('nc-trk', { type: 'geojson', data: FC() }); map.addSource('nc-flash', { type: 'geojson', data: FC() });
    map.addLayer({ id: 'nc-flash', type: 'circle', source: 'nc-flash', paint: { 'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 5, 2.2, 10, 70], 'circle-color': '#c04df0', 'circle-blur': 0.8, 'circle-opacity': 0.35 } }, under); map.addLayer({ id: 'nc-trk', type: 'line', source: 'nc-trk', paint: { 'line-color': X.dark() ? '#fff' : '#1a2a44', 'line-width': 1.8, 'line-dasharray': [2, 1.6] } }, under); } return true; }
  function extrasDraw(quick) {
    st.marks.forEach(m => m.remove()); st.marks = []; const map = X.map(), on = S.nowcast && st.r && layers(); if (!on) return; const all = [...(st.r.severe || []), ...(st.b?.severe || [])], show = st.severe && st.step <= 9 ? all : [], L = [], s = st.step / 3, yS = st.grid.dy;
    for (const f of show) { const ks = RANK.filter(k => f.h[k]), el = document.createElement('button'); if (!ks.length) continue; el.className = 'nc-sv ' + ks[0]; el.setAttribute('aria-label', ks.map(k => NAME[k]).join(', ')); el.innerHTML = `<svg viewBox="0 0 24 24">${ICON[ks[0]]}</svg>${ks.length > 1 ? `<b>${ks.length}</b>` : ''}`; el.style.zIndex = 10 - RANK.indexOf(ks[0]);
      const pop = new mapboxgl.Popup({ maxWidth: '280px', offset: 15, className: 'strikepop' }).setHTML(`${ks.map(k => `<div class="sp-head"><b>${NAME[k]}</b></div><ul class="nc-why">${f.h[k].why.map(w => `<li>${w[0].toUpperCase() + w.slice(1)}</li>`).join('')}</ul>`).join('')}<div class="nc-foot">Moving at about ${Math.round(f.sp / 5) * 5} km/h.${f.rate >= 1 ? ` ${Math.round(f.rate)} flashes a minute.` : ''} Experimental, not an official warning.</div>`);
      st.marks.push(new mapboxgl.Marker({ element: el }).setLngLat([f.lo + f.v[0] * s, latOf(my(f.la) - f.v[1] * s * yS * 2)]).setPopup(pop).addTo(map)); L.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[f.la, f.lo], ...f.ahead].map(q => [q[1], q[0]]) } }); }
    map.getSource('nc-trk').setData(FC(L)); if (quick) return;
    map.getSource('nc-flash').setData(FC(st.flash ? [...(st.r.flash || []), ...(st.b?.flash || [])].map(p => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } })) : []));
    const box = $('sumHazards'), c = {}; for (const f of all) for (const k in f.h) (c[k] ||= []).push(f); const ks = RANK.filter(k => c[k]); box.innerHTML = ks.map(k => `<span class="sev-chip">${SHORT[k]} possible near ${X.nearestPlace(c[k][0].la, c[k][0].lo)}${c[k].length > 1 ? ` +${c[k].length - 1}` : ''}</span>`).join(''); box.classList.toggle('hidden', !ks.length); X.measureDock();
  }

  $('nowSlider').oninput = (e) => { stop(); setStep(smooth ? +e.target.value : Math.round(e.target.value / 3) * 3); }; $('nowPlay').onclick = play; $('nowPrev').onclick = () => step(-1); $('nowNext').onclick = () => step(1);
  const step = (d) => { stop(); setStep((d > 0 ? Math.floor(st.step / 3) : Math.ceil(st.step / 3)) * 3 + d * 3); };
  $('nowStart').oninput = (e) => setStart(+e.target.value); $('nowEarlier').onclick = () => nudge(-1); $('nowLater').onclick = () => nudge(1); $('nowLive').onclick = () => { if (!st.live) live(); };
  return {
    open({ t = null, run = null, base = null } = {}) { S.nowcast = true; last = null; st.r = st.b = null; st.step = 0; st.base = base; st.run = run; st.live = !t; st.t = t ? Math.min(Math.round(fromUK(t) / 300) * 300, Math.floor(now() / 300) * 300 - 300) : 0; st.day = t ? ukLocal(st.t * 1000).slice(0, 10) : null;
      $('summary').classList.remove('hidden'); $('empty').classList.add('hidden'); $('skel').classList.add('hidden'); $('dock').classList.remove('hidden'); $('sumPeak').textContent = '–'; $('sumWhere').textContent = S.region; $('sumKicker').textContent = 'Nowcast'; $('sumSev').classList.add('hidden'); $('sumSevDesc').classList.add('hidden'); $('sumHazards').classList.add('hidden'); $('nowInfo').innerHTML = ''; load(); },
    close() { stop(); clearTimeout(st.timer); clearInterval(st.tick); st.id++; st.marks.forEach(m => m.remove()); st.marks = []; const map = X.map(); for (const i of ['nc-trk', 'nc-flash']) { if (map?.getLayer(i)) map.removeLayer(i); if (map?.getSource(i)) map.removeSource(i); } $('sumHazards').classList.add('hidden'); $('timingStatus').textContent = ''; $('summary').classList.remove('has-timed-map'); st.r = st.b = null; },
    day(key) { if (!key || key === today()) return live(); const h = st.t ? ukLocal(st.t * 1000).slice(11) : '15:00'; st.day = key; st.live = false; st.base = st.run = null; st.t = fromUK(`${key}T${st.r && !st.r.live ? h : '15:00'}`); load(); },
    region() { st.r = st.b = null; st.base = st.run = null; last = null; $('sumPeak').textContent = '–'; $('sumWhere').textContent = S.region; $('nowInfo').innerHTML = ''; load(); }, live, step,
    restyle() { if (S.nowcast) extrasDraw(); }, recolour() { if (st.r) { st.geo = new Map(); draw(true); } }, extras() { last = null; if (st.r) obs(); }, set(k, on) { st[k] = on; extrasDraw(); }, get: (k) => st[k], at: () => ({ live: st.live, t: st.live ? now() : st.t, day: st.day }), state: st };
}
