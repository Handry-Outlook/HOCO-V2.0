// An extra hourly forecast that moves the chances where nothing has developed yet, for past starts and for now, in every region.
// The files hold no weather, only how far each place is moved at hours 1, 2 and 3: three maps of the region's own 5 km grid in signed bytes, 20 to one step in log odds, for a start on the hour. Files: branch nowcast-extra, England at the top, the others each in a folder.
const AT = 'https://raw.githubusercontent.com/Handry-Outlook/HOCO-V2.0/nowcast-extra/', IN = ['England', 'Scotland', 'Germany', 'France', 'Poland', 'Baltics'];
export const dir = (region) => IN.includes(region) ? AT + (region === 'England' ? '' : region + '/') : null;
const kept = new Map(), lists = {}, name = (t) => new Date(t * 1000).toISOString().slice(0, 13).replace(/\D/g, '');
const soon = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
// The file for a start: <start>, or made from an older run <start>-3 to -6 until the newest is out (named in list.json / radar.json). For a start of today the list is asked for again after 5 minutes.
export async function best(file, T, at = AT) {
  file = at + file; const n = name(Math.floor(T / 3600) * 3600), now = Date.now(), have = lists[file]; if (!have || (now - have.at > 3e5 && now / 1000 - T < 43200)) lists[file] = { at: now, p: fetch(file + '.json', have ? { cache: 'no-cache' } : {}).then(r => r.ok ? r.json() : null).catch(() => null).then(l => l || have?.p || (lists[file] = null)) };
  const all = await lists[file]?.p; return [n, ...[3, 4, 5, 6].map(a => `${n}-${a}`)].find(x => all?.includes(x)) || null;
}

// The chances: only where trained models have put them right first (England, Scotland). Elsewhere they run too high, and moving them made hour 3 a little worse (31 starts of 22 days in northern France and western Germany, new storms .170 to .154);
// there it only helps the moving radar (strong rain within 57 km after 3 hours on the same starts .427 to .495).
const MOVES = ['England', 'Scotland'];
export const load = (T, region) => !MOVES.includes(region) ? Promise.resolve(null) : soon((async () => {
  const at = dir(region), m = await best('list', T, at), n = m && at + m; if (!n) return null;
  if (!kept.has(n)) kept.set(n, fetch(`${n}.bin`).then(r => new Response(r.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()).then(b => b.byteLength ? new Int8Array(b) : null).catch(() => { kept.delete(n); return null; }));
  return kept.get(n);
})().catch(() => null), 8000);

// maps: every 15 minutes, on the wide grid G; isNew: 0 beside live storms to 1 where nothing has come
export function move(G, maps, X, isNew, T) {
  if (!X || !isNew) return maps; const late = (T % 3600) / 3600, inner = G.crop(Int32Array.from({ length: G.n }, (_, k) => k)), n = inner.length; if (X.length !== 3 * n) return maps;
  return maps.map((p, i) => { if (!p) return p; const h = Math.min(2, i / 4 + late), a = Math.floor(h), f = h - a, b = Math.min(2, a + 1), o = Float32Array.from(p);
    for (let q = 0; q < inner.length; q++) { const k = inner[q], d = ((1 - f) * X[a * n + q] + f * X[b * n + q]) / 20 * isNew[k]; if (d) { const v = Math.min(.999, Math.max(1e-5, o[k])); o[k] = 1 / (1 + (1 - v) / v * Math.exp(-d)); } } return o; });
}
