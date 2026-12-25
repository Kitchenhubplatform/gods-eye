// GeoPol · Jeopolitik, Kriz, Hava Sahası, Geçit Riski, Enerji/Emtia & Bölge İstihbarat Dosyası
// Underscore-prefixed helper module so Vercel does NOT count it as an extra serverless function (strict 12/12 limit).
// Multiplexed via /api/alerts?mode=geopol&feed=conflicts|airspace|maritime-security|commodities|dossier
// STRICT RULE: Live verified open sources only — ZERO fabricated or placeholder data.

import zlib from 'node:zlib';
import https from 'node:https';
import { send, fetchWithTimeout } from './_util.js';


function httpsGetText(url, timeoutMs = 10000, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'user-agent': 'Mozilla/5.0 (gods-eye-osint/1.0)', accept: '*/*', ...headers } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        const nextUrl = new URL(res.headers.location, url).toString().replace(/^http:\/\//i, 'https://');
        return httpsGetText(nextUrl, timeoutMs, headers).then(resolve, reject);
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode || 0, ok: (res.statusCode || 0) >= 200 && (res.statusCode || 0) < 300, text: buf.toString('utf8') });
      });
    });
    req.setTimeout(timeoutMs, () => { req.destroy(new Error('HTTP timeout')); });
    req.on('error', reject);
  });
}

const CACHE = new Map();
const LAST_GOOD = new Map();

function cacheGet(key) {
  const hit = CACHE.get(key);
  if (!hit) return null;
  if (Date.now() > hit.exp) {
    CACHE.delete(key);
    return null;
  }
  return hit.val;
}

function cacheSet(key, val, ttlMs) {
  CACHE.set(key, { val, exp: Date.now() + ttlMs });
  return val;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#([0-9]+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block, tag) {
  const m = block.match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'i'));
  return m ? decodeXmlEntities(m[1]) : '';
}

function extractAllTags(block, tag) {
  const out = [];
  const re = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'gi');
  let m;
  while ((m = re.exec(block))) out.push(decodeXmlEntities(m[1]));
  return out;
}

function parseRssItems(xml, maxItems = 40) {
  const items = [];
  const re = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = re.exec(xml)) && items.length < maxItems) {
    const b = m[1];
    items.push({
      title: extractTag(b, 'title'),
      link: extractTag(b, 'link'),
      pubDate: extractTag(b, 'pubDate'),
      description: extractTag(b, 'description').slice(0, 320),
      source: extractTag(b, 'source'),
      categories: extractAllTags(b, 'category'),
    });
  }
  return items;
}

