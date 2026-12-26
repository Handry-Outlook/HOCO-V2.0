// Manual outlook archive: one card per outlook day (latest version), newest first.
// Opening one shows an interactive map (outlook, lightning, radar with a time slider), the details and
// the discussion; the classic poster is drawn on request.
import { createManualOutlook, MANUAL_CATS } from './manual-outlook.js?v=5';
import { renderPoster, POSTER_SCALE } from './forecaster-poster.js?v=13';

const $ = (id) => document.getElementById(id);
const TOKEN = 'pk.eyJ1IjoiaGFuZHJ5MjAxOTEwMjYiLCJhIjoiY21jYWg2eG1lMDNkYTJxczVyOWM5bW9mciJ9.bA-qxiByTB_RseY1fgU4rg';
mapboxgl.accessToken = TOKEN;
let dark = false;
try { const t = localStorage.getItem('hocoTheme'); dark = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches); } catch (e) { /* light */ }
document.documentElement.dataset.theme = dark ? 'dark' : 'light';

const manual = createManualOutlook({ onChange: () => { if (listed) render(); } });
let listed = false;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const UK = { timeZone: 'Europe/London' };
const dayText = (k, o = {}) => new Date(k + 'T12:00:00Z').toLocaleDateString('en-GB', { ...UK, weekday: 'short', day: 'numeric', month: 'short', ...o });
const hm = (d) => d.toLocaleTimeString('en-GB', { ...UK, hour: '2-digit', minute: '2-digit' });
const when = (d) => d.toLocaleString('en-GB', { ...UK, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const ink = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150 ? '#111' : '#fff'; };
const chip = (c) => c ? `<span class="oa-chip" style="--c:${c.color};--ci:${ink(c.color)}">${c.title}</span>` : '';
const icon = (id, s = 17) => `<svg width="${s}" height="${s}"><use href="#${id}"/></svg>`;
const st = { year: 'all', min: 1 };
let toastTimer;
function toast(t) { const e = $('oaToast'); e.textContent = t; e.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => e.classList.add('hidden'), 3000); }

// days → versions (oldest first)
function days() {
  const by = new Map();
  for (const r of manual.runs()) { if (!r.manual.day) continue; (by.get(r.manual.day) || by.set(r.manual.day, []).get(r.manual.day)).push(r); }
  for (const list of by.values()) list.sort((a, b) => a.manual.version - b.manual.version || a.createdAt - b.createdAt);
  return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0]));
}

// ------------------------------------------------------------------ grid
function render() {
  const all = days();
  const years = [...new Set(all.map(([k]) => k.slice(0, 4)))];
  $('oaYears').innerHTML = ['all', ...years].map(y => `<button data-year="${y}" aria-pressed="${st.year === y}">${y === 'all' ? 'All years' : y}</button>`).join('');
  const list = all.filter(([k, v]) => (st.year === 'all' || k.startsWith(st.year)) && (v.at(-1).manual.maxRank || 0) >= st.min);
  $('oaCount').textContent = `${list.length} outlook${list.length === 1 ? '' : 's'}`;
  const months = new Map();
  for (const item of list) { const m = item[0].slice(0, 7); (months.get(m) || months.set(m, []).get(m)).push(item); }
  let html = '';
  for (const [m, items] of months) {
    html += `<section><h2 class="oa-month">${new Date(m + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}<span>${items.length} outlook${items.length === 1 ? '' : 's'}</span></h2><div class="oa-grid">`;
    for (const [k, versions] of items) {
      const last = versions.at(-1), c = MANUAL_CATS[last.manual.maxRank], n = versions.length;
      html += `<button class="oa-card" data-day="${k}" aria-label="${esc(`${dayText(k, { weekday: 'long', year: 'numeric' })}: ${c ? c.title : 'outlook'}, ${n} version${n > 1 ? 's' : ''}`)}">
        <span class="oa-thumb" data-thumb="${esc(last.docId)}"><span class="oa-tags">${chip(c)}</span></span>
        <span class="oa-meta"><b>${dayText(k)}</b><small>${n > 1 ? `${n} versions · final ${hm(last.createdAt)}` : `Issued ${when(last.createdAt)}`}</small></span></button>`;
    }
    html += '</div></section>';
  }
  $('oaMain').innerHTML = html || '<p class="oa-empty">No outlooks match these filters.</p>';
  $('oaMain').setAttribute('aria-busy', 'false');
  document.querySelectorAll('[data-thumb]').forEach(el => thumbs.observe(el));
}
$('oaYears').onclick = (e) => { const b = e.target.closest('[data-year]'); if (b) { st.year = b.dataset.year; render(); } };
$('oaMin').onclick = (e) => { const b = e.target.closest('[data-min]'); if (!b) return; st.min = +b.dataset.min; $('oaMin').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); render(); };
$('oaMain').onclick = (e) => { const b = e.target.closest('[data-day]'); if (b) openDay(b.dataset.day); };

