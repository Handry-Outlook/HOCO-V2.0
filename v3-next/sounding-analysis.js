// Reads a model sounding and explains it in plain English: how unstable it is, whether storms can grow
// into the -10 to -30 °C layer where charge builds (lightning), what holds storms back, and which
// severe hazards the profile supports. Pure functions, no DOM.

const Rd = 287.04, CP = 1005.7, LV = 2.501e6, EPS = 0.622, G = 9.81;
export const es = (tc) => 6.112 * Math.exp((17.67 * tc) / (tc + 243.5));
export const mixR = (tc, p) => { const e = es(tc); return (EPS * e) / Math.max(1, p - e); };
const tv = (tc, r) => (tc + 273.15) * (1 + 0.61 * r);
export const windUV = (spd, dir) => { const a = (dir * Math.PI) / 180; return [-spd * Math.sin(a), -spd * Math.cos(a)]; };

// Parcel lifted from pressure p0 (hPa) with temperature t0 and dew point td0 (°C): dry adiabat to the LCL,
// then a moist adiabat. Returns [p, T, mixing ratio] every 5 hPa and the LCL pressure.
export function liftParcel(p0, t0, td0, pTop = 200) {
  const T0 = t0 + 273.15, Td0 = Math.min(td0, t0) + 273.15, r0 = mixR(td0, p0);
  const Tl = 1 / (1 / (Td0 - 56) + Math.log(T0 / Td0) / 800) + 56;   // Bolton (1980)
  const pl = p0 * Math.pow(Tl / T0, 3.5);
  const out = [];
  for (let p = p0; p > pl; p -= 5) out.push([p, T0 * Math.pow(p / p0, 0.2857) - 273.15, r0]);
  let T = Tl;
  out.push([pl, Tl - 273.15, mixR(Tl - 273.15, pl)]);
  for (let p = pl; p - 5 > pTop; p -= 5) {
    const r = mixR(T - 273.15, p);
    const dTdp = ((Rd * T + LV * r) / (CP + (LV * LV * r * EPS) / (Rd * T * T))) / p;
    T -= dTdp * 5;
    out.push([p - 5, T - 273.15, mixR(T - 273.15, p - 5)]);
  }
  return { path: out, lcl: pl };
}

// Environment profile from the model levels plus the surface, with interpolation in log-pressure.
export function makeEnv(snd) {
  const sfcZ = (snd.elev || 0);
  const rows = [];
  if (snd.psfc && snd.t2 != null && snd.td2 != null) {
    const [u, v] = windUV(snd.ws10 || 0, snd.wd10 || 0);
    rows.push({ p: snd.psfc, t: snd.t2, td: Math.min(snd.td2, snd.t2), z: sfcZ + 2, u, v });
  }
  for (const l of snd.levels) {
    if (l.t == null || (snd.psfc && l.p > snd.psfc - 2)) continue;
    const [u, v] = l.ws != null ? windUV(l.ws, l.wd || 0) : [null, null];
    rows.push({ p: l.p, t: l.t, td: l.td != null ? Math.min(l.td, l.t) : null, z: l.z, u, v });
  }
  rows.sort((a, b) => b.p - a.p);
  // heights missing (coarse grid data): fill them with the hypsometric equation from the surface up
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].z != null) continue;
    if (i === 0) { rows[0].z = sfcZ; continue; }
    const a = rows[i - 1], b = rows[i];
    const tm = (tv(a.t, a.td != null ? mixR(a.td, a.p) : 0) + tv(b.t, b.td != null ? mixR(b.td, b.p) : 0)) / 2;
    b.z = a.z + (Rd * tm / G) * Math.log(a.p / b.p);
  }
  const at = (p, key) => {
    for (let i = 0; i < rows.length - 1; i++) {
      const a = rows[i], b = rows[i + 1];
      if (p <= a.p && p >= b.p && a[key] != null && b[key] != null) { const k = Math.log(a.p / p) / Math.log(a.p / b.p); return a[key] + (b[key] - a[key]) * k; }
    }
    return null;
  };
  const byZ = (zAgl, key) => {
    const z = sfcZ + zAgl;
    const rs = rows.filter((r) => r.z != null && r[key] != null);
    if (rs.length && z <= rs[0].z) return rs[0][key];
    for (let i = 0; i < rs.length - 1; i++) { const a = rs[i], b = rs[i + 1]; if (z >= a.z && z <= b.z) return a[key] + (b[key] - a[key]) * ((z - a.z) / (b.z - a.z || 1)); }
    // a little above the top level with data (e.g. 6 km when winds stop at 500 hPa): use the top value
    const top = rs[rs.length - 1];
    return top && z - top.z < 1500 ? top[key] : null;
  };
  return { rows, at, byZ, sfcZ };
}

