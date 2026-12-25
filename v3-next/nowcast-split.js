// Split view for the Nowcast: what the radar and lightning really did on one half, the Radar Nowcast with its simulated lightning on the other. Same place, same zoom, same time: the sliders and play
// buttons that were there already move both. Side by side on wide screens, one above the other on narrow ones.
const LOOK = 10 * 60000;   // both halves show the last 10 minutes of lightning
export function createSplit({ X, O, paintRadar, newRadarState, addCanvasRadar, loadStrikes, strikeFeatures, strikeLayer, flowNow, hm, onExit, other }) {
  const $ = (id) => document.getElementById(id), none = () => ({ type: 'FeatureCollection', features: [] });
  let on = false, map = null, box = null, ready = false, moving = false, pool = null, style = null, radar = null, hadFc = false, tok = 0;
  const proj = () => X.map.getProjection?.()?.name === 'globe' ? 'globe' : 'mercator';   // flat or 3D, always like the main map
  const label = () => map.getStyle().layers.find(l => l.type === 'symbol' && l.layout && l.layout['text-field'])?.id;
  function build() {
    box = document.createElement('div'); box.id = 'splitWrap'; box.innerHTML = '<div id="mapB" aria-label="Observed radar and lightning"></div><div class="split-tag" id="splitTagA"></div><div class="split-tag fc" id="splitTagB"></div><div class="split-dot hidden" id="splitDot"><i></i><b></b></div><div class="split-none hidden" id="splitNone"><b>Not happened yet</b><span>Pick an earlier start time with History to compare with what really happened.</span></div>';
    X.map.getContainer().after(box); layout(); style = X.styleUrl();
    map = new mapboxgl.Map({ container: 'mapB', style, center: X.map.getCenter(), zoom: X.map.getZoom(), attributionControl: false, projection: proj(), fadeDuration: 0 });
    map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-left'); X.tiltable(proj() === 'globe', map);
    radar = newRadarState('radar-b'); radar.add = (co, m, st) => addCanvasRadar(co, m, st, m.getLayer('hoco-line') ? 'hoco-line' : label(), X.radarOpacity ? X.radarOpacity() : .85); X.map.on('styledata', later); X.map.on('data', (e) => { if (e.dataType === 'source' && !e.tile) later(); });
    map.on('style.load', () => { ready = true; radar.key = ''; base = new Set(map.getStyle().layers.map(l => l.id)); have.clear(); seen.clear(); mirror(); labels(); sync(); });
    // the risk value under the pointer: the card at the pointer, a small mark with the same value at the same place on the other half
    let raf = 0; map.on('mousemove', (e) => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; X.probeOn(e.point, map.getContainer().getBoundingClientRect()); }); }); map.on('mouseout', () => X.probeOn(null)); map.on('click', (e) => { if (!e.originalEvent?.target?.closest?.('.nc-sv, .mapboxgl-marker, .mapboxgl-popup')) X.probeOn(e.point, map.getContainer().getBoundingClientRect()); });
    map.on('move', () => follow(map, X.map)); map.on('moveend', () => { if (on) sync(); }); X.map.on('move', () => { if (on) follow(X.map, map); });
  }
  const follow = (a, b) => { if (moving || !on) return; moving = true; try { b.jumpTo({ center: a.getCenter(), zoom: a.getZoom(), pitch: a.getPitch(), bearing: a.getBearing() }); } finally { moving = false; } };
  // Everything else on the main map (satellite, risk areas and their outlines, coasts, region boxes, severe tracks, flashes) is copied over as it is, in the same order, so that every switch works for both
  // halves. Only the radar and the lightning are this half's own, in the places theirs have on the main map.
  const OWN = { radar: 'radar-b', strikes: 'strikes-b' }, SKIP = new Set(['sim-strikes']); let base = new Set(), wait = 0; const have = new Map(), seen = new Map();
  const later = () => { if (on && ready && !wait) wait = setTimeout(() => { wait = 0; mirror(); }, 60); };
  function mirror() {
    if (!on || !ready) return; let S; try { S = X.map.getStyle(); } catch { return; } if (!S?.layers?.length) return; const want = new Set(), order = []; let next;
    for (const l of [...S.layers].reverse()) {
      if (base.has(l.id)) { next = l.id; continue; } if (SKIP.has(l.id)) continue; const own = OWN[l.id]; if (own) { if (map.getLayer(own)) { order.push([own, next]); next = own; } continue; }
      const src = S.sources[l.source]; if (!src || src.type === 'canvas') continue; want.add(l.id); const { data, ...rest } = src, k = JSON.stringify(rest), old = seen.get(l.source);
      if (old && old.k !== k) { for (const [id, h] of have) if (h.src === l.source) { if (map.getLayer(id)) map.removeLayer(id); have.delete(id); } if (map.getSource(l.source)) map.removeSource(l.source); seen.delete(l.source); }
      if (!map.getSource(l.source)) { map.addSource(l.source, { ...src }); seen.set(l.source, { k, data }); } else if (src.type === 'geojson' && seen.get(l.source).data !== data) { map.getSource(l.source).setData(data); seen.get(l.source).data = data; }
      const pl = JSON.stringify([l.paint, l.layout, l.filter]), h = have.get(l.id);
      if (!h || !map.getLayer(l.id)) map.addLayer(l, next && map.getLayer(next) ? next : undefined);
      else { if (h.pl !== pl) { for (const [n, v] of Object.entries(l.paint || {})) map.setPaintProperty(l.id, n, v); for (const [n, v] of Object.entries(l.layout || {})) map.setLayoutProperty(l.id, n, v); if (l.filter) map.setFilter(l.id, l.filter); } order.push([l.id, next]); }
      have.set(l.id, { pl, src: l.source }); next = l.id; }
    for (const [id, h] of [...have]) if (!want.has(id)) { if (map.getLayer(id)) map.removeLayer(id); have.delete(id); if (![...have.values()].some(o => o.src === h.src)) { if (map.getSource(h.src)) map.removeSource(h.src); seen.delete(h.src); } }
    const L = map.getStyle().layers.map(l => l.id); for (const [id, nx] of order) { const at = L.indexOf(id); if (nx && L[at + 1] !== nx && L.includes(nx)) { map.moveLayer(id, nx); L.splice(at, 1); L.splice(L.indexOf(nx), 0, id); } }
  }
  // the severe labels (hail, gusts, flooding, rotation), in the same places on both halves
  let marks = [];
  function labels() { marks.forEach(m => m.remove()); marks = []; if (!on || !map) return; for (const m of X.nowcast?.state?.marks || []) { const el = m.getElement().cloneNode(true); el.removeAttribute('style'); el.className = m.getElement().className.replace(/mapboxgl-\S+/g, '').trim(); el.style.zIndex = m.getElement().style.zIndex; const k = new mapboxgl.Marker({ element: el }).setLngLat(m.getLngLat()).addTo(map); let pop = null; el.addEventListener('click', (e) => { e.stopPropagation(); if (pop?.isOpen()) return pop.remove(); pop = new mapboxgl.Popup({ maxWidth: '290px', offset: 16, className: 'strikepop' }).setHTML(m.ncHtml || '').setLngLat(k.getLngLat()).addTo(map); }); marks.push(k); } }
  // the part of the screen no bar covers, from top to bottom
  function clear() { const h = innerHeight, edge = (id) => { const e = $(id); if (!e || e.classList.contains('hidden')) return h; const r = e.getBoundingClientRect(); return r.height ? r.top : h; }, r = document.querySelector('.topbar')?.getBoundingClientRect(); return [r && r.top < 30 && r.bottom < 200 ? r.bottom : 0, Math.min(edge('obsBar'), edge('dock')) - 4]; }
  // the same size for both halves, or they would not show the same place
  function layout() {
    if (!on) return; const w = innerWidth, h = innerHeight, A = X.map.getContainer(), B = $('mapB'), [top, end] = clear(), H = Math.max(200, end - top), side = Math.min(w / 2, H) >= Math.min(w, H / 2), big = side && w >= 860;
    let a, b; if (side) { const y = big ? 0 : top, q = big ? h : H; a = [0, y, w / 2, q]; b = [w / 2, y, w / 2, q]; } else { a = [0, top, w, H / 2]; b = [0, top + H / 2, w, H / 2]; }
    const put = (e, r) => Object.assign(e.style, { left: r[0] + 'px', top: r[1] + 'px', width: r[2] + 'px', height: r[3] + 'px', right: 'auto', bottom: 'auto' }), key = [...a, ...b].map(Math.round).join(); if (layout.key === key) return; layout.key = key;
    put(B, a); put(A, b); document.body.classList.toggle('split-side', side); document.body.classList.toggle('split-big', big); B.style.setProperty('--lift', (big ? h - end : 8) + 'px'); const ty = big ? (document.querySelector('.topbar')?.getBoundingClientRect().bottom || 70) + 10 : 8;
    Object.assign($('splitTagA').style, { left: a[0] + a[2] / 2 + 'px', top: a[1] + ty + 'px' }); Object.assign($('splitTagB').style, { left: b[0] + b[2] / 2 + 'px', top: b[1] + ty + 'px' }); Object.assign($('splitNone').style, { left: a[0] + a[2] / 2 + 'px', top: a[1] + a[3] / 2 + 'px' });
    map?.resize(); X.map.resize(); if (map) follow(X.map, map);
  }
  async function sync(playing = false) {
    if (!on) return; const flow = flowNow(); if (!flow) { if (!X.S.nowcast || !O.radar || !O.fc) exit(); return; } layout(); if (O.t == null) return;
    const t = O.t, lead = Math.round((t - flow.t * 1000) / 60000), future = t > Date.now() - 4 * 60000, my = ++tok; $('splitTagA').innerHTML = `<b>Observed</b> ${hm(t)}`; $('splitTagB').innerHTML = lead > 0 ? `<b><span class="o-lg">Radar </span>Nowcast</b> ${hm(t)} <i>+${lead < 60 ? lead + ' min' : Math.floor(lead / 60) + 'h' + (lead % 60 ? ' ' + lead % 60 : '')}</i>` : `<b><span class="o-lg">Radar </span>Nowcast</b> start ${hm(t)}`;
    X.nowcast?.follow?.(Math.round(lead / 5)); $('splitNone').classList.toggle('hidden', !future); if (!ready) return; if (map.getLayer('radar-b')) map.setLayoutProperty('radar-b', 'visibility', future ? 'none' : 'visible');
    // with the lightning map on, both halves show lightning in the same colours: real on one, forecast on the other
    if (amount()) return later(); if (map.getLayer('strikes-b')) map.setLayoutProperty('strikes-b', 'visibility', 'visible');
    const strikes = (async () => { let g = none(); if (O.strikes && !future) { const a = flow.t * 1000 - LOOK, b = Math.min(flow.t * 1000 + 180 * 60000, Math.floor(Date.now() / 300000) * 300000), k = a + '|' + b; if (pool?.k !== k) pool = { k, p: loadStrikes(a, b).catch(() => []) }; const L = await pool.p; if (my !== tok || !on) return; g = strikeFeatures(L.filter(p => p.t >= t - LOOK && p.t < t), t, t - LOOK); }
      const s = map.getSource('strikes-b'); if (s) s.setData(g); else { map.addSource('strikes-b', { type: 'geojson', data: g }); map.addLayer(strikeLayer('strikes-b'), label()); } })();
    await Promise.all([strikes.catch(() => {}), future ? null : paintRadar(map, radar, t, playing).catch(() => {})]); if (map.getLayer('radar-b') && X.radarOpacity) map.setPaintProperty('radar-b', 'raster-opacity', X.radarOpacity()); later();
  }
  function amount() { if (!on || !ready) return false; const w = other(map, O.t, map.getLayer('hoco-coast') ? 'hoco-coast' : label()); if (!w) return false; $('splitTagA').innerHTML = `<b>Observed</b> ${w.words}${w.key}`; $('splitTagB').innerHTML = `<b>Expected</b> ${w.words}${w.key}${w.score ? `<small class="tag-score">${w.score}</small>` : ''}`; for (const i of ['radar-b', 'strikes-b']) if (map.getLayer(i)) map.setLayoutProperty(i, 'visibility', 'none'); $('splitNone').classList.toggle('hidden', !w.late); return true; }
  function twin(props, point, box) { const d = $('splitDot'); if (!d) return; if (!on || !props || !point || !box) return d.classList.add('hidden'); const A = X.map.getContainer().getBoundingClientRect(), o = Math.abs(box.left - A.left) + Math.abs(box.top - A.top) < 2 ? map.getContainer().getBoundingClientRect() : A, r = X.riskOf(props), b = X.bandFor(r);
    d.style.left = o.left + point.x + 'px'; d.style.top = o.top + point.y + 'px'; d.lastChild.textContent = r < 1 ? '<1%' : Math.round(r) + '%'; d.firstChild.style.background = b ? b.fill : '#fff'; d.classList.remove('hidden'); }
  function exit() { if (!on) return; on = false; twin(); document.body.classList.remove('nc-split', 'split-side', 'split-big'); layout.key = ''; const A = X.map.getContainer(); A.removeAttribute('style'); if (box) box.classList.add('hidden'); labels(); X.map.resize(); X.map.jumpTo({ zoom: X.map.getZoom() + .5 }); $('obsSplit')?.setAttribute('aria-pressed', 'false'); O.fc = hadFc; onExit(); }
  function enter() { const [top, end] = clear(), view = X.map.unproject([innerWidth / 2, (top + end) / 2]), zoom = X.map.getZoom(); hadFc = !!O.fc; on = true; O.fc = true; document.body.classList.add('nc-split'); $('obsSplit')?.setAttribute('aria-pressed', 'true'); layout.key = ''; box?.classList.remove('hidden'); if (!map) build(); else { projection(); if (style !== X.styleUrl()) restyle(); layout(); follow(X.map, map); mirror(); labels(); radar.key = ''; } X.map.jumpTo({ center: view, zoom: zoom - .5 }); }
  function projection() { if (!map || map.getProjection().name === proj()) return; map.setProjection(proj()); X.tiltable(proj() === 'globe', map); if (on) { radar.key = ''; follow(X.map, map); sync(); } }
  const restyle = () => { if (!map) return; style = X.styleUrl(); ready = false; map.setStyle(style, { diff: false }); };
  addEventListener('resize', () => { if (on) { layout(); sync(); } });
  return { amount, enter, exit, sync, layout, active: () => on, geo: later, labels, twin, projection, restyle: () => { if (on && style !== X.styleUrl()) restyle(); } };
}
