// HOCO v3 account side: settings, compare maps (+ load a run into a map), accuracy, AI HOCO status,
// upgrade requests, API access, install, tutorial, embed code, Europe map, ad spaces.
import { HAZARD_PANELS, SEVERITY_LEVELS, hazardSeverityGeo, severityAt, syncSeverityLayers } from './severity.js?v=9';
import { PRODUCTS, hasHourcast, hourcastRegion, productButtons, traditionalOnlyRegion } from './products.js?v=4';
import { MANUAL_CATS, manualRegion } from './manual-outlook.js?v=5';
// Manual HOCO outlooks: categories (5/15/30/45/60% on their map) instead of percentages
const isOutlook = (r) => r?.type === 'outlook';
const catOf = (v) => v >= 60 ? 5 : v >= 45 ? 4 : v >= 30 ? 3 : v >= 15 ? 2 : v >= 5 ? 1 : 0;

let X;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ settings
export const DEFAULTS = { mapStyle: 'default', opacity: 1, radarOpacity: 0.85, region: '', changed: true, palette: 'standard', strikesDefault: false, notifyRuns: true };
export function getSettings() { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('hocoSettings') || '{}') }; } catch (e) { return { ...DEFAULTS }; } }
function saveSettings(patch) { const s = { ...getSettings(), ...patch, styleV2: true }; try { localStorage.setItem('hocoSettings', JSON.stringify(s)); } catch (e) { } X.applySettings(s, patch); return s; }
function dialog(html, label, wide) {
  const d = $('cookieDlg');
  d.setAttribute('role', 'presentation');
  d.dataset.dlg = label;
  d.innerHTML = `<section class="dialog${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(label)}">${html}</section>`;
  d.classList.remove('hidden');
  d.querySelectorAll('[data-x]').forEach(b => b.onclick = () => d.classList.add('hidden'));
  return d;
}
function forecastProductDetails() {
  const schedules = [
    { regions: ['England', 'Scotland'], interval: 3, hours: [1, 4, 7, 10, 13, 16, 19, 22] },
    { regions: ['Germany', 'Poland', 'Baltics', 'France'], interval: 6, hours: [1, 7, 13, 19] },
  ];
  const rows = schedules.flatMap(({ regions, interval }) => regions.map(region => {
    const cadence = `Every ${interval}h`;
    const ai = traditionalOnlyRegion(region) ? '<td class="muted">Unavailable</td>' : `<td>${cadence}</td>`;
    return `<tr><th scope="row">${region}</th><td>${cadence}</td>${ai}<td>${cadence}</td><td>Every 5m</td></tr>`;
  })).join('');
  const starts = schedules.map(({ interval, hours }) => {
    const times = hours.map(hour => `${pad(hour)}:05`).map(time => `<time datetime="${time}">${time}</time>`).join('');
    return `<dt>${interval}-hourly starts (UTC)</dt><dd>${times}</dd>`;
  }).join('');
  return `<div class="forecast-product-details"><table class="forecast-schedule" aria-describedby="forecast-schedule-note">
      <caption>Forecast products &amp; schedules</caption>
      <thead><tr><th scope="col">Region</th><th scope="col">${PRODUCTS.automated.label}</th><th scope="col">${PRODUCTS.ai.label}</th><th scope="col">${PRODUCTS.timing.label}</th><th scope="col">Nowcast</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <dl class="forecast-starts">${starts}<dt>Nowcast updates</dt><dd>Every 5 minutes · next 3 hours (live radar, lightning, satellite &amp; Hourcast)</dd></dl>
    <small class="muted" id="forecast-schedule-note">Maps appear after processing finishes. AI HOCO can be skipped for individual runs.</small>
    <p class="muted" style="margin:10px 0 0;font-size:13px"><b>Manual HOCO</b> (England and Scotland) is the forecaster's own outlook, issued by hand on thunderstorm days, mostly in summer. It uses five categories (Low, Slight, Enhanced, Moderate, High), with a black outline where severe weather is possible. Updates are published as new versions, and every version is kept.</p>
    <dl class="forecast-defs">${['automated','ai','timing','nowcast'].map(key => `<dt><b>${PRODUCTS[key].label}</b></dt><dd>${PRODUCTS[key].detail}${key === 'nowcast' ? ' <a href="nowcast-guide.html">See how it works, with real storm days</a>' : ''}</dd>`).join('')}</dl>
    <small class="muted">Use the Hourcast slider to view 1-hour windows on Day 0, 2-hour windows on Day 1, and 3-hour windows on Day 2. In Nowcast, choose 15 min, 30 min, 1 hour, 2 hours, or 3 hours per frame.</small></div>`;
}
export function openProductInfo() {
  const d = dialog(`<div class="rowbetween"><h2>Forecast products</h2><button class="btn icon" data-x aria-label="Close">✕</button></div>
    ${X?.S?.nowcast ? '<a class="btn primary guide-link" href="nowcast-guide.html">How the Nowcast works, with real storm days</a>' : ''}${forecastProductDetails()}`, 'Forecast products');
  const opener = document.activeElement, close = d.querySelector('[data-x]');
  close.closest('.dialog').classList.add('forecast-product-info');
  close.onclick = () => { d.classList.add('hidden'); opener?.focus(); };
  close.focus();
}

const seg = (name, cur, opts) => `<div class="seg wide" role="group">${opts.map(([v, l]) => `<button data-${name}="${v}" aria-pressed="${String(cur) === String(v)}">${l}</button>`).join('')}</div>`;
const STYLE_NAMES = [['default', 'Default'], ['classic', 'Classic HOCO'], ['standard', 'Standard'], ['light', 'Light'], ['dark', 'Dark'], ['outdoors', 'Outdoors'], ['satellite', 'Satellite'], ['satellite-streets', 'Satellite + streets']];

