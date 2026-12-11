/*
 * JWLZIFY quote fallback v3
 *
 * Purpose: keep Quote working if the calc-price Worker is stale, not deployed,
 * blocked by CORS, or temporarily unavailable. It never uses a hardcoded gold
 * or silver spot price. Live metal data comes from XAUS (USD), then the same
 * pricing/weight model as calc-price-worker.js is applied in-browser.
 *
 * The server Worker remains the PRIMARY source. This file is only an emergency
 * availability path. If you require pricing margins to be server-only, deploy
 * calc-price-worker.js and set window.JWLZ_DISABLE_CLIENT_PRICE_FALLBACK = true.
 */
(function (root) {
  'use strict';

  var VERSION = '3.0.0';
  var TROY_GRAMS = 31.1034768;
  var KARAT_PURITY = { '10ct': 0.417, '14ct': 0.583 };
  var SPOT_TTL_MS = 2 * 60 * 1000;
  var MAX_SPOT_AGE_MS = 60 * 60 * 1000;
  var _spotCache = null;

  var STONE_RATES = {
    moissanite_vvsd: 2.00,
    lab_diamond: 80.00,
    lab_diamond_vvs: 80.00,
    real_diamond_vsvvs: 2.00,
    natural_diamond: 2.00,
    none: 0.00
  };
  var MATERIAL_WEIGHTS = {
    ring: { metalGrams: 4, stoneCarats: 0.80 },
    necklace: { metalGrams: 8, stoneCarats: 1.20 },
    pendant: { metalGrams: 5, stoneCarats: 0.60 },
    earrings: { metalGrams: 3, stoneCarats: 0.50 },
    bracelet: { metalGrams: 12, stoneCarats: 1.50 }
  };
  var METAL_DENSITY = { '925silver': 10.36, '10ctgold': 11.6, '14ctgold': 13.1 };
  var RING_MODEL = {
    defaultUsSize: 7, innerDiaAtSize7Mm: 17.3, mmPerSize: 0.8,
    bandWidthMm: 2.5, bandThicknessMm: 1.8, upliftSingle: 1.20, upliftAccents: 1.35
  };
  var CHAIN_MODEL = {
    gPerCmPerMmSilver: {
      cable: 0.06, box: 0.08, rope: 0.11, cuban: 0.18, choker: 0.07,
      tennis: 0.17, line: 0.15, link: 0.10, wrap: 0.09, mesh: 0.12,
      bangle: 0.28, cuff: 0.30, bolo: 0.06, lariat: 0.06, layered: 0.12,
      station: 0.08, collar: 0.20, riviere: 0.17
    },
    defaultWidthMm: 3, defaultBraceletLenIn: 7, defaultNecklaceLenIn: 18
  };
  var PENDANT_MODEL = { thicknessMm: 1.6, fillFactor: 0.62, basePairlessG: 3.0, gPerCt: 0.9 };
  var EARRING_MODEL = { basePairG: 2.0, gPerCt: 0.8 };
  var LABOUR_RATE = 0.20;

  function validPositive(n) {
    n = Number(n);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  function freshEnough(ts, now) {
    if (!ts) return true;
    var t = Date.parse(ts);
    return Number.isFinite(t) && Math.abs(now - t) <= MAX_SPOT_AGE_MS;
  }
  function inPlausibleUsdPerGramRange(silver, gold) {
    // Unit-error guardrails, NOT fallback prices. Wide enough for normal market moves.
    return silver >= 0.10 && silver <= 20 && gold >= 20 && gold <= 500;
  }

  async function fetchLiveSpot() {
    var now = Date.now();
    if (_spotCache && now - _spotCache.at < SPOT_TTL_MS) return _spotCache;

    var url = 'https://xaus.com/api/v1/spot?currency=USD&unit=gram&compact=1';
    var res = await fetch(url, { headers: { 'Accept': 'application/json' }, cache: 'no-store' });
    var raw = await res.text();
    if (!res.ok) throw new Error('live spot HTTP ' + res.status + (raw ? ': ' + raw.slice(0, 120) : ''));

    var data;
    try { data = raw ? JSON.parse(raw) : null; }
    catch (_) { throw new Error('live spot returned invalid JSON'); }
    if (!data || data.error) throw new Error('live spot unavailable' + (data && data.error ? ': ' + data.error : ''));
    if (data.stale === true || (data.data_state && data.data_state.status === 'unavailable')) {
      throw new Error('live spot feed is stale/unavailable');
    }

    var timestamp = data.price_as_of || data.updated_at || (data.data_state && data.data_state.as_of) || null;
    if (!freshEnough(timestamp, now)) throw new Error('live spot timestamp is too old');

    var goldPure = validPositive(data.per_gram_usd);
    if (goldPure == null && data.xau && String(data.xau.currency || '').toUpperCase() === 'USD'
        && /^(gram|g)$/i.test(String(data.xau.unit || ''))) {
      goldPure = validPositive(data.xau.price);
    }
    var silverOz = validPositive(data.silver_usd_oz);
    var silverPure = silverOz == null ? null : silverOz / TROY_GRAMS;
    if (silverPure == null || goldPure == null) throw new Error('live spot response is missing gold/silver');
    if (!inPlausibleUsdPerGramRange(silverPure, goldPure)) throw new Error('live spot unit/range validation failed');

    _spotCache = {
      at: now,
      silverPerGram: silverPure * 0.925,
      gold10ctPerGram: goldPure * KARAT_PURITY['10ct'],
      gold14ctPerGram: goldPure * KARAT_PURITY['14ct'],
      source: 'xaus.com-client-fallback',
      timestamp: timestamp || new Date(now).toISOString()
    };
    return _spotCache;
  }

  function deriveMetalGrams(jewelryType, metalType, item, stoneCarats) {
    var density = METAL_DENSITY[metalType];
    if (!density) return null;
    var silverRatio = density / METAL_DENSITY['925silver'];
    if (jewelryType === 'ring') {
      var size = Number(item.ringSize) > 0 ? Number(item.ringSize) : RING_MODEL.defaultUsSize;
      var innerDia = RING_MODEL.innerDiaAtSize7Mm + (size - 7) * RING_MODEL.mmPerSize;
      var volMm3 = Math.PI * (innerDia + RING_MODEL.bandThicknessMm) * RING_MODEL.bandWidthMm * RING_MODEL.bandThicknessMm;
      var bandG = (volMm3 / 1000) * density;
      var count = Number(item.stoneCount) || 0;
      var uplift = count >= 2 ? RING_MODEL.upliftAccents : count === 1 ? RING_MODEL.upliftSingle : 1.0;
      return +(bandG * uplift).toFixed(2);
    }
    if (jewelryType === 'bracelet' || jewelryType === 'necklace') {
      var isNeck = jewelryType === 'necklace';
      var lengthIn = Number(item.lengthIn) > 0 ? Number(item.lengthIn)
        : (isNeck ? CHAIN_MODEL.defaultNecklaceLenIn : CHAIN_MODEL.defaultBraceletLenIn);
      var widthMm = Number(item.widthMm) > 0 ? Number(item.widthMm) : CHAIN_MODEL.defaultWidthMm;
      var key = String(item.chainStyle || (isNeck ? 'cable' : 'tennis')).toLowerCase();
      var rate = CHAIN_MODEL.gPerCmPerMmSilver[key];
      if (rate == null) rate = CHAIN_MODEL.gPerCmPerMmSilver[isNeck ? 'cable' : 'tennis'];
      return +((lengthIn * 2.54) * rate * widthMm * silverRatio).toFixed(2);
    }
    if (jewelryType === 'pendant') {
      var w = Number(item.pendantWidthMm), h = Number(item.pendantHeightMm);
      if (w > 0 && h > 0) {
        return +(((w * h * PENDANT_MODEL.thicknessMm * PENDANT_MODEL.fillFactor) / 1000) * density).toFixed(2);
      }
      return +((PENDANT_MODEL.basePairlessG + PENDANT_MODEL.gPerCt * (stoneCarats || 0)) * silverRatio).toFixed(2);
    }
    if (jewelryType === 'earrings') {
      return +((EARRING_MODEL.basePairG + EARRING_MODEL.gPerCt * (stoneCarats || 0)) * silverRatio).toFixed(2);
    }
    return +((PENDANT_MODEL.basePairlessG + PENDANT_MODEL.gPerCt * (stoneCarats || 0)) * silverRatio).toFixed(2);
  }

  function profitRateFor(metalType, stoneType) {
    if (metalType === '925silver' && stoneType === 'moissanite_vvsd') return 1.50;
    if ((metalType === '10ctgold' || metalType === '14ctgold') &&
        (stoneType === 'real_diamond_vsvvs' || stoneType === 'natural_diamond')) return 0.70;
    return 1.00;
  }

  function priceItem(item, spot) {
    item = item || {};
    var jewelryType = String(item.jewelryType || 'pendant');
    var metalType = String(item.metalType || '');
    var stoneType = String(item.stoneType || '');
    var metalPerGram = null;
    if (metalType === '925silver') metalPerGram = spot.silverPerGram;
    else if (metalType === '10ctgold') metalPerGram = spot.gold10ctPerGram;
    else if (metalType === '14ctgold') metalPerGram = spot.gold14ctPerGram;
    else return { error: 'unknown metal type "' + metalType + '"' };

    var stoneRate = STONE_RATES[stoneType];
    if (stoneRate == null) return { error: 'unknown stone type "' + stoneType + '"' };

    var weights = MATERIAL_WEIGHTS[jewelryType] || MATERIAL_WEIGHTS.pendant;
    var grams = Number(item.metalGrams) || 0;
    var total = (typeof item.totalCarats === 'number' && Number.isFinite(item.totalCarats)) ? item.totalCarats : null;
    var userCt = Number(item.userCarats) || 0;
    var metalGrams, stoneCarats;

    if (item.exact) {
      metalGrams = grams;
      stoneCarats = total != null ? total : 0;
    } else {
      metalGrams = grams > 0 ? grams : weights.metalGrams;
      if (jewelryType === 'necklace') stoneCarats = (total != null && total >= 0) ? total : 0;
      else stoneCarats = userCt > 0 ? userCt : (total != null && total > 0) ? total : weights.stoneCarats;
    }
    if (item.deriveWeight) {
      var derived = deriveMetalGrams(jewelryType, metalType, item, stoneCarats);
      if (!(derived > 0) || !Number.isFinite(derived)) return { error: 'could not derive metal weight' };
      metalGrams = derived;
    }

    var metalCost = metalGrams * metalPerGram;
    var stoneCost = stoneCarats * stoneRate;
    var baseCost = metalCost + stoneCost;
    var labourCost = baseCost * LABOUR_RATE;
    // Profit is applied to the labour-inclusive cost, matching the main pricing worker.
    var labourInclusiveCost = baseCost + labourCost;
    var profitCost = labourInclusiveCost * profitRateFor(metalType, stoneType);
    return {
      finalPrice: labourInclusiveCost + profitCost,
      metalCost: metalCost,
      stoneCost: stoneCost,
      labourCost: labourCost,
      profitCost: profitCost,
      labourAndCraftsmanship: labourCost + profitCost,
      metalGrams: metalGrams,
      stoneCarats: stoneCarats
    };
  }

  async function priceItems(items) {
    if (root.JWLZ_DISABLE_CLIENT_PRICE_FALLBACK === true) {
      throw new Error('client pricing fallback disabled');
    }
    if (!Array.isArray(items) || !items.length || items.length > 25) {
      throw new Error('items must be an array of 1-25 entries');
    }
    var spot = await fetchLiveSpot();
    return {
      results: items.map(function (item) { return priceItem(item, spot); }),
      meta: {
        currency: 'USD', unit: 'g', spotSource: spot.source,
        spotTimestamp: spot.timestamp, fallback: true, fallbackVersion: VERSION
      }
    };
  }

  root.JWLZ_QUOTE_FALLBACK = {
    version: VERSION,
    priceItems: priceItems,
    fetchLiveSpot: fetchLiveSpot,
    _priceItemForTests: priceItem
  };
})(typeof window !== 'undefined' ? window : this);
