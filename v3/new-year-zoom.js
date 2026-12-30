// Zoom for the maps of New Year Watch: buttons, pinch, Ctrl + scroll, double click, and dragging once zoomed in.
// Maps that share one lens move together.

/** s: how many times larger; x, y: the left and top edge of what is seen, as a part of the whole map. draw(fast): fast while it moves. */
export const lens = (draw, max = 8) => ({ s: 1, x: 0, y: 0, max, draw, maps: new Set(), frame: 0, rest: 0 });

/** The part of a view that the lens shows. */
export function through(v, Z) {
  if (Z.s === 1) return v; const ox = Z.x * v.w, oy = Z.y * v.h, s = Z.s;
  return { w: v.w, h: v.h, k: v.k * s, x: (lon) => (v.x(lon) - ox) * s, y: (lat) => (v.y(lat) - oy) * s, lon: (px) => v.lon(px / s + ox), lat: (py) => v.lat(py / s + oy) };
}

function put(Z, s, x, y) {
  s = Math.max(1, Math.min(Z.max, s)); if (s < 1.02) s = 1; const top = 1 - 1 / s; x = Math.max(0, Math.min(top, x)); y = Math.max(0, Math.min(top, y));
  if (s === Z.s && x === Z.x && y === Z.y) return; Object.assign(Z, { s, x, y }); show(Z);
  cancelAnimationFrame(Z.frame); Z.frame = requestAnimationFrame(() => Z.draw(true)); clearTimeout(Z.rest); Z.rest = setTimeout(() => { cancelAnimationFrame(Z.frame); Z.draw(false); }, 170);
}
/** s times as large, with the point px, py of the window (0 to 1) staying where it is. */
const at = (Z, s, px = .5, py = .5) => { s = Math.max(1, Math.min(Z.max, s)); put(Z, s, Z.x + px / Z.s - px / s, Z.y + py / Z.s - py / s); };
export const whole = (Z) => { Object.assign(Z, { s: 1, x: 0, y: 0 }); show(Z); };
function show(Z) {
  for (const m of Z.maps) {
    if (!m.cv.isConnected) { Z.maps.delete(m); continue; }
    m.out.disabled = Z.s === 1; m.in.disabled = Z.s >= Z.max; m.all.hidden = Z.s === 1; m.cv.style.touchAction = Z.s > 1 ? 'none' : 'pan-x pan-y'; m.cv.style.cursor = Z.s > 1 ? 'grab' : '';
  }
}

let hints = 0;
/** part: how much of the width is map, for a map with a chart beside it. free: false while one finger or the mouse draws on the map. */
export function zoomable(cv, Z, part = 1, free = () => true) {
  const box = cv.parentNode, tip = box.querySelector('.tip'), button = (text, label, go) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.ariaLabel = b.title = label; b.onclick = go; return b; };
  const bar = document.createElement('div'); bar.className = 'zoom'; bar.role = 'group'; bar.ariaLabel = 'Zoom';
  const m = { cv, in: button('+', 'Zoom in', () => at(Z, Z.s * 1.6)), out: button('−', 'Zoom out', () => at(Z, Z.s / 1.6)), all: button('Reset', 'Show the whole map', () => { put(Z, 1, 0, 0); m.in.focus({ preventScroll: true }); }) };
  bar.append(m.in, m.out, m.all); box.append(bar); Z.maps.add(m); show(Z);
  const spot = (e) => { const r = cv.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / (r.width * part))), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; };
  const down = new Map(); let from = null;
  const grip = () => { const p = [...down.values()], [a, b] = p, r = cv.getBoundingClientRect(); return { n: p.length, x: b ? (a[0] + b[0]) / 2 : a[0], y: b ? (a[1] + b[1]) / 2 : a[1], d: b ? Math.max(12, Math.hypot((a[0] - b[0]) * r.width * part, (a[1] - b[1]) * r.height)) : 0 }; };
  const start = () => { from = down.size ? { ...grip(), s: Z.s, ox: Z.x, oy: Z.y, moved: down.size > 1 } : null; };
  box.addEventListener('pointerdown', (e) => {
    if (e.target !== cv || (e.pointerType === 'mouse' && e.button)) return; if (e.pointerType === 'mouse' && (Z.s === 1 || !free())) return;
    down.set(e.pointerId, spot(e)); start(); if (Z.s > 1 || down.size > 1) for (const id of down.keys()) try { cv.setPointerCapture(id); } catch { /* it has just gone */ }
  }, true);
  box.addEventListener('pointermove', (e) => {
    if (!down.has(e.pointerId) || !from) return; down.set(e.pointerId, spot(e)); const g = grip(); if (g.n === 1 && (Z.s === 1 || !free())) return;
    const r = cv.getBoundingClientRect(); if (!from.moved && Math.hypot((g.x - from.x) * r.width * part, (g.y - from.y) * r.height) < 4) return;
    from.moved = true; e.stopPropagation(); if (tip) tip.hidden = true; cv.style.cursor = 'grabbing';
    const s = g.n > 1 ? Math.max(1, Math.min(Z.max, from.s * g.d / from.d)) : from.s; put(Z, s, from.ox + from.x / from.s - g.x / s, from.oy + from.y / from.s - g.y / s);
  }, true);
  for (const k of ['pointerup', 'pointercancel']) box.addEventListener(k, (e) => { if (down.delete(e.pointerId)) { start(); show(Z); } }, true);
  box.addEventListener('dblclick', (e) => { if (e.target === cv && free()) { e.preventDefault(); if (tip) tip.hidden = true; at(Z, e.shiftKey ? Z.s / 2 : Z.s * 2, ...spot(e)); } });
  box.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) { if (hints < 2 && Math.abs(e.deltaY) > 3 && !box.querySelector('.hint')) { hints++; const h = document.createElement('div'); h.className = 'hint'; h.textContent = `Hold ${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} and scroll to zoom`; box.append(h); setTimeout(() => h.remove(), 1500); } return; }
    e.preventDefault(); if (tip) tip.hidden = true; const d = e.deltaMode ? e.deltaY * 30 : e.deltaY; at(Z, Z.s * Math.exp(-d * (Math.abs(d) < 40 ? .011 : .0028)), ...spot(e));
  }, { passive: false });
  let g0 = 1;      // a trackpad in Safari
  box.addEventListener('gesturestart', (e) => { e.preventDefault(); g0 = Z.s; }); box.addEventListener('gesturechange', (e) => { e.preventDefault(); if (!down.size) at(Z, g0 * e.scale, ...spot(e)); });
  bar.addEventListener('keydown', (e) => {
    const go = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (go && Z.s > 1) { e.preventDefault(); put(Z, Z.s, Z.x + go[0] * .2 / Z.s, Z.y + go[1] * .2 / Z.s); }
    else if (e.key === '+' || e.key === '=') at(Z, Z.s * 1.6); else if (e.key === '-') at(Z, Z.s / 1.6); else if (e.key === '0') put(Z, 1, 0, 0);
  });
}
