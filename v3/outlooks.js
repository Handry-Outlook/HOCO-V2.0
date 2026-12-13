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

// ------------------------------------------------------------------ one outlook
const posters = new Map();
function posterFor(run) {
  if (!posters.has(run.id)) posters.set(run.id, manual.geo(run).then(g => renderPoster({
    mapboxgl, cats: MANUAL_CATS, validFrom: run.validFrom.toDate(), validTo: run.validTo.toDate(), issuedAt: run.createdAt, version: run.manual.version,
    geo: { features: g.features.map(f => ({ type: 'Feature', geometry: f.geometry, properties: { rank: f.properties.feature_type === 'manual_severe' ? 0 : f.properties.m_rank } })) }
  })).catch(e => { posters.delete(run.id); throw e; }));
  return posters.get(run.id);
}
const linkFor = (run) => new URL(`./?region=England&outlook=${encodeURIComponent(run.docId)}`, location.href).href;
function discussionHtml(text) {
  return String(text || '').replace(/\r/g, '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('') || '<p class="muted">No written discussion with this outlook.</p>';
}
async function showVersion(run) {
  st.open.run = run;
  const c = MANUAL_CATS[run.manual.maxRank];
  $('oaViewTitle').textContent = `${dayText(run.manual.day, { year: 'numeric' })} · ${c ? c.title : 'Outlook'}`;
  $('oaViewSub').textContent = `v${run.manual.version} · issued ${timeText(run.createdAt)}${run.manual.forecaster ? ` · ${run.manual.forecaster}` : ''}`;
  $('oaVersions').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === run.id)));
  $('oaOpen').href = linkFor(run);
  $('oaPoster').innerHTML = '<span class="muted">Drawing the poster…</span>';
  $('oaText').innerHTML = '<p class="muted">Loading…</p>';
  manual.full(run.docId).then(r => { if (st.open?.run === run) $('oaText').innerHTML = discussionHtml(r.description); }).catch(() => {});
  try {
    const cnv = await posterFor(run);
    if (st.open?.run === run) $('oaPoster').innerHTML = `<img src="${cnv.toDataURL('image/jpeg', 0.88)}" alt="Poster: ${esc($('oaViewTitle').textContent)}">`;
  } catch (e) { if (st.open?.run === run) $('oaPoster').innerHTML = `<span class="muted">Could not draw the poster (${esc(e.message)}).</span>`; }
}
function openDay(k, wantId) {
  const versions = days().find(([d]) => d === k)?.[1]; if (!versions) return;
  st.open = { day: k, versions, run: null };
  $('oaVersions').innerHTML = versions.length > 1 ? versions.map(r => { const c = MANUAL_CATS[r.manual.maxRank]; return `<button data-id="${r.id}" aria-pressed="false"><b>v${r.manual.version}</b><span style="background:${c ? c.color : '#94a3b8'}"></span><small>${r.createdAt.toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' })}</small></button>`; }).join('') : '';
  $('oaView').classList.remove('hidden'); document.body.style.overflow = 'hidden';
  showVersion(versions.find(r => r.docId === wantId) || versions.at(-1));
  const u = new URL(location.href); u.searchParams.set('day', k); history.replaceState(null, '', u);
  $('oaClose').focus();
}
function closeView() {
  st.open = null; $('oaView').classList.add('hidden'); document.body.style.overflow = '';
  const u = new URL(location.href); u.searchParams.delete('day'); history.replaceState(null, '', u);
}
$('oaVersions').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) showVersion(st.open.versions.find(r => r.id === b.dataset.id)); };
$('oaClose').onclick = closeView;
$('oaView').onclick = (e) => { if (e.target === $('oaView')) closeView(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && st.open) closeView(); });
$('oaDownload').onclick = async () => {
  const run = st.open?.run; if (!run) return;
  try { const c = await posterFor(run), a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = `ManualHOCO-${run.manual.day}-v${run.manual.version}-poster.png`; a.click(); }
  catch (e) { toast('Could not draw the poster'); }
};
$('oaShare').onclick = async () => {
  const run = st.open?.run; if (!run) return;
  const url = linkFor(run), c = MANUAL_CATS[run.manual.maxRank], text = `Manual HOCO thunderstorm outlook · ${c ? c.title + ' · ' : ''}${dayText(run.manual.day)} · v${run.manual.version}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'HOCO', text, url }); } catch (e) { /* cancelled */ } }
  else { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { toast(url); } }
};

manual.loadList().then(() => { render(); const d = new URLSearchParams(location.search).get('day'); if (d) openDay(d); });
