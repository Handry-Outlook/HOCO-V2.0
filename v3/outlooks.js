// Manual outlook archive: one card per outlook day (latest version), newest first, with a map thumbnail.
// Opening a card draws the classic poster for any version and links to it in HOCO.
import { createManualOutlook, MANUAL_CATS } from './manual-outlook.js?v=3';
import { renderPoster } from './forecaster-poster.js?v=2';

const $ = (id) => document.getElementById(id);
const TOKEN = 'pk.eyJ1IjoiaGFuZHJ5MjAxOTEwMjYiLCJhIjoiY21jYWg2eG1lMDNkYTJxczVyOWM5bW9mciJ9.bA-qxiByTB_RseY1fgU4rg';
mapboxgl.accessToken = TOKEN;
try { const t = localStorage.getItem('hocoTheme'); document.documentElement.dataset.theme = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'; } catch (e) { /* light */ }

const manual = createManualOutlook({ onChange: () => render() });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dayText = (k, o = {}) => new Date(k + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...o });
const timeText = (d) => d ? d.toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const ink = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150 ? '#111' : '#fff'; };
const st = { year: 'all', min: 1, open: null };
let toastTimer;
function toast(t) { const e = $('oaToast'); e.textContent = t; e.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => e.classList.add('hidden'), 3000); }

// days → versions (oldest first)
function days() {
  const by = new Map();
  for (const r of manual.runs()) { if (!r.manual.day) continue; (by.get(r.manual.day) || by.set(r.manual.day, []).get(r.manual.day)).push(r); }
  for (const list of by.values()) list.sort((a, b) => a.manual.version - b.manual.version || a.createdAt - b.createdAt);
  return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0]));
}

function render() {
  const all = days();
  const years = [...new Set(all.map(([k]) => k.slice(0, 4)))];
  $('oaYears').innerHTML = ['all', ...years].map(y => `<button data-year="${y}" aria-pressed="${st.year === y}">${y === 'all' ? 'All years' : y}</button>`).join('');
  const list = all.filter(([k, v]) => (st.year === 'all' || k.startsWith(st.year)) && (v.at(-1).manual.maxRank || 0) >= st.min);
  $('oaCount').textContent = `${list.length} outlook${list.length === 1 ? '' : 's'}`;
  let html = '', month = '';
  for (const [k, versions] of list) {
    const m = k.slice(0, 7);
    if (m !== month) { if (month) html += '</div>'; month = m; html += `<h2 class="oa-month">${new Date(k + 'T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h2><div class="oa-grid">`; }
    const last = versions.at(-1), c = MANUAL_CATS[last.manual.maxRank];
    html += `<button class="oa-card" data-day="${k}" aria-label="${esc(`${dayText(k, { year: 'numeric' })}, ${c ? c.title : 'outlook'}, ${versions.length} versions`)}">
      <span class="oa-thumb" data-thumb="${esc(last.docId)}"><span class="oa-badge" style="background:${c ? c.color : '#94a3b8'};color:${c ? ink(c.color) : '#111'}">${c ? c.short : '–'}</span></span>
      <span class="oa-card-text"><b>${dayText(k)}</b><small>${c ? c.title : 'Outlook'} · ${versions.length > 1 ? `${versions.length} versions` : 'v1'}${last.manual.forecaster ? ` · ${esc(last.manual.forecaster)}` : ''}</small></span></button>`;
  }
  if (month) html += '</div>';
  $('oaMain').innerHTML = html || '<p class="muted oa-empty">No outlooks match.</p>';
  $('oaMain').setAttribute('aria-busy', 'false');
  document.querySelectorAll('[data-thumb]').forEach(el => thumbs.observe(el));
}
$('oaYears').onclick = (e) => { const b = e.target.closest('[data-year]'); if (b) { st.year = b.dataset.year; render(); } };
$('oaMin').onclick = (e) => { const b = e.target.closest('[data-min]'); if (!b) return; st.min = +b.dataset.min; $('oaMin').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); render(); };
$('oaMain').onclick = (e) => { const b = e.target.closest('[data-day]'); if (b) openDay(b.dataset.day); };

