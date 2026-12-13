// Manual HOCO: the forecaster-issued outlooks for Great Britain (Low → High plus severe outlines).
// They are published from the Thunderstorms admin page into the genweather Firebase project
// (collection forecasts_v2) and read here without any changes to that tool:
//  - a light list of every outlook (no maps or text) for the calendar and day lists,
//  - a live listener on recent outlooks, so a new version shows up while the page is open,
//  - the full record (map + discussion) fetched only when an outlook is opened.
// Each published version is one "run" of its day, so the run slider steps through v1, v2, …
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getFirestore, collection, query, where, onSnapshot, doc, getDoc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { layerOutlook } from "./outlook-geom.js?v=2";

export const MANUAL_CATS = {
  1: { short: 'LOW', title: 'Low', color: '#67c6ac', pct: 5, text: 'Isolated thunderstorms possible.' },
  2: { short: 'SLGT', title: 'Slight', color: '#ffea00', pct: 15, text: 'Scattered thunderstorms possible.' },
  3: { short: 'ENH', title: 'Enhanced', color: '#ff7a21', pct: 30, text: 'Numerous thunderstorms possible, locally severe.' },
  4: { short: 'MDT', title: 'Moderate', color: '#f91522', pct: 45, text: 'Widespread thunderstorms likely, perhaps turning severe in places.' },
  5: { short: 'HIGH', title: 'High', color: '#b23cc7', pct: 60, text: 'Severe thunderstorms likely.' }
};
export const MANUAL_SEVERE = { title: 'Severe', color: '#111111', text: 'Black outline: severe weather possible (gusts 50 kt+, hail 2 cm+, tornado or flash flooding).' };
export const manualRegion = (id) => id === 'England' || id === 'Scotland';

export const GENWEATHER_CONFIG = { apiKey: 'AIzaSyD2lgPAtAYksA4guBCITLq_4RkBpavcXjs', authDomain: 'genweather-f9a45.firebaseapp.com', projectId: 'genweather-f9a45',
  storageBucket: 'genweather-f9a45.firebasestorage.app', messagingSenderId: '682497500954', appId: '1:682497500954:web:54c400f45cd9b8b6cf2ea3' };
const REST = 'https://firestore.googleapis.com/v1/projects/genweather-f9a45/databases/(default)/documents/forecasts_v2';
const LIST_FIELDS = ['validFrom', 'validTo', 'issueVersion', 'isActive', 'isDraft', 'maxRiskRank', 'issuedAt', 'updatedAt', 'forecaster', 'posterUrl', 'posterUpdatedAt'];
const LIST_KEY = 'hocoManualList';

