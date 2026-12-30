// The forecaster's snow graphic, published from snow-draw.html, on the pages that have <section id="snowGraphic" hidden>.
// It is one record beside the forecaster's outlooks. For every reader of outlooks it is a draft without a date, so none of them shows it.
(function () {
  var DOC = 'https://firestore.googleapis.com/v1/projects/genweather-f9a45/databases/(default)/documents/forecasts_v2/snow-graphic';
  var PICTURE = 'https://firebasestorage.googleapis.com/v0/b/genweather-f9a45.firebasestorage.app/o/';
  /** What is out now, or null. Fails when it cannot be read. */
  function current() {
    return fetch(DOC, { cache: 'no-store' }).then(function (r) { if (r.status === 404) return null; if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); }).then(function (d) {
      if (!d) return null; var f = d.fields || {}, s = function (k) { return f[k] && f[k].stringValue || ''; };
      var g = { title: s('title'), sub: s('sub'), note: s('note'), url: s('posterUrl'), made: new Date(s('madeAt')), until: new Date(s('showUntil')) };
      return f.live && f.live.booleanValue && g.url.indexOf(PICTURE) === 0 && g.until > new Date() ? g : null;
    });
  }
  function clock(d) { return d.toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }); }
  window.snowGraphic = { current: current, clock: clock };
  var box = document.getElementById('snowGraphic'); if (!box) return;
  function put() {
    current().then(function (g) {
      if (!g) { box.hidden = true; return; }
      box.querySelector('h2').textContent = g.title || 'Snow graphic';
      box.querySelector('.sg-sub').textContent = g.sub; box.querySelector('.sg-note').textContent = g.note; box.querySelector('.sg-when').textContent = 'Drawn by our forecaster. Published ' + clock(g.made) + '.';
      box.querySelectorAll('a.sg-full').forEach(function (a) { a.href = g.url; });
      var i = box.querySelector('img'); if (i.getAttribute('src') !== g.url) { i.alt = 'Snow map: ' + [g.title, g.sub, g.note].filter(Boolean).join('. '); i.src = g.url; }
      box.hidden = false;
    }).catch(function () { /* the next look tries again */ });
  }
  put(); setInterval(function () { if (!document.hidden) put(); }, 3e5);
})();
