// Nowcast in the full map: the next 3 hours from live radar and lightning, drawn cleanly on unified HOCO region grids.
// The worker does the sums; nowcast-geo.js turns them into the same colour bands and points the other products use.
import { durationGrids, DURATIONS } from './nowcast-core.js?v=90';

const UK = 'Europe/London', fmt = (s, o = { hour: '2-digit', minute: '2-digit' }) => new Intl.DateTimeFormat('en-GB', { timeZone: UK, ...o }).format(s * 1000);
const tzName = (s) => fmt(s, { timeZoneName: 'short' }).split(' ').pop().replace(/^GMT\+0$/, 'GMT');
export const ukLocal = (ms) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: UK, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
export const fromUK = (v) => { let t = Date.parse(v + ':00Z') / 1000; for (let i = 0; i < 2; i++) t += (Date.parse(v + ':00Z') - Date.parse(ukLocal(t * 1000) + ':00Z')) / 1000; return t; };
const my = (l) => Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360)), latOf = (y) => Math.atan(Math.exp(y)) * 360 / Math.PI - 90;
const ICON = {
  hail: '<circle cx="8" cy="15" r="3"/><circle cx="16" cy="17" r="3"/><circle cx="12" cy="7" r="3.4"/>',
  flood: '<path d="M3 9c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 16c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>',
  gust: '<path d="M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3"/>',
  spin: '<path d="M4 5h16M6 10h12M9 15h7M11 20h3"/>'
};
const NAME = { hail: 'Large hail possible', flood: 'Flash flooding possible', gust: 'Damaging gusts possible', spin: 'Possible rotation' };
const SHORT = { hail: 'Hail', flood: 'Flooding', gust: 'Gusts', spin: 'Rotation' };
const RANK = ['spin', 'hail', 'gust', 'flood'];
const DUR_PHRASE = { 15: 'this 15 min', 30: 'this 30 min', 60: 'this hour', 120: 'these 2 hours', 180: 'next 3 hours' };
const DUR_LABEL = { 15: '15 min', 30: '30 min', 60: '1 hour', 120: '2 hours', 180: '3 hours' };
const SPEEDS = [0.5, 1, 2];
const FC = (features = []) => ({ type: 'FeatureCollection', features });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function closeAllPopups(exceptEl = null) {
  document.querySelectorAll('.mapboxgl-popup').forEach((el) => {
    if (exceptEl && el === exceptEl) return;
    const btn = el.querySelector('.mapboxgl-popup-close-button');
    if (btn) btn.click(); else el.remove();
  });
}

