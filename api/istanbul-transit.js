import { send, query, fetchWithTimeout } from './_util.js';
import { readBridge, BRIDGE_SOURCE } from './_bridge.js';

const IETT_SOAP_URL = 'https://api.ibb.gov.tr/iett/FiloDurum/SeferGerceklesme.asmx';
const METRO_LINES_URL = 'https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetLines';
const SEHIR_HATLARI_KML_URL =
  'https://data.ibb.gov.tr/dataset/b47b5391-bcca-4bb3-a575-8ece68901d5d/resource/bcbeff5d-14d7-4ec0-a211-4c4d3e96cfba/download/ehir-hatlar-iskeleleri.kml';

const METROBUS_LINES = ['34', '34A', '34AS', '34BZ', '34C', '34G', '34T', '34Z'];

// Istanbul bounding box (prevents (0,0) or rogue GPS outliers)
function inIstanbul(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon)
    && lat >= 40.75 && lat <= 41.35
    && lon >= 28.45 && lon <= 29.60;
}

function num(v, fallback = 0) {
  const n = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
}

function decodeXmlEntities(s) {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

async function soapJson(action, innerBody, resultTag, timeoutMs = 12000) {
  const envelope =
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
    '<soap:Body>' + innerBody + '</soap:Body>' +
    '</soap:Envelope>';

  const res = await fetchWithTimeout(IETT_SOAP_URL, timeoutMs, {
    method: 'POST',
    headers: {
      'content-type': 'text/xml; charset=utf-8',
      'soapaction': 'http://tempuri.org/' + action,
    },
    body: envelope,
  });
  if (!res.ok) throw new Error(`IETT ${action} HTTP ${res.status}`);
  const xml = await res.text();
  const openTag = `<${resultTag}>`, closeTag = `</${resultTag}>`;
  const s = xml.indexOf(openTag), e = xml.indexOf(closeTag);
  if (s === -1 || e === -1 || e <= s) return [];
  const raw = decodeXmlEntities(xml.slice(s + openTag.length, e).trim());
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

async function fetchMetrobusLines() {
  const settled = await Promise.allSettled(
    METROBUS_LINES.map(async (line) => {
      const rows = await soapJson(
        'GetHatOtoKonum_json',
        `<GetHatOtoKonum_json xmlns="http://tempuri.org/"><HatKodu>${line}</HatKodu></GetHatOtoKonum_json>`,
        'GetHatOtoKonum_jsonResult',
        11000
      );
      return { line, rows };
    })
  );

  const byKapino = new Map();
  const lineCounts = {};

  for (const r of settled) {
    if (r.status !== 'fulfilled') continue;
    const { line, rows } = r.value;
    let validForLine = 0;
    for (const item of rows) {
      const lat = num(item.enlem ?? item.Enlem, NaN);
      const lon = num(item.boylam ?? item.Boylam, NaN);
      if (!inIstanbul(lat, lon)) continue;
      const kapino = String(item.kapino ?? item.KapiNo ?? '').trim();
      if (!kapino) continue;
      validForLine++;
      const ts = String(item.son_konum_zamani ?? item.Saat ?? '').trim();
      const prev = byKapino.get(kapino);
      if (!prev || ts >= prev.saat) {
        byKapino.set(kapino, {
          kapino,
          hatkodu: String(item.hatkodu || line).trim(),
          hatad: String(item.hatad || '').trim(),
          yon: String(item.yon || '').trim(),
          lat: +lat.toFixed(6),
          lon: +lon.toFixed(6),
          saat: ts,
          yakinDurak: String(item.yakinDurakKodu || '').trim(),
          hiz: null,
          plaka: '',
        });
      }
    }
    if (validForLine > 0) lineCounts[line] = validForLine;
  }

  return { vehicles: [...byKapino.values()], lineCounts };
}

async function fetchIettFleet() {
  const rows = await soapJson(
    'GetFiloAracKonum_json',
    '<GetFiloAracKonum_json xmlns="http://tempuri.org/" />',
    'GetFiloAracKonum_jsonResult',
    14000
  );
  return rows;
}

function parseKmlPiers(xml) {
  const piers = [];
  const pmRe = /<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi;
  let m;
  while ((m = pmRe.exec(xml)) !== null) {
    const block = m[1];
    const nameM = block.match(/<name>([\s\S]*?)<\/name>/i);
    const coordM = block.match(/<coordinates>([\s\S]*?)<\/coordinates>/i);
    if (!nameM || !coordM) continue;
    const name = decodeXmlEntities(nameM[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim());
    const parts = coordM[1].trim().split(/[\s,]+/);
    const lon = num(parts[0], NaN);
    const lat = num(parts[1], NaN);
    if (!inIstanbul(lat, lon)) continue;
    const isCarFerry = /ARABALI/i.test(name);
    const region =
      /ADASI|ADA$/i.test(name) ? 'Adalar'
      : /HALİÇ|EYÜP|BALAT|FENER|KASIMPAŞA|HASKÖY|SÜTLÜCE|AYVANSARAY/i.test(name) ? 'Haliç'
      : /KAVAĞI|SARIYER|BÜYÜKDERE|BEYKOZ|PAŞABAHÇE|ÇUBUKLU|İSTİNYE|EMİRGAN|KANLICA|KANDİLLİ|BEBEK|ARNAVUTKÖY|AŞİYAN|ANADOLU HİSARI|KÜÇÜKSU|ÇENGELKÖY|BEYLERBEYİ|ORTAKÖY|KUZGUNCUK|YENİKÖY|POYRAZ|Kuruçeşme/i.test(name) ? 'Boğaz'
      : 'Marmara / Merkez';
    piers.push({
      id: 'pier-' + piers.length,
      name,
      lat: +lat.toFixed(6),
      lon: +lon.toFixed(6),
      kind: isCarFerry ? 'Arabalı Vapur' : 'Şehir Hatları Vapuru',
      region,
    });
  }
  return piers;
}

// Sea-corridor ferry routes strictly following Bosphorus / Golden Horn / Marmara open water
// so routes NEVER cut across peninsulas, buildings, or shorelines.
const FERRY_ROUTES = [
  {
    id: 'sh-kadikoy-eminonu',
    name: 'Kadıköy – Karaköy – Eminönü',
    kind: 'Vapur Hattı',
    color: '#00e5ff',
    coords: [
      [29.0217, 40.9916], [29.0130, 40.9975], [29.0010, 41.0065],
      [28.9900, 41.0140], [28.9810, 41.0195], [28.9768, 41.0215], [28.9762, 41.0170],
    ],
  },
  {
    id: 'sh-kadikoy-besiktas',
    name: 'Kadıköy – Beşiktaş',
    kind: 'Vapur Hattı',
    color: '#00d2ff',
    coords: [
      [29.0217, 40.9916], [29.0140, 41.0010], [29.0075, 41.0145],
      [29.0055, 41.0290], [29.0073, 41.0410],
    ],
  },
  {
    id: 'sh-uskudar-besiktas',
    name: 'Üsküdar – Beşiktaş',
    kind: 'Vapur Hattı',
    color: '#38bdf8',
    coords: [
      [29.0152, 41.0276], [29.0110, 41.0335], [29.0073, 41.0410],
    ],
  },
  {
    id: 'sh-uskudar-kabatas',
    name: 'Üsküdar – Kabataş',
    kind: 'Vapur Hattı',
    color: '#38bdf8',
    coords: [
      [29.0152, 41.0276], [29.0050, 41.0305], [28.9943, 41.0328],
    ],
  },
  {
    id: 'sh-uskudar-eminonu',
    name: 'Üsküdar – Eminönü',
    kind: 'Vapur Hattı',
    color: '#22d3ee',
    coords: [
      [29.0152, 41.0276], [29.0020, 41.0230], [28.9890, 41.0195], [28.9762, 41.0170],
    ],
  },
  {
    id: 'sh-halic',
    name: 'Üsküdar – Karaköy – Haliç (Eyüpsultan)',
    kind: 'Haliç Hattı',
    color: '#06b6d4',
    coords: [
      [28.9768, 41.0215], [28.9690, 41.0194], [28.9663, 41.0304],
      [28.9526, 41.0310], [28.9492, 41.0349], [28.9491, 41.0407],
      [28.9448, 41.0408], [28.9408, 41.0467], [28.9378, 41.0473],
    ],
  },
  {
    id: 'sh-bogaz',
    name: 'Boğaz Hattı (Eminönü – Sarıyer – Anadolu Kavağı)',
    kind: 'Boğaz Hattı',
    color: '#0ea5e9',
    coords: [
      [28.9943, 41.0328], [29.0073, 41.0410], [29.0255, 41.0474],
      [29.0446, 41.0449], [29.0434, 41.0668], [29.0510, 41.0750],
      [29.0582, 41.0745], [29.0649, 41.0797], [29.0600, 41.0920],
      [29.0600, 41.1030], [29.0680, 41.1120], [29.0750, 41.1220],
      [29.0840, 41.1350], [29.0700, 41.1550], [29.0572, 41.1664],
      [29.0750, 41.1817], [29.0882, 41.1735],
    ],
  },
  {
    id: 'sh-istinye-cubuklu',
    name: 'İstinye – Çubuklu Arabalı Vapur',
    kind: 'Arabalı Vapur',
    color: '#67e8f9',
    coords: [
      [29.0568, 41.1134], [29.0700, 41.1108], [29.0831, 41.1086],
    ],
  },
  {
    id: 'sh-adalar',
    name: 'Kabataş – Kadıköy – Adalar (Kınalıada · Burgazada · Heybeliada · Büyükada)',
    kind: 'Adalar Hattı',
    color: '#00f0ff',
    coords: [
      [28.9943, 41.0328], [29.0050, 41.0120], [29.0217, 40.9916],
      [29.0180, 40.9700], [29.0350, 40.9350], [29.0555, 40.9106],
      [29.0704, 40.8811], [29.1016, 40.8768], [29.1283, 40.8749],
    ],
  },
  {
    id: 'sh-bostanci-adalar',
    name: 'Bostancı – Adalar',
    kind: 'Adalar Hattı',
    color: '#22d3ee',
    coords: [
      [29.0940, 40.9516], [29.1100, 40.9100], [29.1283, 40.8749],
    ],
  },
];

async function fetchInfra() {
  const [metroRes, kmlRes] = await Promise.allSettled([
    fetchWithTimeout(METRO_LINES_URL, 10000).then((r) => (r.ok ? r.json() : null)),
    fetchWithTimeout(SEHIR_HATLARI_KML_URL, 10000).then((r) => (r.ok ? r.text() : '')),
  ]);

  const metroLines = [];
  if (metroRes.status === 'fulfilled' && Array.isArray(metroRes.value?.Data)) {
    for (const ln of metroRes.value.Data) {
      const col = ln.Color
        ? `rgb(${ln.Color.Color_R ?? 0}, ${ln.Color.Color_G ?? 229}, ${ln.Color.Color_B ?? 255})`
        : null;
      metroLines.push({
        code: String(ln.Name || '').trim(),
        description: String(ln.Description || '').trim(),
        active: ln.IsActive !== false,
        firstTime: ln.FirstTime || '',
        lastTime: ln.LastTime || '',
        color: col,
      });
    }
  }

  let piers = [];
  if (kmlRes.status === 'fulfilled' && kmlRes.value) {
    piers = parseKmlPiers(kmlRes.value);
  }

  return {
    metroLines,
    piers,
    ferryRoutes: FERRY_ROUTES,
  };
}

export default async function handler(req, res) {
  const q = query(req);
  const type = (q.get('type') || 'all').toLowerCase();
  const limit = Math.max(50, Math.min(1500, parseInt(q.get('limit') || '650', 10) || 650));
  const movingOnly = q.get('moving') === '1';

  const hdrs = {
    'cache-control': type === 'infra'
      ? 'public, s-maxage=1800, stale-while-revalidate=3600'
      : 'public, s-maxage=20, stale-while-revalidate=60',
    'access-control-allow-origin': '*',
  };

  // 1) TR-IP bridge cache in Supabase (İBB blocks/times out from Vercel US region).
  try {
    if (type === 'infra') {
      const row = await readBridge('istanbul_transit_infra', 4000);
      const p = row?.payload;
      if (p && row.ageMs < 24 * 3600 * 1000 && ((p.metroLines || []).length || (p.piers || []).length)) {
        return send(res, 200, { ...p, type: 'infra', bridgeSource: BRIDGE_SOURCE, bridgeUpdatedAt: row.updatedAt }, hdrs);
      }
    } else if (type === 'all' || type === 'bus' || type === 'metrobus') {
      const row = await readBridge('istanbul_transit_vehicles', 4000);
      const p = row?.payload;
      if (p && row.ageMs < 15 * 60 * 1000 && ((p.metrobus || []).length || (p.buses || []).length)) {
        if (type === 'metrobus') {
          return send(res, 200, {
            type: 'metrobus',
            source: p.source,
            fetchedAt: p.fetchedAt,
            count: (p.metrobus || []).length,
            lineCounts: p.metrobusLineCounts || {},
            metrobus: p.metrobus || [],
            bridgeSource: BRIDGE_SOURCE,
            bridgeUpdatedAt: row.updatedAt,
          }, hdrs);
        }
        let buses = Array.isArray(p.buses) ? p.buses : [];
        if (movingOnly) buses = buses.filter((b) => b.hiz > 0);
        buses = buses.slice(0, limit);
        const metrobus = type === 'bus' ? [] : (p.metrobus || []);
        return send(res, 200, {
          ...p,
          type,
          metrobus,
          metrobusCount: type === 'bus' ? 0 : (p.metrobus || []).length,
          buses,
          busReturned: buses.length,
          bridgeSource: BRIDGE_SOURCE,
          bridgeUpdatedAt: row.updatedAt,
        }, hdrs);
      }
    }
  } catch { /* fall through to direct İBB fetch */ }

  try {
    if (type === 'infra') {
      const infra = await fetchInfra();
      return send(res, 200, {
        type: 'infra',
        source: 'İBB Açık Veri · Metro İstanbul · Şehir Hatları',
        fetchedAt: new Date().toISOString(),
        ...infra,
      }, hdrs);
    }

    if (type === 'metrobus') {
      const mb = await fetchMetrobusLines();
      return send(res, 200, {
        type: 'metrobus',
        source: 'İBB İETT FiloDurum (GetHatOtoKonum_json)',
        fetchedAt: new Date().toISOString(),
        count: mb.vehicles.length,
        lineCounts: mb.lineCounts,
        metrobus: mb.vehicles,
      }, hdrs);
    }

    // 'bus' or 'all'
    const [mbSettled, fleetSettled] = await Promise.allSettled([
      type === 'all' ? fetchMetrobusLines() : Promise.resolve({ vehicles: [], lineCounts: {} }),
      fetchIettFleet(),
    ]);

    const mb = mbSettled.status === 'fulfilled' ? mbSettled.value : { vehicles: [], lineCounts: {} };
    const fleet = fleetSettled.status === 'fulfilled' ? fleetSettled.value : [];

    // Index fleet by KapiNo to enrich Metrobus with speed & plate, and separate regular IETT buses
    const fleetByKapi = new Map();
    const mbKapinos = new Set(mb.vehicles.map((v) => v.kapino));
    const busesRaw = [];
    let movingTotal = 0;

    for (const item of fleet) {
      const kapino = String(item.KapiNo ?? '').trim();
      const lat = num(item.Enlem, NaN);
      const lon = num(item.Boylam, NaN);
      const hiz = Math.max(0, Math.round(num(item.Hiz, 0)));
      const plaka = String(item.Plaka ?? '').trim();
      if (kapino) fleetByKapi.set(kapino, { hiz, plaka, saat: String(item.Saat ?? '').trim() });

      if (!inIstanbul(lat, lon)) continue;
      // Exclude Metrobus vehicles from regular IETT bus list
      if (mbKapinos.has(kapino) || /^M\d/i.test(kapino)) continue;

      if (hiz > 0) movingTotal++;
      if (movingOnly && hiz <= 0) continue;

      busesRaw.push({
        kapino: kapino || '—',
        operator: String(item.Operator ?? 'İETT').trim(),
        garaj: String(item.Garaj ?? '').trim(),
        plaka,
        hiz,
        saat: String(item.Saat ?? '').trim(),
        lat: +lat.toFixed(6),
        lon: +lon.toFixed(6),
      });
    }

    // Enrich Metrobus with speed & plate from live fleet feed
    for (const v of mb.vehicles) {
      const match = fleetByKapi.get(v.kapino);
      if (match) {
        v.hiz = match.hiz;
        v.plaka = match.plaka;
      }
    }

    // Compute current Istanbul (UTC+3) seconds-of-day so we rank genuinely fresh telemetry first
    const nowTsi = new Date(Date.now() + 3 * 3600 * 1000);
    const nowSec = nowTsi.getUTCHours() * 3600 + nowTsi.getUTCMinutes() * 60 + nowTsi.getUTCSeconds();
    function ageSec(hhmmss) {
      const parts = String(hhmmss || '').split(':').map(Number);
      if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return 86400;
      const s = parts[0] * 3600 + parts[1] * 60 + (Number.isFinite(parts[2]) ? parts[2] : 0);
      let d = nowSec - s;
      if (d < -300) d += 86400; // yesterday late night
      return Math.max(0, d);
    }

    // Prioritize fresh (<=15 min) & moving buses first, then cap to keep 3D globe silky smooth
    busesRaw.sort((a, b) => {
      const af = ageSec(a.saat) <= 900 ? 1 : 0;
      const bf = ageSec(b.saat) <= 900 ? 1 : 0;
      if (af !== bf) return bf - af;
      const am = a.hiz > 0 ? 1 : 0;
      const bm = b.hiz > 0 ? 1 : 0;
      if (am !== bm) return bm - am;
      const da = ageSec(a.saat), db = ageSec(b.saat);
      if (Math.abs(da - db) > 30) return da - db;
      return b.hiz - a.hiz;
    });

    const buses = busesRaw.slice(0, limit);

    return send(res, 200, {
      type,
      source: 'İBB İETT FiloDurum (Canlı SOAP/JSON)',
      fetchedAt: new Date().toISOString(),
      metrobusCount: mb.vehicles.length,
      metrobusLineCounts: mb.lineCounts,
      metrobus: mb.vehicles,
      busTotalFleet: fleet.length - mb.vehicles.length,
      busMovingCount: movingTotal,
      busReturned: buses.length,
      buses,
    }, hdrs);
  } catch (e) {
    return send(res, 502, { error: String(e?.message || e), source: 'İBB İETT' });
  }
}