// Thumbnails: one base map of Great Britain (fetched once), with each outlook drawn on top in the
// browser at full screen resolution — crisp shapes, one colour per place, severe outline on top.
const TW = 400, TH = 300, TC = [-3.4, 54.75], TZ = 3.62;
const world = 512 * 2 ** TZ;
const mx = (lon) => (lon + 180) / 360 * world;
const my = (lat) => { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world; };
const cx0 = mx(TC[0]) - TW / 2, cy0 = my(TC[1]) - TH / 2;
const baseMap = new Promise((ok) => {
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => ok(img); img.onerror = () => ok(null);
  img.src = `https://api.mapbox.com/styles/v1/mapbox/${dark ? 'dark-v11' : 'light-v11'}/static/${TC[0]},${TC[1]},${TZ},0/${TW}x${TH}@2x?attribution=false&logo=false&access_token=${TOKEN}`;
});
async function drawThumb(el, g) {
  const base = await baseMap, dpr = Math.min(3, Math.max(2, devicePixelRatio || 1));
  const cv = document.createElement('canvas'); cv.width = TW * dpr; cv.height = TH * dpr;
  const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
  if (base) ctx.drawImage(base, 0, 0, TW, TH); else { ctx.fillStyle = dark ? '#1c2533' : '#e9edf2'; ctx.fillRect(0, 0, TW, TH); }
  const path = (geom) => {
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    ctx.beginPath();
    for (const poly of polys) for (const ring of poly) ring.forEach(([lo, la], i) => { const x = mx(lo) - cx0, y = my(la) - cy0; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  };
  ctx.lineJoin = 'round';
  for (const f of g.features) {
    if (f.properties.feature_type !== 'polygon') continue;
    path(f.geometry); ctx.globalAlpha = 0.6; ctx.fillStyle = f.properties.m_color; ctx.fill('evenodd');
    ctx.globalAlpha = 1; ctx.strokeStyle = f.properties.m_color; ctx.lineWidth = 1; ctx.stroke();
  }
  for (const f of g.features) {
    if (f.properties.feature_type !== 'manual_severe') continue;
    path(f.geometry); ctx.strokeStyle = dark ? '#f4f6fa' : '#111'; ctx.lineWidth = 1.8; ctx.stroke();
  }
  el.prepend(cv); el.classList.add('ready');
  if (g.features.some(f => f.properties.feature_type === 'manual_severe')) el.querySelector('.oa-tags').insertAdjacentHTML('beforeend', '<span class="oa-chip sev">Severe</span>');
}
let active = 0; const waiting = [];
function nextThumb() {
  while (active < 6 && waiting.length) {
    const el = waiting.shift(), run = manual.runs().find(r => r.docId === el.dataset.thumb); if (!run) continue;
    active++;
    manual.geo(run).then(g => drawThumb(el, g)).catch(() => el.classList.add('ready')).finally(() => { active--; nextThumb(); });
  }
}
const thumbs = new IntersectionObserver((entries) => {
  for (const en of entries) if (en.isIntersecting) { thumbs.unobserve(en.target); waiting.push(en.target); }
  nextThumb();
}, { rootMargin: '400px' });

// ------------------------------------------------------------------ one outlook
const linkFor = (run) => new URL(`./?region=England&outlook=${encodeURIComponent(run.docId)}`, location.href).href;
// Paragraphs; "UPDATE: 27/08/2026 06:50 BST" lines become small headings; "SYNOPSIS:"-style labels bold.
function discussionHtml(text) {
  const out = [];
  for (const block of String(text || '').replace(/\r/g, '').split(/\n\s*\n/)) {
    let lines = block.split('\n').map(l => l.trim()).filter(Boolean); if (!lines.length) continue;
    const up = /^UPDATE\s*:?\s*(.*)$/i.exec(lines[0]);
    if (up) { out.push(`<p class="upd">Update${up[1] ? ' · ' + esc(up[1]) : ''}</p>`); lines = lines.slice(1); if (!lines.length) continue; }
    out.push(`<p>${lines.map(l => esc(l).replace(/^([A-Z][A-Z &]{2,24}):/, '<span class="sec">$1:</span>')).join('<br>')}</p>`);
  }
  return out.join('') || '<p class="muted">No written discussion with this outlook.</p>';
}
const EMPTY = { type: 'FeatureCollection', features: [] };
const D = { map: null, ready: null, run: null, versions: [], strikes: null, count: null, t0: 0, t1: 0, t: 0, playing: null, radar: null, tok: 0 };
let obs = null;   // radar + lightning helpers shared with the main HOCO page (loaded on first use)
const obsHelpers = () => obs ??= import('./extras.js?v=176');
const STEP = 5 * 60000;

function ensureMap() {
  if (D.ready) return D.ready;
  D.map = new mapboxgl.Map({ container: 'oaMap', style: dark ? 'mapbox://styles/mapbox/dark-v11' : 'mapbox://styles/mapbox/light-v11', bounds: [[-8.6, 49.7], [2.1, 59.2]], attributionControl: false });
  D.map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right');
  D.map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');
  new ResizeObserver(() => D.map.resize()).observe($('oaMap'));
  D.ready = new Promise(ok => D.map.on('load', () => {
    const m = D.map, label = m.getStyle().layers.find(l => l.type === 'symbol')?.id;
    m.addSource('o', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'o-fill', type: 'fill', source: 'o', filter: ['==', ['get', 'feature_type'], 'polygon'], paint: { 'fill-color': ['get', 'm_color'], 'fill-opacity': 0.55 } }, label);
    m.addLayer({ id: 'o-line', type: 'line', source: 'o', filter: ['==', ['get', 'feature_type'], 'polygon'], layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'm_color'], 'line-width': 1.6 } }, label);
    m.addLayer({ id: 'o-sev', type: 'line', source: 'o', filter: ['==', ['get', 'feature_type'], 'manual_severe'], layout: { 'line-join': 'round' }, paint: { 'line-color': dark ? '#f4f6fa' : '#111111', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.4, 8, 4] } });
    m.on('moveend', () => { if ($('oaLayRadar').checked) drawRadar(); });
    const pop = new mapboxgl.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
    m.on('mousemove', 'o-fill', (e) => { const c = MANUAL_CATS[e.features[0].properties.m_rank]; pop.setLngLat(e.lngLat).setHTML(`<b>${c.title}</b>${c.text}`).addTo(m); });
    m.on('mouseleave', 'o-fill', () => pop.remove());
    ok();
  }));
  return D.ready;
}
function setOutlookVisible() { const v = $('oaLayOutlook').checked ? 'visible' : 'none'; ['o-fill', 'o-line', 'o-sev'].forEach(id => D.map.getLayer(id) && D.map.setLayoutProperty(id, 'visibility', v)); }

