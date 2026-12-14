const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const SIX_HOURS = DAY / 4;
const FEED = 'https://ukwx.duckdns.org/lightning';
const RAD = Math.PI / 180;
const SAMPLE_KM = 15;
const MAP_CELL_KM = 5;
const EVENT_KM = 20;
const EARTH_RADIUS_KM = 6371;
const HINDCAST_SIGMA_KM = 10;
// Observed map: each place scores the busiest 10 minutes of lightning within 20 km, put on the forecast's
// 0–100% scale. From summer 2026 (busiest 10 min, places that saw lightning): a typical place saw ~5
// strikes, storm cores 200–900, so 1 strike → 5%, 3 → 15%, 10 → 30%, 30 → 50%, 100 → 70%, 300 → 90%,
// capped at 95%. Only the strongest storms reach the top colour, like UKWX's storm-strength map.
const INTENSITY_BIN = 10 * MINUTE;
const INTENSITY_SCALE = [[1, 5], [3, 15], [10, 30], [30, 50], [100, 70], [300, 90], [1000, 95]];
function intensityPercent(peak) {
  if (!(peak >= 1)) return 0;
  const last = INTENSITY_SCALE[INTENSITY_SCALE.length - 1];
  if (peak >= last[0]) return last[1];
  for (let i = 1; i < INTENSITY_SCALE.length; i++) {
    const [n1, p1] = INTENSITY_SCALE[i - 1], [n2, p2] = INTENSITY_SCALE[i];
    if (peak < n2) return p1 + (p2 - p1) * Math.log(peak / n1) / Math.log(n2 / n1);
  }
  return last[1];
}
const BUCKET_DEGREES = 0.5;
// UKWX Europe lightning (archive from 1 Apr 2026) covers roughly 25°W–50°E, 34°N–70°N. The old box was the
// UK-only feed's area and blocked every non-UK region. slope 0 / intercept = south: no slanted edge any more.
const COVERAGE = { west: -25, east: 50, south: 34, north: 70, slope: 0, intercept: 34 };
export const OBSERVATION_DELAY = 15 * MINUTE;

const dayStart = ms => Math.floor((ms - SIX_HOURS) / DAY) * DAY + SIX_HOURS;

export async function loadObservations(start, end, signal, now = Date.now()) {
  const days = [];
  for (let day = dayStart(start); day < end; day += DAY) days.push(day);
  const pages = await Promise.all(days.map(async day => {
    const date = new Date(day).toISOString().slice(0, 10);
    const live = day === dayStart(now);
    const url = live ? FEED + '/europe' : FEED + '/archive/europe/' + date + '.json';
    const response = await fetch(url, { signal, cache: live ? 'no-cache' : 'default' });
    if (!response.ok) throw Error(`Lightning observations are unavailable for ${date}.`);
    const pack = await response.json();
    const from = Math.max(start, day);
    const to = Math.min(end, day + DAY);
    const observedTo = Math.min(Date.parse(pack.fetched_at), to);
    if (Date.parse(pack.period_start) !== day || Date.parse(pack.period_end) !== day + DAY ||
        !Array.isArray(pack.points) || !Number.isFinite(observedTo) ||
        observedTo <= from || to - observedTo > 2 * MINUTE) {
      throw Error('The lightning archive does not cover enough of this forecast window.');
    }
    const points = [];
    for (const point of pack.points) {
      if (!Number.isFinite(point?.t) || !Number.isFinite(point.lon) || !Number.isFinite(point.lat)) {
        throw Error('The lightning archive contains unreadable observations.');
      }
      const time = point.t * 1000;
      if (time >= from && time < observedTo) points.push([point.lon, point.lat, time]);
    }
    return { points, from, to: observedTo };
  }));
  const coverage = pages.reduce((sum, page) => sum + page.to - page.from, 0) / (end - start);
  if (coverage < 0.95) throw Error('The lightning archive does not cover enough of this forecast window.');
  return { points: pages.flatMap(page => page.points), coverage, intervals: pages.map(({ from, to }) => [from, to]) };
}

const coverageEdge = lon => COVERAGE.slope * lon + COVERAGE.intercept;
function withinCoverage(lon, lat) {
  // Match the conservative coverage used by the HOCO verification pipeline.
  return lon >= COVERAGE.west && lon <= COVERAGE.east && lat >= COVERAGE.south &&
    lat <= COVERAGE.north && lat >= coverageEdge(lon);
}

const bucket = value => Math.floor(value / BUCKET_DEGREES);

