// Real strikes, the Met Office blend and the Nowcast for the same hour (Handry, 27 December). One file for each map (data/nowcast/compare/<map>.bin, made beforehand): how long the list is, the list (JSON), then for every forecast and hour both maps on the 5 km grid, 0-250 = 0-100%, 255 = missing
const $ = (id) => document.getElementById(id), STEPS = [1, 2, 5, 10, 20, 40], INK = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#1b64be', '#0e3d7e'], CELL = Math.PI / 180 * .075, y = (lat) => Math.asinh(Math.tan(lat * Math.PI / 180)), UK = 'Europe/London';
const q = new URLSearchParams(location.search), st = { reg: q.get('map') === 'Scotland' ? 'Scotland' : 'England', i: -1, h: Math.max(0, Math.min(2, (+q.get('hour') || 1) - 1)) }, D = {}; let coast = null;
const open = async (f) => { const r = await fetch(f); if (!r.ok) throw Error(r.status); const b = await new Response(r.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer(), n = new DataView(b).getUint32(0, true), L = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), g = L.nr * L.nc; return { ...L, map: (i, h, k) => new Uint8Array(b, 4 + n + ((i * 3 + h) * 2 + k) * g, g) }; };
const day = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { timeZone: UK, day: 'numeric', month: 'long' }), clock = (t) => new Date(t * 1000).toLocaleTimeString('en-GB', { timeZone: UK, hour: '2-digit', minute: '2-digit' }), pct = (v) => v == null ? '–' : v < 1 ? (v > 0 ? 'under 1%' : '0%') : Math.round(v) + '%', many = (n) => n === 1 ? '1 strike' : (n || 'No') + ' strikes';
const colour = (v) => { let k = -1; for (const s of STEPS) if (v >= s) k++; return k; };
const seg = (id, L, on, go) => { $(id).innerHTML = ''; L.forEach(([v, t]) => { const b = document.createElement('button'); b.textContent = t; b.setAttribute('aria-pressed', v === on); b.onclick = () => go(v); $(id).append(b); }); };

function draw(c, M, S, a, at) {
  const w = c.clientWidth, r = Math.min(3, devicePixelRatio || 1), h = Math.round(w * M.nr / M.nc); c.width = w * r; c.height = h * r; c.style.height = h + 'px'; const x = c.getContext('2d'); x.scale(r, r); x.fillStyle = '#eef2f6'; x.fillRect(0, 0, w, h);
  const s = w / M.nc, X = (lon) => (lon - M.west) / .075 * s, Y = (lat) => (y(M.north) - y(lat)) / CELL * s;
  if (a) for (let j = 0; j < M.nr; j++) for (let i = 0; i < M.nc;) { const k = a[j * M.nc + i] === 255 ? -1 : colour(a[j * M.nc + i] / 2.5); let e = i + 1; while (e < M.nc && (a[j * M.nc + e] === 255 ? -1 : colour(a[j * M.nc + e] / 2.5)) === k) e++; if (k >= 0) { x.fillStyle = INK[k]; x.fillRect(Math.floor(i * s * r) / r, Math.floor(j * s * r) / r, Math.ceil(e * s * r) / r - Math.floor(i * s * r) / r, Math.ceil((j + 1) * s * r) / r - Math.floor(j * s * r) / r); } i = e; }
  x.strokeStyle = '#75849a'; x.lineWidth = .9; x.lineJoin = 'round'; x.beginPath(); for (const l of coast[st.reg]) l.forEach((p, i) => i ? x.lineTo(X(p[0]), Y(p[1])) : x.moveTo(X(p[0]), Y(p[1]))); x.stroke();
  for (const [la, lo] of S) { x.beginPath(); x.arc(X(lo), Y(la), a ? 3 : 4, 0, 7); if (a) { x.strokeStyle = '#fff'; x.lineWidth = 2.6; x.stroke(); x.strokeStyle = '#c2410c'; x.lineWidth = 1.4; x.stroke(); } else { x.fillStyle = '#e76624'; x.strokeStyle = '#fff'; x.lineWidth = 1.4; x.fill(); x.stroke(); } }
  if (at) { x.strokeStyle = '#14233a'; x.lineWidth = 1; x.beginPath(); const u = at[0] * w, v = at[1] * h; x.moveTo(u, v - 9); x.lineTo(u, v + 9); x.moveTo(u - 9, v); x.lineTo(u + 9, v); x.stroke(); }
}
const now = () => { const M = D[st.reg], F = M.list[st.i]; return { M, F, S: F.s[st.h], mo: M.map(st.i, st.h, 0), hoco: M.map(st.i, st.h, 1) }; };
const maps = (at) => { const { M, S, mo, hoco } = now(); document.querySelectorAll('canvas').forEach(c => draw(c, M, S, { mo, now: hoco }[c.dataset.k], at)); };

