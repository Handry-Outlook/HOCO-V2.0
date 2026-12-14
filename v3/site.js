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
        <a href="map.html" id="fullLink"${cur('map')} title="The full HOCO map: AI HOCO, every run, compare, export">${MAP}<span class="lbl-long">Full map</span></a>
      </div>
      ${nav.dataset.region ? `<label class="sr" for="region">Region</label><select class="regsel" id="region">
        ${['England', 'Scotland', 'France', 'Germany', 'Poland', 'Baltics'].map(r => `<option value="${r}">${r}</option>`).join('')}</select>` : ''}
    </div>`;
    // short "Obs" label on phones
    const mq = matchMedia('(max-width:640px)'), short = () => nav.querySelectorAll('.lbl-short').forEach(e => e.hidden = !mq.matches);
    short(); mq.addEventListener?.('change', short);
  }
  const foot = document.querySelector('footer.site');
  if (foot) foot.innerHTML = '© Handry Outlook <a href="home.html">HOCO</a>|<a href="map.html">Full map</a>|<a href="scorecard.html">Accuracy</a>|<a href="developers.html">Developers</a>|<a href="privacy.html">Privacy</a>|<a href="../classic.html">Classic site</a>';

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
      badge.textContent = days.size; badge.hidden = false; badge.classList.toggle('on', days.size > 0);
      badge.title = days.size ? `${days.size} forecaster outlook${days.size > 1 ? 's' : ''} ahead` : 'No forecaster outlooks ahead';
    }).catch(() => { });
  }
})();
