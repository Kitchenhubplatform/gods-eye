// Verified public HLS cameras and global/Turkish live news TV & radio streams.
// Every stream below was deep-verified: manifest HTTP 200 (#EXTM3U) -> variant HTTP 200 -> no #EXT-X-ENDLIST -> media segment HTTP 200 + CORS.

export const VERIFIED_HLS_CAMERAS = [
  // ALLEYSONME verified European live city cameras (deep-verified 200 + CORS *)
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
  // Caltrans CWWP2 verified open highway .m3u8 cameras (all 13 deep-verified HTTP 200 + CORS *)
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

export const VERIFIED_AUSTIN_SEED = [
  { id: 'austin-229', name: 'Ben White Blvd / Lamar Blvd', city: 'Austin, TX', country: 'ABD', lat: 30.2335, lon: -97.7924, image: 'https://cctv.austinmobility.io/image/229.jpg', kind: 'snapshot', source: 'City of Austin Open Data', sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb' },
  { id: 'austin-232', name: 'Duval Rd / Jollyville Rd', city: 'Austin, TX', country: 'ABD', lat: 30.4152, lon: -97.7478, image: 'https://cctv.austinmobility.io/image/232.jpg', kind: 'snapshot', source: 'City of Austin Open Data', sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb' },
  { id: 'austin-233', name: 'FM 969 Rd / Decker Ln', city: 'Austin, TX', country: 'ABD', lat: 30.2898, lon: -97.6305, image: 'https://cctv.austinmobility.io/image/233.jpg', kind: 'snapshot', source: 'City of Austin Open Data', sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb' },
  { id: 'austin-234', name: 'US 290 Hwy / William Cannon Dr', city: 'Austin, TX', country: 'ABD', lat: 30.2323, lon: -97.8772, image: 'https://cctv.austinmobility.io/image/234.jpg', kind: 'snapshot', source: 'City of Austin Open Data', sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb' },
  { id: 'austin-237', name: 'Anderson Ln / Northcrest Blvd', city: 'Austin, TX', country: 'ABD', lat: 30.3519, lon: -97.7097, image: 'https://cctv.austinmobility.io/image/237.jpg', kind: 'snapshot', source: 'City of Austin Open Data', sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb' },
  { id: 'austin-238', name: 'Lake Austin Blvd / Redbud Trl', city: 'Austin, TX', country: 'ABD', lat: 30.2921, lon: -97.7848, image: 'https://cctv.austinmobility.io/image/238.jpg', kind: 'snapshot', source: 'City of Austin Open Data', sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb' },
];

// Deep-verified Turkish & Global live news TV & radio HLS streams.
export const VERIFIED_BROADCAST_STREAMS = [
  // Turkish News & Public TV
  { id: 'trthaber', name: 'TRT Haber', group: 'Türkçe Canlı TV', kind: 'tv', lang: 'TR', city: 'Ankara', country: 'Türkiye', lat: 39.9208, lon: 32.8541, source: 'TRT', sourceUrl: 'https://www.trthaber.com/', url: 'https://tv-trthaber.medya.trt.com.tr/master.m3u8' },
  { id: 'trt1', name: 'TRT 1', group: 'Türkçe Canlı TV', kind: 'tv', lang: 'TR', city: 'Ankara', country: 'Türkiye', lat: 39.9280, lon: 32.8620, source: 'TRT', sourceUrl: 'https://www.trt1.com.tr/', url: 'https://tv-trt1.medya.trt.com.tr/master.m3u8' },
  { id: 'trtavaz', name: 'TRT Avaz', group: 'Türkçe Canlı TV', kind: 'tv', lang: 'TR', city: 'Ankara', country: 'Türkiye', lat: 39.9140, lon: 32.8450, source: 'TRT', sourceUrl: 'https://www.trtavaz.com.tr/', url: 'https://tv-trtavaz.medya.trt.com.tr/master.m3u8' },
  { id: 'halktv', name: 'Halk TV', group: 'Türkçe Canlı TV', kind: 'tv', lang: 'TR', city: 'İstanbul', country: 'Türkiye', lat: 41.0660, lon: 28.9940, source: 'Halk TV', sourceUrl: 'https://halktv.com.tr/', url: 'https://halktv-live.daioncdn.net/halktv/halktv.m3u8' },
  // Global News TV
  { id: 'trtworld', name: 'TRT World', group: 'Küresel Haber TV', kind: 'tv', lang: 'EN', city: 'İstanbul', country: 'Türkiye', lat: 41.0500, lon: 28.9900, source: 'TRT World', sourceUrl: 'https://www.trtworld.com/', url: 'https://tv-trtworld.medya.trt.com.tr/master.m3u8' },
  { id: 'aljazeera-en', name: 'Al Jazeera English', group: 'Küresel Haber TV', kind: 'tv', lang: 'EN', city: 'Doha', country: 'Katar', lat: 25.3176, lon: 51.4912, source: 'Al Jazeera', sourceUrl: 'https://www.aljazeera.com/', url: 'https://live-hls-apps-aje-fa.getaj.net/AJE/index.m3u8' },
  { id: 'dw-en', name: 'DW News (English)', group: 'Küresel Haber TV', kind: 'tv', lang: 'EN', city: 'Berlin', country: 'Almanya', lat: 52.5364, lon: 13.3858, source: 'Deutsche Welle', sourceUrl: 'https://www.dw.com/', url: 'https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/index.m3u8' },
  { id: 'dw-ar', name: 'DW Arabic', group: 'Küresel Haber TV', kind: 'tv', lang: 'AR', city: 'Bonn', country: 'Almanya', lat: 50.7176, lon: 7.1277, source: 'Deutsche Welle', sourceUrl: 'https://www.dw.com/', url: 'https://dwamdstream103.akamaized.net/hls/live/2015526/dwstream103/index.m3u8' },
  { id: 'trtarabi', name: 'TRT Arabi', group: 'Küresel Haber TV', kind: 'tv', lang: 'AR', city: 'İstanbul', country: 'Türkiye', lat: 41.0550, lon: 28.9950, source: 'TRT', sourceUrl: 'https://www.trtarabi.com/', url: 'https://tv-trtarabi.medya.trt.com.tr/master.m3u8' },
  // Turkish Live Radio (all 5 verified with live audio segments)
  { id: 'radyo1', name: 'TRT Radyo 1', group: 'Türkçe Canlı Radyo', kind: 'radio', lang: 'TR', city: 'Ankara', country: 'Türkiye', lat: 39.9255, lon: 32.8369, source: 'TRT Radyo', sourceUrl: 'https://radyo.trt.net.tr/', url: 'https://rd-trtradyo1.medya.trt.com.tr/master.m3u8' },
  { id: 'trtfm', name: 'TRT FM', group: 'Türkçe Canlı Radyo', kind: 'radio', lang: 'TR', city: 'İstanbul', country: 'Türkiye', lat: 41.0455, lon: 28.9885, source: 'TRT Radyo', sourceUrl: 'https://radyo.trt.net.tr/', url: 'https://rd-trtfm.medya.trt.com.tr/master.m3u8' },
  { id: 'radyo3', name: 'TRT Radyo 3', group: 'Türkçe Canlı Radyo', kind: 'radio', lang: 'TR', city: 'Ankara', country: 'Türkiye', lat: 39.9210, lon: 32.8420, source: 'TRT Radyo', sourceUrl: 'https://radyo.trt.net.tr/', url: 'https://rd-trtradyo3.medya.trt.com.tr/master.m3u8' },
  { id: 'nagme', name: 'TRT Nağme', group: 'Türkçe Canlı Radyo', kind: 'radio', lang: 'TR', city: 'İstanbul', country: 'Türkiye', lat: 41.0480, lon: 28.9920, source: 'TRT Radyo', sourceUrl: 'https://radyo.trt.net.tr/', url: 'https://rd-trtnagme.medya.trt.com.tr/master.m3u8' },
  { id: 'turku', name: 'TRT Türkü', group: 'Türkçe Canlı Radyo', kind: 'radio', lang: 'TR', city: 'Ankara', country: 'Türkiye', lat: 39.9180, lon: 32.8510, source: 'TRT Radyo', sourceUrl: 'https://radyo.trt.net.tr/', url: 'https://rd-trtturku.medya.trt.com.tr/master.m3u8' },
];

export const FILTERED_BROKEN_STREAMS = [
  { id: 'al-keywest-whitehead', name: 'Key West · Whitehead Street', reason: 'Manifest HTTP 404 (25.12.2026 canlı sağlık kontrolünde ayıklandı)' },
  { id: 'radyohaber', name: 'TRT Radyo Haber', reason: 'Bayat #EXT-X-ENDLIST ve 404 .aac segmentleri' },
  { id: 'trtbelgesel', name: 'TRT Belgesel', reason: 'Manifest HTTP 404' },
];

function resolveUrl(base, rel) {
  try { return new URL(rel, base).href; } catch { return null; }
}

async function fetchTimed(url, timeoutMs, opts = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeoutMs);
  try {
    return await fetch(url, { ...opts, signal: c.signal });
  } finally {
    clearTimeout(t);
  }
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
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, worker));
  return out;
}

/**
 * Browser-side deep HLS live verification:
 * manifest 200 (#EXTM3U) -> variant 200 -> no #EXT-X-ENDLIST -> segment 200.
 */
export async function verifyHlsLive(url, timeoutMs = 5500) {
  try {
    const r1 = await fetchTimed(url, timeoutMs);
    if (!r1.ok) return { ok: false, reason: `Manifest HTTP ${r1.status}` };
    let text = await r1.text();
    if (!text.includes('#EXTM3U')) return { ok: false, reason: 'Geçersiz #EXTM3U' };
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
      if (!variant) return { ok: false, reason: 'Variant yok' };
      const r2 = await fetchTimed(variant, timeoutMs);
      if (!r2.ok) return { ok: false, reason: `Variant HTTP ${r2.status}` };
      text = await r2.text();
      if (!text.includes('#EXTM3U')) return { ok: false, reason: 'Variant geçersiz' };
      baseUrl = variant;
    }

    if (text.includes('#EXT-X-ENDLIST')) {
      return { ok: false, reason: 'Bayat yayın (#EXT-X-ENDLIST)' };
    }

    const segLine = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (!segLine) return { ok: false, reason: 'Segment bulunamadı' };
    const segUrl = resolveUrl(baseUrl, segLine);
    if (!segUrl) return { ok: false, reason: 'Geçersiz segment URL' };

    try {
      const head = await fetchTimed(segUrl, timeoutMs, { method: 'HEAD' });
      if (head.ok) return { ok: true, reason: 'CANLI (segment 200)' };
    } catch { /* fall through */ }

    const get = await fetchTimed(segUrl, timeoutMs, { headers: { Range: 'bytes=0-1023' } });
    if (get.ok || get.status === 206) return { ok: true, reason: 'CANLI (segment GET 200)' };
    return { ok: false, reason: `Segment HTTP ${get.status}` };
  } catch (err) {
    return { ok: false, reason: err?.name === 'AbortError' ? 'Zaman aşımı' : (err?.message || 'Erişim hatası') };
  }
}

export async function verifySnapshotUrl(url, timeoutMs = 4500) {
  try {
    const r = await fetchTimed(url, timeoutMs, { method: 'HEAD' });
    const ct = r.headers.get('content-type') || '';
    if (r.ok && ct.includes('image')) return { ok: true, reason: 'CANLI (image 200)' };
    return { ok: false, reason: `HTTP ${r.status}` };
  } catch (err) {
    return { ok: false, reason: err?.name === 'AbortError' ? 'Zaman aşımı' : (err?.message || 'Erişim hatası') };
  }
}

export async function checkBroadcastHealth(streams, timeoutMs = 5500) {
  const results = await mapPool(streams, 6, async (s) => ({
    stream: s,
    check: await verifyHlsLive(s.url, timeoutMs),
  }));
  const live = [];
  const broken = [];
  for (const item of results) {
    if (item.check.ok) live.push(item.stream);
    else broken.push({ ...item.stream, reason: item.check.reason });
  }
  return { live, broken, checkedAt: Date.now() };
}

export async function checkCameraHealth(cameras, { timeoutMs = 5500, concurrency = 6 } = {}) {
  const results = await mapPool(cameras, concurrency, async (cam) => {
    if (cam.stream) return { cam, check: await verifyHlsLive(cam.stream, timeoutMs) };
    if (cam.image) return { cam, check: await verifySnapshotUrl(cam.image, Math.min(timeoutMs, 4500)) };
    return { cam, check: { ok: false, reason: 'Akış URL yok' } };
  });
  const live = [];
  const broken = [];
  for (const item of results) {
    if (item.check.ok) live.push(item.cam);
    else broken.push({ ...item.cam, reason: item.check.reason });
  }
  return { live, broken, checkedAt: Date.now() };
}