// time over the outlook's valid period (up to now)
function setupTime() {
  D.t0 = D.run.validFrom.toDate().getTime(); D.t1 = Math.min(D.run.validTo.toDate().getTime() + 60000, Math.floor(Date.now() / STEP) * STEP);
  const sl = $('oaSlider'); sl.max = Math.max(1, Math.round((D.t1 - D.t0) / STEP)); sl.value = sl.max; D.t = D.t1;
  const mid = new Date((D.t0 + D.t1) / 2);
  $('oaTicks').innerHTML = D.t1 > D.t0 ? `<span>${hm(new Date(D.t0))}</span><span>${hm(mid)}</span><span>${hm(new Date(D.t1))}</span>` : '';
  updateTimeUi();
}
function timeVisible() { const on = ($('oaLayStrikes').checked || $('oaLayRadar').checked) && D.t1 > D.t0; $('oaTime').classList.toggle('hidden', !on); return on; }
function updateTimeUi() {
  $('oaTLabel').textContent = D.t1 <= D.t0 ? 'Not started yet' : D.t >= D.t1 ? 'Whole period' : when(new Date(D.t));
}
const strikeText = () => D.count == null ? '' : `${D.count.toLocaleString()} strikes · newest gold`;
async function drawStrikes() {
  const m = D.map, on = $('oaLayStrikes').checked && D.t1 > D.t0;
  if (!on) { m.getSource('strikes')?.setData(EMPTY); D.count = null; $('oaTInfo').textContent = ''; return; }
  const h = await obsHelpers(), tok = D.tok;
  if (!D.strikes) { $('oaTInfo').textContent = 'Loading lightning…'; D.strikes = await h.loadStrikes(D.t0, D.t1); if (tok !== D.tok) return; }
  const g = h.strikeFeatures(D.strikes, D.t, D.t0);
  if (!m.getSource('strikes')) { m.addSource('strikes', { type: 'geojson', data: g }); m.addLayer(h.strikeLayer('strikes'), 'o-sev'); }
  else m.getSource('strikes').setData(g);
  D.count = g.features.length; $('oaTInfo').textContent = strikeText();
}
async function drawRadar() {
  const m = D.map, h = await obsHelpers();
  if (!$('oaLayRadar').checked) { if (m.getLayer('oa-radar')) m.setLayoutProperty('oa-radar', 'visibility', 'none'); return; }
  if (!D.radar) { D.radar = h.newRadarState('oa-radar'); D.radar.add = (coords, map, st) => h.addCanvasRadar(coords, map, st, map.getLayer('o-line') ? 'o-line' : undefined, 0.8); }
  if (m.getLayer('oa-radar')) m.setLayoutProperty('oa-radar', 'visibility', 'visible');
  await h.paintRadar(m, D.radar, Math.min(D.t, D.t1 - STEP), !!D.playing, (msg) => { $('oaTInfo').textContent = msg || strikeText(); });
}
async function redrawObs() { if (!D.run) return; timeVisible(); await Promise.all([drawStrikes(), drawRadar()]); }
$('oaSlider').oninput = (e) => { stopPlay(); D.t = D.t0 + +e.target.value * STEP; updateTimeUi(); redrawObs(); };
function stopPlay() { if (!D.playing) return; clearInterval(D.playing); D.playing = null; $('oaPlay').innerHTML = icon('i-play', 18); $('oaPlay').setAttribute('aria-label', 'Play'); }
$('oaPlay').onclick = () => {
  if (D.playing) return stopPlay();
  if (D.t >= D.t1) D.t = D.t0;
  $('oaPlay').innerHTML = icon('i-pause', 18); $('oaPlay').setAttribute('aria-label', 'Pause');
  D.playing = setInterval(() => {
    D.t = Math.min(D.t1, D.t + 3 * STEP); $('oaSlider').value = Math.round((D.t - D.t0) / STEP); updateTimeUi(); redrawObs();
    if (D.t >= D.t1) stopPlay();
  }, 450);
};
$('oaLayOutlook').onchange = setOutlookVisible;
$('oaLayStrikes').onchange = redrawObs;
$('oaLayRadar').onchange = () => { if ($('oaLayRadar').checked && D.t >= D.t1) { D.t = D.t1 - STEP; $('oaSlider').value = Math.round((D.t - D.t0) / STEP); updateTimeUi(); } redrawObs(); };