function show() {
  const { M, F, S } = now(), t = F.t + st.h * 3600, [mx, nx, mw, nw] = F.n[st.h];
  $('when').innerHTML = `${day(t)}, ${clock(t)} to ${clock(t + 3600)}<small>Forecast made ${st.h ? `${st.h} hour${st.h > 1 ? 's' : ''} before this hour` : 'just before this hour'}, at ${clock(F.t)}</small>`;
  $('c0').innerHTML = `<b>Real lightning</b>${many(S.length)} on this map`; $('c1').innerHTML = `<b>Met Office blend</b>Highest chance ${pct(mx)}${S.length ? `, where lightning came ${pct(mw)}` : ''}`; $('c2').innerHTML = `<b>HOCO Nowcast</b>Highest chance ${pct(nx)}${S.length ? `, where lightning came ${pct(nw)}` : ''}`;
  document.querySelectorAll('canvas').forEach((c, i) => c.setAttribute('aria-label', $('c' + i).textContent)); $('start').value = st.i; $('prev').disabled = !st.i; $('next').disabled = st.i === M.list.length - 1;
  seg('reg', [['England', 'England'], ['Scotland', 'Scotland']], st.reg, (v) => pick(v)); seg('hour', [[0, '1st'], [1, '2nd'], [2, '3rd']], st.h, (v) => { st.h = v; show(); });
  $('sum').textContent = `${['First', 'Second', 'Third'][st.h]} hour after each forecast. Choose a row to see its maps.`;
  $('rows').innerHTML = M.list.map((f, i) => { const [a, b, c, d] = f.n[st.h], n = f.s[st.h].length; return `<tr class="${i === st.i ? 'on' : ''}"><td><button data-i="${i}">${day(f.t)}, ${clock(f.t)}</button></td><td>${n}</td><td>${pct(a)}</td><td>${pct(b)}</td><td>${n ? pct(c) : '–'}</td><td>${n ? pct(d) : '–'}</td></tr>`; }).join('');
  maps(); const u = new URL(location); u.searchParams.set('map', st.reg); u.searchParams.set('at', new Date(F.t * 1000).toISOString().slice(0, 13)); u.searchParams.set('hour', st.h + 1); history.replaceState(null, '', u);
}
async function pick(reg, at) {
  st.reg = reg; try { D[reg] ??= await open(`data/nowcast/compare/${reg}.bin?v=1`); coast ??= await (await fetch('data/nowcast/compare/coast.json?v=1')).json(); } catch (e) { $('when').textContent = 'The maps could not be loaded. Please reload the page.'; return; }
  const L = D[reg].list, T = at && Date.parse(at + ':00Z') / 1000, i = L.findIndex(f => f.t === T); st.i = i >= 0 ? i : L.reduce((b, f, k) => f.s[st.h].length > L[b].s[st.h].length ? k : b, 0);
  $('start').innerHTML = L.map((f, i) => `<option value="${i}">${day(f.t)}, ${clock(f.t)} · ${many(f.s.flat().length)}</option>`).join(''); show();
}
const move = (e, c) => { if (st.i < 0 || !D[st.reg]) return; const b = c.getBoundingClientRect(), u = (e.clientX - b.left) / b.width, v = (e.clientY - b.top) / b.height; if (u < 0 || v < 0 || u >= 1 || v >= 1) return leave(); const { M, S, mo, hoco } = now(), i = Math.floor(v * M.nr) * M.nc + Math.floor(u * M.nc), lon = M.west + u * M.nc * .075, Y = y(M.north) - v * M.nr * CELL, lat = Math.atan(Math.sinh(Y)) * 180 / Math.PI, n = S.filter(p => Math.hypot((p[0] - lat) * 111.2, (p[1] - lon) * 111.2 * Math.cos(lat * Math.PI / 180)) <= 15).length, of = (a) => a[i] === 255 ? '–' : a[i] ? (a[i] / 2.5 < 1 ? (a[i] / 2.5).toFixed(1) : Math.round(a[i] / 2.5)) + '%' : '0%';
  maps([u, v]); const t = $('tip'); t.innerHTML = `Met Office <b>${of(mo)}</b><br>HOCO <b>${of(hoco)}</b><br>${many(n)} within 15 km`; t.hidden = false; const w = t.offsetWidth; t.style.left = Math.max(6, Math.min(innerWidth - w - 6, e.clientX + 16)) + 'px'; t.style.top = Math.max(6, Math.min(innerHeight - t.offsetHeight - 6, e.clientY + 14)) + 'px'; };
const leave = () => { if (!$('tip').hidden) { $('tip').hidden = true; maps(); } };
document.querySelectorAll('canvas').forEach(c => { c.addEventListener('pointermove', (e) => move(e, c)); c.addEventListener('pointerdown', (e) => move(e, c)); c.addEventListener('pointerleave', leave); });
$('ramp').innerHTML = STEPS.map((s, i) => `<span><i style="background:${INK[i]}"></i>${i < 5 ? `${s}–${STEPS[i + 1]}%` : '40%+'}</span>`).join('');
$('start').onchange = (e) => { st.i = +e.target.value; show(); }; $('prev').onclick = () => { if (st.i) { st.i--; show(); } }; $('next').onclick = () => { if (st.i < D[st.reg].list.length - 1) { st.i++; show(); } };
$('rows').onclick = (e) => { const b = e.target.closest('button'); if (b) { st.i = +b.dataset.i; show(); $('when').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); } };
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => st.i >= 0 && D[st.reg] && maps(), 120); });
pick(st.reg, q.get('at'));