function spatialIndex(points) {
  const bins = new Map();
  for (const point of points) {
    const key = bucket(point[0]) + ':' + bucket(point[1]);
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(point);
  }
  return bins;
}

function * neighbours(bins, lon, lat) {
  const x = bucket(lon), y = bucket(lat);
  for (let row = y - 1; row <= y + 1; row++) {
    for (let col = x - 1; col <= x + 1; col++) {
      yield * (bins.get(col + ':' + row) || []);
    }
  }
}

const hav = radians => Math.sin(radians / 2) ** 2;

function distanceKey(lon, lat, point) {
  return hav((point[1] - lat) * RAD) + Math.cos(lat * RAD) * Math.cos(point[1] * RAD) * hav((point[0] - lon) * RAD);
}

function indexObservations(region, observations) {
  const { west, east, south, north } = region;
  const padding = 0.5;
  return spatialIndex(observations.filter(([lon, lat]) =>
    lon >= west - padding && lon <= east + padding && lat >= south - padding && lat <= north + padding
  ));
}

function coveredLocation(region, lon, lat) {
  return lon >= region.west && lon <= region.east && lat >= region.south && lat <= region.north &&
    withinCoverage(lon, lat);
}

function observationLookup(region, observations) {
  const strikes = indexObservations(region, observations);
  return (lon, lat) => {
    if (!coveredLocation(region, lon, lat)) return null;
    return lightningNearby(strikes, lon, lat) ? 100 : 0;
  };
}

const eventRadius = hav(EVENT_KM / EARTH_RADIUS_KM);
function lightningNearby(strikes, lon, lat) {
  for (const strike of neighbours(strikes, lon, lat)) {
    if (distanceKey(lon, lat, strike) <= eventRadius) return true;
  }
  return false;
}

function coveredRing(west, east, south, north) {
  west = Math.max(west, COVERAGE.west);
  north = Math.min(north, COVERAGE.north);
  south = Math.max(south, COVERAGE.south);
  east = Math.min(east, COVERAGE.east, (north - COVERAGE.intercept) / COVERAGE.slope);
  if (east <= west || north <= south) return null;
  const lower = [[west, Math.max(south, coverageEdge(west))]];
  const corner = (south - COVERAGE.intercept) / COVERAGE.slope;
  if (corner > west && corner < east) lower.push([corner, south]);
  return [[west, north], ...lower, [east, Math.max(south, coverageEdge(east))], [east, north], [west, north]];
}

function gaussianSmooth(values, width, height, sigmaCells) {
  const radius = Math.ceil(3 * sigmaCells);
  const kernel = Array.from({ length: radius + 1 }, (_, d) => Math.exp(-0.5 * (d / sigmaCells) ** 2));
  const horizontal = new Float32Array(values.length), smoothed = new Float32Array(values.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      for (let dx = Math.max(-radius, -x); dx <= Math.min(radius, width - 1 - x); dx++) {
        horizontal[index] += kernel[Math.abs(dx)] * values[index + dx];
      }
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      for (let dy = Math.max(-radius, -y); dy <= Math.min(radius, height - 1 - y); dy++) {
        smoothed[index] += kernel[Math.abs(dy)] * horizontal[index + dy * width];
      }
    }
  }
  return smoothed;
}