// CAPE / CIN / LFC / EL for a parcel path against the environment (virtual temperature).
function parcelStats(env, path) {
  let cape = 0, cin = 0, mp = 0, lfc = null, el = null, seenPos = false;
  const b = path.map(([p, t, r]) => { const te = env.at(p, 't'), tde = env.at(p, 'td'); if (te == null) return null; return tv(t, r) - tv(te, tde != null ? mixR(tde, p) : 0); });
  const last = b.reduce((k, v, i) => (v != null && v > 0 ? i : k), -1);
  for (let i = 0; i < path.length - 1; i++) {
    if (b[i] == null || b[i + 1] == null) continue;
    const dl = Math.log(path[i][0] / path[i + 1][0]), te = env.at(path[i][0], 't');
    const avgK = (b[i] + b[i + 1]) / 2, area = Rd * avgK * dl;   // CAPE = Rd ∫ ΔTv d(ln p)
    if (avgK > 0) {
      if (!seenPos) { seenPos = true; lfc = path[i][0]; }
      if (i < last) { cape += area; if (te != null && te <= -10 && te >= -30) mp += area; }
    } else if (!seenPos) cin += area;
  }
  if (last >= 0) el = path[last][0];
  // CIN only means something when the parcel does reach free convection; without that it is just 'no CAPE'
  return { cape: Math.max(0, cape), cin: seenPos ? Math.min(0, cin) : null, mp: Math.max(0, mp), lfc, el };
}