async function showVersion(run) {
  stopPlay(); D.run = run; D.strikes = null; D.count = null; D.tok++;
  const c = MANUAL_CATS[run.manual.maxRank], from = run.validFrom.toDate(), to = run.validTo.toDate(), n = D.versions.length;
  $('oaDTitle').textContent = dayText(run.manual.day, { weekday: 'long', month: 'long', year: 'numeric' });
  $('oaDChip').outerHTML = `<span class="oa-chip" id="oaDChip" style="--c:${c ? c.color : '#94a3b8'};--ci:${c ? ink(c.color) : '#111'}">${c ? c.title : 'Outlook'}</span>`;
  $('oaDSub').textContent = `${n > 1 ? `Version ${run.manual.version} of ${n} · ` : ''}issued ${when(run.createdAt)}`;
  $('oaVersions').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === run.id)));
  $('oaOpen').href = linkFor(run);
  $('oaFacts').innerHTML = `<div><dt>Valid</dt><dd>${when(from)} –<br>${when(to)}</dd></div>
    <div><dt>Issued</dt><dd>${when(run.createdAt)}${n > 1 ? ` · v${run.manual.version}` : ''}</dd></div>
    ${run.manual.forecaster ? `<div><dt>Forecaster</dt><dd>${esc(run.manual.forecaster)}</dd></div>` : ''}
    ${c ? `<div><dt>Top category</dt><dd>${c.title}: ${c.text.toLowerCase()}</dd></div>` : ''}`;
  $('oaText').innerHTML = '<p class="muted">Loading…</p>';
  manual.full(run.docId).then(r => { if (D.run === run) $('oaText').innerHTML = discussionHtml(r.description); }).catch(() => {});
  await ensureMap(); D.map.resize();
  const g = await manual.geo(run); if (D.run !== run) return;
  D.map.getSource('o').setData(g);
  const pts = g.features.flatMap(f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map(p => p[0]))).flat();
  if (pts.length) { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); D.map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: { top: 70, bottom: 100, left: 40, right: 60 }, maxZoom: 7, duration: 0 }); }
  if (D.radar) D.radar.key = '';
  setupTime(); redrawObs();
  // prepare this version's poster quietly, so the Poster button opens at once
  if (!run.manual.posterUrl) setTimeout(() => { if (D.run === run) posterFor(run).catch(() => {}); }, 600);
}
function openDay(k, wantId) {
  const versions = days().find(([d]) => d === k)?.[1]; if (!versions) return;
  D.versions = versions;
  $('oaVersions').innerHTML = versions.length > 1 ? '<span class="lbl">Versions</span>' + versions.map(r => { const c = MANUAL_CATS[r.manual.maxRank]; return `<button data-id="${r.id}" aria-pressed="false" title="${esc(c ? c.title : '')}"><i style="background:${c ? c.color : '#94a3b8'}"></i>v${r.manual.version}<small>${hm(r.createdAt)}</small></button>`; }).join('') : '';
  document.body.classList.add('oa-detail-open'); $('oaDetail').classList.remove('hidden');
  const run = versions.find(r => r.docId === wantId) || versions.at(-1);
  const u = new URL(location.href); u.searchParams.set('day', k); history.replaceState(null, '', u);
  showVersion(run);
  $('oaBack').focus();
}
function closeDetail() {
  stopPlay(); D.run = null; document.body.classList.remove('oa-detail-open'); $('oaDetail').classList.add('hidden');
  const u = new URL(location.href); u.searchParams.delete('day'); history.replaceState(null, '', u);
}
$('oaVersions').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) showVersion(D.versions.find(r => r.id === b.dataset.id)); };
$('oaBack').onclick = closeDetail;
$('oaKey').innerHTML = Object.values(MANUAL_CATS).map(c => `<span><i style="background:${c.color}"></i>${c.title}</span>`).join('') + '<span><i class="sev"></i>Severe</span>';

