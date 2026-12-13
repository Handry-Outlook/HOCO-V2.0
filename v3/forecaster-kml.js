// KML import for the Forecast Desk (ported from the old Thunderstorms admin tool).
// Placemark names give the category ("Low", "Slight", … , anything else = severe outline).
// The document title "Convective Outlook: DD/MM/YYYY HH:MM - DD/MM/YYYY HH:MM" gives the validity.
const byName = (root, name) => root ? [...(root.localName === name ? [root] : []), ...[...root.getElementsByTagName('*')].filter(n => n.localName === name)] : [];
const childText = (parent, name) => [...(parent?.children || [])].find(n => n.localName === name)?.textContent?.trim() || '';

export function kmlRank(name) {
  const n = String(name || '').toLowerCase();
  if (n.includes('high')) return 5; if (n.includes('moderate')) return 4; if (n.includes('enhanced')) return 3;
  if (n.includes('slight')) return 2; if (n.includes('low')) return 1; return 0;   // 0 = severe outline
}
const pad = n => String(n).padStart(2, '0');
// "01/05/2024 12:00" (UK clock) → "2024-05-01T12:00" (the outlook's stored format)
function ukText(s) {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/.exec(s || ''); if (!m) return null;
  return `${m[3]}-${pad(m[2])}-${pad(m[1])}T${pad(m[4])}:${m[5]}`;
}
function ring(node) {
  const c = byName(node, 'coordinates')[0]; if (!c) return [];
  const pts = c.textContent.trim().split(/\s+/).map(e => e.split(',').map(Number)).filter(p => isFinite(p[0]) && isFinite(p[1])).map(p => [p[0], p[1]]);
  if (pts.length && (pts[0][0] !== pts.at(-1)[0] || pts[0][1] !== pts.at(-1)[1])) pts.push(pts[0]);
  return pts;
}
function polygon(node) {
  const outer = ring(byName(node, 'outerBoundaryIs')[0] || node); if (outer.length < 4) return null;
  return { type: 'Polygon', coordinates: [outer, ...byName(node, 'innerBoundaryIs').map(ring).filter(r => r.length >= 4)] };
}

export async function parseKmlFile(file) {
  const xml = new DOMParser().parseFromString(await file.text(), 'application/xml');
  if (xml.querySelector('parsererror')) throw Error(`${file.name} is not valid KML.`);
  const title = childText(byName(xml, 'Document')[0], 'name') || childText(byName(xml, 'Folder')[0], 'name') || childText(xml.documentElement, 'name');
  const m = /convective outlook\s*:\s*(\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2})\s*-\s*(\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2})/i.exec(String(title).replace(/\s+/g, ' '));
  const features = [];
  for (const pm of byName(xml, 'Placemark')) {
    const rank = kmlRank(childText(pm, 'name') || file.name);
    for (const pg of byName(pm, 'Polygon')) { const g = polygon(pg); if (g) features.push({ type: 'Feature', geometry: g, properties: { rank } }); }
  }
  // Issue time: explicit KML metadata first, then the file's own modified time.
  let issued = null;
  for (const n of [...byName(xml, 'updated'), ...byName(xml, 'lastUpdated'), ...byName(xml, 'modified'), ...byName(xml, 'when')]) {
    const d = new Date(n.textContent.trim()); if (!isNaN(d)) { issued = d; break; }
  }
  if (!issued && file.lastModified) issued = new Date(file.lastModified);
  return { fileName: file.name, title, validFrom: m ? ukText(m[1]) : null, validTo: m ? ukText(m[2]) : null, features, issued };
}
