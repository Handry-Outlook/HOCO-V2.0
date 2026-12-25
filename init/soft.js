// New storms the main version leaves out: gone, or drawn as weaker showers? Needs cases of 'hoco-nc-placeI' (flow.raw: the main version's own list). MV: nowcast-main.js of the engine
const w0 = window;
export const lists = (MV, PL) => { const ch = (c) => (la, lo, m) => PL.chance(c, la, lo, m), of = (c) => c.ens.map(m => m.rain), key = s => s.la + '|' + s.lo + '|' + (s.b ?? ''), frac = (s) => Math.abs(Math.sin(s.la * 912.7 + s.lo * 417.3)), memo = (n, f) => (c) => ((c.mm ??= {})[n] ??= f(c));
  const now = memo('now', c => MV.agreed(c.flow.raw, of(c), ch(c), s => s.wd ?? 0)), full = memo('full', c => MV.agreed(c.flow.raw, of(c), ch(c), () => 1)), rest = memo('rest', c => { const h = new Set(now(c).map(key)); return full(c).filter(s => !h.has(key(s))); });
  const soft = (lo, hi, part = 1) => memo(`s${lo}-${hi}-${part}`, c => now(c).concat(rest(c).filter(s => frac(s) < part).map(s => ({ ...s, l: 0, m: Math.round(lo + (hi - lo) * ((frac(s) * 7) % 1)) }))));
  const none = memo('none', () => []); return { now, full, soft, none, rest }; };