// validFrom/validTo are UK clock times ("2026-08-30T06:00"); read them as Europe/London whatever the viewer's zone.
const ukParts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
function ukTime(s) {
  if (!s) return null;
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(s)) { const d = new Date(s); return isNaN(d) ? null : d; }
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d))?/.exec(s); if (!m) return null;
  const guess = Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  const p = Object.fromEntries(ukParts.formatToParts(new Date(guess)).map(x => [x.type, x.value]));
  const offset = Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - guess;
  return new Date(guess - offset);
}
const ukDay = (d) => { const p = Object.fromEntries(ukParts.formatToParts(d).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`; };
// The UK day an outlook is for: the day its window mostly covers (some start at 22:00 the evening before).
function outlookDay(r) {
  const from = ukTime(r.validFrom); if (!from) return null;
  const to = ukTime(r.validTo) || new Date(from.getTime() + 24 * 3600e3 - 60e3);
  return ukDay(new Date((from.getTime() + to.getTime()) / 2));
}
const restVal = f => f == null ? null : f.stringValue ?? f.booleanValue ?? f.timestampValue ?? (f.integerValue != null ? +f.integerValue : f.doubleValue ?? null);
const asDate = v => v == null ? null : v.toDate ? v.toDate() : new Date(v);

function rankOf(p = {}) {
  const parse = (x) => {
    if (typeof x === 'number' && isFinite(x)) return x === 6 ? 0 : Math.max(0, Math.min(5, x));
    if (typeof x !== 'string') return 0;
    const u = x.toUpperCase();
    if (u.includes('SEVERE')) return 0; if (u.includes('HIGH')) return 5; if (u.includes('MODERATE')) return 4;
    if (u.includes('ENHANCED')) return 3; if (u.includes('SLIGHT')) return 2; if (u.includes('LOW')) return 1;
    const n = u.match(/\d+/); return n ? parse(+n[0]) : 0;
  };
  return parse(p.risk ?? p.user_risk ?? p.rank ?? p.user_rank);
}
const isSevere = (p = {}) => !!(p.isSevere || p.severe || p.user_severe || /SEVERE/i.test(p.risk || '') || /SEVERE/i.test(p.user_risk || '') || +p.rank === 6 || +p.user_rank === 6);

export function createManualOutlook({ onChange }) {
  const app = initializeApp(GENWEATHER_CONFIG, 'manual-outlook');
  const db = getFirestore(app);
  const recs = new Map();      // doc id → record (light fields; full fields once fetched)
  const geos = new Map();      // doc id → converted geojson
  let listLoaded = null, unsubLive = null, seenLive = false;
  const previews = new Set();   // drafts opened from the Forecast Desk's "Preview in HOCO"

  try { (JSON.parse(localStorage.getItem(LIST_KEY) || '[]')).forEach(r => recs.set(r.docId, r)); } catch (e) { /* ignore */ }

  const norm = (docId, f) => ({
    docId, validFrom: f.validFrom || null, validTo: f.validTo || null, version: Number(f.issueVersion) || 1,
    active: f.isActive !== false && !f.isDraft, maxRank: Number(f.maxRiskRank) || 0,
    issuedAt: f.issuedAt || null, updatedAt: f.updatedAt || f.issuedAt || null, forecaster: f.forecaster || '',
    posterUrl: f.posterUrl && (!f.updatedAt || !f.posterUpdatedAt || f.posterUpdatedAt >= f.updatedAt) ? f.posterUrl : null   // stale after a correction
  });
  const saveList = () => { try { localStorage.setItem(LIST_KEY, JSON.stringify([...recs.values()].map(({ description, geoJSON, ...r }) => r))); } catch (e) { /* full */ } };

  // Every outlook ever issued, light fields only (~40 KB). Once per visit.
  function loadList() {
    return listLoaded ??= (async () => {
      const mask = LIST_FIELDS.map(f => 'mask.fieldPaths=' + f).join('&');
      let token = '', seen = new Set();
      do {
        const res = await fetch(`${REST}?pageSize=300&${mask}${token ? '&pageToken=' + token : ''}`);
        if (!res.ok) throw Error('Manual outlook list ' + res.status);
        const j = await res.json();
        for (const d of j.documents || []) {
          const id = d.name.split('/').pop(); seen.add(id);
          const f = Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, restVal(v)]));
          const old = recs.get(id), n = norm(id, f);
          if (old?.updatedAt !== n.updatedAt) geos.delete(id);
          recs.set(id, { ...old, ...n, ...(old?.updatedAt === n.updatedAt ? {} : { description: undefined, geoJSON: undefined }) });
        }
        token = j.nextPageToken;
      } while (token);
      for (const id of [...recs.keys()]) if (!seen.has(id)) recs.delete(id);   // deleted drafts
      saveList();
      onChange?.('list');
    })().catch(e => { listLoaded = null; console.warn(e); });
  }

  // Outlooks valid from yesterday on, live: new versions and edits arrive within seconds.
  function watch() {
    if (unsubLive) return;
    const from = new Date(Date.now() - 36 * 3600e3), key = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}`;
    unsubLive = onSnapshot(query(collection(db, 'forecasts_v2'), where('validFrom', '>=', key)), (snap) => {
      const changes = [];
      snap.docChanges().forEach(ch => {
        const id = ch.doc.id;
        if (ch.type === 'removed') { recs.delete(id); geos.delete(id); return; }
        const f = ch.doc.data(), old = recs.get(id), n = norm(id, f);
        if (old?.updatedAt !== n.updatedAt) geos.delete(id);
        recs.set(id, { ...n, description: f.description || '', geoJSON: f.geoJSON });
        if (seenLive && n.active && (!old || old.updatedAt !== n.updatedAt)) changes.push({ rec: recs.get(id), isNew: !old || !old.active, day: outlookDay(n) });
      });
      saveList();
      onChange?.(seenLive ? 'live' : 'list', changes);
      seenLive = true;
    }, (e) => console.warn('Manual outlook live updates unavailable', e));
  }

  const toRun = (r) => {
    const from = ukTime(r.validFrom), to = ukTime(r.validTo) || (from && new Date(from.getTime() + 24 * 3600e3 - 60e3));
    const made = asDate(r.issuedAt) || from;
    return { id: 'MO-' + r.docId, docId: r.docId, type: 'outlook', status: 'completed', region: 'GB',
      createdAt: made, validFrom: from && { toDate: () => from }, validTo: to && { toDate: () => to },
      manual: { day: outlookDay(r), version: r.version, maxRank: r.maxRank, forecaster: r.forecaster, updatedAt: asDate(r.updatedAt), posterUrl: r.posterUrl || null } };
  };
  // All published versions as runs (sorted later by issue time, like other runs).
  const runs = () => [...recs.values()].filter(r => (r.active || previews.has(r.docId)) && r.validFrom).map(toRun).filter(r => r.validFrom);

  async function full(docId) {
    let r = recs.get(docId);
    if (r?.geoJSON === undefined) {
      const s = await getDoc(doc(db, 'forecasts_v2', docId));
      if (!s.exists()) throw Error('Manual outlook not found');
      const f = s.data(); r = { ...norm(docId, f), description: f.description || '', geoJSON: f.geoJSON };
      recs.set(docId, r);
    }
    return r;
  }

  // The outlook as a map the site can draw: category polygons (lowest first, so higher ones sit on top)
  // with their colour, plus severe outlines as a separate feature type.
  async function geo(run) {
    if (geos.has(run.docId)) return geos.get(run.docId);
    const r = await full(run.docId);
    const src = typeof r.geoJSON === 'string' ? JSON.parse(r.geoJSON || '{}') : r.geoJSON || {};
    const raw = [];
    for (const f of src.features || []) {
      if (!f?.geometry) continue;
      const p = f.properties || {};
      raw.push({ geometry: f.geometry, rank: isSevere(p) ? 0 : rankOf(p) });
    }
    // one colour per place: each category without the parts covered by higher ones; severe last (on top)
    const feats = (await layerOutlook(raw.filter(f => f.rank === 0 || MANUAL_CATS[f.rank]))).map(({ geometry, rank }) => rank === 0
      ? { type: 'Feature', geometry, properties: { feature_type: 'manual_severe', m_severe: true, m_rank: 0 } }
      : { type: 'Feature', geometry, properties: { feature_type: 'polygon', risk: MANUAL_CATS[rank].pct, m_rank: rank, m_color: MANUAL_CATS[rank].color, m_label: MANUAL_CATS[rank].title } });
    const g = { type: 'FeatureCollection', properties: { manual_outlook: true }, features: feats };
    geos.set(run.docId, g);
    return g;
  }

  // Highest category of the latest version for each UK day (for calendar rings and day tabs).
  function dayRanks() {
    const best = new Map();
    for (const r of recs.values()) {
      if (!r.active || !r.validFrom) continue;
      const key = outlookDay(r); if (!key) continue;
      const cur = best.get(key), t = asDate(r.issuedAt)?.getTime() || 0;
      if (!cur || r.version > cur.version || (r.version === cur.version && t > cur.t)) best.set(key, { version: r.version, t, rank: r.maxRank });
    }
    return new Map([...best].map(([k, v]) => [k, v.rank]));
  }

  // Show one outlook (even an unpublished draft) on this page only, for the forecaster's preview.
  async function preview(docId) {
    previews.add(docId); geos.delete(docId);
    const r = recs.get(docId); if (r) r.geoJSON = undefined;
    const rec = await full(docId);
    return { day: outlookDay(rec), runId: 'MO-' + docId, draft: !rec.active, version: rec.version };
  }

  return { loadList, watch, runs, geo, full, dayRanks, preview, record: (id) => recs.get(id) };
}