// Pure-Node ZIP central directory extractor (zero external dependencies)
function extractZipEntries(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const sig = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (b[i] === sig[0] && b[i + 1] === sig[1] && b[i + 2] === sig[2] && b[i + 3] === sig[3]) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Invalid ZIP: EOCD not found');
  const cdCount = b.readUInt16LE(eocd + 10);
  const cdOffset = b.readUInt32LE(eocd + 16);
  let pos = cdOffset;
  const entries = {};
  for (let i = 0; i < cdCount; i++) {
    if (pos + 46 > b.length) break;
    const comp = b.readUInt16LE(pos + 10);
    const compSize = b.readUInt32LE(pos + 20);
    const nameLen = b.readUInt16LE(pos + 28);
    const extraLen = b.readUInt16LE(pos + 30);
    const commentLen = b.readUInt16LE(pos + 32);
    const localOff = b.readUInt32LE(pos + 42);
    const name = b.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    const lNameLen = b.readUInt16LE(localOff + 26);
    const lExtraLen = b.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const raw = b.subarray(dataStart, dataStart + compSize);
    entries[name] = comp === 8 ? zlib.inflateRawSync(raw) : raw;
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// Strategic Chokepoints (aligned 1:1 with src/layers/maritime/chokepoints.js)
const CHOKEPOINTS = [
  { id: 'istanbul', name: 'İstanbul Boğazı', en: 'Bosphorus', lat: 41.12, lon: 29.07, radiusKm: 320, keywords: ['bosphorus', 'bosporus', 'istanbul', 'black sea', 'sea of azov'] },
  { id: 'canakkale', name: 'Çanakkale Boğazı', en: 'Dardanelles', lat: 40.22, lon: 26.40, radiusKm: 320, keywords: ['dardanelles', 'canakkale', 'black sea'] },
  { id: 'suez', name: 'Süveyş Kanalı', en: 'Suez Canal', lat: 30.45, lon: 32.35, radiusKm: 420, keywords: ['suez', 'red sea'] },
  { id: 'hormuz', name: 'Hürmüz Boğazı', en: 'Strait of Hormuz', lat: 26.57, lon: 56.25, radiusKm: 480, keywords: ['hormuz', 'persian gulf', 'gulf of oman', 'arabian gulf'] },
  { id: 'gibraltar', name: 'Cebelitarık Boğazı', en: 'Strait of Gibraltar', lat: 35.96, lon: -5.60, radiusKm: 300, keywords: ['gibraltar'] },
  { id: 'malacca', name: 'Malakka Boğazı', en: 'Strait of Malacca', lat: 2.80, lon: 101.00, radiusKm: 450, keywords: ['malacca', 'singapore strait'] },
  { id: 'panama', name: 'Panama Kanalı', en: 'Panama Canal', lat: 9.12, lon: -79.75, radiusKm: 300, keywords: ['panama'] },
  { id: 'bab-el-mandeb', name: 'Babülmendep Boğazı', en: 'Bab el-Mandeb', lat: 12.60, lon: 43.33, radiusKm: 520, keywords: ['bab el mandeb', 'bab-el-mandeb', 'red sea', 'gulf of aden', 'yemen', 'houthi'] },
  { id: 'dover', name: 'Dover Boğazı', en: 'Strait of Dover', lat: 51.02, lon: 1.48, radiusKm: 250, keywords: ['dover', 'english channel'] },
  { id: 'good-hope', name: 'Ümit Burnu', en: 'Cape of Good Hope', lat: -34.36, lon: 18.47, radiusKm: 400, keywords: ['cape of good hope', 'south africa'] },
];

// Country centroids for EASA CZIBs that omit explicit coordinates
const COUNTRY_CENTROIDS = {
  syria: [35.0, 38.5, 'SY'],
  iran: [32.4, 53.7, 'IR'],
  iraq: [33.2, 43.7, 'IQ'],
  lebanon: [33.9, 35.8, 'LB'],
  jordan: [31.2, 36.5, 'JO'],
  'saudi arabia': [23.9, 45.1, 'SA'],
  somalia: [5.2, 46.2, 'SO'],
  mali: [17.6, -4.0, 'ML'],
  yemen: [15.6, 48.5, 'YE'],
  libya: [26.3, 17.2, 'LY'],
  afghanistan: [33.9, 67.7, 'AF'],
  pakistan: [30.4, 69.3, 'PK'],
  ukraine: [49.0, 31.2, 'UA'],
  sudan: [15.6, 30.2, 'SD'],
  russia: [56.0, 44.0, 'RU'],
  'russian federation': [56.0, 44.0, 'RU'],
  israel: [31.5, 34.8, 'IL'],
  bahrain: [26.0, 50.5, 'BH'],
  kuwait: [29.3, 47.5, 'KW'],
  qatar: [25.3, 51.2, 'QA'],
  oman: [21.5, 55.9, 'OM'],
  'united arab emirates': [24.2, 54.4, 'AE'],
  'persian gulf': [26.5, 53.5, 'AE'],
  turkey: [39.0, 35.2, 'TR'],
  türkiye: [39.0, 35.2, 'TR'],
  ethiopia: [9.1, 40.5, 'ET'],
  egypt: [26.8, 30.8, 'EG'],
  haiti: [19.0, -72.3, 'HT'],
  myanmar: [21.9, 96.0, 'MM'],
};

// Common FIPS 10-4 -> ISO 3166-1 alpha-2 codes (GDELT ActionGeo_CountryCode uses FIPS 10-4)
const FIPS_TO_ISO2 = {
  TU: 'TR', SY: 'SY', IZ: 'IQ', IR: 'IR', IS: 'IL', LE: 'LB', JO: 'JO', SA: 'SA', YM: 'YE',
  EG: 'EG', LY: 'LY', SU: 'SD', SO: 'SO', ET: 'ET', AF: 'AF', PK: 'PK', UP: 'UA', RS: 'RU',
  US: 'US', UK: 'GB', FR: 'FR', GM: 'DE', IT: 'IT', SP: 'ES', GR: 'GR', BG: 'BG', RO: 'RO',
  PL: 'PL', CH: 'CN', IN: 'IN', JA: 'JP', KS: 'KR', KN: 'KP', TW: 'TW', RP: 'PH', ID: 'ID',
  MY: 'MY', BM: 'MM', TH: 'TH', VM: 'VN', NI: 'NG', ML: 'ML', NG: 'NE', CD: 'TD', CG: 'CD',
  CF: 'CG', CT: 'CF', KE: 'KE', UG: 'UG', SF: 'ZA', MO: 'MA', AG: 'DZ', TS: 'TN', MX: 'MX',
  CO: 'CO', VE: 'VE', BR: 'BR', AR: 'AR', HA: 'HT', CU: 'CU', CA: 'CA', AS: 'AU', NZ: 'NZ',
  AE: 'AE', QA: 'QA', KU: 'KW', BA: 'BH', MU: 'OM', GG: 'GE', AM: 'AM', AJ: 'AZ', KZ: 'KZ',
  UZ: 'UZ', BY: 'BY', MD: 'MD', EN: 'EE', LG: 'LV', LH: 'LT', FI: 'FI', SW: 'SE', NO: 'NO',
  DA: 'DK', NL: 'NL', BE: 'BE', SZ: 'CH', AU: 'AT', EZ: 'CZ', HU: 'HU', LO: 'SK', RI: 'RS',
  HR: 'HR', BK: 'BA', AL: 'AL', CY: 'CY', GZ: 'PS', WE: 'PS', BU: 'BG',
};

const CAMEO_ROOT_TR = {
  '10': 'Talep / Ültimatom',
  '11': 'Kınama / Reddetme',
  '12': 'Reddetme / İtiraz',
  '13': 'Tehdit',
  '14': 'Protesto',
  '15': 'Askeri Güç Gösterisi',
  '16': 'İlişki Azaltma / Yaptırım',
  '17': 'Zorlama / Baskı',
  '18': 'Saldırı',
  '19': 'Çatışma / Silahlı Eylem',
  '20': 'Ağır Şiddet',
};

function formatGdeltSlot(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    date.getUTCFullYear() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    '00'
  );
}

function parseGdeltSlotToDate(slot) {
  const m = String(slot || '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
}

// ── 1. FEED: CONFLICTS (GDELT 2.0 15-min export + ReliefWeb RSS / optional v2 API) ──
async function fetchGdeltEvents() {
  const metaRes = await fetchWithTimeout('https://data.gdeltproject.org/gdeltv2/lastupdate.txt', 8000);
  if (!metaRes.ok) throw new Error('GDELT lastupdate HTTP ' + metaRes.status);
  const metaText = await metaRes.text();
  const firstUrl = (metaText.split(/\r?\n/)[0] || '').trim().split(/\s+/)[2] || '';
  const slotMatch = firstUrl.match(/(\d{14})\.export\.CSV\.zip/i);
  const startDate = slotMatch ? parseGdeltSlotToDate(slotMatch[1]) : new Date(Math.floor(Date.now() / 900000) * 900000);

  let zipBuf = null;
  let usedSlot = null;
  let usedUrl = null;
  let stepsBack = 0;

  // Step back in 15-min increments on 404 (GDELT publishes lastupdate.txt slightly ahead of GCS propagation)
  for (let i = 0; i < 12; i++) {
    const d = new Date(startDate.getTime() - i * 15 * 60 * 1000);
    const slot = formatGdeltSlot(d);
    const url = `https://data.gdeltproject.org/gdeltv2/${slot}.export.CSV.zip`;
    try {
      const r = await fetchWithTimeout(url, 10000);
      if (r.ok) {
        const ab = await r.arrayBuffer();
        if (ab.byteLength > 100) {
          zipBuf = Buffer.from(ab);
          usedSlot = slot;
          usedUrl = url;
          stepsBack = i;
          break;
        }
      }
    } catch {
      // Try next older slot
    }
  }

  if (!zipBuf) throw new Error('GDELT 2.0 son 12 dilimde (3 saat) indirilebilir olay dosyası bulunamadı');

  const entries = extractZipEntries(zipBuf);
  const csvName = Object.keys(entries).find((k) => k.toLowerCase().endsWith('.csv')) || Object.keys(entries)[0];
  if (!csvName) throw new Error('GDELT ZIP içeriği boş');
  const lines = entries[csvName].toString('utf8').split(/\r?\n/);

  const events = [];
  const conflictRoots = new Set(['13', '14', '15', '17', '18', '19', '20']);
  for (const line of lines) {
    if (!line) continue;
    const r = line.split('\t');
    if (r.length < 58) continue;
    const quad = r[29];
    const rootCode = r[28];
    if (quad !== '3' && quad !== '4' && !conflictRoots.has(rootCode)) continue;
    const lat = Number(r[56]);
    const lon = Number(r[57]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;

    const fips = (r[53] || '').trim().toUpperCase();
    const iso2 = FIPS_TO_ISO2[fips] || (fips.length === 2 ? fips : '');
    const goldstein = Number(r[30]);
    const mentions = Number(r[31]) || 1;
    const tone = Number(r[34]);
    const severity = quad === '4' || goldstein <= -7 ? 'critical' : rootCode === '14' || goldstein <= -4 ? 'high' : 'medium';

    events.push({
      id: r[0],
      day: r[1],
      actor1: (r[6] || r[5] || '').trim(),
      actor2: (r[16] || r[15] || '').trim(),
      eventCode: r[26] || '',
      rootCode,
      eventTypeTr: CAMEO_ROOT_TR[rootCode] || (quad === '4' ? 'Maddi Çatışma' : 'Sözlü Çatışma'),
      quadClass: Number(quad),
      goldstein: Number.isFinite(goldstein) ? goldstein : null,
      mentions,
      tone: Number.isFinite(tone) ? Number(tone.toFixed(2)) : null,
      location: (r[52] || '').trim() || fips || 'Bilinmiyor',
      fipsCountry: fips,
      iso2,
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      sourceUrl: (r[60] || '').trim(),
      severity,
    });
  }

  events.sort((a, b) => {
    const sevOrder = { critical: 0, high: 1, medium: 2 };
    const ds = (sevOrder[a.severity] ?? 3) - (sevOrder[b.severity] ?? 3);
    if (ds !== 0) return ds;
    return (b.mentions || 0) - (a.mentions || 0);
  });

  const slotDate = parseGdeltSlotToDate(usedSlot);
  return {
    ok: true,
    source: 'GDELT 2.0 Events (15 dk)',
    slot: usedSlot,
    slotIso: slotDate ? slotDate.toISOString() : null,
    stepsBack,
    downloadUrl: usedUrl,
    totalRows: lines.length,
    conflictCount: events.length,
    events: events.slice(0, 180),
  };
}

async function fetchReliefWebReports({ iso3 = null, limit = 15 } = {}) {
  const appname = (process.env.RELIEFWEB_APPNAME || '').trim();
  let mode = 'rss';
  if (appname) {
    try {
      const qs = new URLSearchParams({
        appname,
        limit: String(limit),
        preset: 'latest',
      });
      if (iso3) {
        qs.append('filter[field]', 'country.iso3');
        qs.append('filter[value]', iso3.toUpperCase());
      }
      const url = `https://api.reliefweb.int/v2/reports?${qs.toString()}&fields[include][]=title&fields[include][]=url&fields[include][]=date.created&fields[include][]=country.name&fields[include][]=country.iso3&fields[include][]=source.shortname`;
      const r = await fetchWithTimeout(url, 8000);
      if (r.ok) {
        const j = await r.json();
        const items = (j.data || []).map((d) => ({
          id: String(d.id),
          title: d.fields?.title || '',
          link: d.fields?.url || '',
          pubDate: d.fields?.date?.created || '',
          source: (d.fields?.source || []).map((s) => s.shortname || s.name).filter(Boolean).join(', ') || 'ReliefWeb',
          countries: (d.fields?.country || []).map((c) => c.name).filter(Boolean),
        }));
        return { ok: true, mode: 'api-v2', source: 'ReliefWeb API v2', count: items.length, items };
      }
      mode = 'rss-fallback';
    } catch {
      mode = 'rss-fallback';
    }
  }

  const rssUrl = iso3
    ? `https://reliefweb.int/updates/rss.xml?legacy-river=country/${encodeURIComponent(iso3.toLowerCase())}`
    : 'https://reliefweb.int/updates/rss.xml';
  const r = await httpsGetText(rssUrl, 9000, { 'user-agent': 'curl/8.5.0', accept: '*/*' });
  if (!r.ok) throw new Error(`ReliefWeb RSS HTTP ${r.status}`);
  const xml = r.text;
  const parsed = parseRssItems(xml, limit).map((it, idx) => ({
    id: `rw-${idx}-${it.link.slice(-16)}`,
    title: it.title,
    link: it.link,
    pubDate: it.pubDate,
    source: it.source || 'ReliefWeb',
    countries: it.categories.slice(0, 3),
  }));
  return {
    ok: true,
    mode,
    source: iso3 ? `ReliefWeb RSS (${iso3.toUpperCase()})` : 'ReliefWeb Updates RSS',
    url: rssUrl,
    count: parsed.length,
    items: parsed,
  };
}

export async function loadConflicts() {
  const cached = cacheGet('conflicts');
  if (cached) return { ...cached, cached: true };

  const [gdeltR, rwR] = await Promise.allSettled([
    fetchGdeltEvents(),
    fetchReliefWebReports({ limit: 20 }),
  ]);

  const gdelt = gdeltR.status === 'fulfilled'
    ? gdeltR.value
    : { ok: false, source: 'GDELT 2.0 Events', error: gdeltR.reason?.message || 'erişilemedi', events: [] };
  const reliefweb = rwR.status === 'fulfilled'
    ? rwR.value
    : { ok: false, source: 'ReliefWeb', error: rwR.reason?.message || 'erişilemedi', items: [] };

  const payload = {
    ok: gdelt.ok || reliefweb.ok,
    degraded: !gdelt.ok || !reliefweb.ok,
    updatedAt: new Date().toISOString(),
    sources: {
      gdelt: { ok: gdelt.ok, source: gdelt.source, slot: gdelt.slot || null, slotIso: gdelt.slotIso || null, stepsBack: gdelt.stepsBack ?? null, error: gdelt.error || null },
      reliefweb: { ok: reliefweb.ok, source: reliefweb.source, mode: reliefweb.mode || null, error: reliefweb.error || null },
    },
    counts: {
      events: gdelt.events.length,
      materialConflict: gdelt.events.filter((e) => e.quadClass === 4).length,
      reports: reliefweb.items.length,
    },
    events: gdelt.events,
    reports: reliefweb.items,
  };

  if (payload.ok) cacheSet('conflicts', payload, 15 * 60 * 1000);
  return payload;
}

// ── 2. FEED: AIRSPACE (EASA CZIB + FAA TFR + US State Dept RSS + UK FCDO) ──
async function fetchEasaCzibs() {
  const url = 'https://www.easa.europa.eu/en/domains/air-operations/czibs/export-json?page&_format=json';
  const r = await fetchWithTimeout(url, 10000);
  if (!r.ok) throw new Error('EASA CZIB HTTP ' + r.status);
  const j = await r.json();
  const list = Array.isArray(j.conflict_zones) ? j.conflict_zones : [];
  const active = [];
  for (const c of list) {
    if (String(c.status || '').toLowerCase() !== 'active') continue;
    let lat = null;
    let lon = null;
    let coordSource = 'none';
    const rawCoord = String(c.coordinates || '').trim();
    if (rawCoord) {
      const parts = rawCoord.split(',').map((x) => Number(x.trim()));
      if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
        lat = Number(parts[0].toFixed(4));
        lon = Number(parts[1].toFixed(4));
        coordSource = 'easa';
      }
    }
    const countryStr = decodeXmlEntities(c.country || '');
    let iso2 = '';
    if (lat === null) {
      const lcName = (countryStr + ' ' + (c.name || '')).toLowerCase();
      for (const [k, v] of Object.entries(COUNTRY_CENTROIDS)) {
        if (lcName.includes(k)) {
          lat = v[0];
          lon = v[1];
          iso2 = v[2];
          coordSource = 'country-centroid';
          break;
        }
      }
    } else {
      const lcName = countryStr.toLowerCase();
      for (const [k, v] of Object.entries(COUNTRY_CENTROIDS)) {
        if (lcName.includes(k)) { iso2 = v[2]; break; }
      }
    }
    active.push({
      id: 'czib-' + (c.Nid || active.length),
      name: decodeXmlEntities(c.name || ''),
      country: countryStr,
      iso2,
      status: c.status,
      issuedDate: c.issued_date || '',
      validUntil: c.valid_until_date || '',
      updated: decodeXmlEntities(c.updated || ''),
      lat,
      lon,
      coordSource,
      url: 'https://www.easa.europa.eu/en/domains/air-operations/czibs',
    });
  }
  return { ok: true, source: 'EASA CZIB (Resmî JSON)', totalInFeed: list.length, count: active.length, items: active };
}

async function fetchFaaTfrs() {
  const url = 'https://tfr.faa.gov/tfrapi/exportTfrList';
  const r = await fetchWithTimeout(url, 9000);
  if (!r.ok) throw new Error('FAA TFR HTTP ' + r.status);
  const j = await r.json();
  const list = Array.isArray(j) ? j : [];
  const byType = {};
  for (const t of list) {
    const k = t.type || 'OTHER';
    byType[k] = (byType[k] || 0) + 1;
  }
  return {
    ok: true,
    source: 'FAA TFR List (ABD)',
    count: list.length,
    byType,
    items: list.slice(0, 50).map((t) => ({
      notamId: t.notam_id || '',
      type: t.type || '',
      facility: t.facility || '',
      state: t.state || '',
      description: t.description || '',
      creationDate: t.creation_date || '',
      url: 'https://tfr.faa.gov/',
    })),
  };
}

async function fetchStateDeptAdvisories() {
  const url = 'https://travel.state.gov/_res/rss/TAsTWs.xml';
  const r = await fetchWithTimeout(url, 10000);
  if (!r.ok) throw new Error('US State Dept RSS HTTP ' + r.status);
  const xml = await r.text();
  const raw = parseRssItems(xml, 250);
  const levelCounts = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const items = [];
  for (const it of raw) {
    const lvMatch = (it.title + ' ' + it.categories.join(' ')).match(/Level\s*([1-4])/i);
    const level = lvMatch ? Number(lvMatch[1]) : null;
    if (level && levelCounts[level] !== undefined) levelCounts[level]++;
    const iso3Match = it.link.match(/destination\.([a-z]{3})\.html/i);
    const iso3 = iso3Match ? iso3Match[1].toUpperCase() : '';
    const countryName = it.title.split(' - Level')[0].trim();
    items.push({
      country: countryName,
      iso3,
      level,
      title: it.title,
      pubDate: it.pubDate,
      link: it.link,
    });
  }
  return {
    ok: true,
    source: 'US State Dept Travel Advisories RSS',
    count: items.length,
    levelCounts,
    items,
  };
}

async function fetchFcdoIndex() {
  const url = 'https://www.gov.uk/api/content/foreign-travel-advice';
  const r = await fetchWithTimeout(url, 9000);
  if (!r.ok) throw new Error('UK FCDO HTTP ' + r.status);
  const j = await r.json();
  const children = j.links?.children || [];
  const slugMap = {};
  for (const ch of children) {
    const slug = String(ch.base_path || '').replace(/^\/foreign-travel-advice\//, '');
    const title = String(ch.title || '').replace(/\s+travel advice$/i, '').trim().toLowerCase();
    if (slug && title) slugMap[title] = slug;
  }
  return {
    ok: true,
    source: 'UK FCDO Content API',
    count: children.length,
    slugMap,
  };
}

export async function loadAirspace() {
  const cached = cacheGet('airspace');
  if (cached) return { ...cached, cached: true };

  const [czibR, tfrR, stateR, fcdoR] = await Promise.allSettled([
    fetchEasaCzibs(),
    fetchFaaTfrs(),
    fetchStateDeptAdvisories(),
    fetchFcdoIndex(),
  ]);

  const czib = czibR.status === 'fulfilled'
    ? czibR.value
    : { ok: false, source: 'EASA CZIB', error: czibR.reason?.message || 'erişilemedi', items: [] };
  const tfr = tfrR.status === 'fulfilled'
    ? tfrR.value
    : { ok: false, source: 'FAA TFR', error: tfrR.reason?.message || 'erişilemedi', items: [], byType: {} };
  const state = stateR.status === 'fulfilled'
    ? stateR.value
    : { ok: false, source: 'US State Dept RSS', error: stateR.reason?.message || 'erişilemedi', items: [], levelCounts: {} };
  const fcdo = fcdoR.status === 'fulfilled'
    ? fcdoR.value
    : { ok: false, source: 'UK FCDO', error: fcdoR.reason?.message || 'erişilemedi', count: 0, slugMap: {} };

  if (fcdo.ok) cacheSet('fcdo-slugs', fcdo.slugMap, 6 * 3600 * 1000);
  if (state.ok) cacheSet('state-all', state.items, 6 * 3600 * 1000);

  const highRiskState = state.items.filter((x) => x.level === 4 || x.level === 3);

  const payload = {
    ok: czib.ok || tfr.ok || state.ok || fcdo.ok,
    degraded: !czib.ok || !tfr.ok || !state.ok || !fcdo.ok,
    updatedAt: new Date().toISOString(),
    sources: {
      easaCzib: { ok: czib.ok, source: czib.source, count: czib.items.length, error: czib.error || null },
      faaTfr: { ok: tfr.ok, source: tfr.source, count: tfr.items.length, error: tfr.error || null },
      usStateDept: { ok: state.ok, source: state.source, count: state.items.length, levelCounts: state.levelCounts, error: state.error || null },
      ukFcdo: { ok: fcdo.ok, source: fcdo.source, count: fcdo.count, error: fcdo.error || null },
    },
    counts: {
      activeCzibs: czib.items.length,
      faaTfrs: tfr.items.length,
      stateLevel4: state.levelCounts?.[4] || 0,
      stateLevel3: state.levelCounts?.[3] || 0,
      fcdoCountries: fcdo.count || 0,
    },
    czibs: czib.items,
    tfrs: { byType: tfr.byType, items: tfr.items.slice(0, 30) },
    stateAdvisories: highRiskState,
  };

  if (payload.ok) cacheSet('airspace', payload, 30 * 60 * 1000);
  return payload;
}

// ── 3. FEED: MARITIME SECURITY (UKMTO JSON + MARAD Advisories + 10 Chokepoint Risk Correlation) ──
async function fetchUkmtoIncidents() {
  const url = 'https://sccd.royalnavy.mod.uk/api/ukmto/all';
  const r = await httpsGetText(url, 10000, { accept: 'application/json, */*' });
  if (!r.ok) throw new Error('UKMTO HTTP ' + r.status);
  const arr = JSON.parse(r.text);
  if (!Array.isArray(arr)) throw new Error('UKMTO beklenmeyen şema');

  const now = Date.now();
  const d60 = now - 60 * 86400 * 1000;
  const d30 = now - 30 * 86400 * 1000;
  const d14 = now - 14 * 86400 * 1000;
  const d7 = now - 7 * 86400 * 1000;

  const incidents = [];
  for (const x of arr) {
    const tStr = x?.utcDateOfIncident || x?.utcDateCreated || '';
    const ts = Date.parse(tStr);
    if (!Number.isFinite(ts) || ts < d60) continue;
    const lat = Number(x?.locationLatitude);
    const lon = Number(x?.locationLongitude);
    incidents.push({
      id: 'ukmto-' + (x?.sitecoreId || x?.incidentNumber || incidents.length),
      number: x?.incidentNumber ?? null,
      type: String(x?.incidentTypeName || 'Incident'),
      level: x?.incidentTypeLevel ?? null,
      pinColour: String(x?.pinColour || ''),
      date: tStr,
      ts,
      in30d: ts >= d30,
      in14d: ts >= d14,
      in7d: ts >= d7,
      lat: Number.isFinite(lat) ? Number(lat.toFixed(4)) : null,
      lon: Number.isFinite(lon) ? Number(lon.toFixed(4)) : null,
      region: String(x?.region || x?.reportingArea || '').trim(),
      place: String(x?.place || '').trim(),
      details: String(x?.otherDetails || '').replace(/\s+/g, ' ').trim().slice(0, 320),
      url: 'https://www.ukmto.org/maritime-security-alerts',
    });
  }
  incidents.sort((a, b) => b.ts - a.ts);
  return {
    ok: true,
    source: 'UKMTO (Royal Navy JSON)',
    totalAllTime: arr.length,
    count60d: incidents.length,
    count30d: incidents.filter((x) => x.in30d).length,
    items: incidents,
  };
}

async function fetchMaradAdvisories() {
  const url = 'https://www.maritime.dot.gov/msci-advisories';
  try {
    const r = await fetchWithTimeout(url, 10000, {
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; gods-eye-osint/1.0)',
        accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!r.ok) throw new Error('MARAD HTTP ' + r.status);
    const html = await r.text();
    if (/Access Denied/i.test(html) && !/Active Advisories/i.test(html)) {
      throw new Error('MARAD erişim engeli (Access Denied)');
    }

    // Isolate Active Advisories section (before Cancelled Advisories)
    const activePart = html.split(/Cancelled Advisories/i)[0] || html;
    const rows = [];
    const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let m;
    while ((m = trRe.exec(activePart))) {
      const rowHtml = m[1];
      if (!/\bActive\b/i.test(rowHtml)) continue;
      const cells = [];
      const tdRe = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
      let cm;
      while ((cm = tdRe.exec(rowHtml))) cells.push(cm[1]);
      if (cells.length < 2) continue;
      const hrefMatch = cells[0].match(/href="([^"]+)"/i);
      const title = decodeXmlEntities(cells[0]);
      if (!title || title.length < 5) continue;
      const codeMatch = title.match(/^(\d{4}-\d{3})/);
      rows.push({
        code: codeMatch ? codeMatch[1] : '',
        title,
        status: decodeXmlEntities(cells[1] || 'Active'),
        effectiveDate: decodeXmlEntities(cells[2] || ''),
        expireDate: decodeXmlEntities(cells[3] || ''),
        url: hrefMatch ? (hrefMatch[1].startsWith('http') ? hrefMatch[1] : 'https://www.maritime.dot.gov' + hrefMatch[1]) : url,
      });
    }

    const res = { ok: true, source: 'US MARAD MSCI Advisories', count: rows.length, items: rows, staleCache: false };
    LAST_GOOD.set('marad', { ...res, cachedAt: new Date().toISOString() });
    return res;
  } catch (err) {
    const prev = LAST_GOOD.get('marad');
    if (prev) {
      return { ...prev, staleCache: true, warning: err.message };
    }
    return { ok: false, source: 'US MARAD MSCI Advisories', error: err.message, count: 0, items: [] };
  }
}

function correlateChokepoints(ukmtoItems, maradItems) {
  const result = {};
  for (const cp of CHOKEPOINTS) {
    const matchedIncidents = ukmtoItems.filter((inc) => {
      if (!inc.in30d) return false;
      if (inc.lat !== null && inc.lon !== null) {
        if (haversineKm(cp.lat, cp.lon, inc.lat, inc.lon) <= cp.radiusKm) return true;
      }
      const txt = (inc.region + ' ' + inc.place + ' ' + inc.details).toLowerCase();
      return cp.keywords.some((kw) => txt.includes(kw));
    });

    const matchedAdvisories = maradItems.filter((adv) => {
      const txt = adv.title.toLowerCase();
      return cp.keywords.some((kw) => txt.includes(kw));
    });

    const recentAttacks14d = matchedIncidents.filter((x) => x.in14d && /attack|hijack|boarding/i.test(x.type)).length;
    const ukmto30d = matchedIncidents.length;
    const ukmto7d = matchedIncidents.filter((x) => x.in7d).length;
    const maradCount = matchedAdvisories.length;

    let riskLevel = 'NORMAL';
    let riskLabelTr = 'NORMAL';
    let riskColor = '#22c55e';
    if (recentAttacks14d >= 1 || (ukmto30d >= 3 && maradCount >= 1)) {
      riskLevel = 'CRITICAL';
      riskLabelTr = 'KRİTİK';
      riskColor = '#ff3b5c';
    } else if (ukmto30d >= 1 || matchedAdvisories.some((a) => /attack|combat|houthi|iranian|piracy/i.test(a.title))) {
      riskLevel = 'HIGH';
      riskLabelTr = 'YÜKSEK';
      riskColor = '#ff8c00';
    } else if (maradCount >= 1) {
      riskLevel = 'ELEVATED';
      riskLabelTr = 'ORTA';
      riskColor = '#ffd166';
    }

    result[cp.id] = {
      id: cp.id,
      name: cp.name,
      en: cp.en,
      lat: cp.lat,
      lon: cp.lon,
      riskLevel,
      riskLabelTr,
      riskColor,
      ukmto30dCount: ukmto30d,
      ukmto7dCount: ukmto7d,
      recentAttacks14d,
      maradCount,
      latestIncident: matchedIncidents[0] || null,
      matchedAdvisories: matchedAdvisories.map((a) => ({
        code: a.code,
        title: a.title,
        effectiveDate: a.effectiveDate,
        expireDate: a.expireDate,
        url: a.url,
      })),
    };
  }
  return result;
}

export async function loadMaritimeSecurity() {
  const cached = cacheGet('maritime-security');
  if (cached) return { ...cached, cached: true };

  const [ukmtoR, maradR] = await Promise.allSettled([
    fetchUkmtoIncidents(),
    fetchMaradAdvisories(),
  ]);

  const ukmto = ukmtoR.status === 'fulfilled'
    ? ukmtoR.value
    : { ok: false, source: 'UKMTO', error: ukmtoR.reason?.message || 'erişilemedi', items: [], count30d: 0 };
  const marad = maradR.status === 'fulfilled'
    ? maradR.value
    : { ok: false, source: 'US MARAD', error: maradR.reason?.message || 'erişilemedi', items: [] };

  const chokepoints = correlateChokepoints(ukmto.items, marad.items);
  const cpVals = Object.values(chokepoints);

  const payload = {
    ok: ukmto.ok || marad.ok,
    degraded: !ukmto.ok || !marad.ok || Boolean(marad.staleCache),
    updatedAt: new Date().toISOString(),
    sources: {
      ukmto: { ok: ukmto.ok, source: ukmto.source, count30d: ukmto.count30d || 0, error: ukmto.error || null },
      marad: { ok: marad.ok, source: marad.source, count: marad.items.length, staleCache: Boolean(marad.staleCache), error: marad.error || marad.warning || null },
    },
    counts: {
      incidents60d: ukmto.items.length,
      incidents30d: ukmto.count30d || 0,
      maradAdvisories: marad.items.length,
      criticalChokepoints: cpVals.filter((c) => c.riskLevel === 'CRITICAL').length,
      highChokepoints: cpVals.filter((c) => c.riskLevel === 'HIGH').length,
    },
    incidents: ukmto.items.slice(0, 80),
    advisories: marad.items,
    chokepoints,
  };

  if (payload.ok) cacheSet('maritime-security', payload, 15 * 60 * 1000);
  return payload;
}

// ── 4. FEED: COMMODITIES (FRED daily/monthly + World Bank Pink Sheet XLSX + optional EIA API) ──
async function fetchFredSeries({ id, label, unit, frequency }) {
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(id)}`;
  const r = await fetchWithTimeout(url, 9000);
  if (!r.ok) throw new Error(`FRED ${id} HTTP ${r.status}`);
  const text = await r.text();
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const [d, v] = line.split(',');
    if (!d || !v || d === 'observation_date' || v === '.') continue;
    const num = Number(v);
    if (Number.isFinite(num)) rows.push([d.trim(), num]);
  }
  if (rows.length === 0) throw new Error(`FRED ${id} geçerli veri yok`);
  const latest = rows[rows.length - 1];
  const prev = rows.length >= 2 ? rows[rows.length - 2] : null;
  const delta = prev ? Number((latest[1] - prev[1]).toFixed(3)) : null;
  const deltaPct = prev && prev[1] !== 0 ? Number((((latest[1] - prev[1]) / prev[1]) * 100).toFixed(2)) : null;
  return {
    id,
    label,
    value: Number(latest[1].toFixed(2)),
    date: latest[0],
    prevValue: prev ? Number(prev[1].toFixed(2)) : null,
    prevDate: prev ? prev[0] : null,
    delta,
    deltaPct,
    unit,
    frequency,
    source: 'FRED (St. Louis Fed)',
    url: `https://fred.stlouisfed.org/series/${id}`,
  };
}

