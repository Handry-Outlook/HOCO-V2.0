// Test page only: an extra hourly forecast that moves the chances where nothing has developed yet (England map).
// The files hold no weather, only how far each place is moved at hours 1, 2 and 3: [3 x 172 x 210] signed bytes, 20 to one step in log odds, for a start on the hour. Files: branch nowcast-extra.
const AT = 'https://raw.githubusercontent.com/Handry-Outlook/HOCO-V2.0/nowcast-extra/', NR = 172, NC = 210;
let list = null; const kept = new Map(), name = (t) => new Date(t * 1000).toISOString().slice(0, 13).replace(/\D/g, '');
const soon = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);

export const load = (T, region) => region !== 'England' ? Promise.resolve(null) : soon((async () => {
  const n = name(Math.floor(T / 3600) * 3600), all = await (list ||= fetch(AT + 'list.json').then(r => r.json()).catch(() => list = null)); if (!all?.includes(n)) return null;
  if (!kept.has(n)) kept.set(n, fetch(`${AT}${n}.bin`).then(r => new Response(r.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()).then(b => b.byteLength === 3 * NR * NC ? new Int8Array(b) : null).catch(() => { kept.delete(n); return null; }));
  return kept.get(n);
})().catch(() => null), 8000);

// maps: every 15 minutes, on the wide grid G; isNew: 0 beside live storms to 1 where nothing has come
export function move(G, maps, X, isNew, T) {
  if (!X || !isNew) return maps; const late = (T % 3600) / 3600, inner = G.crop(Int32Array.from({ length: G.n }, (_, k) => k));
  return maps.map((p, i) => { if (!p) return p; const h = Math.min(2, i / 4 + late), a = Math.floor(h), f = h - a, b = Math.min(2, a + 1), o = Float32Array.from(p);
    for (let q = 0; q < inner.length; q++) { const k = inner[q], d = ((1 - f) * X[a * NR * NC + q] + f * X[b * NR * NC + q]) / 20 * isNew[k]; if (d) { const v = Math.min(.999, Math.max(1e-5, o[k])); o[k] = 1 / (1 + (1 - v) / v * Math.exp(-d)); } } return o; });
}
