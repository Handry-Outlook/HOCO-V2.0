// Reads tables of readings for the weather diary: files saved from the page, other CSV files, and Excel files (.xlsx, first sheet).
const NAMES = { date: 'date|day', time: 'time', T: 'temperature|temperature c|temp|temp c', k: 'weather|falling|precipitation type|precip type', s: 'heaviness 1 to 3', r: 'rain|rain mm|rainfall|precipitation', d: 'snow depth|snow depth cm|snow|depth', lo: 'lowest|lowest c|min', hi: 'highest|highest c|max', h: 'humidity|humidity percent', p: 'pressure|pressure hpa', w: 'wind|wind mph|wind speed', g: 'gust|gust mph|gusts', wd: 'wind from|wind direction', n: 'note|notes|comment', id: 'id' };
const plain = (s) => String(s).toLowerCase().replace(/\(.*?\)|\[.*?\]|[°%]/g, '').replace(/[_\s]+/g, ' ').trim();
function csv(text) { const out = [[]], cut = /^[^\n"]*;/.test(text) && !/^[^\n;]*,/.test(text) ? ';' : /^[^\n",]*\t/.test(text) ? '\t' : ','; let s = '', quoted = false; for (let i = 0; i < text.length; i++) { const c = text[i]; if (quoted) { if (c === '"') { if (text[i + 1] === '"') { s += c; i++; } else quoted = false; } else s += c; } else if (c === '"') quoted = true; else if (c === cut) { out.at(-1).push(s); s = ''; } else if (c === '\n') { out.at(-1).push(s); s = ''; out.push([]); } else if (c !== '\r') s += c; } out.at(-1).push(s); return out; }
/** The files inside a zip, unpacked when asked for. */
function unzip(buf) {
  const v = new DataView(buf), all = new Map(); let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw Error('zip'); let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) { const n = v.getUint16(p + 28, true), how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), at = v.getUint32(p + 42, true); all.set(new TextDecoder().decode(new Uint8Array(buf, p + 46, n)), async () => { const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), b = new Blob([new Uint8Array(buf, from, size)]); return new Response(how ? b.stream().pipeThrough(new DecompressionStream('deflate-raw')) : b).text(); }); p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); }
  return all;
}
async function excel(buf) {
  const z = unzip(buf), xml = async (n) => z.has(n) ? new DOMParser().parseFromString(await z.get(n)(), 'text/xml') : null, tags = (d, n) => [...(d?.getElementsByTagNameNS('*', n) || [])], words = (e) => tags(e, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
  const book = await xml('xl/workbook.xml'), rels = await xml('xl/_rels/workbook.xml.rels'), first = tags(book, 'sheet')[0], rid = first && [...first.attributes].find(a => a.localName === 'id' && a.name !== 'id')?.value, to = tags(rels, 'Relationship').find(r => r.getAttribute('Id') === rid)?.getAttribute('Target') || 'worksheets/sheet1.xml';
  const shared = tags(await xml('xl/sharedStrings.xml'), 'si').map(words), sheet = await xml(to.startsWith('/') ? to.slice(1) : 'xl/' + to); if (!sheet) throw Error('sheet');
  return tags(sheet, 'row').map(r => { const o = []; for (const c of tags(r, 'c')) { const col = [...(c.getAttribute('r') || '').replace(/\d/g, '')].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1, t = c.getAttribute('t'), x = tags(c, 'v')[0]?.textContent ?? ''; o[col < 0 ? o.length : col] = t === 's' ? shared[+x] ?? '' : t === 'inlineStr' ? words(c) : t === 'e' ? '' : x; } return Array.from(o, x => x ?? ''); });
}
/** A day and a time of day in the ways they are written: Excel's numbers, 2024-03-01T21:30, 01/03/2024 21:30 (day first), 21:30. */
function part(s) {
  s = String(s || '').trim(); if (!s) return {}; if (/^\d+(\.\d+)?(e-\d+)?$/i.test(s)) { const n = +s, min = Math.round((n % 1) * 1440); if (n < 1) return { m: min }; const d = new Date(Math.round((Math.floor(n) - 25569) * 864e5)); return n > 2e4 && n < 9e4 ? { y: [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()], m: min } : {}; }
  const a = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s), b = /(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(s), t = /(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?/i.exec(s), o = {}; if (/Z$|[+-]\d\d:\d\d$/.test(s) && a && +new Date(s)) { const d = new Date(s); return { y: [d.getFullYear(), d.getMonth(), d.getDate()], m: d.getHours() * 60 + d.getMinutes() }; }
  if (a) o.y = [+a[1], a[2] - 1, +a[3]]; else if (b) o.y = [+b[3], b[2] - 1, +b[1]]; if (t) o.m = (t[3] ? t[1] % 12 + (/p/i.test(t[3]) ? 12 : 0) : +t[1]) * 60 + +t[2]; return o;
}
/** The rows of a file as { t, T, k, … } with everything but t still as text, or null when there is no column with the time. A time column of its own wins over the time in the date column. */
export async function table(file) {
  const buf = await file.arrayBuffer(), rows = (new Uint8Array(buf, 0, Math.min(2, buf.byteLength)).join() === '80,75' ? await excel(buf) : csv(new TextDecoder().decode(buf).replace(/^\ufeff/, ''))).filter(r => r.some(x => String(x).trim())), head = (rows[0] || []).map(plain), at = {};
  for (const [k, n] of Object.entries(NAMES)) { const i = head.findIndex(h => n.split('|').includes(h)); if (i >= 0) at[k] = i; } if (at.date == null && at.time == null) return null;
  return rows.slice(1).map(r => { const q = {}; for (const k in at) { const v = String(r[at[k]] ?? '').trim(); if (v) q[k] = v; } const d = part(q.date), c = part(q.time), y = d.y || c.y, m = c.m ?? d.m; delete q.date; delete q.time; if (y && m != null) { const t = new Date(y[0], y[1], y[2], 0, m); if (+t) q.t = t.toISOString(); } return q; });
}