async function fetchEiaEnergy() {
  const key = (process.env.EIA_API_KEY || '').trim();
  if (!key) return { ok: false, mode: 'no-key-fallback', items: [] };
  const url = `https://api.eia.gov/v2/petroleum/pri/spt/data/?api_key=${encodeURIComponent(key)}&frequency=daily&data[0]=value&sort[0][column]=period&sort[0][direction]=desc&length=30`;
  const r = await fetchWithTimeout(url, 9000);
  if (!r.ok) throw new Error('EIA HTTP ' + r.status);
  const j = await r.json();
  const data = j.response?.data || [];
  const bySeries = new Map();
  for (const row of data) {
    const k = row.series || row['series-description'] || '';
    const v = Number(row.value);
    if (!k || !Number.isFinite(v)) continue;
    if (!bySeries.has(k)) bySeries.set(k, []);
    bySeries.get(k).push([row.period, v, row['series-description'] || k]);
  }
  const items = [];
  for (const [seriesId, obs] of bySeries.entries()) {
    if (!/RBRTE|RWTC/i.test(seriesId)) continue;
    const latest = obs[0];
    const prev = obs[1] || null;
    items.push({
      id: 'EIA-' + seriesId,
      label: /RBRTE/i.test(seriesId) ? 'Brent Ham Petrol (EIA)' : 'WTI Ham Petrol (EIA)',
      value: latest[1],
      date: latest[0],
      prevValue: prev ? prev[1] : null,
      prevDate: prev ? prev[0] : null,
      delta: prev ? Number((latest[1] - prev[1]).toFixed(3)) : null,
      deltaPct: prev && prev[1] !== 0 ? Number((((latest[1] - prev[1]) / prev[1]) * 100).toFixed(2)) : null,
      unit: '$/varil',
      frequency: 'Günlük spot',
      source: 'US EIA Open Data v2',
      url: 'https://www.eia.gov/opendata/',
    });
  }
  return { ok: items.length > 0, mode: 'live', items };
}

