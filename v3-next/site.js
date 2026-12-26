// HOCO public site: one top bar and footer for the home, observations, forecasts and archive pages.
// Load it as a plain (non-module) script right after <nav class="site" data-page="…"> so the bar exists
// before each page's own script runs. data-region="1" adds the region menu (the home page uses it).
(() => {
  const nav = document.querySelector('nav.site');
  if (nav) {
    const page = nav.dataset.page;
    const cur = (p) => p === page ? ' aria-current="page"' : '';
    const MAP = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/></svg>';
    nav.innerHTML = `<div class="wrap">
      <a class="logo" href="home.html"><img src="icons/icon-192.png" alt=""><em>Handry Outlook</em><span>|</span>HOCO</a>
      <div class="links">
        <a href="home.html"${cur('home')}>Outlook</a>
        <a href="obs.html"${cur('obs')}><span class="lbl-long">Observations</span><span class="lbl-short" hidden>Obs</span> <i>LIVE</i></a>
        <a href="forecasts.html"${cur('forecasts')}>Forecasts <i class="count" id="siteFcCount" hidden>0</i></a>
        <a href="archive.html"${cur('archive')}>Archive</a>
        ${(() => { try { return localStorage.getItem('hocoDesk') === '1'; } catch (e) { return false; } })() ? `<a href="forecaster.html" class="desk" title="Forecast Desk (forecasters only)" aria-label="Forecast Desk"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z"/></svg></a>` : ''}
        <a href="map.html" id="fullLink"${cur('map')} title="The full HOCO map: AI HOCO, every run, compare, export">${MAP}<span class="lbl-long">Full map</span></a>
      </div>
      ${nav.dataset.region ? `<label class="sr" for="region">Region</label><select class="regsel" id="region">
        ${['England', 'Scotland', 'France', 'Germany', 'Poland', 'Baltics'].map(r => `<option value="${r}">${r}</option>`).join('')}</select>` : ''}
    </div>`;
    // short "Obs" label on phones
    const mq = matchMedia('(max-width:640px)'), short = () => nav.querySelectorAll('.lbl-short').forEach(e => e.hidden = !mq.matches);
    short(); mq.addEventListener?.('change', short);
  }
  // the footer comes after this script in the page: fill it once the page is parsed
  const fillFoot = () => { const foot = document.querySelector('footer.site'); if (foot && !foot.childElementCount) foot.innerHTML = '© Handry Outlook <a href="home.html">HOCO</a>|<a href="map.html">Full map</a>|<a href="scorecard.html">Accuracy</a>|<a href="nowcast-guide.html">Nowcast guide</a>|<a href="developers.html">Developers</a>|<a href="privacy.html">Privacy</a>'
    + '<div class="old">Prefer the old look? <a href="https://handry-outlook.github.io/Thunderstorms/index.html?classic=1">Old Thunderstorms site</a>·<a href="../classic.html">Old HOCO site</a></div>'; };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fillFoot); else fillFoot();

  // Forecasts badge: forecaster outlooks for today or later (light query, no maps).
  const badge = document.getElementById('siteFcCount');
  if (badge) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
    const from = new Date(Date.now() - 36 * 3600e3).toISOString().slice(0, 10);
    fetch('https://firestore.googleapis.com/v1/projects/genweather-f9a45/databases/(default)/documents:runQuery', {
      method: 'POST', body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId: 'forecasts_v2' }],
        select: { fields: ['validFrom', 'validTo', 'isActive', 'isDraft'].map(fieldPath => ({ fieldPath })) },
        where: { fieldFilter: { field: { fieldPath: 'validFrom' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: from } } }, limit: 60 } })
    }).then(r => r.ok ? r.json() : []).then(rows => {
      const days = new Set();
      for (const x of rows) { const f = x.document?.fields; if (!f || f.isActive?.booleanValue === false || f.isDraft?.booleanValue) continue;
        const a = Date.parse((f.validFrom?.stringValue || '') + 'Z'), b = Date.parse((f.validTo?.stringValue || '') + 'Z');
        if (!isFinite(a)) continue;
        const mid = new Date(isFinite(b) ? (a + b) / 2 : a + 12 * 3600e3).toISOString().slice(0, 10);   // roughly UK day; good enough for a count
        if (mid >= today) days.add(mid); }
      badge.textContent = days.size; badge.hidden = days.size === 0; badge.classList.toggle('on', days.size > 0);   // no '0' badge when there is nothing ahead
      badge.title = days.size ? `${days.size} forecaster outlook${days.size > 1 ? 's' : ''} ahead` : 'No forecaster outlooks ahead';
    }).catch(() => { });
  }

  // ---------- add to home screen ----------
  // Asked once on a return visit (or after a while on the page), never inside the app or a frame; "Not now" waits 30 days.
  if (window.top !== window) return;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const iosSafari = ios && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);
  let evt = null, shown = false;
  const KEY = 'hocoA2HS';
  const snoozed = () => { try { const t = +localStorage.getItem(KEY) || 0; return Date.now() - t < 30 * 864e5; } catch (e) { return true; } };
  let visits = 1; try { visits = (+localStorage.getItem('hocoVisits') || 0) + (sessionStorage.getItem('hocoVisit') ? 0 : 1); if (!sessionStorage.getItem('hocoVisit')) { sessionStorage.setItem('hocoVisit', '1'); localStorage.setItem('hocoVisits', visits); } } catch (e) { }
  function show() {
    if (shown || snoozed() || (!evt && !iosSafari)) return; shown = true;
    const css = document.createElement('style');
    css.textContent = `.a2hs{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:80;width:min(520px,calc(100% - 24px));display:flex;align-items:center;gap:12px;padding:12px 12px 12px 14px;border-radius:16px;background:#1a2a44;color:#fff;box-shadow:0 18px 50px rgba(0,0,0,.35);font-family:Inter,system-ui,sans-serif;animation:a2up .3s ease}
      @keyframes a2up{from{transform:translate(-50%,30px);opacity:0}}
      .a2hs img{width:44px;height:44px;border-radius:11px;flex:none}
      .a2hs div{flex:1;min-width:0;line-height:1.3}.a2hs b{display:block;font-size:15px}.a2hs small{display:block;font-size:12.5px;opacity:.8}
      .a2hs button{height:38px;border-radius:999px;border:0;font:800 13px Inter,system-ui;cursor:pointer;flex:none}
      .a2hs .go{padding:0 16px;background:#fff;color:#1a2a44}.a2hs .x{width:34px;background:rgba(255,255,255,.12);color:#fff;font-size:16px}
      .a2hs-steps{position:fixed;inset:0;z-index:90;display:grid;place-items:end center;background:rgba(7,13,22,.5);padding:12px;padding-bottom:calc(12px + env(safe-area-inset-bottom))}
      .a2hs-steps section{width:min(460px,100%);background:#fff;color:#1f2937;border-radius:18px;padding:18px 18px 14px;font-family:Inter,system-ui,sans-serif}
      .a2hs-steps h2{margin:0 0 10px;font-size:18px}.a2hs-steps ol{margin:0;padding-left:20px;line-height:1.6;font-size:15px}
      .a2hs-steps svg{vertical-align:-3px;color:#2c6092}.a2hs-steps button{margin-top:14px;width:100%;height:44px;border:0;border-radius:12px;background:#2c6092;color:#fff;font:800 14px Inter,system-ui}`;
    document.head.append(css);
    const bar = document.createElement('div'); bar.className = 'a2hs'; bar.setAttribute('role', 'dialog'); bar.setAttribute('aria-label', 'Add HOCO to your home screen');
    bar.innerHTML = '<img src="icons/icon-192.png" alt=""><div><b>Add HOCO to your home screen</b><small>Storm outlooks in one tap, full screen like an app' + (evt ? ', with storm alerts' : '') + '</small></div><button class="go" type="button">Add</button><button class="x" type="button" aria-label="Not now">✕</button>';
    document.body.append(bar);
    const done = () => { bar.remove(); try { localStorage.setItem(KEY, Date.now()); } catch (e) { } };
    bar.querySelector('.x').onclick = done;
    bar.querySelector('.go').onclick = async () => {
      if (evt) { evt.prompt(); try { await evt.userChoice; } catch (e) { } evt = null; done(); return; }
      const share = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4m0 0L8 8m4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>';
      const sh = document.createElement('div'); sh.className = 'a2hs-steps';
      sh.innerHTML = `<section role="dialog" aria-label="How to add HOCO"><h2>Add HOCO to your home screen</h2><ol><li>Tap ${share} <b>Share</b> in Safari's toolbar.</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>. HOCO then opens from its own icon, full screen.</li></ol><button type="button">Got it</button></section>`;
      sh.onclick = (e) => { if (e.target === sh || e.target.tagName === 'BUTTON') { sh.remove(); done(); } };
      document.body.append(sh);
    };
  }
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); evt = e; if (visits >= 2) show(); else setTimeout(show, 25000); });
  if (iosSafari) { if (visits >= 2) setTimeout(show, 4000); else setTimeout(show, 25000); }
  addEventListener('appinstalled', () => { try { localStorage.setItem(KEY, Date.now() + 3650 * 864e5); } catch (e) { } document.querySelector('.a2hs')?.remove(); });
})();
