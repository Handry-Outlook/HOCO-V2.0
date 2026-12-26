// The one bar at the bottom of the Nowcast: one time slider and one play button for the radar and the risk areas together, what the map shows, and a menu for everything else.
// It works through the buttons and sliders that were there before (radar bar and Forecast row, now out of sight), so every rule about them stays in one place.
import { createModel } from './nowcast-model.js?v=5';
import { createPossible } from './nowcast-possible.js?v=1';
const $ = (id) => document.getElementById(id);
const ICON = {
  play: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>', pause: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>',
  clock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  views: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4" width="7" height="7" rx="1.5"/><rect x="13.5" y="4" width="7" height="7" rx="1.5"/><rect x="3.5" y="14" width="7" height="7" rx="1.5"/><rect x="13.5" y="14" width="7" height="7" rx="1.5"/></svg>',
  ens: '<svg width="18" height="16" viewBox="0 0 34 30" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M2 15C10 15 14 3 32 3M2 15H32M2 15C10 15 14 27 32 27"/><path d="M2 15C10 15 15 9 32 9M2 15C10 15 15 21 32 21" opacity=".55"/></svg>',
  x: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' };
const VIEWS = [['one', 'One map', 'One map'], ['real', 'Forecast and observed', 'With observed'], ['both', 'Chance and density', 'Chance, density'], ['quad', 'All four maps', 'All four'], ['ens', 'HOCO Nowcast Ensemble']];
const box = (c) => `<svg width="34" height="24" viewBox="0 0 34 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${c}</svg>`, two = '<rect x="2" y="3" width="13" height="18" rx="2.5"/><rect x="19" y="3" width="13" height="18" rx="2.5"', PIC = { one: box('<rect x="7" y="2" width="20" height="20" rx="3"/>'), real: box(two + '/>'), both: box(two + ' stroke-dasharray="3 2.4"/>'), quad: box([[4, 1.5], [19, 1.5], [4, 13.5], [19, 13.5]].map(([x, y]) => `<rect x="${x}" y="${y}" width="11" height="9" rx="2"/>`).join('')) };

export function createBar({ X, O, ens, split, stop }) {
  const dock = $('dock'); if (!dock || $('ncBar')) return { sync() {} };
  const bar = document.createElement('div'); bar.id = 'ncBar';
  bar.innerHTML = `<button type="button" class="btn icon" id="ncPlay" aria-label="Play" title="Play or pause">${ICON.play}</button>
    <div class="ncb-time"><div class="ncb-top"><b id="ncWhen">–</b><span class="fc-tag hidden" id="ncLead"></span><small id="ncNote"></small></div><input type="range" id="ncTime" min="0" max="36" step="1" value="0" aria-label="Time"><div class="ncb-scale" id="ncScale" aria-hidden="true"></div></div>
    <button type="button" class="btn sm ncb-ens" id="ncEns" title="HOCO Nowcast Ensemble: 20 members, how sure the forecast is">${ICON.ens}<span>Ensemble</span></button>
    <div class="ncb-set" id="ncSet"><button type="button" class="btn sm" id="ncReal" aria-pressed="false" title="Show what really happened at this time">Observed</button><button type="button" class="btn sm" id="ncStart" aria-expanded="false" aria-controls="nowRow" title="Start from another time or day"><span class="ncb-ic">${ICON.clock}</span><span class="ncb-tx"></span></button><button type="button" class="btn sm" id="ncViews" aria-haspopup="menu" aria-expanded="false" title="Maps side by side, layers, playback speed, export"><span class="ncb-ic">${ICON.views}</span><span class="ncb-tx">Layers</span></button><button type="button" class="btn icon sm hidden" id="ncOne" aria-label="Back to one map" title="Back to one map">${ICON.x}</button></div>`;
  dock.prepend(bar); const set = $('ncSet'); set.prepend($('nowKind'), $('nowDur'));
  $('nowKind').querySelectorAll('button').forEach(b => { b.innerHTML = `<span class="ncb-long">Lightning ${b.dataset.kind === 'amount' ? 'density' : 'chance'}</span><span class="ncb-short">${b.dataset.kind === 'amount' ? 'Density' : 'Chance'}</span>`; });
  const pop = document.createElement('div'); pop.className = 'pop hidden'; pop.id = 'ncPop'; pop.setAttribute('role', 'menu'); pop.setAttribute('aria-label', 'Maps and layers'); document.body.append(pop);

  const model = createModel({ X, changed: () => { sync(); const e = $('ncpModelNote'); if (e && model.on) e.textContent = model.state || 'Loading…'; } });
  const possible = createPossible({ X, changed: () => sync() });
  const radar = () => !!(O.radar && O.fc && O.fcBase), view = () => ens().active() ? 'ens' : split().active() ? split().mode() : 'one', src = () => radar() ? $('obsSlider') : $('nowSlider');
  const fire = (e, type) => e.dispatchEvent(new Event(type, { bubbles: true }));
  $('ncTime').oninput = (e) => { const s = src(); if (!s) return; s.value = e.target.value; fire(s, 'input'); };
  $('ncTime').onchange = () => { const s = src(); if (s) fire(s, 'change'); };
  $('ncPlay').onclick = () => (radar() ? $('obsPlay') : $('nowPlay'))?.click();
  $('ncStart').onclick = () => $('nowHistBtn').click();
  $('ncReal').onclick = () => { const r = ens().realInfo(); if (r.ok || r.me) ens().setReal(!r.me); else X.toast?.('Move the time on first: this moment is the start, or it has not passed yet.'); sync(); };
  $('ncOne').onclick = () => go('one'); $('ncEns').onclick = () => go('ens');
  function go(v) {
    const now = view(); if (v === now) return; if (v !== 'one' && !X.nowcast?.flow?.()) return X.toast?.('This opens once the Nowcast has loaded.');
    if (!O.radar && v !== 'one') X.setLayer?.('radar', true);
    if (v === 'one') { if (now === 'ens') $('obsEns').click(); else $('obsSplit').click(); } else if (v === 'ens') $('obsEns').click(); else { if (!split().active()) $('obsSplit').click(); split().set(v); } sync();
  }
  function menu() {
    const v = view(), sp = X.nowcast?.state?.speed || 1;
    pop.innerHTML = `<span class="kicker">Maps</span><div class="ncp-tiles">${VIEWS.filter(q => q[2]).map(([id, t, s]) => `<button type="button" class="ncp-tile" role="menuitemradio" data-v="${id}" aria-checked="${v === id}" aria-label="${t}" title="${t}">${PIC[id]}<span>${s}</span></button>`).join('')}</div>
      <span class="kicker">Layers</span><label class="item layer"><span><b>Radar Nowcast</b><small>Rain and simulated lightning</small></span><input type="checkbox" class="switch" id="ncpRadar" ${radar() ? 'checked' : ''}></label>
      ${possible.has() ? `<label class="item layer"><span><b>Possible new storms</b><small><i class="ncp-ring2 dash" aria-hidden="true"></i>Met Office UKV sees a risk, nothing there yet</small><small>Often only part of the area gets storms</small></span><input type="checkbox" class="switch" id="ncpPoss" ${possible.on ? 'checked' : ''}></label>` : ''}
      ${model.has() ? `<label class="item layer"><span><b>Met Office UKV lightning</b><small><i class="ncp-ring2" aria-hidden="true"></i>Lightning area, dots: most</small><small id="ncpModelNote">${model.on ? model.state || 'Loading…' : 'A forecast by the hour, not real strikes'}</small></span><input type="checkbox" class="switch" id="ncpModel" ${model.on ? 'checked' : ''}></label>` : ''}
      <span class="kicker">More</span>
      <div class="ncp-speed"><span>Playback speed</span><div class="ens-seg" role="group" aria-label="Playback speed">${[.5, 1, 2].map(s => `<button type="button" data-s="${s}" aria-pressed="${s === sp}">${s}×</button>`).join('')}</div></div>
      <button type="button" class="item" id="ncpExport" role="menuitem"><span><b>Export</b><small>Picture, GIF, video, or KML for Google Earth</small></span></button><div class="obs-keys ncp-key" id="ncpKey"></div>`;
    pop.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { shut(); go(b.dataset.v); });
    $('ncpRadar').onchange = (e) => { const on = e.target.checked; if (on) { if (!O.radar) X.setLayer?.('radar', true); if (!O.strikes) X.setLayer?.('strikes', true); if (!O.fc) $('obsFc').click(); } else { X.setLayer?.('radar', false); X.setLayer?.('strikes', false); } setTimeout(sync, 50); };
    if ($('ncpPoss')) $('ncpPoss').onchange = (e) => possible.set(e.target.checked);
    if ($('ncpModel')) $('ncpModel').onchange = (e) => { model.set(e.target.checked); if (!e.target.checked) $('ncpModelNote').textContent = 'A forecast by the hour, not real strikes'; };
    pop.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { if (X.nowcast?.state) X.nowcast.state.speed = +b.dataset.s; pop.querySelectorAll('[data-s]').forEach(q => q.setAttribute('aria-pressed', q === b)); });
    $('ncpExport').onclick = () => { shut(); document.querySelector('#summary [data-export]')?.click(); };
    const k = $('obsKeys'), h = $('ncpKey'); if (k && radar()) { h.innerHTML = k.innerHTML; h.querySelectorAll('[id]').forEach(e => { e.id = 'ncp-' + e.id; }); const sel = h.querySelector('select'); if (sel) { sel.value = $('radarPalette').value; sel.onchange = () => { $('radarPalette').value = sel.value; $('radarPalette').onchange({ target: sel }); }; } }
  }
  const shut = () => { pop.classList.add('hidden'); $('ncViews').setAttribute('aria-expanded', 'false'); };
  $('ncViews').onclick = (e) => { e.stopPropagation(); if (!pop.classList.contains('hidden')) return shut(); menu(); X.openPop(pop, $('ncViews')); const r = $('ncViews').getBoundingClientRect(), d = dock.getBoundingClientRect(); pop.style.maxHeight = Math.max(200, d.top - 16) + 'px'; pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.right - pop.offsetWidth)) + 'px'; pop.style.top = Math.max(8, d.top - 8 - pop.offsetHeight) + 'px'; };

  let raf = 0; const sync = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
  const put = (e, k, v) => { if (e[k] !== v) e[k] = v; };
  function draw() {
    if (!X.S.nowcast) { possible.show(0, null); return model.show(0, 0); } if (radar() && O.t != null && X.nowcast?.state?.r) X.nowcast.follow(Math.max(0, Math.round((O.t - X.nowcast.state.r.T * 1000) / 300000)));   // one time for the radar and the risk areas
    const s = src(), t = $('ncTime'), r = X.nowcast?.state?.r, rd = radar(), pv = $('nowPreview')?.textContent || '', st = X.nowcast?.state, ei = ens().realInfo(), v = view();
    put(t, 'max', s.max); put(t, 'value', s.value); t.disabled = s.disabled || !r; t.style.setProperty('--pct', s.max > 0 ? s.value / s.max * 100 + '%' : '0%');
    // the slider starts 3 hours before the forecast: the part before the start is what was seen
    const split0 = rd && O.fcBase > O.t0 ? (O.fcBase - O.t0) / (O.t1 - O.t0) * 100 : 0; bar.classList.toggle('two', split0 > 0); bar.classList.toggle('back', rd && !!O.past); t.style.setProperty('--now', split0 + '%'); const clock = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), sc = split0 && r ? `<span>${clock(O.t0)}</span><span class="o">Observed</span><b>${X.nowcast?.flow?.()?.late ? 'Last radar' : st?.live && Date.now() - O.fcBase < 1800000 ? 'Now' : 'Start'} ${clock(O.fcBase)}</b><span class="f">Forecast</span><span>${clock(O.t1)}</span>` : ''; if (bar.sc !== sc) { bar.sc = sc; $('ncScale').innerHTML = sc; } $('ncPlay').disabled = !r || (!rd && $('nowPlay').disabled);
    const playing = rd ? !!O.playing : $('nowPlay').getAttribute('aria-pressed') === 'true'; if (bar.dataset.p !== String(playing)) { bar.dataset.p = playing; $('ncPlay').innerHTML = playing ? ICON.pause : ICON.play; $('ncPlay').setAttribute('aria-label', playing ? 'Pause' : 'Play'); }
    possible.show(rd ? O.t / 1000 : r ? r.T + (st?.step || 0) * 300 : 0, X.S.region === 'England' ? r : null); model.show(rd ? O.t / 1000 : r ? r.T + (st?.step || 0) * 300 : 0, r?.T);
    const lead = rd ? Math.round((O.t - O.fcBase) / 60000) : st?.step * 5 || 0, hm = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), when = rd ? hm(O.t) : pv.split('–')[0] || '–';
    put($('ncWhen'), 'textContent', r ? when : 'Loading'); put($('ncLead'), 'textContent', (lead < 0 ? '−' : '+') + (Math.abs(lead) < 60 ? `${Math.abs(lead)} min` : `${Math.floor(Math.abs(lead) / 60)}h${lead % 60 ? ' ' + Math.abs(lead) % 60 : ''}`)); $('ncLead').classList.toggle('hidden', !r || !lead);
    const kind = ens().lite() ? 'density' : 'chance', msg = $('obsInfo')?.dataset.msg; put($('ncNote'), 'textContent', msg || (!r ? '' : lead < 0 ? 'Observed radar and lightning' : v === 'ens' ? '' : `Lightning ${kind} ${pv.replace(/ [A-Z]+$/, '')}`)); t.setAttribute('aria-valuetext', `${when}, ${$('ncNote').textContent}`);
    $('ncNote').title = rd && lead > 0 ? `The radar picture may be ${lead <= 40 ? 10 : lead <= 60 ? 20 : lead <= 120 ? 30 : 40} km out` : '';
    put($('ncStart').querySelector('.ncb-tx'), 'textContent', st?.live ? 'Live' : `From ${$('nowTime').textContent}`); $('ncStart').classList.toggle('arch', !!st && !st.live); put($('ncStart'), 'title', st?.live && st.next ? `Live. The next forecast comes at about ${hm(st.next * 1000)}, just after new radar and satellite pictures. Click to start from another time or day` : 'Start from another time or day'); const open = document.body.classList.contains('nowcast-hist-open'); $('ncStart').setAttribute('aria-expanded', open);
    const re = $('ncReal'); re.classList.toggle('hidden', !ei.show || (v !== 'one' && v !== 'ens')); re.setAttribute('aria-pressed', ei.me); re.classList.toggle('off', !ei.ok && !ei.me);
    const name = VIEWS.find(q => q[0] === v)[1]; put($('ncViews').querySelector('.ncb-tx'), 'textContent', v === 'one' ? 'Layers' : name); $('ncViews').setAttribute('aria-pressed', v !== 'one'); $('ncOne').classList.toggle('hidden', v === 'one'); bar.dataset.v = v;
    // the colours of the lightning density, and how much was right, in the card on the left
    let k = $('ncKey'); if (!k) { k = document.createElement('div'); k.id = 'ncKey'; document.querySelector('#summary .legend.mini').after(k); } const f = ens().lite() ? ens().keyInfo() : ''; if (k.last !== f) { k.innerHTML = f; k.last = f; } k.hidden = !f;
    $('summary').classList.toggle('nc-arch', !!st && !st.live);
    const h = dock.offsetHeight; if (h !== draw.h) { draw.h = h; X.measureDock(); }
  }
  const mo = new MutationObserver(sync); for (const id of ['obsTitle', 'obsInfo', 'nowPreview', 'nowTime', 'timingStatus']) if ($(id)) mo.observe($(id), { childList: true, characterData: true, subtree: true, attributes: true });
  for (const id of ['obsPlay', 'nowPlay', 'obsFc', 'obsSplit', 'obsEns', 'nowSlider', 'obsSlider']) if ($(id)) mo.observe($(id), { attributes: true, attributeFilter: ['aria-label', 'aria-pressed', 'disabled', 'style', 'class'] });
  mo.observe(document.body, { attributes: true, attributeFilter: ['class'] }); mo.observe($('nowKind'), { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  sync(); return { sync, go, view };
}