// Map thumbnails (Mapbox static image), loaded as cards scroll into view.
function staticUrl(g) {
  const fs = [];
  for (const f of g.features) {
    const sev = f.properties.feature_type === 'manual_severe';
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
    for (const p of polys) fs.push({ type: 'Feature', properties: sev ? { stroke: '#111111', 'stroke-width': 2, 'fill-opacity': 0 } : { fill: f.properties.m_color, 'fill-opacity': 0.55, stroke: f.properties.m_color, 'stroke-width': 1 }, geometry: { type: 'Polygon', coordinates: [p[0]] } });
  }
  // Fit the URL limit: round coordinates, then thin points until it fits.
  for (const keep of [1, 2, 3, 5, 8, 12, 20]) {
    const thin = fs.map(f => ({ ...f, geometry: { type: 'Polygon', coordinates: [(() => { const r = f.geometry.coordinates[0], out = r.filter((_, i) => i % keep === 0).map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]); if (out.length < 4) return r.slice(0, 4).map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]); out.push(out[0]); return out; })()] } }));
    const enc = encodeURIComponent(JSON.stringify({ type: 'FeatureCollection', features: thin }));
    if (enc.length < 7000) return `https://api.mapbox.com/styles/v1/mapbox/light-v11/static/geojson(${enc})/-3.3,54.6,3.6/360x270@2x?access_token=${TOKEN}`;
  }
  return `https://api.mapbox.com/styles/v1/mapbox/light-v11/static/-3.3,54.6,3.6/360x270@2x?access_token=${TOKEN}`;
}
const thumbs = new IntersectionObserver((entries) => {
  for (const en of entries) {
    if (!en.isIntersecting) continue;
    const el = en.target; thumbs.unobserve(el);
    const run = manual.runs().find(r => r.docId === el.dataset.thumb); if (!run) continue;
    manual.geo(run).then(g => { const img = new Image(); img.alt = ''; img.loading = 'lazy'; img.src = staticUrl(g); img.onload = () => el.classList.add('loaded'); el.prepend(img); }).catch(() => {});
  }
}, { rootMargin: '300px' });

// ------------------------------------------------------------------ one outlook: map, lightning, radar
const fmt = (d, o = {}) => d.toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...o });
const hm = (d) => d.toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
const linkFor = (run) => new URL(`./?region=England&outlook=${encodeURIComponent(run.docId)}`, location.href).href;
function discussionHtml(text) {
  return String(text || '').replace(/\r/g, '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('') || '<p class="muted">No written discussion with this outlook.</p>';
}
const EMPTY = { type: 'FeatureCollection', features: [] };
const D = { map: null, ready: null, run: null, versions: [], strikes: null, t0: 0, t1: 0, t: 0, playing: null, radar: null, tok: 0 };
let obs = null;   // radar + strike helpers, shared with the main HOCO page (loaded on first use)
const obsHelpers = () => obs ??= import('./extras.js?v=39');
const STEP = 5 * 60000;

function ensureMap() {
  if (D.ready) return D.ready;
  const dark = document.documentElement.dataset.theme === 'dark';
  D.map = new mapboxgl.Map({ container: 'oaMap', style: dark ? 'mapbox://styles/mapbox/dark-v11' : 'mapbox://styles/mapbox/light-v11', center: [-2.5, 54.4], zoom: 4.6, attributionControl: true });
  D.map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'bottom-right');
  new ResizeObserver(() => D.map.resize()).observe($('oaMap'));   // the detail view opens after the map is made
  D.ready = new Promise(ok => D.map.on('load', () => {
    const m = D.map, label = m.getStyle().layers.find(l => l.type === 'symbol')?.id;
    m.addSource('o', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'o-fill', type: 'fill', source: 'o', filter: ['==', ['get', 'feature_type'], 'polygon'], paint: { 'fill-color': ['get', 'm_color'], 'fill-opacity': 0.45 } }, label);
    m.addLayer({ id: 'o-line', type: 'line', source: 'o', filter: ['==', ['get', 'feature_type'], 'polygon'], paint: { 'line-color': ['get', 'm_color'], 'line-width': 1.4 } }, label);
    m.addLayer({ id: 'o-sev', type: 'line', source: 'o', filter: ['==', ['get', 'feature_type'], 'manual_severe'], paint: { 'line-color': dark ? '#f4f6fa' : '#111111', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.2, 8, 3.6] } }, label);
    m.on('moveend', () => { if ($('oaLayRadar').checked) drawRadar(); });
    // tap/hover: which category is here
    const pop = new mapboxgl.Popup({ closeButton: false, closeOnClick: false, offset: 8 });
    m.on('mousemove', 'o-fill', (e) => { const f = e.features.sort((a, b) => b.properties.m_rank - a.properties.m_rank)[0]; const c = MANUAL_CATS[f.properties.m_rank]; pop.setLngLat(e.lngLat).setHTML(`<b>${c.title}</b><br><small>${c.text}</small>`).addTo(m); });
    m.on('mouseleave', 'o-fill', () => pop.remove());
    ok();
  }));
  return D.ready;
}
function setOutlookVisible() { const v = $('oaLayOutlook').checked ? 'visible' : 'none'; ['o-fill', 'o-line', 'o-sev'].forEach(id => D.map.getLayer(id) && D.map.setLayoutProperty(id, 'visibility', v)); }