function colLettersToIndex(letters) {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

async function fetchPinkSheetMonthly() {
  const url = 'https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Historical-Data-Monthly.xlsx';
  const r = await fetchWithTimeout(url, 15000);
  if (!r.ok) throw new Error('World Bank Pink Sheet HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  const entries = extractZipEntries(buf);

  // Parse sharedStrings.xml
  const sstXml = (entries['xl/sharedStrings.xml'] || Buffer.alloc(0)).toString('utf8');
  const sst = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let sm;
  while ((sm = siRe.exec(sstXml))) {
    const parts = [];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tm;
    while ((tm = tRe.exec(sm[1]))) parts.push(decodeXmlEntities(tm[1]));
    sst.push(parts.join(''));
  }

  // Find sheet file for "Monthly Prices" via workbook.xml
  const wbXml = (entries['xl/workbook.xml'] || Buffer.alloc(0)).toString('utf8');
  const sheetMatch = wbXml.match(/<sheet[^>]*name="Monthly Prices"[^>]*r:id="([^"]+)"/i);
  let sheetPath = 'xl/worksheets/sheet2.xml';
  if (sheetMatch) {
    const relsXml = (entries['xl/_rels/workbook.xml.rels'] || Buffer.alloc(0)).toString('utf8');
    const relMatch = relsXml.match(new RegExp('Id="' + sheetMatch[1] + '"[^>]*Target="([^"]+)"', 'i'));
    if (relMatch) sheetPath = 'xl/' + relMatch[1].replace(/^\//, '');
  }

  const sheetXml = (entries[sheetPath] || Buffer.alloc(0)).toString('utf8');
  if (!sheetXml) throw new Error('Pink Sheet Monthly Prices sayfası bulunamadı');

  const parseRowCells = (rowXml) => {
    const cells = {};
    const cRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cm;
    while ((cm = cRe.exec(rowXml))) {
      const attrs = cm[1];
      const inner = cm[2];
      const refM = attrs.match(/r="([A-Z]+)\d+"/);
      if (!refM) continue;
      const col = colLettersToIndex(refM[1]);
      const typeM = attrs.match(/t="([^"]+)"/);
      const vM = inner.match(/<v>([\s\S]*?)<\/v>/);
      if (!vM) continue;
      const rawVal = vM[1];
      if (typeM && typeM[1] === 's') {
        cells[col] = sst[Number(rawVal)] ?? '';
      } else {
        const num = Number(rawVal);
        cells[col] = Number.isFinite(num) ? num : decodeXmlEntities(rawVal);
      }
    }
    return cells;
  };

  let headerCols = null;
  const dataRows = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(sheetXml))) {
    const cells = parseRowCells(rm[1]);
    if (!headerCols) {
      const vals = Object.values(cells);
      if (vals.some((v) => typeof v === 'string' && v.includes('Crude oil, Brent'))) {
        headerCols = {};
        for (const [colIdx, val] of Object.entries(cells)) {
          if (typeof val === 'string') headerCols[val.trim()] = Number(colIdx);
        }
      }
      continue;
    }
    const period = cells[0];
    if (typeof period === 'string' && /^\d{4}M\d{2}$/.test(period.trim())) {
      dataRows.push(cells);
    }
  }

  if (!headerCols || dataRows.length < 2) throw new Error('Pink Sheet aylık satırları ayrıştırılamadı');

  const latest = dataRows[dataRows.length - 1];
  const prev = dataRows[dataRows.length - 2];
  const want = [
    { col: 'Gold', id: 'WB-GOLD', label: 'Altın (Aylık Ort.)', unit: '$/ons' },
    { col: 'Natural gas, Europe', id: 'WB-NATGAS-EU', label: 'Avrupa Doğalgaz / TTF (Aylık)', unit: '$/MMBtu' },
  ];

  const items = [];
  for (const w of want) {
    const cIdx = headerCols[w.col];
    if (cIdx === undefined) continue;
    const val = Number(latest[cIdx]);
    const pVal = Number(prev[cIdx]);
    if (!Number.isFinite(val)) continue;
    const hasPrev = Number.isFinite(pVal) && pVal !== 0;
    items.push({
      id: w.id,
      label: w.label,
      value: Number(val.toFixed(2)),
      date: String(latest[0]),
      prevValue: hasPrev ? Number(pVal.toFixed(2)) : null,
      prevDate: hasPrev ? String(prev[0]) : null,
      delta: hasPrev ? Number((val - pVal).toFixed(2)) : null,
      deltaPct: hasPrev ? Number((((val - pVal) / pVal) * 100).toFixed(2)) : null,
      unit: w.unit,
      frequency: 'Aylık ortalama',
      source: 'World Bank Pink Sheet',
      url: 'https://www.worldbank.org/en/research/commodity-markets',
    });
  }

  return { ok: items.length > 0, source: 'World Bank Pink Sheet (XLSX)', latestPeriod: String(latest[0]), items };
}

