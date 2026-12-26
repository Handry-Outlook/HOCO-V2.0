// Satellite pictures on the full map: the same EUMETSAT pictures the Nowcast reads, one at a time, below the forecast colours.
// They follow the time on the radar slider; without radar or strikes they show the start of the Nowcast, or the newest picture.
const WMS = 'https://view.eumetsat.int/geoserver/wms', DAY = 864e5, $ = (id) => document.getElementById(id);
const dot = (c, t) => `<span><i style="background:${c}"></i>${t}</span>`;
export const SAT = {
  visible: { name: 'Clouds (daylight)', layer: 'mtg_fd:vis06_hrfi', step: 10, lag: 25, z: 8, say: 'Sharp daylight picture. Lumpy white patches are cumulus building up.', key: dot('#f4f4f4', 'Cloud') + dot('#3c3c3c', 'Clear') },
  tops: { name: 'Cloud tops', layer: 'mtg_fd:ir105_hrfi', step: 10, lag: 25, z: 7, say: 'Day and night. The whiter it is, the colder and taller the cloud.', key: dot('#ffffff', 'Cold, tall') + dot('#8a8a8a', 'Middle') + dot('#2c2c2c', 'Warm, low or clear') },
  ice: { name: 'Freezing tops', layer: 'mtg_fd:rgb_cloudphase', step: 10, lag: 25, z: 7, day: true, say: 'Daylight only. Blue cloud has turned to ice, which often comes shortly before lightning.', key: dot('#4a7dff', 'Ice') + dot('#f0c9a0', 'Water') },
  unstable: { name: 'Unstable air', layer: 'msg_fes:gii_liftedindex', step: 15, lag: 35, z: 6, say: 'Measured where the sky is clear. Red and yellow air can feed strong storms.', key: dot('#d85050', 'Extreme') + dot('#cfc95f', 'Strong') + dot('#7f74c0', 'Some') + dot('#a77d5b', 'Stable') } };
SAT.visible.day = true;
let X, time, kind = '', shown = '', bad = false, timer = 0;
try { kind = SAT[localStorage.getItem('hocoSatLayer')] ? localStorage.getItem('hocoSatLayer') : ''; } catch { /* private mode */ }
export const satKind = () => kind;
const light = (ms) => { const d = new Date(ms), n = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / DAY, dec = -0.4092 * Math.cos(2 * Math.PI * (n + 10) / 365), la = 0.93; return Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(((ms % DAY) / 36e5 - 12.1) * Math.PI / 12) > 0.1; };
const drop = () => { const m = X.map; if (m.getLayer('sat')) m.removeLayer('sat'); if (m.getSource('sat')) m.removeSource('sat'); shown = ''; };
const below = () => { const L = X.map.getStyle().layers; return (L.find(l => /^(hoco|nc-|ens-field|radar|strikes)/.test(l.id)) || L.find(l => l.type === 'symbol' && l.layout?.['text-field']))?.id; };
function key(at) { const k = $('satKey'); if (!k) return; const s = SAT[kind]; k.hidden = !s; if (!s) { k.innerHTML = ''; return; }
  const hm = new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
  k.innerHTML = `<b>${s.name} · ${hm}</b>${bad ? '<small>No picture for this time</small>' : s.day && !light(at) ? '<small>Too dark for this picture. Try Cloud tops</small>' : s.key}<small class="sat-by">© EUMETSAT</small>`; }
export function satSync() { if (!X) return; const s = SAT[kind]; if (!s) { drop(); key(); return; }
  const step = s.step * 60000, at = Math.floor(Math.min(time(), Date.now() - s.lag * 60000) / step) * step, id = kind + at; key(at); if (id === shown && X.map.getSource('sat')) return;
  clearTimeout(timer); timer = setTimeout(() => { const map = X.map; if (kind + at !== id) return; if (!map.isStyleLoaded() && !map.getStyle()?.layers?.length) { map.once('idle', satSync); return; } bad = false;
    const url = `${WMS}?service=WMS&version=1.3.0&request=GetMap&layers=${s.layer}&styles=&format=image/png&transparent=true&crs=EPSG:3857&width=512&height=512&bbox={bbox-epsg-3857}&time=${new Date(at).toISOString()}`;
    drop(); shown = id; map.addSource('sat', { type: 'raster', tiles: [url], tileSize: 512, minzoom: 3, maxzoom: s.z, bounds: [-32, 30, 45, 66], attribution: '© EUMETSAT' });
    map.addLayer({ id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-opacity': kind === 'unstable' ? 0.6 : 0.9, 'raster-fade-duration': 150 } }, below()); key(at); }, 250); }
export function setSat(k) { kind = SAT[k] ? k : ''; bad = false; try { localStorage.setItem('hocoSatLayer', kind); } catch { /* private mode */ } satSync(); }
export const satRow = () => `<label class="item layer sat-row"><span><b>Satellite picture</b><small id="lySatSay">${kind ? SAT[kind].say : 'The pictures the Nowcast reads. © EUMETSAT'}</small></span><select id="lySat" aria-label="Satellite picture"><option value="">Off</option>${Object.entries(SAT).map(([k, s]) => `<option value="${k}"${k === kind ? ' selected' : ''}>${s.name}</option>`).join('')}</select></label>`;
export function wireSat() { const e = $('lySat'); if (e) e.onchange = () => { setSat(e.value); $('lySatSay').textContent = kind ? SAT[kind].say : 'The pictures the Nowcast reads. © EUMETSAT'; }; }
export function initSat(ctx, at) { X = ctx; time = at; X.map.on('error', (e) => { if (e.sourceId === 'sat' && !bad) { bad = true; satSync(); } }); satSync(); }
