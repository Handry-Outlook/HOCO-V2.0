// One helper of nowcast-draw.js, on a core of its own: it works out pictures of the Radar Nowcast while the page stays free.
// In: { put: id, x } and { drop: id } (big things that many pictures share), { view: k, v } (what is on screen; T, second and fit are ids), { gone: k }, { n, k, lead }. Out: { n, I } or { n, error }
import { picture } from './nowcast-paint.js?v=3';
const have = new Map(), views = new Map();
onmessage = ({ data: m }) => {
  if (m.put) return void have.set(m.put, m.x); if (m.drop) return void have.delete(m.drop); if (m.gone) return void views.delete(m.gone);
  if (m.view) return void views.set(m.view, { ...m.v, T: have.get(m.v.T), second: have.get(m.v.second) || null, fit: have.get(m.v.fit) || null });
  try { const I = picture(views.get(m.k), m.lead); postMessage({ n: m.n, I }, [I.buffer]); } catch (e) { postMessage({ n: m.n, error: String(e) }); } };