export async function loadCommodities() {
  const cached = cacheGet('commodities');
  if (cached) return { ...cached, cached: true };

  const fredDefs = [
    { id: 'DCOILBRENTEU', label: 'Brent Ham Petrol', unit: '$/varil', frequency: 'Günlük spot' },
    { id: 'DCOILWTICO', label: 'WTI Ham Petrol', unit: '$/varil', frequency: 'Günlük spot' },
    { id: 'DHHNGSP', label: 'ABD Doğalgaz (Henry Hub)', unit: '$/MMBtu', frequency: 'Günlük spot' },
    { id: 'PWHEAMTUSDM', label: 'Küresel Buğday', unit: '$/ton', frequency: 'Aylık ortalama' },
  ];

  const [eiaR, pinkR, ...fredRs] = await Promise.allSettled([
    fetchEiaEnergy(),
    fetchPinkSheetMonthly(),
    ...fredDefs.map((d) => fetchFredSeries(d)),
  ]);

  const items = [];
  const eia = eiaR.status === 'fulfilled'
    ? eiaR.value
    : { ok: false, mode: 'error-fallback', error: eiaR.reason?.message || 'hata', items: [] };

  if (eia.ok) items.push(...eia.items);

  let fredOkCount = 0;
  const fredErrors = [];
  for (let i = 0; i < fredRs.length; i++) {
    const r = fredRs[i];
    if (r.status === 'fulfilled') {
      fredOkCount++;
      // If EIA already supplied Brent/WTI, avoid duplicating the same two series
      if (eia.ok && (fredDefs[i].id === 'DCOILBRENTEU' || fredDefs[i].id === 'DCOILWTICO')) continue;
      items.push(r.value);
    } else {
      fredErrors.push(`${fredDefs[i].id}: ${r.reason?.message || 'hata'}`);
    }
  }

  const pink = pinkR.status === 'fulfilled'
    ? pinkR.value
    : { ok: false, source: 'World Bank Pink Sheet', error: pinkR.reason?.message || 'erişilemedi', items: [] };
  if (pink.ok) items.push(...pink.items);

  const payload = {
    ok: items.length > 0,
    degraded: fredOkCount < fredDefs.length || !pink.ok,
    updatedAt: new Date().toISOString(),
    sources: {
      fred: { ok: fredOkCount > 0, count: fredOkCount, errors: fredErrors.length ? fredErrors : null },
      worldBankPinkSheet: { ok: pink.ok, latestPeriod: pink.latestPeriod || null, error: pink.error || null },
      eia: { ok: eia.ok, mode: eia.mode, error: eia.error || null },
    },
    items,
  };

  if (payload.ok) cacheSet('commodities', payload, 6 * 3600 * 1000);
  return payload;
}

