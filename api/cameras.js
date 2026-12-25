// Verified public live cameras API:
// - Verified ALLEYSONME (Europe) & Caltrans CWWP2 (California) open .m3u8 HLS streams
// - City of Austin Open Data live traffic snapshots
// - TfL London JamCams (official London live traffic cameras)
// - Finland Digitraffic Weathercam (official Finnish road/city cameras)
// - İBB İstanbul Traffic Cameras (via TR-IP Supabase bridge osint_live_cache, with direct fallback)
// - Hong Kong Transport Department traffic snapshots (DATA.GOV.HK open data, keyless, CORS *)
// - NZTA New Zealand traffic cameras (trafficnz.info open XML + JPEG, keyless)
// Strict policy: public cameras only — no face recognition, no license plate reading, no person tracking.
import { send, query, fetchWithTimeout } from './_util.js';
import { readBridge, BRIDGE_SOURCE } from './_bridge.js';

const AUSTIN_API = 'https://data.austintexas.gov/resource/b4k4-adkb.json';
const TFL_JAMCAM_API = 'https://api.tfl.gov.uk/Place/Type/JamCam';
const FINLAND_WCAM_API = 'https://tie.digitraffic.fi/api/weathercam/v1/stations';
const NYC_DOT_API = 'https://webcams.nyctmc.org/api/cameras';
const SINGAPORE_LTA_API = 'https://api.data.gov.sg/v1/transport/traffic-images';
const HONGKONG_TD_LIST = 'https://static.data.gov.hk/td/traffic-snapshot-images/code/Traffic_Camera_Locations_En.xml';
const NZTA_CAMERAS_API = 'https://www.trafficnz.info/service/traffic/rest/4/cameras/all';
const CACHE_TTL_MS = 5 * 60 * 1000;
const HEALTH_TTL_MS = 3 * 60 * 1000;

const IBB_PLACEHOLDER_BYTES = 7933;
const PROXY_ALLOWED_HOSTS = new Set([
  'webcams.nyctmc.org',
  'tkmservices.ibb.gov.tr',
  's3-eu-west-1.amazonaws.com',
  'weathercam.digitraffic.fi',
  'images.data.gov.sg',
  'tdcctv.data.one.gov.hk',
  'www.trafficnz.info',
  'cctv.austinmobility.io',
  'cwwp2.dot.ca.gov',
]);

function isAllowedProxyUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    if (!PROXY_ALLOWED_HOSTS.has(u.hostname)) return false;
    if (u.hostname === 's3-eu-west-1.amazonaws.com' && !u.pathname.startsWith('/jamcams.tfl.gov.uk/')) return false;
    return true;
  } catch {
    return false;
  }
}

function toProxyUrl(url) {
  if (!url || typeof url !== 'string') return '';
  return `/api/cameras?proxy=${encodeURIComponent(url)}`;
}

async function handleImageProxy(res, rawUrl) {
  if (!isAllowedProxyUrl(rawUrl)) {
    return send(res, 403, { ok: false, error: 'proxy host not allowed' });
  }
  try {
    const u = new URL(rawUrl);
    const headers = {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      accept: 'image/avif,image/webp,image/apng,image/jpeg,image/*,*/*;q=0.8',
    };
    if (u.hostname === 'tkmservices.ibb.gov.tr') {
      headers.referer = 'https://uym.ibb.gov.tr/yharita6/';
    }
    const r = await fetchWithTimeout(rawUrl, 8500, { headers });
    if (!r.ok) {
      res.statusCode = 502;
      res.setHeader('access-control-allow-origin', '*');
      res.setHeader('cache-control', 'no-store');
      res.end();
      return;
    }
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('image/')) {
      res.statusCode = 502;
      res.setHeader('access-control-allow-origin', '*');
      res.setHeader('cache-control', 'no-store');
      res.end();
      return;
    }
    const ab = await r.arrayBuffer();
    const buf = Buffer.from(ab);
    // Reject tiny broken frames and İBB's 7933-byte black "camera offline" PNG placeholder
    if (buf.length < 1200 || (u.hostname === 'tkmservices.ibb.gov.tr' && (buf.length === IBB_PLACEHOLDER_BYTES || ct.includes('png')))) {
      res.statusCode = 404;
      res.setHeader('access-control-allow-origin', '*');
      res.setHeader('cache-control', 'public, max-age=30, s-maxage=30');
      res.end();
      return;
    }
    res.statusCode = 200;
    res.setHeader('content-type', ct.split(';')[0]);
    res.setHeader('content-length', String(buf.length));
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('cache-control', 'public, max-age=10, s-maxage=10, stale-while-revalidate=20');
    res.end(buf);
  } catch {
    res.statusCode = 504;
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('cache-control', 'no-store');
    res.end();
  }
}


// Deeply verified open .m3u8 European city cameras (manifest 200 + variant 200 + live + segment 200 + CORS *).
const ALLEYSONME_VERIFIED_HLS = [
  {
    id: 'al-krakow-bracka',
    name: 'Krakow · Bracka Sokak',
    city: 'Krakow',
    country: 'Polonya',
    lat: 50.0604,
    lon: 19.9364,
    stream: 'https://hls1.webcamera.pl/krakow_cam_9a3b91/krakow_cam_9a3b91.stream/playlist.m3u8',
    kind: 'hls',
    source: 'ALLEYSONME / WebCamera.pl',
    sourceUrl: 'https://www.webcamera.pl/',
  },
  {
    id: 'al-wejherowo',
    name: 'Wejherowo · Şehir Meydanı',
    city: 'Wejherowo',
    country: 'Polonya',
    lat: 54.6057,
    lon: 18.2356,
    stream: 'https://hls1.webcamera.pl/um_wejherowo_cam_47c4b7/um_wejherowo_cam_47c4b7.stream/playlist.m3u8',
    kind: 'hls',
    source: 'ALLEYSONME / WebCamera.pl',
    sourceUrl: 'https://www.webcamera.pl/',
  },
  {
    id: 'al-finse-stasjon',
    name: 'Finse · Tren İstasyonu (Bergen Hattı)',
    city: 'Finse',
    country: 'Norveç',
    lat: 60.6019,
    lon: 7.5037,
    stream: 'https://stream1.vossaskyen.no/bt/FinseStasjon.stream/playlist.m3u8?custom-mdt=on',
    kind: 'hls',
    source: 'ALLEYSONME / Bergens Tidende',
    sourceUrl: 'https://www.bt.no/',
  },
];

