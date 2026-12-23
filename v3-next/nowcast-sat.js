// Satellite pictures from EUMETSAT's public map service, on the nowcast grid: flashes seen by its lightning imager.
import * as N from './nowcast-core.js?v=22';
const WMS = 'https://view.eumetsat.int/geoserver/wms', K = 6378137, kept = new Map();
async function image(G, layer, ms, up = 1) { const y0 = G.yN * K, y1 = (G.yN - G.NR * G.STEP) * K, x0 = G.W / 180 * Math.PI * K, x1 = G.east / 180 * Math.PI * K, w = G.NC * up, h = G.NR * up;
  const u = `${WMS}?service=WMS&version=1.3.0&request=GetMap&layers=mtg_fd:${layer}&styles=&format=image/png&transparent=true&crs=EPSG:3857&bbox=${[x0, y1, x1, y0].map(v => v.toFixed(1))}&width=${w}&height=${h}&time=${new Date(ms).toISOString()}`;
  for (let i = 0; i < 2; i++) try { const r = await fetch(u); if (!r.ok) throw 0; const bl = await r.blob(); if (!/png/.test(bl.type)) return null; const b = await createImageBitmap(bl), c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); return g.getImageData(0, 0, w, h).data; } catch (e) { await new Promise(r => setTimeout(r, 800 * (i + 1))); } return null; }

// cells with a flash in the last quarter of an hour before T. null when the service has nothing for that time.
export async function flashes(G, T, live) { if (T < Date.UTC(2025, 5, 1) / 1000) return null; const t = Math.floor(T / 300) * 300 - (live ? 600 : 300), at = [0, 1, 2].map(i => (t - 300 * i) * 1000), D = { G, li: new Map() }, o = new Set(), okTimes = []; let ok = 0;
  await Promise.all(at.map(async (ms) => { const k = G.region + ms; let z = kept.get(k); if (!z) { const p = await image(G, 'li_afa', ms); if (!p) return; z = new Uint8Array(G.n); for (let q = 0; q < G.n; q++) if (p[q * 4 + 3] > 40) z[q] = 1; kept.set(k, z); while (kept.size > 40) kept.delete(kept.keys().next().value); } D.li.set(ms, z); okTimes.push(ms); ok++; })); if (!ok) return null;
  for (const ms of at) { const z = N.sky(D, 'li', ms); if (z) for (let k = 0; k < G.n; k++) if (z[k]) o.add(k); } const out = [...o]; out.times = okTimes.sort((a, b) => a - b); return out; }