function hindcastField(region, observations) {
  const south = Math.max(region.south, COVERAGE.south), north = Math.min(region.north, COVERAGE.north);
  const west = Math.max(region.west, COVERAGE.west), east = Math.min(region.east, COVERAGE.east);
  const latStep = MAP_CELL_KM / 111.195, lonStep = latStep / Math.cos((south + north) / 2 * RAD);
  const sigmaCells = HINDCAST_SIGMA_KM / MAP_CELL_KM, pad = Math.ceil(3 * sigmaCells);
  const columns = Math.ceil((east - west) / lonStep), rows = Math.ceil((north - south) / latStep);
  const originLon = west - pad * lonStep, originLat = south - pad * latStep;
  const width = columns + 2 * pad + 1, height = rows + 2 * pad + 1;
  const struck = new Float32Array(width * height), coverage = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const lat = originLat + y * latStep;
    for (let x = 0; x < width; x++) if (withinCoverage(originLon + x * lonStep, lat)) coverage[y * width + x] = 1;
  }
  // Busiest 10 minutes within 20 km of each grid point: count strikes per grid cell and 10-minute slot, then
  // spread each slot's counts over a 20 km disc and keep the highest slot per point.
  const reach = Math.round(EVENT_KM / MAP_CELL_KM), disc = [];
  for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) if (dx * dx + dy * dy <= reach * reach) disc.push([dx, dy]);
  let first = Infinity; for (const o of observations) if (o[2] < first) first = o[2];
  const slots = new Map();
  for (const [lon, lat, t] of observations) {
    const x = Math.round((lon - originLon) / lonStep), y = Math.round((lat - originLat) / latStep);
    if (x < -reach || y < -reach || x >= width + reach || y >= height + reach) continue;
    const slot = Math.floor((t - first) / INTENSITY_BIN);
    let cells = slots.get(slot); if (!cells) slots.set(slot, cells = new Map());
    const key = y * (width + 2 * reach + 1) + x;   // keys may sit just outside the grid
    cells.set(key, (cells.get(key) || 0) + 1);
  }
  const peak = new Float32Array(width * height), sum = new Float32Array(width * height), touched = [];
  const stride = width + 2 * reach + 1;
  for (const cells of slots.values()) {
    for (const [key, n] of cells) {
      const y0 = Math.floor((key + reach * stride + reach) / stride) - reach, x0 = key - y0 * stride;
      for (const [dx, dy] of disc) {
        const x = x0 + dx, y = y0 + dy;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const i = y * width + x;
        if (!sum[i]) touched.push(i);
        sum[i] += n;
      }
    }
    for (const i of touched) { if (sum[i] > peak[i]) peak[i] = sum[i]; sum[i] = 0; }
    touched.length = 0;
  }
  for (let i = 0; i < peak.length; i++) struck[i] = coverage[i] ? intensityPercent(peak[i]) / 100 : 0;
  const numerator = gaussianSmooth(struck, width, height, sigmaCells);
  const denominator = gaussianSmooth(coverage, width, height, sigmaCells);
  for (let i = 0; i < numerator.length; i++) {
    numerator[i] = denominator[i] ? 100 * numerator[i] / denominator[i] : 0;
  }
  const at = (lon, lat) => {
    const x = (lon - originLon) / lonStep, y = (lat - originLat) / latStep;
    const col = Math.floor(x), row = Math.floor(y), fx = x - col, fy = y - row;
    const index = row * width + col;
    const a = numerator[index], b = numerator[index + 1], c = numerator[index + width + 1], d = numerator[index + width];
    // Use the same diagonal interpolation as the filled contours.
    return fy <= fx ? a + (b - a) * fx + (c - b) * fy : a + (c - d) * fx + (d - a) * fy;
  };
  return {
    rows, columns, at,
    sampleRow(row) {
      const lat = Math.min(north, south + row * latStep);
      return Array.from({ length: columns + 1 }, (_, col) => {
        const lon = Math.min(east, west + col * lonStep);
        return [lon, lat, at(lon, lat)];
      });
    }
  };
}

// Clip an interpolated triangle to a hindcast contour or the edge of observation coverage.
function clipBand(vertices, inside) {
  const clipped = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[(i + vertices.length - 1) % vertices.length], b = vertices[i];
    const p = inside(a), q = inside(b);
    if ((p < 0 && q > 0) || (p > 0 && q < 0)) {
      const fraction = p / (p - q);
      clipped.push(a.map((value, axis) => value + fraction * (b[axis] - value)));
    }
    if (q >= 0) clipped.push(b);
  }
  return clipped;
}