// ------------------------------------------------------------------ poster
// The forecaster's saved poster when there is one (made after the last edit); otherwise drawn here at
// full size (3561 px wide) — the same file the Download button saves.
// With "Lightning" on, the strikes observed during the outlook are drawn over it (never the saved poster).
const posters = new Map();
let posterStrikes = false;
async function strikesFor(run) {
  const h = await obsHelpers(), t0 = run.validFrom.toDate().getTime(), t1 = Math.min(run.validTo.toDate().getTime(), Date.now());
  const list = t1 > t0 ? (await h.loadStrikes(t0, t1 + 60000)).filter(p => p.t >= t0 && p.t <= t1) : [];
  return { geo: h.strikeFeatures(list, t1, t0), layer: h.strikeLayer('pst'), classes: h.STRIKE_CLASSES, from: t0, to: t1 };
}
function posterFor(run, withStrikes = posterStrikes) {
  const key = run.id + (withStrikes ? '|L' : '');
  if (!posters.has(key)) posters.set(key, Promise.all([manual.geo(run), withStrikes ? strikesFor(run) : null]).then(([g, lightning]) => renderPoster({
    mapboxgl, cats: MANUAL_CATS, validFrom: run.validFrom.toDate(), validTo: run.validTo.toDate(), issuedAt: run.createdAt, version: run.manual.version, scale: POSTER_SCALE, lightning,
    geo: { features: g.features.map(f => ({ type: 'Feature', geometry: f.geometry, properties: { rank: f.properties.feature_type === 'manual_severe' ? 0 : f.properties.m_rank } })) }
  })).catch(e => { posters.delete(key); throw e; }));
  return posters.get(key);   // a canvas: shown as it is (no image encoding), encoded only for Download
}
const savedPoster = (run) => !posterStrikes && run.manual.posterUrl;
const posterBlob = (run) => savedPoster(run) ? fetch(run.manual.posterUrl).then(r => { if (!r.ok) throw Error('Poster unavailable'); return r.blob(); })
  : posterFor(run).then(c => new Promise((ok, fail) => c.toBlob(b => b ? ok(b) : fail(Error('Could not encode the poster')), 'image/png')));
