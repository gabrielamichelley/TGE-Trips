/* =====================================================================
   TGE TRACKING — one shared file for every page (homepage + trip pages)
   Meta Pixel + TikTok + Microsoft Clarity + ChatGPT (OpenAI Ads) events, all in one place.

   ChatGPT Ads (OpenAI pixel GMpv6vdwPP2vMs6jrkPCXU, data source "TGE Website Pixel"):
   - order_created       = booking/purchase confirmed inside the WeTravel pop-up (real amount)
   - checkout_started    = she actually started the WeTravel checkout (tapped/typed inside it, or it
                           moved to a traveller/payment step). A Book Now click alone does NOT count.
   - custom book_now_click = Book Now clicked (only opens the WeTravel pop-up)
   - lead_created        = ANY lead: VIP pop-up, register-interest / contact forms, quiz, WeTravel inquiry
   - custom vip_signup   = VIP / mailing-list pop-up sign-ups only
   - custom checkout_engaged   = she started typing/clicking inside the WeTravel checkout
   - custom checkout_abandoned = she engaged with the checkout but closed/left without booking
   - custom brochure_download  = brochure button clicked
   - page_viewed (every page) + contents_viewed (trip pages) for reporting

   What it does
   - Tags every Clarity recording with trip, ad campaign/ad ID, source,
     and whether the visitor is inside the Instagram/Facebook app
   - ViewContent (with price) on trip pages
   - InitiateCheckout ONCE per page view when Book Now is clicked
     (no more duplicates from every button), with value + currency
   - Watches the WeTravel booking pop-up: how long it stayed open,
     whether the visitor actually typed/clicked inside it, and whether
     it moved to another step — sent to Clarity + Meta as custom events
   - Brochure buttons = "BrochureClick" (a click is not a lead yet)
   - Any form with an email = Clarity "identify", so the recording shows
     the person's name and you can match it to your lead list
   - WhatsApp / live chat clicks as Clarity events

   - Google Ads: Purchase (with value, transaction ID + enhanced
     conversions email), Begin Checkout and Lead conversions, plus the
     standard GA4-style events (begin_checkout / generate_lead / purchase)

   Debug: open any page with ?tgedebug=1 and watch the browser console.
   In debug mode EVERY message the WeTravel pop-up sends is printed, so a
   test booking shows exactly which step messages WeTravel emits.
   ===================================================================== */
