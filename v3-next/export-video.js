// MP4 from finished pictures, with exact timing: every picture is encoded as soon as it is drawn, so a slow phone gives the same video as a fast laptop. Before, the screen was recorded while the pictures
// were still being drawn: one Nowcast took 76 seconds, played unevenly and was blurry. Returns null where the browser cannot do it (then export.js records as before).
const FPS = 30;
export async function mp4Writer(width, height) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined' || width % 2 || height % 2) return null;
  let config = null; for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.42001f']) { const c = { codec, width, height, bitrate: 7e6, framerate: FPS, avc: { format: 'avc' } }; try { if ((await VideoEncoder.isConfigSupported(c)).supported) { config = c; break; } } catch { /* next one */ } }
  if (!config) return null; const { Muxer, ArrayBufferTarget } = await import('./vendor-mp4-muxer.js?v=1');
  const mux = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width, height, frameRate: FPS }, fastStart: 'in-memory' }); let bad = null, n = 0;
  const enc = new VideoEncoder({ output: (chunk, meta) => mux.addVideoChunk(chunk, meta), error: (e) => { bad = e; } }); enc.configure(config);
  return {
    // shows the picture on the canvas for so many seconds
    async add(canvas, seconds) { for (let k = Math.max(1, Math.round(seconds * FPS)), first = true; k > 0; k--, first = false) { if (bad) throw bad; const f = new VideoFrame(canvas, { timestamp: Math.round(n * 1e6 / FPS), duration: Math.round(1e6 / FPS) }); enc.encode(f, { keyFrame: n % (2 * FPS) === 0 }); f.close(); n++; } while (enc.encodeQueueSize > 12) await new Promise((r) => setTimeout(r, 4)); },
    async finish() { await enc.flush(); if (bad) throw bad; enc.close(); mux.finalize(); return new Blob([mux.target.buffer], { type: 'video/mp4' }); },
    stop() { try { if (enc.state !== 'closed') enc.close(); } catch { /* already closed */ } } }; }