// ── 5. FEED: ONE-CLICK REGION DOSSIER ("Bölge Dosyası") ──
async function reverseGeocode(lat, lon) {
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=tr`;
    const r = await fetchWithTimeout(url, 7000);
    if (r.ok) {
      const j = await r.json();
      return {
        ok: true,
        source: 'BigDataCloud',
        iso2: (j.countryCode || '').toUpperCase(),
        countryNameTr: j.countryName || '',
        subdivision: j.principalSubdivision || '',
        city: j.city || j.locality || '',
        continent: j.continent || '',
      };
    }
  } catch {
    // Fallback to Nominatim
  }

  const nUrl = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=jsonv2&accept-language=tr`;
  const r = await fetchWithTimeout(nUrl, 8000, { headers: { 'user-agent': 'gods-eye-osint/1.0 (Kitchenhubplatform)' } });
  if (!r.ok) throw new Error('Reverse geocode HTTP ' + r.status);
  const j = await r.json();
  const a = j.address || {};
  return {
    ok: true,
    source: 'OSM Nominatim',
    iso2: (a.country_code || '').toUpperCase(),
    countryNameTr: a.country || '',
    subdivision: a.state || a.province || a.region || '',
    city: a.city || a.town || a.village || '',
    continent: '',
  };
}

async function fetchCountryProfile(iso2) {
  if (!iso2) return null;
  const cKey = 'country-' + iso2;
  const cached = cacheGet(cKey);
  if (cached) return cached;

  try {
    const r = await fetchWithTimeout(`https://countries.dev/alpha/${encodeURIComponent(iso2.toLowerCase())}`, 7000);
    if (r.ok) {
      const j = await r.json();
      const prof = {
        ok: true,
        source: 'countries.dev',
        nameEn: j.name || '',
        iso2: iso2.toUpperCase(),
        iso3: (j.cioc || j.alpha3Code || '').toUpperCase(),
        capital: j.capital || '',
        region: j.region || '',
        subregion: j.subregion || '',
        areaKm2: j.area ?? null,
        flag: j.flag || '',
        borders: Array.isArray(j.borders) ? j.borders : [],
        languages: Array.isArray(j.languages) ? j.languages.map((l) => l.name).filter(Boolean) : [],
      };
      return cacheSet(cKey, prof, 24 * 3600 * 1000);
    }
  } catch {
    // Fallback to mledoze/countries
  }

  let allCountries = cacheGet('mledoze-all');
  if (!allCountries) {
    const r = await fetchWithTimeout('https://raw.githubusercontent.com/mledoze/countries/master/countries.json', 10000);
    if (r.ok) {
      allCountries = await r.json();
      cacheSet('mledoze-all', allCountries, 24 * 3600 * 1000);
    }
  }
  const hit = Array.isArray(allCountries) ? allCountries.find((c) => (c.cca2 || '').toUpperCase() === iso2.toUpperCase()) : null;
  if (!hit) return null;
  const prof = {
    ok: true,
    source: 'mledoze/countries',
    nameEn: hit.name?.common || '',
    iso2: hit.cca2 || iso2.toUpperCase(),
    iso3: hit.cca3 || '',
    capital: Array.isArray(hit.capital) ? hit.capital[0] || '' : '',
    region: hit.region || '',
    subregion: hit.subregion || '',
    areaKm2: hit.area ?? null,
    flag: hit.flag || '',
    borders: Array.isArray(hit.borders) ? hit.borders : [],
    languages: hit.languages ? Object.values(hit.languages) : [],
  };
  return cacheSet(cKey, prof, 24 * 3600 * 1000);
}