// Analyse a full profile. snd = { psfc, t2, td2, elev, ws10, wd10, levels: [{ p, t, td, ws, wd, z }], modelCape, freezing }
export function analyseSounding(snd) {
  const env = makeEnv(snd);
  if (env.rows.length < 5) return null;
  const zAt = (p) => { const z = env.at(p, 'z'); return z == null ? null : z - env.sfcZ; };

  // surface parcel, and the most unstable parcel in the lowest ~300 hPa
  const sfc = env.rows[0];
  const sb = liftParcel(sfc.p, sfc.t, sfc.td);
  const sbS = parcelStats(env, sb.path);
  let mu = { from: sfc.p, parcel: sb, s: sbS };
  for (const r of env.rows.slice(1)) {
    if (r.p < sfc.p - 300 || r.p < 600 || r.td == null) continue;
    const pc = liftParcel(r.p, r.t, r.td), s = parcelStats(env, pc.path);
    if (s.cape > mu.s.cape + 20) mu = { from: r.p, parcel: pc, s };
  }
  const elevated = mu.from < sfc.p - 40 && mu.s.cape > sbS.cape + 50;
  const P = mu.s, cape = P.cape;
  const elT = P.el ? env.at(P.el, 't') : null;
  const elZ = P.el ? zAt(P.el) : null;
  const lclZ = zAt(sb.lcl);

  // wind
  const wAt = (z) => { const u = env.byZ(z, 'u'), v = env.byZ(z, 'v'); return u == null || v == null ? null : [u, v]; };
  const shearKt = (a, b) => { const A = wAt(a), B = wAt(b); return A && B ? Math.hypot(B[0] - A[0], B[1] - A[1]) : null; };
  const s01 = shearKt(10, 1000), s03 = shearKt(10, 3000), s06 = shearKt(10, 6000);
  let mean = [0, 0], n = 0; for (let z = 500; z <= 6000; z += 500) { const w = wAt(z); if (w) { mean[0] += w[0]; mean[1] += w[1]; n++; } }
  const motion = n ? Math.hypot(mean[0] / n, mean[1] / n) : null;
  const w850 = (() => { const u = env.at(850, 'u'), v = env.at(850, 'v'); return u == null ? null : Math.hypot(u, v); })();
  let maxLow = 0; for (let z = 500; z <= 3000; z += 250) { const w = wAt(z); if (w) maxLow = Math.max(maxLow, Math.hypot(...w)); }

  // temperature structure and moisture
  const t700 = env.at(700, 't'), t500 = env.at(500, 't'), z700 = env.at(700, 'z'), z500 = env.at(500, 'z');
  const lapse75 = t700 != null && t500 != null && z700 && z500 ? (t700 - t500) / ((z500 - z700) / 1000) : null;
  const t850 = env.at(850, 't');
  const lapseLow = (() => { const z1 = 0, t1 = sfc.t, z3 = 3000, t3 = env.byZ(3000, 't'); return t3 == null ? null : (t1 - t3) / ((z3 - z1) / 1000); })();
  const dd = (p) => { const t = env.at(p, 't'), d = env.at(p, 'td'); return t == null || d == null ? null : t - d; };
  const ddMid = [700, 600, 500].map(dd).filter((x) => x != null);
  const midDry = ddMid.length ? ddMid.reduce((a, b) => a + b, 0) / ddMid.length : null;
  const lowMoist = dd(850);
  let pw = 0;
  for (let i = 0; i < env.rows.length - 1; i++) {
    const a = env.rows[i], b = env.rows[i + 1]; if (a.td == null || b.td == null || b.p < 300) continue;
    pw += ((mixR(a.td, a.p) + mixR(b.td, b.p)) / 2) * (a.p - b.p) * 100 / G;   // kg/m² = mm
  }
  let frz = snd.freezing != null ? snd.freezing - env.sfcZ : null;
  if (frz == null) { for (let i = 0; i < env.rows.length - 1; i++) { const a = env.rows[i], b = env.rows[i + 1]; if (a.t >= 0 && b.t < 0 && a.z != null && b.z != null) { frz = a.z + (b.z - a.z) * (a.t / (a.t - b.t)) - env.sfcZ; break; } } }
  if (frz != null && frz < 0) frz = 0;

  const ix = { elP: P.el, cape, sbCape: sbS.cape, cin: (elevated ? P : sbS).cin, mpCape: P.mp, elT, elZ, lclZ, lfcZ: P.lfc ? zAt(P.lfc) : null, elevated, muFrom: mu.from,
    s01, s03, s06, motion, w850, maxLow, lapse75, lapseLow, midDry, lowMoist, pw, frz, sfcT: sfc.t, sfcTd: sfc.td, t850, modelCape: snd.modelCape };
  return { ix, env, parcel: mu.parcel, sbParcel: sb, text: explain(ix) };
}

