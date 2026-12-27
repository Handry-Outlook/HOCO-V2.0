// The map layer "Met Office UKV lightning": where that model has lightning in the clock hour of the time slider. It counts flashes in 2 km squares by the hour, not single strikes, so it is drawn as an outline (a flash
// or more) with dots where there are most (five or more in a square). All squares filled hid the chance map. One small file a run for the England and Scotland maps, made with the ones of nowcast-second.js.
import { contours } from './vendor-d3-contour.js';
import * as SE from './nowcast-second.js?v=12';
const W = -10.234, N = 60, D = .03, HEAD = 10, R = Math.PI / 180, IDS = ['nc-model-case', 'nc-model', 'nc-model-dot'], top = Math.asinh(Math.tan(N * R)), lon = (x) => W + D * x, lat = (y) => Math.atan(Math.sinh(top - D * R * y)) / R;
export const parse = async (stream) => { const b = new Uint8Array(await new Response(stream.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), v = new DataView(b.buffer), k = b[4], nc = v.getUint16(6, true), nr = v.getUint16(8, true); return b.length === HEAD + k * nc * nr ? { t0: v.getUint32(0, true), k, nc, nr, at: (i) => b.subarray(HEAD + i * nc * nr, HEAD + (i + 1) * nc * nr) } : null; };
export const load = (T, get) => T - 3.55 * 3600 < SE.FIRST ? SE.past(T, 'layer-', undefined, get, parse) : SE.load(T, 'layer-', get, parse);
// the outline and the dots of one hour
export function shapes(g, nc, nr) { const F = { type: 'FeatureCollection', features: [] }, on = Float32Array.from(g, v => v ? 1 : 0); if (!on.includes(1)) return F;
  const K = [.06, .24, .4, .24, .06], blur = (a, sx, sy) => { const o = new Float32Array(a.length); for (let y = 0; y < nr; y++) for (let x = 0; x < nc; x++) { let s = 0; for (let i = -2; i <= 2; i++) { const p = x + i * sx, q = y + i * sy; if (p >= 0 && q >= 0 && p < nc && q < nr) s += K[i + 2] * a[q * nc + p]; } o[y * nc + x] = s; } return o; };
  const ll = ([x, y]) => [+lon(x).toFixed(4), +lat(y).toFixed(4)], c = contours().size([nc, nr]).thresholds([.15])(blur(blur(on, 1, 0), 0, 1))[0]; F.features.push({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: c.coordinates.map(p => p.map(r => r.map(ll))) } });
  for (let y = 1; y < nr - 1; y += 3) for (let x = 1; x < nc - 1; x += 3) { let n = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (g[(y + j) * nc + x + i] === 2) n++; if (n >= 3) F.features.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: ll([x + .5, y + .5]) } }); } return F; }

export function createModel({ X, changed }) {
  const KEY = 'hocoUkvLightning', none = { type: 'FeatureCollection', features: [] }; let on = false, file = null, key = '', at = '', state = '', made = new Map(); try { on = localStorage.getItem(KEY) === '1'; } catch (e) {}
  const has = () => X.S.region in SE.MAPS, hm = (s) => new Date(s * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const say = (s) => { if (s !== state) { state = s; changed?.(); } };
  function clear() { at = ''; const m = X.map; for (const i of IDS) if (m.getLayer(i)) m.removeLayer(i); if (m.getSource('nc-model')) m.removeSource('nc-model'); }
  function put(data) { const m = X.map; if (!m.isStyleLoaded() && !m.getSource('hoco')) return false; const dark = !!X.dark?.() || document.documentElement.dataset.theme === 'dark', ink = dark ? '#eef2ff' : '#14213d', edge = dark ? '#10192a' : '#fff';
    if (m.getSource('nc-model')) { m.getSource('nc-model').setData(data); m.setPaintProperty('nc-model', 'line-color', ink); m.setPaintProperty('nc-model-case', 'line-color', edge); m.setPaintProperty('nc-model-dot', 'circle-color', ink); return true; }
    const under = m.getLayer('strikes') ? 'strikes' : undefined, line = { type: 'line', source: 'nc-model', filter: ['!=', ['geometry-type'], 'Point'], layout: { 'line-join': 'round' } }; m.addSource('nc-model', { type: 'geojson', data });
    m.addLayer({ ...line, id: 'nc-model-case', paint: { 'line-color': edge, 'line-width': 4.6, 'line-opacity': .9 } }, under); m.addLayer({ ...line, id: 'nc-model', paint: { 'line-color': ink, 'line-width': 2.2 } }, under);
    m.addLayer({ id: 'nc-model-dot', type: 'circle', source: 'nc-model', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': ink, 'circle-radius': ['interpolate', ['exponential', 1.6], ['zoom'], 5, 1.2, 8, 2.8, 11, 6] } }, under); return true; }
  // t: the time on the slider, T: the start of the Nowcast (both in seconds)
  function show(t, T) {
    if (!on || !X.S.nowcast || !has() || !T) { if (at || X.map.getSource('nc-model')) clear(); return; }
    const k = String(Math.floor(T / 300)); if (k !== key) { key = k; file = null; made = new Map(); at = ''; say('Loading…'); load(T).catch(() => null).then(f => { if (key !== k) return; file = f || false; changed?.(); }); }
    if (file === null) return; const i = file ? Math.floor((t - file.t0) / 3600) : -1, ok = file && t >= T - 300 && i >= 0 && i < file.k, now = ok ? k + '|' + i + '|' + document.documentElement.dataset.theme : 'none';
    if (now !== at || (ok && !X.map.getSource('nc-model'))) { if (ok && !made.has(i)) made.set(i, shapes(file.at(i), file.nc, file.nr)); if (put(ok ? made.get(i) : none)) at = now; }
    say(!file ? 'Not available for this time' : !ok ? 'Shows from the start of the forecast' : `${made.get(i)?.features.length ? '' : 'None in the model, '}${hm(file.t0 + i * 3600)}–${hm(file.t0 + i * 3600 + 3600)} · ${hm(file.t0 - 10800)} run`); }
  X.map.on('style.load', () => { at = ''; changed?.(); });
  return { show, has, get on() { return on; }, get state() { return state; }, set(v) { on = v; try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) {} if (!v) { key = ''; clear(); state = ''; } changed?.(); } };
}
