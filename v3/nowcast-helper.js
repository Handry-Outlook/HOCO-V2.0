// The trained models work here, on another core, while the Nowcast's worker does the rest. In: { id, region, T, C: the maps, F: the newest rain }. Out: { id, Q, mix } or { id, error }
import * as N from './nowcast-core.js?v=92';
import * as LN from './nowcast-learn.js?v=9';
const grids = {};
onmessage = async ({ data: q }) => { try { const J = await LN.model(q.region); if (q.id === undefined) return; if (!J) throw Error('no model'); const G = grids[q.region] ??= N.makeGrid(q.region, 1, undefined, N.MARGIN), Q = LN.chances(G, J, q.C, q.T, q.F); postMessage({ id: q.id, Q: [...Q], mix: Q.mix }, Q.map(a => a.buffer)); } catch (e) { postMessage({ id: q.id, error: String(e) }); } };