// time slider over the outlook's window (up to now)
function setupTime() {
  D.t0 = D.run.validFrom.toDate().getTime(); D.t1 = Math.min(D.run.validTo.toDate().getTime() + 60000, Math.floor(Date.now() / STEP) * STEP);
  const sl = $('oaSlider'); sl.max = Math.max(1, Math.round((D.t1 - D.t0) / STEP)); sl.value = sl.max; D.t = D.t1;
  updateTimeUi();
}
function timeVisible() { const on = ($('oaLayStrikes').checked || $('oaLayRadar').checked) && D.t1 > D.t0; $('oaTime').classList.toggle('hidden', !on); return on; }
function updateTimeUi() {
  $('oaTLabel').textContent = D.t >= D.t1 ? `Whole period to ${hm(new Date(D.t1))}` : fmt(new Date(D.t));
  if (D.t1 <= D.t0) $('oaTLabel').textContent = 'Not started yet';
}
async function drawStrikes() {
  const m = D.map, on = $('oaLayStrikes').checked && D.t1 > D.t0;
  const src = m.getSource('strikes');
  if (!on) { src?.setData(EMPTY); $('oaTInfo').textContent = ''; return; }
  const h = await obsHelpers(), tok = D.tok;
  if (!D.strikes) { $('oaTInfo').textContent = 'Loading lightning…'; D.strikes = await h.loadStrikes(D.t0, D.t1); if (tok !== D.tok) return; }
  const g = h.strikeFeatures(D.strikes, D.t, D.t0);
  if (!m.getSource('strikes')) { m.addSource('strikes', { type: 'geojson', data: g }); m.addLayer(h.strikeLayer('strikes')); }
  else m.getSource('strikes').setData(g);
  D.count = g.features.length; $('oaTInfo').textContent = `${D.count.toLocaleString()} strikes · newest gold`;
}
async function drawRadar() {
  const m = D.map, h = await obsHelpers();
  if (!$('oaLayRadar').checked) { if (m.getLayer('oa-radar')) m.setLayoutProperty('oa-radar', 'visibility', 'none'); return; }
  if (!D.radar) { D.radar = h.newRadarState('oa-radar'); D.radar.add = (coords, map, st) => h.addCanvasRadar(coords, map, st, map.getLayer('o-line') ? 'o-line' : undefined, 0.8); }
  if (m.getLayer('oa-radar')) m.setLayoutProperty('oa-radar', 'visibility', 'visible');
  await h.paintRadar(m, D.radar, Math.min(D.t, D.t1 - STEP), !!D.playing, (msg) => {
    $('oaTInfo').textContent = msg || ($('oaLayStrikes').checked && D.count != null ? `${D.count.toLocaleString()} strikes · newest gold` : '');
  });
}
async function redrawObs() { if (!D.run) return; timeVisible(); await Promise.all([drawStrikes(), drawRadar()]); }
$('oaSlider').oninput = (e) => { stopPlay(); D.t = D.t0 + +e.target.value * STEP; updateTimeUi(); redrawObs(); };
function stopPlay() { if (D.playing) { clearInterval(D.playing); D.playing = null; $('oaPlay').textContent = '▶'; $('oaPlay').setAttribute('aria-label', 'Play'); } }
$('oaPlay').onclick = () => {
  if (D.playing) return stopPlay();
  if (D.t >= D.t1) D.t = D.t0;
  $('oaPlay').textContent = '❚❚'; $('oaPlay').setAttribute('aria-label', 'Pause');
  D.playing = setInterval(() => {
    D.t = Math.min(D.t1, D.t + 3 * STEP); $('oaSlider').value = Math.round((D.t - D.t0) / STEP); updateTimeUi(); redrawObs();
    if (D.t >= D.t1) stopPlay();
  }, 450);
};
$('oaLayOutlook').onchange = setOutlookVisible;
$('oaLayStrikes').onchange = redrawObs;
$('oaLayRadar').onchange = () => { if ($('oaLayRadar').checked && D.t >= D.t1) { D.t = D.t1 - STEP; $('oaSlider').value = Math.round((D.t - D.t0) / STEP); updateTimeUi(); } redrawObs(); };