export function renderSettings(root) {
  const s = getSettings();
  root.innerHTML = `
    <div class="setgrp"><span class="kicker">Look</span>
      <small class="muted">Theme</small>${seg('th', X.S.theme, [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']])}
      <div class="rowbetween"><small class="muted">Grid opacity</small><output id="opOut">${Math.round(s.opacity * 70)}%</output></div>
      <input type="range" id="setOp" min="0.4" max="1.4" step="0.05" value="${s.opacity}" style="--pct:${(s.opacity - 0.4) * 100}%">
      <small class="muted">Risk colours</small>${seg('pal', s.palette, [['standard', 'Standard'], ['colourblind', 'Colour-blind friendly']])}</div>
    <div class="setgrp"><span class="kicker">Map</span>
      <label class="item layer"><span><b>Show lightning strikes by default</b><small>Turn strikes on whenever HOCO opens</small></span><input type="checkbox" class="switch" id="setStrikes" ${s.strikesDefault ? 'checked' : ''}></label>
      <div class="rowbetween"><small class="muted">Map style</small><select id="setStyle">${STYLE_NAMES.map(([k, l]) => `<option value="${k}" ${s.mapStyle === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="rowbetween"><small class="muted">Radar strength</small><output id="rOut">${Math.round(s.radarOpacity * 100)}%</output></div>
      <input type="range" id="setROp" min="0.3" max="1" step="0.05" value="${s.radarOpacity}" style="--pct:${(s.radarOpacity - 0.3) / 0.7 * 100}%">
      <label class="item layer"><span><b>Show what changed</b><small>A line comparing each run with the one before</small></span><input type="checkbox" class="switch" id="setChanged" ${s.changed ? 'checked' : ''}></label>
      <div class="grid2"><select id="setRegion" aria-label="Start on region"><option value="">Start: last region used</option>${X.REGIONS.filter(r => r.west !== undefined).map(r => `<option value="${r.id}" ${s.region === r.id ? 'selected' : ''}>Start: ${r.name}</option>`).join('')}</select>
        <select id="setProduct" aria-label="Start on forecast"><option value="traditional" ${X.S.product !== 'ai' ? 'selected' : ''}>Traditional</option><option value="ai" ${X.S.product === 'ai' ? 'selected' : ''}>AI HOCO</option></select></div></div>
    <div class="setgrp"><span class="kicker">Notifications</span>
      <label class="item layer"><span><b>Notify me when my runs are ready</b><small>A message in HOCO and, if allowed, on your device</small></span><input type="checkbox" class="switch" id="setNotify" ${s.notifyRuns ? 'checked' : ''}></label>
      <div class="rowbetween"><span><b style="font-size:14px">Storm alerts</b><small class="muted" style="display:block">For your saved places</small></span><button class="btn sm" id="setAlerts">Manage</button></div></div>
    <div class="setgrp"><div class="rowbetween"><span class="kicker">Keyboard shortcuts</span><button class="btn sm" id="setKeys">Show list</button></div></div>`;
  root.querySelectorAll('[data-th]').forEach(b => b.onclick = () => { X.setTheme(b.dataset.th); root.querySelectorAll('[data-th]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  root.querySelectorAll('[data-pal]').forEach(b => b.onclick = () => { saveSettings({ palette: b.dataset.pal }); root.querySelectorAll('[data-pal]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $('setOp').oninput = (e) => { const v = +e.target.value; e.target.style.setProperty('--pct', (v - 0.4) * 100 + '%'); $('opOut').textContent = Math.round(v * 70) + '%'; saveSettings({ opacity: v }); };
  $('setROp').oninput = (e) => { const v = +e.target.value; e.target.style.setProperty('--pct', (v - 0.3) / 0.7 * 100 + '%'); $('rOut').textContent = Math.round(v * 100) + '%'; saveSettings({ radarOpacity: v }); };
  $('setStrikes').onchange = (e) => saveSettings({ strikesDefault: e.target.checked });
  $('setStyle').onchange = (e) => saveSettings({ mapStyle: e.target.value });
  $('setChanged').onchange = (e) => saveSettings({ changed: e.target.checked });
  $('setRegion').onchange = (e) => saveSettings({ region: e.target.value });
  $('setProduct').onchange = (e) => X.setProduct(e.target.value);
  $('setNotify').onchange = (e) => { saveSettings({ notifyRuns: e.target.checked }); X.setNotifyRuns?.(e.target.checked); };
  $('setAlerts').onclick = () => X.openAlerts();
  $('setKeys').onclick = () => X.openShortcuts();
}
export function openSettings() {
  dialog(`<div class="rowbetween"><h2>Settings</h2><button class="btn icon" data-x aria-label="Close">✕</button></div><div id="setRoot" class="setroot"></div>`, 'Settings');
  renderSettings($('setRoot'));
}

// ------------------------------------------------------------------ compare maps: 1-4 maps side by side, 2 with swipe, or 4-panel severe hazards
const C = { panes: [], hourcast: new Map(), days: [], maps: [], marks: [], link: true, syncing: false, day: 0, mode: 'side', split: 0.5, hazards: null };
const typeLabel = (r) => (r?.type === 'nowcast' ? 'Nowcast (beta)' : r?.forecastProduct === 'timing' && r.type === 'human-mimic' ? 'Hourcast Ensemble' : PRODUCTS[r?.type]?.label || ({'human-mimic':'Ensemble',manual:'Manual'}[r?.type]) || 'Run');
const typeCls = (r) => ({ nowcast: 'ai', timing: 'ai', automated: 'trad', ai: 'ai', 'human-mimic': 'ens', manual: 'man', outlook: 'man' }[r?.type] || 'man');
const runDay = (r) => { const s = r && (r.manual?.day ? new Date(r.manual.day + 'T12:00:00') : X.startOf(r)); if (!s) return null; const t = X.baseDay(); const d = Math.round((new Date(s).setHours(0, 0, 0, 0) - t) / 864e5); return d >= 0 && d <= 2 ? d : null; };
function ensembles() { const me = X.auth?.currentUser?.uid; return X.S.runs.filter(r => r.type === 'human-mimic' && (r.userId === me || r.public) && r.cancelled !== true).slice(0, 12); }
const extra = new Map();   // runs loaded from Tools › Runs that are not in the normal lists (archive, manual)
const findRun = (id) => { if (!id) return null; for (const t of ['automated', 'ai', 'outlook']) for (let d = 0; d < 3; d++) { const r = X.runsFor(d, t).find(x => x.id === id); if (r) return r; } return C.hourcast.get(id) || extra.get(id) || X.S.runs.find(r => r.id === id) || null; };
// ------------------------------------------------------------------ radar and lightning on the compare maps (one shared time)
const RAD = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 12 19 5"/><path d="M12 3a9 9 0 1 0 9 9"/><path d="M12 7a5 5 0 1 0 5 5"/></svg>';
const BOLT = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>';
const PLAYI = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>';
const PAUSEI = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
const CO = { outlines: (() => { try { return localStorage.getItem('hocoCmpOutlines') !== '0'; } catch (e) { return true; } })(), radar: false, strikes: false, t: null, t0: null, t1: null, playing: false, list: null, listKey: '', states: [], timer: null, keyOpen: false, note: '' };
const E = () => X.extras?.();
const hmm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function obsRange() {
  if (C.verification) {
    const { start, end } = C.verification.entry, frame = E()?.frameOf || (time => Math.floor(time / 3e5) * 3e5);
    return { s: frame(start), e: frame(end) };
  }
  const runs = (C.hazards ? [C.hazards.run] : C.panes.map(findRun)).filter(Boolean), now = Date.now();
  const starts = runs.map(r => X.startOf(r)?.getTime()).filter(Number.isFinite), ends = runs.map(r => X.endOf(r)?.getTime()).filter(Number.isFinite);
  if (!starts.length) return null;
  const s = Math.min(...starts), e = Math.max(...ends);
  if (s > now) return { future: true, s };
  const ex = E(); const f = ex?.frameOf || ((m) => Math.floor(m / 3e5) * 3e5);
  return { s: f(s), e: f(Math.min(e, now - 5 * 60000)) };
}
function obsButtons() {
  return `<button class="btn cx-tog" data-obs="radar" aria-pressed="${CO.radar}" title="Rain radar">${RAD}<span class="cx-long">Radar</span></button><button class="btn cx-tog" data-obs="strikes" aria-pressed="${CO.strikes}" title="Lightning strikes">${BOLT}<span class="cx-long">Strikes</span></button>`;
}
function obsBar() {
  if (!CO.radar && !CO.strikes) return '';
  const r = obsRange(), ex = E(), step = ex?.RADAR_STEP || 3e5;
  if (!r || r.future) return `<div class="cx-obs"><span class="cx-obsnote">Radar and strikes appear once these forecasts start${r ? ` (${X.dayName(new Date(r.s))} ${hmm(r.s)})` : ''}.</span><button class="btn sm" id="cxObsOff">Turn off</button></div>`;
  if (CO.t == null || CO.t < r.s || CO.t > r.e) CO.t = r.e;
  CO.t0 = r.s; CO.t1 = r.e;
  const n = Math.max(0, Math.round((r.e - r.s) / step)), i = Math.round((CO.t - r.s) / step), live = Date.now() - CO.t < 20 * 60000;
  const key = CO.keyOpen ? `<div class="cx-okeys">${CO.strikes ? `<span class="okey"><b>Strikes</b>${(ex?.STRIKE_CLASSES || []).map(c => `<span><i style="background:${c[0]}"></i>${c[1]}</span>`).join('')}</span>` : ''}${CO.radar ? `<span class="okey rain"><b>Rain rate</b><span class="rainwrap"><span class="rainbar"></span><span class="rticks"><span>0.1</span><span>1</span><span>5</span><span>20</span><span>100 mm/h</span></span></span></span>` : ''}</div>` : '';
  return `<div class="cx-obs" role="group" aria-label="Radar and strikes time">
    <button class="btn icon" id="cxPlay" aria-label="${CO.playing ? 'Pause' : 'Play'}">${CO.playing ? PAUSEI : PLAYI}</button>
    <div class="cx-omid"><div class="cx-ohead"><b id="cxOTime">${CO.radar ? 'Radar' : 'Strikes'} · ${X.dayName(new Date(CO.t))} ${hmm(CO.t)}</b><span class="tag live${live ? '' : ' hidden'}" id="cxOLive">Live</span><small id="cxOInfo">${esc(CO.note)}</small></div>
      <label class="sr" for="cxOSlider">Observed time</label><input type="range" id="cxOSlider" min="0" max="${n}" value="${i}" step="1" style="--pct:${n ? i / n * 100 : 100}%">
      <div class="cx-oticks"><span>${X.dayName(new Date(r.s))} ${hmm(r.s)}</span><span>${hmm(r.e)}</span></div></div>
    ${CO.radar ? `<button class="btn sm cx-tog" id="cxOLines" aria-pressed="${CO.outlines}" title="Draw the forecast as coloured outlines while radar is on" aria-label="Forecast as outlines"><svg class="cx-short" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M4 8c2-4 9-5 13-2s4 9 0 11-10 3-12-1-3-5-1-8z"/></svg><span class="cx-long">Outlines</span></button>` : ''}<button class="btn sm" id="cxONow">${C.verification ? 'End' : 'Now'}</button><button class="btn sm" id="cxOKey" aria-expanded="${CO.keyOpen}">Key</button><button class="btn icon sm" id="cxObsOff" aria-label="Turn off radar and strikes">✕</button>
    ${key}</div>`;
}
function renderObsBar() {
  const host = $('cxObsHost'); if (!host) return;
  host.innerHTML = obsBar();
  document.querySelectorAll('[data-obs]').forEach(b => b.setAttribute('aria-pressed', CO[b.dataset.obs]));
  $('cxObsOff') && ($('cxObsOff').onclick = () => { stopObs(); CO.radar = CO.strikes = false; applyObsAll(); renderObsBar(); });
  if (!$('cxOSlider')) return;
  const step = E()?.RADAR_STEP || 3e5;
  $('cxOSlider').oninput = (e) => { stopObs(); CO.t = CO.t0 + (+e.target.value) * step; updateObsHead(); paintAll(); };
  $('cxONow').onclick = () => { stopObs(); CO.t = CO.t1; renderObsBar(); paintAll(); };
  $('cxOKey').onclick = () => { CO.keyOpen = !CO.keyOpen; renderObsBar(); };
  $('cxOLines') && ($('cxOLines').onclick = () => { CO.outlines = !CO.outlines; try { localStorage.setItem('hocoCmpOutlines', CO.outlines ? '1' : '0'); } catch (e) {} $('cxOLines').setAttribute('aria-pressed', CO.outlines); C.maps.forEach(forecastStyle); });
  $('cxPlay').onclick = () => { if (CO.playing) { stopObs(); renderObsBar(); return; } CO.playing = true; if (CO.t >= CO.t1) CO.t = CO.t0; renderObsBar(); playStep(); };
}
function updateObsHead() {
  const s = $('cxOSlider'), step = E()?.RADAR_STEP || 3e5; if (!s) return;
  const i = Math.round((CO.t - CO.t0) / step); s.value = i; s.style.setProperty('--pct', (+s.max ? i / +s.max * 100 : 100) + '%');
  const t = $('cxOTime'); if (t) t.textContent = `${CO.radar ? 'Radar' : 'Strikes'} · ${X.dayName(new Date(CO.t))} ${hmm(CO.t)}`;
  const inf = $('cxOInfo'); if (inf) inf.textContent = CO.note;
  $('cxOLive')?.classList.toggle('hidden', !(CO.t >= CO.t1 && Date.now() - CO.t < 20 * 60000));
}
function stopObs() { CO.playing = false; clearTimeout(CO.timer); }
async function playStep() {
  if (!CO.playing || !comparing()) return;
  const step = E()?.RADAR_STEP || 3e5;
  CO.t = CO.t + step > CO.t1 ? CO.t0 : CO.t + step; updateObsHead();
  await paintAll();
  if (CO.playing) CO.timer = setTimeout(playStep, CO.t >= CO.t1 ? 1400 : 450);
}
// forecast drawn as coloured outlines while radar is on, so the rain stays readable
function forecastStyle(m) {
  if (!m.getLayer('hoco-fill') || !m.getLayer('hoco-line')) return;
  if (CO.radar && CO.outlines) { m.setLayoutProperty('hoco-fill', 'visibility', 'none'); m.setPaintProperty('hoco-line', 'line-color', ['coalesce', ['get', 'fill'], X.colorExpr()]); m.setPaintProperty('hoco-line', 'line-width', 2.2); }
  else { m.setLayoutProperty('hoco-fill', 'visibility', 'visible'); m.setPaintProperty('hoco-line', 'line-color', 'rgba(16,34,56,0.45)'); m.setPaintProperty('hoco-line', 'line-width', 0.6); }
}
function applyObs(i) {
  const m = C.maps[i]; if (!m || !m.isStyleLoaded?.() && !m.getSource('hoco')) return;
  forecastStyle(m);
  if (!CO.radar) {
    const radar = CO.states[i];
    if (radar) { radar.tok++; radar.key = ''; }
    if (m.getLayer('cx-radar')) m.removeLayer('cx-radar');
    if (m.getSource('cx-radar')) m.removeSource('cx-radar');
  }
  if (!CO.strikes) { if (m.getLayer('cx-strikes')) m.removeLayer('cx-strikes'); if (m.getSource('cx-strikes')) m.removeSource('cx-strikes'); }
  paintPane(i);
}
function applyObsAll() { C.maps.forEach((_, i) => applyObs(i)); }
async function paintPane(i) {
  const m = C.maps[i], ex = E(); if (!m || !ex || CO.t == null || (!CO.radar && !CO.strikes)) return;
  const r = obsRange(); if (!r || r.future) return;
  if (CO.radar) {
    const st = CO.states[i] || (CO.states[i] = ex.newRadarState('cx-radar'));
    st.add = (coords, map, s) => ex.addCanvasRadar(coords, map, s,
      map.getLayer('cx-strikes') ? 'cx-strikes' : ex.riskOutlineLayer(map), getSettings().radarOpacity ?? 0.85);
    const got = await ex.paintRadar(m, st, CO.t, CO.playing);
    if (C.maps[i] !== m) return;
    if (got === 0) { CO.note = 'No radar for this time'; updateObsHead(); } else if (got) { if (CO.note) { CO.note = ''; updateObsHead(); } }
  }
  if (CO.strikes && CO.list) {
    const end = C.verification && CO.t === CO.t1 ? C.verification.entry.end : CO.t;
    const g = ex.strikeFeatures(CO.list, end, CO.t0);
    if (m.getSource('cx-strikes')) m.getSource('cx-strikes').setData(g);
    else if (m.getSource('hoco')) {
      m.addSource('cx-strikes', { type: 'geojson', data: g });
      m.addLayer(ex.strikeLayer('cx-strikes'), ex.riskOutlineLayer(m));
    }
  }
}
async function paintAll() {
  const maps = C.maps;
  if (CO.strikes) await ensureStrikes();
  if (C.maps === maps) await Promise.all(maps.map((_, i) => paintPane(i)));
}
async function ensureStrikes() {
  if (C.verification) return;
  const r = obsRange(), ex = E(); if (!r || r.future || !ex) return;
  const key = `${X.S.region}|${r.s}|${r.e}`; if (CO.listKey === key && CO.list && Date.now() - (CO.listAt || 0) < 120000) return;
  CO.note = 'Loading strikes…'; updateObsHead();
  const maps = C.maps;
  try {
    const list = await ex.loadStrikes(r.s, r.e + 5 * 60000);
    if (C.maps !== maps) return;
    CO.list = list; CO.listKey = key; CO.listAt = Date.now(); CO.note = '';
  } catch (e) { if (C.maps === maps) CO.note = 'Strikes are unavailable right now'; }
  updateObsHead();
}
function wireObs() {
  document.querySelectorAll('[data-obs]').forEach(b => b.onclick = () => { const k = b.dataset.obs; CO[k] = !CO[k]; if (!CO.radar && !CO.strikes) stopObs(); renderObsBar(); applyObsAll(); if (CO.strikes) paintAll(); });
  renderObsBar();
}

export const comparing = () => document.body.classList.contains('comparing');
async function compareHourcast(n) {
  const run = X.S.current;
  if (run?.type !== 'timing') return X.toast('Choose a forecast window to compare');
  const previous = await X.S.timingBaseline;
  if (!X.S.timing || X.S.current !== run) return;
  C.day = X.S.day;
  C.hourcast = new Map(X.hourcastRuns().map(window => [window.id, window]));
  if (previous) C.hourcast.set(previous.id, previous);
  const source = X.runsFor(C.day, 'automated').find(item => item.id === run.sourceRunId);
  openCompare(n, [run.id, previous?.id || source?.id].filter(Boolean));
}
function hazardInitialBounds(run) {
  const reg = (run && X.REGIONS.find(r => X.regionMatches?.(r.id, run) && r.west !== undefined))
    || X.REGIONS.find(r => r.id === X.S.region && r.west !== undefined);
  const rb = reg && [[reg.west, reg.south], [reg.east, reg.north]];
  const fitZ = rb ? X.map.cameraForBounds(rb)?.zoom : null;
  return rb && (fitZ == null || X.map.getZoom() < fitZ + 0.6) ? rb : X.map.getBounds();
}
export function openCompare(n = 2, sel) {
  C.hazards = null;
  if (X.S.timing && !sel) return compareHourcast(n);
  if (!X.S.timing) C.hourcast.clear();
  const latest = (d, t) => X.runsFor(d, t).at(-1)?.id, prev = (d, t) => X.runsFor(d, t).at(-2)?.id;
  if (!latest(X.S.day, 'automated') && !sel) return X.toast('No runs to compare yet');
  if (sel) C.panes = sel.slice(0, 4);
  else if (!comparing() || C.panes.length !== n) {
    const day = X.S.day; C.day = day;
    const man = X.S.product === 'manual' && latest(day, 'outlook');   // Manual HOCO next to Traditional and AI
    C.panes = (man ? [man, latest(day, 'automated'), latest(day, 'ai'), prev(day, 'outlook') || prev(day, 'automated')]
      : n === 4 ? [latest(0, 'automated'), latest(1, 'automated'), latest(2, 'automated'), latest(day, 'ai') || prev(day, 'automated')]
      : [latest(day, 'automated'), latest(day, 'ai') || prev(day, 'automated')]).filter(Boolean).slice(0, n);
  }
  C.view = hazardInitialBounds(null);
  drawCompare();
}
export function openHazardSplit(targetRun) {
  const run = targetRun || X.S.custom || X.S.current;
  if (!run) return X.toast('Select a forecast first');
  if (!X.runMaxSeverity || X.runMaxSeverity(run) < 1) return X.toast('No severe hazard breakdown for this run');
  X.closeTools?.();
  C.verification = null;
  C.pickInto = null;
  C.mode = 'side';
  C.link = true;
  C.hazards = { run, geo: null, sevGeo: null, panelGeos: [null, null, null, null], dataPromise: null };
  C.panes = HAZARD_PANELS.map(p => p.key);
  C.view = hazardInitialBounds(run);
  drawCompare();
}
function showVerificationMap(entries, selected, region, buildReference, returnToVerification) {
  C.hazards = null;
  const previous = { panes: C.panes, mode: C.mode, split: C.split, view: C.view };
  const previousObs = { ...CO };
  C.verification = {
    entries, region, buildReference,
    restore() {
      Object.assign(C, previous);
      Object.assign(CO, previousObs, { playing: false, states: [] });
      returnToVerification();
    }
  };
  let saved = null; try { saved = localStorage.getItem('hocoVerMode'); } catch (e) { /* storage off */ }
  C.mode = saved === 'side' ? 'side' : 'swipe';
  C.split = 0.5;
  C.view = [[region.west, region.south], [region.east, region.north]];
  Object.assign(CO, { radar: false, strikes: false, keyOpen: false });
  setVerificationWindow(selected);
}

function setVerificationWindow(index, inPlace = false) {
  const verification = C.verification;
  if (!verification?.entries?.length) return;
  const i = Math.max(0, Math.min(verification.entries.length - 1, index));
  const entry = verification.entries[i];
  const reference = entry._ref || (entry._ref = verification.buildReference(verification.region, entry.points, X.BANDS.map(band => band.min)));
  Object.assign(verification, { index: i, entry, reference });
  C.panes = [entry.run.id, 'observed-reference'];
  stopObs();
  const { west, east, south, north } = verification.region;
  const strikes = entry.points.filter(([lon, lat]) => lon >= west - 0.5 && lon <= east + 0.5 &&
    lat >= south - 0.5 && lat <= north + 0.5).map(([lon, lat, t]) => ({ lon, lat, t })).sort((a, b) => a.t - b.t);
  Object.assign(CO, { t: null, t0: null, t1: null, list: strikes, listKey: '', note: '' });
  const el = $('compare');
  if (inPlace && C.maps.length === 2 && el && !el.classList.contains('hidden')) {
    const titleSub = el.querySelector('.cx-title small');
    if (titleSub) titleSub.textContent = entry.label;
    const sl = $('cxVerWindow'), out = $('cxVerWindowOut'), prev = $('cxVerPrev'), next = $('cxVerNext');
    const max = verification.entries.length - 1;
    if (sl) {
      sl.value = String(i);
      sl.style.setProperty('--pct', max > 0 ? `${(i / max * 100).toFixed(1)}%` : '100%');
      sl.setAttribute('aria-valuetext', entry.label);
    }
    if (out) out.textContent = entry.label;
    if (prev) prev.disabled = i <= 0;
    if (next) next.disabled = i >= max;
    const covSpan = el.querySelector('.cx-reference-key > span:last-child');
    if (covSpan) {
      covSpan.textContent = `Busiest 10 min within 20 km: 1 strike = 5%, 30 = 50%, 300+ = 90%${entry.coverage < 1 ? ` · ${(entry.coverage * 100).toFixed(2)}% time coverage` : ''}`;
    }
    loadPane(0);
    loadPane(1);
    renderObsBar();
    applyObsAll();
    return;
  }
  drawCompare();
}
const CHEV = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
function paneHead(i) {
  if (C.hazards) {
    const hp = HAZARD_PANELS[i];
    return `<div class="cx-chip cx-hz-chip"><span class="cx-hz-dot" style="background:${hp.accent}" aria-hidden="true"></span><span class="cx-hz-title">${esc(hp.title)}</span><span class="cx-hz-lvl" id="cxHzLvl${i}">…</span></div>
      <div class="cx-stat" id="cxStat${i}" aria-live="polite">Loading…</div>`;
  }
  if (C.verification) {
    const label = i === 0 ? typeLabel(C.verification.entry.run) : 'Observed lightning';
    return `<div class="cx-chip cx-ver-label"><b>${esc(label)}</b></div>
      <div class="cx-stat" id="cxStat${i}" aria-live="polite"></div>`;
  }
  const r = findRun(C.panes[i]), c = r && X.created(r), d = runDay(r), list = r && ['automated', 'ai', 'outlook'].includes(r.type) && d != null ? X.runsFor(d, r.type) : [], latest = list.at(-1)?.id === r?.id;
  return `<div class="cx-chip"><span class="cx-num">${i + 1}</span>
    <button class="cx-pick" data-pick="${i}" aria-haspopup="menu" aria-label="Change the run on map ${i + 1}"><span class="cx-tag ${typeCls(r)}">${esc(typeLabel(r))}</span>
      <span class="cx-when"><b>${isOutlook(r) ? `v${r.manual.version}` : c ? X.hhmm(c) : '–'}</b><small>${r?.windowLabel ? esc(r.windowLabel) : d != null ? `Day ${d}` : c ? X.dayDate(c) : ''}${latest ? ' · latest' : ''}</small></span>${CHEV}</button>
    ${C.panes.length > 1 ? `<button class="cx-x" data-rm="${i}" aria-label="Remove map ${i + 1}" title="Remove this map">✕</button>` : ''}</div>
    <div class="cx-stat" id="cxStat${i}" aria-live="polite">Loading…</div>`;
}
function drawCompare() {
  const hazards = C.hazards;
  const n = C.panes.length; if (n !== 2 && C.mode === 'swipe') C.mode = 'side';
  const verification = C.verification;
  C.swipeResize?.disconnect();
  document.body.classList.add('comparing');
  const el = $('compare'); el.classList.remove('hidden'); el.classList.add('cx');
  el.classList.toggle('cx-verifying', !!verification);
  el.classList.toggle('cx-hazards', !!hazards);
  const reg = X.REGIONS.find(r => hazards ? X.regionMatches?.(r.id, hazards.run) : r.id === X.S.region) || X.REGIONS.find(r => r.id === X.S.region);
  const dt = X.baseDay(); dt.setDate(dt.getDate() + C.day);
  const verificationWindows = verification?.entries.length > 1
    ? `<div class="cx-ver-slider" role="group" aria-label="Forecast window">
        <button class="btn icon sm" id="cxVerPrev" aria-label="Previous window" title="Previous window"${verification.index <= 0 ? ' disabled' : ''}>‹</button>
        <input type="range" id="cxVerWindow" min="0" max="${verification.entries.length - 1}" step="1" value="${verification.index}" style="--pct:${verification.entries.length > 1 ? (verification.index / (verification.entries.length - 1) * 100).toFixed(1) : 100}%" aria-label="Forecast window" aria-valuetext="${esc(verification.entry.label)}">
        <button class="btn icon sm" id="cxVerNext" aria-label="Next window" title="Next window"${verification.index >= verification.entries.length - 1 ? ' disabled' : ''}>›</button>
        <output id="cxVerWindowOut" for="cxVerWindow">${esc(verification.entry.label)}</output>
      </div>`
    : '';
  let titleHtml = `<b>Compare maps</b><small>${esc(reg?.name || X.S.region)} · ${n} map${n > 1 ? 's' : ''}</small>`;
  let toolsHtml = '';
  if (verification) {
    titleHtml = `<b>Forecast vs observations</b><small>${esc(verification.entry.label)}</small>`;
    toolsHtml = `<div class="seg" role="group" aria-label="Layout"><button data-cmode="swipe" aria-pressed="${C.mode === 'swipe'}">Slider</button><button data-cmode="side" aria-pressed="${C.mode === 'side'}">Side<span class="cx-long"> by side</span></button></div>${verificationWindows}`;
  } else if (hazards) {
    const hRun = hazards.run, hs = X.startOf(hRun), he = X.endOf(hRun);
    const hValid = hRun.windowValidity || (hs && he ? `${X.dayName(hs)} ${X.hhmm(hs)} – ${X.dayName(he)} ${X.hhmm(he)}` : '');
    const hLbl = X.runLabel ? X.runLabel(hRun) : typeLabel(hRun);
    titleHtml = `<b>4-panel hazards</b><small>${esc(hLbl)} · ${esc(reg?.name || hRun.region || X.S.region)}${hValid ? ` · ${esc(hValid)}` : ''}</small>`;
    toolsHtml = `<div class="cx-sevkey" aria-label="ESTOFEX severity key">${[1, 2, 3].map(l => `<span class="sev-pill l${l}" title="${esc(SEVERITY_LEVELS[l].title)}">L${l}</span>`).join('')}</div>
      <label class="cx-sync" title="Pan and zoom all maps together"><input type="checkbox" id="cmpLink" ${C.link ? 'checked' : ''}><svg class="cx-short" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg><span class="cx-long">Move together</span></label>
      <button class="btn primary sm" id="cmpExportHazards" type="button">Export 4-panel</button>`;
  } else {
    toolsHtml = `<div class="seg" role="group" aria-label="Forecast day for Traditional and AI maps">${[0, 1, 2].map(d => { const x = new Date(dt); x.setDate(x.getDate() - C.day + d); return `<button data-cday="${d}" aria-pressed="${C.day === d}" title="${X.dayDate(x)}">Day ${d}</button>`; }).join('')}</div>
      ${n === 2 ? `<div class="seg" role="group" aria-label="Layout"><button data-cmode="side" aria-pressed="${C.mode === 'side'}">Side<span class="cx-long"> by side</span></button><button data-cmode="swipe" aria-pressed="${C.mode === 'swipe'}">Swipe</button></div>` : ''}
      <button class="btn" id="cmpAdd" ${n >= 4 ? 'disabled title="Up to 4 maps"' : 'title="Add a map"'} aria-label="Add a map">+<span class="cx-long">&nbsp;Add map</span></button>
      <label class="cx-sync" title="Pan and zoom all maps together"><input type="checkbox" id="cmpLink" ${C.link || C.mode === 'swipe' ? 'checked' : ''} ${C.mode === 'swipe' ? 'disabled' : ''}><svg class="cx-short" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg><span class="cx-long">Move together</span></label>`;
  }
  el.innerHTML = `<header class="cx-top">
      <div class="cx-title">${titleHtml}</div>
      <div class="cx-tools">${toolsHtml}</div>
      <span class="cx-obsbtns">${obsButtons()}</span>
      <div class="cx-key" aria-label="Colour key: chance of lightning within 20 km"><span class="cx-bar">${X.BANDS.map(b => `<i style="background:${b.fill}"></i>`).join('')}</span><span class="cx-ticks"><span>5%</span><span>50%</span><span>90%</span></span></div>
      <span class="cx-zoom" role="group" aria-label="Zoom all maps"><button class="btn icon sm" id="cxZoomOut" aria-label="Zoom out" title="Zoom out">−</button><button class="btn icon sm" id="cxZoomIn" aria-label="Zoom in" title="Zoom in">+</button></span>
      <button class="btn primary" id="cmpClose" title="${verification ? 'Back to verification' : 'Back to the forecast map'} (Esc)">Done</button>
    </header>
    <div class="cx-grid" data-n="${n}" data-mode="${C.mode}">${C.panes.map((_, i) => `<section class="cx-pane" data-i="${i}" ${hazards ? `data-hazard="${esc(HAZARD_PANELS[i].key)}" ` : ''}aria-label="${hazards ? esc(`${HAZARD_PANELS[i].title} hazard map`) : verification ? (i === 0 ? 'Forecast map' : 'Observed lightning map') : 'Map ' + (i + 1)}"><div class="cx-map" id="cmpMap${i}"></div>${paneHead(i)}</section>`).join('')}
      ${C.mode === 'swipe' ? `<div class="cx-divider" id="cxDiv" role="slider" tabindex="0" aria-label="${verification ? 'Swipe between forecast and observed lightning' : 'Swipe between map 1 and map 2'}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(C.split * 100)}"><span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6-6 6 6 6M15 6l6 6-6 6"/></svg></span></div>` : ''}
    </div>
    <div id="cxObsHost"></div>
    ${verification ? `<div class="cx-reference-key" aria-label="Observed lightning map key">
      <b title="Each place: the busiest 10 minutes of lightning within 20 km. 1 strike = 5%, 10 = 30%, 30 = 50%, 100 = 70%, 300+ = 90%">Observed lightning</b>
      ${X.BANDS.filter(band => [5, 15, 30, 50, 70, 90].includes(band.min)).map(band =>
        `<span><i style="background:${band.fill}"></i>${band.min}%${band.min === 90 ? '+' : ''}</span>`).join('')}
      <span>Busiest 10 min within 20 km: 1 strike = 5%, 30 = 50%, 300+ = 90%${verification.entry.coverage < 1 ? ` · ${(verification.entry.coverage * 100).toFixed(2)}% time coverage` : ''}</span>
    </div>` : ''}
    <div class="cx-menu hidden" id="cxMenu" role="menu"></div>`;
  discardCompareMaps();
  const bounds = C.view || X.map.getBounds();
  C.panes.forEach((id, i) => {
    const m = new mapboxgl.Map({ container: `cmpMap${i}`, style: X.styleUrl(), bounds, fitBoundsOptions: { padding: 10 }, attributionControl: false, logoPosition: 'bottom-left', projection: 'mercator', dragRotate: false, pitchWithRotate: false });
    m.touchZoomRotate.disableRotation();
    let moved = false; m.once('dragstart', () => { moved = true; }); m.once('zoomstart', (e) => { if (e.originalEvent) moved = true; });
    if ('ResizeObserver' in window) {
      const resize = new ResizeObserver(() => {
        if (C.maps[i] !== m) return;
        m.resize();
        if (!moved && i === 0 && C.view) {
          C.syncing = true;
          m.fitBounds(C.view, { padding: 10, duration: 0 });
          C.syncing = false;
        }
        // Swipe needs both maps on exactly the same view (they were left on their own after a resize, so the
        // right half showed somewhere else, often blank sea); linked and verification maps follow map 1 too.
        if (C.mode === 'swipe' || C.link || verification) syncToFirst();
      });
      resize.observe(m.getContainer());
      m.once('remove', () => resize.disconnect());
    }
    if (i === C.panes.length - 1) m.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right');
    m.on('style.load', () => { addPaneLayers(m, !hazards && i === 1 ? verification?.reference : null); loadPane(i).then(() => { if (C.maps[i] === m) applyObs(i); }); });
    m.on('moveend', () => { if (CO.radar) paintPane(i); });
    m.on('move', () => { if (C.syncing) return; if (i === 0 || verification || C.link || C.mode === 'swipe') C.view = m.getBounds(); if (!verification && !C.link && C.mode !== 'swipe') return; C.syncing = true; C.maps.forEach(o => { if (o !== m) o.jumpTo({ center: m.getCenter(), zoom: m.getZoom() }); }); C.syncing = false; });
    m.on('mousemove', (e) => paneProbe(i, e.lngLat));
    m.on('click', (e) => paneProbe(i, e.lngLat));
    m.on('mouseout', () => clearProbe());
    const dot = document.createElement('div'); dot.className = 'cx-cursor'; C.marks.push(new mapboxgl.Marker({ element: dot }));
    C.maps.push(m);
  });
  if (C.mode === 'swipe') wireSwipe();
  C.maps.slice(1).forEach(o => o.once('load', () => { if (C.mode === 'swipe' || C.link || verification) syncToFirst(); }));
  wireObs();
  el.querySelectorAll('[data-pick]').forEach(b => b.onclick = (e) => { e.stopPropagation(); openMenu(+b.dataset.pick, b); });
  el.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { C.panes.splice(+b.dataset.rm, 1); drawCompare(); });
  el.querySelectorAll('[data-cday]').forEach(b => b.onclick = () => { C.day = +b.dataset.cday;
    C.panes = C.panes.map(id => { const r = findRun(id); if (!r || (r.type !== 'automated' && r.type !== 'ai')) return id; const list = X.runsFor(runDay(r) ?? C.day, r.type), back = list.length - 1 - list.findIndex(x => x.id === id), t = X.runsFor(C.day, r.type); return t[Math.max(0, t.length - 1 - back)]?.id || id; });
    drawCompare(); });
  el.querySelectorAll('[data-cmode]').forEach(b => b.onclick = () => {
    C.mode = b.dataset.cmode;
    if (C.verification) { try { localStorage.setItem('hocoVerMode', C.mode); } catch (e) { /* storage off */ } }
    drawCompare();
  });
  if ($('cmpAdd')) $('cmpAdd').onclick = (e) => { e.stopPropagation(); if (C.panes.length >= 4) return; openMenu(C.panes.length, $('cmpAdd')); };
  if ($('cmpLink')) $('cmpLink').onchange = (e) => { C.link = e.target.checked; };
  if ($('cmpExportHazards')) $('cmpExportHazards').onclick = () => E()?.openExport?.({ layout: 'hazards4', run: C.hazards?.run });
  if ($('cxVerWindow')) $('cxVerWindow').oninput = (e) => setVerificationWindow(+e.target.value, true);
  if ($('cxVerPrev')) $('cxVerPrev').onclick = () => { if (C.verification?.index > 0) setVerificationWindow(C.verification.index - 1, true); };
  if ($('cxVerNext')) $('cxVerNext').onclick = () => { if (C.verification && C.verification.index < C.verification.entries.length - 1) setVerificationWindow(C.verification.index + 1, true); };
  $('cmpClose').onclick = closeCompare;
  const zoomAll = (d) => { const lead = C.maps[0]; if (!lead) return; if (C.mode === 'swipe' || C.link || verification) lead.easeTo({ zoom: lead.getZoom() + d, duration: 250 }); else C.maps.forEach(o => o.easeTo({ zoom: o.getZoom() + d, duration: 250 })); };
  $('cxZoomIn').onclick = () => zoomAll(1); $('cxZoomOut').onclick = () => zoomAll(-1);
  el.onclick = (e) => { if (!e.target.closest('#cxMenu,[data-pick],#cmpAdd')) $('cxMenu')?.classList.add('hidden'); };
}
function syncToFirst() {
  const lead = C.maps[0]; if (!lead) return;
  C.syncing = true;
  C.maps.slice(1).forEach(o => o.jumpTo({ center: lead.getCenter(), zoom: lead.getZoom() }));
  C.syncing = false;
}
function wireSwipe() {
  const grid = document.querySelector('.cx-grid'), top = grid.querySelector('.cx-pane[data-i="1"]'), div = $('cxDiv');
  const apply = () => { const w = grid.clientWidth, x = Math.round(C.split * w); top.style.clipPath = `inset(0 0 0 ${x}px)`; div.style.left = x + 'px'; div.setAttribute('aria-valuenow', Math.round(C.split * 100)); };
  apply();
  if ('ResizeObserver' in window) {
    C.swipeResize = new ResizeObserver(apply);
    C.swipeResize.observe(grid);
  }
  div.onpointerdown = (e) => { e.preventDefault(); div.setPointerCapture(e.pointerId); div.classList.add('drag');
    const move = (ev) => { const r = grid.getBoundingClientRect(); C.split = Math.min(0.97, Math.max(0.03, (ev.clientX - r.left) / r.width)); apply(); };
    div.onpointermove = move; div.onpointerup = div.onpointercancel = () => { div.onpointermove = null; div.classList.remove('drag'); }; };
  div.onkeydown = (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { C.split = Math.min(0.97, Math.max(0.03, C.split + (e.key === 'ArrowLeft' ? -0.05 : 0.05))); apply(); e.preventDefault(); } };
}
function openMenu(i, btn) {
  const menu = $('cxMenu'), cur = C.panes[i], r0 = findRun(cur);
  let day = runDay(r0) ?? C.day;
  let product = ['automated','ai','timing','outlook'].includes(r0?.type) ? r0.type : X.S.timing ? 'timing' : 'automated';
  const productList = manualRegion(X.S.region) ? ['outlook', 'automated', 'ai', 'timing'] : ['automated', 'ai', 'timing'];
  let menuRequest = 0;
  const row = (r, label) => {
    const c = X.created(r), pk = X.S.peaks?.[r.id], mc = isOutlook(r) ? MANUAL_CATS[r.manual.maxRank] : null;
    return `<button class="cx-row" role="menuitemradio" data-run="${esc(r.id)}" aria-checked="${r.id === cur}"><b>${c ? X.hhmm(c) : '–'}</b><span>${esc(mc ? `v${r.manual.version}${label === 'Latest' ? ' · latest' : ''}` : label || (c ? X.dayDate(c) : ''))}</span><em>${mc ? mc.short : pk != null ? (pk >= 5 ? Math.round(pk) + '%' : '<5%') : ''}</em></button>`;
  };
  const draw = () => {
    const token = ++menuRequest;
    const hourly = product === 'timing';
    const source = hourly ? X.runsFor(day,'automated').filter(hasHourcast).slice().reverse() : [];
    const candidates = hourly ? [] : X.runsFor(day,product).slice().reverse();
    const localWindows = hourly ? [...C.hourcast.values()].filter(r => runDay(r) === day || r.id === cur) : [];
    const saved = !hourly && product !== 'outlook' ? ensembles() : [];
    menu.innerHTML = `<div class="cx-mhead"><b>${i < C.panes.length ? `Map ${i + 1}` : 'Add a map'}</b><div class="seg" role="group" aria-label="Forecast day">${[0,1,2].map(d => `<button data-mday="${d}" aria-pressed="${d === day}">Day ${d}</button>`).join('')}</div></div>
      <div class="cx-mbody">
        <div class="product-choices" role="group" aria-label="Forecast product">${productButtons('cx-product', product, productList)}</div>
        ${source.length ? `<div class="cx-window-pick"><label class="field"><span class="kicker">Hourcast run</span><select data-hourcast-run>${source.map((r,n) => `<option value="${n}" ${r.id === r0?.sourceRunId ? 'selected' : ''}>${esc(X.hhmm(X.created(r)) + ' · ' + X.dayDate(X.created(r)))}</option>`).join('')}</select></label><div data-hourcast-window role="status"></div></div>` : ''}
        ${localWindows.length ? `<div class="cx-grp"><span class="kicker">Open Hourcast windows</span>${localWindows.map(r => row(r, r.windowValidity)).join('')}</div>` : ''}
        ${candidates.map((r,n) => row(r,n === 0 ? 'Latest' : X.dayDate(X.created(r)))).join('')}
        ${!source.length && !localWindows.length && !candidates.length ? '<small class="muted">No forecasts for this selection.</small>' : ''}
        ${saved.length ? `<div class="cx-grp"><span class="kicker">Ensembles</span>${saved.map(r => row(r,r.ensembleName || r.name || 'Ensemble')).join('')}</div>` : ''}
      </div>
      <button class="cx-more" id="cxMore">Browse forecast archive…</button>`;
    menu.querySelectorAll('[data-mday]').forEach(b => b.onclick = e => { e.stopPropagation(); day = +b.dataset.mday; draw(); });
    menu.querySelectorAll('[data-cx-product]').forEach(b => b.onclick = e => { e.stopPropagation(); product = b.dataset.cxProduct; draw(); });
    menu.querySelectorAll('[data-run]').forEach(b => b.onclick = () => { menu.classList.add('hidden'); setPane(i,b.dataset.run); });
    $('cxMore').onclick = () => { menu.classList.add('hidden'); C.pickInto = i; X.openTools('runs','all',product); };
    const select = menu.querySelector('[data-hourcast-run]'), panel = menu.querySelector('[data-hourcast-window]');
    if (select) {
      let request = 0;
      const update = async () => {
        const current = ++request;
        panel.textContent = 'Loading windows…';
        try {
          const windows = await X.hourcastWindows(source[+select.value]);
          if (token !== menuRequest || current !== request || !panel.isConnected) return;
          if (!windows.length) { panel.textContent = 'No saved windows.'; return; }
          panel.innerHTML = `<label class="field"><span class="kicker">Valid window</span><select>${windows.map((r,n) => `<option value="${n}" ${r.id === cur ? 'selected' : ''}>${esc(r.windowValidity)}</option>`).join('')}</select></label><button class="btn sm primary">Use window</button>`;
          panel.querySelector('button').onclick = () => {
            const run = windows[+panel.querySelector('select').value];
            C.hourcast.set(run.id, run);
            menu.classList.add('hidden');
            setPane(i,run.id);
          };
        } catch {
          if (token === menuRequest && current === request) panel.textContent = 'Could not load the windows.';
        }
      };
      select.onchange = update;
      update();
    }
  };
  draw();
  const r = btn.getBoundingClientRect(), w = Math.min(360,innerWidth-16), y = r.bottom + 6;
  Object.assign(menu.style, { left: Math.max(8,Math.min(r.left,innerWidth-w-8))+'px', top:y+'px', width:w+'px', maxHeight:(innerHeight-y-8)+'px' });
  menu.classList.remove('hidden');
}
function setPane(i, id) { if (i >= C.panes.length) C.panes.push(id); else C.panes[i] = id; drawCompare(); }
function discardCompareMaps() {
  CO.states.forEach(radar => radar.tok++);
  CO.states = [];
  C.maps.forEach(m => m && m.remove());
  C.maps = []; C.marks = [];
  paneGeo.length = paneStat.length = paneSev.length = 0;
}
export function closeCompare() {
  const verification = C.verification;
  C.verification = null;
  C.hazards = null;
  C.pickInto = null;
  stopObs();
  C.swipeResize?.disconnect();
  discardCompareMaps();
  const el = $('compare');
  el.classList.remove('cx-verifying', 'cx-hazards');
  el.classList.add('hidden'); el.innerHTML = '';
  document.body.classList.remove('comparing');
  X.map.resize();
  verification?.restore();
}
export function loadTo(run) {
  extra.set(run.id, run);
  if (C.pickInto != null) { const i = C.pickInto; C.pickInto = null; X.closeTools(); setPane(Math.min(i, C.panes.length), run.id); return; }
  const c = X.created(run), slots = [0, 1, 2, 3].map(i => ({ i, r: C.panes[i] ? findRun(C.panes[i]) : null })).filter(s => s.i <= C.panes.length);
  let pick = slots.find(s => !s.r)?.i ?? 1;
  const d = dialog(`<div class="rowbetween"><h2>Load run</h2><button class="btn icon" data-x aria-label="Close">✕</button></div>
    <div class="note slim"><span class="cx-tag ${typeCls(run)}">${typeLabel(run)}</span><span>${esc(run.region || '')} · issued ${c ? `${X.dayDate(c)} ${X.hhmm(c)}` : ''}</span></div>
    <span class="kicker">Put it on which map?</span>
    <div class="alist">${slots.map(s => `<button class="arow" data-slot="${s.i}" aria-pressed="${s.i === pick}"><span><b>${s.r ? `Map ${s.i + 1}` : 'New map'}</b><small>${s.r ? `Now: ${typeLabel(s.r)} · ${X.hhmm(X.created(s.r))}` : 'Add it as another map'}</small></span></button>`).join('')}</div>
    <div class="chips" style="justify-content:flex-end"><button class="btn" data-x>Cancel</button><button class="btn primary" id="ltGo"></button></div>`, 'Load run');
  const lbl = () => { const s = slots.find(x => x.i === pick); $('ltGo').textContent = s?.r ? `Replace map ${pick + 1}` : 'Add as a new map'; }; lbl();
  d.querySelectorAll('[data-slot]').forEach(b => b.onclick = () => { pick = +b.dataset.slot; d.querySelectorAll('[data-slot]').forEach(x => x.setAttribute('aria-pressed', x === b)); lbl(); });
  $('ltGo').onclick = () => { d.classList.add('hidden'); X.closeTools(); setPane(Math.min(pick, C.panes.length), run.id); };
}
function addPaneLayers(m, reference) {
  if (m.getSource('hoco')) return;
  const label = m.getStyle().layers.find(l => l.type === 'symbol' && l.layout && l.layout['text-field'])?.id;
  m.addSource('hoco', { type: 'geojson', data: { type: 'FeatureCollection', features: [] },
    ...(reference ? { tolerance: 0 } : {}) });
  const fill = reference ? X.colorExpr() : X.fillColor();
  m.addLayer({ id: 'hoco-fill', type: 'fill', source: 'hoco', filter: ['==', ['get', 'feature_type'], 'polygon'], paint: { 'fill-color': fill, 'fill-opacity': 0.7, 'fill-antialias': !reference } }, label);
  m.addLayer({ id: reference ? 'hoco-hindcast-contours' : 'hoco-line', type: 'line', source: 'hoco',
    filter: ['==', ['get', 'feature_type'], reference ? 'contour' : 'polygon'],
    paint: { 'line-color': 'rgba(16,34,56,0.45)', 'line-width': 0.6 } }, label);
  if (!reference) m.addLayer({ id: 'manual-severe', type: 'line', source: 'hoco', filter: ['==', ['get', 'feature_type'], 'manual_severe'],
    paint: { 'line-color': '#111111', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2, 8, 3.2] } }, label);
  try { m.addSource('cx-ref', { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' });
    m.addLayer({ id: 'cx-coast', type: 'line', source: 'cx-ref', 'source-layer': 'water', paint: { 'line-color': 'rgba(15,27,45,0.55)', 'line-width': 0.7 } }, label);
    m.addLayer({ id: 'cx-borders', type: 'line', source: 'cx-ref', 'source-layer': 'admin', filter: ['all', ['<=', ['get', 'admin_level'], 1], ['==', ['get', 'maritime'], 'false']], paint: { 'line-color': 'rgba(15,27,45,0.5)', 'line-width': 0.8, 'line-dasharray': [2, 1] } }, label); } catch (e) { /* outlines are optional */ }
}
const paneGeo = [], paneStat = [], paneSev = [];
function formatHazardPeak(key, val) {
  if (val == null || !Number.isFinite(Number(val))) return '';
  if (key === 'tornado') return `Peak STP ${Number(val).toFixed(1)}`;
  if (key === 'hail') return `Peak SCP ${Number(val).toFixed(1)}`;
  if (key === 'wind') return `Peak gust ${Math.round(Number(val))} mph`;
  if (key === 'rain') return `Peak score ${Number(val).toFixed(2)}`;
  return '';
}
function formatHazardMetric(key, s) {
  if (!s) return '';
  if (key === 'tornado' && s.stp != null) return `STP ${Number(s.stp).toFixed(1)}`;
  if (key === 'hail' && s.scp != null) return `SCP ${Number(s.scp).toFixed(1)}`;
  if (key === 'wind' && s.gustMph > 0) return `Gust ${Math.round(Number(s.gustMph))} mph`;
  if (key === 'rain' && s.score != null) return `Score ${Number(s.score).toFixed(2)}`;
  return '';
}
async function loadPane(i) {
  const hz = C.hazards;
  if (hz) {
    const m = C.maps[i]; if (!m) return;
    try {
      if (!hz.dataPromise) {
        const r = hz.run;
        const curId = (X.S.custom || X.S.current)?.id;
        const geoP = (curId === r.id && X.S.geo) ? Promise.resolve(X.S.geo) : X.fetchGeo(r);
        const cachedSev = (curId === r.id && X.getSeverityGeo?.()) || null;
        const sevP = cachedSev ? Promise.resolve(cachedSev) : (X.fetchSeverityGeo?.(r) || Promise.resolve(null));
        hz.dataPromise = Promise.all([geoP, sevP]);
      }
      const [g, sevGeo] = await hz.dataPromise;
      if (C.maps[i] !== m || C.hazards !== hz) return;
      hz.geo = g;
      hz.sevGeo = sevGeo;
      const hp = HAZARD_PANELS[i];
      const hzGeo = hazardSeverityGeo(sevGeo, hp.key);
      hz.panelGeos[i] = hzGeo;
      if (!m.getSource('hoco')) addPaneLayers(m, null);
      m.getSource('hoco').setData(g);
      m.setPaintProperty('hoco-fill', 'fill-opacity', Math.min(1, (g?.properties?.hoco_layout === 'bands_v2' ? 0.7 : 0.32) * getSettings().opacity));
      syncSeverityLayers(m, hzGeo, true);
      paneGeo[i] = g;
      paneStat[i] = X.peakOf(g);
      const maxLevel = Number(hzGeo.properties?.maxLevel || 0);
      paneSev[i] = { maxLevel, peakMetric: hzGeo.properties?.peakMetric ?? null, hazard: hp.key };
      const lvlEl = $(`cxHzLvl${i}`);
      if (lvlEl) {
        lvlEl.innerHTML = maxLevel >= 1
          ? `<span class="sev-badge l${maxLevel}">Level ${maxLevel}</span>`
          : `<span class="cx-hz-none">No threat</span>`;
      }
      renderStat(i);
    } catch (e) { const s = $(`cxStat${i}`); if (C.maps[i] === m && s) s.textContent = 'Could not load this map'; }
    return;
  }
  const verification = C.verification;
  const m = C.maps[i], run = verification?.entry.run || findRun(C.panes[i]); if (!m || !run) return;
  try {
    const observed = !!verification && i === 1;
    const g = verification ? (observed ? verification.reference.geo : verification.entry.geo) : await X.fetchGeo(run);
    if (C.maps[i] !== m) return;
    paneGeo[i] = g;
    if (!m.getSource('hoco')) addPaneLayers(m, observed ? verification.reference : null);
    m.getSource('hoco').setData(g);
    const sevGeo = !observed && X.runMaxSeverity?.(run) >= 1 ? await X.fetchSeverityGeo?.(run) : null;
    syncSeverityLayers(m, sevGeo, !!(X.severityOn ? X.severityOn() : true));
    paneSev[i] = run?.severity || null;
    if (!observed) {
      m.setPaintProperty('hoco-fill', 'fill-opacity', Math.min(1, (g?.properties?.manual_outlook ? 0.5 : g?.properties?.hoco_layout === 'bands_v2' ? 0.7 : 0.32) * getSettings().opacity));
      paneStat[i] = X.peakOf(g);
    }
    C.panes.forEach((_, j) => renderStat(j));
  } catch (e) { const s = $(`cxStat${i}`); if (C.maps[i] === m && s) s.textContent = 'Could not load this map'; }
}
const pctTxt = (v) => v >= 5 ? Math.round(v) + '%' : '<5%';
function delta(a, b) { if (a == null || b == null) return ''; const d = Math.round(Math.max(a, 0)) - Math.round(Math.max(b, 0)); return `<span class="cx-d ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d === 0 ? '±0' : (d > 0 ? '+' : '−') + Math.abs(d)} vs map 1</span>`; }
function renderStat(i, here) {
  const el = $(`cxStat${i}`), pk = paneStat[i]; if (!el) return;
  if (C.hazards) {
    const hp = HAZARD_PANELS[i], ps = paneSev[i] || {};
    el.classList.toggle('here', !!here);
    if (here) {
      const hv = here.v[i];
      const rTxt = hv?.risk == null ? '–' : pctTxt(hv.risk);
      const s = hv?.sev;
      const diag = s ? formatHazardMetric(hp.key, s) : '';
      const sBadge = s ? `<span class="sev-badge l${s.level}">Level ${s.level}</span>` : '<span class="cx-hz-none">No threat here</span>';
      el.innerHTML = `<b>${rTxt}</b><span>tstorm</span>${sBadge}${diag ? `<small>${esc(diag)}</small>` : ''}`;
      return;
    }
    if (!pk && !paneSev[i]) return;
    const mx = Number(ps.maxLevel || 0);
    const metricStr = formatHazardPeak(hp.key, ps.peakMetric);
    const peakRisk = pk ? pctTxt(pk.risk) : '–';
    el.innerHTML = mx >= 1
      ? `<span class="sev-badge l${mx}">Max L${mx}</span><span>Tstorm peak ${peakRisk}</span>${metricStr ? `<small>${esc(metricStr)}</small>` : ''}`
      : `<span class="cx-hz-none">No ${esc(hp.short.toLowerCase())} threat</span><span>Tstorm peak ${peakRisk}</span>`;
    return;
  }
  const verification = C.verification;
  if (verification) {
    el.classList.toggle('here', !!here);
    if (i === 1) {
      const hindcast = here?.v[i];
      if (!here) el.innerHTML = `<small>${esc(verification.entry.label)}</small>`;
      else if (hindcast === null) el.innerHTML = '<b>Unverified</b>';
      else el.innerHTML = `<b>${pctTxt(hindcast)}</b><span>observed</span>`;
    } else if (isOutlook(verification.entry.run)) {
      const c = MANUAL_CATS[catOf(here && here.v[i] !== null ? here.v[i] : pk?.risk ?? 0)];
      el.innerHTML = here ? `<b>${c ? c.short : 'NONE'}</b><span>${c ? c.title : 'outside the outlook'} here</span>` : `<b>${c ? c.short : '–'}</b><span>top category</span><small>${esc(verification.entry.label)}</small>`;
    } else if (here && here.v[i] !== null) {
      el.innerHTML = `<b>${pctTxt(here.v[i])}</b><span>here</span>`;
    } else if (pk) {
      el.innerHTML = `<b>${pctTxt(pk.risk)}</b><span>forecast peak</span><small>${esc(verification.entry.label)}</small>`;
    }
    el.hidden = !el.textContent;
    return;
  }
  if (!pk) return;
  const run = findRun(C.panes[i]), s = run && X.startOf(run), e = run && X.endOf(run);
  if (isOutlook(run)) {   // categories: no percentages and no percentage-point differences
    const c = MANUAL_CATS[catOf(here ? here.v[i] : pk.risk)], sev = paneGeo[i]?.features?.some(f => f.properties?.feature_type === 'manual_severe');
    el.classList.toggle('here', !!here);
    el.innerHTML = here ? `<b>${c ? c.short : 'NONE'}</b><span>${c ? c.title : 'outside the outlook'} here</span>`
      : `<b>${c ? c.short : '–'}</b><span>${c ? `${c.title} · top category` : 'no area'}</span>${sev ? '<span class="sev-pill l2">SEVERE</span>' : ''}<small>v${run.manual.version}${run.manual.forecaster ? ` · ${esc(run.manual.forecaster)}` : ''} · ${s ? `${X.dayName(s)} ${X.hhmm(s)} – ${X.dayName(e)} ${X.hhmm(e)}` : ''}</small>`;
    return;
  }
  const noDelta = isOutlook(findRun(C.panes[0]));
  if (here) { el.innerHTML = `<b>${pctTxt(here.v[i])}</b><span>here</span>${i > 0 && !noDelta ? delta(here.v[i], here.v[0]) : ''}`; el.classList.add('here'); return; }
  el.classList.remove('here');
  const sev = paneSev[i];
  const sevTag = sev && sev.maxLevel >= 1 ? `<span class="sev-pill l${sev.maxLevel}">L${sev.maxLevel}</span>` : '';
  el.innerHTML = `<b>${pctTxt(pk.risk)}</b><span>peak${pk.lat != null && pk.risk >= 5 ? ` near ${esc(X.nearestPlace(pk.lat, pk.lon))}` : ''}</span>${sevTag}${i > 0 && !noDelta ? delta(pk.risk, paneStat[0]?.risk) : ''}<small>${run?.windowValidity ? esc(run.windowValidity) : s ? `${X.dayName(s)} ${X.hhmm(s)} – ${X.dayName(e)} ${X.hhmm(e)}` : ''}</small>`;
}
function paneProbe(i, ll) {
  if (C.hazards) {
    const risk = C.hazards.geo ? X.riskAt(C.hazards.geo, ll.lng, ll.lat) : null;
    const v = C.panes.map((_, j) => ({
      risk,
      sev: C.hazards.panelGeos[j] ? severityAt(C.hazards.panelGeos[j], ll.lng, ll.lat) : null,
    }));
    C.marks.forEach((mk, j) => { if (j === i || !C.maps[j]) mk.remove(); else mk.setLngLat(ll).addTo(C.maps[j]); });
    C.panes.forEach((_, j) => renderStat(j, { v }));
    return;
  }
  const v = C.panes.map((_, j) => C.verification && j === 1 ? C.verification.reference.valueAt(ll.lng, ll.lat) :
    paneGeo[j] ? X.riskAt(paneGeo[j], ll.lng, ll.lat) : null);
  C.marks.forEach((mk, j) => { if (j === i || !C.maps[j]) mk.remove(); else mk.setLngLat(ll).addTo(C.maps[j]); });
  C.panes.forEach((_, j) => renderStat(j, { v }));
}
function clearProbe() { C.marks.forEach(mk => mk.remove()); C.panes.forEach((_, j) => renderStat(j)); }

// ------------------------------------------------------------------ accuracy page
const f2 = (v, d = 2) => Number.isFinite(+v) ? (+v).toFixed(d) : '–';
function binStats(day) {
  const F = day?.reliabilityForecast, O = day?.reliabilityObserved, N = day?.reliabilityCount; if (!Array.isArray(F) || !Array.isArray(N)) return null;
  let pos = 0, n = 0, posHi = 0, nHi = 0, bs = 0; const bins = [];
  F.forEach((f, i) => { const o = O[i] || 0, c = N[i] || 0; if (!c) return; const lo = i / F.length; pos += o * c; n += c; bs += c * (o * (1 - f) ** 2 + (1 - o) * f ** 2); bins.push({ f, o, c, lo }); if (lo >= 0.1 - 1e-9) { posHi += o * c; nHi += c; } });
  if (!n) return null; const ob = pos / n, clim = ob * (1 - ob);
  return { pod: pos ? posHi / pos : null, far: nHi ? 1 - posHi / nHi : null, bss: clim ? 1 - (bs / n) / clim : null, bins };
}
function relChart(f, o, n, { perfect = true, detailed = false } = {}) {
  if (!Array.isArray(f) || !f.length) return '';
  const W = 320, H = 210, P = 34, x = (v) => P + v * (W - P - 10), y = (v) => H - P - v * (H - P - 10);
  const pts = f.map((v, i) => [v, o[i], n?.[i] || 0]).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[2] !== 0);
  return `<svg viewBox="0 0 ${W} ${H}" class="relchart" role="img" aria-label="Forecast chance against how often lightning happened">
    ${perfect ? `<line x1="${x(0)}" y1="${y(0)}" x2="${x(1)}" y2="${y(1)}" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="4 4"/>` : ''}
    <line x1="${x(0)}" y1="${y(0)}" x2="${x(1)}" y2="${y(0)}" stroke="currentColor" stroke-opacity=".4"/><line x1="${x(0)}" y1="${y(0)}" x2="${x(0)}" y2="${y(1)}" stroke="currentColor" stroke-opacity=".4"/>
    ${[0, 0.5, 1].map(t => `<text x="${x(t)}" y="${H - 16}" font-size="10" text-anchor="middle" fill="currentColor" opacity=".6">${t * 100}%</text><text x="${P - 6}" y="${y(t) + 3}" font-size="10" text-anchor="end" fill="currentColor" opacity=".6">${t * 100}%</text>`).join('')}
    <polyline fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" points="${pts.map(p => `${x(p[0])},${y(p[1])}`).join(' ')}"/>
    ${pts.map(p => `<circle cx="${x(p[0])}" cy="${y(p[1])}" r="3.5" fill="var(--accent)">${detailed ? `<title>${Math.round(p[0] * 100)}% forecast · ${Math.round(p[1] * 100)}% observed · ${p[2].toLocaleString()} samples</title>` : ''}</circle>`).join('')}
    <text x="${(W + P) / 2}" y="${H - 2}" font-size="10" text-anchor="middle" fill="currentColor" opacity=".7">${detailed ? 'Forecast chance' : 'HOCO said'}</text>
    ${detailed ? `<text x="8" y="${H / 2}" transform="rotate(-90 8 ${H / 2})" font-size="9" text-anchor="middle" fill="currentColor" opacity=".7">Observed lightning</text>` : ''}</svg>`;
}

async function openRunVerification() {
  const run = X.S.nowcast ? X.nowcast?.exportRun?.() : (X.S.custom || X.S.current);
  if (!run) { X.toast('Select a forecast to verify.'); return; }
  const opener = document.activeElement;
  const region = X.REGIONS.find(r => r.id === run.region) || (run.region === 'GB' ? { west: -11, east: 2.5, south: 49.5, north: 61 } : null) || (run.region === 'UK'
    ? { west: -11, east: 3, south: 49, north: 61 }
    : X.REGIONS.find(r => r.id === X.S.region));
  const isNowcast = run.type === 'nowcast';
  const windows = run.type === 'timing' ? X.hourcastRuns().filter(w => w.sourceRunId === run.sourceRunId) : [];
  const hasMultiScope = windows.length > 1 || (isNowcast && (run.frameDurMin || 60) < 180);
  const displayTime = (date) => date ? `${X.dayDate(date)}, ${X.hhmm(date)}` : '–';
  const period = run.windowValidity || `${displayTime(X.startOf(run))} – ${displayTime(X.endOf(run))}`;
  const d = dialog(`<div class="rowbetween"><h2>Forecast verification</h2><button class="btn icon" data-x aria-label="Close verification">✕</button></div>
    <p class="lead">${esc(isNowcast ? 'Nowcast (beta)' : typeLabel(run))} · ${esc(run.region || X.S.region)} · Issued ${esc(displayTime(X.created(run)))}</p>
    ${hasMultiScope ? `<label class="field"><span class="kicker">Verify</span><select id="verScope"><option value="selected">${isNowcast ? 'Selected frame' : 'Selected window'}</option><option value="all">${isNowcast ? 'Whole 3-hour Nowcast' : 'Whole Hourcast run'}</option></select></label>` : ''}
    <p class="lead" id="verPeriod">${esc(period)}</p>
    <div id="verResults" class="accbody" aria-live="polite"></div>`, 'Forecast verification', true);
  const body = $('verResults'), scope = $('verScope');
  let pending, closed = false;
  function close() {
    closed = true;
    pending?.abort();
    d.classList.add('hidden');
    opener?.focus();
  }
  d.querySelector('[data-x]').onclick = close;
  d.querySelector('[data-x]').focus();

  async function load() {
    pending?.abort();
    pending = new AbortController();
    const controller = pending, { signal } = controller;
    const all = scope?.value === 'all';
    let maps = all ? windows : [run];
    if (isNowcast && !all && !run.geo) {
      if (X.S.geo?.features?.length) {
        maps = [{ ...run, geo: X.S.geo }];
      } else if (X.nowcast?.exportFrames) {
        const frames = await X.nowcast.exportFrames(1);
        const hit = frames.find(f => f.step === run.step) || frames[0];
        if (hit?.geo) maps = [{ ...run, geo: hit.geo }];
      }
    }
    if (all && isNowcast && X.nowcast?.exportFrames) {
      const durMin = run.frameDurMin || 60;
      const stepBy = Math.max(3, Math.round(durMin / 5));
      const frames = await X.nowcast.exportFrames(stepBy);
      const at = (ms) => ({ toDate: () => new Date(ms), toMillis: () => ms });
      maps = frames.map((f, idx) => ({
        id: `${run.id}-f${idx}`, type: 'nowcast', region: run.region,
        validFrom: at(f.a), validTo: at(f.b), createdAt: run.createdAt,
        windowValidity: `${X.hhmm(new Date(f.a))}–${X.hhmm(new Date(f.b))} (+${f.offsetMin}m)`,
        geo: f.geo,
      }));
    }
    const start = X.startOf(maps[0])?.getTime();
    let end = X.endOf(maps.at(-1))?.getTime();
    // Automated full-period forecasts publish their end as the last included minute.
    if (['automated', 'ai', 'outlook'].includes(run.type) && new Date(end).getUTCMinutes() === 59) end += 60_000;
    body.textContent = 'Loading verification…';
    const status = message => { if (!closed && !signal.aborted && body.isConnected) body.textContent = message; };
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 48 * 3600_000 ||
        !Number.isFinite(region?.west)) {
      status('This forecast does not have a verifiable time period and map area.');
      return;
    }
    $('verPeriod').textContent = all ? `${displayTime(new Date(start))} – ${displayTime(new Date(end - 1))}` : period;
    if (run.weather && !String(run.weather).toLowerCase().includes('lightning')) {
      status('Verification is available for lightning forecasts.');
      return;
    }
    let timeout;
    try {
      const { OBSERVATION_DELAY, loadObservations, verifyMap, verifyOutlook, combinedVerification, observedReference } = await import('./run-verification.js?v=9');
      if (Date.now() < end + OBSERVATION_DELAY) {
        status('Verification is available after the forecast period ends and lightning observations have arrived.');
        if (X.goVerifiable && !closed) {
          const jump = document.createElement('button'); jump.className = 'btn primary'; jump.style.marginTop = '10px';
          jump.textContent = 'Verify the latest finished day instead';
          jump.onclick = () => { close(); X.goVerifiable(); };
          body.append(document.createElement('br'), jump);
        }
        return;
      }
      if (signal.aborted) return;
      timeout = setTimeout(() => {
        status('Verification took too long. Reopen this screen to try again.');
        controller.abort();
      }, all ? 65_000 : 20_000);
      const { points, coverage, intervals } = await loadObservations(start, end, signal);
      const results = [];
      // Limit concurrent map downloads when the whole Hourcast run is selected.
      for (let i = 0; i < maps.length && !signal.aborted; i += 3) {
        const batch = await Promise.all(maps.slice(i, i + 3).map(async window => {
          const geo = window.geo || await X.fetchGeo(window);
          if (signal.aborted) return null;
          const a = (window.type === 'timing' || window.type === 'nowcast') ? X.startOf(window).getTime() : start;
          const b = (window.type === 'timing' || window.type === 'nowcast') ? X.endOf(window).getTime() : end;
          const windowPoints = all ? points.filter(point => point[2] >= a && point[2] < b) : points;
          const covered = intervals.reduce((sum, [from, to]) => sum + Math.max(0, Math.min(to, b) - Math.max(from, a)), 0);
          return {
            score: verifyMap(geo, region, windowPoints),
            entry: { run: window, geo, start: a, end: b, points: windowPoints, coverage: covered / (b - a),
              label: window.windowValidity || period }
          };
        }));
        results.push(...batch);
      }
      if (closed || signal.aborted || !body.isConnected) return;
      if (isOutlook(run)) { renderOutlookVerification(body, run, verifyOutlook(results[0].entry.geo, region, points), results, region, coverage, d, observedReference); return; }
      const score = all ? combinedVerification(results.map(result => result.score)) : results[0].score;
      const entries = results.map(result => result.entry).filter(entry => entry.coverage >= 0.95);
      const pct = value => (100 * value).toFixed(1) + '%';
      const fmtBins = key => score.bins.map(bin => bin[key]);
      const chart = (perfect) => relChart(fmtBins('forecast'), fmtBins('observed'), fmtBins('count'), { perfect, detailed: true });
      const startedBeforeIssue = run.type === 'timing' && start < X.created(run)?.getTime();
      const difference = Math.round(1000 * (score.forecast - score.observed)) / 10;
      const summary = difference
        ? `On average, forecast chances were ${Math.abs(difference).toFixed(1)} percentage points ${difference > 0 ? 'higher' : 'lower'} than the observed rate.`
        : 'The mean forecast chance and observed rate were within 0.1 percentage points.';
      body.innerHTML = `<div class="ver-metrics">
        <div><small>Brier score</small><strong>${score.brier.toFixed(4)}</strong><small>0 is best</small></div>
        <div><small>Mean forecast chance</small><strong>${pct(score.forecast)}</strong></div>
        <div><small>Observed lightning rate</small><strong>${pct(score.observed)}</strong></div>
      </div>
      <p class="lead">${summary}</p>
      ${entries.length ? '<button class="btn primary" id="verMap">Compare map with observed lightning</button>' : ''}
      <div class="setgrp"><div class="rowbetween ver-chart-head"><b>Reliability chart</b><button class="btn sm" id="verPerfect" aria-pressed="true">Compare with perfect calibration</button></div>
        <div id="verChart">${chart(true)}</div>
        <div class="ver-legend"><span>● ${esc(typeLabel(run))}</span><span id="verLineKey">┄ Perfect calibration</span></div>
        <p class="lead">Points closer to the dashed line had forecast chances that better matched observed frequencies.</p>
      </div>
      <small class="muted">${score.cells.toLocaleString()} ${all ? 'location-window samples' : 'sampled locations'} · Lightning within 20 km · UKWX observations${coverage < 1 ? ` · ${(coverage * 100).toFixed(2)}% time coverage` : ''}</small>
      <small class="muted">Map-based estimate using forecast points and colour bands. Only areas with supported lightning coverage are scored.</small>
      ${startedBeforeIssue ? '<small class="muted">The first verified window was already in progress when this run was issued.</small>' : ''}`;
      $('verPerfect').onclick = (event) => {
        const show = event.currentTarget.getAttribute('aria-pressed') !== 'true';
        event.currentTarget.setAttribute('aria-pressed', show);
        $('verChart').innerHTML = chart(show);
        $('verLineKey').classList.toggle('hidden', !show);
      };
      if ($('verMap')) $('verMap').onclick = () => {
        const selected = Math.max(0, entries.findIndex(entry => entry.run.id === run.id));
        d.classList.add('hidden');
        showVerificationMap(entries, selected, region, observedReference, () => {
          d.classList.remove('hidden');
          $('verMap')?.focus();
        });
        $('cmpClose')?.focus();
      };
    } catch (error) {
      status(error instanceof Error ? error.message : 'Verification is unavailable for this forecast.');
    } finally {
      clearTimeout(timeout);
    }
  }
  if (scope) scope.onchange = load;
  await load();
}
// Manual HOCO: how much of each category's area saw lightning, and how much lightning the outlook caught.
function renderOutlookVerification(body, run, v, results, region, coverage, d, observedReference) {
  const pct = (x) => x == null ? '–' : (100 * x).toFixed(x < 0.1 ? 1 : 0) + '%';
  // Typical share of each category's area with a strike within 20 km during the outlook, from the 23 manual
  // outlooks verifiable against UKWX (Apr–Aug 2026): medians Low 9%, Slight 40%, Enhanced 66%, Moderate 91%,
  // High 97%; the edges sit halfway between neighbouring categories. This measure saturates near 100%, so it
  // cannot tell Moderate from High (that is about how severe the storms were): Moderate is never told it
  // "could have been higher".
  const TYPICAL = { 1: [0.03, 0.25], 2: [0.25, 0.55], 3: [0.55, 0.80], 4: [0.80, null], 5: [0.90, null] };
  const MIN_CELLS = 30;   // ~6,700 km²: smaller areas are too few samples to judge
  const range = ([lo, hi]) => hi == null ? `${Math.round(lo * 100)}%+` : `${Math.round(lo * 100)}–${Math.round(hi * 100)}%`;
  const rows = [1, 2, 3, 4, 5].filter(r => v.cats[r].cells).map(r => {
    const c = MANUAL_CATS[r], rate = v.cats[r].rate, [lo, hi] = TYPICAL[r];
    const verdict = v.cats[r].cells < MIN_CELLS ? '<span class="muted">area too small to judge</span>'
      : rate < lo ? 'too high' : hi == null || rate < hi ? 'about right' : 'could have been higher';
    return `<tr><th scope="row"><span class="mo-cat" style="--mo:${c.color}">${c.title}</span></th><td>${pct(rate)}</td><td>${range(TYPICAL[r])}</td><td>${verdict}</td></tr>`;
  }).join('');
  const outside = v.cats[0].cells ? v.cats[0].rate : null;
  body.innerHTML = `<div class="ver-metrics">
      <div><small>Lightning inside the outlook</small><strong>${pct(v.captured)}</strong><small>Low or higher</small></div>
      <div><small>… inside Slight or higher</small><strong>${pct(v.capturedSlight)}</strong></div>
      <div><small>Outside the outlook</small><strong>${pct(outside)}</strong><small>of that area saw lightning</small></div>
    </div>
    <p class="lead">${v.captured == null ? 'No lightning was observed in this area.' : v.captured >= 0.8 ? 'Most of the lightning fell inside the outlook.' : v.captured >= 0.5 ? 'More than half of the lightning fell inside the outlook.' : 'Much of the lightning fell outside the outlook.'}</p>
    ${rows ? `<div class="scroll"><table class="acctable"><thead><tr><th>Category</th><th>Area with lightning</th><th>Typical</th><th>Verdict</th></tr></thead><tbody>${rows}</tbody></table></div>
    <small class="muted">“Area with lightning” is the share of each category's area that had a strike within 20 km during the outlook. “Typical” is what that category usually saw in past manual outlooks (summer 2026). Moderate and High are judged only on the low side: lightning alone cannot show whether storms were severe.</small>` : ''}
    ${results.length ? '<button class="btn primary" id="verMap">Compare map with observed lightning</button>' : ''}
    <small class="muted">${v.cells.toLocaleString()} sampled locations across Great Britain · UKWX observations${coverage < 1 ? ` · ${(coverage * 100).toFixed(2)}% time coverage` : ''}</small>`;
  if ($('verMap')) $('verMap').onclick = () => {
    d.classList.add('hidden');
    showVerificationMap(results.map(r => r.entry), 0, region, observedReference, () => { d.classList.remove('hidden'); $('verMap')?.focus(); });
    $('cmpClose')?.focus();
  };
}
// Normalize both ML reliability arrays ([{ forecast, observed, weight }]) and live curve arrays into { f, o, c, lo } bins
function normRelBins(src) {
  if (!src) return [];
  if (Array.isArray(src)) {
    return src.map(p => ({
      f: Number(p.forecast),
      o: Number(p.observed),
      c: Number(p.weight ?? p.count ?? 0),
      lo: Math.min(0.9, Math.max(0, Math.floor((Number(p.forecast) || 0) * 10 + 1e-6) / 10)),
    })).filter(b => Number.isFinite(b.f) && Number.isFinite(b.o) && b.c > 0).sort((a, b) => a.f - b.f);
  }
  const F = src.reliabilityForecast, O = src.reliabilityObserved, N = src.reliabilityCount;
  if (!Array.isArray(F) || !Array.isArray(N)) return [];
  return F.map((f, i) => ({ f: Number(f), o: Number(O?.[i] || 0), c: Number(N[i] || 0), lo: i / F.length }))
    .filter(b => Number.isFinite(b.f) && Number.isFinite(b.o) && b.c > 0);
}
function statsFromBins(bins) {
  if (!bins?.length) return null;
  let pos = 0, n = 0, posHi = 0, nHi = 0, bs = 0;
  for (const b of bins) {
    pos += b.o * b.c;
    n += b.c;
    bs += b.c * (b.o * (1 - b.f) ** 2 + (1 - b.o) * b.f ** 2);
    if (b.lo >= 0.1 - 1e-9) { posHi += b.o * b.c; nHi += b.c; }
  }
  if (!n) return null;
  const ob = pos / n, clim = ob * (1 - ob);
  return { pod: pos > 0 ? posHi / pos : null, far: nHi > 0 ? 1 - posHi / nHi : null, bss: clim > 0 ? 1 - (bs / n) / clim : null, pos, n, bins };
}
function isHealthyLiveDoc(doc) {
  if (!doc) return false;
  return ['day0', 'day1', 'day2'].some(b => {
    const d = doc[b];
    if (!d) return false;
    if ((Number(d.positives) || 0) > 0) return true;
    return Number.isFinite(d.auc) && Math.abs(d.auc - 0.5) > 0.005;
  });
}
function dualRelChart(tradBins, aiBins) {
  if (!tradBins?.length && !aiBins?.length) return '<p class="muted">No calibration curve available yet.</p>';
  const W = 340, H = 216, P = 36, x = (v) => P + v * (W - P - 12), y = (v) => H - P - v * (H - P - 12);
  const poly = (bins, cls, col, titlePrefix) => {
    if (!bins?.length) return '';
    const pts = bins.map(b => `${x(b.f).toFixed(1)},${y(b.o).toFixed(1)}`).join(' ');
    const dots = bins.map(b => `<circle cx="${x(b.f).toFixed(1)}" cy="${y(b.o).toFixed(1)}" r="3.4" fill="${col}"><title>${titlePrefix}: forecast ${Math.round(b.f * 100)}% → observed ${Math.round(b.o * 100)}% (${Math.round(b.c).toLocaleString()})</title></circle>`).join('');
    return `<polyline class="${cls}" fill="none" stroke="${col}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" points="${pts}"/>${dots}`;
  };
  return `<svg viewBox="0 0 ${W} ${H}" class="relchart" role="img" aria-label="Traditional HOCO and AI HOCO forecast percentages vs observed lightning">
    <line x1="${x(0)}" y1="${y(0)}" x2="${x(1)}" y2="${y(1)}" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="4 4"/>
    <line x1="${x(0)}" y1="${y(0)}" x2="${x(1)}" y2="${y(0)}" stroke="currentColor" stroke-opacity=".4"/><line x1="${x(0)}" y1="${y(0)}" x2="${x(0)}" y2="${y(1)}" stroke="currentColor" stroke-opacity=".4"/>
    ${[0, 0.5, 1].map(t => `<text x="${x(t)}" y="${H - 17}" font-size="10" text-anchor="middle" fill="currentColor" opacity=".6">${t * 100}%</text><text x="${P - 6}" y="${y(t) + 3}" font-size="10" text-anchor="end" fill="currentColor" opacity=".6">${t * 100}%</text>`).join('')}
    ${poly(tradBins, 'rel-trad', '#4f6382', 'Traditional HOCO')}
    ${poly(aiBins, 'rel-ai', '#1f9d70', 'AI HOCO')}
    <text x="${(W + P) / 2}" y="${H - 2}" font-size="10" text-anchor="middle" fill="currentColor" opacity=".7">Forecast chance (%)</text>
    <text x="10" y="${H / 2}" transform="rotate(-90 10 ${H / 2})" font-size="9" text-anchor="middle" fill="currentColor" opacity=".7">Observed (%)</text>
  </svg>
  <div class="acc-legend">${tradBins?.length ? '<span><i class="trad"></i>Traditional HOCO</span>' : ''}${aiBins?.length ? '<span><i class="ai"></i>AI HOCO</span>' : ''}<span>┄ Perfect calibration</span></div>`;
}
function dualBandBars(tradBins, aiBins) {
  const agg = (bins, a, b) => {
    const bs = (bins || []).filter(x => x.lo >= a - 1e-9 && x.lo < b - 1e-9), c = bs.reduce((s, x) => s + x.c, 0);
    return c ? { exp: bs.reduce((s, x) => s + x.f * x.c, 0) / c, obs: bs.reduce((s, x) => s + x.o * x.c, 0) / c, c } : null;
  };
  const groups = [['Under 10%', 0, 0.1], ['10–30%', 0.1, 0.3], ['30–50%', 0.3, 0.5], ['50%+', 0.5, 1.01]].map(([l, a, b]) => {
    const t = agg(tradBins, a, b), ai = agg(aiBins, a, b), base = t || ai;
    return base ? { l, exp: base.exp, tradObs: t?.obs ?? null, aiObs: ai?.obs ?? null } : null;
  }).filter(Boolean);
  if (!groups.length) return '<p class="muted">No risk-band breakdown available yet.</p>';
  const hasAi = groups.some(g => g.aiObs != null), hasTrad = groups.some(g => g.tradObs != null);
  const max = Math.max(...groups.map(g => Math.max(g.exp, g.tradObs || 0, g.aiObs || 0)), 0.01);
  const pct = v => `${Math.round(v * 100)}%`;
  return `<div class="bars">${groups.map(g => `<div class="bar-g"><div class="bar-pair">
    <i class="exp" style="height:${g.exp / max * 100}%" title="Expected midpoint ${pct(g.exp)}"></i>
    ${g.tradObs != null ? `<i class="trad" style="height:${g.tradObs / max * 100}%" title="Traditional observed ${pct(g.tradObs)}"></i>` : ''}
    ${g.aiObs != null ? `<i class="ai" style="height:${g.aiObs / max * 100}%" title="AI HOCO observed ${pct(g.aiObs)}"></i>` : ''}
  </div><small>${g.l}</small><small class="muted">${[pct(g.exp), g.tradObs != null ? pct(g.tradObs) : null, g.aiObs != null ? pct(g.aiObs) : null].filter(Boolean).join(' / ')}</small></div>`).join('')}</div>
    <div class="bar-key"><span><i class="exp"></i>Expected</span>${hasTrad ? '<span><i class="trad"></i>Trad obs</span>' : ''}${hasAi ? '<span><i class="ai"></i>AI obs</span>' : ''}</div>`;
}
// Recent days, checked here against observed strikes: peak of that day's latest Day 0 Traditional & AI runs vs lightning in the region.
async function recentDays(nDays) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const r = X.REGIONS.find(x => x.id === X.S.region);
  const from = new Date(today); from.setDate(from.getDate() - nDays - 1);
  const to = new Date(today); to.setDate(to.getDate() + 1);
  const byId = new Map();
  for (const run of (X.S.runs || [])) {
    if (run?.id) byId.set(run.id, run);
  }
  try {
    const snap = await X.getDocs(X.query(
      X.collection(X.db, 'hoco_requests'),
      X.where('createdAt', '>=', from),
      X.where('createdAt', '<=', to),
      X.orderBy('createdAt', 'desc'),
      X.limit(1200)
    ));
    snap.forEach(x => byId.set(x.id, { id: x.id, ...x.data() }));
  } catch (e) { }

  const regionRuns = [...byId.values()]
    .filter(d => d && (d.type === 'automated' || d.type === 'ai') && d.status !== 'pending' && X.regionMatches(X.S.region, d) && (d.geojsonUrl || d.inlineGeojson || d.inlineGeojsonText))
    .sort((a, b) => (X.created(b)?.getTime() || 0) - (X.created(a)?.getTime() || 0));

  const dayPick = (runs, key, kind) => {
    const match = (d) => {
      if (d.type !== kind) return false;
      const st = X.startOf(d);
      if (!st) return false;
      const kLocal = X.dateKey(st), kUtc = st.toISOString().slice(0, 10);
      return kLocal === key || kUtc === key;
    };
    return runs.find(d => match(d) && !/-Day[12]-/i.test(d.id)) || runs.find(match) || null;
  };

  const rows = [];
  for (let k = 1; k <= nDays; k++) {
    const day = new Date(today); day.setDate(day.getDate() - k);
    const key = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
    rows.push({ day, key, tradRun: dayPick(regionRuns, key, 'automated'), aiRun: dayPick(regionRuns, key, 'ai'), tradPeak: null, aiPeak: null, lightning: null });
  }

  await Promise.all(rows.map(async (row) => {
    const tasks = [
      (async () => { if (row.tradRun) try { row.tradPeak = X.peakOf(await X.fetchGeo(row.tradRun)).risk; } catch (e) { } })(),
      (async () => { if (row.aiRun) try { row.aiPeak = X.peakOf(await X.fetchGeo(row.aiRun)).risk; } catch (e) { } })(),
      (async () => {
        try {
          const resp = await fetch(`https://ukwx.duckdns.org/lightning/archive/europe/${row.key}.json`, { cache: 'force-cache' });
          if (resp.ok) {
            const j = await resp.json();
            row.lightning = (j.points || []).filter(p => !r || (p.lon >= r.west && p.lon <= r.east && p.lat >= r.south && p.lat <= r.north)).length;
          }
        } catch (e) { }
      })(),
    ];
    await Promise.all(tasks);
  }));
  return rows;
}
function verdict(peak, n) {
  if (peak == null || n == null) return ['–', ''];
  if (n >= 5) return peak >= 50 ? ['Good', 'good'] : peak >= 15 ? ['Fair', 'fair'] : ['Missed', 'bad'];
  return peak < 30 ? ['Good', 'good'] : peak < 50 ? ['Fair', 'fair'] : ['False alarm', 'bad'];
}
export async function openAccuracy() {
  const d = dialog(`<div class="rowbetween"><h2>How accurate is HOCO?</h2><button class="btn icon" data-x aria-label="Close">✕</button></div>
    <p class="lead">Traditional HOCO and AI HOCO accuracy compared against observed lightning.</p>
    <div id="accBody" class="accbody"><div class="muted center"><span class="spin"></span> Loading performance data…</div></div>`, 'Accuracy', true);
  const body = $('accBody');
  const pct = (v) => v == null || !Number.isFinite(v) ? '–' : Math.round(v * 100) + '%';
  const fmtPeak = (v) => v == null ? '–' : v < 5 ? '<5%' : Math.round(v) + '%';
  try {
    const safeDoc = (id) => X.getDoc(X.doc(X.db, 'system_stats', id)).catch(() => null);
    const [mlSnap, aiSnap, autoLiveSnap, aiLiveSnap] = await Promise.all([
      safeDoc('hoco_ml'), safeDoc('ai_hoco'), safeDoc('accuracy_v2'), safeDoc('accuracy_ai'),
    ]);
    const ml = mlSnap?.exists?.() ? mlSnap.data() : null;
    const aiDoc = aiSnap?.exists?.() ? aiSnap.data() : null;
    const autoLive = autoLiveSnap?.exists?.() ? autoLiveSnap.data() : null;
    const aiLive = aiLiveSnap?.exists?.() ? aiLiveSnap.data() : null;

    const loadCurves = async (doc) => {
      if (!doc?.curveStoragePath) return null;
      try { return await (await fetch(await X.getDownloadURL(X.ref(X.storage, doc.curveStoragePath)), { cache: 'no-store' })).json(); }
      catch (e) { return null; }
    };
    const [autoCurves, aiCurves] = await Promise.all([
      isHealthyLiveDoc(autoLive) ? loadCurves(autoLive) : null,
      isHealthyLiveDoc(aiLive) ? loadCurves(aiLive) : null,
    ]);

    const status = aiDoc?.status || 'training';
    const checks = ml?.readiness?.checks || [], passed = checks.filter(c => c.ok).length, ready = checks.length > 0 && passed === checks.length;
    const trained = ml?.trainedAt ? (ml.trainedAt.toDate ? ml.trainedAt.toDate() : new Date(ml.trainedAt)) : null;
    const chip = status === 'published' ? `<span class="tag live">AI Live${aiDoc?.version ? ` · v${esc(aiDoc.version)}` : ''}</span>` : status === 'paused' ? '<span class="tag arch">AI Paused</span>' : '<span class="tag beta">AI Training</span>';
    const kindLabels = { context: 'Weights + weather context', weights: 'Learned weights', calibration: 'Calibrated' };

    const dayData = ['day0', 'day1', 'day2'].map((b, i) => {
      const liveEntry = (status === 'published' || status === 'paused') ? aiDoc?.model?.[b] : null;
      const candEntry = ml?.candidate?.[b] || null;
      const mlEntry = liveEntry || candEntry;
      const vt = mlEntry?.vsTraditional || null;
      const mlTradBins = normRelBins(vt?.reliabilityTraditional);
      const mlAiBins = normRelBins(vt?.reliability);
      const liveTradBins = normRelBins(autoCurves?.[b]);
      const liveAiBins = normRelBins(aiCurves?.[b]);
      const tradBins = mlTradBins.length ? mlTradBins : liveTradBins;
      const aiBins = mlAiBins.length ? mlAiBins : liveAiBins;
      const tradBinSt = statsFromBins(tradBins), aiBinSt = statsFromBins(aiBins);
      const tradBrier = vt?.traditional?.brier ?? (isHealthyLiveDoc(autoLive) ? autoLive?.[b]?.brierScore : null);
      const aiBrier = vt?.model?.brier ?? (isHealthyLiveDoc(aiLive) ? aiLive?.[b]?.brierScore : null);
      const tradAuc = vt?.traditional?.auc ?? (isHealthyLiveDoc(autoLive) ? autoLive?.[b]?.auc : null);
      const aiAuc = vt?.model?.auc ?? (isHealthyLiveDoc(aiLive) ? aiLive?.[b]?.auc : null);
      const gain = (Number.isFinite(aiBrier) && Number.isFinite(tradBrier) && tradBrier > 0) ? (1 - aiBrier / tradBrier) * 100 : null;
      return { b, i, kind: mlEntry?.kind || null, scope: mlEntry?.scope || null, tradBrier, aiBrier, gain, tradAuc, aiAuc, tradBins, aiBins, tradPod: tradBinSt?.pod ?? null, aiPod: aiBinSt?.pod ?? null, tradFar: tradBinSt?.far ?? null, aiFar: aiBinSt?.far ?? null, nEval: vt?.model?.n ?? vt?.traditional?.n ?? (isHealthyLiveDoc(autoLive) ? autoLive?.[b]?.count : null) };
    });

    const hasAnyMetrics = dayData.some(x => Number.isFinite(x.tradBrier) || Number.isFinite(x.tradAuc) || Number.isFinite(x.aiBrier) || Number.isFinite(x.aiAuc));
    const setupEffects = (
      Object.values(aiDoc?.model || {}).find(e => e?.setupEffects?.length)?.setupEffects
      || Object.values(ml?.candidate || {}).find(e => e?.setupEffects?.length)?.setupEffects
      || ml?.context?.pooled?.setupEffects
      || []
    );
    const verRuns = ml?.data?.runs ?? ml?.readiness?.featureRuns ?? null;
    const lightDays = ml?.readiness?.lightningDays ?? null;
    const liveNote = isHealthyLiveDoc(autoLive)
      ? `<p class="muted" style="margin:0;font-size:12px">Ongoing live audit: Traditional Day 0 AUC ${f2(autoLive.day0?.auc)}${isHealthyLiveDoc(aiLive) ? ` · AI HOCO Day 0 AUC ${f2(aiLive.day0?.auc)}` : ''}.</p>`
      : (X.S.role === 'developer' && autoLive ? '<p class="muted" style="margin:0;font-size:12px">Note: Legacy live recalculator reported 0 matched lightning cells, so verified ML evaluation metrics are shown above.</p>' : '');

    const dayName = (x) => `Day ${x.i}`;
    const renderDayPerf = (idx) => {
      const x = dayData[idx];
      const deltaBadge = (g) => Number.isFinite(g) ? `<span class="acc-delta ${g >= 0 ? 'good' : 'bad'}">${g >= 0 ? '+' : '−'}${Math.abs(g).toFixed(1)}% vs Trad</span>` : '';
      const aucDiff = Number.isFinite(x.aiAuc) && Number.isFinite(x.tradAuc) ? x.aiAuc - x.tradAuc : null;
      return `
        <div class="acc-grid">
          <div class="acc-card"><span class="kicker">Forecast error · Brier (${dayName(x)})</span>
            <div class="acc-pair">${Number.isFinite(x.aiBrier) ? `<div><small>AI HOCO</small><b class="${Number.isFinite(x.tradBrier) && x.aiBrier <= x.tradBrier ? 'good' : ''}">${f2(x.aiBrier, 4)}</b></div>` : ''}
              <div><small>Traditional</small><b>${f2(x.tradBrier, 4)}</b></div></div>
            ${deltaBadge(x.gain)}<small>Lower is better · 0 is perfect</small></div>
          <div class="acc-card"><span class="kicker">Ranking skill · AUC (${dayName(x)})</span>
            <div class="acc-pair">${Number.isFinite(x.aiAuc) ? `<div><small>AI HOCO</small><b class="${aucDiff != null && aucDiff >= 0 ? 'good' : ''}">${f2(x.aiAuc)}</b></div>` : ''}
              <div><small>Traditional</small><b>${f2(x.tradAuc)}</b></div></div>
            ${aucDiff != null ? `<span class="acc-delta ${aucDiff >= 0 ? 'good' : 'bad'}">${aucDiff >= 0 ? '+' : '−'}${Math.abs(aucDiff).toFixed(3)} AUC</span>` : ''}<small>1.0 is perfect · 0.5 is coin toss</small></div>
          <div class="acc-card"><span class="kicker">Lightning caught · 10%+ (${dayName(x)})</span>
            <div class="acc-pair">${x.aiPod != null ? `<div><small>AI HOCO</small><b>${pct(x.aiPod)}</b></div>` : ''}
              <div><small>Traditional</small><b>${pct(x.tradPod)}</b></div></div>
            <small>${x.tradFar != null ? `10%+ dry false alarm: Trad ${pct(x.tradFar)}${x.aiFar != null ? ` · AI ${pct(x.aiFar)}` : ''}` : 'Verified lightning inside 10%+ zones'}</small></div>
        </div>
        <div class="acc-2col">
          <div class="setgrp"><span class="kicker">Are the percentages honest? · ${dayName(x)}</span>${dualRelChart(x.tradBins, x.aiBins)}<small class="muted">Closer to the dashed line means better calibration.</small></div>
          <div class="setgrp"><span class="kicker">Chance of lightning by risk band · ${dayName(x)}</span>${dualBandBars(x.tradBins, x.aiBins)}</div>
        </div>`;
    };

    body.innerHTML = `
      <div class="rowbetween">
        <div class="acc-kpis">
          ${verRuns != null ? `<span><b>${verRuns.toLocaleString()}</b> verified runs</span>` : ''}
          ${lightDays != null ? `<span><b>${lightDays.toLocaleString()}</b> lightning days</span>` : ''}
          ${trained && !isNaN(trained) ? `<span>Trained ${X.dayDate(trained)}</span>` : ''}
        </div>
        ${chip}
      </div>
      ${hasAnyMetrics ? `
        <div class="rowbetween"><span class="kicker">Model comparison</span>${seg('accday', '0', [['0', 'Day 0'], ['1', 'Day 1'], ['2', 'Day 2']])}</div>
        <div id="accPerf">${renderDayPerf(0)}</div>
        <div class="setgrp"><span class="kicker">All forecast days · AI HOCO vs Traditional HOCO</span>
          <div class="scroll"><table class="acctable"><thead><tr><th>Day</th><th>AI approach</th><th>Brier (AI vs Trad)</th><th>Improvement</th><th>AUC (AI vs Trad)</th></tr></thead><tbody>
            ${dayData.map(x => `<tr><td><b>Day ${x.i}</b></td><td>${x.kind ? (kindLabels[x.kind] || esc(x.kind)) : 'Not proven yet'}</td><td><b>${f2(x.aiBrier, 4)}</b> <span class="muted">vs ${f2(x.tradBrier, 4)}</span></td><td>${x.gain != null ? `<b class="${x.gain >= 0 ? 'good' : 'bad'}">${x.gain >= 0 ? '+' : '−'}${Math.abs(x.gain).toFixed(1)}%</b>` : '–'}</td><td><b>${f2(x.aiAuc)}</b> <span class="muted">vs ${f2(x.tradAuc)}</span></td></tr>`).join('')}
          </tbody></table></div>
          ${liveNote}
        </div>` : '<p class="muted">No verified model evaluation data available yet.</p>'}
      ${(checks.length && (status !== 'published' || X.S.role === 'developer')) ? `
        <div class="setgrp"><span class="kicker">AI readiness checklist · ${passed} of ${checks.length} passed</span>
          ${checks.map(c => `<div class="check ${c.ok ? 'ok' : ''}"><i>${c.ok ? '✓' : ''}</i><span>${esc(c.label)}<small>${esc(c.detail || '')}</small></span></div>`).join('')}
        </div>` : ''}
      ${setupEffects.length ? `
        <details class="acc-details"><summary>Weather setups: where AI adjusts Traditional HOCO (${setupEffects.length})</summary>
          <div class="scroll" style="margin-top:8px"><table class="acctable"><thead><tr><th>Setup</th><th>Traditional</th><th>AI HOCO</th><th>Observed</th></tr></thead><tbody>
            ${setupEffects.slice().sort((a, b) => (b.runs || 0) - (a.runs || 0)).map(e => {
              const closer = Math.abs(e.ai - e.observed) < Math.abs(e.traditional - e.observed);
              return `<tr><td>${e.season === 'cold' ? '❄ Cold' : '☀ Warm'} · ${esc(e.setup)} <span class="muted">(${e.runs || 0} runs)</span></td><td>${(e.traditional * 100).toFixed(1)}%</td><td class="${closer ? 'closer' : ''}"><b>${(e.ai * 100).toFixed(1)}%</b></td><td>${(e.observed * 100).toFixed(1)}%</td></tr>`;
            }).join('')}
          </tbody></table></div>
        </details>` : ''}
      <div class="setgrp"><div class="rowbetween"><span class="kicker">Recent days · ${esc(X.S.region)}</span>${seg('accn', 7, [[7, '7 days'], [14, '14 days']])}</div>
        <div class="scroll"><table class="acctable"><thead id="accRecHead"><tr><th>Day</th><th>Traditional</th><th>Lightning</th><th>Result</th></tr></thead><tbody id="accRows"><tr><td colspan="4" class="muted">Checking recent days…</td></tr></tbody></table></div>
        <small class="muted">Latest Day 0 peak risk vs observed lightning strikes in ${esc(X.S.region)} (5+ strikes counts as lightning).</small></div>
      ${X.S.role === 'developer' ? `<div class="setgrp chips" style="justify-content:flex-end">
        <button class="btn sm" id="accRecalc">↻ Recalculate live stats</button>
        <a class="btn sm" href="ai-lab.html" target="_blank" rel="noopener">Open full AI Lab ↗</a>
        ${status !== 'published' ? `<button class="btn sm primary" id="aiPublish">${ready ? 'Publish AI HOCO' : 'Publish AI HOCO (checks not passed)'}</button>` : ''}
      </div>` : ''}
      <div class="adslot hidden" data-ad="accuracy"></div>`;
    renderAds();

    d.querySelectorAll('[data-accday]').forEach(b => b.onclick = () => {
      d.querySelectorAll('[data-accday]').forEach(x => x.setAttribute('aria-pressed', x === b));
      const box = $('accPerf'); if (box) box.innerHTML = renderDayPerf(+b.dataset.accday);
    });
    $('accRecalc') && ($('accRecalc').onclick = async (ev) => {
      const b = ev.currentTarget; b.disabled = true; b.textContent = 'Calculating…';
      try { await X.callable('calculateAutoAccuracy')(); X.toast('Live accuracy recalculated'); openAccuracy(); }
      catch (e) { X.toast('Recalculation failed'); b.disabled = false; b.textContent = '↻ Recalculate live stats'; }
    });
    $('aiPublish') && ($('aiPublish').onclick = async (ev) => {
      if (!ready) { const w = prompt('Not every launch check has passed. AI HOCO may be worse than Traditional HOCO.\n\nType PUBLISH to publish anyway:'); if (w !== 'PUBLISH') return; }
      else if (!confirm('Publish AI HOCO? AI runs will appear alongside Traditional HOCO from the next AUTO cycle.')) return;
      const b = ev.currentTarget; b.disabled = true; b.textContent = 'Publishing…';
      try { const r = await X.callable('aiHocoAdmin')({ action: 'publish', force: !ready }); X.toast(r.data?.message || 'AI HOCO published'); openAccuracy(); }
      catch (e) { X.toast(e.message || 'Publishing failed'); b.disabled = false; b.textContent = 'Publish AI HOCO'; }
    });

    let job = 0;
    const fill = async (n) => {
      const me = ++job, rowsEl = $('accRows'), headEl = $('accRecHead'); if (!rowsEl) return;
      rowsEl.innerHTML = `<tr><td colspan="5" class="muted"><span class="spin"></span> Checking ${n} days…</td></tr>`;
      const list = await recentDays(n); if (me !== job || !$('accRows')) return;
      const showAiCol = list.some(r => r.aiPeak != null);
      if (headEl) headEl.innerHTML = `<tr><th>Day</th><th>Traditional</th>${showAiCol ? '<th>AI HOCO</th>' : ''}<th>Lightning</th><th>Result</th></tr>`;
      $('accRows').innerHTML = list.map(r => {
        const bestPeak = r.aiPeak != null ? Math.max(r.tradPeak ?? 0, r.aiPeak) : r.tradPeak;
        const [v, c] = verdict(bestPeak, r.lightning);
        return `<tr><td>${X.dayDate(r.day)}</td><td>${fmtPeak(r.tradPeak)}</td>${showAiCol ? `<td>${fmtPeak(r.aiPeak)}</td>` : ''}<td>${r.lightning == null ? '–' : r.lightning >= 5 ? `Yes · ${r.lightning}` : 'No'}</td><td><span class="verdict ${c}">${v}</span></td></tr>`;
      }).join('');
    };
    d.querySelectorAll('[data-accn]').forEach(b => b.onclick = () => { d.querySelectorAll('[data-accn]').forEach(x => x.setAttribute('aria-pressed', x === b)); fill(+b.dataset.accn); });
    fill(7);
  } catch (e) { console.error(e); body.innerHTML = '<p class="muted">Could not load this right now. Try again in a moment.</p>'; }
}

