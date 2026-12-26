// "Possible new storms (Met Office UKV)": a dashed outline on the chance map, on by default. It marks where that model sees a real risk within the 3 hours, the Nowcast's own chance is still under 30% and nothing has developed yet (possible() in
// nowcast-second.js). It says "possible" because lightning came somewhere inside in 4 of 5 past starts, but over only 18% of the area. The chances themselves are not changed by it.
import { contours } from './vendor-d3-contour.js';
const IDS = ['nc-poss-text', 'nc-poss-case', 'nc-poss'], none = { type: 'FeatureCollection', features: [] }, R = Math.PI / 180, my = (a) => Math.asinh(Math.tan(a * R));
export const TEXT = 'Possible new storms (Met Office UKV)';
export function outline(g, nc, nr, [w, n, e, s]) { if (!g || !g.includes(1)) return none; const a = new Float32Array((nc + 2) * (nr + 2)), b = new Float32Array(a.length), M = nc + 2; for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) a[(r + 1) * M + c + 1] = g[r * nc + c];
  for (let r = 1; r <= nr; r++) for (let c = 1; c <= nc; c++) { let v = 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) v += a[(r + y) * M + c + x] * (y ? 1 : 2) * (x ? 1 : 2); b[r * M + c] = v / 16; }
  const top = my(n), low = my(s), ll = ([x, y]) => [+(w + (x - 1) / nc * (e - w)).toFixed(4), +(Math.atan(Math.sinh(top - (y - 1) / nr * (top - low))) / R).toFixed(4)];
  return { type: 'FeatureCollection', features: contours().size([M, nr + 2]).thresholds([.5])(b)[0].coordinates.map(p => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: p.map(q => q.map(ll)) } })) }; }

export function createPossible({ X, changed }) {
  const KEY = 'hocoPossible'; let on = true, at = null, data = none, wait = false; try { on = localStorage.getItem(KEY) !== '0'; } catch (e) {}
  const clear = () => { at = null; const m = X.map; for (const i of IDS) if (m.getLayer(i)) m.removeLayer(i); if (m.getSource('nc-poss')) m.removeSource('nc-poss'); };
  // r: the Nowcast on the map; t: the time on the slider (seconds). Not drawn for the past, before the start
  function show(t, r) { const m = X.map, g = r?.possible; if (!on || !X.S.nowcast || !g || !r.dim || t < r.T - 300) { if (at || m.getSource('nc-poss')) clear(); return; } const dark = !!X.dark?.() || document.documentElement.dataset.theme === 'dark';
    if (at?.g === g && at.dark === dark && m.getSource('nc-poss')) return; if (at?.g !== g) data = outline(g, r.dim[2], r.dim[3], r.box); if (!m.isStyleLoaded() && !m.getSource('hoco')) { if (!wait) { wait = true; m.once('idle', () => { wait = false; changed?.(); }); } return; } clear(); at = { g, dark }; if (!data.features.length) return;
    const under = m.getLayer('strikes') ? 'strikes' : undefined, ink = dark ? '#eef2ff' : '#14213d', edge = dark ? '#10192a' : '#fff', line = { type: 'line', source: 'nc-poss', layout: { 'line-join': 'round' } }; m.addSource('nc-poss', { type: 'geojson', data });
    m.addLayer({ ...line, id: 'nc-poss-case', paint: { 'line-color': edge, 'line-width': 4.4, 'line-opacity': .8 } }, under); m.addLayer({ ...line, id: 'nc-poss', paint: { 'line-color': ink, 'line-width': 2, 'line-dasharray': [2.4, 1.8] } }, under);
    if (m.getStyle()?.glyphs) m.addLayer({ id: 'nc-poss-text', type: 'symbol', source: 'nc-poss', layout: { 'text-field': TEXT, 'text-size': 12, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'], 'text-max-width': 12 }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, under); }
  X.map.on('style.load', () => { at = null; changed?.(); });
  X.map.on('styledata', () => { if (on && at && data.features.length && !X.map.getSource('nc-poss')) changed?.(); });   // a change of style can take the outline away without a style.load
  return { show, has: () => X.S.region === 'England', get on() { return on; }, get any() { return on && !!at && data.features.length > 0; }, set(v) { on = v; try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) {} if (!v) clear(); changed?.(); } };
}
