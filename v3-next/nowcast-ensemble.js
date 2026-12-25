// The ensemble view: 20 versions of the Radar Nowcast as postage stamps of one area, all at the time of the radar slider, next to the big map. Tap one and the big map shows that version. The area is the
// middle of the big map: move the map (or search a place) and the stamps follow. Wide screens: map left, stamps right. Phones: map on top, stamps below in two rows to swipe, or all of them over the whole screen.
import { zaps, strikesAt } from './radar-nowcast.js?v=15';
const SIZES = [100, 200, 400], NEAR = 20;
export function createEnsemble({ X, O, renderRadarCanvas, mainFlow, hm, redraw, onExit }) {
  const $ = (id) => document.getElementById(id), D = Math.PI / 180; let on = false, box = null, sel = 0, size = 200, order = 'number', all = false, root = null, list = null, hadFc = false, baseMap = null, baseKey = '', baseCv = null, tok = 0, geom = '', stamps = [], busy = null, again = false, view = null, asked = null, rank = null;
  try { size = SIZES.includes(+localStorage.getItem('hocoEnsSize')) ? +localStorage.getItem('hocoEnsSize') : 200; } catch { /* private mode */ }
  const small = () => innerWidth < 860;
  // ---- the versions. Number 0 is the main one, the others move everything a little differently and have their own new storms
  const flowOf = (m) => m.flow ??= m.z ? { ...root, root, id: m.z, mem: m, rain: m.rain, sim: simOf(m) } : root;
  function simOf(m) { const F = root, c = Math.cos(m.a) * m.s - 1, k = Math.sin(m.a) * m.s, out = [], n = F.simOld ?? 0, my = (a) => Math.asinh(Math.tan(a * D)); for (let i = 0; i < n; i += 3) { const la = F.sim[i], lo = F.sim[i + 1], t = F.sim[i + 2]; if (m.dz < 0 && ((i * 7919 + m.z * 104729) % 1000) / 1000 < -.12 * m.dz) continue; const q = Math.max(0, Math.min(F.nr - 1, Math.floor((F.yN - my(la)) / F.step))) * F.nc + Math.max(0, Math.min(F.nc - 1, Math.floor((lo - F.W) / F.dlon))), u = F.u[q] * t / 15, v = F.v[q] * t / 15, dx = u * c - v * k, dy = u * k + v * c; out.push(la - dy * F.step / D * Math.cos(la * D), lo + dx * F.dlon, t); } return out.concat(zaps(m.rain)); }
  const pick = (F) => { if (!on || !sel || F !== root || !list) return F; const m = list.find(q => q.z === sel); return m ? flowOf(m) : F; };
  function need() { const F = mainFlow(); if (!F) return false; if (F === root && list) return true; if (F !== root) { root = F; list = null; rank = null; } if (asked !== F) { asked = F; X.nowcast.askEns?.(); note('Working out 20 versions…'); } return false; }
  function got(ens) { if (!on) return; if (mainFlow() !== root) { asked = null; return need(); } if (!ens) { note('The versions could not be made for this time. Pick another start time.'); return; } list = [{ z: 0 }, ...ens]; rank = null; note(''); geom = ''; if (sel && !list.some(m => m.z === sel)) sel = 0; build(); count(); sync(); if (sel) redraw(); }
  const note = (t) => { const e = $('ensNote'); if (e) { e.textContent = t; e.classList.toggle('hidden', !t); } };
  // ---- the pane
  function make() {
    box = document.createElement('section'); box.id = 'ensPane'; box.setAttribute('aria-label', '20 versions of the Radar Nowcast');
    box.innerHTML = `<div class="ens-head"><div class="ens-say"><b id="ensCount">20 versions</b><small id="ensSub"></small></div><div class="ens-tools"><div class="ens-seg" role="group" aria-label="Size of the area">${SIZES.map(s => `<button type="button" data-size="${s}">${s} km</button>`).join('')}</div><div class="ens-seg" role="group" aria-label="Order"><button type="button" data-order="number">1–20</button><button type="button" data-order="active">Quiet to active</button></div><button type="button" class="btn sm" id="ensAll" aria-expanded="false">See all</button><button type="button" class="btn icon sm" id="ensClose" aria-label="Close the 20 versions">✕</button></div></div><div class="ens-note hidden" id="ensNote" role="status"></div><div class="ens-grid" id="ensGrid"></div>`;
    document.body.append(box); const h = document.createElement('div'); h.id = 'ensBase'; h.setAttribute('aria-hidden', 'true'); document.body.append(h); const t = document.createElement('div'); t.className = 'split-tag fc'; t.id = 'ensTag'; document.body.append(t);
    box.querySelectorAll('[data-size]').forEach(b => b.onclick = () => { size = +b.dataset.size; try { localStorage.setItem('hocoEnsSize', size); } catch { /* private mode */ } marks(); area(); });
    box.querySelectorAll('[data-order]').forEach(b => b.onclick = () => { order = b.dataset.order; marks(); place(); });
    $('ensAll').onclick = () => { all = !all; geom = ''; layout(); sync(); }; $('ensClose').onclick = () => exit();
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); if (all) $('ensAll').click(); else exit(); } });
    X.map.on('moveend', () => { if (on) area(); }); let wait = 0; $('ensGrid').addEventListener('scroll', () => { if (!wait) wait = setTimeout(() => { wait = 0; sync(); }, 80); }, { passive: true });   // stamps are drawn when they come into view
  }
  const marks = () => { box.querySelectorAll('[data-size]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.size === size)); box.querySelectorAll('[data-order]').forEach(b => b.setAttribute('aria-pressed', b.dataset.order === order)); };
  function build() { const g = $('ensGrid'); if (stamps.length) return place(); for (let z = 0; z < 20; z++) { const b = document.createElement('button'); b.type = 'button'; b.className = 'ens-stamp'; b.dataset.z = z; b.innerHTML = `<canvas></canvas><span class="ens-no">${z ? z + 1 : 'Main'}</span><span class="ens-tag"></span>`; b.onclick = () => choose(z); g.append(b); stamps.push({ z, el: b, cv: b.firstChild, rc: document.createElement('canvas') }); } geom = ''; layout(); place(); }
  function choose(z) { sel = z; if (all && small()) { all = false; geom = ''; layout(); } place(); tag(); redraw(); stamps.find(s => s.z === z)?.el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }
  const strikesIn = (m, b, t = 180) => { const s = flowOf(m).sim; let n = 0; for (let i = 0; i < s.length; i += 3) if (s[i + 2] <= t && s[i] > b.s && s[i] < b.n && s[i + 1] > b.w && s[i + 1] < b.e) n++; return n; };
  function ranks() { if (rank || !list || !view) return rank; const q = list.map(m => ({ z: m.z, n: strikesIn(m, view) + 3 * m_rain(m) })).sort((a, b) => a.n - b.n || a.z - b.z); return rank = { order: q.map(o => o.z), quiet: q[0].z, active: q.at(-1).n > q[0].n ? q.at(-1).z : -1 }; }
  const m_rain = (m) => flowOf(m).rain.filter(s => s.la > view.s && s.la < view.n && s.lo > view.w && s.lo < view.e).length;
  function place() { const R = ranks(); if (!R) return; for (const s of stamps) { s.el.style.order = order === 'active' ? R.order.indexOf(s.z) : s.z; s.el.setAttribute('aria-pressed', s.z === sel); const t = R.active < 0 ? '' : s.z === R.quiet ? 'Quietest' : s.z === R.active ? 'Most active' : ''; s.el.lastChild.textContent = t; s.el.setAttribute('aria-label', `${s.z ? 'Version ' + (s.z + 1) : 'Main version'}${t ? ', ' + t.toLowerCase() : ''}: show on the big map`); } }
  function tag() { const e = $('ensTag'); if (!e) return; const R = rank, t = R && sel === R.quiet ? ' · quietest' : R && sel === R.active ? ' · most active' : ''; e.innerHTML = `<b>${sel ? 'Version ' + (sel + 1) : 'Main version'}</b>${t}`; }
  // ---- how many versions bring lightning to the middle of the area
  function count() {
    if (!list || !view || O.t == null) return; const c = X.map.getCenter(), lead = Math.max(0, Math.round((O.t - root.t * 1000) / 60000)), by = lead >= 10 ? lead : 180, kx = 111.2 * Math.cos(c.lat * D); let n = 0;
    for (const m of list) { const s = flowOf(m).sim; for (let i = 0; i < s.length; i += 3) if (s[i + 2] <= by && Math.abs(s[i] - c.lat) < .2 && ((s[i] - c.lat) * 111.2) ** 2 + ((s[i + 1] - c.lng) * kx) ** 2 < NEAR * NEAR) { n++; break; } }
    $('ensCount').textContent = `${n} of 20 bring lightning`; $('ensSub').textContent = `within ${NEAR} km of ${X.nearestPlace(c.lat, c.lng)} by ${hm(root.t * 1000 + by * 60000)}`;
  }
  // ---- sizes. Wide: as big as they can be with all 20 in view. Phone: two rows to swipe, or three across over the whole screen
  function layout() {
    if (!on) return; const w = innerWidth, h = innerHeight, sm = small(), A = X.map.getContainer(), edge = (id) => { const e = $(id); if (!e || e.classList.contains('hidden')) return h; const r = e.getBoundingClientRect(); return r.height ? r.top : h; }, tb = document.querySelector('.topbar')?.getBoundingClientRect(), top = tb && tb.top < 30 && tb.bottom < 200 ? tb.bottom + 8 : 8, end = Math.min(edge('obsBar'), edge('dock')) - 8;
    const wide = sm ? 0 : Math.round(Math.min(w * .6, Math.max(520, w * .56))), H = end - top, mapH = sm ? (all ? 0 : Math.round(Math.max(150, H * .46))) : 0, key = [w, h, top, end, all, sm].join(); if (key === geom) return; geom = key;
    document.body.classList.toggle('ens-small', sm); document.body.classList.toggle('ens-all', sm && all); $('ensAll').hidden = !sm; $('ensAll').textContent = all ? 'Show map' : 'See all'; $('ensAll').setAttribute('aria-expanded', String(all));
    const set = (e, o) => { for (const k in o) e.style[k] = typeof o[k] === 'number' ? o[k] + 'px' : o[k]; };
    if (sm) { set(A, { left: 0, top: top - 8, width: w, height: Math.max(150, mapH) + 8, right: 'auto', bottom: 'auto' }); set(box, { left: 0, top: all ? top : top + mapH, width: w, height: all ? H : H - mapH }); }
    else { set(A, { left: 0, top: 0, width: w - wide, height: h, right: 'auto', bottom: 'auto' }); set(box, { left: w - wide, top, width: wide - 10, height: H }); document.documentElement.style.setProperty('--ens-w', wide + 'px'); }
    const m = A.getBoundingClientRect(); set($('ensTag'), { left: m.left + m.width / 2, top: sm ? m.top + 10 : top + 4 }); $('ensTag').classList.toggle('hidden', sm && all);
    const g = $('ensGrid'), gr = g.getBoundingClientRect(), gap = 6, gw = box.clientWidth - 20, gh = Math.max(90, box.getBoundingClientRect().bottom - gr.top - 16); let s;
    if (sm && !all) { s = Math.max(84, Math.floor((gh - gap) / 2)); g.style.gridTemplateRows = `repeat(2, ${s}px)`; g.style.gridTemplateColumns = ''; g.style.gridAutoColumns = s + 'px'; g.style.gridAutoFlow = 'column'; }
    else { let c = 3; if (sm) s = Math.floor((g.clientWidth - 6 - 2 * gap) / 3); else { s = 0; for (let q = 3; q <= 10; q++) { const r = Math.ceil(20 / q), v = Math.min((gw - (q - 1) * gap) / q, (gh - (r - 1) * gap) / r); if (v > s) { s = v; c = q; } } s = Math.max(84, Math.floor(s)); } g.style.gridTemplateRows = ''; g.style.gridAutoFlow = 'row'; g.style.gridAutoColumns = ''; g.style.gridTemplateColumns = `repeat(${c}, ${s}px)`; g.style.gridAutoRows = s + 'px'; }
    g.dataset.s = s; for (const q of stamps) { q.el.style.width = q.el.style.height = s + 'px'; q.key = ''; } X.map.resize(); baseKey = ''; if (view) area();
  }
  // ---- the area, a square around the middle of the big map, and its background
  function area() {
    const c = X.map.getCenter(), dy = size / 222.4, dx = dy / Math.cos(c.lat * D); view = { n: c.lat + dy, s: c.lat - dy, w: c.lng - dx, e: c.lng + dx, c: [c.lng, c.lat] }; rank = null; frame(); count(); place(); tag(); base(); sync();
  }
  function frame() { const m = X.map; if (!m.isStyleLoaded() && !m.getSource('hoco')) return; const g = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: view && on ? [[[view.w, view.n], [view.e, view.n], [view.e, view.s], [view.w, view.s], [view.w, view.n]]] : [] } }; if (m.getSource('ens-box')) return m.getSource('ens-box').setData(g); m.addSource('ens-box', { type: 'geojson', data: g }); m.addLayer({ id: 'ens-box-c', type: 'line', source: 'ens-box', paint: { 'line-color': '#fff', 'line-width': 4, 'line-opacity': .8 } }); m.addLayer({ id: 'ens-box', type: 'line', source: 'ens-box', paint: { 'line-color': '#1d56ba', 'line-width': 2 } }); }
  function base() {
    const s = +$('ensGrid').dataset.s || 120, style = X.styleUrl(), key = [s, size, style, view.c.map(v => v.toFixed(3))].join(); if (key === baseKey) return; baseKey = key; const el = $('ensBase'); el.style.width = el.style.height = s + 'px'; const zoom = Math.log2(360 * s / (512 * (view.e - view.w)));
    const take = () => { if (baseKey !== key || !on) return; const cv = document.createElement('canvas'), c = baseMap.getCanvas(); cv.width = c.width; cv.height = c.height; cv.getContext('2d').drawImage(c, 0, 0); baseCv = cv; stamps.forEach(q => q.key = ''); sync(); };
    if (!baseMap) { baseMap = new mapboxgl.Map({ container: 'ensBase', style, center: view.c, zoom, interactive: false, attributionControl: false, projection: 'mercator', preserveDrawingBuffer: true, fadeDuration: 0 }); baseMap.styleKey = style; baseMap.on('style.load', () => { for (const l of baseMap.getStyle().layers) if (l.type === 'symbol' && !/settlement|place/.test(l.id)) baseMap.setLayoutProperty(l.id, 'visibility', 'none'); }); }   // only towns, no big names of countries
    else { baseMap.resize(); if (baseMap.styleKey !== style) { baseMap.setStyle(style, { diff: false }); baseMap.styleKey = style; } baseMap.jumpTo({ center: view.c, zoom }); }
    baseMap.once('idle', take);
  }
  // ---- drawing: one after another, so the page stays quick, and only the last wish counts
  async function sync(playing = false) {
    if (!on) return; if (!mainFlow()) { if (!X.S.nowcast || !O.radar || !O.fc) exit(); return; } layout(); X.nowcast?.follow?.(Math.max(0, Math.round((O.t - mainFlow().t * 1000) / 300000))); if (!need() || !view || O.t == null) return; count(); if (busy) { again = true; return busy; }
    busy = (async () => { do { again = false; const t = O.t, my = ++tok; for (const q of [...stamps].sort((a, b) => (+a.el.style.order || 0) - (+b.el.style.order || 0))) { if (again || !on || !list) break; const r = q.el.getBoundingClientRect(), g = $('ensGrid').getBoundingClientRect(); if (r.right < g.left - 200 || r.left > g.right + 200 || r.top > g.bottom + 200 || r.bottom < g.top - 200) { q.key = ''; continue; } await stamp(q, t); if (!(q.z % 4)) await new Promise(f => setTimeout(f)); } } while (again && on); })().finally(() => { busy = null; }); return busy;
  }
  async function stamp(q, t) {
    const m = list.find(o => o.z === q.z), s = +$('ensGrid').dataset.s || 120, dpr = Math.min(2, Math.ceil(devicePixelRatio || 1)), n = Math.round(s * dpr), F = flowOf(m), lead = Math.round((t - F.t * 1000) / 60000), key = [t, F.t, n, size, view.c, X.radarOpacity?.(), O.strikes, baseCv ? 1 : 0, baseKey].join('|'); if (q.key === key && q.flow === F) return;
    const fc = lead > 0 ? { flow: F, base: F.t * 1000, lead } : null, dn = Math.min(n, 260); await renderRadarCanvas(q.rc, { lng: view.w, lat: view.n }, { lng: view.e, lat: view.s }, dn, dn, fc ? t : F.t * 1000, Math.log2(360 * dn / (512 * (view.e - view.w))) + .5, null, null, fc); if (!on) return;
    if (q.cv.width !== n) q.cv.width = q.cv.height = n; const g = q.cv.getContext('2d'); g.clearRect(0, 0, n, n); if (baseCv) g.drawImage(baseCv, 0, 0, n, n); g.globalAlpha = X.radarOpacity ? X.radarOpacity() : .85; g.imageSmoothingEnabled = dn < n; g.drawImage(q.rc, 0, 0, n, n); g.globalAlpha = 1;
    const my = (a) => Math.asinh(Math.tan(a * D)), y0 = my(view.n), y1 = my(view.s), X1 = (lo) => (lo - view.w) / (view.e - view.w) * n, Y1 = (la) => (y0 - my(la)) / (y0 - y1) * n;
    if (fc && O.strikes) for (const p of strikesAt(F.sim, lead).features) { const [lo, la] = p.geometry.coordinates; if (la < view.s || la > view.n || lo < view.w || lo > view.e) continue; g.beginPath(); g.arc(X1(lo), Y1(la), (s < 110 ? 1.1 : 1.4) * dpr, 0, 7); g.lineWidth = .9 * dpr; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = '#7a1fe0'; g.fill(); }
    const a = n / 2, l = 5 * dpr; g.lineWidth = 1.5 * dpr; g.strokeStyle = '#0d1b2e'; g.beginPath(); g.moveTo(a - l, a); g.lineTo(a + l, a); g.moveTo(a, a - l); g.lineTo(a, a + l); g.stroke(); q.key = key; q.flow = F;
  }
  function enter() {
    const cam = X.map.getCenter(), z = X.map.getZoom(), pad = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0; hadFc = !!O.fc; on = true; O.fc = true; sel = 0; all = false; document.body.classList.add('nc-ens'); $('obsEns')?.setAttribute('aria-pressed', 'true'); if (!box) make(); box.classList.remove('hidden'); $('ensTag').classList.remove('hidden'); geom = ''; marks(); build(); X.map.jumpTo({ center: z < 7 && busiest(cam) || cam, zoom: Math.max(z, 5.6) }); layout(); area();
  }
  // start where the main version has the most lightning in what is on the big map, unless somebody has zoomed in on a place
  function busiest(c) { const F = mainFlow(), b = X.map.getBounds(), H = new Map(); if (!F) return null; for (let i = 0; i < F.sim.length; i += 3) { const la = F.sim[i], lo = F.sim[i + 1]; if (la < b.getSouth() || la > b.getNorth() || lo < b.getWest() || lo > b.getEast()) continue; const k = Math.round(la * 1.5) + '|' + Math.round(lo); H.set(k, (H.get(k) || 0) + 1); } let best = null, n = 0; for (const [k, v] of H) { const [a, o] = k.split('|').map(Number); let s = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) s += H.get((a + i) + '|' + (o + j)) || 0; if (s > n) { n = s; best = { lng: o, lat: a / 1.5 }; } } return best; }
  function exit() {
    if (!on) return; on = false; sel = 0; document.body.classList.remove('nc-ens', 'ens-small', 'ens-all'); X.map.getContainer().removeAttribute('style'); box?.classList.add('hidden'); $('ensTag')?.classList.add('hidden'); for (const i of ['ens-box-c', 'ens-box']) if (X.map.getLayer(i)) X.map.removeLayer(i); if (X.map.getSource('ens-box')) X.map.removeSource('ens-box'); X.map.resize(); $('obsEns')?.setAttribute('aria-pressed', 'false'); O.fc = hadFc; root = list = asked = null; onExit();
  }
  addEventListener('resize', () => { if (on) { geom = ''; layout(); sync(); } });
  return { enter, exit, sync, pick, got, layout, active: () => on, style: () => { if (on) { frame(); baseKey = ''; if (view) base(); } }, id: () => sel };
}
