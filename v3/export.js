// HOCO v3 publication-grade chart & animation export: Pivotal-Weather-style layout with
// official Handry Outlook branding, domain bounding boxes, lat/lon graticule, static PNG radar
// timestamp confirmation, accumulating decaying lightning GIF/Video export, and multi-region KML.
import { createGifEncoder } from './gif-encoder.js?v=2';
import { mp4Writer } from './export-video.js?v=2';
import { nowcastKml } from './export-kml.js?v=2';
import { renderPoster, POSTER_SCALE } from './forecaster-poster.js?v=13';
import {
  drawSeverityOnCanvas,
  formatHazards,
  runHazards,
  HAZARD_PANELS,
  mergeHazardSevGeos,
  SEVERITY_LEVELS,
  severityHazardKmlFolders,
  severityKmlFolder,
  syncSeverityLayers,
  SEVERITY_LAYER_IDS,
  withSpots,
} from './severity.js?v=9';

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const xe = (s) => String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

const EXPORTS = {
  landscape: [1600, 1100, 'Landscape'],
  square: [1200, 1200, 'Square'],
  story: [1080, 1920, 'Story'],
};

const ANIM_SIZES = {
  gif: { landscape: [960, 660], square: [760, 760], story: [640, 1138] },
  video: { landscape: [1280, 880], square: [960, 960], story: [720, 1280] },
};

const EX = {
  size: 'landscape',
  file: 'png',
  extent: 'region',
  layout: 'single',
  key: true,
  bbox: true,
  graticule: true,
  severity: true,
  animRadar: true,
  animStrikes: true,
  ncWhat: null, ncRadar: null, ncSim: null, ncSev: true, ncReal: false, ncTimes: 'all',   // Nowcast pictures: chance, density or both, and what is drawn on top
};

const UTC_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fmtUtc = (d) => d ? `${UTC_DOW[d.getUTCDay()]} ${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}Z` : '';
const fmtUtcShort = (d) => d ? `${UTC_DOW[d.getUTCDay()]} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}Z` : '';
const fmtUtcHm = (d) => d ? `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}Z` : '';
const fmtLocal = (d) => d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '';
const fmtLat = (v) => v === 0 ? '0°' : `${Math.abs(v)}°${v > 0 ? 'N' : 'S'}`;
const fmtLon = (v) => v === 0 ? '0°' : `${Math.abs(v)}°${v > 0 ? 'E' : 'W'}`;
const parseAutoParts = (id) => {
  const m = String(id || '').match(/^(AUTO-\d+)-(.+?)-(Day\d+-\d+(?:-BENCHMARK)?)$/);
  return m ? { prefix: m[1], dayTag: m[3] } : null;
};
const hasGeoPayload = (r) => !!(r && (r.geojsonUrl || r.inlineGeojson || r.inlineGeojsonText || r.geojson || r.ensembleGeojson));

const lon2norm = (lon) => (lon + 180) / 360;
const lat2norm = (lat) => {
  const r = Math.max(-85, Math.min(85, lat)) * Math.PI / 180;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
};
const norm2lon = (nx) => nx * 360 - 180;
const norm2lat = (ny) => Math.atan(Math.sinh(Math.PI * (1 - 2 * ny))) * 180 / Math.PI;

function kmlColor(hex, a = 'b3') {
  const h = String(hex || '#9fd8c4').replace('#', '');
  return a + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2);
}

function niceDegStep(spanDeg, targetCount = 5) {
  if (!Number.isFinite(spanDeg) || spanDeg <= 0) return 5;
  const raw = spanDeg / Math.max(2, targetCount);
  const steps = [1, 2, 5, 10, 15, 20];
  return steps.find((s) => s >= raw) || 20;
}