(function () {
  'use strict';
  if (window.__tgeTracking) return;
  window.__tgeTracking = true;

  var DEBUG = /[?&]tgedebug=1/.test(location.search);
  function log() { if (DEBUG && window.console) console.log.apply(console, ['[TGE]'].concat([].slice.call(arguments))); }

  /* ---------- Trip config (prices in USD, per person) ----------
     Current "from" prices (twin / with-a-friend price) shown on each trip page.
     Used for ViewContent / Book Now values. Purchases use the REAL amount WeTravel reports. */
  var path = location.pathname.toLowerCase();
  var TRIPS = {
    maldives: { id: '0360814720', name: 'Maldives Girls Retreat', value: 1999 },
    bali:     { id: '6779947278', name: 'ISLAND LIFE Bali',       value: 649 },
    komodo:   { id: '9867630528', name: 'Becoming HER Komodo',    value: 1199 }
  };
  var tripKey = path.indexOf('maldives') > -1 ? 'maldives'
              : path.indexOf('bali') > -1 ? 'bali'
              : path.indexOf('komodo') > -1 ? 'komodo' : null;
  var trip = tripKey ? TRIPS[tripKey] : null;
  var pageType = trip ? 'trip' : (path === '/' || path.indexOf('index') > -1 ? 'home' : 'other');

  /* ---------- Safe wrappers ---------- */
  function clarity() { try { if (window.clarity) window.clarity.apply(null, arguments); } catch (e) {} }
  function fb() { try { if (window.fbq) window.fbq.apply(null, arguments); } catch (e) {} }
  function tt(evt, data) { try { if (window.ttq && window.ttq.track) window.ttq.track(evt, data || {}); } catch (e) {} }
  /* TikTok's current event format: a "contents" list (top-level content_id is deprecated -> "Missing content_id" warning) */
  function ttData(id, name, value, cur) {
    return { contents: [{ content_id: String(id || ''), content_type: 'product', content_name: name || '' }], content_type: 'product', value: Number(value) || 0, currency: cur || 'USD' };
  }
  /* Google Ads conversion tracking (Google Ads > Goals > Conversions).
     purchaseLabel  = "Purchase" conversion action (primary - what bidding optimises for)
     checkoutLabel  = "Begin Checkout" action (set as SECONDARY in Google Ads) - paste label when created
     leadLabel      = "Lead" action (set as SECONDARY) - paste label when created
     The Google tag itself is loaded in each page's <head>; this only loads it if a page is missing it. */
  var GADS = { id: 'AW-18590926472', purchaseLabel: '3800CP2I3b0dEIiN7KBF', checkoutLabel: 'a10UCIuCs74dEIiN7KBF', leadLabel: 'vmbQCMe7tL4dEIiN7KBF' };
  if (GADS.id) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    if (!window.__tgeGtag) {
      window.__tgeGtag = 1;
      window.gtag('js', new Date()); window.gtag('config', GADS.id, { allow_enhanced_conversions: true });
      var gs = document.createElement('script'); gs.async = true; gs.src = 'https://www.googletagmanager.com/gtag/js?id=' + GADS.id; document.head.appendChild(gs);
    }
  }
  var GA4_ID = 'G-LV64L0C6KV'; if (window.gtag && !window.__tgeGA4) { window.__tgeGA4 = 1; window.gtag('config', GA4_ID); }  function gads(label, data) { try { if (GADS.id && label && window.gtag) window.gtag('event', 'conversion', Object.assign({ send_to: GADS.id + '/' + label }, data || {})); log('google ads conversion', label, data); } catch (e) {} }
  /* GA4-style event (shows in Google tag diagnostics; also usable if GA4 is linked later) */
  function gev(name, data) { try { if (window.gtag) window.gtag('event', name, Object.assign({ send_to: [GADS.id, GA4_ID] }, data || {})); log('google event', name, data); } catch (e) {} }
  function gItems(id, name, value) { return [{ item_id: String(id || ''), item_name: name || '', item_category: 'Group Trip', price: Number(value) || 0, quantity: 1 }]; }
  /* remove a saved value */
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function cEvent(name) { clarity('event', name); log('clarity event', name); }
  function cTag(k, v) { if (v === undefined || v === null || v === '') return; clarity('set', k, String(v).slice(0, 255)); log('clarity tag', k, v); }
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } }

  /* ---------- ChatGPT Ads (OpenAI) Measurement Pixel ----------
     Loader + init exactly as given in OpenAI Ads Manager (Conversions > Data sources). */
  var OAI_PIXEL = 'GMpv6vdwPP2vMs6jrkPCXU';
  !function (w, d, s, u) {
    if (w.oaiq) return;
    var q = function () { q.q.push(arguments); };
    q.q = []; w.oaiq = q;
    var j = d.createElement(s); j.async = 1; j.src = u;
    var f = d.getElementsByTagName(s)[0]; f.parentNode.insertBefore(j, f);
  }(window, document, 'script', 'https://bzrcdn.openai.com/sdk/oaiq.min.js');
  /* OpenAI amounts are whole numbers in cents: $1,999.00 -> 199900 */
  function cents(v) { var n = Math.round((Number(v) || 0) * 100); return n > 0 ? n : 0; }
  function oaiContents(id, name, value, cur) {
    var d = { type: 'contents' };
    if (id || name) {
      var item = { id: String(id || ''), name: name || '', content_type: 'product', quantity: 1 };
      if (cents(value)) { item.amount = cents(value); item.currency = cur || 'USD'; }
      d.contents = [item];
    }
    if (cents(value)) { d.amount = cents(value); d.currency = cur || 'USD'; }
    return d;
  }
  function oai(eventName, data, opts) {
    try { if (opts) window.oaiq('measure', eventName, data, opts); else window.oaiq('measure', eventName, data); log('openai', eventName, data, opts || ''); } catch (e) {}
  }
  function oaiCustom(name, eventId) {
    var o = { custom_event_name: name }; if (eventId) o.event_id = eventId;
    oai('custom', { type: 'custom' }, o);
  }
  /* ---------- Customer matching (email + phone + name), shared by every ad platform ----------
     Starts only when she submits a form or WeTravel passes on her checkout details.
     - Meta, TikTok, Google Ads + GA4: their own tags SHA-256 hash the details in the browser before sending.
     - ChatGPT Ads: we hash here, following OpenAI's rules (it never hashes for us).
     - Between visits only the HASHES are kept in her browser ('tge_id'), never the readable details. They let
       a returning lead's later page views, checkouts and bookings be matched too.
     Google only uses names together with a postcode + country (we don't ask for those), so it gets email + phone. */
  var PIXELS = ['1713039786496101', '1464656837954144'];
  var EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  function normEmail(v) { v = String(v || '').trim().toLowerCase(); return EMAIL_RE.test(v) ? v : ''; }
  /* Digits with country code, no "+" or leading zeros. Without a country code (+ or 00) we can't know the country, so it is skipped. */
  function normPhone(v) {
    v = String(v || '').trim().replace(/\(0\)/g, '');
    if (!/^(\+|00)/.test(v)) return '';
    v = v.replace(/\D/g, '').replace(/^0+/, '');
    return /^\d{8,15}$/.test(v) ? v : '';
  }
  /* Lowercase, no spaces or punctuation; accents stay (José -> josé) */
  function normName(v) { return String(v || '').toLowerCase().replace(/[\s!-\/:-@\[-`{-~]/g, ''); }
  function makePerson(email, phone, first, last, full) {
    if (!first && full) { var w = String(full).trim().split(/\s+/); first = w.shift(); last = last || w.join(' '); }
    return { em: normEmail(email), ph: normPhone(phone), fn: normName(first), ln: normName(last) };
  }
  function sha(v) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    });
  }
  /* saved = { m: {em, ph, fn, ln} (Meta + OpenAI format), gp: phone hashed with "+" (Google/TikTok format), x: hashed customer ID } */
  var saved = {};
  try { saved = JSON.parse(ls('tge_id') || '{}') || {}; } catch (e) { saved = {}; }
  if (!saved.m || !/^[a-f0-9]{64}$/.test(saved.m.em || '')) saved = {};

  function oaiInit() {
    var o = { pixelId: OAI_PIXEL }, m = saved.m;
    if (DEBUG) o.debug = true;
    if (m) {
      o.user = { email_sha256: m.em, external_id_sha256: saved.x };
      if (m.ph) o.user.phone_number_sha256 = m.ph;
      if (m.fn) o.user.first_name_sha256 = m.fn;
      if (m.ln) o.user.last_name_sha256 = m.ln;
    }
    try { window.oaiq('init', o); } catch (e) {}
  }

  var person = {}, personSig = '';            // readable details: this page only, never saved
  function identify(p) {
    if (!p || !p.em) return Promise.resolve();
    if (person.em !== p.em) person = {};       // someone else's details: don't mix two people
    ['em', 'ph', 'fn', 'ln'].forEach(function (k) { if (p[k]) person[k] = p[k]; });
    var now = { em: person.em, ph: person.ph, fn: person.fn, ln: person.ln }, sig = JSON.stringify(now);
    if (sig !== personSig) {
      personSig = sig;
      var meta = {}, k;
      for (k in now) if (now[k]) meta[k] = now[k];
      PIXELS.forEach(function (id) { fb('init', id, meta); });
      var tk = { email: now.em }, g = { email: now.em };
      if (now.ph) { tk.phone_number = '+' + now.ph; g.phone_number = '+' + now.ph; }
      try { if (window.ttq && window.ttq.identify) window.ttq.identify(tk); } catch (e) {}
      try { if (window.gtag) window.gtag('set', 'user_data', g); } catch (e) {}
    }
    if (!(window.crypto && crypto.subtle && window.TextEncoder)) return Promise.resolve();
    var hashed = sha(now.em).then(function (em) {
      return Promise.all([
        now.ph ? sha(now.ph) : '', now.fn ? sha(now.fn) : '', now.ln ? sha(now.ln) : '',
        now.ph ? sha('+' + now.ph) : '', sha('lead_' + em.slice(0, 16))      // same ID as "Clarity ID" in the lead sheet
      ]).then(function (h) {
        var same = saved.m && saved.m.em === em, old = same ? saved.m : {};
        var m = { em: em }, ph = h[0] || old.ph, fn = h[1] || old.fn, ln = h[2] || old.ln;
        if (ph) m.ph = ph; if (fn) m.fn = fn; if (ln) m.ln = ln;
        saved = { m: m, gp: h[3] || (same && saved.gp) || '', x: h[4] };
        ls('tge_id', JSON.stringify(saved));
        lsDel('tge_em'); lsDel('tge_ph');
        oaiInit();
      });
    }).catch(function () {});
    /* never hold an event back for more than ~0.8s */
    return Promise.race([hashed, new Promise(function (r) { setTimeout(r, 800); })]);
  }

  /* Returning lead: use the saved hashes from the very first event (Meta does the same in each page's <head>) */
  oaiInit();
  if (saved.m) {
    try { if (window.gtag) window.gtag('set', 'user_data', saved.gp ? { sha256_email_address: saved.m.em, sha256_phone_number: saved.gp } : { sha256_email_address: saved.m.em }); } catch (e) {}
    try { if (window.ttq && window.ttq.identify) window.ttq.identify(saved.gp ? { email: saved.m.em, phone_number: saved.gp } : { email: saved.m.em }); } catch (e) {}
  } else if (ls('tge_em')) {
    identify(makePerson(ls('tge_em'), ls('tge_ph')));      // one-off: replace the old readable copy with hashes
  }

  /* ---------- Server-to-server copy for ChatGPT Ads (Conversions API) ----------
     Leads travel with the form itself; bookings are posted to the same TGE Lead Collector (Apps Script), already hashed.
     Same event ID as the pixel, so OpenAI keeps one and drops the copy. The API key lives only in Apps Script. */
  function cookie(n) { try { var m = document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : ''; } catch (e) { return ''; } }
  function matchExtras() {
    return { _oai: '1', _ts: String(Date.now()), _oppref: cookie('__oppref'), _obref: cookie('__obref'), _ua: String(navigator.userAgent || '').slice(0, 500) };
  }
  function relayOrder(eid, order) {
    try {
      if (!window.TGE_LEAD_ENDPOINT || !window.fetch) return;
      var c = (order.contents && order.contents[0]) || {}, m = saved.m || {};
      var f = Object.assign(matchExtras(), {
        _event: 'order', _ajax: '1', _page: location.origin + location.pathname, _eid: eid,
        _amount: String(order.amount || 0), _currency: order.currency || 'USD', _qty: String(c.quantity || 1),
        _trip_id: c.id || '', _trip: c.name || '',
        _h_em: m.em || '', _h_ph: m.ph || '', _h_fn: m.fn || '', _h_ln: m.ln || '', _h_x: saved.x || ''
      });
      fetch(window.TGE_LEAD_ENDPOINT, { method: 'POST', mode: 'no-cors', keepalive: true, body: new URLSearchParams(f) }).catch(function () {});
      log('order relayed to server', eid);
    } catch (e) {}
  }

  oai('page_viewed', { type: 'contents' });

  /* Clarity loads async — make sure calls queue even before it arrives */
  window.clarity = window.clarity || function () { (window.clarity.q = window.clarity.q || []).push(arguments); };

  /* ---------- Who / where from (stored for the whole visit) ---------- */
  var qs = {};
  location.search.replace(/^\?/, '').split('&').forEach(function (p) {
    var kv = p.split('='); if (kv[0]) { try { qs[decodeURIComponent(kv[0])] = decodeURIComponent((kv[1] || '').replace(/\+/g, ' ')); } catch (e) {} }
  });
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach(function (k) {
    if (qs[k]) ss('tge_' + k, qs[k]);
  });
  if (qs.fbclid) ss('tge_fbclid', '1');

  /* ---------- One source per booking and lead (remembered 30 days in her browser) ----------
     Every arrival from outside the site is sorted into ONE channel (Meta Ads, Google Ads,
     ChatGPT Ads, Email, Social, Search, AI chat, Website link). Moving around the site, coming
     back from WeTravel or typing the address in doesn't replace the channel she last came from.
     Booking rule: the LAST AD SHE CLICKED in the past 30 days owns the booking, and only that ad
     platform is told about it, so one booking is never claimed by two or three platforms.
     No ad click in 30 days (email, Instagram, Google search, direct...) = no ad platform gets it.
     Google Analytics always records every booking and lead with where she came from (came_from,
     first_came_from, ad_platform), so there is one place to see the real source.
     Set ONE_PLATFORM_PER_BOOKING to false to go back to telling every platform about every booking. */
  var ONE_PLATFORM_PER_BOOKING = true;
  var ATTR_DAYS = 30, DAY_MS = 86400000;
  function lsJSON(k, v) {
    if (v === undefined) { try { return JSON.parse(ls(k) || 'null'); } catch (e) { return null; } }
    ls(k, JSON.stringify(v));
  }
  function refHost() {
    try {
      var h = document.referrer ? new URL(document.referrer).hostname.toLowerCase().replace(/^www\./, '') : '';
      return /(^|\.)thatgirlexperiences\.com$|(^|\.)wetravel\.com$|(^|\.)tri\.ps$/.test(h) ? 'self' : h;
    } catch (e) { return ''; }
  }
  function touchNow() {
    var s = String(qs.utm_source || '').toLowerCase(), m = String(qs.utm_medium || '').toLowerCase(), c = qs.utm_campaign || '';
    var paid = /^(paid|cpc|ppc|paid_?social|paidsocial|ads?|display)$/.test(m);
    var h = refHost();
    if (h === 'self' && !s && !qs.gclid && !qs.oppref) return null;   // moving around the site / back from WeTravel
    if (qs.gclid || qs.gbraid || qs.wbraid || (/google/.test(s) && paid)) return { ch: 'Google Ads', ad: 'google', c: c };
    if (/chatgpt_ads|openai/.test(s) || (/chatgpt/.test(s) && paid) || qs.oppref) return { ch: 'ChatGPT Ads', ad: 'chatgpt', c: c };
    if (qs.ttclid || (/tiktok/.test(s) && paid)) return { ch: 'TikTok Ads', ad: 'tiktok', c: c };
    if (paid && /^(fb|ig|an|th|msg|meta|facebook|instagram|threads|messenger)/.test(s)) return { ch: 'Meta Ads', ad: 'meta', c: c };
    if (/e-?mail|newsletter/.test(m) || /^(sender|newsletter|email)$/.test(s)) return { ch: 'Email', c: c };
    if (/social/.test(m) || /^(ig|fb|instagram|facebook|tiktok|threads|linktree|manychat)$/.test(s)) return { ch: 'Social (not ads)', c: s || h };
    if (s || m) return { ch: (s || '?') + ' / ' + (m || '?'), c: c };
    if (/instagram|facebook|fb\.|tiktok|threads|pinterest|many\.chat|linktr/.test(h)) return { ch: 'Social (not ads)', c: h };
    if (/(^|\.)google\.|bing\.|yahoo\.|duckduckgo|ecosia|baidu|yandex/.test(h)) return { ch: 'Search (not ads)', c: h };
    if (/chatgpt|openai|perplexity|gemini|claude\.ai|copilot/.test(h)) return { ch: 'AI chat (not ads)', c: h };
    if (h && h !== 'self') return { ch: 'Website link', c: h };
    return null;                                                    // typed in / bookmark: keep what we had
  }
  (function rememberTouch() {
    var t = touchNow();
    if (!t) return;
    t.at = Date.now();
    lsJSON('tge_touch_last', t);
    if (!lsJSON('tge_touch_first')) lsJSON('tge_touch_first', t);
    if (t.ad) lsJSON('tge_ad_last', t);
  })();
  function fresh(x) { return x && x.at && Date.now() - x.at < ATTR_DAYS * DAY_MS ? x : null; }
  /* Where she came from, for reports (GA4 events, the lead sheet, Clarity) */
  function attribution() {
    var last = fresh(lsJSON('tge_touch_last')), first = lsJSON('tge_touch_first'), ad = fresh(lsJSON('tge_ad_last'));
    return {
      came_from: last ? last.ch : 'Direct',
      first_came_from: first ? first.ch : (last ? last.ch : 'Direct'),
      ad_platform: ad ? ad.ch : 'No ad click',
      ad_campaign: ad ? String(ad.c || '').slice(0, 100) : '',
      ad_click_days_ago: ad ? String(Math.floor((Date.now() - ad.at) / DAY_MS)) : ''
    };
  }
  /* Should this ad platform be told about the booking? */
  function owns(platform) {
    if (!ONE_PLATFORM_PER_BOOKING) return true;
    var ad = fresh(lsJSON('tge_ad_last'));
    return !!ad && ad.ad === platform;
  }

  var ua = navigator.userAgent || '';
  var inApp = /Instagram/i.test(ua) ? 'instagram' : /FBAN|FBAV|FB_IAB/i.test(ua) ? 'facebook' : /TikTok|musical_ly|Bytedance/i.test(ua) ? 'tiktok' : 'no';
  var src = ss('tge_utm_source') || (document.referrer ? document.referrer.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] : 'direct');

  cTag('page_type', pageType);
  cTag('trip', trip ? trip.name : 'none');
  cTag('in_app_browser', inApp);
  cTag('traffic_source', src);
  cTag('paid', ss('tge_utm_medium') === 'paid' || ss('tge_fbclid') ? 'yes' : 'no');
  cTag('ad_campaign_id', ss('tge_utm_campaign'));
  cTag('ad_set_id', ss('tge_utm_term'));
  cTag('ad_id', ss('tge_utm_content'));

  /* ---------- ViewContent on trip pages ---------- */
  function tripData(extra) {
    var d = { content_type: 'product', content_category: 'Group Trip', currency: 'USD' };
    if (trip) { d.content_ids = [trip.id]; d.content_name = trip.name; if (trip.value) d.value = trip.value; }
    for (var k in extra) d[k] = extra[k];
    return d;
  }
  if (trip) {
    fb('track', 'ViewContent', tripData());
    tt('ViewContent', ttData(trip.id, trip.name, trip.value));
    oai('contents_viewed', oaiContents(trip.id, trip.name, trip.value));
  }

  /* ---------- Click tracking (one delegated listener) ---------- */
  var icSent = false, bookClicks = 0;

  function isBook(el) {
    return el.closest('.wtrvl-checkout_button, a[href*="wetravel.com/trips"], a[href*="wetravel.com/checkout"], a[href*="tri.ps/"], [data-book-now]');
  }

  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t) return;

    var b = isBook(t);
    if (b) {
      bookClicks++;
      var where = b.id || String(b.className || '').split(' ').slice(-1)[0] || 'button';
      cEvent('book_now_click');
      cTag('book_button', where);
      cTag('clicked_book', 'yes');
      clarity('upgrade', 'book_now_click');            // keep this recording
      if (!icSent) {
        icSent = true;
        fb('track', 'InitiateCheckout', tripData({ num_items: 1 }));
        tt('InitiateCheckout', ttData(trip && trip.id, trip && trip.name, trip && trip.value));
        gads(GADS.checkoutLabel, { value: trip && trip.value ? trip.value : 0, currency: 'USD' });
        gev('begin_checkout', { value: trip && trip.value ? trip.value : 0, currency: 'USD', items: gItems(trip && trip.id, trip && trip.name, trip && trip.value) });
        /* ChatGPT: a Book Now click only opens the pop-up, so it is a custom event, not checkout_started */
        oaiCustom('book_now_click');
      } else {
        fb('trackCustom', 'BookNowRepeatClick', { clicks: bookClicks, content_name: trip ? trip.name : '' });
      }
      return;
    }

    if (t.closest('.wtrvl-download_brochure_button')) {
      cEvent('brochure_click');
      fb('trackCustom', 'BrochureClick', tripData());
      oaiCustom('brochure_download');
      return;
    }

    var a = t.closest('a[href]');
    if (a) {
      var h = a.getAttribute('href') || '';
      if (/wa\.me|whatsapp/i.test(h)) { cEvent('whatsapp_click'); return; }
      if (/instagram\.com/i.test(h)) { cEvent('instagram_click'); return; }
      if (/^mailto:/i.test(h)) { cEvent('email_click'); return; }
    }
  }, true);

  /* Tawk.to live chat opened */
  window.Tawk_API = window.Tawk_API || {};
  var prevChat = window.Tawk_API.onChatStarted;
  window.Tawk_API.onChatStarted = function () { cEvent('live_chat_started'); fb('track', 'Contact', { content_name: 'Live chat' }); if (prevChat) try { prevChat.apply(this, arguments); } catch (e) {} };

  /* ---------- WeTravel booking pop-up watcher ----------
     The WeTravel checkout opens as an iframe on top of our page. We can't
     see inside it (it's WeTravel's site), but we CAN see: when it opens,
     whether the visitor taps inside it, if it loads a new step, and how
     long it stays open before they close it. */
  var co = null; // current checkout session
  var oaiEngagedSent = false, oaiAbandonSent = false;
  /* ChatGPT: once per page view, when she starts interacting with / filling in the WeTravel checkout */
  function oaiEngaged() {
    if (oaiEngagedSent) return; oaiEngagedSent = true;
    oai('checkout_started', oaiContents(trip && trip.id, trip ? trip.name : 'Group Trip', trip && trip.value));
    oaiCustom('checkout_engaged');
  }
  function bucket(s) { return s < 10 ? '0-10s' : s < 30 ? '10-30s' : s < 60 ? '30-60s' : s < 180 ? '1-3min' : s < 600 ? '3-10min' : '10min+'; }

  function onCheckoutOpen(iframe) {
    if (co && co.iframe === iframe) return;
    co = { iframe: iframe, t0: Date.now(), loads: 0, engaged: false, closedSent: false };
    cEvent('checkout_opened');
    iframe.addEventListener('load', function () {
      if (!co || co.iframe !== iframe) return;
      co.loads++;
      if (co.loads === 2) { cEvent('checkout_next_step'); fb('trackCustom', 'CheckoutNextStep', tripData()); }
      if (co.loads === 3) { cEvent('checkout_step_3'); fb('trackCustom', 'CheckoutStep3', tripData()); }
    });
    log('checkout opened');
  }

  function onCheckoutClose() {
    if (!co || co.closedSent) return;
    co.closedSent = true;
    var secs = Math.round((Date.now() - co.t0) / 1000);
    cEvent('checkout_closed');
    cTag('checkout_time', bucket(secs));
    cTag('checkout_engaged', co.engaged ? 'yes' : 'no');
    fb('trackCustom', 'CheckoutClosed', tripData({ seconds_open: secs, engaged: co.engaged ? 1 : 0 }));
    /* ChatGPT: she started filling in the checkout but closed it / left without booking */
    if (co.engaged && !purchaseSent && !oaiAbandonSent) { oaiAbandonSent = true; oaiCustom('checkout_abandoned'); }
    log('checkout closed after', secs, 's engaged:', co.engaged);
    co = null;
  }

  function isWTFrame(n) { return n && n.tagName === 'IFRAME' && /wetravel/i.test(n.src || n.getAttribute('src') || ''); }
  function frameVisible(f) { if (!f.isConnected) return false; var r = f.getBoundingClientRect(); var st = getComputedStyle(f); return r.width > 50 && r.height > 50 && st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0'; }

  /* Visitor tapped into the pop-up = window loses focus to the iframe */
  window.addEventListener('blur', function () {
    setTimeout(function () {
      var ae = document.activeElement;
      if (co && ae === co.iframe && !co.engaged) {
        co.engaged = true;
        cEvent('checkout_interacted');
        fb('trackCustom', 'CheckoutEngaged', tripData());
        tt('AddToCart', ttData(trip && trip.id, trip && trip.name, trip && trip.value));
        gev('checkout_engaged', { value: trip && trip.value ? trip.value : 0, currency: 'USD', trip: trip ? trip.name : '' });
        oaiEngaged();
        log('checkout engaged');
      }
    }, 0);
  });

  function scan() {
    var frames = document.querySelectorAll('iframe');
    var open = null;
    for (var i = 0; i < frames.length; i++) if (isWTFrame(frames[i]) && /checkout/i.test(frames[i].src) && frameVisible(frames[i])) open = frames[i];
    if (open) onCheckoutOpen(open); else if (co) onCheckoutClose();
  }
  if (window.MutationObserver) {
    new MutationObserver(function () { setTimeout(scan, 50); })
      .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'src'] });
  }
  setInterval(scan, 1500);
  window.addEventListener('pagehide', onCheckoutClose);

  /* Messages the WeTravel widget sends to our page.
     - "bookNowClicked"  -> Meta "Book Now Button Click" (same name as before,
       so your "Maldives - Book Now Click" custom conversion keeps working)
     - "bookingConfirmed" -> Meta Purchase with the real amount (this is what
       your Sales campaigns optimise for)
     - anything else is saved on the Clarity recording so we learn the steps */
  var purchaseSent = false, wtSeen = {};
  function isWTOrigin(o) { return /(^|\.)wetravel\.com$/i.test(String(o || '').replace(/^https?:\/\//, '').replace(/:\d+$/, '')); }
  /* WeTravel has used a few message shapes over time: {type}, {event}, {action}, {name},
     sometimes nested in {data:{...}} or sent as a JSON string. Flatten them all. */
  function unwrap(d) {
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (x) { d = { type: d.slice(0, 60) }; } }
    if (!d || typeof d !== 'object') return null;
    var inner = d.data || d.payload || d.detail;
    if (typeof inner === 'string') { try { inner = JSON.parse(inner); } catch (x) { inner = null; } }
    var out = {}, k;
    if (inner && typeof inner === 'object') for (k in inner) out[k] = inner[k];
    for (k in d) if (k !== 'data' && k !== 'payload' && k !== 'detail') out[k] = d[k];
    out.type = String(d.type || d.event || d.action || d.name || d.eventName || (inner && (inner.type || inner.event || inner.name)) || 'unknown');
    return out;
  }
  function norm(t) { return String(t).toLowerCase().replace(/[^a-z]/g, ''); }
  /* Her details, if WeTravel's message includes them (d.name is the message name, so it is not used) */
  function pickPerson(d) {
    var b = d.buyer || d.customer || {};
    if (typeof b !== 'object') b = {};
    return makePerson(d.email || d.buyer_email || d.customer_email || b.email,
      d.phone || d.phone_number || d.buyer_phone || d.customer_phone || b.phone || b.phone_number,
      d.first_name || d.buyer_first_name || b.first_name, d.last_name || d.buyer_last_name || b.last_name,
      d.full_name || d.buyer_name || d.customer_name || b.full_name || b.name);
  }
  function matchUser(p) {
    if (!p.em) return Promise.resolve();
    clarity('identify', p.em, null, null, p.em);
    return identify(p);
  }
  var stepSent = {};

  window.addEventListener('message', function (e) {
    if (DEBUG && e.data && !/clarity|tawk|tiktok/i.test(String(e.origin))) log('postMessage from', e.origin, e.data);
    if (!isWTOrigin(e.origin)) return;
    var d = unwrap(e.data);
    if (!d) return;
    var type = d.type, n = norm(type);
    log('wetravel message', type, d);
    /* Keep a short history of WeTravel message names (no personal details) so a test booking
       can be checked afterwards: in the console (top frame) run  JSON.parse(localStorage.tge_wt_log) */
    try { var hist = JSON.parse(ls('tge_wt_log') || '[]'); hist.push([new Date().toISOString(), type, Object.keys(d).join(',')]); ls('tge_wt_log', JSON.stringify(hist.slice(-40))); } catch (x) {}
    if (!wtSeen[type]) { wtSeen[type] = 1; cEvent('wt_' + type.replace(/[^\w]/g, '_').slice(0, 40)); }
    cTag('wt_last_message', type);
    var who = pickPerson(d);

    if (n === 'booknowclicked' || n === 'wtrvlbooknowclicked') {
      fb('trackCustom', 'Book Now Button Click', { source: d.source, content_name: d.trip_title || (trip && trip.name) });
      return;
    }
    if (n === 'inquirysent' || n === 'inquirysubmitted' || n === 'leadcreated') {
      var ready = matchUser(who);
      fb('track', 'Lead', { content_name: d.trip_name || d.trip_title || (trip && trip.name), content_category: 'WeTravel inquiry' });
      tt('SubmitForm', ttData(trip && trip.id, d.trip_title || (trip && trip.name), 0));
      gads(GADS.leadLabel);
      gev('generate_lead', Object.assign({ lead_source: 'WeTravel inquiry' }, attribution()));
      ready.then(function () { oai('lead_created', { type: 'customer_action' }); });
      return;
    }
    /* ONLY WeTravel's official confirmed-booking message counts as a booking (paid/confirmed checkout).
       Book Now clicks, checkout steps, closed/abandoned checkouts and inquiries never do.
       WeTravel sends it after every real booking (verified against the Booked guests sheet, Dec 2026). */
    var isPurchase = n === 'bookingconfirmed' || n === 'wtrvlbookingconfirmed';
    if (!isPurchase) {
      /* Any checkout step message (traveler info / add-ons / payment) = she is filling in the checkout */
      if (/(payment|traveler|traveller|participant|addon|insurance|step)/.test(n)) { identify(who).then(oaiEngaged); }
      /* Checkout step messages (traveler info / add-ons / payment) - if WeTravel sends them */
      if (/payment/.test(n) && !stepSent.pay) {
        stepSent.pay = 1; matchUser(who);
        fb('track', 'AddPaymentInfo', tripData());
        tt('AddPaymentInfo', ttData(trip && trip.id, trip && trip.name, trip && trip.value));
        gev('add_payment_info', { value: trip ? trip.value : 0, currency: 'USD', items: gItems(trip && trip.id, trip && trip.name, trip && trip.value) });
      } else if (/(traveler|traveller|participant|addon|insurance|step)/.test(n) && !stepSent[n]) {
        stepSent[n] = 1; matchUser(who);
        fb('trackCustom', 'CheckoutStep', tripData({ step: type }));
      }
      return;
    }

    if (purchaseSent) return;
    purchaseSent = true;
    var tid = String(d.trip_uuid || d.trip_id || (trip && trip.id) || '');
    var rawAmt = [d.total_amount, d.amount, d.total, d.value].filter(function (x) { return x !== undefined && x !== null && x !== ''; })[0];
    var val = parseFloat(String(rawAmt === undefined ? '' : rawAmt).replace(/[^\d.]/g, '')) || 0;
    var cur = String(d.currency || 'USD').toUpperCase();
    /* Only fall back to the list price when WeTravel sends no amount at all.
       A real $0 (100%-off promo / test booking) stays $0 so it doesn't inflate revenue. */
    if (rawAmt === undefined && trip) { val = trip.value; cur = 'USD'; }
    var oid = d.order_id || d.booking_id || d.transaction_id || d.id || '';
    var key = 'tge_purchase_' + (oid || (tid + '_' + val));
    if (ss(key) || ls(key)) { log('purchase already sent'); return; }   // never count one booking twice (even after a refresh)
    ss(key, '1'); ls(key, String(Date.now()));
    var eid = 'wt_' + (oid || (tid + '_' + val + '_' + Math.floor(Date.now() / 60000)));
    var tname = d.trip_title || d.trip_name || (trip && trip.name);
    var matched = matchUser(who);
    cEvent('booking_completed');
    cTag('booked', 'yes');
    cTag('booking_value', val + ' ' + cur);
    clarity('upgrade', 'booking_completed');
    /* One booking = one ad platform: only the platform whose ad she last clicked (30 days) is told. */
    var attr = attribution();
    cTag('booking_came_from', attr.came_from);
    cTag('booking_ad_platform', attr.ad_platform);
    if (owns('meta')) fb('track', 'Purchase', tripData({ content_ids: [tid], content_name: tname, value: val, currency: cur, num_items: Number(d.travelers || d.participants || d.quantity) || 1 }), { eventID: eid });
    if (owns('tiktok')) tt('CompletePayment', Object.assign(ttData(tid, tname, val, cur), { event_id: eid }));
    if (owns('google')) gads(GADS.purchaseLabel, { value: val, currency: cur, transaction_id: eid });
    /* Google Analytics records EVERY booking with its source (the one honest list). */
    try { if (window.gtag) window.gtag('event', 'purchase', Object.assign({ send_to: owns('google') ? [GADS.id, GA4_ID] : [GA4_ID], transaction_id: eid, value: val, currency: cur, items: gItems(tid, tname, val) }, attr)); } catch (e) {}
    /* ChatGPT Ads: the booking (what the campaigns optimise for). Same event ID as Meta, so it can never count twice. */
    var oaiOrder = oaiContents(tid, tname, val, cur);
    if (oaiOrder.contents) oaiOrder.contents[0].quantity = Number(d.travelers || d.participants || d.quantity) || 1;
    if (oaiOrder.contents && oaiOrder.contents[0].amount) oaiOrder.contents[0].amount = Math.round(oaiOrder.contents[0].amount / oaiOrder.contents[0].quantity);
    if (owns('chatgpt')) matched.then(function () { oai('order_created', oaiOrder, { event_id: eid }); relayOrder(eid, oaiOrder); });
    ls('tge_last_purchase', JSON.stringify({ at: new Date().toISOString(), trip: tname, value: val, currency: cur, id: eid, came_from: attr.came_from, ad_platform: attr.ad_platform }));
    if (window.console) console.info('[TGE] Booking:', tname, val, cur, eid, '| came from:', attr.came_from, '| ad credited:', attr.ad_platform);
  });

  /* ---------- ChatGPT Ads: every lead goes through window.tgeSendLead (tge-forms.js) ----------
     VIP pop-ups, register-interest forms, contact forms and the quiz all call it, so wrapping it
     here catches every email sign-up exactly once, and only after it was actually saved. */
  function wrapLeadSender() {
    var orig = window.tgeSendLead;
    if (typeof orig !== 'function' || orig.__tgeOai) return;
    var wrapped = function (data, formId) {
      var id = String(formId || 'form'), who = null, sid = '';
      /* "Already booked" quiz answers come from existing guests: not a new lead */
      var isLead = id !== 'quiz-booked';
      try {
        if (data && data.tagName === 'FORM') data = new FormData(data);
        var isFD = typeof FormData !== 'undefined' && data instanceof FormData;
        var get = function (k) { var v = isFD ? data.get(k) : data && data[k]; return typeof v === 'string' ? v : ''; };
        var set = function (k, v) { if (isFD) data.set(k, v); else if (data) data[k] = v; };
        who = makePerson(get('email'), get('contact') || get('whatsapp') || get('phone'), get('first_name'), get('last_name'), get('name'));
        sid = get('_sid') || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
        set('_sid', sid);
        if (isLead) { var x = matchExtras(); for (var k in x) set(k, x[k]); }
        /* where she came from, saved with the lead (lead sheet "All fields" column) */
        var at = attribution(); for (var ak in at) if (at[ak]) set(ak, at[ak]);
      } catch (e) {}
      var p = orig.call(this, data, formId);
      Promise.resolve(p).then(function (r) {
        if (r && r.ok === false) return;
        return identify(who).then(function () {
          if (!isLead) return;
          var eid = 'lead_' + sid;                 // the server copy uses the same ID
          oai('lead_created', { type: 'customer_action' }, { event_id: eid });
          if (/popup/i.test(id)) oaiCustom('vip_signup', 'vip_' + eid);
        });
      }).catch(function () {});
      return p;
    };
    wrapped.__tgeOai = true;
    window.tgeSendLead = wrapped;
    log('openai lead hook ready');
  }
  wrapLeadSender();
  document.addEventListener('DOMContentLoaded', wrapLeadSender);
  window.addEventListener('load', wrapLeadSender);

  /* ---------- Forms: link the recording to the person ---------- */
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (!f || !f.querySelector) return;
    var em = f.querySelector('input[type="email"], input[name="email"], input[name*="mail"]');
    if (!em || !/\S+@\S+\.\S+/.test(em.value || '')) return;
    var nm = f.querySelector('input[name="name"], input[name*="name"], input[name="first_name"]');
    var name = nm && nm.value ? nm.value.trim() : '';
    var email = em.value.trim().toLowerCase();
    var label = (name ? name + ' · ' : '') + email;
    clarity('identify', email, null, null, label);   // shows as the visitor's name in Clarity
    var val = function (q) { var i = f.querySelector(q); return i ? i.value : ''; };
    identify(makePerson(email, val('input[type="tel"], input[name="contact"], input[name*="phone"], input[name*="whatsapp"]'),
      val('input[name="first_name"]'), val('input[name="last_name"]'), val('input[name="name"]')));
    cTag('lead', 'yes');
    cTag('lead_form', f.getAttribute('action') ? f.getAttribute('action').split('/').pop() : (f.id || f.className || 'form'));
    cEvent('lead_form_submit');
    gads(GADS.leadLabel);
    gev('generate_lead', Object.assign({ lead_source: 'website form', trip: trip ? trip.name : 'none' }, attribution()));
    clarity('upgrade', 'lead');
    log('identified', label);
  }, true);

  log('ready', { trip: tripKey, pageType: pageType, inApp: inApp, src: src });
})();