async function showVersion(run) {
  stopPlay(); D.run = run; D.strikes = null; D.tok++;
  const c = MANUAL_CATS[run.manual.maxRank], from = run.validFrom.toDate(), to = run.validTo.toDate();
  $('oaDTitle').textContent = `${dayText(run.manual.day, { year: 'numeric' })} · ${c ? c.title : 'Outlook'}`;
  $('oaDSub').textContent = `v${run.manual.version}${D.versions.length > 1 ? ` of ${D.versions.length}` : ''} · issued ${fmt(run.createdAt)}`;
  $('oaVersions').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === run.id)));
  $('oaOpen').href = linkFor(run);
  $('oaFacts').innerHTML = `<div><dt>Top category</dt><dd><span class="mo-cat" style="--mo:${c ? c.color : '#94a3b8'}">${c ? c.title : '–'}</span></dd></div>
    <div><dt>Valid</dt><dd>${fmt(from)} – ${fmt(to)}</dd></div><div><dt>Issued</dt><dd>${fmt(run.createdAt)} · v${run.manual.version}</dd></div>
    ${run.manual.forecaster ? `<div><dt>Forecaster</dt><dd>${esc(run.manual.forecaster)}</dd></div>` : ''}`;
  $('oaText').innerHTML = '<p class="muted">Loading…</p>';
  manual.full(run.docId).then(r => { if (D.run === run) $('oaText').innerHTML = discussionHtml(r.description); }).catch(() => {});
  await ensureMap(); D.map.resize();
  const g = await manual.geo(run); if (D.run !== run) return;
  D.map.getSource('o').setData(g);
  const pts = g.features.flatMap(f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map(p => p[0]))).flat();
  if (pts.length) { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); D.map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 40, maxZoom: 7, duration: 0 }); }
  if (D.radar) D.radar.key = '';
  D.count = null; setupTime(); redrawObs();
  // draw this version's poster quietly in the background, so the Poster button opens at once
  if (!run.manual.posterUrl) setTimeout(() => { if (D.run === run) posterFor(run, 0.25).catch(() => {}); }, 2500);
}
function openDay(k, wantId) {
  const versions = days().find(([d]) => d === k)?.[1]; if (!versions) return;
  D.versions = versions;
  $('oaVersions').innerHTML = versions.length > 1 ? versions.map(r => { const c = MANUAL_CATS[r.manual.maxRank]; return `<button data-id="${r.id}" aria-pressed="false"><b>v${r.manual.version}</b><span style="background:${c ? c.color : '#94a3b8'}"></span><small>${hm(r.createdAt)}</small></button>`; }).join('') : '';
  document.body.classList.add('oa-detail-open'); $('oaDetail').classList.remove('hidden');
  const run = versions.find(r => r.docId === wantId) || versions.at(-1);
  const u = new URL(location.href); u.searchParams.set('day', k); history.replaceState(null, '', u);
  showVersion(run).then(() => D.map?.resize());
  $('oaBack').focus();
}
function closeDetail() {
  stopPlay(); D.run = null; document.body.classList.remove('oa-detail-open'); $('oaDetail').classList.add('hidden');
  const u = new URL(location.href); u.searchParams.delete('day'); history.replaceState(null, '', u);
}
$('oaVersions').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) showVersion(D.versions.find(r => r.id === b.dataset.id)); };
$('oaBack').onclick = closeDetail;
$('oaKey').innerHTML = Object.values(MANUAL_CATS).map(c => `<span><i style="background:${c.color}"></i>${c.title}</span>`).join('') + '<span><i class="sev"></i>Severe</span>';

