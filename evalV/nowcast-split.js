// Split view for the Nowcast: two or four maps of the same place, zoom and time. The sliders and play buttons that were there already move all of them. Three choices:
//   real   what really happened next to the forecast (radar and lightning, or the lightning amount)
//   both   lightning chance next to lightning amount
//   quad   both forecasts on top, and under each of them what really happened
// The page's own map is always one of them: the forecast on the right (or below).
const LOOK = 10 * 60000;   // radar and lightning: the last 10 minutes of lightning
const MODES = { real: [], both: ['chance'], quad: ['chance', 'chance-real', 'amount-real'] };
export function createSplit({ X, O, paintRadar, newRadarState, addCanvasRadar, loadStrikes, strikeFeatures, strikeLayer, flowNow, hm, onExit, pane, facts, lite, kind }) {
  const $ = (id) => document.getElementById(id), none = () => ({ type: 'FeatureCollection', features: [] });
  let on = false, mode = 'real', box = null, moving = false, pool = null, hadFc = false, was = null, tok = 0, mainTag = null; const panes = [];
  const proj = () => X.map.getProjection?.()?.name === 'globe' ? 'globe' : 'mercator';   // flat or 3D, always like the main map
  const label = (m) => m.getStyle().layers.find(l => l.type === 'symbol' && l.layout && l.layout['text-field'])?.id;
  const roles = () => mode === 'real' ? [lite() ? 'amount-real' : 'radar-real'] : MODES[mode], live = () => on ? panes.slice(0, roles().length) : [], isReal = (p) => p.role.endsWith('real');
  const div = (cls, html = '') => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; box.append(e); return e; };
  function frame() { box = document.createElement('div'); box.id = 'splitWrap'; X.map.getContainer().after(box); mainTag = div('split-tag fc'); mainTag.id = 'splitTagB'; mainTag.dot = div('split-dot hidden', '<i></i><b></b>'); X.map.on('styledata', later); X.map.on('data', (e) => { if (e.dataType === 'source' && !e.tile) later(); }); X.map.on('move', () => { if (on) follow(X.map); }); }
  function make(i) {
    const id = 'bcd'[i], p = { id, ready: false, style: X.styleUrl(), base: new Set(), have: new Map(), seen: new Map(), marks: [], role: roles()[i] || 'radar-real' }; p.el = div('split-map'); p.el.id = 'map' + id.toUpperCase(); p.tag = div('split-tag'); if (!i) p.tag.id = 'splitTagA'; p.dot = div('split-dot hidden', '<i></i><b></b>'); p.none = div('split-none hidden', '<b>Not happened yet</b><span>Pick an earlier start time with History to compare with what really happened.</span>'); panes[i] = p; layout();
    const m = p.map = new mapboxgl.Map({ container: p.el, style: p.style, center: X.map.getCenter(), zoom: X.map.getZoom(), attributionControl: false, projection: proj(), fadeDuration: 0 });
    m.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-left'); X.tiltable(proj() === 'globe', m);
    p.radar = newRadarState('radar-' + id); p.radar.add = (co, map, st) => addCanvasRadar(co, map, st, map.getLayer('hoco-line') ? 'hoco-line' : label(map), X.radarOpacity ? X.radarOpacity() : .85);
    m.on('style.load', () => { p.ready = true; p.radar.key = ''; p.base = new Set(m.getStyle().layers.map(l => l.id)); p.have.clear(); p.seen.clear(); mirror(p); sync(); m.once('render', () => { p.loaded = true; fit(p); follow(X.map); }); m.once('idle', () => { p.calm = true; labels(); }); });
    // the risk value under the pointer: the card at the pointer, a small mark with the same value at the same place on the other maps
    let raf = 0; const at = (e) => X.probeOn(e.point, m.getContainer().getBoundingClientRect()); m.on('mousemove', (e) => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; at(e); }); }); m.on('mouseout', () => X.probeOn(null)); m.on('click', (e) => { if (!e.originalEvent?.target?.closest?.('.nc-sv, .mapboxgl-marker, .mapboxgl-popup')) at(e); });
    p.size = size(p); m.on('move', () => follow(m)); m.on('moveend', () => { if (on) sync(); });
  }
  // sizes and storm labels wait for a map's first picture
  const size = (p) => p.el.clientWidth + 'x' + p.el.clientHeight, fit = (p) => { const s = size(p); if (p.loaded && p.size !== s) { p.size = s; p.radar.key = ''; p.map.resize(); } };
  const follow = (a) => { if (moving || !on) return; moving = true; try { const to = { center: a.getCenter(), zoom: a.getZoom(), pitch: a.getPitch(), bearing: a.getBearing() }; for (const m of [X.map, ...live().map(p => p.map)]) if (m && m !== a) m.jumpTo(to); } finally { moving = false; } };
  // Everything else on the main map (satellite, risk areas and their outlines, coasts, region boxes, severe tracks, flashes) is copied over as it is, in the same order, so that every switch works for all
  // maps. Radar, lightning and the coloured amounts are each map's own, in the places theirs have on the main map. The risk areas show on a chance map only; under the real lightning just their lines.
  let wait = 0; const later = () => { if (on && !wait) wait = setTimeout(() => { wait = 0; live().forEach(mirror); }, 60); };
  const SEEN = { chance: ['visible', 'visible'], 'chance-real': ['none', 'visible'], 'amount-real': ['none', 'none'] };
  function mirror(p) {
    if (!on || !p.ready) return; const { map, base, have, seen, id: s } = p; let S; try { S = X.map.getStyle(); } catch { return; } if (!S?.layers?.length) return; const own0 = { radar: 'radar-' + s, strikes: 'strikes-' + s, 'ens-field': 'ens-field-' + s, 'ens-line': 'ens-line-' + s }, want = new Set(), order = []; let next;
    for (let l of [...S.layers].reverse()) {
      if (base.has(l.id)) { next = l.id; continue; } if ((l.id === 'sim-strikes' && isReal(p)) || /^ens-real/.test(l.id)) continue; const own = own0[l.id]; if (own) { if (map.getLayer(own)) { order.push([own, next]); next = own; } continue; }
      const src = S.sources[l.source]; if (!src || src.type === 'canvas') continue; const vis = SEEN[p.role]?.[l.id === 'hoco-fill' ? 0 : l.id === 'hoco-line' ? 1 : 2]; if (vis) l = { ...l, layout: { ...l.layout, visibility: vis } }; want.add(l.id); const { data, ...rest } = src, k = JSON.stringify(rest), old = seen.get(l.source);
      if (old && old.k !== k) { for (const [id, h] of have) if (h.src === l.source) { if (map.getLayer(id)) map.removeLayer(id); have.delete(id); } if (map.getSource(l.source)) map.removeSource(l.source); seen.delete(l.source); }
      if (!map.getSource(l.source)) { map.addSource(l.source, { ...src }); seen.set(l.source, { k, data }); } else if (src.type === 'geojson' && seen.get(l.source).data !== data) { map.getSource(l.source).setData(data); seen.get(l.source).data = data; }
      const pl = JSON.stringify([l.paint, l.layout, l.filter]), h = have.get(l.id);
      if (!h || !map.getLayer(l.id)) map.addLayer(l, next && map.getLayer(next) ? next : undefined);
      else { if (h.pl !== pl) { for (const [n, v] of Object.entries(l.paint || {})) map.setPaintProperty(l.id, n, v); for (const [n, v] of Object.entries(l.layout || {})) map.setLayoutProperty(l.id, n, v); if (l.filter) map.setFilter(l.id, l.filter); } order.push([l.id, next]); }
      have.set(l.id, { pl, src: l.source }); next = l.id; }
    for (const [id, h] of [...have]) if (!want.has(id)) { if (map.getLayer(id)) map.removeLayer(id); have.delete(id); if (![...have.values()].some(o => o.src === h.src)) { if (map.getSource(h.src)) map.removeSource(h.src); seen.delete(h.src); } }
    const L = map.getStyle().layers.map(l => l.id); for (const [id, nx] of order) { const at = L.indexOf(id); if (nx && L[at + 1] !== nx && L.includes(nx)) { map.moveLayer(id, nx); L.splice(at, 1); L.splice(L.indexOf(nx), 0, id); } }
  }
  // the severe labels (hail, gusts, flooding, rotation), in the same places on every map
  function labels() { for (const p of panes) { p.marks.forEach(m => m.remove()); p.marks = []; } for (const p of live()) if (p.calm) for (const m of X.nowcast?.state?.marks || []) { const el = m.getElement().cloneNode(true); el.removeAttribute('style'); el.className = m.getElement().className.replace(/mapboxgl-\S+/g, '').trim(); el.style.zIndex = m.getElement().style.zIndex; const k = new mapboxgl.Marker({ element: el }).setLngLat(m.getLngLat()).addTo(p.map); let pop = null; el.addEventListener('click', (e) => { e.stopPropagation(); if (pop?.isOpen()) return pop.remove(); pop = new mapboxgl.Popup({ maxWidth: '290px', offset: 16, className: 'strikepop' }).setHTML(m.ncHtml || '').setLngLat(k.getLngLat()).addTo(p.map); }); p.marks.push(k); } }
  // the part of the screen no bar covers, from top to bottom
  function clear() { const h = innerHeight, edge = (id) => { const e = $(id); if (!e || e.classList.contains('hidden')) return h; const r = e.getBoundingClientRect(); return r.height ? r.top : h; }, r = document.querySelector('.topbar')?.getBoundingClientRect(); return [r && r.top < 30 && r.bottom < 200 ? r.bottom : 0, Math.min(edge('obsBar'), edge('dock')) - 4]; }
  // the same size for all, or they would not show the same place
  function layout() {
    if (!on) return; const w = innerWidth, h = innerHeight, A = X.map.getContainer(), [top, end] = clear(), quad = mode === 'quad', y0 = quad ? top + 6 : top, H = Math.max(200, end - y0), side = quad || Math.min(w / 2, H) >= Math.min(w, H / 2), big = side && w >= 860 && !quad;
    let a, b, c, d; if (quad) { a = [0, y0, w / 2, H / 2]; b = [w / 2, y0, w / 2, H / 2]; c = [0, y0 + H / 2, w / 2, H / 2]; d = [w / 2, y0 + H / 2, w / 2, H / 2]; } else if (side) { const y = big ? 0 : top, q = big ? h : H; a = [0, y, w / 2, q]; b = [w / 2, y, w / 2, q]; } else { a = [0, top, w, H / 2]; b = [0, top + H / 2, w, H / 2]; }
    const key = [mode, panes.length, a, b, c, d].join('|'); if (layout.key === key) return; layout.key = key; const n = roles().length, cells = [a, c, d], ty = quad ? 6 : big ? (document.querySelector('.topbar')?.getBoundingClientRect().bottom || 70) + 10 : 8;
    const put = (e, r) => Object.assign(e.style, { left: r[0] + 'px', top: r[1] + 'px', width: r[2] + 'px', height: r[3] + 'px', right: 'auto', bottom: 'auto' }), tag = (e, r) => Object.assign(e.style, { left: r[0] + (quad ? 6 : r[2] / 2) + 'px', top: r[1] + ty + 'px', maxWidth: r[2] - 12 + 'px' });
    panes.forEach((p, i) => { const show = i < n; for (const e of [p.el, p.tag]) e.classList.toggle('hidden', !show); if (!show) { p.none.classList.add('hidden'); p.dot.classList.add('hidden'); return; } put(p.el, cells[i]); p.el.style.setProperty('--lift', (big ? h - end : 8) + 'px'); tag(p.tag, cells[i]); Object.assign(p.none.style, { left: cells[i][0] + cells[i][2] / 2 + 'px', top: cells[i][1] + cells[i][3] / 2 + 'px' }); });
    put(A, b); tag(mainTag, b); for (const [k, v] of [['split-side', side], ['split-big', big], ['split-quad', quad]]) document.body.classList.toggle(k, v); live().forEach(fit); X.map.resize(); follow(X.map);
  }
  const lead2 = (l) => l < 60 ? l + ' min' : Math.floor(l / 60) + 'h' + (l % 60 ? ' ' + l % 60 : '');
  async function sync(playing = false) {
    if (!on) return; const flow = flowNow(); if (!flow) { if (!X.S.nowcast || !O.radar || !O.fc) exit(); return; } roles().forEach((r, i) => { if (!panes[i]) make(i); if (panes[i].role !== r) { panes[i].role = r; panes[i].radar.key = ''; mirror(panes[i]); } }); layout(); if (O.t == null) return;
    const t = O.t, lead = Math.round((t - flow.t * 1000) / 60000), future = t > Date.now() - 4 * 60000, my = ++tok; X.nowcast?.follow?.(Math.max(0, Math.round((t - (X.nowcast.state.r?.T ?? flow.t) * 1000) / 300000)));
    if (mode === 'real' && !lite()) { panes[0].tag.innerHTML = `<b>Observed</b> ${hm(t)}`; mainTag.innerHTML = lead > 0 ? `<b><span class="o-lg">Radar </span>Nowcast</b> ${hm(t)} <i>+${lead2(lead)}</i>` : `<b><span class="o-lg">Radar </span>Nowcast</b> start ${hm(t)}`; panes[0].none.classList.toggle('hidden', !future); pane(null, panes[0]); }
    amount();
    await Promise.all(live().map(async (p) => { if (!p.ready) return; const m = p.map, r = isReal(p), rid = 'radar-' + p.id, sid = 'strikes-' + p.id, off = r && future; p.radar.fc = !r; if (m.getLayer(rid)) m.setLayoutProperty(rid, 'visibility', off ? 'none' : 'visible');
      const strikes = (async () => { let g = none(); if (O.strikes && r && !future) { const a = flow.t * 1000 - LOOK, b = Math.min(flow.t * 1000 + 180 * 60000, Math.floor(Date.now() / 300000) * 300000), k = a + '|' + b; if (pool?.k !== k) pool = { k, p: loadStrikes(a, b).catch(() => []) }; const L = await pool.p; if (my !== tok || !on) return; g = strikeFeatures(L.filter(q => q.t >= t - LOOK && q.t < t), t, t - LOOK); }
        const s = m.getSource(sid); if (s) s.setData(g); else { m.addSource(sid, { type: 'geojson', data: g }); m.addLayer(strikeLayer(sid), label(m)); } })();
      await Promise.all([strikes.catch(() => {}), off ? null : paintRadar(m, p.radar, t, playing).catch(() => {})]); if (m.getLayer(rid) && X.radarOpacity) m.setPaintProperty(rid, 'raster-opacity', X.radarOpacity()); })); later();
  }
  // the coloured amounts (or where lightning really came), and the words on every map
  function amount() {
    if (!on || !lite()) return false; const F = facts(); if (!F) return false; const say = (e, name, key, score = '') => { const h = `<b>${name}</b> <span class="o-lg">${F.when}</span>${key}${score ? `<small class="tag-score">${score}</small>` : ''}`; if (e.last !== h) { e.innerHTML = h; e.last = h; } };
    for (const p of live()) { if (p.ready) pane(p.role, p, ['radar-' + p.id, 'strikes-' + p.id, 'hoco-line', 'hoco-coast'].find(i => p.map.getLayer(i)) || label(p.map)); p.none.classList.toggle('hidden', !(isReal(p) && F.late)); if (p.role === 'chance') say(p.tag, mode === 'quad' ? 'Chance expected' : 'Lightning chance', F.keyC, F.scoreC); else if (p.role === 'chance-real') say(p.tag, 'Lightning came', F.keyN); else say(p.tag, mode === 'quad' ? 'Density observed' : 'Observed lightning', mode === 'quad' ? '' : F.keyA); }
    say(mainTag, mode === 'quad' ? 'Density expected' : mode === 'both' ? 'Lightning density' : 'Expected lightning', F.keyA, F.scoreA); return true;
  }
  function twin(props, point, bx) { if (!box) return; const all = [{ dot: mainTag.dot, el: X.map.getContainer() }, ...panes]; if (!on || !props || !point || !bx) return all.forEach(p => p.dot.classList.add('hidden')); const r = X.riskOf(props), b = X.bandFor(r), use = new Set([all[0], ...live()]);
    for (const p of all) { const o = p.el.getBoundingClientRect(), here = Math.abs(bx.left - o.left) + Math.abs(bx.top - o.top) < 2, d = p.dot; if (here || !use.has(p)) { d.classList.add('hidden'); continue; } d.style.left = o.left + point.x + 'px'; d.style.top = o.top + point.y + 'px'; d.lastChild.textContent = r < 1 ? '<1%' : Math.round(r) + '%'; d.firstChild.style.background = b ? b.fill : '#fff'; d.classList.remove('hidden'); } }
  // another choice: chance next to amount and the four maps need the amount on the main map
  function set(m) { if (!MODES[m] || (on && m === mode)) return; const d = (mode === 'quad') - (m === 'quad'); mode = m; if (!on) return; if (d) { step -= .5 * d; X.map.jumpTo({ zoom: X.map.getZoom() + .5 * d }); } if (m !== 'real') { was ??= lite() ? 'amount' : 'chance'; if (!lite()) kind('amount'); } else if (was) { const k = was; was = null; kind(k); } layout.key = ''; picker(); later(); sync().then(labels); labels(); }
  const picker = () => { const e = $('splitMode'); if (e) { e.classList.toggle('hidden', !on); e.value = mode; } };
  function exit() { if (!on) return; const back = was; twin(); on = false; was = null; labels(); document.body.classList.remove('nc-split', 'split-side', 'split-big', 'split-quad'); layout.key = ''; X.map.getContainer().removeAttribute('style'); box?.classList.add('hidden'); X.map.resize(); X.map.jumpTo({ zoom: X.map.getZoom() + step }); step = .5; $('obsSplit')?.setAttribute('aria-pressed', 'false'); picker(); O.fc = hadFc; mode = 'real'; if (back) kind(back); onExit(); }
  let step = .5;
  function enter() { const [top, end] = clear(), view = X.map.unproject([innerWidth / 2, (top + end) / 2]), zoom = X.map.getZoom(); hadFc = !!O.fc; on = true; O.fc = true; document.body.classList.add('nc-split'); $('obsSplit')?.setAttribute('aria-pressed', 'true'); layout.key = ''; if (!box) { frame(); for (const i of ['obsBar', 'dock']) if ($(i)) watch.observe($(i)); } box.classList.remove('hidden'); picker(); if (!panes[0]) make(0); projection(); for (const p of panes) if (p.map && p.style !== X.styleUrl()) restyle(p); layout(); live().forEach(mirror); labels(); panes.forEach(p => { p.radar.key = ''; }); X.map.jumpTo({ center: view, zoom: zoom - step }); }
  function projection() { let ch = false; for (const p of panes) if (p.map && p.map.getProjection().name !== proj()) { p.map.setProjection(proj()); X.tiltable(proj() === 'globe', p.map); p.radar.key = ''; ch = true; } if (ch && on) { follow(X.map); sync(); } }
  const restyle = (p) => { p.style = X.styleUrl(); p.ready = false; p.map.setStyle(p.style, { diff: false }); };
  addEventListener('resize', () => { if (on) { layout(); sync(); } }); let bars = 0; const watch = new ResizeObserver(() => { if (on && !bars) bars = setTimeout(() => { bars = 0; layout(); }, 60); });
  return { set, mode: () => mode, amount, enter, exit, sync, layout, active: () => on, geo: later, labels, twin, projection, restyle: () => { if (on) for (const p of panes) if (p.map && p.style !== X.styleUrl()) restyle(p); } };
}