async function fetchWorldBankCountry(iso2) {
  if (!iso2) return null;
  const base = `https://api.worldbank.org/v2/country/${encodeURIComponent(iso2.toUpperCase())}`;
  const [metaR, popR, gdpR, gdppcR] = await Promise.allSettled([
    fetchWithTimeout(`${base}?format=json`, 7000).then((r) => r.ok ? r.json() : null),
    fetchWithTimeout(`${base}/indicator/SP.POP.TOTL?format=json&mrnev=1`, 7000).then((r) => r.ok ? r.json() : null),
    fetchWithTimeout(`${base}/indicator/NY.GDP.MKTP.CD?format=json&mrnev=1`, 7000).then((r) => r.ok ? r.json() : null),
    fetchWithTimeout(`${base}/indicator/NY.GDP.PCAP.CD?format=json&mrnev=1`, 7000).then((r) => r.ok ? r.json() : null),
  ]);

  const meta = metaR.status === 'fulfilled' && Array.isArray(metaR.value?.[1]) ? metaR.value[1][0] : null;
  const pop = popR.status === 'fulfilled' && Array.isArray(popR.value?.[1]) ? popR.value[1][0] : null;
  const gdp = gdpR.status === 'fulfilled' && Array.isArray(gdpR.value?.[1]) ? gdpR.value[1][0] : null;
  const gdppc = gdppcR.status === 'fulfilled' && Array.isArray(gdppcR.value?.[1]) ? gdppcR.value[1][0] : null;

  if (!meta && !pop && !gdp) return null;
  return {
    ok: true,
    source: 'World Bank API v2',
    iso3: meta?.id || pop?.countryiso3code || gdp?.countryiso3code || '',
    name: meta?.name || '',
    region: meta?.region?.value || '',
    incomeLevel: meta?.incomeLevel?.value || '',
    capitalCity: meta?.capitalCity || '',
    population: pop?.value ?? null,
    populationYear: pop?.date || null,
    gdpUsd: gdp?.value ?? null,
    gdpYear: gdp?.date || null,
    gdpPerCapitaUsd: gdppc?.value ?? null,
    gdpPerCapitaYear: gdppc?.date || null,
  };
}