// poster: a saved one if the forecaster published it from the Forecast Desk, otherwise drawn here
const posters = new Map();
function posterFor(run, scale) {
  const key = run.id + '|' + scale;
  if (!posters.has(key)) posters.set(key, manual.geo(run).then(g => renderPoster({
    mapboxgl, cats: MANUAL_CATS, validFrom: run.validFrom.toDate(), validTo: run.validTo.toDate(), issuedAt: run.createdAt, version: run.manual.version, scale,
    geo: { features: g.features.map(f => ({ type: 'Feature', geometry: f.geometry, properties: { rank: f.properties.feature_type === 'manual_severe' ? 0 : f.properties.m_rank } })) }
  })).catch(e => { posters.delete(key); throw e; }));
  return posters.get(key);
}
$('oaPosterBtn').onclick = async () => {
  const run = D.run; if (!run) return;
  $('oaPTitle').textContent = `Poster · ${$('oaDTitle').textContent} · v${run.manual.version}`;
  $('oaPosterView').classList.remove('hidden'); $('oaPClose').focus();
  if (run.manual.posterUrl) { $('oaPoster').innerHTML = `<img src="${esc(run.manual.posterUrl)}" alt="Poster">`; return; }
  $('oaPoster').innerHTML = '<span class="muted">Drawing the poster…</span>';
  try { const c = await posterFor(run, 0.25); if (D.run === run) $('oaPoster').innerHTML = `<img src="${c.toDataURL('image/jpeg', 0.9)}" alt="Poster">`; }
  catch (e) { $('oaPoster').innerHTML = `<span class="muted">Could not draw the poster (${esc(e.message)}).</span>`; }
};
const closePoster = () => $('oaPosterView').classList.add('hidden');
$('oaPClose').onclick = closePoster;
$('oaPosterView').onclick = (e) => { if (e.target === $('oaPosterView')) closePoster(); };
$('oaDownload').onclick = async () => {
  const run = D.run; if (!run) return;
  const name = `ManualHOCO-${run.manual.day}-v${run.manual.version}-poster.png`;
  try {
    const a = document.createElement('a'); a.download = name;
    if (run.manual.posterUrl) { a.href = URL.createObjectURL(await (await fetch(run.manual.posterUrl)).blob()); }
    else { toast('Drawing full-size poster…'); a.href = (await posterFor(run, 0.5)).toDataURL('image/png'); }
    a.click();
  } catch (e) { toast('Could not prepare the poster'); }
};
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('oaPosterView').classList.contains('hidden')) closePoster(); else if (D.run) closeDetail();
});
$('oaShare').onclick = async () => {
  const run = D.run; if (!run) return;
  const url = linkFor(run), c = MANUAL_CATS[run.manual.maxRank], text = `Manual HOCO thunderstorm outlook · ${c ? c.title + ' · ' : ''}${dayText(run.manual.day)} · v${run.manual.version}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'HOCO', text, url }); } catch (e) { /* cancelled */ } }
  else { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { toast(url); } }
};

manual.loadList().then(() => { render(); const d = new URLSearchParams(location.search).get('day'); if (d) openDay(d); });
