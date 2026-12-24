// Split view for the Nowcast: what the radar and lightning really did on one half, the Radar Nowcast with its simulated lightning on the other. Same place, same zoom, same time: the sliders and play
// buttons that were there already move both. Side by side on wide screens, one above the other on narrow ones.
const LOOK = 10 * 60000;   // both halves show the last 10 minutes of lightning
export function createSplit({ X, O, paintRadar, newRadarState, addCanvasRadar, loadStrikes, strikeFeatures, strikeLayer, flowNow, hm, onExit }) {
  const $ = (id) => document.getElementById(id), none = () => ({ type: 'FeatureCollection', features: [] });
  let on = false, map = null, box = null, ready = false, moving = false, pool = null, style = null, radar = null, hadFc = false, tok = 0;
  const label = () => map.getStyle().layers.find(l => l.type === 'symbol' && l.layout && l.layout['text-field'])?.id;
  function build() {
    box = document.createElement('div'); box.id = 'splitWrap'; box.innerHTML = '<div id="mapB" aria-label="Observed radar and lightning"></div><div class="split-tag" id="splitTagA"></div><div class="split-tag fc" id="splitTagB"></div><div class="split-none hidden" id="splitNone"><b>Not happened yet</b><span>Pick an earlier start time with History to compare with what really happened.</span></div>';
    X.map.getContainer().after(box); layout(); style = X.styleUrl();
    map = new mapboxgl.Map({ container: 'mapB', style, center: X.map.getCenter(), zoom: X.map.getZoom(), attributionControl: false, dragRotate: false, pitchWithRotate: false, fadeDuration: 0 });
    map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-left'); map.touchZoomRotate.disableRotation();
    radar = newRadarState('radar-b'); radar.add = (co, m, st) => addCanvasRadar(co, m, st, m.getLayer('strikes-b') ? 'strikes-b' : m.getLayer('hoco-line') ? 'hoco-line' : label(), X.radarOpacity ? X.radarOpacity() : .85);
    map.on('style.load', () => { ready = true; radar.key = ''; layers(); sync(); });
    map.on('move', () => follow(map, X.map)); map.on('moveend', () => { if (on) sync(); }); X.map.on('move', () => { if (on) follow(X.map, map); });
  }
  const follow = (a, b) => { if (moving || !on) return; moving = true; try { b.jumpTo({ center: a.getCenter(), zoom: a.getZoom() }); } finally { moving = false; } };
  function layers() {
    const g = X.S.geo || none(), before = label(), src = map.getSource('hoco'); if (src) { src.setData(g); map.setPaintProperty('hoco-fill', 'fill-opacity', X.fillOp(X.S.geo)); }
    else { const f = ['==', ['get', 'feature_type'], 'polygon']; map.addSource('hoco', { type: 'geojson', data: g }); map.addLayer({ id: 'hoco-fill', type: 'fill', source: 'hoco', filter: f, paint: { 'fill-color': X.fillColor(), 'fill-opacity': X.fillOp(X.S.geo) } }, before);
      map.addLayer({ id: 'hoco-line', type: 'line', source: 'hoco', filter: f, paint: { 'line-color': X.mapIsDark() ? 'rgba(8,16,28,0.7)' : 'rgba(16,34,56,0.55)', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, .4, 8, 1.1], 'line-opacity': .8 } }, before);
      map.addSource('hoco-ref', { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' }); map.addLayer({ id: 'hoco-coast', type: 'line', source: 'hoco-ref', 'source-layer': 'water', layout: { 'line-join': 'round' }, paint: { 'line-color': X.outlineColor(), 'line-width': ['interpolate', ['linear'], ['zoom'], 3, .5, 6, .9, 9, 1.4] } }, before); }
    for (const id of ['hoco-fill', 'hoco-line']) map.setLayoutProperty(id, 'visibility', O.forecast ? 'visible' : 'none');
  }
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
    const strikes = (async () => { let g = none(); if (O.strikes && !future) { const a = flow.t * 1000 - LOOK, b = Math.min(flow.t * 1000 + 180 * 60000, Math.floor(Date.now() / 300000) * 300000), k = a + '|' + b; if (pool?.k !== k) pool = { k, p: loadStrikes(a, b).catch(() => []) }; const L = await pool.p; if (my !== tok || !on) return; g = strikeFeatures(L.filter(p => p.t >= t - LOOK && p.t < t), t, t - LOOK); }
      const s = map.getSource('strikes-b'); if (s) s.setData(g); else { map.addSource('strikes-b', { type: 'geojson', data: g }); map.addLayer(strikeLayer('strikes-b'), label()); } })();
    await Promise.all([strikes.catch(() => {}), future ? null : paintRadar(map, radar, t, playing).catch(() => {})]);
  }
  function exit() { if (!on) return; on = false; document.body.classList.remove('nc-split', 'split-side', 'split-big'); layout.key = ''; const A = X.map.getContainer(); A.removeAttribute('style'); if (box) box.classList.add('hidden'); X.map.resize(); $('obsSplit')?.setAttribute('aria-pressed', 'false'); O.fc = hadFc; onExit(); }
  function enter() { const [top, end] = clear(), view = X.map.unproject([innerWidth / 2, (top + end) / 2]), zoom = X.map.getZoom(); hadFc = !!O.fc; on = true; O.fc = true; document.body.classList.add('nc-split'); $('obsSplit')?.setAttribute('aria-pressed', 'true'); layout.key = ''; box?.classList.remove('hidden'); if (!map) build(); else { if (style !== X.styleUrl()) restyle(); layout(); follow(X.map, map); layers(); radar.key = ''; } X.map.jumpTo({ center: view, zoom: zoom - .5 }); }
  const restyle = () => { if (!map) return; style = X.styleUrl(); ready = false; map.setStyle(style, { diff: false }); };
  addEventListener('resize', () => { if (on) { layout(); sync(); } });
  return { enter, exit, sync, layout, active: () => on, geo: () => { if (on && ready) layers(); }, restyle: () => { if (on && style !== X.styleUrl()) restyle(); } };
}