function contourSegment(triangle, level) {
  const points = [];
  for (let i = 0; i < triangle.length; i++) {
    const a = triangle[i], b = triangle[(i + 1) % triangle.length];
    if ((a[2] < level) === (b[2] < level)) continue;
    const t = (level - a[2]) / (b[2] - a[2]);
    points.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  if (points.length !== 2) return null;
  const edges = points.map(([lon, lat]) => lat - coverageEdge(lon));
  if (edges.every(value => value < 0)) return null;
  for (let i = 0; i < 2; i++) {
    if (edges[i] >= 0) continue;
    const j = 1 - i, t = edges[i] / (edges[i] - edges[j]);
    points[i] = points[i].map((value, axis) => value + (points[j][axis] - value) * t);
  }
  return points;
}

function hindcastContours({ rows, columns, sampleRow }, levels) {
  const features = [], lines = [];
  const bandAt = value => levels.findLastIndex(level => value >= level);
  const addRing = (ring, index) => {
    if (!ring || ring.length < 4) return;
    features.push({ type: 'Feature', properties: { feature_type: 'polygon', risk: levels[index] },
      geometry: { type: 'Polygon', coordinates: [ring] } });
  };
  let bottom = sampleRow(0);
  for (let row = 0; row < rows; row++) {
    const top = sampleRow(row + 1);
    let span = 0, spanBand = -1;
    const flush = column => {
      if (spanBand >= 0) addRing(coveredRing(bottom[span][0], bottom[column][0], bottom[0][1], top[0][1]), spanBand);
    };
    for (let column = 0; column < columns; column++) {
      const cell = [bottom[column], bottom[column + 1], top[column + 1], top[column]];
      const values = cell.map(vertex => vertex[2]), low = Math.min(...values), high = Math.max(...values);
      const index = bandAt(low), whole = index === bandAt(high);
      const nextBand = whole ? index : -1;
      if (spanBand !== nextBand) {
        flush(column);
        span = column; spanBand = nextBand;
      }
      if (whole) continue;
      // Interpolate the band boundary within mixed cells. Adjacent cells share edge samples.
      for (const triangle of [[cell[0], cell[1], cell[2]], [cell[0], cell[2], cell[3]]]) {
        for (let k = Math.max(0, index); k < levels.length && levels[k] <= high; k++) {
          const min = levels[k], max = levels[k + 1] ?? 101;
          const segment = contourSegment(triangle, min);
          if (segment) lines.push(segment);
          let polygon = clipBand(triangle, v => v[2] - min);
          polygon = clipBand(polygon, v => max - v[2]);
          polygon = clipBand(polygon, ([lon, lat]) => lat - coverageEdge(lon));
          if (polygon.length < 3) continue;
          const ring = polygon.map(([lon, lat]) => [lon, lat]);
          addRing([...ring, ring[0]], k);
        }
      }
    }
    flush(columns);
    bottom = top;
  }
  if (lines.length) features.push({ type: 'Feature', properties: { feature_type: 'contour' },
    geometry: { type: 'MultiLineString', coordinates: lines } });
  return features;
}

export function observedReference(region, observations, levels) {
  const { west, east, south, north } = region;
  const geometry = coveredRing(west, east, south, north);
  if (!geometry) throw Error('No supported lightning observations for this map area.');
  const field = observations.length ? hindcastField(region, observations) : null;
  return {
    valueAt: (lon, lat) => coveredLocation(region, lon, lat) ? field?.at(lon, lat) ?? 0 : null,
    geo: { type: 'FeatureCollection', features: field ? hindcastContours(field, levels) : [] }
  };
}

function insideRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x, y] = ring[i], [previousX, previousY] = ring[j];
    if ((y > lat) !== (previousY > lat) && lon < x + (previousX - x) * (lat - y) / (previousY - y)) {
      inside = !inside;
    }
  }
  return inside;
}

function forecastIndex(geo) {
  const polygons = [], points = [];
  for (const { geometry, properties } of geo.features) {
    const risk = +(properties?.risk ?? properties?.risk_pct ?? properties?.prob ?? properties?.probability ??
      properties?.percent ?? properties?.percentage);
    if (!Number.isFinite(risk) || risk < 0 || risk > 100 || !geometry) continue;
    if (geometry.type === 'Point') {
      const [lon, lat] = geometry.coordinates;
      if (Number.isFinite(lon) && Number.isFinite(lat)) points.push([lon, lat, risk / 100]);
    }
    const shapes = geometry.type === 'Polygon' ? [geometry.coordinates] :
      geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    for (const rings of shapes) {
      if (!rings[0]?.length) continue;
      let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
      for (const [lon, lat] of rings[0]) {
        west = Math.min(west, lon);
        east = Math.max(east, lon);
        south = Math.min(south, lat);
        north = Math.max(north, lat);
      }
      const upper = properties.band_max;
      const probability = Number.isFinite(upper) && upper >= risk && upper <= 100 ? (risk + upper) / 200 : risk / 100;
      polygons.push({ rings, west, east, south, north, probability });
    }
  }
  if (!polygons.length && !points.length && (geo.features.length || geo.properties?.hoco_layout !== 'bands_v2')) {
    throw Error('This saved map does not contain verifiable lightning probabilities.');
  }
  polygons.sort((a, b) => b.probability - a.probability);
  return { polygons, points: spatialIndex(points) };
}

