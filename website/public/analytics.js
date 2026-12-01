// Asuito analytics, on public pages only.
//
// px.js reports the full page address, and /admin (which keeps a sign-in) and /join
// (whose links carry a private team code) are on this same site. So this file:
// - starts px.js only on gruntzfit.com (never on previews), and only on the pages below
// - cleans the address on page views and custom events
// - drops any other report with an unexpected address, because px.js doesn't let a
//   hook change the address on those
//
// px.js is a copy hosted here, so a change on Asuito can't run on this site.
(function () {
  var PAGES = /^\/(?:(?:es|support|privacy-policy|terms-of-use)\/?|(?:tools|training|fitness-tests|reference|heritage)(?:\/[a-z0-9-]+)*\/?)?$/;
  var CAMPAIGN = /^utm_(?:source|medium|campaign|term|content)$/;
  // Ad networks add these to links. They're removed from page views, but reports with them
  // are kept: without this, App Store clicks from ad visitors would be lost.
  var AD_CLICK = /^(?:fbclid|gclid|gbraid|wbraid|msclkid|ttclid)$/;

  function parse(value) {
    try { return new URL(value); } catch (e) { return null; }
  }

  function isPublic(url) {
    return !!url && url.origin === 'https://gruntzfit.com' && PAGES.test(url.pathname);
  }

  // True only for a public page with a plain #section link and known settings.
  function isSafe(url) {
    if (!isPublic(url) || !/^(?:#[A-Za-z0-9_-]{0,80})?$/.test(url.hash)) return false;
    var ok = true;
    url.searchParams.forEach(function (value, key) {
      if (!CAMPAIGN.test(key) && !AD_CLICK.test(key)) ok = false;
    });
    return ok;
  }

  function clean(url) {
    var out = new URL(url.origin + url.pathname);
    url.searchParams.forEach(function (value, key) {
      if (CAMPAIGN.test(key)) out.searchParams.set(key, value);
    });
    return out.href;
  }

  window.gruntzBeforeSend = function (kind, data) {
    var url = parse(data.url);
    if (kind !== 'event') return isSafe(url) ? data : null;
    if (!isPublic(url)) return null;
    var from = parse(data.referrer);
    data.url = clean(url);
    data.referrer = from ? from.origin + (from.origin !== url.origin || isPublic(from) ? from.pathname : '/') : '';
    return data;
  };

  if (!isPublic(parse(window.location.href))) return;

  window.spx = window.spx || function () { (window.spx.q = window.spx.q || []).push(arguments); };
  var tag = document.createElement('script');
  tag.src = '/px.js';
  tag.async = true;
  // The site token is public. It only says which site a report is for.
  tag.setAttribute('data-token', '567696c74745d8896379c28292f59a21');
  tag.setAttribute('data-api', 'https://asuito.com/api/px');
  tag.setAttribute('data-before-send', 'gruntzBeforeSend');
  tag.setAttribute('data-inline-forms', 'off');
  document.head.appendChild(tag);
})();