// ------------------------------------------------------------------ upgrade request + API access
export async function openUpgrade() {
  const role = X.S.role, label = { normal: 'Normal · 7 runs a day', guest: 'Guest', external_developer: 'External developer', exclusive: 'Exclusive', developer: 'Developer' }[role] || role;
  let pick = 'exclusive', last = null;
  const d = dialog(`<div class="rowbetween"><h2>Apply for an upgrade</h2><button class="btn icon" data-x aria-label="Close">✕</button></div>
    <div class="note slim"><span class="muted">Your account</span><b style="margin-left:auto">${esc(label)}</b></div>
    <div class="alist">
      <button class="arow" data-up="exclusive" aria-pressed="true"><span><b>Upgrade to Exclusive</b><small>Custom scenarios and weights, 15 runs a day, no ads</small></span></button>
      <button class="arow" data-up="external_developer" aria-pressed="false"><span><b>External developer</b><small>API access and GeoJSON downloads for your own apps</small></span></button></div>
    <label class="field"><span class="kicker">Social link or handle</span><input id="upSocial" placeholder="e.g. @yourname or a link to your page"></label>
    <label class="field"><span class="kicker">Why do you need it?</span><textarea id="upReason" rows="3" placeholder="e.g. I post storm outlooks for my local weather page and want to test my own model weights."></textarea></label>
    <div class="chips" style="justify-content:flex-end"><button class="btn" data-x>Cancel</button><button class="btn primary" id="upSend">Send request</button></div>
    <small class="muted" id="upStatus">A developer reviews requests, usually within a few days. You'll see the answer here.</small>`, 'Upgrade');
  d.querySelectorAll('[data-up]').forEach(b => b.onclick = () => { pick = b.dataset.up; d.querySelectorAll('[data-up]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  const uid = X.auth.currentUser?.uid; if (!uid) return;
  try { const snap = await X.getDocs(X.query(X.collection(X.db, 'role_requests'), X.where('userId', '==', uid))); snap.forEach(x => { const r = x.data(); const t = r.createdAt?.toDate ? r.createdAt.toDate() : new Date(r.createdAt); if (!last || t > last.t) last = { ...r, t }; }); } catch (e) { }
  if (last && $('upStatus')) $('upStatus').innerHTML = `Your last request (${esc(last.requestedRole)}, ${X.dayDate(last.t)}): <b>${{ pending: 'waiting for review', approved: 'approved', rejected: 'declined' }[last.status] || esc(last.status)}</b>.`;
  $('upSend').onclick = async () => {
    const social = $('upSocial').value.trim(), reason = $('upReason').value.trim();
    if (!social || !reason) return X.toast('Fill in both boxes');
    try { await X.addDoc(X.collection(X.db, 'role_requests'), { userId: uid, email: X.auth.currentUser.email, requestedRole: pick, social, reason, status: 'pending', createdAt: new Date() });
      X.toast('Request sent'); $('upStatus').innerHTML = 'Request sent: <b>waiting for review</b>.'; $('upSocial').value = ''; $('upReason').value = ''; } catch (e) { X.toast('Could not send the request'); }
  };
}
export function openApi() {
  dialog(`<div class="rowbetween"><h2>API access</h2><button class="btn icon" data-x aria-label="Close">✕</button></div>
    <div class="note slim"><span class="tag live" style="margin:0">Public</span><span>No personal key. Public Traditional, AI HOCO, Hourcast and Severity forecasts are read straight from Firebase with the shared web key in the guide.</span></div>
    <div class="setgrp"><span class="kicker">1 · Find runs &amp; active windows</span><code class="apiline"><b>POST</b> hoco_requests (Traditional/AI/Severity) · system_stats/storm_timing_* (Hourcast)</code></div>
    <div class="setgrp"><span class="kicker">2 · Download a forecast as GeoJSON</span><code class="apiline"><b>GET</b> doc.geojsonUrl or firebasestorage …/o/&lt;run file&gt;?alt=media&amp;token=&lt;downloadToken&gt;</code></div>
    <p class="lead">Covers all 6 active regions (England, Scotland, Germany, Poland, Baltics, France) with JavaScript, Python and Leaflet examples.</p>
    <div class="chips" style="justify-content:flex-end"><a class="btn primary" href="developers.html" target="_blank" rel="noopener">Open the API guide ↗</a></div>`, 'API access');
}

// ------------------------------------------------------------------ Europe region map
const REGION_TAG = { Live: ['#1f9d70', 'Live'], Beta: ['#6c47ff', 'Beta'], Archive: ['#8a94a6', 'Archive only'] };
export function openEurope() {
  const regions = X.REGIONS.map(r => {
    const t = REGION_TAG[r.tag], off = r.west === undefined;
    return `<button class="arow" data-eu="${esc(r.id)}" ${off ? 'disabled' : ''} aria-pressed="${r.id === X.S.region}"><span><b>${esc(r.name)}</b><small>${off ? 'Coming soon' : t ? t[1] : esc(r.tag)}</small></span><i class="eu-dot" style="background:${t ? t[0] : 'transparent'};border-color:${t ? t[0] : 'var(--muted)'}"></i></button>`;
  }).join('');
  const d = dialog(`<div class="eu-picker-layout">
    <section class="eu-picker" aria-labelledby="euTitle">
      <div class="rowbetween"><h2 id="euTitle">Choose a region</h2><div class="eu-picker-actions">
        <button class="btn sm hidden" id="euShowProducts" aria-controls="euProducts" aria-expanded="true">Forecast products</button>
        <button class="btn icon" data-x aria-label="Close region picker">✕</button>
      </div></div>
      <p class="lead">Tap a box on the map, or pick from the list.</p>
      <div class="eu-wrap"><div id="euMap" class="eu-map"></div><div class="eu-list">${regions}</div></div>
    </section>
    <aside id="euProducts" class="eu-products" aria-labelledby="euProductsTitle">
      <div class="rowbetween"><h3 id="euProductsTitle">Forecast products</h3><button class="btn icon sm" id="euHideProducts" aria-label="Hide forecast products">✕</button></div>
      ${forecastProductDetails()}
    </aside>
  </div>`, 'Europe map', true);
  const pickerDialog = d.querySelector('.dialog');
  pickerDialog.classList.add('eu-dialog');
  const feats = X.REGIONS.filter(r => r.west !== undefined).map(r => ({ type: 'Feature', properties: { id: r.id, name: r.name, col: (REGION_TAG[r.tag] || ['#8a94a6'])[0], on: r.id === X.S.region ? 1 : 0 },
    geometry: { type: 'Polygon', coordinates: [[[r.west, r.south], [r.east, r.south], [r.east, r.north], [r.west, r.north], [r.west, r.south]]] } }));
  const m = new mapboxgl.Map({ container: 'euMap', style: X.styleUrl(), center: [8, 52], zoom: 2.9, attributionControl: false, logoPosition: 'bottom-left', projection: 'mercator' });
  m.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-left');
  const close = () => { d.classList.add('hidden'); try { m.remove(); } catch (e) { } $('regionBtn').focus(); };
  const pickR = (id) => { close(); X.setRegion(id); };
  d.querySelectorAll('[data-eu]').forEach(b => b.onclick = () => pickR(b.dataset.eu));
  const closeButton = d.querySelector('[data-x]');
  closeButton.onclick = close;
  pickerDialog.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  closeButton.focus();
  const showProducts = $('euShowProducts'), hideProducts = $('euHideProducts');
  const setProductsVisible = (visible) => {
    $('euProducts').classList.toggle('hidden', !visible);
    d.querySelector('.eu-picker-layout').classList.toggle('eu-picker-only', !visible);
    showProducts.classList.toggle('hidden', visible);
    showProducts.setAttribute('aria-expanded', String(visible));
    (visible ? hideProducts : showProducts).focus();
    m.resize();
  };
  showProducts.onclick = () => setProductsVisible(true);
  hideProducts.onclick = () => setProductsVisible(false);
  if (innerWidth < 1150) setProductsVisible(false);
  m.on('load', () => {
    m.addSource('regions', { type: 'geojson', data: { type: 'FeatureCollection', features: feats } });
    m.addLayer({ id: 'reg-fill', type: 'fill', source: 'regions', paint: { 'fill-color': ['get', 'col'], 'fill-opacity': ['case', ['==', ['get', 'on'], 1], 0.35, 0.16] } });
    m.addLayer({ id: 'reg-line', type: 'line', source: 'regions', paint: { 'line-color': ['get', 'col'], 'line-width': ['case', ['==', ['get', 'on'], 1], 3, 1.5] } });
    try { const b = new mapboxgl.LngLatBounds(); feats.forEach(f => f.geometry.coordinates[0].forEach(c => b.extend(c))); m.fitBounds(b, { padding: 20, duration: 0 }); } catch (e) { }
    m.on('click', 'reg-fill', (e) => { const f = e.features?.[0]; if (f) pickR(f.properties.id); });
    m.on('mouseenter', 'reg-fill', () => { m.getCanvas().style.cursor = 'pointer'; }); m.on('mouseleave', 'reg-fill', () => { m.getCanvas().style.cursor = ''; });
  });
}

// ------------------------------------------------------------------ install as an app (+ banner)
let installEvt = null;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;
export const canInstall = () => !!installEvt || isIos();
export async function install() {
  if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice; installEvt = null; $('installBar')?.classList.add('hidden'); if (r.outcome === 'accepted') X.toast('HOCO installed'); return; }
  dialog(`<div class="rowbetween"><h2>Add HOCO to your home screen</h2><button class="btn icon" data-x aria-label="Close">✕</button></div>
    <ol class="steps"><li>Tap the <b>Share</b> button in Safari (the square with an arrow).</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>. HOCO opens full screen like an app and can send storm alerts.</li></ol>`, 'Install');
}
export function installBanner() {
  if (X.embed || matchMedia('(display-mode: standalone)').matches) return;
  try { if (localStorage.getItem('hocoInstallDismissed')) return; } catch (e) { }
  if (!canInstall()) return;
  const b = $('installBar'); if (!b) return; b.classList.remove('hidden');
  b.innerHTML = `<img src="icons/icon-192.png" alt=""><span><b>Add HOCO to your home screen</b><small>Opens like an app and can send storm alerts</small></span><button class="btn primary sm" id="ibGo">Install</button><button class="btn icon sm" id="ibX" aria-label="Not now">✕</button>`;
  $('ibGo').onclick = install; $('ibX').onclick = () => { b.classList.add('hidden'); try { localStorage.setItem('hocoInstallDismissed', '1'); } catch (e) { } };
}

// ------------------------------------------------------------------ tutorial (coach marks)
const STEPS = [
  ['#dayTabs', 'Pick a day', 'Day 0 is today and tonight, Day 1 is tomorrow, Day 2 the day after. Each shows its highest chance.'],
  ['.runrow', 'Choose an earlier forecast', 'Drag the slider to see an earlier run. "All runs" lists the runs and their peak chances. The forecast info button shows the schedule for each region.'],
  ['#summary', 'The headline', 'The highest chance of lightning within 20 km, where it is, and what changed since the last run.'],
  ['#layersBtn', 'Radar and lightning', 'Turn on rain radar and lightning strikes, then play them back through the forecast period up to now.'],
];
const NOWCAST_STEPS = [
  ['#nowPeriods', 'Step through the next 3 hours', 'Slide Forecast to move forward in 5-min steps, press Play, or change the duration per frame (15 min to 3 hours) using the droplist.'],
  ['#nowHistBtn', 'Past start times', 'Click History or the date button to inspect an earlier storm, and link your own manual Hourcast runs inside the summary card.'],
  ['#summary', 'Summary & data used', 'Expand this card to see storm motion, verification stats, the base Hourcast selector, and exact radar/lightning/satellite data used.'],
  ['#layersBtn', 'Layers & exports', 'Toggle radar, lightning strikes, severe flags, or satellite flashes here. Use Export in the summary card to save a PNG or 3-hour animated GIF/video.'],
];
export function startTutorial(force) {
  if (!force) {
    if (document.querySelector('#cookieDlg:not(.hidden) :is(.forecast-product-info, .eu-dialog)')) return;
    try { if (localStorage.getItem('hocoTutorial')) return; } catch (e) { return; }
  }
  const activeSteps = X.S.nowcast ? NOWCAST_STEPS : STEPS;
  let i = 0; const ov = $('coach');
  const end = () => { ov.classList.add('hidden'); ov.innerHTML = ''; try { localStorage.setItem('hocoTutorial', '1'); } catch (e) { } X.extras?.().syncCookieBar?.(); };
  const show = () => {
    const [sel, title, text] = activeSteps[i];
    const el = [...document.querySelectorAll(sel)].find(e => e.offsetParent !== null && e.getBoundingClientRect().width > 0);
    if (!el) { if (++i < activeSteps.length) return show(); return end(); }
    $('cookieBar')?.classList.add('hidden');
    const r = el.getBoundingClientRect(), pd = 6;
    ov.classList.remove('hidden');
    ov.innerHTML = `<div class="coach-hole" style="left:${r.left - pd}px;top:${r.top - pd}px;width:${r.width + pd * 2}px;height:${r.height + pd * 2}px"></div>
      <div class="coach-card card" role="dialog" aria-live="polite"><span class="kicker">Quick tutorial · step ${i + 1} of ${activeSteps.length}</span><b>${title}</b><p>${text}</p>
      <div class="rowbetween"><button class="linkbtn" data-skip>Skip</button><button class="btn primary sm" data-next>${i === activeSteps.length - 1 ? 'Done' : 'Next'}</button></div></div>`;
    const card = ov.querySelector('.coach-card'), cw = Math.min(320, innerWidth - 20);
    card.style.width = cw + 'px';
    const below = r.bottom + 12 + 180 < innerHeight;
    card.style.top = (below ? r.bottom + 12 : Math.max(10, r.top - 12 - card.offsetHeight)) + 'px';
    card.style.left = Math.max(10, Math.min(innerWidth - cw - 10, r.left + r.width / 2 - cw / 2)) + 'px';
    ov.querySelector('[data-next]').onclick = () => { if (++i < activeSteps.length) show(); else end(); };
    ov.querySelector('[data-skip]').onclick = end;
  };
  setTimeout(show, 400);
}

// ------------------------------------------------------------------ embed code
export function openEmbed() {
  const base = location.origin + location.pathname;
  let size = '300x250', prod = X.S.nowcast ? 'nowcast' : X.S.timing ? 'timing' : 'traditional';
  const source = X.S.timing ? new URL(location.href) : null;
  const d = dialog(`<div class="rowbetween"><h2>Embed HOCO on your site</h2><button class="btn icon" data-x aria-label="Close">✕</button></div>
    <div class="embprev"><div class="embbox" id="emBox"><span class="tag live" style="margin:0">Live</span><b id="emTitle">HOCO · ${esc(X.S.region)} · Day 0</b><small>handry-outlook.github.io/HOCO-V2.0</small></div></div>
    <div class="setgrp"><span class="kicker">Size</span>${seg('emsize', size, [['300x250', '300 × 250'], ['600x300', '600 × 300'], ['full', 'Full width']])}</div>
    <div class="setgrp"><span class="kicker">Show</span>${seg('emprod', prod, [['traditional', 'Traditional'], ['ai', 'AI HOCO'], ['timing', 'Hourcast'], ['nowcast', 'Nowcast']])}</div>
    <div class="grid2"><label class="field"><span class="kicker">Region</span><select id="emRegion">${X.REGIONS.filter(r => r.west !== undefined).map(r => `<option value="${r.id}" ${r.id === X.S.region ? 'selected' : ''}>${r.name}</option>`).join('')}</select></label>
      <label class="field"><span class="kicker">Day</span><select id="emDay"><option value="0">Day 0 (today)</option><option value="1">Day 1</option><option value="2">Day 2</option></select></label>
      <label class="field"><span class="kicker">Theme</span><select id="emTheme"><option value="auto">Follow visitor's device</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
      <label class="field"><span class="kicker">Extras</span><select id="emLayers"><option value="">Forecast only</option><option value="strikes">+ lightning strikes</option><option value="radar,strikes">+ radar and strikes</option></select></label></div>
    <label class="sr" for="emCode">Embed code</label><textarea id="emCode" rows="4" readonly class="code"></textarea>
    <div class="rowbetween"><small class="muted" id="emNote">The widget updates itself with every new run.</small><span class="chips"><a class="btn" id="emOpen" target="_blank" rel="noopener">Preview</a><button class="btn primary" id="emCopy">Copy code</button></span></div>`, 'Embed');
  if (source) $('emDay').value = String(X.S.day);
  const upd = () => {
    const region = $('emRegion');
    for (const item of region.options) item.disabled = (prod === 'timing' && !hourcastRegion(item.value)) ||
      (prod === 'ai' && traditionalOnlyRegion(item.value));
    if (region.selectedOptions[0]?.disabled) region.value = 'England';
    const u = new URL(base); u.searchParams.set('embed', '1'); u.searchParams.set('region', $('emRegion').value); u.searchParams.set('day', $('emDay').value);
    if (prod === 'ai') u.searchParams.set('view', 'ai');
    if (prod === 'nowcast') { u.searchParams.set('view', 'nowcast'); u.searchParams.delete('day'); }
    if (prod === 'timing') {
      u.searchParams.set('view', 'timing');
      if (source && ['region', 'day'].every(key => source.searchParams.get(key) === u.searchParams.get(key))) {
        for (const key of ['run', 'window']) if (source.searchParams.has(key)) u.searchParams.set(key, source.searchParams.get(key));
      }
    }
    if ($('emTheme').value !== 'auto') u.searchParams.set('theme', $('emTheme').value);
    if ($('emLayers').value) u.searchParams.set('layers', $('emLayers').value);
    const [w, h] = size === 'full' ? ['100%', '520'] : size.split('x');
    $('emCode').value = `<iframe src="${u.href}" width="${w}" height="${h}" style="border:0;border-radius:12px" loading="lazy" title="HOCO thunderstorm outlook · ${$('emRegion').value}"></iframe>`;
    $('emNote').textContent = u.searchParams.has('window') ? 'The widget opens the selected forecast run and window.' : 'The widget updates itself with every new run.';
    $('emOpen').href = u.href; $('emTitle').textContent = `HOCO · ${$('emRegion').value} · Day ${$('emDay').value}${prod === 'timing' ? ' · Hourcast' : prod === 'ai' ? ' · AI' : ''}`;
    const box = $('emBox'); box.style.width = size === 'full' ? '100%' : `${Math.min(+w, 460)}px`; box.style.aspectRatio = size === 'full' ? '16/7' : `${w}/${h}`;
  };
  d.querySelectorAll('[data-emsize]').forEach(b => b.onclick = () => { size = b.dataset.emsize; d.querySelectorAll('[data-emsize]').forEach(x => x.setAttribute('aria-pressed', x === b)); upd(); });
  d.querySelectorAll('[data-emprod]').forEach(b => b.onclick = () => { prod = b.dataset.emprod; d.querySelectorAll('[data-emprod]').forEach(x => x.setAttribute('aria-pressed', x === b)); upd(); });
  d.querySelectorAll('select').forEach(s => s.onchange = upd); upd();
  $('emCopy').onclick = async () => { try { await navigator.clipboard.writeText($('emCode').value); X.toast('Embed code copied'); } catch (e) { $('emCode').select(); X.toast('Press Ctrl+C to copy'); } };
}

// ------------------------------------------------------------------ ad spaces
// Never on top of the map: Tools › Runs (300×100), end of the Accuracy page (728×90 laptop, banner on iPad, 320×50 phone),
// bottom of the pulled-up phone sheet (320×50). Hidden for Exclusive accounts. Off until an AdSense account is added here.
// Map ads: Google's own anchor ad (turned on in AdSense › Auto ads), never a box of ours on top of the map; the layout moves up out of its way.
// Spots below only show once their ad-unit slot ID is filled in (AdSense › Ads › By ad unit › Display ads).
export const ADS = { enabled: true, client: 'ca-pub-6850588636991409', slots: { runs: '9397566061', accuracy: '6266463706', sheet: '1836264105' } };
let adScript = false;
function loadAdScript(consent) {
  if (adScript) return; adScript = true;
  window.adsbygoogle = window.adsbygoogle || []; if (!consent?.ads) window.adsbygoogle.requestNonPersonalizedAds = 1;
  const s = document.createElement('script'); s.async = true; s.dataset.ads = '1'; s.crossOrigin = 'anonymous'; s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADS.client}`; document.head.appendChild(s);
  watchAnchor();
}
// keep the time bar, buttons and top bar clear of Google's anchor ad (top or bottom of the screen)
function watchAnchor() {
  const fit = () => { let top = 0, bottom = 0;
    document.querySelectorAll('ins.adsbygoogle[data-anchor-status], .adsbygoogle-noablate[data-anchor-status]').forEach(a => {
      const st = a.getAttribute('data-anchor-status'); if (st === 'dismissed' || getComputedStyle(a).display === 'none') return;
      const r = a.getBoundingClientRect(); if (!r.height || r.width < 100) return;
      if (r.top < innerHeight / 2) top = Math.max(top, r.bottom); else bottom = Math.max(bottom, innerHeight - r.top); });
    const root = document.documentElement.style, t = top + 'px', b = bottom + 'px';
    if (root.getPropertyValue('--adt') !== t || root.getPropertyValue('--adb') !== b) { root.setProperty('--adt', t); root.setProperty('--adb', b); X.measureDock?.(); } };
  new MutationObserver(() => requestAnimationFrame(fit)).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'data-anchor-status'] });
  addEventListener('resize', fit); setInterval(fit, 3000);
}
const adLabel = (k) => k === 'runs' ? '300 × 100' : k === 'sheet' ? '320 × 50' : innerWidth <= 640 ? '320 × 50' : innerWidth <= 1100 ? '468 × 60' : '728 × 90';
export function renderAds() {
  let consent = null; try { consent = JSON.parse(localStorage.getItem('hocoConsent') || 'null'); } catch (e) { }
  const role = X.S.role, noAds = role === 'exclusive' || X.embed;
  document.querySelectorAll('[data-ad]').forEach(el => {
    if (noAds) { delete el.dataset.loaded; el.classList.add('hidden'); el.innerHTML = ''; return; }
    if (ADS.enabled && ADS.client && role !== 'developer') {
      loadAdScript(consent);
      if (!ADS.slots[el.dataset.ad]) { el.classList.add('hidden'); el.innerHTML = ''; return; }
      if (el.dataset.loaded) return; el.dataset.loaded = '1'; el.classList.remove('hidden', 'preview');
      el.innerHTML = `<small class="adlbl">Advertisement</small><ins class="adsbygoogle" style="display:block" data-ad-client="${ADS.client}" data-ad-slot="${ADS.slots[el.dataset.ad] || ''}" data-ad-format="auto" data-full-width-responsive="true"></ins>`;
      // fill the ad only once its spot is on screen (the summary details and Tools start closed)
      const fill = () => { try { window.adsbygoogle.push({}); } catch (e) { } };
      if (el.offsetWidth > 0) fill(); else { const ro = new ResizeObserver(() => { if (el.offsetWidth > 0) { ro.disconnect(); fill(); } }); ro.observe(el); }
    } else if (role === 'developer') { delete el.dataset.loaded; el.classList.remove('hidden'); el.classList.add('preview'); el.innerHTML = `<small class="adlbl">Advertisement</small><span>Ad space · ${adLabel(el.dataset.ad)}</span><small>${ADS.slots[el.dataset.ad] ? 'Live for normal users' : 'Needs an ad-unit slot ID'} · hidden for Exclusive accounts · developers see this preview</small>`; }
    else { el.classList.add('hidden'); el.innerHTML = ''; }
  });
}

// ------------------------------------------------------------------ init
export function initStage4(ctx) {
  X = ctx;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; installBanner(); });
  if ('serviceWorker' in navigator && !X.embed) navigator.serviceWorker.register('sw.js').catch(() => { });
  document.querySelectorAll('[data-compare]').forEach(b => b.onclick = () => openCompare(2));
  const verify = $('verifyBtn');
  verify.onclick = openRunVerification;
  if (X.syncVerify) X.syncVerify();
  else {
    const ready = verify.dataset.ready === 'true' || !!(X.S.custom || X.S.current || (X.S.nowcast && X.nowcast?.exportRun?.()));
    verify.dataset.ready = String(ready);
    verify.disabled = !ready;
  }
  addEventListener('keydown', (e) => {
    if (!$('cookieDlg').classList.contains('hidden')) {
      if (e.key === 'Escape') $('cookieDlg').querySelector('[data-x]')?.click();
      return;
    }
    if (e.key === 'Escape' && comparing()) closeCompare();
    if (e.target.closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'c') comparing() ? closeCompare() : openCompare(2);
    else if (k === 'h') {
      if (comparing() && C.hazards) closeCompare();
      else if (!comparing()) openHazardSplit();
    }
  });
}
