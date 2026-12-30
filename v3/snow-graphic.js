// The forecaster's snow graphic, published from snow-draw.html, on the pages that have <section id="snowGraphic" hidden>.
// It is one record beside the forecaster's outlooks. For every reader of outlooks it is a draft without a date, so none of them shows it.
(function () {
  var DOC = 'https://firestore.googleapis.com/v1/projects/genweather-f9a45/databases/(default)/documents/forecasts_v2/snow-graphic';
  var KEEP = 'hocoSnowGraphic', START = 'data:image/jpeg;base64,', link = null;
  function read(fields) {
    return fetch(DOC + '?' + fields.map(function (f) { return 'mask.fieldPaths=' + f; }).join('&'), { cache: 'no-store' }).then(function (r) { if (r.status === 404) return null; if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) { return d && function (k) { var v = (d.fields || {})[k] || {}; return v.stringValue || v.booleanValue || ''; }; });
  }
  /** What is out now, without the picture, or null. Fails when it cannot be read. */
  function current() {
    return read(['live', 'hasMap', 'title', 'sub', 'note', 'madeAt', 'showUntil']).then(function (f) {
      if (!f) return null; var g = { map: f('hasMap') === true, title: f('title'), sub: f('sub'), note: f('note'), id: f('madeAt'), made: new Date(f('madeAt')), until: new Date(f('showUntil')) };
      return f('live') === true && g.until > new Date() ? g : null;
    });
  }
  /** Its picture as a link. It is read once and kept in this browser, because it is some 300 KB. */
  function picture(g) {
    if (link && link.id === g.id) return Promise.resolve(link.url);
    var old = null; try { old = JSON.parse(localStorage.getItem(KEEP)); } catch (e) { /* read it again */ }
    return (old && old.id === g.id ? Promise.resolve(old.data) : read(['picture', 'madeAt']).then(function (f) {
      if (!f || f('madeAt') !== g.id) throw Error('changed meanwhile'); try { localStorage.setItem(KEEP, JSON.stringify({ id: g.id, data: f('picture') })); } catch (e) { /* no room */ } return f('picture');
    })).then(function (data) {
      if (String(data).indexOf(START) !== 0) throw Error('no picture'); var raw = atob(data.slice(START.length)), b = new Uint8Array(raw.length); for (var i = 0; i < b.length; i++) b[i] = raw.charCodeAt(i);
      link = { id: g.id, url: URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })) }; return link.url;
    });
  }
  /** The recipe of the map that visitors can zoom. */
  function recipe(g) { return read(['map', 'madeAt']).then(function (f) { if (!f || f('madeAt') !== g.id) throw Error('changed meanwhile'); return f('map'); }); }
  function clock(d) { return d.toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }); }
  window.snowGraphic = { current: current, clock: clock };
  var box = document.getElementById('snowGraphic'); if (!box) return;
  var shown = null, open = false, go = box.querySelector('.sg-open'), pic = box.querySelector('.sg-pic'), map = box.querySelector('.sg-map'), say = box.querySelector('.sg-wait');
  function close() { open = false; box.classList.remove('sg-on'); map.replaceChildren(); map.hidden = true; pic.hidden = false; go.textContent = 'Zoom and tap the map'; say.textContent = ''; }
  go.addEventListener('click', function () {
    if (open) { close(); return; } var g = shown; go.disabled = true; say.textContent = 'Loading the map…';
    Promise.all([import('./snow-view.js?v=1'), recipe(g)]).then(function (r) { open = true; box.classList.add('sg-on'); pic.hidden = true; map.hidden = false; return r[0].open(map, r[1]); })
      .then(function () { say.textContent = ''; go.textContent = 'Show the picture'; }).catch(function (e) { console.warn(e); close(); say.textContent = 'The map could not be loaded. Try again in a moment.'; }).then(function () { go.disabled = false; });
  });
  function put() {
    current().then(function (g) {
      if (!g) { box.hidden = true; return; }
      return picture(g).then(function (url) {
        box.querySelector('h2').textContent = g.title || 'Snow graphic';
        box.querySelector('.sg-sub').textContent = g.sub; box.querySelector('.sg-note').textContent = g.note; box.querySelector('.sg-when').textContent = 'Drawn by our forecaster. Published ' + clock(g.made) + '.';
        box.querySelectorAll('a.sg-full').forEach(function (x) { x.href = url; });
        var i = box.querySelector('img'); if (i.getAttribute('src') !== url) { i.alt = 'Snow map: ' + [g.title, g.sub, g.note].filter(Boolean).join('. '); i.src = url; }
        if (shown && shown.id !== g.id && open) close(); shown = g; go.hidden = !g.map; box.hidden = false;
      });
    }).catch(function () { /* the next look tries again */ });
  }
  put(); setInterval(function () { if (!document.hidden) put(); }, 3e5);
})();