export function createNowcast(X) {
  const { S, $ } = X, smooth = !matchMedia('(pointer:coarse)').matches && (navigator.hardwareConcurrency || 4) > 4, STEP = 300;   // start times every 5 minutes, like the radar
  const st = {
    live: true, day: null, t: 0, step: 0, dur: 60, speed: 1, histOpen: false,
    base: null, run: null, baseId: 'auto', baseChoices: [], baseKey: '',
    id: 0, r: null, timer: null, play: null, playTok: 0, tick: null, marks: [], pops: [], hazCycle: {},
    severe: true, flash: false, loading: false, geo: new Map(), geoDur: 60, fresh: false,
  };
  let worker = null, left = null, seq = 0, asked = 0, shapes = null, gen = 0, last = null, lastPlaying = false, waiters = new Map();
  const now = () => Date.now() / 1000, today = () => ukLocal(Date.now()).slice(0, 10);
  const dayStart = () => fromUK((st.day || today()) + 'T00:00');
  const nextDay = (d) => new Date(Date.parse(d + 'T12:00Z') + 864e5).toISOString().slice(0, 10);
  const slots = () => Math.round((fromUK(nextDay(st.day || today()) + 'T00:00') - dayStart()) / STEP);
  const lastSlot = () => Math.min(slots() - 1, Math.floor((now() - 300 - dayStart()) / STEP));
  const maxStep = () => Math.max(0, Math.round((180 - st.dur) / 5));
  const durPhrase = () => DUR_PHRASE[st.dur] || 'this hour';
  const bands = () => X.BANDS.map((b, i) => ({ min: b.min, max: X.BANDS[i + 1]?.min ?? 100, fill: b.fill, label: X.bandLabel(b) }));
  const activeGrids = () => st.r ? durationGrids(st.r.hourly, st.r.slots15, st.dur).grids : [];

  function syncHistToggle() {
    const showRow = !!st.histOpen;
    document.body.classList.toggle('nowcast-hist-open', showRow);
    const hb = $('nowHistBtn');
    if (hb) {
      hb.setAttribute('aria-expanded', String(showRow));
      hb.textContent = showRow ? 'Hide start' : 'History';
    }
  }

  // ---- drawn once: the Nowcast comes in several passes (late satellite pictures, soundings), so nothing is shown until the worker says it is ready. A circle in the middle of the map shows how far it is.
  // A map that is already up for this place and time (live, every 5 minutes) stays until the new one is complete.
  const RING = 2 * Math.PI * 26;
  function prep(p, text) {
    const el = $('ncPrep'); if (!el) return; st.prog = Math.max(st.prog || 0, p || 0); const pct = Math.round(100 * st.prog);
    el.querySelector('.ncp-arc').style.strokeDashoffset = String(RING * (1 - st.prog)); el.querySelector('.ncp-pct').textContent = `${pct}%`; el.setAttribute('aria-valuenow', String(pct));
    if (text) el.querySelector('.ncp-step').textContent = text;
  }
  const stepText = (p) => p < .3 ? 'Reading radar and lightning' : p < .62 ? 'Reading satellite pictures' : p < .87 ? 'Following the clouds' : 'Working out the storms';
  function prepShow() {
    clearTimeout(st.prepT); st.prog = 0; const quiet = st.r && st.live && st.r.live && st.r.region === S.region; if (quiet) return prepHide();
    prep(.03, stepText(0)); $('ncpTitle').textContent = st.live ? 'Preparing the Nowcast' : `Preparing the Nowcast for ${fmt(st.t)}`; st.prepT = setTimeout(() => { if (S.nowcast && st.loading) $('ncPrep')?.classList.remove('hidden'); }, 350);
  }
  function prepHide() { clearTimeout(st.prepT); $('ncPrep')?.classList.add('hidden'); }
  function commit() {
    const m = st.pend; if (!m) return; clearTimeout(st.holdT); st.pend = null; st.drawn = st.id; st.r = m; prep(1);
    if (st.live) st.t = m.T;
    X.syncVerify?.(); dock(); shape();
  }

  // the parts that come on their own, put with the map they belong to
  function part(R, m) {
    if ('ens' in m) R.ens = m.ens;
    if ('flash' in m) { R.flash = m.flash; if (R.meta?.sat) R.meta.sat.liTimes = m.flashTimes || []; }
    if ('watch' in m) { R.watch = m.watch; R.watchAt = m.watchAt; }
    if ('severe' in m) { R.severe = m.severe; if (R.meta?.soundings) { R.meta.soundings.air = m.air ?? 0; R.meta.soundings.asked = m.asked ?? 0; } }
  }
  function redo(r, m) { r.hourly = m.hourly; r.slots15 = m.slots15; if (r.meta) r.meta.early = m.early; if (m.agree) { r.agree = m.agree; for (const g of r.growing || []) g.agree = m.agree.some(q => Math.abs(q[0] - g.la) < .02 && Math.abs(q[1] - g.lo) < .03); } }
  function whole(old, m) { if (old) for (const k of ['flash', 'watch', 'watchAt', 'severe']) if (old[k] !== undefined && m[k] === undefined) m[k] = old[k]; return m; }
  // While another HOCO view is open the last Nowcast is kept (left), so that coming back to the same time and place does not work it all out again; one that was still being made goes on here, unseen.
  const OLD = 1800;   // a live one from longer ago is made anew
  function unseen(m) {
    const L = left, done = L.drawn === L.id ? L.r : null, R = L.pend || done;
    if ('prog' in m) { L.prog = Math.max(L.prog || 0, m.prog); return; }
    if (m.error || m.ready) { if (L.pend) { L.r = L.pend; L.pend = null; L.drawn = L.id; if (L.live) L.t = L.r.T; } L.busy = false; if (!L.r || L.drawn !== L.id) left = null; return; }
    if (m.base || m.step || m.sharp) return;
    if ('ens' in m || 'flash' in m || 'watch' in m || 'severe' in m) { if (R) part(R, m); return; }
    if (done && !L.pend) return;
    if (m.redo) { if (L.pend) redo(L.pend, m); return; }
    L.pend = whole(L.pend, m);
  }
  function kept() { const L = left; if (!L || L.region !== S.region || (L.live && now() - (L.r?.T ?? L.since) > OLD)) return left = null; return { live: L.live, t: L.t, day: L.day, hourcast: L.base?.id || (L.pend || L.r)?.meta?.hourcast?.id || null }; }

  function start() {
    if (worker) return;
    worker = new Worker('nowcast-worker.js?v=126', { type: 'module' });
    worker.onerror = () => { left = null; st.loading = false; prepHide(); $('summary').classList.remove('nc-loading'); status('This browser is too old for the Nowcast. Try updating it.', true); };
    worker.onmessage = ({ data: m }) => {
      if (left && !S.nowcast && m.id === left.id) return unseen(m);
      if (!S.nowcast || m.id !== st.id) return;
      if (m.base) return;
      if ('ens' in m) { const r = st.pend || (st.drawn === st.id ? st.r : null); if (r) part(r, m); if (r && r === st.r) X.extras().onEns?.(m.ens); return; }   // the 19 other versions, for the ensemble view
      if ('prog' in m) { if (st.drawn !== st.id) prep(m.prog, stepText(Math.max(st.prog || 0, m.prog))); return; }
      if (m.ready) return commit();
      if (m.step) { if (!st.r) status(m.step); return; }
      if (m.error) { if (st.pend) return commit(); st.loading = false; prepHide(); $('summary').classList.remove('nc-loading'); status(m.error, true); $('sumPeak').textContent = '–'; $('sumWhere').textContent = 'No Nowcast for this time'; return; }
      const R = st.pend || (st.drawn === st.id ? st.r : null), up = !!R && !st.pend;   // not drawn yet: keep it with the map that is waiting
      if ('flash' in m) { if (R) part(R, m); if (up) { info(); extrasDraw(); } return; }
      if ('watch' in m) { if (R) part(R, m); if (up) { info(); extrasDraw(); } return; }
      if ('severe' in m) { if (R) part(R, m); if (up) { info(); extrasDraw(); } return; }
      if (m.sharp) return;
      if (st.drawn === st.id) return;   // already drawn: the next update brings anything that came too late
      if (m.redo) { if (st.pend) redo(st.pend, m); return; }
      const old = st.pend; st.pend = whole(old, m);
      prep(.93, stepText(.93)); if (!old) st.holdT = setTimeout(commit, 25000);
    };
  }

  async function ask(region) {
    const reqId = st.id, targetT = st.live ? Math.floor(now() / 300) * 300 : st.t;
    let resolved = null;
    if (!st.base && X.resolveForecastInputs) {
      resolved = await Promise.race([
        X.resolveForecastInputs(region, targetT).catch(() => null),
        new Promise(r => setTimeout(() => r(null), 5000)),
      ]);
    }
    if (reqId !== st.id || !S.nowcast) return;
    asked = reqId; worker?.postMessage({
      id: reqId, slot: 'a', region,
      t: st.live ? null : st.t,
      fine: false, severe: true,
      base: st.base || resolved?.hcBase || null,
      dayFallback: resolved?.dayFallback || null,
      run: st.run,
    });
  }
  function status(text, bad) { $('timingStatus').textContent = text || ''; $('nowPeriods').classList.toggle('loading', !!text && !bad); X.measureDock(); }

  // When to make the next live forecast. Radar pictures (every 5 minutes) are complete 6.5 minutes after their time, satellite pictures (every 10) 6 to 8.5 minutes after theirs. So in every 10 minutes there are two good moments:
  // at 1:50, just after the radar picture of 5, and at 8:40, just after the satellite pictures and the radar picture of 0. Before, it was at about 2 and 7 minutes, and 7 was often too early for the satellite.
  const RUNS = [110, 520], nextRun = () => { const n = now() + 60, b = Math.floor(n / 600) * 600; return [...RUNS, ...RUNS.map(r => r + 600)].map(r => b + r).find(t => t >= n); };
  function load(wait = 0) {
    clearTimeout(st.timer); clearTimeout(st.holdT); st.pend = null; stop(); st.id = ++seq; st.loading = true; prepShow();
    $('summary').classList.add('nc-loading');
    dock(); address(); notice(); syncHistToggle(); refreshBaseChoices();
    $('nowPeriods').classList.add('loading');
    st.timer = setTimeout(() => { start(); status(st.r ? 'Updating…' : 'Loading lightning…'); ask(S.region); }, wait);
    st.next = nextRun(); ticking();
  }
  function ticking() {
    clearInterval(st.tick);
    if (st.live) st.tick = setInterval(() => { if (S.nowcast && st.live && !document.hidden && !st.play && now() >= st.next) load(); }, 10000);
  }

  function address() {
    const u = new URL(location.href); u.search = '';
    u.searchParams.set('view', 'nowcast');
    u.searchParams.set('region', S.region);
    if (st.dur !== 60) u.searchParams.set('dur', String(st.dur));
    if (!st.live) {
      u.searchParams.set('t', ukLocal(st.t * 1000));
      if (st.run) u.searchParams.set('run', st.run);
    }
    history.replaceState(null, '', u);
  }

  function notice() { X.setNotice(st.live ? null : `Archive · ${fmt(st.t, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}`, 'Back to live', 'arch'); }

  // ---- link a manually-run or saved Hourcast run for the active day
  async function refreshBaseChoices() {
    const activeDay = st.day || today();
    const key = `${S.region}|${activeDay}`;
    if (key === st.baseKey || !X.listHourcasts) { renderBaseSelect(); return; }
    st.baseKey = key;
    try {
      const list = await X.listHourcasts(S.region, activeDay);
      if (st.baseKey !== key) return;
      st.baseChoices = list || [];
      if (st.base?.id && st.baseChoices.some(r => r.id === st.base.id)) st.baseId = st.base.id;
      else if (!st.base) st.baseId = 'auto';
    } catch {
      st.baseChoices = [];
    }
    renderBaseSelect();
  }

  function renderBaseSelect() {
    const box = $('nowBaseBox'), sel = $('nowBaseSel');
    if (!box || !sel) return;
    if (!st.baseChoices.length && !st.base) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    const opts = ['<option value="auto">Auto (best available)</option>'];
    const seen = new Set();
    if (st.base?.id && !st.baseChoices.some(r => r.id === st.base.id)) {
      seen.add(st.base.id);
      opts.push(`<option value="${esc(st.base.id)}" selected>${esc(st.base.manual ? 'Manual Hourcast' : 'Linked Hourcast')}${st.base.issued ? ` · ${fmt(st.base.issued)}` : ''}</option>`);
    }
    for (const r of st.baseChoices) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      const issuedMs = r.createdAt?.toMillis?.() || (r.createdAt ? new Date(r.createdAt).getTime() : 0);
      const timeStr = issuedMs ? fmt(issuedMs / 1000) : '–';
      const mine = r.type === 'manual';
      const lbl = `${mine ? 'Manual Hourcast' : 'Auto Hourcast'} · ${timeStr}${mine ? ' (yours)' : ''}`;
      opts.push(`<option value="${esc(r.id)}"${st.baseId === r.id ? ' selected' : ''}>${esc(lbl)}</option>`);
    }
    sel.innerHTML = opts.join('');
    sel.value = st.baseId;
  }

  // ---- the bottom bar: compact Live/History toggle + collapsible Start time + Forecast slider with Duration droplist
  const from = () => st.r.T + st.step * 300;
  function dock() {
    const mx = maxStep();
    if (st.step > mx) st.step = mx;
    const sl = $('nowStart'), n = st.live ? lastSlot() + 1 : st.day === today() ? lastSlot() + 1 : slots() - 1, v = st.live ? n : Math.round((st.t - dayStart()) / STEP);
    sl.max = Math.max(1, n); sl.value = v; sl.style.setProperty('--pct', Math.min(100, v / Math.max(1, n) * 100) + '%');
    sl.setAttribute('aria-valuetext', st.live ? 'Live' : fmt(st.t));
    $('nowLive').setAttribute('aria-selected', st.live);
    const liveStr = st.live && !st.r ? 'Live' : fmt(st.live ? st.r.T : st.t);
    $('nowTime').textContent = liveStr;
    $('nowNote').textContent = st.live ? 'Live' : 'Start time';
    $('nowNote').className = st.live ? '' : 'old';
    const compactLbl = $('nowLiveState');
    if (compactLbl) compactLbl.textContent = st.live ? `Live · ${liveStr}` : `Start · ${liveStr}`;
    $('nowEarlier').disabled = !st.live && v <= 0 && st.day <= '2025-09-01';
    $('nowLater').disabled = st.live;
    $('dateLabel').textContent = st.day && st.day !== today() ? fmt(dayStart() + 43200, { weekday: 'short', day: 'numeric', month: 'short' }) : 'Today';
    $('dateBtn').classList.toggle('arch', !st.live);

    const h = $('nowSlider');
    h.max = mx;
    h.value = st.step;
    h.disabled = mx === 0;
    h.style.setProperty('--pct', mx > 0 ? st.step / mx * 100 + '%' : '100%');
    $('nowPrev').disabled = st.step <= 0 || mx === 0;
    $('nowNext').disabled = st.step >= mx || mx === 0;
    $('nowPlay').disabled = mx === 0;
    const durSel = $('nowDur');
    if (durSel && +durSel.value !== st.dur) durSel.value = String(st.dur);
    const spBtn = $('nowSpeed');
    if (spBtn) spBtn.textContent = `${st.speed}×`;

    const a = st.r && st.r.T === st.t ? from() : (st.t || Math.floor(now() / 300) * 300) + st.step * 300;
    const b = a + st.dur * 60;
    $('nowPreview').innerHTML = `${fmt(a)}–${fmt(b)}<span class="tz"> ${tzName(a)}</span>`;
    h.setAttribute('aria-valuetext', `${fmt(a)} to ${fmt(b)} ${tzName(a)} (${DUR_LABEL[st.dur]})`);
    syncHistToggle();
    X.measureDock();
  }

  const setStep = (n, still) => { st.step = Math.max(0, Math.min(maxStep(), n)); dock(); draw(still); };
  function setDuration(durMin) {
    const d = DURATIONS.includes(+durMin) ? +durMin : 60;
    if (d === st.dur) return;
    stop();
    st.dur = d;
    st.step = Math.min(st.step, maxStep());
    address();
    dock();
    if (st.r) shape();
  }
  function setStart(v) {
    const n = +$('nowStart').max;
    if ((st.day || today()) === today() && v >= n) return live();
    const t = dayStart() + v * STEP;
    if (v < 0 || v > n) st.day = ukLocal(t * 1000).slice(0, 10);
    st.day ||= today(); st.live = false; st.t = Math.min(t, now() - 300); load(380);
  }
  function live() { st.live = true; st.histOpen = false; st.day = null; st.t = 0; st.base = st.run = null; st.baseId = 'auto'; st.baseKey = ''; load(); }
  const nudge = (d) => { const v = st.live ? +$('nowStart').max : (st.t - dayStart()) / STEP; setStart(d < 0 ? Math.ceil(v) - 1 : Math.floor(v) + 1); };
  function stop() {
    st.playTok++;
    clearTimeout(st.play); st.play = null;
    const btn = $('nowPlay');
    if (btn) { btn.setAttribute('aria-pressed', 'false'); btn.setAttribute('aria-label', 'Play the next 3 hours'); }
  }
  function prefetchAhead(fromStep, by, mx) {
    if (!st.r || st.r.live || !X.extras().obsRadarOn?.()) return;
    const times = [], limitMs = Date.now() - 60000;
    let s = fromStep;
    for (let i = 0; i < 3; i++) {
      s = s >= mx ? 0 : Math.min(mx, Math.floor(s / by) * by + by);
      const endMs = (st.r.T + s * 300 + st.dur * 60) * 1000;
      if (endMs < limitMs) times.push(endMs);
    }
    if (times.length) X.extras().prefetchRadar?.(times);
  }
  function play() {
    if (st.play) { stop(); draw(); return; }
    if (!st.r || maxStep() === 0) return;
    const btn = $('nowPlay');
    btn.setAttribute('aria-pressed', 'true');
    btn.setAttribute('aria-label', 'Pause playback');
    const by = smooth ? 1 : 3, mx = maxStep();
    const tok = ++st.playTok;
    prefetchAhead(st.step, by, mx);
    const tick = async () => {
      if (tok !== st.playTok || !S.nowcast || !st.r) return;
      const t0 = performance.now();
      st.step = st.step >= mx ? 0 : Math.min(mx, Math.floor(st.step / by) * by + by);
      dock();
      draw(true);
      const syncObsNow = !st.r.live && !!X.extras().obsActive?.();
      if (syncObsNow) {
        prefetchAhead(st.step, by, mx);
        await Promise.race([obs(true), new Promise(r => setTimeout(r, 2500))]);
        if (tok !== st.playTok || !S.nowcast) return;
      }
      const baseDelay = Math.round((smooth ? 260 : 800) / st.speed);
      const elapsed = performance.now() - t0;
      const minDwell = syncObsNow ? Math.max(90, Math.round(140 / st.speed)) : 40;
      st.play = setTimeout(tick, Math.max(minDwell, baseDelay - elapsed));
    };
    st.play = setTimeout(tick, 0);
  }
  function cycleSpeed() {
    const i = SPEEDS.indexOf(st.speed);
    st.speed = SPEEDS[(i + 1) % SPEEDS.length];
    dock();
    if (st.play) { stop(); play(); }
  }

  // ---- the map and the card
  function ensureShapes() {
    if (shapes) return;
    shapes = new Worker('nowcast-geo.js?v=6', { type: 'module' });
    shapes.onmessage = ({ data: m }) => {
      if (m.gen !== gen || !S.nowcast) return;
      if (st.fresh) { st.geo = new Map(); st.geoDur = m.dur || st.dur; st.fresh = false; }
      st.geo.set(m.step, m.geo);
      const wKey = `${m.gen}:${m.step}`;
      if (waiters.has(wKey)) { waiters.get(wKey)(m.geo); waiters.delete(wKey); }
      if (m.step === st.step && (m.dur || st.dur) === st.dur) draw(!!st.play);
    };
  }
  function shape(extraSteps = []) {
    ensureShapes();
    const mx = maxStep();
    const grids = activeGrids();
    const pick = { dim: st.r.dim, box: st.r.box, grids };
    const qtr = [];
    for (let s = 0; s <= mx; s += 3) qtr.push(s);
    if (qtr.at(-1) !== mx) qtr.push(mx);
    const fine = Array.from({ length: mx + 1 }, (_, i) => i);   // every 5 minutes, after the quarter hours
    const all = [...new Set([st.step, ...extraSteps, ...qtr, ...fine])].filter(s => s >= 0 && s <= mx);
    st.fresh = true;
    waiters.clear();
    shapes.postMessage({ gen: ++gen, a: pick, b: null, dur: st.dur, bands: bands(), round: 8, steps: all });
  }

  function draw(quick) {
    const r = st.r, g = st.geo?.get(st.step);
    if (!r || !g || st.fresh || !S.nowcast) return;
    const a = from(), b = a + st.dur * 60;
    S.current = null; X.setGeo(g);
    $('summary').classList.remove('hidden');
    $('summary').classList.add('has-timed-map');
    X.renderSummaryPeak(g);
    $('sumKicker').textContent = (r.live ? `Nowcast · live ${fmt(r.T)}` : `${st.day && st.day !== today() ? fmt(r.T, { day: 'numeric', month: 'short' }) + ' · ' : ''}from ${fmt(r.T)}`);
    $('sumTitle').textContent = `Lightning in the next ${DUR_LABEL[st.dur]}, ${S.region}`;
    $('sumValid').textContent = `${fmt(a, { weekday: 'short' })} ${fmt(a)} – ${fmt(b)} ${tzName(a)}`;
    $('sumIssued').textContent = `${fmt(r.T, { weekday: 'short', day: 'numeric', month: 'short' })}, ${fmt(r.T)}`;
    if (!quick) { info(); obs(); }
    extrasDraw(quick);
    if (r.T === st.t && st.drawn === st.id) {
      st.loading = false; prepHide();
      $('summary').classList.remove('nc-loading');
      $('nowPeriods').classList.remove('loading');
      if ($('timingStatus').textContent) status('');
    }
  }

  function info() {
    const r = st.r; if (!r) return;
    const i = Math.round(st.step / 3), n = r.strikes.filter(s => s[2] < r.T).length;
    const dir = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(r.dir / 45) % 8];
    const L = [];
    // Single non-contradicting sentence combining recent persistence check and local trust vs Hourcast
    let biasNote = '';
    if (r.src === 'Hourcast' || r.src === 'Manual Hourcast') {
      const ch = n ? (r.check || 0) : 0, tr = r.trust ?? 1;
      if (ch > 0.15 && tr > 1.08) biasNote = ' Storms are both busier and lasting longer than expected, so chances are raised.';
      else if (ch < -0.15 && tr < 0.92) biasNote = ' Activity has been quieter and fading faster than expected, so chances are lowered.';
      else if (ch > 0.15 && tr < 0.92) biasNote = ' Fewer storms than expected overall, though active cells are holding up locally (adjusted per area).';
      else if (ch < -0.15 && tr > 1.08) biasNote = ' More widespread than expected over the last 2 hours, though recent cells are easing (adjusted per area).';
      else if (ch > 0.15) biasNote = ' Active storms are holding up better than expected half an hour ago, so chances are raised.';
      else if (ch < -0.15) biasNote = ' Active storms are fading faster than expected half an hour ago, so chances are lowered.';
      else if (Math.abs(tr - 1) > 0.08) biasNote = ` Adjusted locally against the last 2 hours (overall ${tr > 1 ? 'busier' : 'quieter'} than expected).`;
    }
    L.push(`<b>At ${fmt(r.T)}:</b> ${n.toLocaleString('en-GB')} strike${n === 1 ? '' : 's'} in the last 15 minutes${r.speed > 4 ? `, ${n ? 'storms' : 'showers'} moving ${dir} at about ${Math.round(r.speed / 5) * 5} km/h` : ''}.${biasNote}`);
    if (r.meta?.feedGap) L.push(`<b>Lightning feed problem:</b> no strikes have come in for about ${r.meta.feedGap} minutes, but radar still shows strong storms. The last storms seen are carried along their track, so treat this one with care.`);
    if (r.meta?.radarHung > 0) L.push(`<b>Radar feed problem:</b> the last real radar picture is from ${fmt(r.meta.radarHung)}. Since then the same one keeps coming. The Nowcast moves it on itself, so treat the rain with more care than usual.`); else if (r.meta?.radarHung < 0) L.push('<b>Radar feed problem:</b> the same picture has been coming for more than 2 hours, so this forecast does without radar.');
    if (r.meta?.late) L.push(`<b>Running late:</b> the newest lightning data is ${r.meta.late} minutes old.`);
    L.push(`<b>Starts from:</b> ${esc(r.src)}, ${esc(r.note)}.${r.radarT ? '' : ' No radar for this time, so new showers cannot be spotted.'}${st.dur < 60 ? ` Showing <b>${DUR_LABEL[st.dur]}</b> slots calibrated to the hourly outlook.` : ''}${i > 4 ? ' This far ahead is less certain.' : ''}`);
    if (r.align) L.push(`<b>Storm alignment:</b> Active storms are about ${r.align.km} km ${esc(r.align.dir)} of Hourcast — shifted Hourcast ${esc(r.align.dir)} to match live observations.`);
    if (r.meta?.early?.cells > 8) L.push(`<b>New storms:</b> radar shows growing showers with no lightning yet, so chances are raised there, most of all where Hourcast also expects storms${r.meta.early.unstable > r.meta.early.cells * .3 ? ', more so because satellites measured unstable air nearby' : ''}.`);
    if (r.meta?.early?.spreading > 60) L.push(`<b>Showers spreading:</b> showers are becoming more widespread or heavier where Hourcast expects storms, a sign the forecast is starting to come true.`);
    { const W1 = (r.watch || []).filter(a => a.tier !== 2), W2 = (r.watch || []).filter(a => a.tier === 2), near = (q) => [...new Set(q.slice(0, 3).map(a => X.nearestPlace(a.la, a.lo)))].map(esc).join(', ');
      const GR = r.growing || []; if (GR.length) L.push(`<b>Growing showers:</b> ${GR.length === 1 ? 'one shower' : GR.length + ' showers'} without lightning ${GR.length === 1 ? 'looks' : 'look'} able to become ${GR.length === 1 ? 'a storm' : 'storms'}, near ${near(GR)}. About 6 in 10 like this get lightning within 3 hours.`);
      const BC = r.building || []; if (BC.length) L.push(`<b>Building clouds:</b> satellite shows ${BC.length === 1 ? 'a cloud' : BC.length + ' clouds'} growing fast near ${near(BC)}, with little on radar yet. More than 1 in 3 like this get lightning within 3 hours, so the map is raised along ${BC.length === 1 ? 'its path' : 'their paths'}.`);
      if (r.agree?.length) L.push(`<b>Several signs agree</b> near ${near(r.agree.map(q => ({ la: q[0], lo: q[1] })))}: a growing shower, cloud building close by and Hourcast. On past days nearly half of places like this had lightning in the second hour, and as many in the third, so the chance is raised a little there.`);
      if (W1.length) L.push(`<b>Storms may start:</b> no storm on radar yet near ${near(W1)}, but the signs line up: unstable air, cloud building and Hourcast in favour${W1.some(a => a.near) ? ', with storms already in the wider area' : ''}. On past days about 6 in 10 of these areas got lightning within 3 hours.`); }
    if (r.init?.note) L.push(`<b>${r.init.unavailable ? 'Soundings' : 'Initiation check'}:</b> ${esc(r.init.note)}`);
    if (st.dur === 60) {
      const H = r.hitHour?.[i], P = r.hourly?.[i];
      if (H && P) {
        let o = 0, h = 0, f = 0, g = 0;
        for (let k = 0; k < H.length; k++) { const p = P[k] >= 50; if (H[k]) { o++; if (p) h++; } if (p) { f++; if (H[k]) g++; } }
        L.push(o ? `<b>How it did:</b> ${Math.round(100 * h / o)}% of the places that got lightning were in the 20%+ area.${f ? ` Lightning came within 20 km of ${Math.round(100 * g / f)}% of that area.` : ''}` : '<b>How it did:</b> no lightning in this hour.');
      }
    } else if (!r.live && r.hitHour?.length) {
      L.push(`<b>How it did:</b> switch frame duration to 1 hour for verification stats.`);
    }

    // Data provenance summary for this exact Nowcast run
    const m = r.meta;
    let prov = '';
    if (m) {
      const rf = m.radarFrames || [], rfTxt = rf.length ? rf.map(ms => fmt(ms / 1000)).join(', ') : 'None loaded';
      const satT = m.sat?.liTimes, satTxt = satT == null ? 'Checking…' : satT.length ? satT.map(ms => fmt(ms / 1000)).join(', ') : 'None for this time';
      const snd = m.soundings, sndTxt = snd?.asked == null ? (r.radarT ? 'Checking…' : 'Skipped (no radar)') : `${snd.air} of ${snd.asked} active storm cells`;
      const hcTxt = `${esc(m.hourcast?.src || r.src)}${m.hourcast?.issued ? ` · issued ${fmt(m.hourcast.issued)}` : ''}${m.hourcast?.windows ? ` (${m.hourcast.windows} windows)` : ''}${m.hourcast?.id ? ` · <code>${esc(m.hourcast.id)}</code>` : ''}${m.hourcast?.dayMapNote ? ` · ${esc(m.hourcast.dayMapNote)}` : ''}`;
      const sumParts = [`${rf.length} radar`, `${m.strikesCount15m} strikes`, esc(m.hourcast?.src || r.src)];
      if (satT?.length) sumParts.push(`${satT.length} sat`);
      if (m.second) sumParts.push(`Met Office ${fmt(m.second.run)} run`);
      if (m.initiation?.unavailable) sumParts.push('soundings unavailable');
      else if (m.initiation?.got > 0) sumParts.push(`${m.initiation.got} init sounding${m.initiation.got === 1 ? '' : 's'}`);
      const alignRow = m.align ? `<dt>Phase alignment</dt><dd>Shifted Hourcast ~${m.align.km} km ${esc(m.align.dir)} (${m.align.conf}% match to live storms)</dd>` : '';
      const earlyRow = m.early ? `<dt>New storms</dt><dd>${m.early.cells > 8 ? 'Growing showers found on radar' : 'No growing showers without lightning'} · satellite instability ${m.early.li ? 'used (© EUMETSAT)' : 'not available'}</dd>` : '';
      const secondRow = m.second ? `<dt>${S.region === 'Scotland' && !m.learned ? 'Hour 3' : 'Hours 2 and 3'}</dt><dd>Also from the ${fmt(m.second.run)} run of the Met Office’s weather model, ${Math.round((r.T - m.second.run) / 360) / 10} hours old at the start of this Nowcast. Contains Met Office data, © British Crown copyright, the Met Office, licensed under <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.en" target="_blank" rel="noopener">CC BY-SA 4.0</a>, adapted by HOCO. The chance maps are shared under the same licence.</dd>` : '';
      const learnedRow = m.learned ? '<dt>Past storms</dt><dd>The chances were also corrected by what clouds, rain and strikes looked like before lightning on past days in 2025 and 2026. Its rain pictures contain Met Office data, © British Crown copyright, the Met Office, licensed under <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.en" target="_blank" rel="noopener">CC BY-SA 4.0</a>, adapted by HOCO.</dd>' : '';
      const initRow = m.initiation
        ? (m.initiation.unavailable
          ? `<dt>Initiation sounding</dt><dd>Soundings unavailable${m.initiation.status === 'daily_limit' ? ' (daily limit)' : ''} · neutral atmosphere</dd>`
          : `<dt>Initiation sounding</dt><dd>${m.initiation.got}/${m.initiation.checked + m.initiation.coresChecked + (m.initiation.stormChecked || 0)} points (σ ${m.initiation.sigmaKm} km${m.initiation.pThresh ? `, ≥${m.initiation.pThresh}%` : ''}) · potential ${m.initiation.initNow}%→${m.initiation.initPeak}% · CAPE ${m.initiation.capeMax} J/kg${m.initiation.cinNow != null ? ` · CIN ${m.initiation.cinNow}${m.initiation.cinMin3h != null && m.initiation.cinMin3h !== m.initiation.cinNow ? `→${m.initiation.cinMin3h}` : ''} J/kg` : ''}${m.initiation.liMin != null ? ` · LI ${m.initiation.liMin}` : ''} · lapse ${m.initiation.lapse} (Γm ${m.initiation.gammaM}) °C/km · LCL ${m.initiation.lclMin} m · T−Td ${m.initiation.spread}°C${m.initiation.maintMax != null ? ` · shear ${m.initiation.shearMax} m/s · longevity ${m.initiation.maintMax}%` : ''}</dd>`)
        : '';
      prov = `<details class="nc-data">
        <summary>Data used · ${sumParts.join(' · ')}</summary>
        <dl>
          <dt>Radar (${rf.length}/${m.radarExpected ?? 6})</dt><dd>${rfTxt}${m.lag ? ` · ${m.lag} min lag` : ''}</dd>
          <dt>Lightning</dt><dd>${fmt(m.strikesWindow[0])}–${fmt(m.strikesWindow[1])} (${m.strikesCount15m.toLocaleString('en-GB')} live) · bias check ${fmt(m.strikesTrustWindow[0])}–${fmt(m.strikesTrustWindow[1])} · ${esc(m.strikesSource)}</dd>
          <dt>Satellite (MTG)</dt><dd>${satTxt} <small>(display overlay)</small></dd>
          <dt>Base forecast</dt><dd>${hcTxt}</dd>
          ${alignRow}
          ${earlyRow}${secondRow}${learnedRow}${initRow}
          <dt>Soundings</dt><dd>${sndTxt} · Open-Meteo</dd>
        </dl>
      </details>`;
    }
    $('nowInfo').innerHTML = L.map(x => `<p>${x}</p>`).join('') + '<p><a href="nowcast-guide.html">How the Nowcast works</a></p>' + prov;
  }

  // the radar and lightning bar: on archive runs match the exact active frame window (e.g. 14:00–14:15) so radar sits at the end (14:15) and lightning covers that exact span; otherwise the hour before now
  function obs(playing = false) {
    const r = st.r;
    if (!r) return Promise.resolve();
    const a = from(), durSec = st.dur * 60, past = !r.live && a + Math.min(300, durSec) < now(), s = past ? a : r.T - 3600, e = past ? a + durSec : r.T, k = `nowcast-${s}-${e}`;
    if (k === last && (playing || !lastPlaying)) return Promise.resolve();
    last = k; lastPlaying = !!playing;
    const at = (t) => ({ toDate: () => new Date(t * 1000), toMillis: () => t * 1000 });
    const run = {
      id: k, type: 'nowcast', region: S.region,
      validFrom: at(s), validTo: at(e), createdAt: at(r.T),
      poolFrom: past ? r.T * 1000 : (r.T - 3600) * 1000,
      poolTo: past ? (r.T + 10800) * 1000 : r.T * 1000,
    };
    const ex = X.extras();
    return ex.syncNowcastObs ? ex.syncNowcastObs(run, { playing }) : (ex.onShownOutlook(run), Promise.resolve());
  }

  function layers() {
    const map = X.map();
    if (!map.isStyleLoaded() && !map.getSource('hoco')) return false;
    if (!map.getSource('nc-trk')) {
      const under = map.getLayer('strikes') ? 'strikes' : undefined;
      map.addSource('nc-trk', { type: 'geojson', data: FC() });
      map.addSource('nc-flash', { type: 'geojson', data: FC() });
      map.addSource('nc-watch', { type: 'geojson', data: FC() });
      map.addLayer({ id: 'nc-watch-fill', type: 'fill', source: 'nc-watch', paint: { 'fill-color': ['case', ['==', ['get', 't'], 2], '#8a94a6', '#0a84ff'], 'fill-opacity': 0.08 } }, under);
      map.addLayer({ id: 'nc-watch', type: 'line', source: 'nc-watch', paint: { 'line-color': ['case', ['==', ['get', 't'], 2], '#6b7688', '#0a6fe0'], 'line-width': ['case', ['==', ['get', 't'], 2], 1.5, 2], 'line-dasharray': [2.2, 1.6] } }, under);
      map.addLayer({ id: 'nc-flash', type: 'circle', source: 'nc-flash', paint: { 'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 5, 2.2, 10, 70], 'circle-color': '#c04df0', 'circle-blur': 0.8, 'circle-opacity': 0.35 } }, under);
      map.addLayer({ id: 'nc-trk-case', type: 'line', source: 'nc-trk', layout: { 'line-cap': 'round' }, paint: { 'line-color': X.dark() ? '#10192a' : '#fff', 'line-width': 5, 'line-opacity': .85 } }, under);
      map.addLayer({ id: 'nc-trk', type: 'line', source: 'nc-trk', paint: { 'line-color': X.dark() ? '#fff' : '#1a2a44', 'line-width': 2.2, 'line-dasharray': [2, 1.2] } }, under);
    } else if (map.getLayer('nc-trk')) {
      map.setPaintProperty('nc-trk', 'line-color', X.dark() ? '#fff' : '#1a2a44'); map.setPaintProperty('nc-trk-case', 'line-color', X.dark() ? '#10192a' : '#fff');
    }
    return true;
  }

  function hazardHtml(f, ks) {
    return `${ks.map(k => `<div class="sp-head"><span class="nc-pop-dot nc-sv-${k}"></span><b>${NAME[k]}</b></div><ul class="nc-why">${f.h[k].why.map(w => `<li>${w[0].toUpperCase() + w.slice(1)}</li>`).join('')}</ul>`).join('')}<div class="nc-foot">Moving at about ${Math.round(f.sp / 5) * 5} km/h.${f.rate >= 1 ? ` ${Math.round(f.rate)} flashes a minute.` : ''} Experimental, not an official warning.</div>`;
  }

  // Where a flagged storm is at a step, and its next 45 minutes: carried from the time of the radar picture it was found in (older than the start time) with the same movement as the Radar Nowcast,
  // so the label stays on its storm and the track starts at the label.
  function hazardAt(f, minutes) {
    const F = st.r.flow, lag = F ? (st.r.T - F.t) / 60 : st.r.meta?.lag || 0, all = minutes + lag, yS = (my(st.r.box[1]) - my(st.r.box[3])) / st.r.dim[1];
    if (!F) return [f.lo + f.v[0] * all / 15, latOf(my(f.la) - f.v[1] * all / 15 * yS * 2)];
    let x = (f.lo - F.W) / F.dlon - .5, y = (F.yN - my(f.la)) / F.step - .5; const n = Math.max(1, Math.ceil(all / 5)), d = all / 15 / n; for (let q = 0; q < n; q++) { const k = Math.max(0, Math.min(F.nr - 1, Math.round(y))) * F.nc + Math.max(0, Math.min(F.nc - 1, Math.round(x))); x += F.u[k] * d; y += F.v[k] * d; }
    return [F.W + (x + .5) * F.dlon, latOf(F.yN - (y + .5) * F.step)];
  }
  const hazardLngLat = (f) => hazardAt(f, st.step <= 9 ? st.step * 5 : 0);

  function openHazardPop(f, ks, lngLat, pop = null) {
    const map = X.map();
    const usePop = pop || new mapboxgl.Popup({ maxWidth: '290px', offset: 16, className: 'strikepop' }).setHTML(hazardHtml(f, ks));
    if (!pop) st.pops.push(usePop);
    closeAllPopups();
    usePop.setLngLat(lngLat).addTo(map);
    $('probe')?.classList.add('hidden');
    return usePop;
  }

  // Severe markers: display ALL co-occurring hazard symbols inside each marker, avoid global `.spin` animation collision,
  // open popups directly (instead of Marker.setPopup) so e.stopPropagation() prevents Mapbox double-popups without breaking clicks,
  // and make LHS hazard chips clickable buttons that pan to and open the hazard details.
  // Why the chance is raised at a place, for the card you get by pointing at the map: clouds and showers with no lightning yet whose path passes within 30 km, and lively fields of cumulus.
  // There are no symbols for these any more: they raise the map itself.
  function why(la, lo) {
    const r = st.r, out = []; if (!r) return ''; const kx = 111.2 * Math.cos(la * Math.PI / 180), u0 = st.step / 12, u1 = u0 + Math.min(1, st.dur / 60), far = (g) => { let d = 999; for (let u = u0; u <= u1 + .01; u += .25) d = Math.min(d, Math.hypot((la - g.la) * 111.2 + (g.vy || 0) * u, (lo - g.lo) * kx - (g.vx || 0) * u)); return d; }, first = (L, km) => (L || []).map(g => [far(g), g]).filter(q => q[0] < km).sort((a, b) => a[0] - b[0])[0]?.[1];
    const g = first(r.growing, 30), c = first(r.building, 30), cu = (() => { const F = r.alive; if (!F || !r.box) return 0; const [W, no, E, so] = r.box, my = (a) => Math.asinh(Math.tan(a * Math.PI / 180)), x = Math.floor((lo - W) / (E - W) * F.nc), y = Math.floor((my(no) - my(la)) / (my(no) - my(so)) * F.nr), i = Math.min(1, Math.floor(u0)), t = Math.min(1, u0 - i), k = y * F.nc + x; return x < 0 || y < 0 || x >= F.nc || y >= F.nr ? 0 : F.p[i][k] * (1 - t) + F.p[i + 1][k] * t; })(), air = (q) => q.li !== null && q.li <= -2 ? `, in ${q.li <= -5 ? 'very ' : ''}unstable air` : '';
    if (g) out.push(`a shower growing on radar${g.z30 >= 12 && g.z - g.z30 >= 5 ? ` (${g.z30} to ${g.z} dBZ in 30 min)` : ''}${air(g)}`);
    if (c) out.push(`a cloud building on satellite${c.was - c.top >= 3 ? `, top cooled from ${c.was} to ${c.top}°C in 20 min` : `, top about ${c.top}°C`}${g ? '' : air(c)}`);
    if (!g && !c && cu >= 12) out.push('a lively field of cumulus on satellite');
    const n = nearby(r, la, lo, st.step / 3), raised = out.length ? `Raised by ${out.join(' and ')}` : ''; return n >= .1 && st.dur === 60 ? `${raised}${raised ? '. ' : ''}<b>New storms nearby:</b> about ${Math.round(n * 20) * 5}% chance of lightning somewhere within 60 km in this hour` : raised;
  }
  // The map says how likely lightning is at one spot. Where a storm will start is hard to say, that one will start in the area much less so: the chance of lightning within 60 km, for places with none that near in the last hour.
  // From the highest and the mean chance within 40 km, set on 452 past starts on 180 days, checked on days left out: where it said 38% it came 35 times in 100, where it said 14%, 15 times.
  const NEARBY = [[.797, .894, .055], [1.353, .72, .309], [1.389, .685, .338]];
  function nearby(r, la, lo, i) {
    if (!r.meta?.learned || !r.lit || !r.hourly?.length || !r.box || !r.dim) return 0; const kx = 111.2 * Math.cos(la * Math.PI / 180); if ((r.lit || []).some(p => Math.hypot((p[0] - la) * 111.2, (p[1] - lo) * kx) <= 60)) return 0;
    const [nc, nr] = r.dim, [W, no, E, so] = r.box, my = (a) => Math.asinh(Math.tan(a * Math.PI / 180)), x0 = (lo - W) / (E - W) * nc, y0 = (my(no) - my(la)) / (my(no) - my(so)) * nr, km = (E - W) / nc * kx, R = 40 / km, a = Math.min(r.hourly.length - 1, Math.floor(i)), A = r.hourly[a], B = r.hourly[Math.min(r.hourly.length - 1, a + 1)], f = i - a; if (x0 < 0 || y0 < 0 || x0 >= nc || y0 >= nr) return 0;
    let top = 0, sum = 0, n = 0; for (let y = -Math.ceil(R); y <= R; y += 2) for (let x = -Math.ceil(R); x <= R; x += 2) { if (x * x + y * y > R * R) continue; n++; const c = Math.floor(x0 + x), q = Math.floor(y0 + y); if (c < 0 || q < 0 || c >= nc || q >= nr) continue; const v = (A[q * nc + c] * (1 - f) + B[q * nc + c] * f) / 250; sum += v; if (v > top) top = v; }
    const lg = (p) => { p = Math.min(.998, Math.max(5e-4, p)); return Math.log(p / (1 - p)); }, h = Math.min(2, i / 4), j = Math.floor(h), g = h - j, at = (w) => w[0] + w[1] * lg(top) + w[2] * lg(sum / n), z = at(NEARBY[j]) * (1 - g) + at(NEARBY[Math.min(2, j + 1)]) * g; return 1 / (1 + Math.exp(-z));
  }
  function extrasDraw(quick) {
    st.marks.forEach(m => m.remove()); st.marks = [];
    st.pops.forEach(p => p.remove()); st.pops = [];
    const map = X.map(), on = S.nowcast && st.r && layers();
    if (!on) return;
    const all = st.r.severe || [], show = st.severe && st.step <= 9 ? all : [], L = [];
    for (const f of show) {
      const ks = RANK.filter(k => f.h[k]);
      if (!ks.length) continue;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `nc-sv nc-sv-${ks[0]}${ks.length > 1 ? ' nc-sv-multi' : ''}`;
      el.setAttribute('aria-label', ks.map(k => NAME[k]).join(', '));
      el.innerHTML = ks.map(k => `<span class="nc-sv-chip nc-sv-${k}" title="${NAME[k]}"><svg viewBox="0 0 24 24">${ICON[k]}</svg></span>`).join('');
      el.style.zIndex = String(10 - RANK.indexOf(ks[0]));
      const pop = new mapboxgl.Popup({ maxWidth: '290px', offset: 16, className: 'strikepop' }).setHTML(hazardHtml(f, ks));
      st.pops.push(pop);
      const lngLat = hazardLngLat(f);
      const mk = new mapboxgl.Marker({ element: el }).setLngLat(lngLat).addTo(map); mk.ncHtml = hazardHtml(f, ks);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const wasOpen = pop.isOpen();
        closeAllPopups();
        if (!wasOpen) pop.setLngLat(mk.getLngLat()).addTo(map);
        $('probe')?.classList.add('hidden');
      });
      st.marks.push(mk);
      L.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [0, 15, 30, 45].map(m => hazardAt(f, st.step * 5 + m)) } });
    }
    map.getSource('nc-trk').setData(FC(L)); X.extras().onMarks?.();
    if (quick) return;
    map.getSource('nc-watch')?.setData(FC([]));
    map.getSource('nc-flash').setData(FC(st.flash ? (st.r.flash || []).map(p => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } })) : []));

    const box = $('sumHazards'), c = {};
    for (const f of all) for (const k in f.h) (c[k] ||= []).push(f);
    const ks = RANK.filter(k => c[k]);
    if (!ks.length) {
      box.innerHTML = '';
      box.classList.add('hidden');
    } else if (st.step <= 9) {
      box.innerHTML = ks.map(k => `<button type="button" class="sev-chip sev-chip-btn" data-hz="${k}" title="Show ${SHORT[k].toLowerCase()} details on map"><i class="nc-chip-dot nc-sv-${k}"></i>${SHORT[k]} possible near ${X.nearestPlace(c[k][0].la, c[k][0].lo)}${c[k].length > 1 ? ` +${c[k].length - 1}` : ''}</button>`).join('');
      box.classList.remove('hidden');
    } else {
      box.innerHTML = ks.map(k => `<button type="button" class="sev-chip sev-chip-btn sev-chip-past" data-hz="${k}" title="Severe storm flags track existing radar cores over the first 45 minutes — click to view run-start detail"><i class="nc-chip-dot nc-sv-${k}"></i>Run start (${fmt(st.r.T)}): ${SHORT[k]} (${c[k].length})</button>`).join('');
      box.classList.remove('hidden');
    }
    box.querySelectorAll('[data-hz]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const k = btn.dataset.hz, list = c[k] || [];
        if (!list.length) return;
        const idx = (st.hazCycle[k] || 0) % list.length;
        st.hazCycle[k] = (idx + 1) % list.length;
        const f = list[idx], fks = RANK.filter(x => f.h[x]), ll = hazardLngLat(f);
        map.easeTo({ center: ll, zoom: Math.max(map.getZoom(), 7.2), duration: 400 });
        openHazardPop(f, fks, ll);
      };
    });
    X.measureDock();
  }

  // ---- Export bridge: lets export.js render Nowcast PNGs, KML, and 3-hour animated GIFs/videos
  function exportRun() {
    if (!st.r) return null;
    const a = from(), b = a + st.dur * 60;
    const at = (s) => ({ toDate: () => new Date(s * 1000), toMillis: () => s * 1000 });
    return {
      id: `nowcast-${S.region}-${st.r.T}-${st.dur}m`,
      type: 'nowcast',
      region: S.region,
      validFrom: at(a),
      validTo: at(b),
      runStart: at(st.r.T),
      runEnd: at(st.r.T + 10800),
      createdAt: at(st.r.T),
      windowValidity: `${fmt(a, { weekday: 'short' })} ${fmt(a)} – ${fmt(b)} ${tzName(a)} (${DUR_LABEL[st.dur]})`,
      frameDurMin: st.dur,
      live: !!st.r.live,
      src: st.r.src,
      note: st.r.note,
      severe: st.r.severe || [],
      meta: st.r.meta || null,
      geo: st.geo?.get(st.step) || null,
      step: st.step,
    };
  }

  async function exportFrames(stepBy = 3, only = null) {   // only: the steps wanted, for one picture
    if (!st.r) return [];
    ensureShapes();
    const mx = maxStep(), steps = only ? [...only] : [];
    if (!only) { for (let s = 0; s <= mx; s += stepBy) steps.push(s); if (steps.at(-1) !== mx) steps.push(mx); }
    const missing = steps.filter(s => !st.geo.has(s) || st.geoDur !== st.dur);
    if (missing.length) {
      const want = missing.map(s => new Promise((res) => waiters.set(`${gen}:${s}`, res)));
      if (st.geoDur !== st.dur) st.fresh = true;
      shapes.postMessage({ gen, a: { dim: st.r.dim, box: st.r.box, grids: activeGrids() }, b: null, dur: st.dur, bands: bands(), round: 8, steps: missing });
      await Promise.race([Promise.all(want), new Promise(r => setTimeout(r, 8000))]);
    }
    return steps.map((step) => {
      const a = st.r.T + step * 300, b = a + st.dur * 60;
      const marks = st.severe && step <= 9 ? (st.r.severe || []).map(f => ({
        ks: RANK.filter(k => f.h[k]),
        lon: hazardAt(f, step * 5)[0],
        lat: hazardAt(f, step * 5)[1],
        ahead: f.ahead || [],
        la: f.la, lo: f.lo,
      })).filter(m => m.ks.length) : [];
      return { step, offsetMin: step * 5, a: a * 1000, b: b * 1000, geo: st.geo.get(step) || FC(), marks };
    });
  }

  // ---- wire controls
  $('nowSlider').oninput = (e) => { stop(); setStep(+e.target.value); };
  $('nowPlay').onclick = play;
  $('nowPrev').onclick = () => step(-1);
  $('nowNext').onclick = () => step(1);
  const step = (d) => { stop(); setStep(st.step + d); };
  $('nowStart').oninput = (e) => setStart(+e.target.value);
  $('nowEarlier').onclick = () => nudge(-1);
  $('nowLater').onclick = () => nudge(1);
  $('nowLive').onclick = () => { if (!st.live) live(); };
  $('nowKind') && ($('nowKind').onclick = (e) => { const k = e.target.closest('button')?.dataset.kind; if (!k) return; if (k === 'amount' && !st.r?.flow) return X.toast?.('The lightning density appears once the Nowcast has loaded.'); X.extras()?.onKind?.(k); });
  $('nowDur') && ($('nowDur').onchange = (e) => setDuration(+e.target.value));
  $('nowSpeed') && ($('nowSpeed').onclick = cycleSpeed);
  $('nowHistBtn') && ($('nowHistBtn').onclick = () => { st.histOpen = !st.histOpen; syncHistToggle(); X.measureDock(); });
  $('nowHintClose') && ($('nowHintClose').onclick = () => { try { localStorage.setItem('hocoNowcastHint', '1'); } catch {} $('nowHint')?.classList.add('hidden'); X.measureDock(); });
  $('nowBaseSel') && ($('nowBaseSel').onchange = async (e) => {
    const id = e.target.value;
    st.baseId = id;
    if (id === 'auto') { st.base = st.run = null; load(); return; }
    const picked = st.baseChoices.find(r => r.id === id);
    if (!picked || !X.loadHourcastBase) return;
    status('Linking Hourcast…');
    try {
      const base = await X.loadHourcastBase(picked);
      if (!base) { X.toast?.('That Hourcast has no saved hourly windows'); st.baseId = 'auto'; renderBaseSelect(); status(''); return; }
      st.base = base;
      st.run = base.own ? null : base.id;
      load();
    } catch {
      X.toast?.('Could not link that Hourcast run');
      st.baseId = 'auto'; renderBaseSelect(); status('');
    }
  });
  addEventListener('keydown', (e) => { if (S.nowcast && e.key === 'Escape') closeAllPopups(); });

  // back from another view: the map that was there, or the one that was being made
  function again() {
    const L = left; left = null; for (const k of ['live', 't', 'day', 'histOpen', 'base', 'run', 'baseId', 'dur', 'step', 'r', 'id', 'drawn', 'pend', 'next']) st[k] = L[k];
    dock(); address(); notice(); syncHistToggle(); refreshBaseChoices(); ticking();
    if (L.busy) { st.loading = true; $('summary').classList.add('nc-loading'); $('nowPeriods').classList.add('loading'); prepShow(); prep(L.pend ? .93 : L.prog || 0, stepText(L.pend ? .93 : L.prog || 0)); status(st.r ? 'Updating…' : 'Loading lightning…'); if (st.pend) st.holdT = setTimeout(commit, 25000); }
    if (!st.r) return; X.syncVerify?.(); shape();
    if (st.live && !L.busy && now() >= st.next) load();   // newer pictures have come in since: this map stays until the next one is ready
  }

  return {
    left: kept,
    open({ t = null, run = null, base = null, dur = null, back = false } = {}) {
      S.nowcast = true; last = null; lastPlaying = false; st.r = null; st.step = 0; st.geo = new Map(); st.baseKey = '';
      st.dur = DURATIONS.includes(+dur) ? +dur : st.dur || 60;
      st.base = base; st.run = run; st.baseId = base?.id || 'auto';
      st.live = !t; st.histOpen = false;
      st.t = t ? Math.min(Math.round(fromUK(t) / 300) * 300, Math.floor(now() / 300) * 300 - 300) : 0;
      st.day = t ? ukLocal(st.t * 1000).slice(0, 10) : null;
      $('summary').classList.remove('hidden'); $('empty').classList.add('hidden'); $('skel').classList.add('hidden'); $('dock').classList.remove('hidden');
      $('sumPeak').textContent = '–'; $('sumWhere').textContent = S.region; $('sumKicker').textContent = 'Nowcast';
      $('sumSev').classList.add('hidden'); $('sumSevDesc').classList.add('hidden'); $('sumHazards').classList.add('hidden'); $('nowInfo').innerHTML = '';
      const hint = $('nowHint');
      hint?.classList.add('hidden'); $('summary').classList.remove('open'); $('sumHead').setAttribute('aria-expanded', 'false');   // the card opens small, so the map is seen
      if (back && kept()) return again();
      left = null; load();
    },
    close() {
      { const busy = st.loading && st.drawn !== st.id && asked === st.id, ok = st.r && st.drawn && (st.live ? st.r.live : !st.r.live && st.r.T === st.t);   // busy: the worker is on it; ok: the map belongs to the time that is chosen
        left = busy || (ok && st.drawn === st.id) || (ok && st.live) ? { region: S.region, r: ok ? st.r : null, pend: busy ? st.pend : null, id: busy ? st.id : st.drawn, drawn: ok ? st.drawn : 0, busy, prog: st.prog, since: now(), next: !busy && st.drawn !== st.id ? 0 : st.next } : null;
        if (left) for (const k of ['live', 't', 'day', 'histOpen', 'base', 'run', 'baseId', 'dur', 'step']) left[k] = st[k]; }
      stop(); clearTimeout(st.timer); clearInterval(st.tick); clearTimeout(st.holdT); st.pend = null; st.id = ++seq; st.loading = false; prepHide();
      $('summary').classList.remove('nc-loading');
      st.marks.forEach(m => m.remove()); st.marks = [];
      st.pops.forEach(p => p.remove()); st.pops = [];
      const map = X.map();
      for (const i of ['nc-watch-fill', 'nc-watch', 'nc-trk-case', 'nc-trk', 'nc-flash']) { if (map?.getLayer(i)) map.removeLayer(i); if (map?.getSource(i)) map.removeSource(i); }
      $('sumHazards').classList.add('hidden'); $('timingStatus').textContent = ''; $('summary').classList.remove('has-timed-map');
      document.body.classList.remove('nowcast-hist-open');
      $('nowHint')?.classList.add('hidden');
      $('nowBaseBox')?.classList.add('hidden');
      st.r = null;
    },
    day(key) {
      if (!key || key === today()) return live();
      const h = st.t ? ukLocal(st.t * 1000).slice(11) : '15:00';
      st.day = key; st.live = false; st.histOpen = true; st.base = st.run = null; st.baseId = 'auto'; st.baseKey = '';
      st.t = fromUK(`${key}T${st.r && !st.r.live ? h : '15:00'}`); load();
    },
    region() {
      st.r = null; st.base = st.run = null; st.baseId = 'auto'; st.baseKey = ''; last = null; lastPlaying = false;
      $('sumPeak').textContent = '–'; $('sumWhere').textContent = S.region; $('nowInfo').innerHTML = ''; load();
    },
    icons: ICON, live, step, play, stop, setDuration, durPhrase, exportRun, exportFrames,
    getDuration: () => st.dur,
    restyle() { if (S.nowcast) extrasDraw(); },
    recolour() { if (st.r) shape(); },
    extras() { last = null; lastPlaying = false; if (st.r) obs(); },
    set(k, on) { st[k] = on; extrasDraw(); },
    askEns() { if (st.r?.ens) return Promise.resolve().then(() => X.extras().onEns?.(st.r.ens)); if (st.r && worker) worker.postMessage({ ens: true, id: st.drawn, slot: 'a', n: 19 }); },
    get: (k) => st[k],
    follow(n) { if (!st.r || st.loading || st.play) return; n = Math.max(0, Math.min(maxStep(), n)); if (n !== st.step) { st.step = n; dock(); draw(true); } },   // split view: the risk areas go along with the radar time
    why,
    flow: () => S.nowcast && st.r?.flow || null,
    at: () => ({ live: st.live, t: st.live ? now() : st.t, day: st.day }),
    state: st,
  };
}