function pickTicks(minVal, maxVal, step) {
  const start = Math.ceil((minVal - 1e-9) / step) * step;
  const out = [];
  for (let v = start; v <= maxVal + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

function rectsOverlap(a, b, padPx = 4) {
  return !(a.x + a.w + padPx <= b.x || b.x + b.w + padPx <= a.x || a.y + a.h + padPx <= a.y || b.y + b.h + padPx <= a.y);
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawHalodText(ctx, text, x, y, haloCol, fillCol, haloWidth) {
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.strokeStyle = haloCol;
  ctx.lineWidth = haloWidth;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fillCol;
  ctx.fillText(text, x, y);
}

let brandLogoPromise = null;
function loadBrandLogo() {
  if (brandLogoPromise) return brandLogoPromise;
  brandLogoPromise = (async () => {
    for (const src of ['./icons/icon-512.png', './icons/icon-192.png']) {
      try {
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = reject;
          el.src = src;
        });
        if (img.naturalWidth > 0) return img;
      } catch {}
    }
    return null;
  })();
  return brandLogoPromise;
}

function pickVideoMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  const cands = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const m of cands) {
    if (!MediaRecorder.isTypeSupported || MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

export function initExport(deps) {
  const {
    X, O, setLayer, paintRadar, newRadarState, renderRadarCanvas, frameOf, RADAR_STEP, OPERATIONAL,
    loadStrikes, strikeFeatures, strikeLayer, STRIKE_CLASSES, riskOutlineLayer, getDiffState,
    getSeverityGeo, severityOn, fetchSeverityGeo, runMaxSeverity, nc,
  } = deps;

  const validRegions = () => (X.REGIONS || []).filter((r) => Number.isFinite(r.west));
  // Manual HOCO (forecaster outlook): categories instead of percentages, plus severe outlines.
  const isOutlook = (run) => run?.type === 'outlook';
  const MCATS = () => X.MANUAL_CATS || {};
  const outlookTop = (geo) => Math.max(0, ...(geo?.features || []).map((f) => Number(f.properties?.m_rank) || 0));
  const outlookSevere = (geo) => (geo?.features || []).some((f) => f.properties?.feature_type === 'manual_severe');
  const outlookCat = (geo) => MCATS()[outlookTop(geo)] || null;

  // Manual HOCO covers Great Britain: "Whole UK" is the England + Scotland boxes together, so the chart
  // has exactly the scale of a trad HOCO "All regions" chart.
  function ukRegion() {
    const regs = validRegions().filter((r) => r.id === 'England' || r.id === 'Scotland');
    if (!regs.length) return { id: 'UK', name: 'UK', west: -10.234, south: 48.788, east: 5.471, north: 60 };
    return { id: 'UK', name: 'UK', west: Math.min(...regs.map((r) => r.west)), south: Math.min(...regs.map((r) => r.south)),
      east: Math.max(...regs.map((r) => r.east)), north: Math.max(...regs.map((r) => r.north)) };
  }

  function canonicalRegion(run) {
    const regs = validRegions();
    return regs.find((r) => X.regionMatches(r.id, run))
      || regs.find((r) => r.id === X.S.region)
      || { id: run?.region || X.S.region || 'UK', name: run?.region || X.S.region || 'UK' };
  }

  function matchCycleSiblings(refRun, wantType, { requireStormHour = false } = {}) {
    const regs = validRegions();
    const curReg = canonicalRegion(refRun);
    const curIdx = regs.findIndex((r) => r.id === curReg.id);
    const pool = (X.srcRuns?.() || []).filter((r) =>
      r && r.type === wantType && r.status !== 'pending' && !X.hidden?.(r)
      && (!requireStormHour || r.stormHour === true)
      && (requireStormHour || hasGeoPayload(r))
    );
    const refIdForParse = wantType === 'ai' ? (refRun.sourceRunId || String(refRun.id).replace(/^AI-/, '')) : refRun.id;
    const refParts = parseAutoParts(refIdForParse);
    const refStart = X.startOf(refRun), refEnd = X.endOf(refRun), refCr = X.created(refRun);
    const refDate = refStart ? X.dateKey(refStart) : null;

    const entries = [];
    for (const reg of regs) {
      if (reg.id === curReg.id) {
        entries.push({ region: reg, run: refRun });
        continue;
      }
      const inReg = pool.filter((r) => X.regionMatches(reg.id, r));
      let hit = null;
      if (refParts) {
        hit = inReg.find((r) => {
          const cid = wantType === 'ai' ? (r.sourceRunId || String(r.id).replace(/^AI-/, '')) : r.id;
          const p = parseAutoParts(cid);
          return p && p.prefix === refParts.prefix && p.dayTag === refParts.dayTag;
        }) || null;
      }
      if (!hit && refDate && refEnd && refCr) {
        let bestDt = 25 * 60000;
        for (const r of inReg) {
          const rs = X.startOf(r), re = X.endOf(r), rc = X.created(r);
          if (!rs || !re || !rc || X.dateKey(rs) !== refDate) continue;
          if (Math.abs(re.getTime() - refEnd.getTime()) > 2 * 3600000) continue;
          const dt = Math.abs(rc.getTime() - refCr.getTime());
          if (dt <= bestDt) { bestDt = dt; hit = r; }
        }
      }
      if (hit) entries.push({ region: reg, run: hit });
    }
    if (curIdx < 0 && !entries.some((e) => e.region.id === curReg.id)) {
      entries.unshift({ region: curReg, run: refRun });
    }
    return entries;
  }

  function findAvailableRegionRuns(run) {
    const curReg = canonicalRegion(run);
    if (!run) return { entries: [], isTiming: false, resolveTiming: async () => [] };

    if (run.type === 'automated' || run.type === 'ai') {
      const entries = matchCycleSiblings(run, run.type);
      return { entries, isTiming: false, resolveTiming: async () => entries };
    }

    if (run.type === 'timing') {
      const all = X.srcRuns?.() || [];
      const src = all.find((r) => r.id === run.sourceRunId)
        || { id: run.sourceRunId, type: 'automated', status: 'completed', region: run.region || curReg.id, stormHour: true, createdAt: run.createdAt, validFrom: run.validFrom, validTo: run.validTo };
      const candSources = src.type === 'automated' ? matchCycleSiblings(src, 'automated', { requireStormHour: true }) : [{ region: curReg, run: src }];
      const baseEntries = candSources.map(({ region, run: sRun }) => ({
        region,
        run: region.id === curReg.id ? run : null,
        sourceRun: sRun,
      }));
      const resolveTiming = async () => {
        const wStart = X.startOf(run)?.getTime(), wEnd = X.endOf(run)?.getTime();
        const resolved = await Promise.all(baseEntries.map(async (entry) => {
          if (entry.run) return { region: entry.region, run: entry.run };
          if (!X.hourcastWindows || !entry.sourceRun || !Number.isFinite(wStart) || !Number.isFinite(wEnd)) return null;
          try {
            const wins = await X.hourcastWindows(entry.sourceRun);
            let best = null, bestOverlap = 0.8;
            for (const w of wins || []) {
              const a = X.startOf(w)?.getTime(), b = X.endOf(w)?.getTime();
              if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) continue;
              const overlap = (Math.min(wEnd, b) - Math.max(wStart, a)) / Math.max(wEnd - wStart, b - a);
              if (overlap >= bestOverlap) { best = w; bestOverlap = overlap; }
            }
            return best ? { region: entry.region, run: best } : null;
          } catch { return null; }
        }));
        return resolved.filter(Boolean);
      };
      return {
        entries: baseEntries.map(({ region, run: r }) => ({ region, run: r || run, pendingTiming: !r })),
        isTiming: true,
        resolveTiming,
      };
    }

    if (isOutlook(run)) {   // one outlook for all of GB: "all" means the whole UK
      const entries = [{ region: ukRegion(), run }];
      return { entries, isTiming: false, manualUK: true, resolveTiming: async () => entries };
    }
    if (run.type === 'nowcast') {
      const entries = [{ region: curReg, run }];
      return { entries, isTiming: false, isNowcast: true, resolveTiming: async () => entries };
    }
    return { entries: [{ region: curReg, run }], isTiming: false, resolveTiming: async () => [{ region: curReg, run }] };
  }

  async function getGeoForRun(run, useLiveObs = false) {
    if (run?.type === 'nowcast' && run.geo) return run.geo;
    if (useLiveObs && O.run?.id === run.id && (X.S.obsGeo || X.S.geo)) return X.S.obsGeo || X.S.geo;
    if (X.S.current?.id === run.id && X.S.geo) return X.S.geo;
    if (X.S.custom?.id === run.id && X.S.geo) return X.S.geo;
    return X.fetchGeo(run);
  }

  function extractSevLevels(sevGeo) {
    if (!sevGeo?.features?.length) return [];
    return [...new Set(
      sevGeo.features
        .filter((f) => f.properties?.feature_type === 'severity_polygon')
        .map((f) => Number(f.properties.level || 0))
        .filter((n) => n >= 1 && n <= 3)
    )].sort((a, b) => a - b);
  }

  async function loadExportData(run, info, extent, includeSeverity = true) {
    const curReg = canonicalRegion(run);
    const getSevForRun = async (r) => {
      if (!includeSeverity || !r || (runMaxSeverity ? runMaxSeverity(r) < 1 : !r.severity?.maxLevel)) return null;
      if (O.run?.id === r.id) {
        const cached = getSeverityGeo?.();
        if (cached) return cached;
      }
      return fetchSeverityGeo ? await fetchSeverityGeo(r).catch(() => null) : null;
    };

    if (extent !== 'all') {
      const [geo, mergedSevGeo] = await Promise.all([
        getGeoForRun(run, extent === 'current'),
        getSevForRun(run),
      ]);
      return {
        items: [{ region: curReg, run, geo, peak: X.peakOf(geo) }],
        mergedGeo: geo,
        spreadGeo: null,
        mergedSevGeo,
        sevGeos: mergedSevGeo ? [mergedSevGeo] : [],
      };
    }

    const entries = info.isTiming ? await info.resolveTiming() : info.entries;
    const fetched = await Promise.all(entries.map(async (e) => {
      try {
        const geo = await getGeoForRun(e.run, false);
        return { region: e.region, run: e.run, geo, peak: X.peakOf(geo) };
      } catch {
        return null;
      }
    }));
    let items = fetched.filter(Boolean);
    if (!items.length) {
      const geo = await getGeoForRun(run, false);
      items = [{ region: curReg, run, geo, peak: X.peakOf(geo) }];
    }

    const polygons = [];
    const points = [];
    let anyBanded = false;
    for (const item of items) {
      if (item.geo?.properties?.hoco_layout === 'bands_v2') anyBanded = true;
      for (const f of item.geo?.features || []) {
        if (f.properties?.feature_type === 'polygon') polygons.push(f);
        else if (f.properties?.feature_type === 'point' || f.properties?.feature_type === 'manual_severe') points.push(f);
      }
    }
    polygons.sort((a, b) => X.riskOf(a.properties) - X.riskOf(b.properties));
    const mergedGeo = {
      type: 'FeatureCollection',
      properties: anyBanded ? { hoco_layout: 'bands_v2' } : {},
      features: [...polygons, ...points],
    };

    let spreadGeo = null;
    if (X.spreadActive?.()) {
      const spreadFeatures = [];
      for (const item of items) {
        const grid = (item.run.id === O.run?.id && X.spreadGrid?.()) || X.decodeSpread?.(item.geo);
        if (grid) spreadFeatures.push(...(X.spreadMap?.(grid)?.features || []));
      }
      if (spreadFeatures.length) spreadGeo = { type: 'FeatureCollection', features: spreadFeatures };
    }

    const rawSevGeos = includeSeverity
      ? await Promise.all(items.map((it) => getSevForRun(it.run)))
      : [];
    const sevGeos = rawSevGeos.filter(Boolean);
    const sevPolys = [];
    const hzPolys = [];
    const sevPts = [];
    for (const sg0 of sevGeos) {
      const sg = withSpots(sg0);   // include the small hatched areas
      for (const f of sg?.features || []) {
        const ft = f.properties?.feature_type;
        if (ft === 'severity_polygon') sevPolys.push(f);
        else if (ft === 'hazard_polygon') hzPolys.push(f);
        else if (ft === 'severity_point') sevPts.push(f);
      }
    }
    sevPolys.sort((a, b) => Number(a.properties?.level || 0) - Number(b.properties?.level || 0));
    const mergedSevGeo = sevPolys.length || hzPolys.length || sevPts.length
      ? {
        type: 'FeatureCollection',
        properties: hzPolys.length ? { hazardPolygons: true } : {},
        features: [...sevPolys, ...hzPolys, ...sevPts],
      }
      : null;

    return { items, mergedGeo, spreadGeo, mergedSevGeo, sevGeos };
  }

  function addForecastAndOverlaysToMap(m, { mergedGeo, spreadGeo, sevGeo, diffGeo, strikeGeo, includeStrikes, includeSeverity }) {
    const label = m.getStyle()?.layers?.find((l) => l.type === 'symbol' && l.layout && l.layout['text-field'])?.id;
    const spreadActive = !!X.spreadActive?.();
    const banded = mergedGeo?.properties?.hoco_layout === 'bands_v2';

    if (!m.getSource('hoco')) m.addSource('hoco', { type: 'geojson', data: mergedGeo || { type: 'FeatureCollection', features: [] } });

    if (O.forecast && !spreadActive) {
      if (!O.outlines && !diffGeo) {
        m.addLayer({
          id: 'hoco-fill', type: 'fill', source: 'hoco',
          filter: ['==', ['get', 'feature_type'], 'polygon'],
          paint: { 'fill-color': X.fillColor(), 'fill-opacity': X.fillOp(mergedGeo), 'fill-antialias': !banded },
        }, label);
      }
      m.addLayer({
        id: 'hoco-line', type: 'line', source: 'hoco',
        filter: ['==', ['get', 'feature_type'], 'polygon'],
        paint: O.outlines
          ? { 'line-color': ['coalesce', ['get', 'fill'], X.colorExpr()], 'line-width': 2.2 }
          : {
            'line-color': X.mapIsDark() ? 'rgba(8,16,28,0.86)' : 'rgba(16,34,56,0.72)',
            'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.85, 8, 1.4],
            'line-opacity': 0.9,
          },
      }, label);
    }

    if (O.forecast && !spreadActive && (mergedGeo?.features || []).some((f) => f.properties?.feature_type === 'manual_severe')) {
      m.addLayer({ id: 'manual-severe', type: 'line', source: 'hoco', filter: ['==', ['get', 'feature_type'], 'manual_severe'],
        paint: { 'line-color': X.mapIsDark() ? '#f4f6fa' : '#111111', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.2, 8, 3.6] } }, label);
    }

    if (spreadActive && spreadGeo?.features?.length) {
      m.addSource('hoco-spread', { type: 'geojson', data: spreadGeo });
      m.addLayer({
        id: 'hoco-spread', type: 'fill', source: 'hoco-spread',
        paint: { 'fill-color': ['get', 'colour'], 'fill-opacity': 0.78, 'fill-antialias': false },
      }, label);
    } else if (diffGeo?.features?.length) {
      m.addSource('hoco-diff', { type: 'geojson', data: diffGeo });
      m.addLayer({
        id: 'hoco-diff', type: 'circle', source: 'hoco-diff',
        paint: {
          'circle-color': ['interpolate', ['linear'], ['get', 'd'], -40, '#1d4ed8', -5, '#93c5fd', 5, '#fca5a5', 40, '#b91c1c'],
          'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 4, 3, 6, 9, 8, 30],
          'circle-blur': 0.5, 'circle-opacity': 0.75,
        },
      }, label);
    }

    if (includeSeverity && sevGeo?.features?.length && !spreadActive) {
      syncSeverityLayers(m, sevGeo, true);
    }
    if (includeStrikes && strikeGeo) {
      m.addSource('strikes', { type: 'geojson', data: strikeGeo });
      m.addLayer(strikeLayer('strikes'), riskOutlineLayer(m) || label);
    }

    if (X.outlines?.()) {
      if (!m.getSource('hoco-ref')) m.addSource('hoco-ref', { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' });
      const col = X.outlineColor();
      m.addLayer({
        id: 'hoco-coast', type: 'line', source: 'hoco-ref', 'source-layer': 'water',
        layout: { visibility: 'visible', 'line-join': 'round' },
        paint: { 'line-color': col, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.6, 6, 1.0, 9, 1.45] },
      }, label);
      m.addLayer({
        id: 'hoco-borders', type: 'line', source: 'hoco-ref', 'source-layer': 'admin',
        filter: ['all', ['<=', ['get', 'admin_level'], 1], ['!=', ['get', 'maritime'], true], ['!=', ['get', 'maritime'], 'true']],
        layout: { visibility: 'visible', 'line-join': 'round' },
        paint: {
          'line-color': col,
          'line-width': ['match', ['get', 'admin_level'], 0, ['interpolate', ['linear'], ['zoom'], 3, 0.85, 8, 1.6], ['interpolate', ['linear'], ['zoom'], 3, 0.5, 8, 1.1]],
          'line-dasharray': ['match', ['get', 'admin_level'], 0, ['literal', [1, 0]], ['literal', [3, 2]]],
        },
      }, label);
    }
  }

  function filterStrikesToBounds(list, items, nw, se) {
    const regs = items.map((i) => i.region).filter((r) => Number.isFinite(r?.west));
    if (regs.length) {
      const w = Math.min(...regs.map((r) => r.west));
      const s = Math.min(...regs.map((r) => r.south));
      const e = Math.max(...regs.map((r) => r.east));
      const n = Math.max(...regs.map((r) => r.north));
      return list.filter((p) => p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n);
    }
    if (nw && se) {
      return list.filter((p) => p.lon >= nw.lng && p.lon <= se.lng && p.lat >= se.lat && p.lat <= nw.lat);
    }
    return list;
  }

  async function prepareStrikeGeo(items, includeStrikes) {
    if (!includeStrikes || O.t == null || O.t0 == null) return { geo: null, count: 0 };
    const endT = O.t === O.tNow ? (O.strikeEnd ?? O.t) : O.t;
    const rawList = Array.isArray(O.strikeData)
      ? O.strikeData
      : await loadStrikes(O.t0, Math.min(endT + 5 * 60000, Date.now())).catch(() => []);
    const filtered = filterStrikesToBounds(rawList || [], items);
    const geo = strikeFeatures(filtered, endT, O.t0);
    return { geo, count: geo.features.length };
  }

  async function captureMapFrame({ mapW, mapH, extent, items, mergedGeo, spreadGeo, sevGeo = null, includeSeverity = false, includeStrikes, includeRadar, radarTime, bare = false }) {
    const boundsRegions = items.map((i) => i.region).filter((r) => Number.isFinite(r?.west));
    const effectiveExtent = (extent === 'current' || !boundsRegions.length) ? 'current' : extent;

    if (effectiveExtent === 'current') {
      const sevLids = SEVERITY_LAYER_IDS;
      const needToggle = (!includeRadar && X.map.getLayer('radar'))
        || (!includeStrikes && X.map.getLayer('strikes'))
        || sevLids.some((lid) => X.map.getLayer(lid));
      const savedVis = {};
      if (bare) for (const { id } of X.map.getStyle()?.layers || []) if (/^(radar|strikes|sim-strikes|hoco-|ens-|nc-)/.test(id) && id !== 'hoco-coast') { savedVis[id] = X.map.getLayoutProperty(id, 'visibility') ?? 'visible'; X.map.setLayoutProperty(id, 'visibility', 'none'); }
      if (needToggle && !bare) {
        for (const lid of ['radar', 'strikes', ...sevLids]) {
          if (!X.map.getLayer(lid)) continue;
          savedVis[lid] = X.map.getLayoutProperty?.(lid, 'visibility') ?? 'visible';
          if ((lid === 'radar' && !includeRadar) || (lid === 'strikes' && !includeStrikes)) {
            X.map.setLayoutProperty(lid, 'visibility', 'none');
          } else if (lid.startsWith('hoco-sev-')) {
            X.map.setLayoutProperty(lid, 'visibility', includeSeverity && sevGeo?.features?.length ? 'visible' : 'none');
          }
        }
      }
      try {
        await Promise.race([new Promise((r) => { X.map.once('render', r); X.map.triggerRepaint(); }), new Promise((r) => setTimeout(r, 700))]);
        const src = X.map.getCanvas();
        const srcW = src.clientWidth || src.width || mapW;
        const srcH = src.clientHeight || src.height || mapH;
        const scale = Math.max(mapW / srcW, mapH / srcH);
        const dw = srcW * scale, dh = srcH * scale;
        const ox = (mapW - dw) / 2, oy = (mapH - dh) / 2;

        // Snapshot immediately so saved map layers can be restored cleanly without affecting downstream draws
        const snap = document.createElement('canvas');
        snap.width = mapW;
        snap.height = mapH;
        snap.getContext('2d').drawImage(src, ox, oy, dw, dh);

        const nw = X.map.unproject([-ox / scale, -oy / scale]);
        const se = X.map.unproject([(mapW - ox) / scale, (mapH - oy) / scale]);
        const strikeCount = includeStrikes ? (O.strikeCount ?? null) : null;

        return {
          effectiveExtent,
          nw,
          se,
          strikeCount,
          drawMapTo(ctx, mapX, mapY) {
            ctx.drawImage(snap, mapX, mapY, mapW, mapH);
          },
          project(lon, lat) {
            const p = X.map.project ? X.map.project([lon, lat]) : { x: mapW / 2, y: mapH / 2 };
            return [ox + p.x * scale, oy + p.y * scale];
          },
          unproject(px, py) {
            return X.map.unproject([(px - ox) / scale, (py - oy) / scale]);
          },
          cleanup() {},
        };
      } finally {
        for (const [lid, v] of Object.entries(savedVis)) {
          if (X.map.getLayer(lid)) X.map.setLayoutProperty(lid, 'visibility', v);
        }
      }
    }

    const west = Math.min(...boundsRegions.map((r) => r.west));
    const south = Math.min(...boundsRegions.map((r) => r.south));
    const east = Math.max(...boundsRegions.map((r) => r.east));
    const north = Math.max(...boundsRegions.map((r) => r.north));
    const padPx = Math.round(Math.min(mapW, mapH) * 0.055);

    const strikeRes = await prepareStrikeGeo(items, includeStrikes);
    const rTime = radarTime ?? O.t;

    const host = document.createElement('div');
    host.className = 'hoco-export-offscreen';
    host.style.cssText = `position:fixed;left:-12000px;top:0;width:${mapW}px;height:${mapH}px;pointer-events:none;opacity:0;z-index:-1`;
    document.body.appendChild(host);

    let m = null;
    try {
      m = new mapboxgl.Map({
        container: host,
        style: X.styleUrl(),
        bounds: [[west, south], [east, north]],
        fitBoundsOptions: { padding: padPx, duration: 0 },
        attributionControl: false,
        interactive: false,
        fadeDuration: 0,
        projection: 'mercator',
        preserveDrawingBuffer: true,
        pixelRatio: 1,
      });

      await new Promise((resolve) => {
        let done = false;
        const fin = () => { if (!done) { done = true; resolve(); } };
        if (m.isStyleLoaded?.() && m.getStyle?.()?.sources) return setTimeout(fin, 20);
        m.once('style.load', fin);
        m.once('load', fin);
        setTimeout(fin, 10000);
      });

      m.fitBounds([[west, south], [east, north]], { padding: padPx, duration: 0 });

      const diffState = getDiffState?.();
      const diffGeo = extent === 'region' && diffState?.diffOn && diffState.lastDiff?.feats?.length
        ? { type: 'FeatureCollection', features: diffState.lastDiff.feats }
        : null;

      let rst = null;
      if (includeRadar && rTime != null) {
        rst = newRadarState('ex-radar');
        rst.add = (coords, mapInst, st) => {
          if (mapInst.getSource(st.id)) return;
          const label = mapInst.getStyle()?.layers?.find((l) => l.type === 'symbol' && l.layout && l.layout['text-field'])?.id;
          const before = mapInst.getLayer('strikes') ? 'strikes' : riskOutlineLayer(mapInst) || label;
          mapInst.addSource(st.id, { type: 'canvas', canvas: st.canvas, coordinates: coords, animate: false });
          mapInst.addLayer({
            id: st.id, type: 'raster', source: st.id,
            paint: { 'raster-opacity': X.radarOpacity ? X.radarOpacity() : 0.85, 'raster-fade-duration': 0, 'raster-resampling': 'nearest' },
          }, before);
        };
      }

      addForecastAndOverlaysToMap(m, { mergedGeo, spreadGeo, sevGeo, diffGeo, strikeGeo: strikeRes.geo, includeStrikes, includeSeverity });

      if (rst) {
        await paintRadar(m, rst, rTime, false).catch(() => {});
      }

      await mapSettled(m);
      await new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); setTimeout(r, 1000); });   // a hidden tab draws no frames: never wait for one forever
      await Promise.race([new Promise((r) => { m.once('render', r); m.triggerRepaint(); }), new Promise((r) => setTimeout(r, 350))]);

      const nw = m.unproject([0, 0]);
      const se = m.unproject([mapW, mapH]);

      return {
        effectiveExtent,
        nw,
        se,
        strikeCount: includeStrikes ? strikeRes.count : null,
        drawMapTo(ctx, mapX, mapY) {
          const cv = m.getCanvas();
          ctx.save();
          ctx.beginPath();
          ctx.rect(mapX, mapY, mapW, mapH);
          ctx.clip();
          ctx.drawImage(cv, mapX, mapY, mapW, mapH);
          ctx.restore();
        },
        project(lon, lat) {
          const p = m.project([lon, lat]);
          return [p.x, p.y];
        },
        unproject(px, py) {
          return m.unproject([px, py]);
        },
        cleanup() {
          try { m?.remove(); } catch {}
          host.remove();
        },
      };
    } catch (err) {
      try { m?.remove(); } catch {}
      host.remove();
      throw err;
    }
  }

  // Resolve once every tile and source is loaded and drawn (up to 40 s), so a slow phone or network never
  // exports a half-drawn base map. After the cap it carries on with what is there.
  async function mapSettled(m, ms = 40000) {
    const end = Date.now() + ms;
    m.triggerRepaint();
    for (;;) {
      await new Promise((r) => { m.once('idle', r); setTimeout(r, 1500); });
      if (m.loaded?.() && m.areTilesLoaded?.()) return;
      if (Date.now() > end) return;
      m.triggerRepaint();
    }
  }

  // Exact linear Mercator projector for animations (lets us release offscreen Mapbox GL immediately)
  function createMercatorProjector(nw, se, mapW, mapH) {
    const nx0 = lon2norm(nw.lng), nx1 = lon2norm(se.lng);
    const ny0 = lat2norm(nw.lat), ny1 = lat2norm(se.lat);
    const spanX = Math.max(1e-8, nx1 - nx0);
    const spanY = Math.max(1e-8, ny1 - ny0);
    return {
      approxZoom: Math.log2((mapW / 256) / spanX),
      project(lon, lat) {
        return [(lon2norm(lon) - nx0) / spanX * mapW, (lat2norm(lat) - ny0) / spanY * mapH];
      },
      unproject(px, py) {
        return { lng: norm2lon(nx0 + (px / mapW) * spanX), lat: norm2lat(ny0 + (py / mapH) * spanY) };
      },
    };
  }

  // Draw official square Handry Outlook logo from v3/icons/icon-512.png
  function drawBrandLogo(ctx, logoImg, { mapX, mapY, mapW, mapH, padIn, isDark, u, sizeOverride = null }) {
    const halo = isDark ? 'rgba(8,14,24,0.92)' : 'rgba(255,255,255,0.94)';
    const ink = isDark ? '#f8fafc' : '#0b1320';
    const size = Math.round(sizeOverride ?? 136 * u);

    if (logoImg && logoImg.naturalWidth > 0) {
      const nw = logoImg.naturalWidth, nh = logoImg.naturalHeight;
      const x = mapX + mapW - padIn - size;
      const y = mapY + mapH - padIn - size;
      const radius = Math.max(8, 12 * u);

      ctx.save();
      ctx.shadowColor = isDark ? 'rgba(0,0,0,0.55)' : 'rgba(15,23,42,0.28)';
      ctx.shadowBlur = Math.max(5, 8 * u);
      ctx.shadowOffsetY = Math.max(2, 3 * u);
      roundRectPath(ctx, x, y, size, size, radius);
      ctx.fillStyle = '#283673';
      ctx.fill();
      ctx.restore();

      ctx.save();
      roundRectPath(ctx, x, y, size, size, radius);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(logoImg, 0, 0, nw, nh, x, y, size, size);
      ctx.restore();

      ctx.save();
      roundRectPath(ctx, x, y, size, size, radius);
      ctx.strokeStyle = isDark ? 'rgba(248,250,252,0.58)' : 'rgba(255,255,255,0.92)';
      ctx.lineWidth = Math.max(1.5, 2.2 * u);
      ctx.stroke();
      ctx.restore();
      return { w: size, h: size };
    }

    // Minimal text fallback if local asset failed to load
    ctx.font = `800 ${Math.max(12, Math.round(20 * u))}px Inter, system-ui, sans-serif`;
    const fallback = 'Handry Outlook';
    const w = Math.ceil(ctx.measureText(fallback).width);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    drawHalodText(ctx, fallback, mapX + mapW - padIn, mapY + mapH - padIn + 1, halo, ink, Math.max(3, 4.5 * u));
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    return { w, h: Math.round(28 * u) };
  }

  function drawDomainBoxes(ctx, { items, mapX, mapY, mapW, mapH, project, isDark, singleRegion, logoBox, stampBox }) {
    const boxRegions = items.filter((it) => Number.isFinite(it.region?.west));
    if (!boxRegions.length) return;
    const u = Math.min(mapW, mapH) / 900;
    const haloCol = isDark ? 'rgba(10,16,28,0.88)' : 'rgba(255,255,255,0.88)';
    const strokeCol = isDark ? '#f8fafc' : '#0f1b2d';

    const projected = boxRegions.map((it) => {
      const r = it.region;
      const nw = project(r.west, r.north), se = project(r.east, r.south);
      const x0 = mapX + Math.min(nw[0], se[0]);
      const y0 = mapY + Math.min(nw[1], se[1]);
      const x1 = mapX + Math.max(nw[0], se[0]);
      const y1 = mapY + Math.max(nw[1], se[1]);
      return { it, x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
    });

    ctx.save();
    ctx.beginPath();
    ctx.rect(mapX, mapY, mapW, mapH);
    ctx.clip();

    for (const b of projected) {
      ctx.strokeStyle = haloCol;
      ctx.lineWidth = Math.max(2.6, 3.4 * u);
      ctx.strokeRect(b.x0, b.y0, b.w, b.h);

      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = Math.max(1.4, 1.8 * u);
      ctx.strokeRect(b.x0, b.y0, b.w, b.h);

      const arm = Math.min(14 * u, b.w * 0.16, b.h * 0.16);
      if (arm >= 5) {
        ctx.lineWidth = Math.max(2.2, 2.8 * u);
        ctx.beginPath();
        ctx.moveTo(b.x0, b.y0 + arm); ctx.lineTo(b.x0, b.y0); ctx.lineTo(b.x0 + arm, b.y0);
        ctx.moveTo(b.x1 - arm, b.y0); ctx.lineTo(b.x1, b.y0); ctx.lineTo(b.x1, b.y0 + arm);
        ctx.moveTo(b.x1, b.y1 - arm); ctx.lineTo(b.x1, b.y1); ctx.lineTo(b.x1 - arm, b.y1);
        ctx.moveTo(b.x0 + arm, b.y1); ctx.lineTo(b.x0, b.y1); ctx.lineTo(b.x0, b.y1 - arm);
        ctx.stroke();
      }
    }

    const placed = [
      // Reserve bottom-left URL attribution and bottom-right official logo + optional top-right timestamp badge
      { x: mapX, y: mapY + mapH - 42 * u, w: Math.min(mapW * 0.44, 340 * u), h: 42 * u },
      { x: mapX + mapW - ((logoBox?.w || 180) + 28 * u), y: mapY + mapH - ((logoBox?.h || 56) + 28 * u), w: (logoBox?.w || 180) + 28 * u, h: (logoBox?.h || 56) + 28 * u },
    ];
    if (stampBox) placed.push(stampBox);

    const fontSize = Math.max(10, Math.round(12 * u));
    const pillPadX = Math.round(7 * u);
    const pillH = Math.round(fontSize + 9 * u);
    const swSize = Math.round(8 * u);
    const inset = Math.round(7 * u);
    ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;

    for (const b of projected) {
      if (b.w < 54 || b.h < 28) continue;
      const pk = b.it.peak?.risk ?? 0, mc = isOutlook(b.it.run) ? outlookCat(b.it.geo) : null;
      const band = mc ? { fill: mc.color } : pk >= 5 ? X.bandFor(pk) : null;
      const pkTxt = mc ? ` · ${mc.title}` : pk >= 5 ? ` · ${Math.round(pk)}%` : singleRegion ? '' : ' · <5%';
      const label = `${b.it.region.name.toUpperCase()}${pkTxt}`;
      const textW = ctx.measureText(label).width;
      const hasSwatch = !!band;
      const pillW = Math.round(pillPadX * 2 + textW + (hasSwatch ? swSize + 5 * u : 0));
      if (pillW > b.w - 8) continue;

      const cands = [
        { x: b.x0 + inset, y: b.y0 + inset },
        { x: b.x1 - pillW - inset, y: b.y0 + inset },
        { x: b.x0 + inset, y: b.y1 - pillH - inset },
        { x: b.x1 - pillW - inset, y: b.y1 - pillH - inset },
      ];
      let best = null, bestPenalty = Infinity;
      for (const c of cands) {
        const rect = { x: c.x, y: c.y, w: pillW, h: pillH };
        const inMap = rect.x >= mapX + 3 && rect.y >= mapY + 3 && rect.x + rect.w <= mapX + mapW - 3 && rect.y + rect.h <= mapY + mapH - 3;
        if (!inMap) continue;
        let penalty = 0;
        for (const p of placed) if (rectsOverlap(rect, p, 4)) penalty += 100;
        for (const ob of projected) {
          if (ob === b) continue;
          const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
          if (cx >= ob.x0 && cx <= ob.x1 && cy >= ob.y0 && cy <= ob.y1) penalty += 15;
        }
        if (penalty < bestPenalty) { bestPenalty = penalty; best = rect; }
      }
      if (!best) continue;
      placed.push(best);

      ctx.fillStyle = isDark ? 'rgba(11,18,32,0.88)' : 'rgba(255,255,255,0.92)';
      ctx.strokeStyle = isDark ? 'rgba(248,250,252,0.6)' : 'rgba(15,27,45,0.45)';
      ctx.lineWidth = Math.max(1, 1.1 * u);
      roundRectPath(ctx, best.x, best.y, best.w, best.h, 4 * u);
      ctx.fill();
      ctx.stroke();

      let tx = best.x + pillPadX;
      if (hasSwatch) {
        ctx.fillStyle = band.fill;
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 0.8;
        ctx.fillRect(tx, best.y + (best.h - swSize) / 2, swSize, swSize);
        ctx.strokeRect(tx, best.y + (best.h - swSize) / 2, swSize, swSize);
        tx += swSize + 5 * u;
      }
      ctx.fillStyle = isDark ? '#f8fafc' : '#0f1b2d';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, tx, best.y + best.h / 2 + 0.5);
    }
    ctx.restore();
    ctx.textBaseline = 'alphabetic';
  }

  function drawGraticuleAndTicks(ctx, { mapX, mapY, mapW, mapH, project, unproject, isDark, u, drawLeftTicks = true, drawBottomTicks = true }) {
    let corners;
    try {
      corners = [unproject(0, 0), unproject(mapW, 0), unproject(mapW, mapH), unproject(0, mapH)];
    } catch { return; }
    if (!corners.every((c) => c && Number.isFinite(c.lng) && Number.isFinite(c.lat))) return;

    const minLon = Math.min(...corners.map((c) => c.lng));
    const maxLon = Math.max(...corners.map((c) => c.lng));
    const minLat = Math.min(...corners.map((c) => c.lat));
    const maxLat = Math.max(...corners.map((c) => c.lat));

    const lonStep = niceDegStep(maxLon - minLon, mapW > 950 ? 6 : 4);
    const latStep = niceDegStep(maxLat - minLat, mapH > 950 ? 6 : 4);
    const lons = pickTicks(minLon, maxLon, lonStep);
    const lats = pickTicks(minLat, maxLat, latStep);

    ctx.save();
    ctx.beginPath();
    ctx.rect(mapX, mapY, mapW, mapH);
    ctx.clip();
    ctx.strokeStyle = isDark ? 'rgba(241,245,249,0.16)' : 'rgba(15,23,42,0.14)';
    ctx.lineWidth = Math.max(0.7, 0.9 * u);
    ctx.setLineDash([4 * u, 4 * u]);

    for (const lon of lons) {
      const a = project(lon, maxLat), b = project(lon, minLat);
      ctx.beginPath();
      ctx.moveTo(mapX + a[0], mapY);
      ctx.lineTo(mapX + b[0], mapY + mapH);
      ctx.stroke();
    }
    for (const lat of lats) {
      const a = project(minLon, lat), b = project(maxLon, lat);
      ctx.beginPath();
      ctx.moveTo(mapX, mapY + a[1]);
      ctx.lineTo(mapX + mapW, mapY + b[1]);
      ctx.stroke();
    }
    ctx.restore();

    if (!drawLeftTicks && !drawBottomTicks) return;

    const tickLen = Math.round(5 * u);
    ctx.font = `600 ${Math.max(10, Math.round(12 * u))}px Inter, system-ui, sans-serif`;
    ctx.strokeStyle = '#0f172a';
    ctx.fillStyle = '#334155';
    ctx.lineWidth = Math.max(1.1, 1.3 * u);

    if (drawLeftTicks) {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      let lastLatY = -Infinity;
      for (const lat of lats) {
        const py = mapY + project((minLon + maxLon) / 2, lat)[1];
        if (py < mapY + 10 * u || py > mapY + mapH - 10 * u) continue;
        ctx.beginPath();
        ctx.moveTo(mapX - tickLen, py);
        ctx.lineTo(mapX, py);
        ctx.stroke();
        if (Math.abs(py - lastLatY) >= 24 * u) {
          ctx.fillText(fmtLat(lat), mapX - tickLen - 4 * u, py);
          lastLatY = py;
        }
      }
    }

    if (drawBottomTicks) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      let lastLonX = -Infinity;
      for (const lon of lons) {
        const px = mapX + project(lon, (minLat + maxLat) / 2)[0];
        if (px < mapX + 18 * u || px > mapX + mapW - 18 * u) continue;
        ctx.beginPath();
        ctx.moveTo(px, mapY + mapH);
        ctx.lineTo(px, mapY + mapH + tickLen);
        ctx.stroke();
        if (px - lastLonX >= 46 * u) {
          ctx.fillText(fmtLon(lon), px, mapY + mapH + tickLen + 3 * u);
          lastLonX = px;
        }
      }
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  function drawLegendStrip(ctx, { W, mapX, mapW, stripY, spreadActive, includeStrikes, includeRadar, sevLevels = [], u, manual = null, lowBand = false }) {
    const F = (sz, wt = 700) => `${wt} ${Math.max(10, Math.round(sz * u))}px Inter, system-ui, sans-serif`;
    const isSpread = spreadActive;
    const barH = Math.round(16 * u);
    const barTop = stripY + Math.round(24 * u);
    const showExtras = includeStrikes || includeRadar;
    const showSev = !isSpread && Array.isArray(sevLevels) && sevLevels.length > 0;
    const wideInline = includeStrikes && !includeRadar && W >= 1360;

    const labelStr = manual ? 'Category:' : isSpread ? 'Spread (pp):' : 'Risk (%):';
    ctx.font = F(14.5, 700);
    const lblW = Math.ceil(ctx.measureText(labelStr).width) + Math.round(14 * u);
    const bands = manual ? [1, 2, 3, 4, 5, 0] : isSpread ? (X.SPREAD_BANDS || []) : lowBand ? [{ min: 1, fill: '#cdeee1' }, ...X.BANDS] : X.BANDS;
    const endLabel = isSpread ? '30+' : '100%';
    ctx.font = F(12.5, 600);
    const endCapW = Math.ceil(ctx.measureText(endLabel).width / 2) + Math.round(6 * u);
    const capPx = bands.length <= 6 ? 420 * u : (wideInline ? Math.min(mapW * 0.54, 740 * u) : 920 * u);
    const maxBarW = Math.min(mapW - lblW - endCapW, capPx);
    const barX = mapX + lblW;
    const barW = Math.max(180 * u, maxBarW);
    const cellW = barW / bands.length;

    ctx.font = F(14.5, 700);
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelStr, mapX, barTop + barH / 2);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.font = F(12.5, 600);
    if (manual) {   // five category swatches with their names, then the severe outline
      // short names (LOW, SLGT…) for every cell if any full name would not fit
      const shortNames = bands.some((r) => ctx.measureText(MCATS()[r]?.title || 'Severe').width > cellW - 4 * u);
      bands.forEach((r, i) => {
        const cx = barX + i * cellW, c = MCATS()[r];
        if (c) { ctx.fillStyle = c.color; ctx.fillRect(cx, barTop, cellW + 0.5, barH); }
        else { ctx.fillStyle = '#ffffff'; ctx.fillRect(cx, barTop, cellW, barH); ctx.strokeStyle = '#111111'; ctx.lineWidth = Math.max(2, 3 * u); ctx.strokeRect(cx + 2 * u, barTop + 2 * u, cellW - 4 * u, barH - 4 * u); }
        ctx.fillStyle = '#0f172a'; ctx.fillText(shortNames ? (c ? c.short : 'SEV') : (c ? c.title : 'Severe'), cx + cellW / 2, barTop - 5 * u);
      });
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = Math.max(1.2, 1.3 * u); ctx.strokeRect(barX, barTop, barW, barH);
    } else bands.forEach((b, i) => {
      const fill = isSpread ? b[1] : b.fill;
      const val = isSpread ? b[0] : b.min;
      const cx = barX + i * cellW;
      ctx.fillStyle = fill;
      ctx.fillRect(cx, barTop, cellW + 0.5, barH);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = Math.max(1, 1 * u);
      ctx.beginPath();
      ctx.moveTo(cx, barTop - 3.5 * u);
      ctx.lineTo(cx, barTop + barH);
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      const txt = isSpread && i === bands.length - 1 ? `${val}+` : String(val);
      ctx.fillText(txt, cx, barTop - 5 * u);
    });
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = Math.max(1.2, 1.3 * u);
    ctx.strokeRect(barX, barTop, barW, barH);
    if (!isSpread && !manual) {
      ctx.beginPath();
      ctx.moveTo(barX + barW, barTop - 3.5 * u);
      ctx.lineTo(barX + barW, barTop + barH);
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.fillText('100%', barX + barW, barTop - 5 * u);
    }

    if (!showExtras && !showSev) {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      return;
    }

    ctx.textAlign = 'left';
    const secY = wideInline ? (barTop + barH / 2) : (barTop + barH + 18 * u);
    let sx = wideInline ? (barX + barW + 44 * u) : mapX;
    if (showExtras) {
      if (includeStrikes) {
        ctx.font = F(13.5, 700);
        ctx.fillStyle = '#0f172a';
        ctx.textBaseline = 'middle';
        ctx.fillText('Strikes:', sx, secY);
        sx += ctx.measureText('Strikes:').width + 10 * u;
        ctx.font = F(12.5, 600);
        const rDot = Math.max(4, 5.5 * u);
        for (const [col, name] of STRIKE_CLASSES) {
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(sx + rDot, secY, rDot, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#1a1205';
          ctx.lineWidth = 1;
          ctx.stroke();
          sx += rDot * 2 + 5 * u;
          ctx.fillStyle = '#1e293b';
          ctx.fillText(name, sx, secY);
          sx += ctx.measureText(name).width + 12 * u;
        }
      }

      if (includeRadar && sx + 170 * u <= mapX + mapW) {
        if (includeStrikes) sx += 8 * u;
        ctx.font = F(13.5, 700);
        ctx.fillStyle = '#0f172a';
        ctx.textBaseline = 'middle';
        ctx.fillText('Rain (mm/h):', sx, secY);
        sx += ctx.measureText('Rain (mm/h):').width + 8 * u;
        const rw = Math.min(180 * u, mapX + mapW - sx - 10 * u);
        const rh = Math.round(10 * u);
        const grad = ctx.createLinearGradient(sx, 0, sx + rw, 0);
        ['#c8e8b4', '#36b038', '#00741c', '#e8e800', '#ffa800', '#ef1c00', '#a30014', '#b40078', '#6a00b8']
          .forEach((c, idx, arr) => grad.addColorStop(idx / (arr.length - 1), c));
        ctx.fillStyle = grad;
        ctx.fillRect(sx, secY - rh / 2, rw, rh);
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1;
        ctx.strokeRect(sx, secY - rh / 2, rw, rh);
      }
    }

    if (showSev) {
      const sevY = (showExtras && !wideInline) ? (barTop + barH + 44 * u) : (barTop + barH + 18 * u);
      let lx = mapX;
      ctx.font = F(13.5, 700);
      ctx.fillStyle = '#0f172a';
      ctx.textBaseline = 'middle';
      ctx.fillText('Severity:', lx, sevY);
      lx += ctx.measureText('Severity:').width + 10 * u;
      const swW = Math.round(18 * u);
      const swH = Math.round(11 * u);
      ctx.font = F(12.5, 600);
      for (const lvl of sevLevels) {
        const meta = SEVERITY_LEVELS[lvl];
        if (!meta) continue;
        const syTop = sevY - swH / 2;
        ctx.save();
        ctx.fillStyle = meta.color;
        ctx.globalAlpha = 0.18;
        ctx.fillRect(lx, syTop, swW, swH);
        ctx.beginPath();
        ctx.rect(lx, syTop, swW, swH);
        ctx.clip();
        ctx.strokeStyle = meta.color;
        ctx.globalAlpha = 0.75;
        ctx.lineWidth = Math.max(1.1, 1.4 * u);
        for (let hx = -swH; hx < swW + swH; hx += Math.max(4, Math.round(5 * u))) {
          ctx.beginPath();
          ctx.moveTo(lx + hx, syTop + swH);
          ctx.lineTo(lx + hx + swH, syTop);
          ctx.stroke();
        }
        ctx.restore();
        ctx.save();
        ctx.strokeStyle = meta.color;
        ctx.lineWidth = Math.max(1.3, 1.6 * u);
        if (lvl === 1) ctx.setLineDash([Math.max(2.5, 3 * u), Math.max(1.5, 2 * u)]);
        ctx.strokeRect(lx, syTop, swW, swH);
        ctx.restore();
        lx += swW + 6 * u;
        ctx.fillStyle = '#1e293b';
        ctx.fillText(meta.label, lx, sevY);
        lx += ctx.measureText(meta.label).width + 14 * u;
      }
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  function computeLayout({ W, H, run, extent, items, includeStrikes, includeRadar, includeSeverity = false, hazards4 = false, sevLevels = [], withKey, withBbox, withGraticule, radarTime, strikeCount, obsStamp, ncWhat = null, ncNote = '', ncRows = 0, ncValid = '' }) {
    const u = Math.min(W, H) / 1080;
    const F = (sz, wt = 700) => `${wt} ${Math.max(10, Math.round(sz * u))}px Inter, system-ui, sans-serif`;
    const isStory = W < H;
    const leftM = Math.round((withGraticule ? 54 : 26) * u);
    const rightM = Math.round(24 * u);
    const topPad = Math.round(18 * u);
    const mapW = W - leftM - rightM;

    const spreadActive = !!X.spreadActive?.();
    const multiRegion = items.length > 1;
    const st = X.startOf(run), en = X.endOf(run), cr = X.created(run);
    const domainTag = extent === 'current'
      ? `${canonicalRegion(run).name} · Current View`
      : multiRegion
        ? `All Available Regions (${items.length})`
        : `${items[0].region.name} · Full Domain`;

    const manualRun = isOutlook(run), mCat = manualRun ? outlookCat(items[0]?.geo) : null, mSev = manualRun && items.some((it) => outlookSevere(it.geo));
    const titleText = manualRun ? 'Manual HOCO · Forecaster Thunderstorm Outlook' : spreadActive
      ? 'HOCO Model Spread · Standard Deviation Across Fields (pp)'
      : hazards4
        ? '4-Panel Severe Hazard Breakdown · Lightning within 20 km (%)'
        : run.type === 'nowcast'
          ? ncTitle(ncWhat)
          : run.type === 'timing'
            ? 'Hourcast Short-Window Lightning Risk within 20 km (%)'
            : run.type === 'ai'
              ? 'AI HOCO Thunderstorm Outlook · Lightning within 20 km (%)'
              : 'HOCO Thunderstorm Outlook · Lightning within 20 km (%)';

    const typeTag = run.type === 'nowcast'
      ? `NOWCAST (BETA)${run.live ? ' · LIVE' : ' · ARCHIVE'}`
      : manualRun ? `MANUAL HOCO v${run.manual?.version || 1}${run.manual?.forecaster ? ` · ${run.manual.forecaster}` : ''}` : run.type === 'timing' && run.ownerId
      ? 'MANUAL HOURCAST HOCO'
      : (X.runLabel ? X.runLabel(run) : (X.TYPE_LABEL?.[run.type] || 'HOCO'));
    const dayPrefix = run.type === 'nowcast'
      ? 'Nowcast'
      : run.type === 'timing'
      ? (run.ownerId ? 'Manual Hourcast HOCO' : `Day ${X.S.day} Hourcast`)
      : X.S.custom
        ? typeTag
        : `Day ${X.S.day}`;
    const validStr = ncValid ? ncValid : (run.type === 'timing' || run.type === 'nowcast') && run.windowValidity
      ? `${dayPrefix}  Valid: ${run.windowValidity}`
      : `${dayPrefix}  Valid: ${st && en ? `${fmtUtc(st)} – ${fmtUtc(en)}` : '–'}`;
    const initStr = `${manualRun ? 'Issued' : 'Init'}: ${cr ? fmtUtc(cr) : '–'}  ${typeTag}${X.S.archive && run.type !== 'nowcast' ? '  ARCHIVE' : ''}`;

    const peakParts = items
      .map((it) => `${it.region.name}: ${it.peak?.risk >= 5 ? Math.round(it.peak.risk) + '%' : '<5%'}`)
      .join('  ·  ');

    // Never mention external radar/strike data providers on exported media
    const microParts = [manualRun ? `Top category: ${mCat ? mCat.title : '–'}${mSev ? ' · severe weather possible (black outline)' : ''}` : `Peak${ncWhat ? ' chance' : ''}: ${peakParts}`];
    if (run.type === 'nowcast' && run.src) microParts.push(`Base: ${run.src}`);
    if (!spreadActive && includeSeverity && sevLevels.length) {
      const maxSev = Math.max(...sevLevels);
      const hzLabels = formatHazards([...new Set(items.flatMap((it) => runHazards(it.run)))], maxSev);
      microParts.push(`Severe: Level ${maxSev}${hzLabels.length ? ` (${hzLabels.join(', ')})` : ''}`);
    }
    if (obsStamp) microParts.push(`Obs: ${fmtUtc(new Date(obsStamp))}`);
    else if (includeRadar && radarTime != null) microParts.push(`Radar: ${fmtUtc(new Date(radarTime))}`);
    if (includeStrikes && strikeCount != null) microParts.push(`Strikes: ${strikeCount}`);
    if (ncNote) microParts.push(ncNote);
    const microLeft = microParts.join('  ·  ');
    const microRight = 'Map © Mapbox © OpenStreetMap';

    const tmpCtx = document.createElement('canvas').getContext('2d');
    tmpCtx.font = F(17.5, 600);
    const metaWrapped = isStory || (tmpCtx.measureText(validStr).width + tmpCtx.measureText(initStr).width + 24 * u > mapW);

    const headerH = Math.round(topPad + (isStory ? 28 : 30) * u + (metaWrapped ? 44 : 24) * u + 22 * u);
    const tickBandH = withGraticule ? Math.round(24 * u) : Math.round(10 * u);
    const showObsRow = !((includeStrikes && !includeRadar && W >= 1360) || (!includeStrikes && !includeRadar));
    const showSevRow = !spreadActive && includeSeverity && sevLevels.length > 0;
    const extraLegendRow = ((showObsRow ? 1 : 0) + (showSevRow ? 1 : 0)) * Math.round(28 * u);
    const legendH = withKey ? ncWhat ? Math.round((24 + 34 * ncRows) * u) : Math.round(52 * u + extraLegendRow) : Math.round(12 * u);
    const bottomPad = Math.round(10 * u);
    const mapX = leftM;
    const mapY = headerH;
    const mapH = Math.max(260, H - mapY - tickBandH - legendH - bottomPad);

    return {
      W, H, u, F, isStory, topPad, mapX, mapY, mapW, mapH, tickBandH, legendH,
      spreadActive, multiRegion, domainTag, titleText, validStr, initStr, microLeft, microRight, metaWrapped,
      manual: manualRun ? { severe: mSev } : null, nc: null,
      lowBand: run.type === 'timing' || run.type === 'nowcast',   // Hourcast & Nowcast maps carry a light 1-5% band
    };
  }

  function drawChartHeader(g, layout) {
    const {
      W, H, u, F, isStory, topPad, mapX, mapY, mapW,
      domainTag, titleText, validStr, initStr, microLeft, microRight, metaWrapped,
    } = layout;

    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);

    let y = topPad + Math.round(22 * u);
    g.font = F(isStory ? 13.5 : 15, 700);
    const domW = g.measureText(domainTag).width;
    g.textAlign = 'right';
    g.fillStyle = '#1e3a8a';
    g.fillText(domainTag, mapX + mapW, y);

    g.textAlign = 'left';
    g.font = F(isStory ? 22 : 25, 800);
    g.fillStyle = '#0b1320';
    g.fillText(titleText, mapX, y, Math.max(120, mapW - domW - 14 * u));

    y += Math.round((isStory ? 24 : 25) * u);
    g.font = F(isStory ? 15.5 : 17, 600);
    g.fillStyle = '#1e293b';
    if (metaWrapped) {
      g.fillText(validStr, mapX, y, mapW);
      y += Math.round(20 * u);
      g.fillStyle = '#334155';
      g.fillText(initStr, mapX, y, mapW);
    } else {
      g.fillText(validStr, mapX, y);
      g.textAlign = 'right';
      g.fillText(initStr, mapX + mapW, y);
      g.textAlign = 'left';
    }

    const microY = mapY - Math.round(6 * u);
    g.font = F(11.5, 500);
    g.fillStyle = '#475569';
    g.textAlign = 'right';
    const mrW = g.measureText(microRight).width;
    g.fillText(microRight, mapX + mapW, microY);
    g.textAlign = 'left';
    g.fillText(microLeft, mapX, microY, Math.max(100, mapW - mrW - 16 * u));
  }

  function drawTimestampBadge(g, { mapX, mapY, mapW, stampText, isDark, F, u }) {
    if (!stampText) return null;
    g.font = F(13.5, 700);
    const tw = g.measureText(stampText).width;
    const sxPad = Math.round(10 * u);
    const pillW = Math.round(tw + sxPad * 2 + 10 * u);
    const pillH = Math.round(26 * u);
    const px = mapX + mapW - Math.round(12 * u) - pillW;
    const py = mapY + Math.round(12 * u);

    g.save();
    g.fillStyle = isDark ? 'rgba(11,18,32,0.9)' : 'rgba(255,255,255,0.94)';
    g.strokeStyle = isDark ? 'rgba(248,250,252,0.65)' : 'rgba(15,27,45,0.55)';
    g.lineWidth = Math.max(1.2, 1.3 * u);
    roundRectPath(g, px, py, pillW, pillH, 5 * u);
    g.fill();
    g.stroke();

    g.beginPath();
    g.arc(px + sxPad + 3 * u, py + pillH / 2, Math.max(3, 3.5 * u), 0, Math.PI * 2);
    g.fillStyle = '#16a34a';
    g.fill();

    g.fillStyle = isDark ? '#f8fafc' : '#0f172a';
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillText(stampText, px + sxPad + 11 * u, py + pillH / 2 + 0.5);
    g.restore();
    g.textBaseline = 'alphabetic';
    return { x: px, y: py, w: pillW, h: pillH };
  }

  function computeQuadGeometry(layout) {
    const { u, mapX, mapY, mapW, mapH } = layout;
    const gap = Math.round(10 * u);
    const cellW = Math.floor((mapW - gap) / 2);
    const cellH = Math.floor((mapH - gap) / 2);
    const barH = Math.max(22, Math.round(28 * u));
    const subW = cellW;
    const subH = Math.max(110, cellH - barH);
    const cells = HAZARD_PANELS.map((panel, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = mapX + col * (cellW + gap);
      const cy = mapY + row * (cellH + gap);
      return { idx, col, row, panel, cx, cy, cellW, cellH, barH, mx: cx, my: cy + barH, subW, subH };
    });
    return { gap, cellW, cellH, barH, subW, subH, cells };
  }

  function composeChartFrame(g, layout, {
    drawMapLayer, project, unproject, items, extent, isDark, logoImg,
    withGraticule, withBbox, withKey, includeStrikes, includeRadar, sevLevels = [],
    stampText, progressFrac,
  }) {
    const {
      W, u, F, mapX, mapY, mapW, mapH, tickBandH, legendH,
      spreadActive, multiRegion,
    } = layout;

    drawChartHeader(g, layout);

    // Base map + animated/static overlays inside clipped map frame
    g.save();
    g.beginPath();
    g.rect(mapX, mapY, mapW, mapH);
    g.clip();
    drawMapLayer(g, mapX, mapY, mapW, mapH);
    g.restore();

    if (withGraticule) {
      drawGraticuleAndTicks(g, { mapX, mapY, mapW, mapH, project, unproject, isDark, u });
    }

    const stampBox = drawTimestampBadge(g, { mapX, mapY, mapW, stampText, isDark, F, u });

    if (progressFrac != null) {
      const barH = Math.max(3, Math.round(4 * u));
      g.fillStyle = isDark ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.12)';
      g.fillRect(mapX, mapY, mapW, barH);
      g.fillStyle = '#2f5fe0';
      g.fillRect(mapX, mapY, Math.round(mapW * Math.max(0, Math.min(1, progressFrac))), barH);
    }

    const estLogoSize = Math.round(136 * u);
    const estLogoW = logoImg && logoImg.naturalWidth > 0 ? estLogoSize : Math.round(145 * u);
    const estLogoH = logoImg && logoImg.naturalWidth > 0 ? estLogoSize : Math.round(28 * u);

    if (withBbox) {
      drawDomainBoxes(g, {
        items, mapX, mapY, mapW, mapH,
        project,
        isDark,
        singleRegion: !multiRegion && extent !== 'current',
        logoBox: { w: estLogoW, h: estLogoH },
        stampBox,
      });
    }

    const halo = isDark ? 'rgba(8,14,24,0.92)' : 'rgba(255,255,255,0.94)';
    const ink = isDark ? '#f8fafc' : '#0b1320';
    const padIn = Math.round(12 * u);

    g.font = F(16, 700);
    g.textAlign = 'left';
    g.textBaseline = 'bottom';
    drawHalodText(g, 'handry-outlook.github.io/HOCO-V2.0', mapX + padIn, mapY + mapH - padIn + 1, halo, ink, Math.max(3, 4.5 * u));
    g.textBaseline = 'alphabetic';

    drawBrandLogo(g, logoImg, { mapX, mapY, mapW, mapH, padIn, isDark, u });

    g.strokeStyle = '#0f172a';
    g.lineWidth = Math.max(1.6, 2 * u);
    g.lineJoin = 'miter';
    g.strokeRect(mapX, mapY, mapW, mapH);

    if (withKey && layout.nc) drawNcLegend(g, layout, mapY + mapH + tickBandH);
    else if (withKey) {
      drawLegendStrip(g, {
        W, mapX, mapW,
        stripY: mapY + mapH + tickBandH,
        stripH: legendH,
        spreadActive,
        includeStrikes,
        includeRadar,
        sevLevels,
        u,
        manual: layout.manual,
        lowBand: layout.lowBand,
      });
    }
  }

  function composeHazardQuadFrame(g, layout, quad, {
    panelSevGeos, drawSubMap, project, unproject, items, extent, isDark, logoImg,
    withGraticule, withBbox, withKey, includeStrikes, includeRadar, sevLevels = [],
    stampText, progressFrac,
  }) {
    const { W, u, F, mapX, mapY, mapW, mapH, tickBandH, legendH, spreadActive, multiRegion } = layout;

    drawChartHeader(g, layout);

    const halo = isDark ? 'rgba(8,14,24,0.92)' : 'rgba(255,255,255,0.94)';
    const ink = isDark ? '#f8fafc' : '#0b1320';
    const padIn = Math.round(9 * u);
    const logoSize = Math.round(88 * u);
    const estLogoW = logoImg && logoImg.naturalWidth > 0 ? logoSize : Math.round(115 * u);
    const estLogoH = logoImg && logoImg.naturalWidth > 0 ? logoSize : Math.round(24 * u);

    for (const c of quad.cells) {
      const { idx, col, row, panel, cx, cy, cellW, cellH, barH, mx, my, subW, subH } = c;
      const pSev = panelSevGeos[idx];
      const maxLvl = Number(pSev?.properties?.maxLevel || 0);
      const lvlMeta = SEVERITY_LEVELS[maxLvl];
      const pkVal = pSev?.properties?.peakMetric;

      // 1. Panel header bar
      g.fillStyle = isDark ? '#0f172a' : '#f8fafc';
      g.fillRect(cx, cy, cellW, barH);
      g.fillStyle = panel.accent;
      g.fillRect(cx, cy, Math.max(4, Math.round(5 * u)), barH);

      const badgeTxt = maxLvl >= 1 ? `Level ${maxLvl}` : 'No threat';
      g.font = F(12, 800);
      const bTextW = g.measureText(badgeTxt).width;
      const bPadX = Math.round(8 * u);
      const bW = Math.round(bTextW + bPadX * 2);
      const bH = Math.round(barH * 0.66);
      const bx = cx + cellW - bW - Math.round(8 * u);
      const by = cy + Math.round((barH - bH) / 2);

      g.fillStyle = maxLvl >= 1 ? (lvlMeta?.color || '#d97706') : (isDark ? '#1e293b' : '#e2e8f0');
      roundRectPath(g, bx, by, bW, bH, bH / 2);
      g.fill();

      g.fillStyle = maxLvl >= 1 ? '#ffffff' : (isDark ? '#cbd5e1' : '#475569');
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(badgeTxt, bx + bW / 2, cy + barH / 2 + 0.5);

      let pkStr = '';
      if (maxLvl >= 1 && pkVal != null && Number.isFinite(Number(pkVal))) {
        if (panel.key === 'tornado') pkStr = ` · STP ${Number(pkVal).toFixed(1)}`;
        else if (panel.key === 'hail') pkStr = ` · SCP ${Number(pkVal).toFixed(1)}`;
        else if (panel.key === 'wind') pkStr = ` · ${Math.round(Number(pkVal))} mph`;
      }
      g.font = F(14.5, 800);
      g.fillStyle = isDark ? '#f8fafc' : '#0f172a';
      g.textAlign = 'left';
      g.fillText(`${panel.title}${pkStr}`, cx + Math.round(12 * u), cy + barH / 2 + 0.5, Math.max(80, bx - cx - Math.round(18 * u)));
      g.textBaseline = 'alphabetic';

      // 2. Clipped sub-map (base + default thunderstorm risk + single-hazard severity overlay)
      g.save();
      g.beginPath();
      g.rect(mx, my, subW, subH);
      g.clip();
      drawSubMap(g, mx, my, subW, subH, pSev, idx);
      g.restore();

      if (withGraticule) {
        drawGraticuleAndTicks(g, {
          mapX: mx, mapY: my, mapW: subW, mapH: subH, project, unproject, isDark, u: Math.max(0.72, u * 0.85),
          drawLeftTicks: col === 0,
          drawBottomTicks: row === 1,
        });
      }

      const cellStamp = idx === 1 ? drawTimestampBadge(g, { mapX: mx, mapY: my, mapW: subW, stampText, isDark, F, u: Math.max(0.75, u * 0.85) }) : null;

      if (progressFrac != null && row === 0) {
        const pH = Math.max(2, Math.round(3 * u));
        g.fillStyle = isDark ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.12)';
        g.fillRect(mx, my, subW, pH);
        g.fillStyle = '#2f5fe0';
        g.fillRect(mx, my, Math.round(subW * Math.max(0, Math.min(1, progressFrac))), pH);
      }

      if (withBbox) {
        drawDomainBoxes(g, {
          items, mapX: mx, mapY: my, mapW: subW, mapH: subH,
          project, isDark, singleRegion: !multiRegion && extent !== 'current',
          logoBox: idx === 3 ? { w: estLogoW, h: estLogoH } : { w: 0, h: 0 },
          stampBox: cellStamp,
        });
      }

      if (idx === 2) {
        g.font = F(12.5, 700);
        g.textAlign = 'left';
        g.textBaseline = 'bottom';
        drawHalodText(g, 'handry-outlook.github.io/HOCO-V2.0', mx + padIn, my + subH - padIn + 1, halo, ink, Math.max(2.5, 3.6 * u));
        g.textBaseline = 'alphabetic';
      }
      if (idx === 3) {
        drawBrandLogo(g, logoImg, { mapX: mx, mapY: my, mapW: subW, mapH: subH, padIn, isDark, u, sizeOverride: logoSize });
      }

      // Header separator & cell frame
      g.strokeStyle = isDark ? 'rgba(248,250,252,0.22)' : 'rgba(15,23,42,0.28)';
      g.lineWidth = Math.max(1, 1.2 * u);
      g.beginPath();
      g.moveTo(cx, my);
      g.lineTo(cx + cellW, my);
      g.stroke();

      g.strokeStyle = '#0f172a';
      g.lineWidth = Math.max(1.4, 1.8 * u);
      g.strokeRect(cx, cy, cellW, cellH);
    }

    if (withKey) {
      drawLegendStrip(g, {
        W, mapX, mapW,
        stripY: mapY + mapH + tickBandH,
        stripH: legendH,
        spreadActive,
        includeStrikes,
        includeRadar,
        sevLevels,
        u,
        manual: layout.manual,
        lowBand: layout.lowBand,
      });
    }
  }

  async function renderExport(kind = EX.size, optsOrWithKey = {}) {
    const opts = typeof optsOrWithKey === 'boolean'
      ? { key: optsOrWithKey }
      : (optsOrWithKey || {});
    const run = opts.run || O.run;
    if (!run) throw new Error('No active run to export');

    const [W, H] = EXPORTS[kind] || EXPORTS.landscape;
    const extent = opts.extent || EX.extent;
    const withKey = opts.key !== undefined ? !!opts.key : EX.key;
    const withBbox = opts.bbox !== undefined ? !!opts.bbox : EX.bbox;
    const withGraticule = opts.graticule !== undefined ? !!opts.graticule : (withBbox && EX.graticule);
    const includeStrikes = opts.strikes !== undefined ? !!opts.strikes : !!O.strikes;
    const includeRadar = opts.radar !== undefined ? !!opts.radar : !!O.radar;
    const includeSeverity = opts.severity !== undefined ? !!opts.severity : !!(EX.severity && (severityOn ? severityOn() : true));
    const wantHazards4 = (opts.layout || EX.layout) === 'hazards4' && includeSeverity && !X.spreadActive?.();
    const radarTime = opts.radarTime !== undefined ? opts.radarTime : (includeRadar ? O.t : null);

    const info = opts.regionInfo || findAvailableRegionRuns(run);
    const [data, logoImg] = await Promise.all([loadExportData(run, info, extent, includeSeverity), loadBrandLogo()]);
    const { items, mergedGeo, spreadGeo, mergedSevGeo, sevGeos } = data;
    const hazards4 = wantHazards4 && sevGeos.length > 0;
    const panelSevGeos = hazards4 ? HAZARD_PANELS.map((p) => mergeHazardSevGeos(sevGeos, p.key)) : null;
    const sevLevels = includeSeverity
      ? (hazards4
        ? [...new Set([...extractSevLevels(mergedSevGeo), ...panelSevGeos.flatMap((pg) => extractSevLevels(pg))])].sort((a, b) => a - b)
        : extractSevLevels(mergedSevGeo))
      : [];

    const layout = computeLayout({
      W, H, run, extent, items, includeStrikes, includeRadar, includeSeverity, hazards4, sevLevels,
      withKey, withBbox, withGraticule, radarTime,
    });
    const quad = hazards4 ? computeQuadGeometry(layout) : null;

    const capture = await captureMapFrame({
      mapW: hazards4 ? quad.subW : layout.mapW,
      mapH: hazards4 ? quad.subH : layout.mapH,
      extent, items, mergedGeo, spreadGeo,
      sevGeo: hazards4 ? null : mergedSevGeo,
      includeSeverity: hazards4 ? false : includeSeverity,
      includeStrikes, includeRadar, radarTime,
    });

    try {
      const finalLayout = computeLayout({
        W, H, run, extent, items, includeStrikes, includeRadar, includeSeverity, hazards4, sevLevels,
        withKey, withBbox, withGraticule, radarTime, strikeCount: capture.strikeCount,
      });
      const finalQuad = hazards4 ? computeQuadGeometry(finalLayout) : null;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const g = canvas.getContext('2d');
      const isDark = !!X.mapIsDark?.();
      const stampText = includeRadar && radarTime != null ? `Radar · ${fmtUtcShort(new Date(radarTime))}` : '';

      if (hazards4) {
        composeHazardQuadFrame(g, finalLayout, finalQuad, {
          panelSevGeos,
          drawSubMap: (ctx, mx, my, mw, mh, pSev) => {
            capture.drawMapTo(ctx, mx, my);
            if (pSev) drawSeverityOnCanvas(ctx, pSev, capture.project, mx, my, Math.max(0.65, finalLayout.u * 0.72), isDark);
          },
          project: capture.project,
          unproject: capture.unproject,
          items,
          extent: capture.effectiveExtent,
          isDark,
          logoImg,
          withGraticule,
          withBbox,
          withKey,
          includeStrikes,
          includeRadar,
          sevLevels,
          stampText,
        });
      } else {
        composeChartFrame(g, finalLayout, {
          drawMapLayer: (ctx, mx, my) => capture.drawMapTo(ctx, mx, my),
          project: capture.project,
          unproject: capture.unproject,
          items,
          extent: capture.effectiveExtent,
          isDark,
          logoImg,
          withGraticule,
          withBbox,
          withKey,
          includeStrikes,
          includeRadar,
          sevLevels,
          stampText,
        });
      }

      return canvas;
    } finally {
      capture.cleanup();
    }
  }

  function animationWindow(run, format = 'gif') {
    if (!run) return { available: false, reason: 'No forecast selected.' };
    if (run.type === 'nowcast') {
      const dur = run.frameDurMin || 60;
      const startMs = run.runStart?.toMillis?.() ?? X.startOf(run)?.getTime();
      const endMs = run.runEnd?.toMillis?.() ?? (startMs + 10800000);
      const stepBy = format === 'video' ? 1 : 3;
      const maxStep = Math.max(0, Math.round((180 - dur) / 5));
      if (maxStep === 0) {   // one map for all 3 hours: only the radar and the simulated lightning can move over it
        const n = ncPick(); if (!nc?.flow() || !(n.radar || n.sim)) return { available: false, reason: 'One map covers all 3 hours, so nothing would move. Turn on Radar Nowcast, or pick a shorter window.' };
        return { available: true, isNowcast: true, fixed: true, startMs, endMs, stepMs: stepBy * 300000, stepBy, frames: Array.from({ length: 36 / stepBy + 1 }, (_, i) => startMs + i * stepBy * 300000) };
      }
      const frames = [];
      for (let s = 0; s <= maxStep; s += stepBy) frames.push(startMs + s * 300000);
      if (frames.at(-1) !== startMs + maxStep * 300000) frames.push(startMs + maxStep * 300000);
      return { available: true, isNowcast: true, startMs, endMs, stepMs: stepBy * 300000, stepBy, frames };
    }
    const st = X.startOf(run)?.getTime();
    let en = X.endOf(run)?.getTime();
    if (!Number.isFinite(st) || !Number.isFinite(en)) return { available: false, reason: 'Forecast period is unavailable.' };
    if (['automated', 'ai', 'outlook'].includes(run.type) && new Date(en).getUTCMinutes() === 59) en += 60000;

    const startMs = frameOf(st);
    const endMs = frameOf(Math.min(en, Date.now() - RADAR_STEP));
    if (endMs <= startMs) {
      return { available: false, reason: 'Animation is available once this forecast period has started.' };
    }

    const span = endMs - startMs;
    const maxFrames = format === 'gif' ? 36 : 48;
    const candidateSteps = [5, 10, 15, 20, 30, 45, 60].map((m) => m * 60000);
    const stepMs = candidateSteps.find((s) => Math.floor(span / s) + 1 <= maxFrames) || 60 * 60000;
    const frames = [];
    for (let t = startMs; t <= endMs; t += stepMs) frames.push(t);
    if (frames.at(-1) !== endMs) frames.push(endMs);

    return { available: true, startMs, endMs, stepMs, frames };
  }

  // Draw forecast risk polygon outlines above radar so storm risk contours stay crisp
  function drawRiskOutlines(ctx, mergedGeo, project, mapX, mapY, u, isDark) {
    if (!O.forecast || X.spreadActive?.() || !mergedGeo?.features?.length) return;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const outlinesMode = !!O.outlines;
    const baseStroke = isDark ? 'rgba(8,16,28,0.88)' : 'rgba(16,34,56,0.78)';
    const baseWidth = Math.max(1.0, 1.35 * u);
    const outWidth = Math.max(1.8, 2.4 * u);

    const strokeRings = (rings) => {
      if (!rings?.length) return;
      ctx.beginPath();
      for (const ring of rings) {
        if (!ring?.length) continue;
        for (let i = 0; i < ring.length; i++) {
          const [px, py] = project(ring[i][0], ring[i][1]);
          if (i === 0) ctx.moveTo(mapX + px, mapY + py);
          else ctx.lineTo(mapX + px, mapY + py);
        }
        ctx.closePath();
      }
      ctx.stroke();
    };

    for (const f of mergedGeo.features) {
      if (f.properties?.feature_type === 'manual_severe' && f.geometry) {
        ctx.strokeStyle = isDark ? '#f4f6fa' : '#111111'; ctx.lineWidth = outWidth * 1.3; ctx.globalAlpha = 1;
        strokeRings(f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.flat() : null);
        continue;
      }
      if (f.properties?.feature_type !== 'polygon' || !f.geometry) continue;
      if (outlinesMode) {
        ctx.strokeStyle = f.properties.m_color || f.properties.fill || X.bandFor?.(X.riskOf?.(f.properties))?.fill || '#0f172a';
        ctx.lineWidth = outWidth;
        ctx.globalAlpha = 0.95;
      } else {
        ctx.strokeStyle = baseStroke;
        ctx.lineWidth = baseWidth;
        ctx.globalAlpha = 0.92;
      }
      if (f.geometry.type === 'Polygon') {
        strokeRings(f.geometry.coordinates);
      } else if (f.geometry.type === 'MultiPolygon') {
        for (const poly of f.geometry.coordinates) strokeRings(poly);
      }
    }
    ctx.restore();
  }

  // Draw accumulating & colour-decaying lightning strikes up to frameMs (never disappearing once struck)
  function drawAccumulatingStrikes(ctx, strikes, frameMs, decayRefMs, project, mapX, mapY, u) {
    if (!strikes?.length) return 0;
    const buckets = [[], [], [], [], []]; // 0 = newest gold ... 4 = oldest plum
    let count = 0;

    for (const p of strikes) {
      if (p.t > frameMs) break;
      count++;
      const age = frameMs - p.t;
      const cls = age <= decayRefMs ? 0
        : age <= decayRefMs * 2.2 ? 1
          : age <= decayRefMs * 4.5 ? 2
            : age <= decayRefMs * 9.0 ? 3
              : 4;
      buckets[cls].push(p);
    }

    const radii = [4.9 * u, 4.0 * u, 3.4 * u, 2.9 * u, 2.5 * u];
    const alphas = [1.0, 0.96, 0.90, 0.84, 0.76];
    const strokeCol = '#1a1205';

    // Paint oldest decayed strikes first, ending with newest bright gold strikes on top
    for (let c = 4; c >= 0; c--) {
      const grp = buckets[c];
      if (!grp.length) continue;
      ctx.save();
      ctx.fillStyle = STRIKE_CLASSES[c][0];
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = Math.max(0.6, (c === 0 ? 1.15 : 0.7) * u);
      ctx.globalAlpha = alphas[c];
      const r = Math.max(2, radii[c]);
      for (const p of grp) {
        const [px, py] = project(p.lon, p.lat);
        ctx.beginPath();
        ctx.arc(mapX + px, mapY + py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
    return count;
  }

  function buildGifPalette(isDark) {
    const cols = [
      '#ffffff', '#000000', '#0f172a', '#0f1b2d', '#1e293b', '#334155', '#475569',
      '#283673', '#2f5fe0', '#1e3a8a', '#16a34a',
      isDark ? '#16202e' : '#cddde9',
      isDark ? '#2a3340' : '#f4f5f0',
    ];
    for (const b of X.BANDS || []) cols.push(b.fill);
    for (const c of Object.values(MCATS())) cols.push(c.color);
    for (const [sc] of STRIKE_CLASSES || []) cols.push(sc);
    for (let i = 0; i < (OPERATIONAL?.length || 0); i += 2) cols.push(OPERATIONAL[i]);
    cols.push('#d97706', '#dc2626', '#7e22ce');
    return cols.slice(0, 44);
  }

  // The colours that cover most of the base map (land, sea, the see-through outlook fills over each), so
  // the GIF palette has exact entries for them instead of snapping to a far-off neighbour.
  function dominantColors(canvas, n = 64) {
    const { width: w, height: h } = canvas;
    if (!w || !h) return [];
    const d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    const buckets = new Map();
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const o = (y * w + x) * 4; if (d[o + 3] < 200) continue;
      const k = ((d[o] >> 3) << 10) | ((d[o + 1] >> 3) << 5) | (d[o + 2] >> 3);
      const b = buckets.get(k); if (b) { b[0]++; b[1] += d[o]; b[2] += d[o + 1]; b[3] += d[o + 2]; } else buckets.set(k, [1, d[o], d[o + 1], d[o + 2]]);
    }
    const out = [];
    for (const [c, r, g, b] of [...buckets.values()].sort((a, b) => b[0] - a[0])) {
      const rgb = [Math.round(r / c), Math.round(g / c), Math.round(b / c)];
      if (out.some((q) => (q[0] - rgb[0]) ** 2 + (q[1] - rgb[1]) ** 2 + (q[2] - rgb[2]) ** 2 < 60)) continue;
      out.push(rgb); if (out.length >= n) break;
    }
    return out.map(([r, g, b]) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''));
  }

  // Draw filled Nowcast polygons cleanly on 2D canvas (for fast 3-hour GIF/video animation without re-creating WebGL contexts)
  function drawNowcastPolys(ctx, geo, project, mapX, mapY, u, isDark) {
    if (!geo?.features?.length) return;
    const drawRings = (rings) => {
      if (!rings?.length) return;
      ctx.beginPath();
      for (const ring of rings) {
        if (!ring?.length) continue;
        for (let i = 0; i < ring.length; i++) {
          const [px, py] = project(ring[i][0], ring[i][1]);
          if (i === 0) ctx.moveTo(mapX + px, mapY + py);
          else ctx.lineTo(mapX + px, mapY + py);
        }
        ctx.closePath();
      }
    };
    const polys = geo.features.filter((f) => f.properties?.feature_type === 'polygon' && f.geometry);
    polys.sort((a, b) => (X.riskOf?.(a.properties) || 0) - (X.riskOf?.(b.properties) || 0));
    ctx.save();
    for (const f of polys) {
      const col = f.properties.fill || X.bandFor?.(X.riskOf?.(f.properties))?.fill || '#9fd8c4';
      ctx.fillStyle = col;
      ctx.globalAlpha = f.properties.low_band ? 0.55 : 0.68;
      if (f.geometry.type === 'Polygon') { drawRings(f.geometry.coordinates); ctx.fill('evenodd'); }
      else if (f.geometry.type === 'MultiPolygon') { for (const p of f.geometry.coordinates) { drawRings(p); ctx.fill('evenodd'); } }
    }
    ctx.globalAlpha = 0.78;
    ctx.strokeStyle = isDark ? 'rgba(8,16,28,0.75)' : 'rgba(16,34,56,0.55)';
    ctx.lineWidth = Math.max(0.8, 1.0 * u);
    ctx.lineJoin = 'round';
    for (const f of polys) {
      if (f.geometry.type === 'Polygon') { drawRings(f.geometry.coordinates); ctx.stroke(); }
      else if (f.geometry.type === 'MultiPolygon') { for (const p of f.geometry.coordinates) { drawRings(p); ctx.stroke(); } }
    }
    ctx.restore();
  }

  function drawNowcastMarks(ctx, marks, project, mapX, mapY, u) {
    if (!marks?.length) return;
    const COL = { spin: '#b00020', hail: '#6b2fb3', gust: '#9a4d00', flood: '#1d5fbd' };
    const LBL = { spin: 'T', hail: 'H', gust: 'G', flood: 'F' };
    ctx.save();
    for (const m of marks) {
      if (m.ahead?.length) {
        ctx.strokeStyle = '#1a2a44'; ctx.lineWidth = Math.max(1.2, 1.6 * u); ctx.setLineDash([4 * u, 3 * u]);
        ctx.beginPath();
        const pts = [[m.la, m.lo], ...m.ahead];
        pts.forEach(([la, lo], i) => { const [px, py] = project(lo, la); if (i === 0) ctx.moveTo(mapX + px, mapY + py); else ctx.lineTo(mapX + px, mapY + py); });
        ctx.stroke(); ctx.setLineDash([]);
      }
      const [px, py] = project(m.lon, m.lat), s = Math.max(14, Math.round(16 * u)), gap = Math.max(2, Math.round(2 * u));
      const tw = m.ks.length * s + (m.ks.length - 1) * gap, sx = mapX + px - tw / 2, sy = mapY + py - s / 2;
      m.ks.forEach((k, idx) => {
        const bx = sx + idx * (s + gap);
        ctx.fillStyle = COL[k] || '#6b2fb3'; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.2, 1.6 * u);
        roundRectPath(ctx, bx, sy, s, s, 4 * u); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.max(8, Math.round(9.5 * u))}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(LBL[k] || '!', bx + s / 2, sy + s / 2 + 0.5);
      });
    }
    ctx.restore();
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  }

  // ---- pictures of the Nowcast: lightning chance, lightning density or both next to each other, with the Radar Nowcast, simulated lightning, severe storm labels and real strikes on top as wanted
  const ncTitle = (what) => what === 'density' ? 'HOCO Nowcast · Lightning density (strikes in 100 km²)' : what === 'both' ? 'HOCO Nowcast · Lightning chance and lightning density' : 'HOCO Nowcast · Chance of lightning within 20 km (%)';
  const ncPick = (o = {}) => { const on = (k, d) => o[k] ?? EX[k] ?? d, rd = !!(O.radar && O.fc && nc?.flow()); return { what: on('ncWhat', nc?.lite() ? 'density' : 'chance'), radar: on('ncRadar', rd), sim: on('ncSim', rd && !!O.strikes), sev: on('ncSev', true), real: on('ncReal', false) }; };
  const NC_COL = { spin: '#b00020', hail: '#6b2fb3', gust: '#9a4d00', flood: '#1d5fbd' }, NC_NAME = { spin: 'Rotation', hail: 'Large hail', gust: 'Damaging gusts', flood: 'Flooding' }, ncIcons = {};
  const loadNcIcons = () => Promise.all(Object.entries(X.nowcast?.icons || {}).map(([k, p]) => ncIcons[k] || new Promise((ok) => { const m = new Image(); m.onload = () => { ncIcons[k] = m; ok(); }; m.onerror = ok; m.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`); })));
  function ncBadge(ctx, k, x, y, s, u) { ctx.fillStyle = NC_COL[k] || '#6b2fb3'; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.4, 1.9 * u); roundRectPath(ctx, x, y, s, s, s * .28); ctx.fill(); ctx.stroke(); if (ncIcons[k]) ctx.drawImage(ncIcons[k], x + s * .14, y + s * .14, s * .72, s * .72); }
  function ncMarks(ctx, marks, project, mapX, mapY, u) {
    ctx.save(); const s = Math.max(18, Math.round(27 * u)), gap = Math.max(2, Math.round(2 * u));
    for (const m of marks || []) {
      if (m.ahead?.length) { const pts = [[m.la, m.lo], ...m.ahead].map(([la, lo]) => project(lo, la)); for (const [c, w, d] of [['rgba(255,255,255,.95)', 5, []], ['#10203a', 2.4, [6 * u, 4 * u]]]) { ctx.strokeStyle = c; ctx.lineWidth = Math.max(1.4, w * u); ctx.setLineDash(d); ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(mapX + x, mapY + y) : ctx.moveTo(mapX + x, mapY + y)); ctx.stroke(); } ctx.setLineDash([]); }
      const [px, py] = project(m.lon, m.lat), tw = m.ks.length * s + (m.ks.length - 1) * gap; m.ks.forEach((k, i) => ncBadge(ctx, k, mapX + px - tw / 2 + i * (s + gap), mapY + py - s / 2, s, u));
    }
    ctx.restore();
  }
  function ncSim(ctx, F, project, mapX, mapY, u) { ctx.save(); const r = Math.max(2.4, 4.2 * u); for (const f of F) { const [x, y] = project(...f.geometry.coordinates), a = f.properties.a; ctx.beginPath(); ctx.arc(mapX + x, mapY + y, r, 0, 7); ctx.globalAlpha = .85 - .5 * a; ctx.fillStyle = '#fff'; ctx.fill(); ctx.globalAlpha = 1 - .6 * a; ctx.strokeStyle = '#7a1fe0'; ctx.lineWidth = Math.max(1.2, 1.9 * u); ctx.stroke(); } ctx.restore(); }
  function drawNcLegend(g, { nc: { what, radar, sim, sev, real, kinds }, mapX, mapW, u, F }, top) {
    let y = top + Math.round(20 * u); const step = 34 * u, h = Math.round(15 * u); g.save(); g.textBaseline = 'middle'; g.textAlign = 'left';
    const row = (label, cells, end) => { g.font = F(14.5, 700); g.fillStyle = '#0f172a'; g.fillText(label, mapX, y); const x0 = mapX + 210 * u, w = Math.min(mapW - 210 * u - 34 * u, 900 * u), cw = w / cells.length; g.font = F(12.5, 600); cells.forEach(([v, c], i) => { g.fillStyle = c; g.fillRect(x0 + i * cw, y - h / 2, cw + .5, h); }); g.strokeStyle = '#1e293b'; g.lineWidth = 1; g.strokeRect(x0, y - h / 2, w, h); g.fillStyle = '#1e293b'; g.textAlign = 'center'; cells.forEach(([v], i) => g.fillText(String(v), x0 + i * cw, y + h / 2 + 8.5 * u)); if (end) g.fillText(end, x0 + w, y + h / 2 + 8.5 * u); g.textAlign = 'left'; y += step; };
    if (what !== 'density') row('Lightning chance (%)', [[1, '#cdeee1'], ...X.BANDS.map((b) => [b.min, b.fill])], '100');
    if (what !== 'chance') row('Strikes in 100 km²', nc.key(), 'more');
    if (radar || sim || real || (sev && kinds.length)) {
      let x = mapX; const word = (t, wt = 600) => { g.font = F(12.5, wt); g.fillStyle = '#1e293b'; g.fillText(t, x, y); x += g.measureText(t).width; };
      if (radar) { word('Radar Nowcast, rain: light ', 700); const w = 110 * u, q = g.createLinearGradient(x, 0, x + w, 0); ['#c8e8b4', '#36b038', '#00741c', '#e8e800', '#ffa800', '#ef1c00', '#a30014', '#b40078'].forEach((c, i, A) => q.addColorStop(i / (A.length - 1), c)); g.fillStyle = q; g.fillRect(x, y - 5 * u, w, 10 * u); x += w + 6 * u; word('heavy'); x += 22 * u; }
      if (sim) { g.beginPath(); g.arc(x + 5 * u, y, 5 * u, 0, 7); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#7a1fe0'; g.lineWidth = 2 * u; g.stroke(); x += 15 * u; word('Simulated lightning'); x += 22 * u; }
      if (real) { g.beginPath(); g.arc(x + 5 * u, y, 5 * u, 0, 7); g.fillStyle = STRIKE_CLASSES[0][0]; g.fill(); g.strokeStyle = '#1a1205'; g.lineWidth = 1; g.stroke(); x += 15 * u; word('Real strikes'); x += 22 * u; }
      if (sev) for (const k of kinds) { ncBadge(g, k, x, y - 9 * u, 18 * u, u * .7); x += 23 * u; word(NC_NAME[k] + ' possible'); x += 18 * u; }
    }
    g.restore();
  }
  function ncPill(ctx, text, x, y, u, F) { ctx.save(); ctx.font = F(15, 700); const w = ctx.measureText(text).width + 22 * u, h = 28 * u; ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.strokeStyle = '#0f172a'; ctx.lineWidth = Math.max(1, 1.2 * u); roundRectPath(ctx, x, y, w, h, 7 * u); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#0b1320'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(text, x + 11 * u, y + h / 2 + .5); ctx.restore(); }

  async function renderAnimation(format = 'gif', opts = {}) {
    const still = format === 'png';
    const run = opts.run || O.run;
    if (!run) throw new Error('No active run to export');

    const sizeKey = opts.size || EX.size;
    const extent = opts.extent || EX.extent;
    const withKey = opts.key !== undefined ? !!opts.key : EX.key;
    const N = run.type === 'nowcast' ? ncPick(opts) : null, both = N?.what === 'both';
    const withBbox = !both && (opts.bbox !== undefined ? !!opts.bbox : EX.bbox);
    const withGraticule = !both && (opts.graticule !== undefined ? !!opts.graticule : (withBbox && EX.graticule));
    const animRadar = N ? false : opts.animRadar !== undefined ? !!opts.animRadar : EX.animRadar;
    const animStrikes = N ? N.real : opts.animStrikes !== undefined ? !!opts.animStrikes : EX.animStrikes;
    const includeSeverity = opts.severity !== undefined ? !!opts.severity : !!(EX.severity && (severityOn ? severityOn() : true));
    const wantHazards4 = (opts.layout || EX.layout) === 'hazards4' && includeSeverity && !X.spreadActive?.();
    const onProgress = opts.onProgress;
    const signal = opts.signal;

    const nowStep = run.step || 0, runMs = run.runStart?.toMillis?.() ?? X.startOf(run)?.getTime();
    const win = opts.window || (still ? { available: true, isNowcast: true, startMs: runMs, endMs: runMs + 10800000, stepMs: 300000, stepBy: 3, frames: [runMs + nowStep * 300000] } : animationWindow(run, format));
    if (!win.available) throw new Error(win.reason || 'Animation unavailable for this forecast period');
    if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');

    const [W, H] = still ? EXPORTS[sizeKey] || EXPORTS.landscape : ANIM_SIZES[format]?.[sizeKey] || ANIM_SIZES.gif.landscape;
    const info = opts.regionInfo || findAvailableRegionRuns(run);
    const [data, logoImg] = await Promise.all([loadExportData(run, info, extent, includeSeverity), loadBrandLogo()]);
    const { items, mergedGeo, spreadGeo, mergedSevGeo, sevGeos } = data;
    const ncFrames = win.isNowcast && X.nowcast?.exportFrames ? await X.nowcast.exportFrames(win.stepBy, still ? [nowStep] : win.fixed ? [0] : null) : null;
    let dens = null; if (N) { await loadNcIcons(); if (N.what !== 'chance') { onProgress?.({ phase: 'Working out the lightning density…', index: 0, total: win.frames.length, t: win.startMs }); dens = new Map((await nc.densities(ncFrames.map((f) => f.step), run.frameDurMin || 60)).map((d) => [d.step, d])); } N.kinds = [...new Set(ncFrames.flatMap((f) => f.marks.flatMap((m) => m.ks)))]; }
    const ncArgs = N ? { ncWhat: N.what, ncRows: (both ? 2 : 1) + (N.radar || N.sim || N.real || (N.sev && N.kinds.length) ? 1 : 0), ncNote: N.radar ? 'Radar is a forecast' : '', ncValid: still ? '' : `Nowcast  ${fmtUtc(new Date(runMs))} to ${fmtUtcHm(new Date(runMs + 10800000))}, windows of ${run.frameDurMin || 60} minutes` } : {};
    const hazards4 = !win.isNowcast && wantHazards4 && sevGeos.length > 0;
    const panelSevGeos = hazards4 ? HAZARD_PANELS.map((p) => mergeHazardSevGeos(sevGeos, p.key)) : null;
    const sevLevels = includeSeverity
      ? (hazards4
        ? [...new Set([...extractSevLevels(mergedSevGeo), ...panelSevGeos.flatMap((pg) => extractSevLevels(pg))])].sort((a, b) => a - b)
        : extractSevLevels(mergedSevGeo))
      : [];

    const baseLayout = computeLayout({
      W, H, run, extent, items,
      includeStrikes: animStrikes, includeRadar: animRadar, includeSeverity, hazards4, sevLevels,
      withKey, withBbox, withGraticule, obsStamp: N ? null : win.startMs, ...ncArgs,
    });
    const baseQuad = hazards4 ? computeQuadGeometry(baseLayout) : null;
    const side = both && W >= H * .95, seam = both ? Math.round(6 * baseLayout.u) : 0;   // both maps: next to each other, on a tall picture one above the other
    const frameW = hazards4 ? baseQuad.subW : side ? Math.floor((baseLayout.mapW - seam) / 2) : baseLayout.mapW;
    const frameH = hazards4 ? baseQuad.subH : both && !side ? Math.floor((baseLayout.mapH - seam) / 2) : baseLayout.mapH;

    onProgress?.({ phase: win.isNowcast ? 'Preparing Nowcast base map…' : 'Preparing map & strikes…', index: 0, total: win.frames.length, t: win.startMs });

    // Capture static base map ONCE (empty forecast overlay for Nowcast so each frame's polygons draw cleanly on 2D canvas)
    const capture = await captureMapFrame({
      mapW: frameW, mapH: frameH, extent, items,
      mergedGeo: win.isNowcast ? { type: 'FeatureCollection', features: [] } : mergedGeo,
      spreadGeo: win.isNowcast ? null : spreadGeo,
      includeStrikes: false, includeRadar: false, includeSeverity: false, bare: !!N,
    });

    const baseCanvas = document.createElement('canvas');
    baseCanvas.width = frameW;
    baseCanvas.height = frameH;
    let proj, nw, se, effExtent;
    try {
      capture.drawMapTo(baseCanvas.getContext('2d'), 0, 0);
      nw = capture.nw;
      se = capture.se;
      effExtent = capture.effectiveExtent;
      proj = createMercatorProjector(nw, se, frameW, frameH);
    } finally {
      capture.cleanup();
    }
    if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');

    let allStrikes = [];
    if (animStrikes) {
      const rawStrikes = await loadStrikes(win.startMs, win.endMs + RADAR_STEP).catch(() => []);
      allStrikes = filterStrikesToBounds(rawStrikes || [], items, nw, se)
        .filter((p) => p.t >= win.startMs && p.t <= win.endMs + RADAR_STEP)
        .sort((a, b) => a.t - b.t);
    }

    const decayRefMs = Math.min(45 * 60000, Math.max(win.stepMs, Math.round((win.endMs - win.startMs) / 16)));
    const isDark = !!X.mapIsDark?.();
    const radarAlpha = X.radarOpacity ? X.radarOpacity() : 0.85;

    const frameCanvas = document.createElement('canvas');
    frameCanvas.width = W;
    frameCanvas.height = H;
    const fCtx = frameCanvas.getContext('2d', { willReadFrequently: format === 'gif' });
    const radarBuf = document.createElement('canvas');
    const capturedSampleFrames = opts.captureFrames ? [] : null;

    const drawSingleFrame = async (t, frameIdx, totalFrames) => {
      if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
      const nf = win.isNowcast && ncFrames ? ncFrames[Math.min(frameIdx, ncFrames.length - 1)] : null;
      const nowMs = Date.now();
      const obsRadarMs = nf
        ? (nf.a < nowMs - RADAR_STEP ? frameOf(Math.min(nf.b, nowMs - RADAR_STEP)) : null)
        : t;
      const rainMs = win.fixed ? t : nf?.a, flow = N && nc.flow(), lead = flow ? Math.round((rainMs / 1000 - flow.t) / 60) : 0;
      if (N?.radar && flow) { radarBuf.width = frameW; radarBuf.height = frameH; await renderRadarCanvas(radarBuf, nw, se, frameW, frameH, lead > 0 ? rainMs : flow.t * 1000, Math.round(proj.approxZoom), null, null, lead > 0 ? { flow, base: flow.t * 1000, lead: Math.min(nc.last, lead) } : null); }
      const hasRadarNow = animRadar && renderRadarCanvas && obsRadarMs != null;
      if (hasRadarNow) {
        const rdCtx = radarBuf.getContext('2d');
        radarBuf.width = frameW;
        radarBuf.height = frameH;
        rdCtx.clearRect(0, 0, frameW, frameH);
        await renderRadarCanvas(radarBuf, nw, se, frameW, frameH, obsRadarMs, Math.round(proj.approxZoom)).catch(() => 0);
      }

      const d = new Date(t);
      const frameEndMs = nf ? Math.min(nf.b, nowMs) : t;
      const frameStrikes = (nf && animStrikes && nf.a < nowMs)
        ? allStrikes.filter((p) => p.t >= nf.a && p.t < frameEndMs)
        : null;
      let strikeCount = 0;
      if (frameStrikes) {
        strikeCount = frameStrikes.length;
      } else if (animStrikes) {
        for (const p of allStrikes) { if (p.t <= t) strikeCount++; else break; }
      }

      const layout = computeLayout({
        W, H, run, extent, items,
        includeStrikes: animStrikes, includeRadar: animRadar, includeSeverity, hazards4, sevLevels,
        withKey, withBbox, withGraticule, obsStamp: hasRadarNow ? obsRadarMs : (nf ? null : t), strikeCount, ...ncArgs,
      });
      if (N) layout.nc = N;

      const paintFrameContent = (ctx, mx, my, mw, mh, sevOverlay, sevScale) => {
        if (N) {
          const panel = (what, ox, oy) => {
            ctx.save(); ctx.beginPath(); ctx.rect(ox, oy, frameW, frameH); ctx.clip(); ctx.drawImage(baseCanvas, ox, oy, frameW, frameH);
            if (what === 'chance') drawNowcastPolys(ctx, nf.geo, proj.project, ox, oy, sevScale, isDark);
            else { const d = dens.get(nf.step), [x0, y0] = proj.project(d.w, d.n), [x1, y1] = proj.project(d.e, d.s); ctx.globalAlpha = .85; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(d.cv, ox + x0, oy + y0, x1 - x0, y1 - y0); ctx.globalAlpha = 1; }
            if (N.radar && radarBuf.width > 0) { ctx.globalAlpha = radarAlpha; ctx.drawImage(radarBuf, ox, oy, frameW, frameH); ctx.globalAlpha = 1; if (what === 'chance') drawRiskOutlines(ctx, nf.geo, proj.project, ox, oy, sevScale, isDark); }
            if (what === 'density') drawRiskOutlines(ctx, dens.get(nf.step).geo, proj.project, ox, oy, sevScale, isDark);
            if (N.sim && flow && lead > 0) ncSim(ctx, nc.strikesAt(flow.sim, Math.min(nc.last, lead)).features, proj.project, ox, oy, sevScale);
            if (frameStrikes?.length) drawAccumulatingStrikes(ctx, frameStrikes, frameEndMs, Math.max(180000, (nf.b - nf.a) / 5), proj.project, ox, oy, sevScale);
            if (N.sev && !(win.fixed && t - win.startMs > 2700000)) ncMarks(ctx, nf.marks, proj.project, ox, oy, sevScale);
            if (both) ncPill(ctx, what === 'chance' ? 'Lightning chance' : 'Lightning density', ox + 12 * layout.u, oy + 12 * layout.u, layout.u, layout.F); ctx.restore();
          };
          if (!both) return panel(N.what, mx, my); ctx.fillStyle = '#0f172a'; ctx.fillRect(mx, my, mw, mh); panel('chance', mx, my); return side ? panel('density', mx + mw - frameW, my) : panel('density', mx, my + mh - frameH);
        }
        ctx.drawImage(baseCanvas, mx, my, mw, mh);
        if (animRadar && radarBuf.width > 0) {
          ctx.save();
          ctx.globalAlpha = radarAlpha;
          ctx.drawImage(radarBuf, mx, my, mw, mh);
          ctx.restore();
          drawRiskOutlines(ctx, mergedGeo, proj.project, mx, my, sevScale, isDark);
        }
        if (sevOverlay) {
          drawSeverityOnCanvas(ctx, sevOverlay, proj.project, mx, my, sevScale, isDark);
        }
        if (animStrikes) {
          drawAccumulatingStrikes(ctx, allStrikes, t, decayRefMs, proj.project, mx, my, sevScale);
        }
      };

      const stampText = nf
        ? `${fmtLocal(new Date(nf.a))}–${fmtLocal(new Date(nf.b))} ${win.fixed ? `· radar ${fmtLocal(d)}` : `(+${nf.offsetMin}m)`}`
        : `${fmtUtcShort(d)} · ${fmtLocal(d)} loc`;

      const commonArgs = {
        project: proj.project,
        unproject: proj.unproject,
        items,
        extent: effExtent,
        isDark,
        logoImg,
        withGraticule,
        withBbox,
        withKey,
        includeStrikes: animStrikes,
        includeRadar: animRadar,
        sevLevels,
        stampText,
        progressFrac: still ? null : totalFrames > 1 ? frameIdx / (totalFrames - 1) : 1,
      };

      if (hazards4) {
        const quad = computeQuadGeometry(layout);
        composeHazardQuadFrame(fCtx, layout, quad, {
          ...commonArgs,
          panelSevGeos,
          drawSubMap: (ctx, mx, my, mw, mh, pSev) => paintFrameContent(ctx, mx, my, mw, mh, pSev, Math.max(0.65, layout.u * 0.72)),
        });
      } else {
        composeChartFrame(fCtx, layout, {
          ...commonArgs,
          drawMapLayer: (ctx, mx, my, mw, mh) => paintFrameContent(ctx, mx, my, mw, mh, includeSeverity ? mergedSevGeo : null, layout.u),
        });
      }

      return { strikeCount };
    };

    if (still) { await drawSingleFrame(win.frames[0], 0, 1); return frameCanvas; }
    const HOLD = N ? .25 : .17, END = 1.4;   // seconds each picture stays, and the last one
    const mp4 = format === 'video' ? await mp4Writer(W, H).catch(() => null) : null;
    if (mp4) {
      try {
        for (let i = 0; i < win.frames.length; i++) {
          const infoFrame = await drawSingleFrame(win.frames[i], i, win.frames.length), end = i === win.frames.length - 1;
          if (capturedSampleFrames && (i === 0 || end)) capturedSampleFrames.push({ index: i, t: win.frames[i], strikeCount: infoFrame.strikeCount, dataUrl: frameCanvas.toDataURL('image/png') });
          await mp4.add(frameCanvas, end ? END : HOLD);
          onProgress?.({ phase: 'Making the video…', index: i + 1, total: win.frames.length, t: win.frames[i] });
          await new Promise((r) => setTimeout(r, 0));
        }
        return { blob: await mp4.finish(), ext: 'mp4', frames: win.frames.length, sampleFrames: capturedSampleFrames };
      } catch (e) { mp4.stop(); if (e?.name === 'AbortError') throw e; console.warn('[export] video encoder failed, recording instead', e); }
    }
    if (format === 'video') {
      const mime = pickVideoMime();
      if (mime === null || typeof frameCanvas.captureStream !== 'function') {
        throw new Error('Video export is not supported in this browser — try GIF animation instead.');
      }
      let stream = frameCanvas.captureStream(0);
      let track = stream.getVideoTracks?.()[0];
      if (typeof track?.requestFrame !== 'function') {
        stream.getTracks().forEach((tr) => tr.stop());
        stream = frameCanvas.captureStream(10);
        track = stream.getVideoTracks?.()[0];
      }
      const chunks = [];
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_800_000 }) : new MediaRecorder(stream);
      rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

      const stopped = new Promise((resolve, reject) => {
        rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType || mime || 'video/webm' }));
        rec.onerror = (e) => reject(e.error || new Error('Video recording failed'));
      });

      rec.start(100);
      try {
        for (let i = 0; i < win.frames.length; i++) {
          const t = win.frames[i];
          const infoFrame = await drawSingleFrame(t, i, win.frames.length);
          if (capturedSampleFrames && (i === 0 || i === win.frames.length - 1)) {
            capturedSampleFrames.push({ index: i, t, strikeCount: infoFrame.strikeCount, dataUrl: frameCanvas.toDataURL('image/png') });
          }
          track?.requestFrame?.();
          onProgress?.({ phase: 'Recording video…', index: i + 1, total: win.frames.length, t });
          await new Promise((r) => setTimeout(r, i === win.frames.length - 1 ? 900 : 170));
        }
        track?.requestFrame?.();
      } finally {
        try { if (rec.state !== 'inactive') rec.stop(); } catch {}
        stream.getTracks().forEach((tr) => tr.stop());
      }

      const blob = await stopped;
      const ext = (blob.type || '').includes('mp4') ? 'mp4' : 'webm';
      return { blob, ext, frames: win.frames.length, sampleFrames: capturedSampleFrames };
    }

    // GIF animation encoding
    const gif = createGifEncoder({ width: W, height: H, paletteColors: [...buildGifPalette(isDark), ...(dens ? nc.key().map((k) => k[1]) : []), ...(N?.sim ? ['#7a1fe0'] : []), ...dominantColors(baseCanvas, 72)] });
    for (let i = 0; i < win.frames.length; i++) {
      const t = win.frames[i];
      const infoFrame = await drawSingleFrame(t, i, win.frames.length);
      if (capturedSampleFrames && (i === 0 || i === win.frames.length - 1)) {
        capturedSampleFrames.push({ index: i, t, strikeCount: infoFrame.strikeCount, dataUrl: frameCanvas.toDataURL('image/png') });
      }
      const rgba = fCtx.getImageData(0, 0, W, H).data;
      gif.addFrame(rgba, i === win.frames.length - 1 ? 120 : 18);
      onProgress?.({ phase: 'Encoding GIF…', index: i + 1, total: win.frames.length, t });
      await new Promise((r) => setTimeout(r, 0));
    }

    return { blob: gif.finish(), ext: 'gif', frames: win.frames.length, sampleFrames: capturedSampleFrames };
  }

  function bboxRing(r) {
    return [
      [r.west, r.south], [r.east, r.south], [r.east, r.north], [r.west, r.north], [r.west, r.south],
    ].map(([lon, lat]) => `${lon},${lat},0`).join(' ');
  }

  function geoPolygonsToKml(geo) {
    return (geo?.features || [])
      .filter((f) => (f.properties?.feature_type === 'polygon' || f.properties?.feature_type === 'manual_severe') && (f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon'))
      .map((f) => {
        const manualF = f.properties.m_rank != null || f.properties.feature_type === 'manual_severe';
        const risk = X.riskOf(f.properties), b = X.bandFor(risk), idx = Math.max(0, X.BANDS.findIndex(x => x.fill === b?.fill));
        const name = manualF ? (f.properties.feature_type === 'manual_severe' ? 'Severe' : MCATS()[f.properties.m_rank]?.title || 'Outlook') : X.bandLabel(b);
        const style = manualF ? (f.properties.feature_type === 'manual_severe' ? 'msev' : `m${f.properties.m_rank}`) : `b${idx}`;
        const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
        return polys.map((p) => `<Placemark><name>${xe(name)}</name><styleUrl>#${style}</styleUrl><Polygon><tessellate>1</tessellate>${p.map((ring, k) => `<${k ? 'innerBoundaryIs' : 'outerBoundaryIs'}><LinearRing><coordinates>${ring.map((c) => `${c[0]},${c[1]},0`).join(' ')}</coordinates></LinearRing></${k ? 'innerBoundaryIs' : 'outerBoundaryIs'}>`).join('')}</Polygon></Placemark>`).join('');
      }).join('');
  }

  async function buildKml(run, info, extent, includeBbox = true, includeSeverity = true) {
    const data = await loadExportData(run, info, extent, includeSeverity);
    const { items, mergedSevGeo, sevGeos } = data;
    const st = X.startOf(run), en = X.endOf(run);
    const styles = X.BANDS.map((b, i) => `<Style id="b${i}"><LineStyle><color>${kmlColor(b.fill, 'ff')}</color><width>1</width></LineStyle><PolyStyle><color>${kmlColor(b.fill)}</color></PolyStyle></Style>`).join('')
      + `<Style id="bbox"><LineStyle><color>ff2d1b0f</color><width>2.5</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>`
      + (isOutlook(run) ? Object.entries(MCATS()).map(([r, c]) => `<Style id="m${r}"><LineStyle><color>${kmlColor(c.color, 'ff')}</color><width>1.5</width></LineStyle><PolyStyle><color>${kmlColor(c.color)}</color></PolyStyle></Style>`).join('')
        + `<Style id="msev"><LineStyle><color>ff111111</color><width>3</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>` : '');

    const body = items.length > 1
      ? items.map((it) => `<Folder><name>${xe(it.region.name)}</name>${geoPolygonsToKml(it.geo)}</Folder>`).join('')
      : geoPolygonsToKml(items[0].geo);

    const sevFolder = includeSeverity && mergedSevGeo ? severityKmlFolder(mergedSevGeo, xe) : '';
    const hazardFolders = includeSeverity && sevGeos?.length ? severityHazardKmlFolders(sevGeos, xe, { includeStyles: !sevFolder }) : '';
    const bboxFolder = includeBbox && items.some((it) => Number.isFinite(it.region?.west))
      ? `<Folder><name>Domain Bounding Box${items.length > 1 ? 'es' : ''}</name>${items.filter((it) => Number.isFinite(it.region?.west)).map((it) => `<Placemark><name>${xe(it.region.name)} Domain</name><styleUrl>#bbox</styleUrl><LineString><tessellate>1</tessellate><coordinates>${bboxRing(it.region)}</coordinates></LineString></Placemark>`).join('')}</Folder>`
      : '';

    const regTitle = items.length > 1 ? `All Regions (${items.map((i) => i.region.name).join(', ')})` : items[0].region.name;
    const validDesc = run.windowValidity || (st && en ? `${X.dayName(st)} ${fmtLocal(st)} – ${X.dayName(en)} ${fmtLocal(en)}` : '');
    return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${run.type === 'nowcast' ? 'HOCO Nowcast' : run.type === 'timing' ? 'Hourcast' : isOutlook(run) ? 'Manual HOCO' : 'HOCO'} ${xe(isOutlook(run) ? 'Great Britain' : regTitle)} ${st ? X.dayDate(st) : ''}</name><description>${isOutlook(run) ? `Forecaster thunderstorm outlook (v${run.manual?.version || 1}): Low, Slight, Enhanced, Moderate, High; black outline = severe weather possible.` : 'Chance of lightning within 20 km.'} Valid ${xe(validDesc)}. Handry Outlook HOCO.</description>${styles}${body}${sevFolder}${hazardFolders}${bboxFolder}</Document></kml>`;
  }

  // The Nowcast as KML or KMZ (export-kml.js): this window, or all 3 hours with a time slider
  async function buildNowcastKml(run, info, { extent = 'region', bbox = true, times = EX.ncTimes, signal, onProgress } = {}) {
    const n = ncPick(), all = times !== 'one', T0 = run.runStart.toMillis(), dur = run.frameDurMin || 60, stop = () => { if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError'); };
    const frames = await X.nowcast.exportFrames(3, all ? null : [run.step || 0]); stop(); if (!frames.length) throw new Error('The Nowcast is still loading');
    onProgress?.({ phase: 'Preparing the maps…', index: 0, total: 1 });
    const dens = n.what === 'chance' ? null : new Map((await nc.densities(frames.map((f) => f.step), dur)).map((d) => [d.step, d])), flow = nc?.flow(), a = frames[0].a, b = frames.at(-1).b, reg = canonicalRegion(run), B = extent === 'current' && X.map ? X.map.getBounds() : null;
    const box = B ? [B.getWest(), B.getNorth(), B.getEast(), B.getSouth()] : [reg.west, reg.north, reg.east, reg.south], radar = []; stop();
    if (n.radar && flow) {
      const nw = { lng: box[0], lat: box[1] }, se = { lng: box[2], lat: box[3] }, W = 1400, H = Math.round(W * (lat2norm(se.lat) - lat2norm(nw.lat)) / (lon2norm(se.lng) - lon2norm(nw.lng))), HF = Math.round(W * (box[1] - box[3]) / (box[2] - box[0]) * 1.6), zoom = Math.round(createMercatorProjector(nw, se, W, H).approxZoom), times = [];
      for (let t = a; t <= (all ? T0 + 180 * 60000 : a); t += 900000) times.push(t);
      for (const [i, t] of times.entries()) {
        const lead = Math.round((t / 1000 - flow.t) / 60), src = document.createElement('canvas'), flat = document.createElement('canvas'); src.width = W; src.height = H; flat.width = W; flat.height = HF;
        await renderRadarCanvas(src, nw, se, W, H, lead > 0 ? t : flow.t * 1000, zoom, null, null, lead > 0 ? { flow, base: flow.t * 1000, lead: Math.min(nc.last, lead) } : null); stop();
        // map programs lay a picture out evenly in degrees, so every row is moved to its own latitude
        const g = flat.getContext('2d'), y0 = lat2norm(nw.lat), ky = H / (lat2norm(se.lat) - y0), from = src.getContext('2d').getImageData(0, 0, W, H).data, to = g.createImageData(W, HF); for (let y = 0; y < HF; y++) { const s = Math.max(0, Math.min(H - 1, Math.floor((lat2norm(box[1] - (y + .5) / HF * (box[1] - box[3])) - y0) * ky))) * W * 4; to.data.set(from.subarray(s, s + W * 4), y * W * 4); } g.putImageData(to, 0, 0);
        radar.push({ name: `radar-${String(i).padStart(2, '0')}.png`, ms: t, box: box.map((v) => +v.toFixed(5)), blob: await new Promise((ok, no) => flat.toBlob((q) => q ? ok(q) : no(new Error('PNG encode failed')), 'image/png')) }); src.width = flat.width = 1;
        onProgress?.({ phase: 'Drawing the radar…', index: i + 1, total: times.length }); await new Promise((r) => setTimeout(r, 0));
      } }
    const inBox = (la, lo) => la <= box[1] && la >= box[3] && lo >= box[0] && lo <= box[2], sim = [], until = all ? T0 + 180 * 60000 : b;
    if (n.sim && flow) for (let i = 0; i < flow.sim.length; i += 3) { const ms = (flow.t + flow.sim[i + 2] * 60) * 1000; if (ms >= a && ms <= until && inBox(flow.sim[i], flow.sim[i + 1])) sim.push(flow.sim[i], flow.sim[i + 1], ms); }
    const strikes = n.real && a < Date.now() ? (await loadStrikes(a, Math.min(until, Date.now())).catch(() => [])).filter((p) => p.t >= a && p.t <= until && inBox(p.lat, p.lon)) : []; stop();
    const bands = X.BANDS, bandOf = ({ properties: p }) => { const v = X.riskOf(p), i = p.low_band ? -1 : bands.findIndex((q) => q === X.bandFor(v)); return { v, fill: p.fill || bands[i]?.fill || '#cdeee1', name: i < 0 ? 'Below 5%' : bands[i + 1] ? `${bands[i].min} to ${bands[i + 1].min}%` : `${bands[i].min}% or more` }; };
    return nowcastKml({ title: `HOCO Nowcast, ${reg.name}, ${X.dayDate(new Date(a))} ${fmtLocal(new Date(a))} to ${fmtLocal(new Date(until))}`, about: `Experimental forecast by Handry Outlook, started from ${fmtLocal(new Date(T0))} on ${X.dayDate(new Date(T0))}. Lightning windows of ${dur} minutes.${all ? ' Use the time slider to play the 3 hours.' : ''} Not an official warning.`,
      what: n.what, frames: n.sev ? frames : frames.map((f) => ({ ...f, marks: [] })), dens, key: nc?.key(), bandOf, radar, sim, strikes, names: NC_NAME, colours: NC_COL, all, step: 900000, box: bbox ? [reg.west, reg.north, reg.east, reg.south] : null, look: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2, Math.round((box[1] - box[3]) * 111200 * 1.5)] });
  }

  async function download(blob, name) {
    const file = new File([blob], name, { type: blob.type });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'HOCO outlook' }); return; } catch {}
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  function fileBase(run, extent, entries) {
    const st = X.startOf(run);
    const scope = extent === 'all' && isOutlook(run) ? 'UK' : extent === 'all' && entries.length > 1
      ? 'AllRegions'
      : `${canonicalRegion(run).id}${extent === 'region' ? '-full' : ''}`;
    if (run.type === 'nowcast') {
      return `Nowcast-${scope}-${st ? st.toISOString().slice(0, 16).replace(':', '') : 'run'}-${run.frameDurMin || 60}m`;
    }
    if (run.type === 'timing') {
      return `Hourcast-${scope}-${st ? st.toISOString().slice(0, 16).replace(':', '') : 'run'}`;
    }
    return `${isOutlook(run) ? `ManualHOCO-v${run.manual?.version || 1}` : 'HOCO'}-${scope}-${st ? `${st.getFullYear()}${pad(st.getMonth() + 1)}${pad(st.getDate())}` : 'run'}`;
  }

  // Lightning for the poster: every strike in the outlook window, coloured by age like the live map.
  async function posterStrikes(run) {
    const t0 = X.startOf(run)?.getTime(), t1 = Math.min(X.endOf(run)?.getTime() ?? 0, Date.now());
    if (!Number.isFinite(t0) || !(t1 > t0)) return { geo: { type: 'FeatureCollection', features: [] }, layer: strikeLayer('pst'), classes: STRIKE_CLASSES, from: t0, to: t1 };
    const list = (await loadStrikes(t0, t1 + 60000)).filter((p) => p.t >= t0 && p.t <= t1).sort((a, b) => a.t - b.t);
    return { geo: strikeFeatures(list, t1, t0), layer: strikeLayer('pst'), classes: STRIKE_CLASSES, from: t0, to: t1 };
  }

  // Manual HOCO poster: the forecaster template (category key on the left, the outlook on the right).
  const posterCache = new Map();
  function outlookPoster(run, withStrikes = false) {
    const key = `${run.id}|${run.manual?.updatedAt?.getTime?.() || ''}|${withStrikes ? 'L' : ''}`;
    if (!posterCache.has(key)) posterCache.set(key, (async () => {
      // The poster the forecaster published with the outlook: shown at once instead of drawn again
      // (drawing one takes a hidden map at poster size: slow, and heavy on a phone)
      if (!withStrikes && run.manual?.posterUrl) {
        const img = await new Promise((ok) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = run.manual.posterUrl; });
        if (img?.naturalWidth) {
          const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
          c.getContext('2d').drawImage(img, 0, 0);
          try { c.getContext('2d').getImageData(0, 0, 1, 1); return c; } catch { /* not readable: draw it instead */ }
        }
      }
      const g = await X.fetchGeo(run);
      const geo = { features: (g.features || []).filter((f) => f.properties?.feature_type === 'polygon' || f.properties?.feature_type === 'manual_severe')
        .map((f) => ({ type: 'Feature', geometry: f.geometry, properties: { rank: f.properties.feature_type === 'manual_severe' ? 0 : Number(f.properties.m_rank) || 0 } })) };
      return renderPoster({ mapboxgl: window.mapboxgl, geo, cats: MCATS(), validFrom: X.startOf(run), validTo: X.endOf(run), issuedAt: X.created(run), version: run.manual?.version || 1, scale: POSTER_SCALE,
        lightning: withStrikes ? await posterStrikes(run) : null });
    })().catch((e) => { posterCache.delete(key); throw e; }));
    return posterCache.get(key);
  }

  let dlgGen = 0;

  function openExport(opts = {}) {
    const run = opts?.run || O.run;
    if (!run) return X.toast('Nothing to export yet');
    const gen = ++dlgGen;
    const d = $('cookieDlg'), st = X.startOf(run), en = X.endOf(run);
    const curReg = canonicalRegion(run);
    const info = findAvailableRegionRuns(run);
    const inHazardSplit = !!document.querySelector('#compare.cx-hazards');
    if (opts?.layout === 'hazards4' || (!opts?.layout && inHazardSplit)) {
      EX.layout = 'hazards4';
      EX.severity = true;
    } else if (opts?.layout === 'single' || (!opts?.layout && !inHazardSplit)) {
      EX.layout = 'single';
      EX.severity = (runMaxSeverity && runMaxSeverity(run) >= 1 && severityOn) ? !!severityOn() : true;
    } else {
      EX.severity = (runMaxSeverity && runMaxSeverity(run) >= 1 && severityOn) ? !!severityOn() : true;
    }
    let busy = false;
    let abortCtrl = null;
    let confirmRadar = null; // null | { action: 'download' | 'share' }

    const alive = () => dlgGen === gen && !d.classList.contains('hidden');

    if (info.isTiming && info.entries.some((e) => e.pendingTiming)) {
      info.resolveTiming().then((resolved) => {
        if (!alive()) return;
        info.entries = resolved.length ? resolved : [{ region: curReg, run }];
        info.isTiming = false;
        if (EX.extent === 'all' && info.entries.length < 2) EX.extent = 'region';
        draw();
      });
    }

    const closeDialog = () => {
      abortCtrl?.abort();
      d.classList.add('hidden');
    };

    const manualRun = isOutlook(run);
    if (manualRun && opts.poster !== false && EX.file !== 'poster') EX.file = 'poster';   // poster first for manual outlooks
    if (!manualRun && EX.file === 'poster') EX.file = 'png';
    // manual and trad remember their own map area; manual starts on the whole UK
    if (manualRun) EX.extent = EX.mExtent || 'all'; else if (EX.tExtent) EX.extent = EX.tExtent;
    const draw = () => {
      const canAll = info.entries.length > 1 || !!info.manualUK;
      if (EX.extent === 'all' && !canAll) EX.extent = 'region';
      const hasSev = (runMaxSeverity ? runMaxSeverity(run) >= 1 : false)
        || (info.entries || []).some((e) => runMaxSeverity && runMaxSeverity(e.run) >= 1);
      const isAnim = EX.file === 'gif' || EX.file === 'video';
      const isMedia = EX.file === 'png' || isAnim;
      const showSev = hasSev && !X.spreadActive?.();
      if (!showSev) EX.layout = 'single';
      const activeLayout = showSev && EX.layout === 'hazards4' ? 'hazards4' : 'single';
      const animWin = isAnim ? animationWindow(run, EX.file) : null;
      const canVideo = typeof MediaRecorder !== 'undefined';
      if (EX.file === 'video' && !canVideo) EX.file = 'gif';

      const extentLabel = EX.extent === 'current'
        ? `${curReg.name} · Current view`
        : EX.extent === 'all' && info.manualUK ? 'Whole UK'
        : EX.extent === 'all' && canAll
          ? `All regions (${info.entries.length})`
          : `${curReg.name} · Entire region`;

      const regionChips = canAll && EX.extent === 'all' && !info.manualUK
        ? `<div class="exregions">${info.entries.map((e) => `<span class="exchip">${esc(e.region.name)}${e.pendingTiming ? '…' : ''}</span>`).join('')}</div>`
        : '';

      if (!X.map && EX.extent === 'current') EX.extent = 'region';   // a page without its own map (archive Hourcast)
      const onScreen = X.map ? ['current', 'Current view', 'On screen'] : ['current', 'Current view', 'Not on this page', true];
      const areaOpts = info.manualUK ? [
        onScreen,
        ['region', curReg.name, 'Region only'],
        ['all', 'Whole UK', 'England + Scotland'],
      ] : [
        onScreen,
        ['region', 'Entire region', curReg.name],
        ['all', 'All regions', canAll ? `${info.entries.length} regions` : 'Only 1 region', !canAll],
      ];

      const sizePresets = isAnim
        ? Object.entries(ANIM_SIZES[EX.file]).map(([k, [w, h]]) => [k, w, h, EXPORTS[k][2]])
        : Object.entries(EXPORTS).map(([k, [w, h, l]]) => [k, w, h, l]);

      const isPoster = EX.file === 'poster', now = run.type === 'nowcast', ncKml = now && EX.file === 'kml', ncKmz = ncKml && ncPick().radar;
      const fileBtns = [
        ...(manualRun ? [['poster', 'Poster', false]] : []),
        ['png', manualRun ? 'Chart' : 'PNG image', false],
        ['gif', 'GIF animation', false],
        ['video', 'Video', !canVideo],
        ['kml', 'KML', false],
      ];

      let confirmHtml = '';
      if (confirmRadar) {
        const hasFrame = O.t != null;
        const tsUtc = hasFrame ? fmtUtc(new Date(O.t)) : '';
        const tsHm = hasFrame ? fmtUtcHm(new Date(O.t)) : '';
        const tsLocal = hasFrame ? fmtLocal(new Date(O.t)) : '';
        confirmHtml = `<div class="exconfirm" role="alertdialog" aria-label="Confirm radar layer">
          <b>${hasFrame ? 'Include radar in PNG export?' : 'No radar frame yet'}</b>
          <p>${hasFrame
            ? `Radar is active at <b>${esc(tsUtc)}</b> (${esc(tsLocal)} local). Display this radar snapshot with its timestamp on the chart, or close the radar layer before exporting?`
            : 'Radar is turned on, but no radar frame is available for this forecast time yet. Close the radar layer and export without it?'}</p>
          <div class="chips" style="justify-content:flex-end">
            <button class="btn" id="exRadarCancel">Back</button>
            <button class="btn" id="exRadarOff">Close radar &amp; export</button>
            ${hasFrame ? `<button class="btn primary" id="exRadarKeep">Keep radar (${esc(tsHm)})</button>` : ''}
          </div>
        </div>`;
      }

      const goLabel = isPoster ? 'Download poster' : EX.file === 'png'
        ? 'Download PNG'
        : EX.file === 'gif'
          ? 'Export GIF'
          : EX.file === 'video'
            ? 'Export Video'
            : ncKmz ? 'Download KMZ' : 'Download KML';

      const goDisabled = (isAnim && !animWin.available);

      const formatBox = `<div class="setgrp"><span class="kicker">Format</span>
          <div class="seg wide filegrid" role="group" aria-label="Format">${fileBtns.map(([k, l, off]) => `<button data-file="${k}" aria-pressed="${EX.file === k}" ${off ? 'disabled' : ''}>${l}</button>`).join('')}</div>
          ${isAnim ? `<small class="muted" id="exAnimNote">${animWin.available ? now ? `The next 3 hours, ${animWin.frames.length} pictures ${Math.round(animWin.stepMs / 60000)} minutes apart` : `${animWin.frames.length} frames (${Math.round(animWin.stepMs / 60000)} min steps) · ${fmtUtcShort(new Date(animWin.startMs))} → ${fmtUtcShort(new Date(animWin.endMs))}` : esc(animWin.reason)}</small>` : ''}
          ${ncKml ? `<div class="seg wide stack" role="group" aria-label="Time">${[['all', 'Next 3 hours', 'Plays in Google Earth'], ['one', 'This window', `${fmtLocal(st)}–${fmtLocal(en)}`]].map(([k, l, sub]) => `<button data-nctimes="${k}" aria-pressed="${EX.ncTimes === k}"><span>${l}</span><small>${sub}</small></button>`).join('')}</div><small class="muted">${ncKmz ? 'With radar the file is a KMZ, a KML with its pictures inside.' : 'For Google Earth, Google My Maps and other map programs.'}</small>` : ''}
        </div>`;
      d.innerHTML = `<section class="dialog exdlg" role="dialog" aria-modal="true" aria-label="Export chart">
        <div class="rowbetween"><h2>Export chart</h2><button class="btn icon" data-x aria-label="Close">✕</button></div>
        <div class="expreview">
          <div class="rowbetween"><b>${run.type === 'nowcast' ? 'HOCO Nowcast (Beta)' : run.type === 'timing' ? 'Hourcast' : run.type === 'ai' ? 'AI HOCO Outlook' : isOutlook(run) ? `Manual HOCO · v${run.manual?.version || 1}` : 'HOCO Thunderstorm Outlook'}</b><span class="exscope">${esc(extentLabel)}</span></div>
          <span>${esc(run.windowValidity || (st && en ? `${X.dayName(st)} ${X.hhmm(st)} – ${X.dayName(en)} ${X.hhmm(en)}` : ''))}</span>
          ${regionChips}
        </div>
        ${confirmHtml}
        ${!confirmRadar && isPoster ? `
        <div class="exposter" id="exPoster" aria-live="polite"><span class="muted">${EX.posterStrikes ? 'Loading the lightning and drawing the poster…' : 'Drawing the poster…'}</span></div>
        <label class="item layer"><span><b>Lightning strikes</b><small>Strikes observed during the outlook, newest in gold</small></span><input type="checkbox" class="switch" id="exPosterStrikes" ${EX.posterStrikes ? 'checked' : ''}></label>
        <div class="setgrp"><span class="kicker">Format</span>
          <div class="seg wide filegrid" role="group">${fileBtns.map(([k, l, off]) => `<button data-file="${k}" aria-pressed="${EX.file === k}" ${off ? 'disabled' : ''}>${l}</button>`).join('')}</div></div>
        <div class="chips" style="justify-content:flex-end">
          <button class="btn" id="exLink">Copy link</button>
          <button class="btn" id="exShare">Share</button>
          <button class="btn primary" id="exGo">Download poster</button>
        </div>` : ''}
        ${!confirmRadar && !isPoster ? `${now ? formatBox : ''}
        <div class="setgrp"><span class="kicker">Map area</span>
          <div class="seg wide stack" role="group" aria-label="Map area">
            ${areaOpts.map(([k, l, sub, off]) => `<button data-extent="${k}" aria-pressed="${EX.extent === k}" ${off ? 'disabled' : ''}><span>${l}</span><small>${esc(sub)}</small></button>`).join('')}
          </div>
        </div>
        <label class="item layer"><span><b>Domain bounding box</b><small>Region boundary frame, corner peak label &amp; lat/lon ticks</small></span><input type="checkbox" class="switch" id="exBbox" ${EX.bbox ? 'checked' : ''}></label>
        ${showSev ? `<div class="setgrp"><span class="kicker">Hazard layout</span>
          <div class="seg wide stack" role="group" aria-label="Hazard layout">
            <button data-layout="single" aria-pressed="${activeLayout === 'single'}"><span>Single map</span><small>Combined severity overlay</small></button>
            <button data-layout="hazards4" aria-pressed="${activeLayout === 'hazards4'}"><span>4-panel hazards</span><small>Flood · hail · tornado · gusts</small></button>
          </div>
        </div>
        <label class="item layer"><span><b>Severe threat (ESTOFEX)</b><small>${activeLayout === 'hazards4' ? 'Per-hazard Level 1–3 contours &amp; legend' : 'Hatched Level 1–3 contours &amp; legend'}</small></span><input type="checkbox" class="switch" id="exSeverity" ${EX.severity ? 'checked' : ''}></label>` : ''}
        ${run.type === 'nowcast' ? (() => { const n = ncPick(), was = X.startOf(run) && X.endOf(run) && +X.endOf(run) <= Date.now(), sw = (id, k, t, sub, off) => `<label class="item layer"><span><b>${t}</b><small>${sub}</small></span><input type="checkbox" class="switch" data-nc="${k}" ${n[id] && !off ? 'checked' : ''} ${off ? 'disabled' : ''}></label>`, fl = !!nc?.flow(); return `<div class="setgrp"><span class="kicker">Lightning map</span><div class="seg wide stack" role="group" aria-label="Lightning map">${[['chance', 'Chance', 'Within 20 km'], ['density', 'Density', 'Strikes in 100 km²'], ['both', 'Both', ncKml ? 'Two folders' : 'Two maps']].map(([k, l, sub]) => `<button data-ncwhat="${k}" aria-pressed="${n.what === k}"><span>${l}</span><small>${sub}</small></button>`).join('')}</div></div>
          ${sw('radar', 'ncRadar', 'Radar Nowcast', isAnim || (ncKml && EX.ncTimes !== 'one') ? 'Forecast rain, moving along' : 'The rain moved along to the start of the window', !fl)}${sw('sim', 'ncSim', 'Simulated lightning', ncKml ? 'Violet dots, not real strikes' : 'Violet rings, not real strikes', !fl)}${sw('sev', 'ncSev', 'Severe storm labels', 'Hail, flooding, gusts and rotation, first 45 minutes')}${sw('real', 'ncReal', 'Real strikes', was ? 'What really happened in this window' : 'Only for times that have passed', !was && !isAnim)}
`; })() : !isAnim ? `<label class="item layer"><span><b>Show lightning strikes</b><small>Observed strikes up to now, newest in gold</small></span><input type="checkbox" class="switch" id="exStrikes" ${O.strikes ? 'checked' : ''}></label>` : `
          <label class="item layer"><span><b>Animate rain radar</b><small>Observed radar frames through the HOCO period</small></span><input type="checkbox" class="switch" id="exAnimRadar" ${EX.animRadar ? 'checked' : ''}></label>
          <label class="item layer"><span><b>Accumulate lightning strikes</b><small>Strikes persist and decay in colour as storms evolve</small></span><input type="checkbox" class="switch" id="exAnimStrikes" ${EX.animStrikes ? 'checked' : ''}></label>
        `}
        ${isMedia ? `<label class="item layer"><span><b>Show colour key</b><small>${manualRun ? 'Category key' : 'Probability scale'} &amp; legend below the map</small></span><input type="checkbox" class="switch" id="exKey" ${EX.key ? 'checked' : ''}></label>` : ''}
        ${now ? '' : formatBox}
        ${isMedia ? `<div class="setgrp"><span class="kicker">Size</span>
          <div class="seg wide stack" role="group">${sizePresets.map(([k, w, h, l]) => `<button data-size="${k}" aria-pressed="${EX.size === k}"><span>${l}</span><small>${w}×${h}</small></button>`).join('')}</div>
        </div>` : ''}
        <div class="exprog hidden" id="exProg"><div class="rowbetween"><small id="exProgTxt">Preparing…</small><button class="linkbtn" id="exCancel" type="button">Cancel</button></div><div class="exprog-bar"><i id="exProgFill"></i></div></div>
        <div class="chips" style="justify-content:flex-end">
          <button class="btn" id="exLink">Copy link</button>
          ${X.openEmbed && !isAnim ? '<button class="btn" id="exEmbed">Embed</button>' : ''}
          <button class="btn" id="exShare" ${goDisabled ? 'disabled' : ''}>Share</button>
          <button class="btn primary" id="exGo" ${goDisabled ? 'disabled' : ''}>${goLabel}</button>
        </div>` : ''}
      </section>`;

      d.classList.remove('hidden');
      d.querySelector('[data-x]').onclick = closeDialog;

      const setBusy = (on, txt = 'Rendering…', frac = 0) => {
        busy = on;
        const go = $('exGo'), sh = $('exShare'), prog = $('exProg'), fill = $('exProgFill'), ptxt = $('exProgTxt');
        if (go) { go.disabled = on || goDisabled; go.textContent = on ? 'Rendering…' : goLabel; }
        if (sh) sh.disabled = on || goDisabled;
        if (prog) prog.classList.toggle('hidden', !(on && (isAnim || ncKml)));
        if (ptxt) ptxt.textContent = txt;
        if (fill) fill.style.width = `${Math.round(frac * 100)}%`;
      };

      const runExportAction = async (action, overrides = {}) => {
        if (busy) return;
        abortCtrl = new AbortController();
        const { signal } = abortCtrl;
        setBusy(true, isAnim ? 'Preparing animation…' : 'Rendering…', 0);
        if (!isAnim && !ncKml) X.toast(EX.extent === 'current' ? 'Preparing…' : 'Rendering chart…');
        try {
          let blob, ext = EX.file;
          if (EX.file === 'poster') {
            const c = await outlookPoster(run, EX.posterStrikes);
            blob = await new Promise((resolve, reject) => c.toBlob((b) => b ? resolve(b) : reject(new Error('PNG encode failed')), 'image/png'));
            ext = 'png';
          } else if (ncKml) {
            const res = await buildNowcastKml(run, info, { extent: EX.extent, bbox: EX.bbox, signal, onProgress({ phase, index, total }) { if (alive()) setBusy(true, `${phase} ${index}/${total}`, total ? index / total : 0); } });
            blob = res.blob; ext = res.ext;
          } else if (EX.file === 'kml') {
            const xml = await buildKml(run, info, EX.extent, EX.bbox, hasSev ? EX.severity : false);
            blob = new Blob([xml], { type: 'application/vnd.google-earth.kml+xml' });
          } else if (run.type === 'nowcast' && !isAnim) {
            const c = await renderAnimation('png', { run, regionInfo: info, extent: EX.extent, size: EX.size, key: EX.key, bbox: EX.bbox, graticule: EX.bbox, severity: false, signal });
            blob = await new Promise((resolve, reject) => c.toBlob((b) => b ? resolve(b) : reject(new Error('PNG encode failed')), 'image/png'));
          } else if (isAnim) {
            const res = await renderAnimation(EX.file, {
              run, regionInfo: info, extent: EX.extent, size: EX.size,
              layout: activeLayout,
              key: EX.key, bbox: EX.bbox, graticule: EX.bbox,
              severity: showSev ? EX.severity : false,
              animRadar: EX.animRadar, animStrikes: EX.animStrikes,
              signal,
              onProgress({ phase, index, total }) {
                if (alive()) setBusy(true, `${phase} ${index}/${total}`, total ? index / total : 0);
              },
            });
            blob = res.blob;
            ext = res.ext;
          } else {
            if (O.strikes && O.loadingStrikes) await new Promise((r) => setTimeout(r, 1500));
            const c = await renderExport(EX.size, {
              run, regionInfo: info, extent: EX.extent, layout: activeLayout, key: EX.key, bbox: EX.bbox, graticule: EX.bbox,
              severity: showSev ? EX.severity : false, ...overrides,
            });
            blob = await new Promise((resolve, reject) => c.toBlob((b) => b ? resolve(b) : reject(new Error('PNG encode failed')), 'image/png'));
          }

          const outExt = ext;
          const hzTag = activeLayout === 'hazards4' && showSev && EX.severity && EX.file !== 'kml' ? '-4panel-hazards' : '';
          const ncTag = run.type === 'nowcast' ? { chance: '-chance', density: '-density', both: '-chance-density' }[ncPick().what] : '';
          const suffix = ncKml ? `${ncTag}${EX.ncTimes === 'one' ? '' : '-3hours'}` : EX.file === 'kml' ? '' : EX.file === 'poster' ? (EX.posterStrikes ? '-poster-lightning' : '-poster') : `${ncTag}-${EX.size}${hzTag}`;
          const filename = `${fileBase(run, EX.extent, info.entries)}${suffix}.${outExt}`;

          if (action === 'share') {
            const f = new File([blob], filename, { type: blob.type });
            if (navigator.canShare?.({ files: [f] })) {
              try { await navigator.share({ files: [f], title: 'HOCO outlook', url: location.href }); return; } catch { return; }
            }
            try { await navigator.clipboard.writeText(location.href); X.toast('Sharing files is not supported here, so the link was copied'); }
            catch { X.toast(location.href); }
            return;
          }
          await download(blob, filename);
          X.toast(EX.file === 'kml' ? `${ext.toUpperCase()} saved` : EX.file === 'poster' ? 'Poster saved' : isAnim ? 'Animation saved' : 'Chart saved');
        } catch (err) {
          if (err?.name === 'AbortError') X.toast('Export cancelled');
          else { console.error('[export]', err); X.toast(err?.message || 'Could not prepare export'); }
        } finally {
          abortCtrl = null;
          if (alive()) setBusy(false);
        }
      };

      if (confirmRadar) {
        const pendingAction = confirmRadar.action;
        $('exRadarCancel').onclick = () => { confirmRadar = null; draw(); };
        $('exRadarKeep') && ($('exRadarKeep').onclick = () => {
          const ts = O.t;
          confirmRadar = null;
          draw();
          runExportAction(pendingAction, { radar: true, radarTime: ts });
        });
        $('exRadarOff').onclick = async () => {
          confirmRadar = null;
          setLayer('radar', false);
          draw();
          await new Promise((r) => setTimeout(r, 100));
          runExportAction(pendingAction, { radar: false, radarTime: null });
        };
        return;
      }

      if (isPoster) {
        $('exPosterStrikes').onchange = (e) => { EX.posterStrikes = e.target.checked; draw(); };
        outlookPoster(run, EX.posterStrikes).then((c) => {
          const box = $('exPoster'); if (!box || !alive() || EX.file !== 'poster') return;
          c.toBlob((b) => { if (b && alive() && EX.file === 'poster' && $('exPoster')) $('exPoster').innerHTML = `<img src="${URL.createObjectURL(b)}" alt="Poster of the manual outlook">`; }, 'image/png');
        }).catch((e) => { const box = $('exPoster'); if (box) box.innerHTML = `<span class="muted">Could not draw the poster: ${esc(e.message || 'error')}</span>`; });
      }
      $('exBbox') && ($('exBbox').onchange = (e) => { EX.bbox = e.target.checked; });
      $('exSeverity') && ($('exSeverity').onchange = (e) => { EX.severity = e.target.checked; if (!EX.severity && EX.layout === 'hazards4') { EX.layout = 'single'; draw(); } });
      d.querySelectorAll('[data-layout]').forEach((b) => {
        b.onclick = () => { if (busy) return; EX.layout = b.dataset.layout; if (EX.layout === 'hazards4') EX.severity = true; draw(); };
      });
      d.querySelectorAll('[data-ncwhat]').forEach((b) => { b.onclick = () => { if (busy) return; EX.ncWhat = b.dataset.ncwhat; draw(); }; });
      d.querySelectorAll('[data-nc]').forEach((c) => { c.onchange = () => { EX[c.dataset.nc] = c.checked; if (!busy && (EX.file === 'kml' || (isAnim && (run.frameDurMin || 60) >= 180))) draw(); }; });
      d.querySelectorAll('[data-nctimes]').forEach((b) => { b.onclick = () => { if (busy) return; EX.ncTimes = b.dataset.nctimes; draw(); }; });
      $('exStrikes') && ($('exStrikes').onchange = (e) => setLayer('strikes', e.target.checked));
      $('exAnimRadar') && ($('exAnimRadar').onchange = (e) => { EX.animRadar = e.target.checked; });
      $('exAnimStrikes') && ($('exAnimStrikes').onchange = (e) => { EX.animStrikes = e.target.checked; });
      $('exKey') && ($('exKey').onchange = (e) => { EX.key = e.target.checked; });
      d.querySelectorAll('[data-extent]:not([disabled])').forEach((b) => {
        b.onclick = () => { if (busy) return; EX.extent = b.dataset.extent; if (manualRun) EX.mExtent = EX.extent; else EX.tExtent = EX.extent; draw(); };
      });
      d.querySelectorAll('[data-file]:not([disabled])').forEach((b) => {
        b.onclick = () => { if (busy) return; EX.file = b.dataset.file; draw(); };
      });
      d.querySelectorAll('[data-size]').forEach((b) => {
        b.onclick = () => { if (busy) return; EX.size = b.dataset.size; draw(); };
      });
      $('exLink').onclick = async () => {
        // a link to THIS run (inside the archive the page address has no run in it, so it opened the latest)
        const base = new URL('./', location.href);
        let link = location.href;
        try {
          if (run.type === 'nowcast') { link = location.href; }
          else if (manualRun && run.docId) link = new URL(`archive.html?outlook=${encodeURIComponent(run.docId)}`, base).href;
          else if (run.id && !run.preview) {
            const u = new URL('map.html', base), timing = run.type === 'timing';
            u.searchParams.set('region', curReg.id); u.searchParams.set('run', timing ? (run.sourceRunId || run.id) : run.id);
            if (run.type === 'ai') u.searchParams.set('view', 'ai'); else if (timing) u.searchParams.set('view', 'timing');
            link = u.href;
          }
        } catch { /* keep the page address */ }
        try { await navigator.clipboard.writeText(link); X.toast('Link copied'); }
        catch { X.toast(link); }
      };
      $('exEmbed') && ($('exEmbed').onclick = () => { closeDialog(); X.openEmbed(); });
      $('exCancel') && ($('exCancel').onclick = () => abortCtrl?.abort());

      const triggerAction = (action) => {
        if (busy) return;
        if (run.type !== 'nowcast' && EX.file === 'png' && O.radar) {
          confirmRadar = { action };
          draw();
          return;
        }
        runExportAction(action);
      };

      $('exGo').onclick = () => triggerAction('download');
      $('exShare').onclick = () => triggerAction('share');
    };

    draw();
  }

  return { openExport, renderExport, renderAnimation, animationWindow, findAvailableRegionRuns, buildKml, buildNowcastKml };
}