function probabilityAt(index, lon, lat) {
  let closest = hav(8 / 6371), value;
  for (const point of neighbours(index.points, lon, lat)) {
    const distance = distanceKey(lon, lat, point);
    if (distance < closest) {
      closest = distance;
      value = point[2];
    }
  }
  if (value !== undefined) return value;
  for (const { west, east, south, north, rings, probability } of index.polygons) {
    if (lon >= west && lon <= east && lat >= south && lat <= north &&
        insideRing(lon, lat, rings[0]) && !rings.slice(1).some(hole => insideRing(lon, lat, hole))) {
      return probability;
    }
  }
  return 0.025; // Midpoint of the published map's uncoloured under-5% band.
}

export function forecastSampler(geo) {
  const index = forecastIndex(geo);
  return (lon, lat) => probabilityAt(index, lon, lat);
}

export function verifyMap(geo, region, observations) {
  const forecast = forecastIndex(geo);
  const { west, east, south, north } = region;
  const observedRiskAt = observationLookup(region, observations);
  const step = SAMPLE_KM / 111.195;
  const bins = Array.from({ length: 10 }, () => ({ forecast: 0, observed: 0, count: 0 }));
  let cells = 0, hits = 0, expected = 0, loss = 0;
  for (let lat = south + step / 2; lat < north; lat += step) {
    const lonStep = step / Math.cos(lat * RAD);
    for (let lon = west + lonStep / 2; lon < east; lon += lonStep) {
      const risk = observedRiskAt(lon, lat);
      if (risk === null) continue;
      const probability = probabilityAt(forecast, lon, lat);
      const observed = risk / 100;
      const bin = bins[Math.min(9, Math.floor(probability * 10))];
      bin.forecast += probability;
      bin.observed += observed;
      bin.count++;
      cells++;
      hits += observed;
      expected += probability;
      loss += (probability - observed) ** 2;
    }
  }
  if (!cells) throw Error('This map falls outside HOCO’s supported lightning verification area.');
  return {
    cells,
    forecast: expected / cells,
    observed: hits / cells,
    brier: loss / cells,
    bins: bins.map(bin => ({
      forecast: bin.count ? bin.forecast / bin.count : null,
      observed: bin.count ? bin.observed / bin.count : null,
      count: bin.count
    }))
  };
}

// Manual HOCO outlooks have categories, not percentages (their map carries 5/15/30/45/60 for Low…High).
// Score each category by how much of its area saw lightning within 20 km, and how much of the observed
// lightning fell inside the outlook at all.
const outlookRank = p => p >= 0.6 ? 5 : p >= 0.45 ? 4 : p >= 0.3 ? 3 : p >= 0.15 ? 2 : p >= 0.05 ? 1 : 0;
export function verifyOutlook(geo, region, observations) {
  const forecast = forecastIndex(geo);
  const { west, east, south, north } = region;
  const observedRiskAt = observationLookup(region, observations);
  const step = SAMPLE_KM / 111.195;
  const cats = Array.from({ length: 6 }, () => ({ cells: 0, observed: 0 }));
  let cells = 0, hits = 0;
  for (let lat = south + step / 2; lat < north; lat += step) {
    const lonStep = step / Math.cos(lat * RAD);
    for (let lon = west + lonStep / 2; lon < east; lon += lonStep) {
      const risk = observedRiskAt(lon, lat);
      if (risk === null) continue;
      const rank = outlookRank(probabilityAt(forecast, lon, lat)), observed = risk / 100;
      cats[rank].cells++; cats[rank].observed += observed; cells++; hits += observed;
    }
  }
  if (!cells) throw Error('This map falls outside HOCO’s supported lightning verification area.');
  const inside = (min) => cats.slice(min).reduce((s, c) => s + c.observed, 0);
  return {
    cells, observed: hits / cells,
    cats: cats.map(c => ({ cells: c.cells, rate: c.cells ? c.observed / c.cells : null })),
    captured: hits ? inside(1) / hits : null,          // share of lightning inside Low or higher
    capturedSlight: hits ? inside(2) / hits : null     // … inside Slight or higher
  };
}

export function combinedVerification(scores) {
  const cells = scores.reduce((sum, score) => sum + score.cells, 0);
  const average = key => scores.reduce((sum, score) => sum + score[key] * score.cells, 0) / cells;
  const bins = scores[0].bins.map((_, i) => {
    const rows = scores.map(score => score.bins[i]).filter(bin => bin.count);
    const count = rows.reduce((sum, bin) => sum + bin.count, 0);
    const mean = key => count ? rows.reduce((sum, bin) => sum + bin[key] * bin.count, 0) / count : null;
    return { count, forecast: mean('forecast'), observed: mean('observed') };
  });
  return { cells, forecast: average('forecast'), observed: average('observed'), brier: average('brier'), bins };
}
