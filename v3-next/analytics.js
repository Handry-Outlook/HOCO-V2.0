// Google Analytics (GA4), loaded only after the visitor allows "Measurement" in the cookie box.
// Consent lives in localStorage 'hocoConsent' ({stats, ads}), written by the map's cookie box (extras.js).
// Only the top-level page counts a visit: the map inside map.html / home.html, and HOCO embedded on other
// sites, run in an iframe and are skipped, so nothing is counted twice and embeds never set cookies.
(function () {
  var ID = 'G-TKT4GTFBNM';
  if (window.top !== window) return;
  function consent() { try { return JSON.parse(localStorage.getItem('hocoConsent') || 'null') || {}; } catch (e) { return {}; } }
  var loaded = false;
  function gtag() { window.dataLayer.push(arguments); }
  function apply() {
    var c = consent();
    if (!c.stats) {
      window['ga-disable-' + ID] = true;
      if (loaded) {   // withdrawn: stop and clear the Analytics cookies
        gtag('consent', 'update', { analytics_storage: 'denied' });
        document.cookie.split(';').forEach(function (k) { var n = k.split('=')[0].trim(); if (/^_ga/.test(n)) {
          var h = location.hostname; document.cookie = n + '=; Max-Age=0; path=/'; document.cookie = n + '=; Max-Age=0; path=/; domain=' + h; document.cookie = n + '=; Max-Age=0; path=/; domain=.' + h; } });
      }
      return;
    }
    window['ga-disable-' + ID] = false;
    window.dataLayer = window.dataLayer || []; window.gtag = gtag;
    var ads = c.ads ? 'granted' : 'denied';
    if (loaded) { gtag('consent', 'update', { analytics_storage: 'granted', ad_storage: ads, ad_user_data: ads, ad_personalization: ads }); return; }
    loaded = true;
    gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: ads, ad_user_data: ads, ad_personalization: ads });
    gtag('js', new Date());
    gtag('config', ID, { anonymize_ip: true });
    var s = document.createElement('script'); s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID; document.head.appendChild(s);
  }
  apply();
  // choice made in the embedded map (another document) or in this page
  window.addEventListener('storage', function (e) { if (e.key === 'hocoConsent') apply(); });
  window.addEventListener('hoco-consent', apply);
})();
