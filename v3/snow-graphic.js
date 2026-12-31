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
  // The map comes first. The picture shows when the map cannot be loaded, when the graphic has none, or when somebody asks for it.
  var shown = null, open = false, busy = false, go = box.querySelector('.sg-open'), pic = box.querySelector('.sg-pic'), map = box.querySelector('.sg-map'), say = box.querySelector('.sg-wait');
  var able = 'DecompressionStream' in window && !(navigator.connection && navigator.connection.saveData);
  function side(on) { open = on; box.classList.toggle('sg-on', on); if (!on) box.classList.remove('sg-many'); map.hidden = !on; pic.hidden = on; go.textContent = on ? 'Show the picture' : 'Zoom and tap the map'; }
  /** The picture, also behind Open full size. */
  function image(g) {
    return picture(g).then(function (url) {
      if (shown !== g) return; box.querySelectorAll('a.sg-full').forEach(function (x) { x.href = url; x.hidden = false; });
      var i = box.querySelector('img'); if (i.getAttribute('src') !== url) { i.onload = function () { i.style.aspectRatio = i.naturalWidth + '/' + i.naturalHeight; box.classList.toggle('sg-wide', i.naturalWidth > i.naturalHeight); }; i.alt = 'Forecast map: ' + [g.title, g.sub, g.note].filter(Boolean).join('. '); i.src = url; }
    });
  }
  function chart(g) {
    busy = true; go.disabled = true; side(true); var wait = document.createElement('div'); wait.className = 'sg-hold sg-load'; wait.textContent = 'Loading the map…'; map.replaceChildren(wait);
    return Promise.all([import('./snow-view.js?v=5'), recipe(g)]).then(function (r) { return r[0].open(map, r[1]); }).then(function (n) { say.textContent = ''; box.classList.toggle('sg-many', n > 1); })
      .catch(function (e) { console.warn(e); side(false); map.replaceChildren(); say.textContent = 'The map could not be loaded, so this is the picture.'; }).then(function () { busy = false; go.disabled = false; });
  }
  go.addEventListener('click', function () { if (busy) return; say.textContent = ''; if (!open) chart(shown); else { side(false); map.replaceChildren(); image(shown).catch(function () { say.textContent = 'The picture could not be loaded. Try again in a moment.'; }); } });
  function put() {
    if (busy) return;
    current().then(function (g) {
      if (!g) { shown = null; box.hidden = true; return; } if (shown && shown.id === g.id) return;
      var first = g.map && able && (!shown || open || !shown.map);      // somebody who chose the picture keeps the picture
      function words() {
        shown = g; say.textContent = ''; go.hidden = !g.map; box.querySelector('h2').textContent = g.title || 'Forecast map';
        box.querySelector('.sg-sub').textContent = g.sub; box.querySelector('.sg-note').textContent = g.note; box.querySelector('.sg-when').textContent = 'Drawn by our forecaster. Published ' + clock(g.made) + '.';
      }
      if (first) { words(); box.querySelectorAll('a.sg-full').forEach(function (x) { x.hidden = true; }); box.hidden = false; return chart(g).then(function () { return image(g); }); }
      return picture(g).then(function () { words(); side(false); map.replaceChildren(); box.hidden = false; return image(g); });
    }).catch(function () { /* the next look tries again */ });
  }
  put(); setInterval(function () { if (!document.hidden) put(); }, 3e5);
})();