async function fetchFcdoCountry(countryNameEn) {
  if (!countryNameEn) return null;
  let slugMap = cacheGet('fcdo-slugs');
  if (!slugMap) {
    try {
      const idx = await fetchFcdoIndex();
      slugMap = idx.slugMap;
      cacheSet('fcdo-slugs', slugMap, 6 * 3600 * 1000);
    } catch {
      slugMap = {};
    }
  }
  const lc = countryNameEn.toLowerCase();
  let slug = slugMap[lc] || (lc === 'türkiye' || lc === 'turkiye' ? 'turkey' : lc.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
  if (!slug) return null;
  const r = await fetchWithTimeout(`https://www.gov.uk/api/content/foreign-travel-advice/${encodeURIComponent(slug)}`, 7000);
  if (!r.ok) return null;
  const j = await r.json();
  return {
    ok: true,
    source: 'UK FCDO',
    country: j.details?.country?.name || countryNameEn,
    alertStatus: j.details?.alert_status || [],
    updatedAt: j.public_updated_at || '',
    changeDescription: decodeXmlEntities(j.details?.change_description || '').slice(0, 260),
    url: 'https://www.gov.uk' + (j.base_path || '/foreign-travel-advice/' + slug),
  };
}

export async function loadDossier({ lat, lon, iso2Param }) {
  const latN = Number(lat);
  const lonN = Number(lon);
  const hasCoords = Number.isFinite(latN) && Number.isFinite(lonN);
  if (!hasCoords && !iso2Param) {
    throw new Error('lat & lon (veya iso2) parametreleri gerekli');
  }

  const cacheKey = hasCoords
    ? `dossier:${(Math.round(latN * 4) / 4).toFixed(2)},${(Math.round(lonN * 4) / 4).toFixed(2)}`
    : `dossier:iso2:${iso2Param.toUpperCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return { ...cached, cached: true };

  let geo = null;
  if (hasCoords) {
    try {
      geo = await reverseGeocode(latN, lonN);
    } catch (e) {
      geo = { ok: false, error: e.message, iso2: (iso2Param || '').toUpperCase(), countryNameTr: '', subdivision: '', city: '' };
    }
  } else {
    geo = { ok: true, source: 'param', iso2: iso2Param.toUpperCase(), countryNameTr: '', subdivision: '', city: '' };
  }

  const iso2 = (iso2Param || geo?.iso2 || '').toUpperCase();

  const [profileR, wbR, conflictsR, airspaceR, maritimeR] = await Promise.allSettled([
    fetchCountryProfile(iso2),
    fetchWorldBankCountry(iso2),
    loadConflicts(),
    loadAirspace(),
    loadMaritimeSecurity(),
  ]);

  const profile = profileR.status === 'fulfilled' ? profileR.value : null;
  const wb = wbR.status === 'fulfilled' ? wbR.value : null;
  const iso3 = (wb?.iso3 || profile?.iso3 || '').toUpperCase();
  const countryNameEn = profile?.nameEn || wb?.name || '';

  const [rwR, fcdoR] = await Promise.allSettled([
    iso3 ? fetchReliefWebReports({ iso3, limit: 8 }) : Promise.resolve(null),
    countryNameEn ? fetchFcdoCountry(countryNameEn) : Promise.resolve(null),
  ]);

  const reliefweb = rwR.status === 'fulfilled' && rwR.value ? rwR.value : { ok: false, items: [] };
  const fcdo = fcdoR.status === 'fulfilled' ? fcdoR.value : null;

  const conflictsData = conflictsR.status === 'fulfilled' ? conflictsR.value : null;
  const airspaceData = airspaceR.status === 'fulfilled' ? airspaceR.value : null;
  const maritimeData = maritimeR.status === 'fulfilled' ? maritimeR.value : null;

  // Match country GDELT events
  const countryEvents = (conflictsData?.events || []).filter((e) => iso2 && e.iso2 === iso2);
  const avgTone = countryEvents.length
    ? Number((countryEvents.reduce((s, e) => s + (e.tone || 0), 0) / countryEvents.length).toFixed(2))
    : null;

  // Match active EASA CZIBs
  const matchedCzibs = (airspaceData?.czibs || []).filter((c) => {
    if (iso2 && c.iso2 === iso2) return true;
    if (countryNameEn && c.country.toLowerCase().includes(countryNameEn.toLowerCase())) return true;
    return false;
  });

  // Match US State Dept advisory
  const allState = cacheGet('state-all') || airspaceData?.stateAdvisories || [];
  const stateAdv = allState.find((s) => (iso3 && s.iso3 === iso3) || (countryNameEn && s.country.toLowerCase() === countryNameEn.toLowerCase())) || null;

  // Nearby strategic chokepoints (within 1200 km) & nearby UKMTO incidents (within 650 km)
  const nearbyChokepoints = hasCoords && maritimeData?.chokepoints
    ? Object.values(maritimeData.chokepoints)
        .map((c) => ({ ...c, distanceKm: Math.round(haversineKm(latN, lonN, c.lat, c.lon)) }))
        .filter((c) => c.distanceKm <= 1200)
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, 4)
    : [];

  const nearbyMaritimeIncidents = hasCoords && maritimeData?.incidents
    ? maritimeData.incidents
        .filter((inc) => inc.lat !== null && inc.lon !== null)
        .map((inc) => ({ ...inc, distanceKm: Math.round(haversineKm(latN, lonN, inc.lat, inc.lon)) }))
        .filter((inc) => inc.distanceKm <= 650)
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, 6)
    : [];

  const payload = {
    ok: true,
    degraded: !geo?.ok || (Boolean(iso2) && !wb && !profile),
    updatedAt: new Date().toISOString(),
    location: {
      lat: hasCoords ? Number(latN.toFixed(4)) : null,
      lon: hasCoords ? Number(lonN.toFixed(4)) : null,
      iso2,
      iso3,
      countryNameTr: geo?.countryNameTr || countryNameEn || (hasCoords ? 'Açık Deniz / Uluslararası Sular' : ''),
      countryNameEn,
      subdivision: geo?.subdivision || '',
      city: geo?.city || '',
      geocodeSource: geo?.source || null,
    },
    profile: profile ? {
      capital: profile.capital || wb?.capitalCity || '',
      region: profile.region || wb?.region || '',
      subregion: profile.subregion || '',
      incomeLevel: wb?.incomeLevel || '',
      areaKm2: profile.areaKm2,
      flag: profile.flag,
      borders: profile.borders,
      languages: profile.languages,
      source: profile.source,
    } : (wb ? {
      capital: wb.capitalCity || '',
      region: wb.region || '',
      subregion: '',
      incomeLevel: wb.incomeLevel || '',
      areaKm2: null,
      flag: '',
      borders: [],
      languages: [],
      source: wb.source,
    } : null),
    indicators: wb ? {
      population: wb.population,
      populationYear: wb.populationYear,
      gdpUsd: wb.gdpUsd,
      gdpYear: wb.gdpYear,
      gdpPerCapitaUsd: wb.gdpPerCapitaUsd,
      gdpPerCapitaYear: wb.gdpPerCapitaYear,
      source: wb.source,
    } : null,
    advisories: {
      usStateDept: stateAdv,
      ukFcdo: fcdo,
      easaCzibs: matchedCzibs,
    },
    gdelt: {
      slotIso: conflictsData?.sources?.gdelt?.slotIso || null,
      eventCount: countryEvents.length,
      avgTone,
      events: countryEvents.slice(0, 10),
    },
    reliefweb: {
      ok: reliefweb.ok,
      source: reliefweb.source || null,
      reports: reliefweb.items || [],
    },
    nearby: {
      chokepoints: nearbyChokepoints,
      maritimeIncidents: nearbyMaritimeIncidents,
    },
  };

  cacheSet(cacheKey, payload, 10 * 60 * 1000);
  return payload;
}

const FEED_CACHE_HEADERS = {
  conflicts: 'public, s-maxage=900, stale-while-revalidate=1800',
  airspace: 'public, s-maxage=1800, stale-while-revalidate=3600',
  'maritime-security': 'public, s-maxage=900, stale-while-revalidate=1800',
  commodities: 'public, s-maxage=21600, stale-while-revalidate=43200',
  dossier: 'public, s-maxage=600, stale-while-revalidate=1200',
};

export async function handleGeopol(req, res, q) {
  const feed = (q.get('feed') || 'conflicts').toLowerCase();
  const t0 = Date.now();
  try {
    let data;
    if (feed === 'conflicts') {
      data = await loadConflicts();
    } else if (feed === 'airspace') {
      data = await loadAirspace();
    } else if (feed === 'maritime-security' || feed === 'chokepoints') {
      data = await loadMaritimeSecurity();
    } else if (feed === 'commodities' || feed === 'energy') {
      data = await loadCommodities();
    } else if (feed === 'dossier') {
      data = await loadDossier({
        lat: q.get('lat'),
        lon: q.get('lon'),
        iso2Param: q.get('iso2') || q.get('country') || '',
      });
    } else {
      return send(res, 400, {
        ok: false,
        error: 'Bilinmeyen GeoPol akışı',
        feeds: ['conflicts', 'airspace', 'maritime-security', 'commodities', 'dossier'],
      }, { 'cache-control': 'no-store' });
    }
    return send(res, 200, { ...data, feed, latencyMs: Date.now() - t0 }, {
      'cache-control': FEED_CACHE_HEADERS[feed] || 'public, s-maxage=600',
    });
  } catch (err) {
    return send(res, 502, {
      ok: false,
      degraded: true,
      feed,
      error: err?.message || String(err),
      latencyMs: Date.now() - t0,
    }, { 'cache-control': 'no-store' });
  }
}
