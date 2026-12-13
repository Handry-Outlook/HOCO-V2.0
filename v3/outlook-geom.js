// Clean layering for manual outlooks. Forecasters draw nested shapes (High inside Moderate inside …);
// drawn see-through on top of each other their colours mix. Here every category keeps only the part
// not covered by a higher one, so each place shows exactly one category colour, and severe outlines
// come last (on top).
import pc from 'https://cdn.jsdelivr.net/npm/polygon-clipping@0.15.7/+esm';

const geomOf = (g) => g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
const asGeometry = (mp) => mp.length === 1 ? { type: 'Polygon', coordinates: mp[0] } : { type: 'MultiPolygon', coordinates: mp };

// features: [{ geometry, rank }] with rank 1..5, or 0 for a severe outline.
// Returns [{ geometry, rank }] ordered Low → High, then severe.
export function layerOutlook(features) {
  const by = new Map();
  for (const f of features) { const parts = geomOf(f.geometry); if (parts.length) (by.get(f.rank) || by.set(f.rank, []).get(f.rank)).push(...parts); }
  const out = [];
  try {
    let higher = null;   // union of everything above the current category
    const layers = [];
    for (let r = 5; r >= 1; r--) {
      const mine = by.get(r); if (!mine?.length) continue;
      const u = pc.union(...mine.map(p => [p]));
      const own = higher ? pc.difference(u, higher) : u;
      if (own.length) layers.unshift({ geometry: asGeometry(own), rank: r });
      higher = higher ? pc.union(higher, u) : u;
    }
    out.push(...layers);
    const sev = by.get(0);
    if (sev?.length) out.push({ geometry: asGeometry(pc.union(...sev.map(p => [p]))), rank: 0 });
    return out;
  } catch (e) {
    // invalid shapes: fall back to the original stacking (lower first, severe last)
    console.warn('Outlook layering failed, drawing shapes as they are', e);
    return features.slice().sort((a, b) => (a.rank || 9) - (b.rank || 9));
  }
}