// ------------------------------------------------------------------ words
const r0 = (x) => Math.round(x);
const km = (m) => (m / 1000).toFixed(1);
function explain(ix) {
  const pts = [];        // { kind: 'up' | 'down' | 'note', title, body, look }
  const { cape, elT, mpCape, cin, s06, s01, lclZ, lapse75, midDry, pw, frz, motion, maxLow, elevated } = ix;
  const deepEnough = elT != null && elT <= -20;

  // lightning verdict
  let lightning = 'Not supported', lv = 0, why;
  if (cape < 50) why = 'The air is stable: a rising bubble of air soon becomes colder than its surroundings and stops.';
  else if (elT == null || elT > -10) why = `Clouds can only grow to about ${elT != null ? r0(elT) : 0} °C at the top. Charge needs ice and soft hail colliding in the −10 to −30 °C layer, so showers stay mostly lightning-free.`;
  else if (elT > -20) { lightning = 'Marginal'; lv = 1; why = `Cloud tops just reach about ${r0(elT)} °C (around ${km(ix.elZ)} km). That scrapes into the charging layer, so a few strikes are possible from the deepest showers.`; }
  else if (mpCape >= 100 || cape >= 400) { lightning = 'Supported'; lv = 2; why = `Any storm that forms can grow to about ${km(ix.elZ)} km with tops near ${r0(elT)} °C, and there is real updraft strength (${r0(mpCape)} J/kg) in the −10 to −30 °C layer where charge builds.`; }
  else { lightning = 'Marginal'; lv = 1; why = `Tops reach the charging layer (about ${r0(elT)} °C), but the updraft there is weak (${r0(mpCape)} J/kg), so lightning would be sporadic.`; }
  if (lv >= 1) why += ' Whether storms actually form here depends on something lifting the air (showers, a front, hills); the profile shows what they could do.';
  if (lv >= 1 && cin <= -100) why += ' A strong cap (CIN) means storms need a trigger such as a front, sea breeze or hills to break through.';

  // what stands out
  if (cape >= 50) pts.push({ kind: cape >= 300 ? 'up' : 'note', title: `Instability ${r0(cape)} J/kg`,
    body: cape >= 1000 ? 'Plenty of energy for strong updrafts.' : cape >= 300 ? 'Moderate energy: enough for proper thunderstorms.' : 'Modest energy, typical of UK showers.',
    look: 'The red-shaded area between the dashed line and the red line: the bigger it is, the stronger the updrafts.' });
  else pts.push({ kind: 'down', title: 'Stable air', body: 'Almost no instability, so air does not rise on its own.', look: 'The dashed line stays left of (colder than) the red line.' });
  if (cape >= 50 && elT != null) pts.push({ kind: deepEnough ? 'up' : 'down', title: `Cloud tops ≈ ${km(ix.elZ ?? 0)} km, ${r0(elT)} °C`,
    body: deepEnough ? 'Deep enough for ice, soft hail and charge separation.' : 'Too shallow or warm-topped for much charge separation.',
    look: 'Where the dashed line crosses back left of the red line: that is how tall storms can grow.' });
  if (elevated) pts.push({ kind: 'note', title: `Elevated instability (from ~${r0(ix.muFrom)} hPa)`, body: 'The unstable air sits above a cooler surface layer, so storms would start above the ground. These can still give lightning and hail, but rarely tornadoes.', look: 'The dashed line starts above the surface here.' });
  if (cape >= 50) {
    if (cin != null && cin <= -100) pts.push({ kind: 'down', title: `Strong cap (CIN ${r0(cin)} J/kg)`, body: 'A warm layer near the ground stops storms forming unless something forces the air up.', look: 'Low down, where the dashed line sits left of the red line.' });
    else if (cin != null && cin <= -25) pts.push({ kind: 'note', title: `Some cap (CIN ${r0(cin)} J/kg)`, body: 'Storms need daytime heating or a trigger first, then they can go quickly.', look: 'A small gap low down between the dashed and red lines.' });
    else pts.push({ kind: 'up', title: 'Little or no cap', body: 'Storms can start easily once air begins to rise.', look: 'The dashed line goes right of the red line soon after leaving the ground.' });
  }
  if (lapse75 != null && lapse75 >= 6.8) pts.push({ kind: 'up', title: `Steep mid-level lapse rate (${lapse75.toFixed(1)} °C/km)`, body: 'Temperature falls fast with height between 3 and 6 km, boosting updrafts and helping hail grow.', look: 'The red line leans left (cools quickly) between 700 and 500 hPa.' });
  if (midDry != null && midDry >= 12 && cape >= 100) pts.push({ kind: 'note', title: 'Dry air aloft', body: 'Rain falling into dry mid-level air evaporates and chills it, which can drive strong downdraft gusts. Dry air mixing in can also weaken weaker storms.', look: 'The red and blue lines spread far apart above 700 hPa.' });
  if (ix.lowMoist != null && ix.lowMoist <= 3 && cape >= 50) pts.push({ kind: 'up', title: 'Moist lower atmosphere', body: 'Low cloud bases and plenty of fuel near the ground.', look: 'Red and blue lines close together below 850 hPa.' });
  if (s06 != null && cape >= 100) pts.push({ kind: s06 >= 30 ? 'up' : 'note', title: `Deep-layer shear ${r0(s06)} kt`,
    body: s06 >= 40 ? 'Strong enough for long-lived, rotating storms (supercells) where storms form.' : s06 >= 25 ? 'Enough to organise storms into lines or clusters that last longer.' : 'Weak shear: short-lived pulse storms that rain themselves out.',
    look: 'The wind plot: a long, curved trace means strong shear.' });
  if (pw >= 25 && cape >= 100) pts.push({ kind: 'note', title: `Moist column (${r0(pw)} mm of water)`, body: pw >= 32 ? 'Very wet air for the UK: storms can drop a lot of rain quickly.' : 'Enough moisture for heavy downpours.', look: 'Blue line close to the red line through a deep layer.' });
  if (frz != null && cape >= 100 && frz < 1500) pts.push({ kind: 'note', title: `Low freezing level (${km(frz)} km)`, body: 'Small hail and graupel reach the ground easily, typical of cold-air showers.', look: 'The dashed 0 °C line meets the red line low down.' });

  // severe hazards
  const sev = [];
  const conv = lv >= 1 || cape >= 150;
  const hailOrg = cape >= 500 && (s06 ?? 0) >= 25, hailCold = frz != null && frz < 1500 && cape >= 150;
  const hail = !conv ? 0 : cape >= 1000 && (s06 ?? 0) >= 35 && (lapse75 ?? 0) >= 6.5 ? 2 : hailOrg || hailCold ? 1 : 0;
  sev.push({ key: 'hail', label: 'Hail', level: hail, why: hail === 2 ? 'Strong, organised updrafts and steep lapse rates can keep hailstones aloft to grow large (2 cm+).'
    : hail === 1 ? (hailOrg ? 'Enough updraft and shear for some hail, mostly small.' : `Low freezing level (${km(frz)} km): small hail or graupel in heavier showers, not large hail.`) : 'Updrafts too weak for hail to grow.' });
  const gust = !conv ? 0 : maxLow >= 50 || (maxLow >= 40 && (midDry ?? 0) >= 12) ? 2 : maxLow >= 35 || ((midDry ?? 0) >= 15 && cape >= 300) ? 1 : 0;
  sev.push({ key: 'wind', label: 'Gusts', level: gust, why: gust === 2 ? `Strong winds just above the ground (${r0(maxLow)} kt) can be brought down in storms.` : gust === 1 ? (maxLow >= 35 ? `Winds of ${r0(maxLow)} kt aloft could reach the ground in heavier cells.` : 'Dry air aloft favours evaporative downbursts.') : 'Light winds aloft and little dry air.' });
  const torBase = !conv || elevated ? false : (s01 ?? 0) >= 20 && (lclZ ?? 9e3) < 1000 && ix.sbCape >= 100 && (s06 ?? 0) >= 30;
  const tor = !torBase ? 0 : (s01 ?? 0) >= 30 && ix.sbCape >= 300 && (lclZ ?? 9e3) < 800 ? 2 : 1;
  sev.push({ key: 'tornado', label: 'Tornado', level: tor, why: tor ? `Strong low-level shear (${r0(s01 ?? 0)} kt) with low cloud bases (${km(lclZ ?? 0)} km) and organised storms: a brief tornado is possible if a storm forms here. Even then, most storms do not produce one.` : elevated ? 'Storms would be elevated, cut off from near-ground spin.' : 'Not enough low-level spin or cloud bases too high.' });
  const flood = !conv ? 0 : pw >= 32 && (motion ?? 99) < 20 ? 2 : pw >= 25 && (motion ?? 99) < 25 ? 1 : 0;
  sev.push({ key: 'rain', label: 'Flooding', level: flood, why: flood ? `A moist column (${r0(pw)} mm) and slow storm motion (${r0(motion ?? 0)} kt) let heavy rain pile up in one place.` : pw < 25 ? 'Not much moisture in the column.' : 'Storms move along quickly, spreading the rain out.' });

  // one-line headline
  const top = sev.filter((s) => s.level === 2).map((s) => s.label.toLowerCase());
  const headline = lv === 0 ? (cape < 50 ? 'Stable: no thunderstorms from this profile.' : 'Showers possible, but tops too warm for much lightning.')
    : `${lv === 2 ? 'Air supports thunderstorms if showers form' : 'Marginal: the deepest showers could give a few strikes'}${top.length ? `; ${top.join(' and ')} favoured in any storm` : ''}.`;
  return { lightning, lightningLevel: lv, why, headline, points: pts.slice(0, 6), severe: sev };
}

// Quick lightning flag for the small tiles (coarse levels): can a surface or 850 hPa parcel reach -20 °C?
export function quickFlag(snd) {
  try {
    const a = analyseSounding(snd);
    return a ? { lv: a.text.lightningLevel, cape: a.ix.cape } : null;
  } catch (e) { return null; }
}
