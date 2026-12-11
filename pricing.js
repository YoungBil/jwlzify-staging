/*
 * pricing.js — client for the server-side pricing formula.
 *
 * The formula itself (stone rates, default weights, labour/profit tiers) lives
 * ONLY in the calc-price Cloudflare Worker (calc-price-worker.js) — nothing in
 * this file computes a price, so nothing sensitive is readable here. This file:
 *   - fetches live metal spot prices (public data) from the gold-price /
 *     silver-price workers, for display purposes
 *   - sends spec inputs to calc-price and returns its display numbers
 *     ({ finalPrice, metalCost, stoneCost, labourAndCraftsmanship, metalGrams,
 *     stoneCarats }); unknown metal/stone keys come back as per-item { error }
 *
 * Exposes window.JWLZ_PRICING = { spotPrices, lastQuoteMeta, fetchSpotPrices,
 * priceBatch, priceForSpec, priceDetail, KARAT_PURITY }. All pricing functions are ASYNC.
 */
(function (root) {
  'use strict';

  var KARAT_PURITY = { '14ct': 0.583, '10ct': 0.417 }; // 925 silver = 0.925 (applied inline)

  var spotPrices = {
    silverPerGram: null,
    gold10ctPerGram: null,
    gold14ctPerGram: null,
    source: 'unavailable', fetchedAt: null
  };

  // Public/diagnostic spot fetch. Quotes themselves never use these values —
  // calc-price verifies live metal feeds server-side. Require explicit USD/g metadata so
  // a stale legacy worker returning a bare numeric value cannot be accepted.
  async function fetchSpotPrices() {
    async function readVerifiedWorker(url, metal) {
      var r = await fetch(url, { cache: 'no-store' });
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error((d && d.error) || ('HTTP ' + r.status));
      if (!d || !['metals.dev','xaus.com'].includes(d.source) || d.currency !== 'USD' || d.unit !== 'g' || d.metal !== metal) {
        throw new Error('unverified ' + metal + ' spot payload');
      }
      return d;
    }

    var results = await Promise.allSettled([
      readVerifiedWorker('https://silver-price.sarkd333.workers.dev', 'silver'),
      readVerifiedWorker('https://gold-price.sarkd333.workers.dev', 'gold')
    ]);
    var silverResult = results[0], goldResult = results[1];
    var silverOk = false, goldOk = false;

    if (silverResult.status === 'fulfilled') {
      var silverPerGram = Number(silverResult.value && silverResult.value.price);
      if (silverPerGram > 0 && Number.isFinite(silverPerGram)) {
        spotPrices.silverPerGram = silverPerGram * 0.925;
        silverOk = true;
      }
    } else {
      console.warn('[Pricing] silver spot unavailable/unverified:', silverResult.reason && silverResult.reason.message);
    }

    if (goldResult.status === 'fulfilled') {
      var goldPerGram = Number(goldResult.value && goldResult.value.price);
      if (goldPerGram > 0 && Number.isFinite(goldPerGram)) {
        spotPrices.gold10ctPerGram = goldPerGram * KARAT_PURITY['10ct'];
        spotPrices.gold14ctPerGram = goldPerGram * KARAT_PURITY['14ct'];
        goldOk = true;
      }
    } else {
      console.warn('[Pricing] gold spot unavailable/unverified:', goldResult.reason && goldResult.reason.message);
    }

    if (!silverOk) spotPrices.silverPerGram = null;
    if (!goldOk) {
      spotPrices.gold10ctPerGram = null;
      spotPrices.gold14ctPerGram = null;
    }
    spotPrices.source = (silverOk && goldOk) ? 'verified-workers-usd-g' : 'unavailable';
    spotPrices.fetchedAt = new Date().toISOString();
    return spotPrices;
  }

  /* ── Server-side pricing (calc-price worker) ──
     The formula (stone rates, labour/profit tiers) lives in the calc-price
     Cloudflare Worker; this file just sends spec inputs and returns the display
     numbers. All pricing functions are ASYNC (they resolve a network call). */
  var CALC_PRICE_URL = 'https://calc-price.sarkd333.workers.dev';
  function _toWorkerItem(o) {
    return {
      jewelryType: o.jewelryType, metalType: o.metalCode, stoneType: o.stoneCode,
      metalGrams: o.grams || 0, totalCarats: o.carats || 0, userCarats: o.carats || 0,
      // The worker derives metal grams from these spec fields (its METAL WEIGHT
      // MODEL) — geometry × density; the client never computes a weight.
      deriveWeight: true,
      stoneCount: o.stoneCount || 0,
      chainStyle: o.chainStyle, lengthIn: o.lengthIn, widthMm: o.widthMm,
      pendantWidthMm: o.pendantWidthMm, pendantHeightMm: o.pendantHeightMm
    };
  }
  // Price many specs in ONE request (the collections page batches a whole category).
  // Resolves to an array aligned with `specs`; each entry is either
  // { finalPrice, metalCost, stoneCost, labourAndCraftsmanship, metalGrams,
  // stoneCarats } or { error } (unknown metal/stone keys are rejected loudly).
  async function priceBatch(specs) {
    var items = specs.map(_toWorkerItem);
    var primaryError = null;
    try {
      var res = await fetch(CALC_PRICE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: items })
      });
      var raw = await res.text();
      var data = null;
      try { data = raw ? JSON.parse(raw) : null; } catch (_) {}
      if (!res.ok) throw new Error((data && (data.error || data.detail)) || ('calc-price HTTP ' + res.status));
      if (!data || Object.prototype.toString.call(data.results) !== '[object Array]') {
        throw new Error('calc-price: malformed response');
      }
      var meta = data.meta || null;
      var sourceOk = meta && ['metals.dev', 'xaus.com'].indexOf(meta.spotSource) !== -1;
      var metaOk = sourceOk && meta.currency === 'USD' && meta.unit === 'g' && meta.spotTimestamp;
      var liveRateFailure = data.results.some(function (r) {
        return r && r.error && /live .* price unavailable|metal price unavailable/i.test(String(r.error));
      });
      if (!metaOk) throw new Error('calc-price: unverified/legacy spot response');
      if (liveRateFailure) throw new Error('calc-price: live metal price unavailable');
      root.JWLZ_PRICING.lastQuoteMeta = meta;
      return data.results;
    } catch (err) {
      primaryError = err;
      console.warn('[Pricing] calc-price unavailable; trying live client fallback:', err && err.message);
    }

    if (root.JWLZ_QUOTE_FALLBACK && root.JWLZ_DISABLE_CLIENT_PRICE_FALLBACK !== true) {
      try {
        var fallbackData = await root.JWLZ_QUOTE_FALLBACK.priceItems(items);
        if (!fallbackData || Object.prototype.toString.call(fallbackData.results) !== '[object Array]') {
          throw new Error('client fallback: malformed response');
        }
        root.JWLZ_PRICING.lastQuoteMeta = fallbackData.meta || null;
        return fallbackData.results;
      } catch (fallbackErr) {
        throw new Error('pricing unavailable — primary: '
          + String(primaryError && primaryError.message || primaryError || 'failed')
          + '; fallback: ' + String(fallbackErr && fallbackErr.message || fallbackErr || 'failed'));
      }
    }
    throw primaryError || new Error('pricing unavailable');
  }

  // ASYNC: full display breakdown for one spec (throws on unknown metal/stone key).
  function priceDetail(o) {
    return priceBatch([o]).then(function (results) {
      var r = results[0];
      if (!r || r.error) throw new Error((r && r.error) || 'empty pricing result');
      return r;
    });
  }
  // ASYNC back-compat: just the final price.
  function priceForSpec(o) { return priceDetail(o).then(function (r) { return r.finalPrice; }); }

  root.JWLZ_PRICING = {
    spotPrices: spotPrices,
    lastQuoteMeta: null,
    fetchSpotPrices: fetchSpotPrices,
    priceBatch: priceBatch,
    priceForSpec: priceForSpec,
    priceDetail: priceDetail,
    KARAT_PURITY: KARAT_PURITY
  };
})(typeof window !== 'undefined' ? window : this);
