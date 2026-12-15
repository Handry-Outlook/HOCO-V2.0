// Hourcast hour windows, read the way the full map reads them (storm-timing.js): from the public run manifest
// system_stats/storm_timing_run_<run id>. Used by the Archive / Forecasts day page and its Export.
const FS = 'https://firestore.googleapis.com/v1/projects/hoco-3b23e/databases/(default)/documents';
const ts = (iso) => { const d = new Date(iso); return { toMillis: () => d.getTime(), toDate: () => new Date(d.getTime()) }; };
const fsVal = (v) => v == null ? null : v.timestampValue ? ts(v.timestampValue) : v.stringValue ?? v.booleanValue ?? (v.integerValue != null ? +v.integerValue
  : v.doubleValue ?? (v.mapValue ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fsVal(x)])) : v.arrayValue ? (v.arrayValue.values || []).map(fsVal) : null));
const tfmt = (o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...o });
const clock = tfmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), zonedClock = tfmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' });
const stamp = tfmt({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' });
function windowHours(start, end) {
  const zone = (v) => zonedClock.formatToParts(v).find(p => p.type === 'timeZoneName')?.value;
  return (zone(start) === zone(end) ? clock.format(start) : zonedClock.format(start)) + '–' + zonedClock.format(end);
}
function windowRun(rec, item) {
  const start = item.validFrom.toDate(), end = ['storm-hour-v2', 'storm-hour-traditional-v1'].includes(rec.timingVersion) ? new Date(item.validTo.toMillis() - 1) : item.validTo.toDate();
  return { id: rec.sourceRunId + '/' + start.toISOString(), type: 'timing', sourceRunId: rec.sourceRunId, region: rec.region, geojsonUrl: item.geojsonUrl, basis: rec.basis,
    ...(item.severity ? { severity: item.severity } : {}), createdAt: rec.issuedAt, validFrom: item.validFrom, validTo: item.validTo,
    windowLabel: windowHours(start, end), windowValidity: stamp.format(start) + ' – ' + stamp.format(end) };
}
const manifests = new Map();
export async function hourcastWindows(source) {
  const id = source?.sourceRunId || source?.id; if (!id) return [];
  if (!manifests.has(id)) manifests.set(id, fetch(`${FS}/system_stats/storm_timing_run_${encodeURIComponent(id)}`).then(r => r.ok ? r.json() : null)
    .then(d => d?.fields ? fsVal({ mapValue: { fields: d.fields } }) : null).catch(() => { manifests.delete(id); return null; }));
  const rec = await manifests.get(id);
  if (!rec || rec.schema !== 1 || !Array.isArray(rec.windows)) return [];
  return rec.windows.filter(w => w?.validFrom?.toMillis?.() < w?.validTo?.toMillis?.()).sort((a, b) => a.validFrom.toMillis() - b.validFrom.toMillis()).map(w => windowRun(rec, w));
}
const jsons = new Map();
export const fetchJson = (url) => { if (!jsons.has(url)) jsons.set(url, fetch(url).then(r => { if (!r.ok) throw Error('Map unavailable'); return r.json(); }).catch(e => { jsons.delete(url); throw e; })); return jsons.get(url); };

