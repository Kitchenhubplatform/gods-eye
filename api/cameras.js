// Verified public live cameras API: City of Austin Open Data + verified ALLEYSONME & Caltrans open .m3u8 streams.
// Strict policy: public cameras only — no face recognition, no license plate reading, no person tracking.
import { send, query, fetchWithTimeout } from './_util.js';

const AUSTIN_API = 'https://data.austintexas.gov/resource/b4k4-adkb.json';
const CACHE_TTL_MS = 5 * 60 * 1000;

// Deeply verified open .m3u8 city/traffic cameras (manifest 200 + variant 200 + live + segment 200 + CORS *).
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
  {
    id: 'al-keywest-whitehead',
    name: 'Key West · Whitehead Street',
    city: 'Key West, FL',
    country: 'ABD',
    lat: 24.5562,
    lon: -81.8012,
    stream: 'https://stream.resortcams.com/live-greenparrot/greenparrot2.stream/playlist.m3u8',
    kind: 'hls',
    source: 'ALLEYSONME / ResortCams',
    sourceUrl: 'https://www.resortcams.com/',
  },
];

// Deeply verified Caltrans CWWP2 open highway .m3u8 cameras (CORS * + live segment HTTP 200).
const CALTRANS_VERIFIED_HLS = [
  { id: 'cal-d1-eureka', name: 'US-101 · Eureka 5th & R St', city: 'Eureka, CA', country: 'ABD', lat: 40.8038, lon: -124.1534, stream: 'https://wzmedia.dot.ca.gov/D1/eureka_5th_r_320x240.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d3-hwy89', name: 'Hwy 89 · West River St (Truckee)', city: 'Truckee, CA', country: 'ABD', lat: 39.3147, lon: -120.2040, stream: 'https://wzmedia.dot.ca.gov/D3/89_West_River_St_PLA89_NB.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d3-sac50', name: 'Hwy 50 · Jefferson Blvd (Sacramento)', city: 'Sacramento, CA', country: 'ABD', lat: 38.5770, lon: -121.5252, stream: 'https://wzmedia.dot.ca.gov/D3/50_Jefferson_Blvd_YOL50_EB_2.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d3-sac5', name: 'I-5 · Q St Offramp (Sacramento)', city: 'Sacramento, CA', country: 'ABD', lat: 38.5675, lon: -121.5111, stream: 'https://wzmedia.dot.ca.gov/D3/5_Q_St_Ofr_SAC5_NB_2.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d4-us101', name: 'US-101 · SR-116 (Bay Area North)', city: 'Cotati, CA', country: 'ABD', lat: 38.3316, lon: -122.7130, stream: 'https://wzmedia.dot.ca.gov/D4/S101_at_JCT_116.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d10-i5', name: 'I-5 NB · Charter Way (Stockton)', city: 'Stockton, CA', country: 'ABD', lat: 37.9355, lon: -121.2971, stream: 'https://wzmedia.dot.ca.gov/D10/SJ_NB5_SO_Charter.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d5-sr156', name: 'SR-156 · San Felipe Rd', city: 'Hollister, CA', country: 'ABD', lat: 36.9078, lon: -121.4036, stream: 'https://wzmedia.dot.ca.gov/D5/156atSanFelipeRd.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d6-sr99', name: 'SR-99 · Hosking Ave (Bakersfield)', city: 'Bakersfield, CA', country: 'ABD', lat: 35.2814, lon: -119.0266, stream: 'https://wzmedia.dot.ca.gov/D6/99_Hosking_Ave.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d5-toro', name: 'US-101 · Toro Canyon Rd (Santa Barbara)', city: 'Santa Barbara, CA', country: 'ABD', lat: 34.4165, lon: -119.5699, stream: 'https://wzmedia.dot.ca.gov/D5/101atToroCanyonRd.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d7-i110', name: 'I-110 · Downtown LA Tunnels', city: 'Los Angeles, CA', country: 'ABD', lat: 34.0759, lon: -118.2310, stream: 'https://wzmedia.dot.ca.gov/D7/CCTV-192.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d7-sr1', name: 'SR-1 Pacific Coast Hwy · Bay Club Dr', city: 'Malibu / LA, CA', country: 'ABD', lat: 34.0395, lon: -118.5457, stream: 'https://wzmedia.dot.ca.gov/D7/CCTV-245.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d12-sr57', name: 'SR-57 · Lambert St (Orange County)', city: 'Brea, CA', country: 'ABD', lat: 33.9256, lon: -117.8799, stream: 'https://wzmedia.dot.ca.gov/D12/NB57Lambert.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
  { id: 'cal-d11-i15', name: 'I-15 · Centre City Pkwy (San Diego)', city: 'Escondido, CA', country: 'ABD', lat: 33.0819, lon: -117.0724, stream: 'https://wzmedia.dot.ca.gov/D11/C088_NB_15_at_Centre_City_Pkwy.stream/playlist.m3u8', kind: 'hls', source: 'Caltrans CWWP2', sourceUrl: 'https://cwwp2.dot.ca.gov/' },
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

function resolveUrl(base, rel) {
  try { return new URL(rel, base).href; } catch { return null; }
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

async function fetchAustinCameras(limit = 200) {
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

export default async function handler(req, res) {
  const params = query(req);
  const source = (params.get('source') || 'all').toLowerCase();
  const limit = Math.min(500, Math.max(10, parseInt(params.get('limit') || '200', 10) || 200));
  const doHealth = params.get('health') === '1';

  let hlsCams = [];
  if (source === 'all' || source === 'hls' || source === 'alleysonme') {
    hlsCams = hlsCams.concat(ALLEYSONME_VERIFIED_HLS);
  }
  if (source === 'all' || source === 'hls' || source === 'caltrans') {
    hlsCams = hlsCams.concat(CALTRANS_VERIFIED_HLS);
  }

  let filteredBroken = 0;
  if (doHealth && hlsCams.length > 0) {
    const checks = await Promise.all(hlsCams.map(async (c) => ({ c, res: await verifyHlsStream(c.stream, 5500) })));
    const healthy = [];
    for (const item of checks) {
      if (item.res.ok) healthy.push({ ...item.c, verifiedAt: new Date().toISOString() });
      else filteredBroken++;
    }
    hlsCams = healthy;
  }

  let austin = { cameras: [], live: false, cached: false };
  if (source === 'all' || source === 'austin') {
    austin = await fetchAustinCameras(limit);
  }

  const cameras = [...hlsCams, ...austin.cameras];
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
        austin: austin.cameras.length,
        filteredBroken,
      },
      austinLive: austin.live,
      healthChecked: doHealth,
      cameras,
    },
    {
      'cache-control': doHealth
        ? 'public, s-maxage=120, stale-while-revalidate=300'
        : 'public, s-maxage=300, stale-while-revalidate=900',
    },
  );
}