async function showPoster() {
  const run = D.run; if (!run) return;
  $('oaPTitle').textContent = `${dayText(run.manual.day, { year: 'numeric' })} · poster${D.versions.length > 1 ? ` (v${run.manual.version})` : ''}`;
  $('oaPosterView').classList.remove('hidden'); $('oaPClose').focus();
  $('oaPoster').innerHTML = `<div class="oa-loading"><span class="oa-spin"></span>${posterStrikes ? 'Loading the lightning and drawing the poster…' : 'Drawing the poster…'}</div>`;
  try {
    if (savedPoster(run)) { $('oaPoster').innerHTML = `<img src="${esc(run.manual.posterUrl)}" alt="Poster for ${esc(dayText(run.manual.day, { year: 'numeric' }))}">`; return; }
    const c = await posterFor(run); if (D.run !== run) return;
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Poster for ${dayText(run.manual.day, { year: 'numeric' })}`);
    $('oaPoster').replaceChildren(c);
  } catch (e) { $('oaPoster').innerHTML = `<p class="oa-empty">Could not draw the poster (${esc(e.message)}).</p>`; }
}
$('oaPosterBtn').onclick = showPoster;
$('oaPStrikes').onclick = () => {
  posterStrikes = !posterStrikes; $('oaPStrikes').setAttribute('aria-pressed', String(posterStrikes));
  if (D.run) showPoster();
};
const closePoster = () => $('oaPosterView').classList.add('hidden');
$('oaPClose').onclick = closePoster;
$('oaPosterView').onclick = (e) => { if (e.target === $('oaPosterView')) closePoster(); };
$('oaDownload').onclick = async () => {
  const run = D.run; if (!run) return;
  const btn = $('oaDownload'); btn.disabled = true;
  try {
    const a = document.createElement('a'); a.download = `ManualHOCO-${run.manual.day}-v${run.manual.version}-poster${posterStrikes ? '-lightning' : ''}.png`;
    a.href = URL.createObjectURL(await posterBlob(run)); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (e) { toast('Could not prepare the poster'); } finally { btn.disabled = false; }
};
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('oaPosterView').classList.contains('hidden')) closePoster(); else if (D.run) closeDetail();
});
$('oaShare').onclick = async () => {
  const run = D.run; if (!run) return;
  const url = linkFor(run), c = MANUAL_CATS[run.manual.maxRank], text = `Manual HOCO thunderstorm outlook · ${c ? c.title + ' · ' : ''}${dayText(run.manual.day)}${D.versions.length > 1 ? ` · v${run.manual.version}` : ''}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'HOCO', text, url }); } catch (e) { /* cancelled */ } }
  else { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { toast(url); } }
};

manual.loadList().then(() => { listed = true; render(); const d = new URLSearchParams(location.search).get('day'); if (d) openDay(d); });