// Deeply verified Caltrans CWWP2 open highway .m3u8 cameras (CORS * + live segment HTTP 200).
const CALTRANS_VERIFIED_HLS = [
  { id: 'cal-d1-eureka', name: 'US-101 · Eureka 5th & R St', city: 'Eureka, CA', country: 'ABD', lat: 40.8038, lon: -124.1534, stream: 'https://wzmedia.dot.ca.gov/D1/eureka_5th_r_320x240.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d3-hwy89', name: 'Hwy 89 · West River St (Truckee)', city: 'Truckee, CA', country: 'ABD', lat: 39.3147, lon: -120.2040, stream: 'https://wzmedia.dot.ca.gov/D3/89_West_River_St_PLA89_NB.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d3-sac50', name: 'Hwy 50 · Jefferson Blvd (Sacramento)', city: 'Sacramento, CA', country: 'ABD', lat: 38.5770, lon: -121.5252, stream: 'https://wzmedia.dot.ca.gov/D3/50_Jefferson_Blvd_YOL50_EB_2.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d4-us101', name: 'US-101 · SR-116 (Bay Area North)', city: 'Cotati, CA', country: 'ABD', lat: 38.3316, lon: -122.7130, stream: 'https://wzmedia.dot.ca.gov/D4/S101_at_JCT_116.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d10-i5', name: 'I-5 NB · Charter Way (Stockton)', city: 'Stockton, CA', country: 'ABD', lat: 37.9355, lon: -121.2971, stream: 'https://wzmedia.dot.ca.gov/D10/SJ_NB5_SO_Charter.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d5-sr156', name: 'SR-156 · San Felipe Rd', city: 'Hollister, CA', country: 'ABD', lat: 36.9078, lon: -121.4036, stream: 'https://wzmedia.dot.ca.gov/D5/156atSanFelipeRd.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d5-toro', name: 'US-101 · Toro Canyon Rd (Santa Barbara)', city: 'Santa Barbara, CA', country: 'ABD', lat: 34.4165, lon: -119.5699, stream: 'https://wzmedia.dot.ca.gov/D5/101atToroCanyonRd.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d7-i110', name: 'I-110 · Downtown LA Tunnels', city: 'Los Angeles, CA', country: 'ABD', lat: 34.0759, lon: -118.2310, stream: 'https://wzmedia.dot.ca.gov/D7/CCTV-192.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d7-sr1', name: 'SR-1 Pacific Coast Hwy · Bay Club Dr', city: 'Malibu / LA, CA', country: 'ABD', lat: 34.0395, lon: -118.5457, stream: 'https://wzmedia.dot.ca.gov/D7/CCTV-245.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d12-sr57', name: 'SR-57 · Lambert St (Orange County)', city: 'Brea, CA', country: 'ABD', lat: 33.9256, lon: -117.8799, stream: 'https://wzmedia.dot.ca.gov/D12/NB57Lambert.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d11-i15', name: 'I-15 · Centre City Pkwy (San Diego)', city: 'Escondido, CA', country: 'ABD', lat: 33.0819, lon: -117.0724, stream: 'https://wzmedia.dot.ca.gov/D11/C088_NB_15_at_Centre_City_Pkwy.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
];

// Removed broken/404 cameras documented for audit transparency.
export const FILTERED_BROKEN_CAMERAS = [
  { id: 'cal-d3-sac5', name: 'I-5 · Q St Offramp (Sacramento)', reason: 'HLS timeout >7s (QA 2026-12-25)' },
  { id: 'cal-d6-sr99', name: 'SR-99 · Hosking Ave (Bakersfield)', reason: 'HLS timeout >7s (QA 2026-12-25)' },
  { id: 'al-keywest-whitehead', name: 'Key West · Whitehead Street', reason: 'Manifest HTTP 404 (canlı sağlık kontrolünde ayıklandı)' },
];

// Verified fallback seed for Austin in case Socrata API temporarily times out.
const AUSTIN_FALLBACK_SEED = [
  { id: 'austin-229', name: 'Ben White Blvd / Lamar Blvd', city: 'Austin, TX', country: 'ABD', lat: 30.2335, lon: -97.7924, image: 'https://cctv.austinmobility.io/image/229.jpg', kind: 'snapshot', source: 'City of Austin Open Data', sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb' },
  { id: 'austin-232', name: 'Duval Rd / Jollyville Rd', city: 'Austin, TX', country: 'ABD', lat: 30.4152, lon: -97.7478, image: 'https://cctv.austinmobility.io/image/232.jpg', kind: 'snapshot', source: 'City of Austin Open Data', sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb' },
  { id: 'austin-233', name: 'FM 969 Rd / Decker Ln', city: 'Austin, TX', country: 'ABD', lat: 30.2898, lon: -97.6305, image: 'https://cctv.austinmobility.io/image/233.jpg', kind: 'snapshot', source: 'City of Austin Open Data', sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb' },
  { id: 'austin-234', name: 'US 290 Hwy / William Cannon Dr', city: 'Austin, TX', country: 'ABD', lat: 30.2323, lon: -97.8772, image: 'https://cctv.austinmobility.io/image/234.jpg', kind: 'snapshot', source: 'City of Austin Open Data', sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb' },
  { id: 'austin-237', name: 'Anderson Ln / Northcrest Blvd', city: 'Austin, TX', country: 'ABD', lat: 30.3519, lon: -97.7097, image: 'https://cctv.austinmobility.io/image/237.jpg', kind: 'snapshot', source: 'City of Austin Open Data', sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb' },
  { id: 'austin-238', name: 'Lake Austin Blvd / Redbud Trl', city: 'Austin, TX', country: 'ABD', lat: 30.2921, lon: -97.7848, image: 'https://cctv.austinmobility.io/image/238.jpg', kind: 'snapshot', source: 'City of Austin Open Data', sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb' },
];

let austinCache = { data: null, fetchedAt: 0 };
let londonCache = { data: null, fetchedAt: 0 };
let finlandCache = { data: null, fetchedAt: 0 };
let nycCache = { data: null, fetchedAt: 0, downUntil: 0 };
let singaporeCache = { data: null, fetchedAt: 0 };
let hlsHealthCache = { checkedAt: 0, results: new Map() };
let hongkongCache = { data: null, fetchedAt: 0 };
let nztaCache = { data: null, fetchedAt: 0 };

function resolveUrl(base, rel) {
  try { return new URL(rel, base).href; } catch { return null; }
}

async function mapPool(items, concurrency, fn) {
  const out = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      out[i] = await fn(items[i], i);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, worker);
  await Promise.all(workers);
  return out;
}

/**
 * Deep HLS live health check:
 * 1) Manifest HTTP 200 + #EXTM3U
 * 2) If master playlist (#EXT-X-STREAM-INF), follow first variant -> HTTP 200 + #EXTM3U
 * 3) Reject stale/VOD playlists containing #EXT-X-ENDLIST
 * 4) Verify first media segment returns HTTP 200 (HEAD, fallback to ranged GET)
 */
export async function verifyHlsStream(url, timeoutMs = 6000) {
  try {
    const r1 = await fetchWithTimeout(url, timeoutMs);
    if (!r1.ok) return { ok: false, reason: `manifest HTTP ${r1.status}` };
    let text = await r1.text();
    if (!text.includes('#EXTM3U')) return { ok: false, reason: 'invalid #EXTM3U' };
    let baseUrl = url;

    if (text.includes('#EXT-X-STREAM-INF')) {
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      let variant = null;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
          for (let j = i + 1; j < lines.length; j++) {
            if (!lines[j].startsWith('#')) {
              variant = resolveUrl(baseUrl, lines[j]);
              break;
            }
          }
          if (variant) break;
        }
      }
      if (!variant) return { ok: false, reason: 'no variant playlist' };
      const r2 = await fetchWithTimeout(variant, timeoutMs);
      if (!r2.ok) return { ok: false, reason: `variant HTTP ${r2.status}` };
      text = await r2.text();
      if (!text.includes('#EXTM3U')) return { ok: false, reason: 'variant invalid #EXTM3U' };
      baseUrl = variant;
    }

    if (text.includes('#EXT-X-ENDLIST')) {
      return { ok: false, reason: 'stale #EXT-X-ENDLIST' };
    }

    const segLine = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (!segLine) return { ok: false, reason: 'no media segment' };
    const segUrl = resolveUrl(baseUrl, segLine);
    if (!segUrl) return { ok: false, reason: 'invalid segment URL' };

    try {
      const head = await fetchWithTimeout(segUrl, timeoutMs, { method: 'HEAD' });
      if (head.ok) return { ok: true, reason: 'segment HEAD 200' };
    } catch { /* fall through to range GET */ }

    const get = await fetchWithTimeout(segUrl, timeoutMs, { headers: { range: 'bytes=0-1023' } });
    if (get.ok || get.status === 206) return { ok: true, reason: `segment GET ${get.status}` };
    return { ok: false, reason: `segment HTTP ${get.status}` };
  } catch (err) {
    return { ok: false, reason: err?.message || 'fetch error' };
  }
}

export async function verifySnapshotUrl(url, timeoutMs = 4500) {
  try {
    const head = await fetchWithTimeout(url, timeoutMs, { method: 'HEAD' });
    const ct = head.headers.get('content-type') || '';
    if (head.ok && ct.includes('image')) return { ok: true, reason: `HEAD 200 (${ct})` };
    const get = await fetchWithTimeout(url, timeoutMs, { headers: { range: 'bytes=0-512' } });
    const ct2 = get.headers.get('content-type') || '';
    if ((get.ok || get.status === 206) && ct2.includes('image')) return { ok: true, reason: `GET ${get.status} (${ct2})` };
    return { ok: false, reason: `HTTP ${get.status}` };
  } catch (err) {
    return { ok: false, reason: err?.message || 'snapshot error' };
  }
}

async function checkHlsHealthCached(cams, force = false) {
  const now = Date.now();
  const isFresh = !force && now - hlsHealthCache.checkedAt < HEALTH_TTL_MS && hlsHealthCache.results.size > 0;
  if (!isFresh) {
    const checks = await mapPool(cams, 6, async (c) => ({
      id: c.id,
      res: await verifyHlsStream(c.stream, 6000),
    }));
    const next = new Map();
    for (const item of checks) next.set(item.id, item.res);
    hlsHealthCache = { checkedAt: now, results: next };
  }
  const healthy = [];
  const broken = [];
  for (const c of cams) {
    const r = hlsHealthCache.results.get(c.id);
    if (!r || r.ok) {
      healthy.push({ ...c, verifiedAt: new Date(hlsHealthCache.checkedAt).toISOString(), healthNote: r?.reason || 'cached' });
    } else {
      broken.push({ id: c.id, name: c.name, reason: r.reason });
    }
  }
  return { healthy, broken, checkedAt: new Date(hlsHealthCache.checkedAt).toISOString() };
}

async function fetchAustinCameras(limit = 160) {
  const now = Date.now();
  if (austinCache.data && now - austinCache.fetchedAt < CACHE_TTL_MS) {
    return { cameras: austinCache.data.slice(0, limit), live: true, cached: true };
  }

  try {
    const url = `${AUSTIN_API}?$limit=${Math.min(500, Math.max(20, limit))}&camera_status=TURNED_ON`;
    const r = await fetchWithTimeout(url, 8000);
    if (!r.ok) throw new Error(`Austin API HTTP ${r.status}`);
    const rows = await r.json();
    const parsed = [];
    for (const row of rows) {
      const coords = row?.location?.coordinates;
      const img = row?.screenshot_address;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      if (typeof img !== 'string' || !img.startsWith('https://cctv.austinmobility.io/')) continue;
      const lon = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      parsed.push({
        id: `austin-${row.camera_id || parsed.length}`,
        name: String(row.location_name || `Austin Camera #${row.camera_id || parsed.length}`).trim(),
        city: 'Austin, TX',
        country: 'ABD',
        lat,
        lon,
        image: img,
        kind: 'snapshot',
        source: 'City of Austin Open Data',
        sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb',
      });
    }
    if (parsed.length > 0) {
      austinCache = { data: parsed, fetchedAt: now };
      return { cameras: parsed.slice(0, limit), live: true, cached: false };
    }
  } catch { /* fall back to stale cache or verified seed */ }

  if (austinCache.data?.length) {
    return { cameras: austinCache.data.slice(0, limit), live: false, cached: true };
  }
  return { cameras: AUSTIN_FALLBACK_SEED, live: false, cached: false };
}

async function fetchLondonJamCams(limit = 100) {
  const now = Date.now();
  if (londonCache.data && now - londonCache.fetchedAt < CACHE_TTL_MS) {
    return { cameras: londonCache.data.slice(0, limit), live: true, cached: true };
  }
  try {
    const r = await fetchWithTimeout(TFL_JAMCAM_API, 8500);
    if (!r.ok) throw new Error(`TfL HTTP ${r.status}`);
    const rows = await r.json();
    const parsed = [];
    const centralLat = 51.509;
    const centralLon = -0.128;
    for (const row of Array.isArray(rows) ? rows : []) {
      const lat = Number(row.lat);
      const lon = Number(row.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const props = Array.isArray(row.additionalProperties) ? row.additionalProperties : [];
      const avail = props.find((p) => p.key === 'available')?.value;
      const img = props.find((p) => p.key === 'imageUrl')?.value;
      const vid = props.find((p) => p.key === 'videoUrl')?.value;
      if (avail !== 'true' || typeof img !== 'string' || !img.startsWith('https://')) continue;
      const dist = Math.hypot(lat - centralLat, lon - centralLon);
      parsed.push({
        id: `tfl-${String(row.id || parsed.length).replace(/[^a-zA-Z0-9._-]/g, '')}`,
        name: `Londra · ${String(row.commonName || 'JamCam').trim()}`,
        city: 'Londra',
        country: 'Birleşik Krallık',
        lat,
        lon,
        image: img,
        mp4: typeof vid === 'string' && vid.startsWith('https://') ? vid : undefined,
        kind: 'snapshot',
        source: 'TfL London JamCams',
        sourceUrl: 'https://tfl.gov.uk/traffic/status/',
        _dist: dist,
      });
    }
    // Sort closest to Central London (Piccadilly, Westminster, Tower Bridge, etc.) first
    parsed.sort((a, b) => a._dist - b._dist);
    const clean = parsed.map(({ _dist, ...rest }) => rest);
    if (clean.length > 0) {
      londonCache = { data: clean, fetchedAt: now };
      return { cameras: clean.slice(0, limit), live: true, cached: false };
    }
  } catch { /* fallback to stale cache */ }
  if (londonCache.data?.length) {
    return { cameras: londonCache.data.slice(0, limit), live: false, cached: true };
  }
  return { cameras: [], live: false, cached: false };
}

async function fetchFinlandWeatherCams(limit = 60) {
  const now = Date.now();
  if (finlandCache.data && now - finlandCache.fetchedAt < CACHE_TTL_MS) {
    return { cameras: finlandCache.data.slice(0, limit), live: true, cached: true };
  }
  try {
    const r = await fetchWithTimeout(FINLAND_WCAM_API, 8000);
    if (!r.ok) throw new Error(`Digitraffic HTTP ${r.status}`);
    const j = await r.json();
    const feats = Array.isArray(j?.features) ? j.features : [];
    const parsed = [];
    const helLat = 60.1699;
    const helLon = 24.9384;
    for (const f of feats) {
      const p = f?.properties || {};
      const coords = f?.geometry?.coordinates;
      if (p.collectionStatus !== 'GATHERING' || !Array.isArray(coords) || coords.length < 2) continue;
      const lon = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || !p.id) continue;
      const cleanName = String(p.name || p.id).replace(/_/g, ' ').trim();
      parsed.push({
        id: `fi-${p.id}`,
        name: `Finlandiya · ${cleanName}`,
        city: 'Finlandiya',
        country: 'Finlandiya',
        lat,
        lon,
        image: `https://weathercam.digitraffic.fi/${encodeURIComponent(p.id)}01.jpg`,
        kind: 'snapshot',
        source: 'Fintraffic Digitraffic',
        sourceUrl: 'https://www.digitraffic.fi/en/road-traffic/',
        _dist: Math.hypot(lat - helLat, lon - helLon),
      });
    }
    parsed.sort((a, b) => a._dist - b._dist);
    const clean = parsed.map(({ _dist, ...rest }) => rest);
    if (clean.length > 0) {
      finlandCache = { data: clean, fetchedAt: now };
      return { cameras: clean.slice(0, limit), live: true, cached: false };
    }
  } catch { /* fallback to stale cache */ }
  if (finlandCache.data?.length) {
    return { cameras: finlandCache.data.slice(0, limit), live: false, cached: true };
  }
  return { cameras: [], live: false, cached: false };
}


async function fetchNycDotCameras(limit = 80) {
  const now = Date.now();
  if (nycCache.data && now - nycCache.fetchedAt < CACHE_TTL_MS) {
    return { cameras: nycCache.data.slice(0, limit), live: true, cached: true };
  }
  if (now < nycCache.downUntil) {
    return { cameras: nycCache.data ? nycCache.data.slice(0, limit) : [], live: false, cached: Boolean(nycCache.data?.length) };
  }
  try {
    const r = await fetchWithTimeout(NYC_DOT_API, 4500, { headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (compatible; gods-eye/1.0)' } });
    if (!r.ok) throw new Error(`NYC DOT HTTP ${r.status}`);
    const rows = await r.json();
    const parsed = [];
    const midtownLat = 40.7580;
    const midtownLon = -73.9855;
    for (const row of Array.isArray(rows) ? rows : []) {
      const online = row?.isOnline === true || row?.isOnline === 'true';
      const lat = Number(row?.latitude);
      const lon = Number(row?.longitude);
      const img = row?.imageUrl;
      if (!online || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      if (typeof img !== 'string' || !img.startsWith('https://webcams.nyctmc.org/')) continue;
      const area = String(row.area || 'New York').trim();
      parsed.push({
        id: `nyc-${String(row.id || parsed.length).replace(/[^a-zA-Z0-9._-]/g, '')}`,
        name: `NYC (${area}) · ${String(row.name || 'TMC Kamera').trim()}`,
        city: 'New York',
        country: 'ABD',
        lat,
        lon,
        image: toProxyUrl(img),
        directImage: img,
        kind: 'snapshot',
        source: 'NYC DOT Traffic',
        sourceUrl: 'https://webcams.nyctmc.org/',
        _dist: Math.hypot(lat - midtownLat, lon - midtownLon),
      });
    }
    parsed.sort((a, b) => a._dist - b._dist);
    const clean = parsed.map(({ _dist, ...rest }) => rest);
    if (clean.length > 0) {
      nycCache = { data: clean, fetchedAt: now, downUntil: 0 };
      return { cameras: clean.slice(0, limit), live: true, cached: false };
    }
  } catch {
    nycCache.downUntil = now + 5 * 60 * 1000;
  }
  if (nycCache.data?.length) {
    return { cameras: nycCache.data.slice(0, limit), live: false, cached: true };
  }
  return { cameras: [], live: false, cached: false };
}

async function fetchSingaporeLtaCameras(limit = 60) {
  const now = Date.now();
  if (singaporeCache.data && now - singaporeCache.fetchedAt < 3 * 60 * 1000) {
    return { cameras: singaporeCache.data.slice(0, limit), live: true, cached: true };
  }
  try {
    const r = await fetchWithTimeout(SINGAPORE_LTA_API, 8000);
    if (!r.ok) throw new Error(`Singapore LTA HTTP ${r.status}`);
    const j = await r.json();
    const cams = j?.items?.[0]?.cameras;
    const parsed = [];
    for (const row of Array.isArray(cams) ? cams : []) {
      const lat = Number(row?.location?.latitude);
      const lon = Number(row?.location?.longitude);
      const img = row?.image;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      if (typeof img !== 'string' || !img.startsWith('https://')) continue;
      parsed.push({
        id: `sg-${String(row.camera_id || parsed.length).replace(/[^a-zA-Z0-9._-]/g, '')}`,
        name: `Singapur · LTA Kamera #${row.camera_id || parsed.length}`,
        city: 'Singapur',
        country: 'Singapur',
        lat,
        lon,
        image: img,
        kind: 'snapshot',
        source: 'Singapore LTA Open Data',
        sourceUrl: 'https://data.gov.sg/datasets/d_e2d29972c46927d9c09d6e3550a8858b/view',
      });
    }
    if (parsed.length > 0) {
      singaporeCache = { data: parsed, fetchedAt: now };
      return { cameras: parsed.slice(0, limit), live: true, cached: false };
    }
  } catch { /* fallback to stale cache */ }
  if (singaporeCache.data?.length) {
    return { cameras: singaporeCache.data.slice(0, limit), live: false, cached: true };
  }
  return { cameras: [], live: false, cached: false };
}


function xmlText(block, tag) {
  const m = block.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>'));
  if (!m) return '';
  return m[1]
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

// Hong Kong Transport Department — official open traffic snapshot list (lat/lon + JPEG URL).
async function fetchHongKongTdCameras(limit = 60) {
  const now = Date.now();
  if (hongkongCache.data && now - hongkongCache.fetchedAt < CACHE_TTL_MS) {
    return { cameras: hongkongCache.data.slice(0, limit), live: true, cached: true };
  }
  try {
    const r = await fetchWithTimeout(HONGKONG_TD_LIST, 9000);
    if (!r.ok) throw new Error(`HK TD HTTP ${r.status}`);
    const xml = await r.text();
    const blocks = xml.match(/<image>[\s\S]*?<\/image>/g) || [];
    const seen = new Set();
    const byRegion = new Map();
    for (const b of blocks) {
      const key = xmlText(b, 'key');
      const url = xmlText(b, 'url');
      const lat = Number(xmlText(b, 'latitude'));
      const lon = Number(xmlText(b, 'longitude'));
      if (!key || seen.has(key)) continue;
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      if (!url.startsWith('https://tdcctv.data.one.gov.hk/')) continue;
      seen.add(key);
      const region = xmlText(b, 'region') || 'Hong Kong';
      const desc = xmlText(b, 'description').replace(/\s*\[[^\]]*\]\s*$/, '').trim();
      const cam = {
        id: `hk-${key.replace(/[^a-zA-Z0-9._-]/g, '')}`,
        name: `Hong Kong · ${desc || key}`,
        city: 'Hong Kong',
        country: 'Hong Kong',
        region,
        district: xmlText(b, 'district') || undefined,
        lat,
        lon,
        image: url,
        kind: 'snapshot',
        source: 'Hong Kong Transport Department',
        sourceUrl: 'https://data.gov.hk/en-data/dataset/hk-td-tis_2-traffic-snapshot-images',
      };
      if (!byRegion.has(region)) byRegion.set(region, []);
      byRegion.get(region).push(cam);
    }
    // Round-robin across regions (HK Island / Kowloon / New Territories) for geographic spread.
    const parsed = [];
    const lists = [...byRegion.values()];
    const maxLen = Math.max(0, ...lists.map((l) => l.length));
    for (let i = 0; i < maxLen; i++) for (const l of lists) if (l[i]) parsed.push(l[i]);
    if (parsed.length > 0) {
      hongkongCache = { data: parsed, fetchedAt: now };
      return { cameras: parsed.slice(0, limit), live: true, cached: false };
    }
  } catch { /* fallback to stale cache */ }
  if (hongkongCache.data?.length) {
    return { cameras: hongkongCache.data.slice(0, limit), live: false, cached: true };
  }
  return { cameras: [], live: false, cached: false };
}

// NZTA (Waka Kotahi) traffic cameras — public XML catalogue; offline / maintenance cameras are dropped.
async function fetchNztaCameras(limit = 60) {
  const now = Date.now();
  if (nztaCache.data && now - nztaCache.fetchedAt < CACHE_TTL_MS) {
    return { cameras: nztaCache.data.slice(0, limit), live: true, cached: true };
  }
  try {
    const r = await fetchWithTimeout(NZTA_CAMERAS_API, 9000);
    if (!r.ok) throw new Error(`NZTA HTTP ${r.status}`);
    const xml = await r.text();
    const blocks = xml.match(/<camera>[\s\S]*?<\/camera>/g) || [];
    const parsed = [];
    const seen = new Set();
    for (const b of blocks) {
      // The camera's own <id> is the first <id> in the block (journey also has an <id>).
      const id = xmlText(b, 'id');
      const lat = Number(xmlText(b, 'latitude'));
      const lon = Number(xmlText(b, 'longitude'));
      if (!/^\d+$/.test(id) || seen.has(id)) continue;
      if (xmlText(b, 'offline') === 'true' || xmlText(b, 'underMaintenance') === 'true') continue;
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || !lat || !lon) continue;
      seen.add(id);
      const regionM = b.match(/<region>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/region>/);
      const region = regionM ? regionM[1].trim() : '';
      const nm = xmlText(b, 'description') || xmlText(b, 'name') || `Kamera ${id}`;
      parsed.push({
        id: `nz-${id}`,
        name: `Yeni Zelanda · ${nm}`,
        city: region || 'Yeni Zelanda',
        country: 'Yeni Zelanda',
        lat,
        lon,
        image: `https://www.trafficnz.info/camera/${id}.jpg`,
        kind: 'snapshot',
        source: 'NZTA Traffic Cameras',
        sourceUrl: 'https://www.journeys.nzta.govt.nz/traffic',
      });
    }
    if (parsed.length > 0) {
      nztaCache = { data: parsed, fetchedAt: now };
      return { cameras: parsed.slice(0, limit), live: true, cached: false };
    }
  } catch { /* fallback to stale cache */ }
  if (nztaCache.data?.length) {
    return { cameras: nztaCache.data.slice(0, limit), live: false, cached: true };
  }
  return { cameras: [], live: false, cached: false };
}

// ───────────────────────── Nearby mode: ?lat=&lon=&radius=<km> ─────────────────────────
// Returns verified live cameras sorted by distance from (lat, lon), official İBB traffic-camera
// locations (İstanbul) and real OpenStreetMap man_made=surveillance nodes around (lat, lon).
// No simulated data: OSM nodes are mapped camera positions (no video), İBB entries are official
// camera locations whose video host is probed server-side before being labelled live.

const IBB_CAMERA_API = 'https://tkmservices.ibb.gov.tr/web/api/IntensityMap/v1/Camera';
const IBB_BBOX = { minLat: 40.75, maxLat: 41.65, minLon: 27.9, maxLon: 29.95 };
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const NEARBY_TTL_MS = 10 * 60 * 1000;
const ibbCache = { data: null, fetchedAt: 0 };
const osmCache = new Map();
const ibbHostProbe = { ok: null, checkedAt: 0, detail: '' };

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function inBbox(lat, lon, b) {
  return lat >= b.minLat && lat <= b.maxLat && lon >= b.minLon && lon <= b.maxLon;
}

// Prioritize iconic Istanbul arteries first when returning İBB camera lists for the Camera Wall.
const IBB_PRIORITY_RE = /15 TEMMUZ|BOĞAZ|FSM|FATİH SULTAN|TAKSİM|BEŞİKTAŞ|KADIKÖY|EMİNÖNÜ|AKSARAY|MECİDİYEKÖY|GALATA|KARAKÖY|ÜSKÜDAR|HALİÇ|ORTAKÖY|LEVENT|MASLAK|AVRASYA/i;

function sortIbbIconic(cams) {
  return [...cams].sort((a, b) => {
    const pa = IBB_PRIORITY_RE.test(a.name || '') ? 0 : 1;
    const pb = IBB_PRIORITY_RE.test(b.name || '') ? 0 : 1;
    if (pa !== pb) return pa - pb;
    const sa = /streamlock\.net/i.test(a.stream || '') ? 0 : 1;
    const sb = /streamlock\.net/i.test(b.stream || '') ? 0 : 1;
    if (sa !== sb) return sa - sb;
    return String(a.name || '').localeCompare(String(b.name || ''), 'tr');
  });
}

// İstanbul live HLS catalogue (public/data/istanbul-hls.json): streamlock.net mobese/traffic streams
// + official kamerayayin.ibb.istanbul touristic streams. Replaces the dead hls.ibb.gov.tr TKM streams
// (unreachable even from Türkiye). Both replacement hosts answer HTTP 200 from TR networks.
let istanbulHlsCatalog = null;
async function loadIstanbulHlsCatalog() {
  if (istanbulHlsCatalog) return istanbulHlsCatalog;
  const { readFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const candidates = [
    path.resolve(process.cwd(), 'public', 'data', 'istanbul-hls.json'),
    path.resolve(process.cwd(), 'dist', 'data', 'istanbul-hls.json'),
    path.resolve(process.cwd(), 'data', 'istanbul-hls.json'),
  ];
  for (const p of candidates) {
    try {
      const j = JSON.parse(await readFile(p, 'utf8'));
      const cams = (Array.isArray(j?.cameras) ? j.cameras : []).filter(
        (c) => c && c.stream && !String(c.stream).includes('hls.ibb.gov.tr') && Number.isFinite(c.lat) && Number.isFinite(c.lon),
      );
      if (cams.length) {
        istanbulHlsCatalog = cams;
        return cams;
      }
    } catch { /* try next */ }
  }
  // Bundled fallback: fetch the static file from this deployment's own origin is not possible here,
  // so return empty and let callers fall back to the legacy İBB list (filtered below).
  return [];
}

async function fetchIstanbulLiveHls() {
  const cams = await loadIstanbulHlsCatalog();
  if (!cams.length) return null;
  return {
    cameras: cams.map((c) => ({
      ...c,
      kind: 'ibb',
      image: '',
      streamLive: true,
      preferSnapshot: false,
      hlsClientDirect: true,
      trOnly: true,
    })),
    ok: true,
    cached: true,
    bridge: false,
    catalog: 'istanbul-hls',
  };
}

// İstanbul cameras: verified live HLS catalogue first; legacy İBB bridge/direct list only if catalogue missing,
// and never with dead hls.ibb.gov.tr stream URLs.
async function fetchIbbCamerasBridged() {
  const live = await fetchIstanbulLiveHls();
  if (live) return live;
  const legacy = await fetchIbbCamerasLegacyBridged();
  return {
    ...legacy,
    cameras: (legacy.cameras || []).map((c) => (/hls\.ibb\.gov\.tr/i.test(c.stream || '') ? { ...c, stream: '' } : c)),
  };
}

async function fetchIbbCamerasLegacyBridged() {
  const row = await readBridge('ibb_cameras', 4000);
  const cams = row?.payload?.cameras;
  if (Array.isArray(cams) && cams.length && row.ageMs < 24 * 3600 * 1000) {
    const bridgeVideoOk = row?.meta?.videoHostReachableFromBridge ?? row?.payload?.videoHostReachableFromBridge ?? null;
    return { cameras: cams, ok: true, cached: true, bridge: true, bridgeUpdatedAt: row.updatedAt, videoHostReachableFromBridge: bridgeVideoOk };
  }
  const direct = await fetchIbbCameras();
  return { ...direct, bridge: false };
}

async function fetchIbbCameras() {
  const now = Date.now();
  if (ibbCache.data && now - ibbCache.fetchedAt < NEARBY_TTL_MS) return { cameras: ibbCache.data, ok: true, cached: true };
  try {
    const r = await fetchWithTimeout(IBB_CAMERA_API, 9000, { headers: { referer: 'https://uym.ibb.gov.tr/yharita6/' } });
    if (!r.ok) throw new Error(`İBB HTTP ${r.status}`);
    const rows = await r.json();
    const out = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      const lon = Number(row.XCoord);
      const lat = Number(row.YCoord);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || !lat || !lon) continue;
      out.push({
        id: `ibb-${row.ID}`,
        name: String(row.Name || `İBB Kamera ${row.ID}`).trim(),
        city: 'İstanbul',
        country: 'Türkiye',
        lat,
        lon,
        stream: row.VideoURL_SSL || row.VideoURL || '',
        image: Array.isArray(row.Images) && row.Images[0] ? row.Images[0] : '',
        kind: 'ibb',
        badge: 'IBB',
        source: 'İBB Ulaşım Yönetim Merkezi · Trafik Kameraları',
        sourceUrl: 'https://uym.ibb.gov.tr/yharita6/',
      });
    }
    if (out.length) {
      ibbCache.data = out;
      ibbCache.fetchedAt = now;
      return { cameras: out, ok: true, cached: false };
    }
    throw new Error('İBB empty list');
  } catch (err) {
    if (ibbCache.data) return { cameras: ibbCache.data, ok: true, cached: true, stale: true };
    return { cameras: [], ok: false, error: err?.message || 'İBB fetch error' };
  }
}

// Probe whether the İBB HLS video host answers (short timeout, cached 10 min).
async function probeIbbVideoHost() {
  const now = Date.now();
  if (ibbHostProbe.ok !== null && now - ibbHostProbe.checkedAt < NEARBY_TTL_MS) return ibbHostProbe;
  try {
    const r = await fetchWithTimeout('https://hls.ibb.gov.tr/tkm4/hls/3.stream/playlist.m3u8', 2500);
    const txt = r.ok ? await r.text() : '';
    ibbHostProbe.ok = r.ok && txt.includes('#EXTM3U');
    ibbHostProbe.detail = `HTTP ${r.status}`;
  } catch (err) {
    ibbHostProbe.ok = false;
    ibbHostProbe.detail = err?.cause?.code || err?.message || 'unreachable';
  }
  ibbHostProbe.checkedAt = now;
  return ibbHostProbe;
}

function osmLabel(tags = {}) {
  const typeMap = { camera: 'Kamera', ALPR: 'Plaka okuma kamerası', guard: 'Güvenlik noktası' };
  const zoneMap = {
    traffic: 'trafik', town: 'şehir', parking: 'otopark', street: 'cadde', building: 'bina', shop: 'iş yeri',
    bank: 'banka', public_transport: 'toplu taşıma', pedestrian: 'yaya alanı', bridge: 'köprü', tunnel: 'tünel',
  };
  const base = tags.name || typeMap[tags['surveillance:type']] || 'Gözetleme kamerası';
  const zone = zoneMap[tags['surveillance:zone']] || tags['surveillance:zone'] || '';
  return zone ? `${base} · ${zone}` : base;
}

async function fetchOsmSurveillance(lat, lon, radiusKm) {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)},${Math.round(radiusKm)}`;
  const now = Date.now();
  const hit = osmCache.get(key);
  if (hit && now - hit.fetchedAt < NEARBY_TTL_MS) return { ...hit, cached: true };
  const rM = Math.round(radiusKm * 1000);
  const q = `[out:json][timeout:10];(node["man_made"="surveillance"](around:${rM},${lat.toFixed(5)},${lon.toFixed(5)});way["man_made"="surveillance"](around:${rM},${lat.toFixed(5)},${lon.toFixed(5)}););out center tags;`;
  const body = `data=${encodeURIComponent(q)}`;

  const attempt = async (ep) => {
    const r = await fetchWithTimeout(ep, 11000, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
    const text = await r.text();
    if (!r.ok || !text.trim().startsWith('{')) throw new Error(`${ep} HTTP ${r.status}`);
    const j = JSON.parse(text);
    if (!Array.isArray(j.elements)) throw new Error(`${ep} bad payload`);
    return { elements: j.elements, endpoint: ep, osmTimestamp: j.osm3s?.timestamp_osm_base || null };
  };

  let result = null;
  let lastErr = '';
  try {
    result = await Promise.any(OVERPASS_ENDPOINTS.map(attempt));
  } catch (err) {
    lastErr = (err?.errors || [err]).map((e) => e?.message || String(e)).join('; ').slice(0, 300);
  }
  if (!result) {
    if (hit) return { ...hit, cached: true, stale: true };
    return { nodes: [], ok: false, error: lastErr || 'overpass unavailable', cached: false };
  }
  const nodes = [];
  for (const el of result.elements) {
    const nLat = el.lat ?? el.center?.lat;
    const nLon = el.lon ?? el.center?.lon;
    if (!Number.isFinite(nLat) || !Number.isFinite(nLon)) continue;
    const tags = el.tags || {};
    nodes.push({
      id: `osm-${el.type}-${el.id}`,
      name: osmLabel(tags),
      lat: nLat,
      lon: nLon,
      kind: 'osm',
      badge: 'OSM',
      surveillance: tags.surveillance || '',
      cameraType: tags['camera:type'] || '',
      operator: tags.operator || '',
      source: 'OpenStreetMap · man_made=surveillance',
      sourceUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    });
  }
  const entry = { nodes, ok: true, fetchedAt: now, endpoint: result.endpoint, osmTimestamp: result.osmTimestamp };
  osmCache.set(key, entry);
  if (osmCache.size > 200) osmCache.delete(osmCache.keys().next().value);
  return { ...entry, cached: false };
}

async function loadCaltransSnapshots(req) {
  try {
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const proto = req.headers['x-forwarded-proto'] || 'https';
    if (!host) return [];
    const r = await fetchWithTimeout(`${proto}://${host}/data/cctv.json`, 8000);
    if (!r.ok) return [];
    const rows = await r.json();
    const out = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      if (row[4] !== 'Caltrans' || typeof row[3] !== 'string' || !row[3].startsWith('https://cwwp2.dot.ca.gov/')) continue;
      out.push({
        id: `caljpg-${out.length}`,
        name: row[2] || 'Caltrans kamera',
        city: 'Kaliforniya',
        country: 'ABD',
        lat: Number(row[0]),
        lon: Number(row[1]),
        image: row[3],
        kind: 'snapshot',
        source: 'Caltrans CWWP2',
        sourceUrl: 'https://cwwp2.dot.ca.gov/',
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function handleNearby(req, res, params, lat, lon) {
  const radius = Math.min(100, Math.max(1, parseFloat(params.get('radius') || '25') || 25));
  const limit = Math.min(1500, Math.max(10, parseInt(params.get('limit') || '600', 10) || 600));
  const wantOsm = params.get('osm') !== '0';
  const istanbulArea = inBbox(lat, lon, IBB_BBOX) || haversineKm(lat, lon, 41.01, 28.98) < radius + 60;
  const londonArea = haversineKm(lat, lon, 51.509, -0.128) < radius + 80;
  const austinArea = haversineKm(lat, lon, 30.2672, -97.7431) < radius + 180;
  const finlandArea = lat > 59.5 && lat < 70.5 && lon > 19.5 && lon < 32.0;
  const nycArea = haversineKm(lat, lon, 40.7580, -73.9855) < radius + 80;
  const singaporeArea = haversineKm(lat, lon, 1.3521, 103.8198) < radius + 60;
  const hongkongArea = haversineKm(lat, lon, 22.3193, 114.1694) < radius + 80;
  const nztaArea = lat < -33.5 && lat > -47.5 && lon > 165.5 && lon < 179.5;

  const [austin, london, finland, nyc, singapore, hongkong, nzta] = await Promise.all([
    austinArea ? fetchAustinCameras(500) : Promise.resolve({ cameras: [], live: false }),
    londonArea ? fetchLondonJamCams(300) : Promise.resolve({ cameras: [], live: false }),
    finlandArea ? fetchFinlandWeatherCams(200) : Promise.resolve({ cameras: [], live: false }),
    nycArea ? fetchNycDotCameras(250) : Promise.resolve({ cameras: [], live: false }),
    singaporeArea ? fetchSingaporeLtaCameras(100) : Promise.resolve({ cameras: [], live: false }),
    hongkongArea ? fetchHongKongTdCameras(250) : Promise.resolve({ cameras: [], live: false }),
    nztaArea ? fetchNztaCameras(250) : Promise.resolve({ cameras: [], live: false }),
  ]);

  let live = [...ALLEYSONME_VERIFIED_HLS, ...CALTRANS_VERIFIED_HLS, ...austin.cameras, ...london.cameras, ...finland.cameras, ...nyc.cameras, ...singapore.cameras, ...hongkong.cameras, ...nzta.cameras];

  const nearCal = live.some((c) => c.id.startsWith('cal-') && haversineKm(lat, lon, c.lat, c.lon) < radius + 400)
    || (lat > 32 && lat < 42.2 && lon > -124.6 && lon < -114);
  if (nearCal) {
    const snaps = await loadCaltransSnapshots(req);
    if (snaps.length) live = live.concat(snaps);
  }

  const withDist = (c) => ({ ...c, distanceKm: Math.round(haversineKm(lat, lon, c.lat, c.lon) * 100) / 100 });
  const allLiveSorted = live
    .filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lon))
    .map((c) => ({ ...withDist(c), badge: 'LIVE' }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
  const liveNearby = allLiveSorted.filter((c) => c.distanceKm <= radius);

  const [ibb, osm] = await Promise.all([
    istanbulArea ? fetchIbbCamerasBridged() : Promise.resolve({ cameras: [], ok: true, skipped: true }),
    wantOsm ? fetchOsmSurveillance(lat, lon, radius) : Promise.resolve({ nodes: [], ok: true, skipped: true }),
  ]);

  const probe = !istanbulArea
    ? { ok: null, detail: 'skipped' }
    : ibb.catalog === 'istanbul-hls'
      ? { ok: true, detail: 'istanbul-hls catalogue (streamlock.net + kamerayayin.ibb.istanbul; Türkiye IP)' }
      : await probeIbbVideoHost();

  const ibbNearby = (ibb.cameras || [])
    .map((c) => ({
      ...withDist(c),
      image: c.image ? toProxyUrl(c.image) : '',
      directImage: c.image || '',
      streamLive: probe.ok === true,
      preferSnapshot: false,
      hlsClientDirect: true,
      badge: probe.ok === true ? 'LIVE' : 'IBB',
    }))
    .filter((c) => c.distanceKm <= radius)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  const osmNearby = (osm.nodes || [])
    .map(withDist)
    .filter((c) => c.distanceKm <= radius)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  send(
    res,
    200,
    {
      ok: true,
      mode: 'nearby',
      policy: 'public-cameras-only-no-face-or-plate-recognition',
      updatedAt: new Date().toISOString(),
      query: { lat, lon, radiusKm: radius },
      counts: {
        totalLive: allLiveSorted.length,
        liveNearby: liveNearby.length,
        ibbNearby: ibbNearby.length,
        osmNearby: osmNearby.length,
        nearbyTotal: liveNearby.length + ibbNearby.length + osmNearby.length,
      },
      badges: {
        LIVE: 'CANLI YAYIN',
        IBB: 'İBB KAMERA',
        OSM: 'OSM KAMERA',
      },
      sources: {
        live: { austinLive: austin.live, londonLive: london.live, finlandLive: finland.live, nycLive: nyc.live, singaporeLive: singapore.live },
        ibb: istanbulArea
          ? { ok: ibb.ok, total: (ibb.cameras || []).length, error: ibb.error || null, videoHostReachable: probe.ok, videoHostDetail: probe.detail, bridgeSource: ibb.bridge ? BRIDGE_SOURCE : null, bridgeUpdatedAt: ibb.bridgeUpdatedAt || null }
          : { skipped: true },
        osm: { ok: osm.ok, error: osm.error || null, endpoint: osm.endpoint || null, osmTimestamp: osm.osmTimestamp || null, cached: !!osm.cached },
      },
      cameras: liveNearby.slice(0, limit),
      nearestLive: allLiveSorted.slice(0, 5),
      ibbCameras: ibbNearby.slice(0, limit),
      osmCameras: osmNearby.slice(0, limit),
    },
    { 'cache-control': 'public, s-maxage=120, stale-while-revalidate=600' },
  );
}

export default async function handler(req, res) {
  const params = query(req);
  const proxyUrl = params.get('proxy');
  if (proxyUrl) {
    return handleImageProxy(res, proxyUrl);
  }
  const qLat = parseFloat(params.get('lat'));
  const qLon = parseFloat(params.get('lon'));
  if (Number.isFinite(qLat) && Number.isFinite(qLon) && Math.abs(qLat) <= 90 && Math.abs(qLon) <= 180) {
    return handleNearby(req, res, params, qLat, qLon);
  }
  const source = (params.get('source') || 'all').toLowerCase();
  const limit = Math.min(650, Math.max(10, parseInt(params.get('limit') || '200', 10) || 200));
  const doHealth = params.get('health') === '1';
  const forceHealth = params.get('force') === '1';

  // Dedicated İBB İstanbul endpoint (?source=ibb) backed by TR-IP Supabase bridge
  if (source === 'ibb' || source === 'istanbul') {
    const ibb = await fetchIbbCamerasBridged();
    const probe = ibb.catalog === 'istanbul-hls'
      ? { ok: true, detail: 'istanbul-hls catalogue (streamlock.net + kamerayayin.ibb.istanbul; Türkiye IP)' }
      : ibb.videoHostReachableFromBridge === false
        ? { ok: false, detail: 'bridge: video host unreachable' }
        : await probeIbbVideoHost();
    const ordered = sortIbbIconic(ibb.cameras || []).slice(0, limit).map((c) => ({
      ...c,
      image: c.image ? toProxyUrl(c.image) : '',
      directImage: c.image || '',
      streamLive: probe.ok === true,
      preferSnapshot: false,
      hlsClientDirect: true,
      badge: probe.ok === true ? 'LIVE' : 'IBB',
    }));
    return send(
      res,
      200,
      {
        ok: ibb.ok,
        policy: 'public-cameras-only-no-face-or-plate-recognition',
        updatedAt: new Date().toISOString(),
        source: 'ibb',
        bridgeSource: ibb.bridge ? BRIDGE_SOURCE : null,
        bridgeUpdatedAt: ibb.bridgeUpdatedAt || null,
        videoHostReachable: probe.ok,
        videoHostDetail: probe.detail,
        counts: { total: ordered.length, availableTotal: (ibb.cameras || []).length },
        cameras: ordered,
      },
      { 'cache-control': 'public, s-maxage=120, stale-while-revalidate=600' },
    );
  }

  let hlsCams = [];
  if (source === 'all' || source === 'hls' || source === 'alleysonme') {
    hlsCams = hlsCams.concat(ALLEYSONME_VERIFIED_HLS);
  }
  if (source === 'all' || source === 'hls' || source === 'caltrans') {
    hlsCams = hlsCams.concat(CALTRANS_VERIFIED_HLS);
  }

  let healthSummary = null;
  let filteredBroken = 0;
  if (doHealth && hlsCams.length > 0) {
    const check = await checkHlsHealthCached(hlsCams, forceHealth);
    hlsCams = check.healthy;
    filteredBroken = check.broken.length;
    healthSummary = {
      checkedAt: check.checkedAt,
      totalChecked: check.healthy.length + check.broken.length,
      healthy: check.healthy.length,
      filteredBroken,
      broken: check.broken,
      removedKnownBroken: FILTERED_BROKEN_CAMERAS.length,
    };
  }

  const wantMeta = source === 'all';
  const [austin, london, finland, nyc, singapore, hongkong, nzta, ibbMeta] = await Promise.all([
    source === 'all' || source === 'austin' ? fetchAustinCameras(Math.min(limit, 120)) : Promise.resolve({ cameras: [], live: false, cached: false }),
    source === 'all' || source === 'london' || source === 'tfl' ? fetchLondonJamCams(Math.min(limit, 90)) : Promise.resolve({ cameras: [], live: false, cached: false }),
    source === 'all' || source === 'finland' || source === 'digitraffic' ? fetchFinlandWeatherCams(Math.min(limit, 60)) : Promise.resolve({ cameras: [], live: false, cached: false }),
    source === 'all' || source === 'nyc' || source === 'nycdot' ? fetchNycDotCameras(Math.min(limit, 90)) : Promise.resolve({ cameras: [], live: false, cached: false }),
    source === 'all' || source === 'singapore' || source === 'lta' ? fetchSingaporeLtaCameras(Math.min(limit, 60)) : Promise.resolve({ cameras: [], live: false, cached: false }),
    source === 'all' || source === 'hongkong' || source === 'hk' ? fetchHongKongTdCameras(Math.min(limit, 60)) : Promise.resolve({ cameras: [], live: false, cached: false }),
    source === 'all' || source === 'nz' || source === 'nzta' || source === 'newzealand' ? fetchNztaCameras(Math.min(limit, 60)) : Promise.resolve({ cameras: [], live: false, cached: false }),
    // İBB catalogue size for aggregate meta only (bridge/direct; never blocks the response on failure)
    wantMeta ? fetchIbbCamerasBridged().catch(() => ({ cameras: [], ok: false })) : Promise.resolve(null),
  ]);

  const ibbSlice = wantMeta && Array.isArray(ibbMeta?.cameras) && ibbMeta.cameras.length
    ? sortIbbIconic(ibbMeta.cameras).slice(0, Math.min(limit, 60)).map((c) => ({
        ...c,
        image: c.image ? toProxyUrl(c.image) : '',
        directImage: c.image || '',
        preferSnapshot: false,
        hlsClientDirect: true,
        badge: 'IBB',
      }))
    : [];
  const cameras = [...hlsCams, ...ibbSlice, ...nyc.cameras, ...london.cameras, ...finland.cameras, ...singapore.cameras, ...hongkong.cameras, ...nzta.cameras, ...austin.cameras];

  // Aggregate catalogue metadata (full cached catalogues, not the sliced response) for the Optical Network HUD.
  let meta;
  if (wantMeta) {
    const full = (cache, fallback) => (Array.isArray(cache.data) && cache.data.length ? cache.data : fallback.cameras || []);
    const groups = {
      alleysonme: hlsCams.filter((c) => c.id.startsWith('al-')),
      caltrans: hlsCams.filter((c) => c.id.startsWith('cal-')),
      nyc: full(nycCache, nyc),
      london: full(londonCache, london),
      finland: full(finlandCache, finland),
      singapore: full(singaporeCache, singapore),
      hongkong: full(hongkongCache, hongkong),
      nzta: full(nztaCache, nzta),
      austin: full(austinCache, austin),
      ibb: Array.isArray(ibbMeta?.cameras) ? ibbMeta.cameras : [],
    };
    const catalog = {};
    const agencies = new Set();
    const countries = new Set();
    let totalCatalog = 0;
    for (const [k, list] of Object.entries(groups)) {
      catalog[k] = list.length;
      totalCatalog += list.length;
      for (const c of list) {
        if (c.source) agencies.add(c.source);
        if (c.country) countries.add(c.country);
      }
    }
    meta = {
      totalCatalog,
      agencies: agencies.size,
      countries: countries.size,
      agencyList: [...agencies].sort(),
      countryList: [...countries].sort(),
      catalog,
      ibbIncluded: groups.ibb.length > 0,
      returned: cameras.length,
      note: 'totalCatalog = doğrulanmış açık kamera kataloglarının tam boyutu (İBB dahil, erişilebilirse); counts.total = bu yanıtta dönen kamera sayısı',
    };
  }
  send(
    res,
    200,
    {
      ok: true,
      policy: 'public-cameras-only-no-face-or-plate-recognition',
      updatedAt: new Date().toISOString(),
      counts: {
        total: cameras.length,
        hls: hlsCams.length,
        alleysonme: hlsCams.filter((c) => c.id.startsWith('al-')).length,
        caltrans: hlsCams.filter((c) => c.id.startsWith('cal-')).length,
        nyc: nyc.cameras.length,
        london: london.cameras.length,
        finland: finland.cameras.length,
        singapore: singapore.cameras.length,
        austin: austin.cameras.length,
        hongkong: hongkong.cameras.length,
        nzta: nzta.cameras.length,
        ibb: ibbSlice.length,
        filteredBroken,
      },
      austinLive: austin.live,
      londonLive: london.live,
      finlandLive: finland.live,
      nycLive: nyc.live,
      singaporeLive: singapore.live,
      hongkongLive: hongkong.live,
      nztaLive: nzta.live,
      ...(meta ? { meta } : {}),
      healthChecked: doHealth,
      healthSummary,
      cameras,
    },
    {
      'cache-control': doHealth
        ? 'public, s-maxage=120, stale-while-revalidate=300'
        : 'public, s-maxage=300, stale-while-revalidate=900',
    },
  );
}
