// Typed arrays made from other arrays with a function (Float32Array.from(a, f)) go through the browser's slow general route: 5 ms for one map, a plain loop takes 0.2. The Nowcast's worker does this
// hundreds of times, so there, and only there, it is done with the loop. The numbers are the same.
if (typeof WorkerGlobalScope !== 'undefined') for (const A of [Float32Array, Float64Array, Uint8Array, Uint16Array, Int32Array]) { const own = Object.getPrototypeOf(A).from;
  Object.defineProperty(A, 'from', { configurable: true, writable: true, value(src, f) { if (!ArrayBuffer.isView(src)) return own.call(this, src, f); const n = src.length, o = new this(n); if (f) for (let i = 0; i < n; i++) o[i] = f(src[i], i); else o.set(src); return o; } }); }
