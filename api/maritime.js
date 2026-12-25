// Maritime & Global Infrastructure proxy:
// GET /api/maritime
//   → live AIS from Digitraffic (Baltic/Finland) + optional AISStream.io (7 strategic chokepoints when AISSTREAM_API_KEY is set).
//   Rows: [mmsi, lon, lat, sog, cog, heading, navStat, name, shipType, destination, callSign, draughtDm, imo, eta, tsMs, meta]
// GET /api/maritime?mode=ixp                   → PeeringDB Internet Exchange Points (ix ⨝ ixfac ⨝ fac)
// GET /api/maritime?mode=ports                 → Natural Earth 10m Global Ports (1,081 ports)
// GET /api/maritime?mode=energy                → WRI Global Power Plant Database (Nuclear + >=1000 MW + TR >=250 MW)
// GET /api/maritime?detail=cable&id=<slug>     → TeleGeography cable detail
// GET /api/maritime?detail=landing&id=<slug>   → TeleGeography landing point detail
// GET /api/maritime?detail=landing-index       → TeleGeography landing point index
import { send, query, fetchWithTimeout } from './_util.js';

const DT_HEADERS = {
  'Digitraffic-User': 'Kitchenhubplatform/gods-eye',
  'Accept-Encoding': 'gzip',
  accept: 'application/json',
};
const LOC_URL = 'https://meri.digitraffic.fi/api/ais/v1/locations';
const VES_URL = 'https://meri.digitraffic.fi/api/ais/v1/vessels';
const TG = 'https://www.submarinecablemap.com/api/v3';
const PDB = 'https://www.peeringdb.com/api';
const NE_PORTS_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_ports.geojson';
const WRI_GPPD_URL = 'https://raw.githubusercontent.com/wri/global-power-plant-database/master/output_database/global_power_plant_database.csv';
const OFAC_SDN_URL = 'https://www.treasury.gov/ofac/downloads/sdn.csv';
const SLUG = /^[a-z0-9][a-z0-9-]{0,120}$/;

// Bounding boxes for 7 strategic chokepoints (AISStream format: [[latMin, lonMin], [latMax, lonMax]])
const CHOKEPOINT_BBOXES = [
  [[40.98, 28.95], [41.25, 29.20]], // Istanbul Bosphorus
  [[40.00, 26.10], [40.45, 26.75]], // Dardanelles
  [[29.85, 32.25], [31.30, 32.60]], // Suez Canal
  [[26.20, 55.80], [26.90, 56.80]], // Strait of Hormuz
  [[35.75, -5.95], [36.15, -5.25]], // Strait of Gibraltar
  [[0.90, 98.30], [5.90, 104.20]],  // Strait of Malacca
  [[8.85, -80.00], [9.40, -79.50]], // Panama Canal
];

// In-memory caches per warm instance
let aisCache = { at: 0, body: null };
let metaCache = { at: 0, map: null };
let lpIndexCache = { at: 0, list: null };
let ixpCache = { at: 0, body: null };
let portsCache = { at: 0, body: null };
let energyCache = { at: 0, body: null };
let sanctionsCache = { at: 0, rows: null, byImo: null, fetchedAt: null };
const detailCache = new Map();

const AIS_TTL = 25_000;
const META_TTL = 10 * 60_000;
const DETAIL_TTL = 6 * 3600_000;
const INFRA_TTL = 6 * 3600_000;
const STATIC_TTL = 24 * 3600_000;

const r5 = (x) => Math.round(x * 1e5) / 1e5;
const clean = (s) => (typeof s === 'string' ? s.replace(/@+$/g, '').trim() : '');

async function getJSON(url, ms, headers) {
  const r = await fetchWithTimeout(url, ms, { headers });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
  return r.json();
}

async function getText(url, ms, headers) {
  const r = await fetchWithTimeout(url, ms, { headers });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
  return r.text();
}

async function vesselMeta() {
  if (metaCache.map && Date.now() - metaCache.at < META_TTL) return metaCache.map;
  try {
    const arr = await getJSON(VES_URL, 9000, DT_HEADERS);
    const map = new Map();
    for (const v of Array.isArray(arr) ? arr : []) if (v && v.mmsi != null) map.set(Number(v.mmsi), v);
    metaCache = { at: Date.now(), map };
    return map;
  } catch (e) {
    if (metaCache.map) return metaCache.map;
    throw e;
  }
}

// Optional live AISStream.io snapshot for the 7 strategic chokepoints when AISSTREAM_API_KEY is configured
async function fetchAisStreamSnapshot(apiKey, durationMs = 3500) {
  if (!apiKey || typeof WebSocket === 'undefined') return [];
  return new Promise((resolve) => {
    const byMmsi = new Map();
    let done = false;
    let ws;
    const finish = () => {
      if (done) return;
      done = true;
      try { ws?.close(); } catch {}
      resolve([...byMmsi.values()]);
    };
    const timer = setTimeout(finish, durationMs);
    try {
      ws = new WebSocket('wss://stream.aisstream.io/v0/stream');
      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({
          APIKey: apiKey,
          BoundingBoxes: CHOKEPOINT_BBOXES,
          FilterMessageTypes: ['PositionReport', 'ShipStaticData'],
        }));
      });
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
          const md = msg.MetaData || {};
          const mmsi = Number(md.MMSI);
          if (!Number.isFinite(mmsi)) return;
          const prev = byMmsi.get(mmsi) || {
            mmsi, lon: md.longitude, lat: md.latitude, sog: null, cog: null, heading: null,
            navStat: null, name: clean(md.ShipName || ''), shipType: null, destination: '',
            callSign: '', draughtDm: null, imo: null, eta: null, tsMs: Date.now(), meta: 0,
          };
          if (msg.MessageType === 'PositionReport' && msg.Message?.PositionReport) {
            const p = msg.Message.PositionReport;
            if (Number.isFinite(p.Longitude) && Number.isFinite(p.Latitude)) {
              prev.lon = r5(p.Longitude); prev.lat = r5(p.Latitude);
            }
            if (p.Sog != null) prev.sog = p.Sog;
            if (p.Cog != null) prev.cog = p.Cog;
            if (p.TrueHeading != null) prev.heading = p.TrueHeading;
            if (p.NavigationalStatus != null) prev.navStat = p.NavigationalStatus;
            prev.tsMs = Date.now();
          } else if (msg.MessageType === 'ShipStaticData' && msg.Message?.ShipStaticData) {
            const s = msg.Message.ShipStaticData;
            if (s.Name) prev.name = clean(s.Name);
            if (s.Type != null) prev.shipType = s.Type;
            if (s.Destination) prev.destination = clean(s.Destination);
            if (s.CallSign) prev.callSign = clean(s.CallSign);
            if (s.ImoNumber) prev.imo = s.ImoNumber;
            prev.meta = 1;
          }
          if (Number.isFinite(prev.lon) && Number.isFinite(prev.lat)) byMmsi.set(mmsi, prev);
          if (byMmsi.size >= 400) { clearTimeout(timer); finish(); }
        } catch {}
      });
      ws.addEventListener('error', () => { clearTimeout(timer); finish(); });
      ws.addEventListener('close', () => { clearTimeout(timer); finish(); });
    } catch {
      clearTimeout(timer);
      finish();
    }
  });
}

async function buildAis() {
  if (aisCache.body && Date.now() - aisCache.at < AIS_TTL) return { ...aisCache.body, cached: true };
  const aisKey = process.env.AISSTREAM_API_KEY || '';
  const [locR, metaR, streamR] = await Promise.allSettled([
    getJSON(LOC_URL, 12000, DT_HEADERS),
    vesselMeta(),
    aisKey ? fetchAisStreamSnapshot(aisKey, 3500) : Promise.resolve([]),
  ]);
  if (locR.status !== 'fulfilled') throw new Error('Digitraffic locations: ' + (locR.reason?.message || locR.reason));
  const loc = locR.value;
  const meta = metaR.status === 'fulfilled' ? metaR.value : null;
  const streamRows = streamR.status === 'fulfilled' ? streamR.value : [];
  const rows = [];
  const seen = new Set();
  let matched = 0;

  for (const f of loc.features || []) {
    const p = f.properties || {};
    const c = f.geometry?.coordinates;
    if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
    const mmsi = Number(f.mmsi ?? p.mmsi);
    seen.add(mmsi);
    const v = meta?.get(mmsi);
    if (v) matched++;
    rows.push([
      mmsi, r5(c[0]), r5(c[1]),
      p.sog ?? null, p.cog ?? null, p.heading ?? null, p.navStat ?? null,
      v ? clean(v.name) : '', v ? (v.shipType ?? null) : null, v ? clean(v.destination) : '',
      v ? clean(v.callSign) : '', v ? (v.draught ?? null) : null, v ? (v.imo || null) : null, v ? (v.eta ?? null) : null,
      p.timestampExternal ?? null, v ? 1 : 0,
    ]);
  }

  let aisstreamCount = 0;
  for (const s of streamRows) {
    if (seen.has(s.mmsi)) continue;
    seen.add(s.mmsi);
    aisstreamCount++;
    rows.push([
      s.mmsi, r5(s.lon), r5(s.lat),
      s.sog, s.cog, s.heading, s.navStat,
      s.name, s.shipType, s.destination,
      s.callSign, s.draughtDm, s.imo, s.eta,
      s.tsMs, s.meta,
    ]);
  }

  const hasGlobal = Boolean(aisKey && aisstreamCount > 0);
  const body = {
    ok: true,
    source: hasGlobal ? 'Digitraffic + AISStream.io' : 'Digitraffic (Fintraffic / Väylävirasto)',
    scope: hasGlobal ? 'Canlı AIS · Baltık + Boğazlar (Digitraffic + AISStream)' : 'Canlı AIS · Baltık (Digitraffic)',
    coverage: hasGlobal
      ? 'Baltık Denizi (Digitraffic) + 7 Stratejik Geçit (AISStream.io)'
      : 'Baltık Denizi / Finlandiya (Digitraffic) — Boğazlar/Süveyş/Hürmüz için AISSTREAM_API_KEY bekleniyor',
    aisstreamConfigured: Boolean(aisKey),
    aisstreamCount,
    license: 'CC BY 4.0',
    updated: loc.dataUpdatedTime || null,
    fetchedAt: new Date().toISOString(),
    count: rows.length,
    metadataCount: meta ? meta.size : 0,
    metadataMatched: matched,
    metadataOk: !!meta,
    warnings: meta ? [] : ['Digitraffic vessels metadata unavailable: ' + (metaR.reason?.message || metaR.reason || '')],
    fields: ['mmsi', 'lon', 'lat', 'sog', 'cog', 'heading', 'navStat', 'name', 'shipType', 'destination', 'callSign', 'draughtDm', 'imo', 'eta', 'tsMs', 'meta'],
    rows,
  };
  aisCache = { at: Date.now(), body };
  return body;
}

async function buildIxp() {
  if (ixpCache.body && Date.now() - ixpCache.at < INFRA_TTL) return { ...ixpCache.body, cached: true };
  const [ixRes, ixfacRes, facRes] = await Promise.all([
    getJSON(PDB + '/ix?depth=0', 15000),
    getJSON(PDB + '/ixfac?depth=0', 15000),
    getJSON(PDB + '/fac?depth=0', 15000),
  ]);
  const facCoords = new Map();
  for (const f of facRes.data || []) {
    if (Number.isFinite(f.latitude) && Number.isFinite(f.longitude)) {
      facCoords.set(f.id, [f.longitude, f.latitude]);
    }
  }
  const ixCoord = new Map();
  for (const link of ixfacRes.data || []) {
    if (ixCoord.has(link.ix_id)) continue;
    const c = facCoords.get(link.fac_id);
    if (c) ixCoord.set(link.ix_id, c);
  }
  // Rows: [id, name, lon, lat, city, country, region, netCount, facCount, ipv6, website]
  const rows = [];
  for (const ix of ixRes.data || []) {
    const c = ixCoord.get(ix.id);
    if (!c) continue;
    rows.push([
      ix.id, ix.name || ix.name_long || ('IX #' + ix.id), r5(c[0]), r5(c[1]),
      ix.city || '', ix.country || '', ix.region_continent || '',
      ix.net_count || 0, ix.fac_count || 0, ix.proto_ipv6 ? 1 : 0, ix.website || '',
    ]);
  }
  rows.sort((a, b) => b[7] - a[7]);
  const body = {
    ok: true,
    source: 'PeeringDB Public API (ix + ixfac + fac)',
    fetchedAt: new Date().toISOString(),
    totalIx: (ixRes.data || []).length,
    count: rows.length,
    fields: ['id', 'name', 'lon', 'lat', 'city', 'country', 'region', 'netCount', 'facCount', 'ipv6', 'website'],
    rows,
  };
  ixpCache = { at: Date.now(), body };
  return body;
}

async function buildPorts() {
  if (portsCache.body && Date.now() - portsCache.at < STATIC_TTL) return { ...portsCache.body, cached: true };
  const geo = await getJSON(NE_PORTS_URL, 15000);
  // Rows: [id, name, lon, lat, scalerank, website]
  const rows = [];
  for (const f of geo.features || []) {
    const c = f.geometry?.coordinates;
    const p = f.properties || {};
    if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1]) || !p.name) continue;
    rows.push([
      p.ne_id || rows.length + 1,
      String(p.name).trim(),
      r5(c[0]), r5(c[1]),
      Number.isFinite(p.scalerank) ? p.scalerank : 8,
      p.website ? String(p.website).trim() : '',
    ]);
  }
  rows.sort((a, b) => a[4] - b[4]);
  const body = {
    ok: true,
    source: 'Natural Earth 10m Ports (Public Domain)',
    fetchedAt: new Date().toISOString(),
    count: rows.length,
    fields: ['id', 'name', 'lon', 'lat', 'scalerank', 'website'],
    rows,
  };
  portsCache = { at: Date.now(), body };
  return body;
}

function parseCsvFirstN(line, n) {
  const cols = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length && cols.length < n; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (q && line[i + 1] === '"') { cur += '"'; i++; }
      else q = !q;
    } else if (ch === ',' && !q) {
      cols.push(cur); cur = '';
    } else cur += ch;
  }
  cols.push(cur);
  return cols;
}

async function buildEnergy() {
  if (energyCache.body && Date.now() - energyCache.at < STATIC_TTL) return { ...energyCache.body, cached: true };
  const csv = await getText(WRI_GPPD_URL, 20000);
  const lines = csv.split(/\r?\n/);
  // Rows: [id, name, lon, lat, mw, fuel, countryCode, countryName, owner, year]
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = parseCsvFirstN(line, 13);
    const [cc, countryLong, name, id, capStr, latStr, lonStr, fuel, , , , yearStr, owner] = cols;
    const mw = parseFloat(capStr);
    const lat = parseFloat(latStr);
    const lon = parseFloat(lonStr);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(mw)) continue;
    // Strategic energy infrastructure filter: all Nuclear + >=1000 MW globally + >=250 MW in Turkey
    if (fuel !== 'Nuclear' && mw < 1000 && !(cc === 'TUR' && mw >= 250)) continue;
    rows.push([
      id || ('gppd-' + i),
      name || 'Unnamed Plant',
      r5(lon), r5(lat),
      Math.round(mw),
      fuel || 'Other',
      cc || '',
      countryLong || '',
      owner || '',
      yearStr ? Math.round(parseFloat(yearStr)) || null : null,
    ]);
  }
  rows.sort((a, b) => b[4] - a[4]);
  const body = {
    ok: true,
    source: 'WRI Global Power Plant Database (CC BY 4.0)',
    filterNote: 'Tüm nükleer santraller + küresel >=1000 MW + Türkiye >=250 MW',
    fetchedAt: new Date().toISOString(),
    count: rows.length,
    fields: ['id', 'name', 'lon', 'lat', 'mw', 'fuel', 'cc', 'country', 'owner', 'year'],
    rows,
  };
  energyCache = { at: Date.now(), body };
  return body;
}


async function loadSanctionedVessels() {
  if (sanctionsCache.rows && Date.now() - sanctionsCache.at < INFRA_TTL) return sanctionsCache;
  const csv = await getText(OFAC_SDN_URL, 20000);
  const lines = csv.split(/\r?\n/);
  const rows = [];
  const byImo = {};
  const cleanField = (v) => {
    const t = String(v || '').trim();
    return t === '-0-' ? '' : t;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || (!line.includes('"vessel"') && !line.includes(',vessel,'))) continue;
    const c = parseCsvFirstN(line, 12);
    if (cleanField(c[2]).toLowerCase() !== 'vessel') continue;
    const entNum = Number(c[0]) || i;
    const name = cleanField(c[1]);
    const program = cleanField(c[3]);
    const callSign = cleanField(c[5]);
    const vesselType = cleanField(c[6]);
    const flag = cleanField(c[9]);
    const owner = cleanField(c[10]);
    const remarks = cleanField(c[11]);
    const imoMatch = remarks.match(/IMO\s*(\d{6,8})/i);
    const imo = imoMatch ? Number(imoMatch[1]) : null;
    const row = [entNum, name, imo, callSign, vesselType, flag, program, owner];
    rows.push(row);
    if (imo) byImo[imo] = row;
  }
  sanctionsCache = { at: Date.now(), rows, byImo, fetchedAt: new Date().toISOString() };
  return sanctionsCache;
}


// Verified IAEA PRIS additions (new/under-construction or post-WRI-v1.3 commissioned plants).
// Deduplicated against WRI GPPD by ~15 km proximity so operational plants never double-count.
const IAEA_PRIS_ADDITIONS = [
  ['IAEA-TR-AKKUYU', 'Akkuyu NGS (Gülnar / Mersin)', 'Turkey', 'TUR', 33.5411, 36.1444, 4800, 'İnşa / Devreye Alma', '4× VVER-1200', 'Akkuyu Nükleer A.Ş. (Rosatom)', 2025],
  ['IAEA-AE-BARAKAH', 'Barakah NGS (Al Dhafra)', 'United Arab Emirates', 'ARE', 52.2636, 23.9696, 5600, 'İşletmede', '4× APR-1400', 'Nawah Energy / ENEC', 2020],
  ['IAEA-EG-ELDABAA', 'El Dabaa NGS (Matruh)', 'Egypt', 'EGY', 28.4978, 31.0442, 4800, 'İnşa Halinde', '4× VVER-1200', 'NPPA / Rosatom', null],
  ['IAEA-GB-HPC', 'Hinkley Point C', 'United Kingdom', 'GBR', -3.1280, 51.2089, 3260, 'İnşa Halinde', '2× EPR', 'EDF Energy / NNB GenCo', null],
  ['IAEA-BD-ROOPPUR', 'Rooppur NGS (Pabna)', 'Bangladesh', 'BGD', 89.0472, 24.0667, 2400, 'İnşa / Devreye Alma', '2× VVER-1200', 'BAEC / Rosatom', null],
  ['IAEA-BY-OSTROVETS', 'Belarusian (Ostrovets) NGS', 'Belarus', 'BLR', 26.0919, 54.7592, 2388, 'İşletmede', '2× VVER-1200', 'BelNPP', 2020],
  ['IAEA-IR-BUSHEHR', 'Bushehr NGS', 'Iran', 'IRN', 50.8858, 28.8297, 1000, 'İşletmede', 'VVER-1000', 'NPPD / AEOI', 2011],
  ['IAEA-AM-METSAMOR', 'Metsamor (Armenian) NGS', 'Armenia', 'ARM', 44.1489, 40.1808, 448, 'İşletmede', 'VVER-440', 'HAEK CJSC', 1980],
  ['IAEA-BG-KOZLODUY', 'Kozloduy NGS', 'Bulgaria', 'BGR', 23.7706, 43.7461, 2000, 'İşletmede', '2× VVER-1000', 'Kozloduy NPP EAD', 1987],
];

async function buildNuclear() {
  const energy = await buildEnergy();
  const rows = [];
  for (const r of energy.rows) {
    // energy fields: ['id', 'name', 'lon', 'lat', 'mw', 'fuel', 'cc', 'country', 'owner', 'year']
    if (r[5] !== 'Nuclear') continue;
    rows.push([r[0], r[1], r[7] || '', r[6] || '', r[2], r[3], r[4], 'İşletmede', 'Nükleer Reaktör', r[8] || '', r[9] || null, 'WRI GPPD']);
  }
  for (const add of IAEA_PRIS_ADDITIONS) {
    const [, , , , lon, lat] = add;
    const dup = rows.some((x) => Math.abs(x[4] - lon) < 0.18 && Math.abs(x[5] - lat) < 0.18);
    if (!dup) rows.push([...add, 'IAEA PRIS']);
  }
  return {
    ok: true,
    source: 'WRI GPPD + IAEA PRIS (doğrulanmış)',
    fetchedAt: new Date().toISOString(),
    count: rows.length,
    fields: ['id', 'name', 'country', 'cc', 'lon', 'lat', 'mw', 'status', 'reactor', 'owner', 'year', 'src'],
    rows,
  };
}

async function landingIndex() {
  if (lpIndexCache.list && Date.now() - lpIndexCache.at < DETAIL_TTL) return lpIndexCache.list;
  const g = await getJSON(TG + '/landing-point/landing-point-geo.json', 12000);
  const list = (g.features || []).map((f) => ({ id: f.properties.id, name: f.properties.name }));
  lpIndexCache = { at: Date.now(), list };
  return list;
}

async function detail(kind, id) {
  const key = kind + ':' + id;
  const hit = detailCache.get(key);
  if (hit && Date.now() - hit.at < DETAIL_TTL) return hit.data;
  const url = kind === 'cable' ? TG + '/cable/' + id + '.json' : TG + '/landing-point/' + id + '.json';
  const d = await getJSON(url, 10000);
  let data;
  if (kind === 'cable') {
    data = {
      id: d.id, name: d.name, length: d.length || null, owners: d.owners || null, suppliers: d.suppliers || null,
      rfs: d.rfs || null, rfs_year: d.rfs_year ?? null, is_planned: !!d.is_planned, url: d.url || null, notes: d.notes || null,
      landing_points: (d.landing_points || []).map((l) => ({ id: l.id, name: l.name, country: l.country || null })),
    };
  } else {
    data = {
      id: d.id, name: d.name, country: d.country || null,
      cables: (d.cables || []).map((c) => ({ id: c.id, name: c.name, rfs_year: c.rfs_year ?? null, is_planned: !!c.is_planned })),
    };
  }
  detailCache.set(key, { at: Date.now(), data });
  return data;
}

export default async function handler(req, res) {
  const q = query(req);
  const mode = q.get('mode');
  if (mode === 'ixp') {
    try {
      const body = await buildIxp();
      return send(res, 200, body, { 'cache-control': 'public, s-maxage=21600, stale-while-revalidate=86400' });
    } catch (e) {
      return send(res, 502, { ok: false, error: e?.message || String(e), count: 0, rows: [] }, { 'cache-control': 'no-store' });
    }
  }
  if (mode === 'ports') {
    try {
      const body = await buildPorts();
      return send(res, 200, body, { 'cache-control': 'public, s-maxage=86400, stale-while-revalidate=604800' });
    } catch (e) {
      return send(res, 502, { ok: false, error: e?.message || String(e), count: 0, rows: [] }, { 'cache-control': 'no-store' });
    }
  }
  if (mode === 'sanctions') {
    try {
      const sc = await loadSanctionedVessels();
      const qStr = String(q.get('q') || '').trim().toLowerCase();
      const imoParam = Number(q.get('imo'));
      let rows = sc.rows;
      if (Number.isFinite(imoParam) && imoParam > 0) {
        rows = sc.byImo[imoParam] ? [sc.byImo[imoParam]] : [];
      } else if (qStr) {
        rows = sc.rows.filter((r) => (r[1] + ' ' + (r[2] || '') + ' ' + r[3] + ' ' + r[5] + ' ' + r[6] + ' ' + r[7]).toLowerCase().includes(qStr)).slice(0, 60);
      }
      return send(res, 200, {
        ok: true,
        source: 'US Treasury OFAC SDN List (live)',
        fetchedAt: sc.fetchedAt,
        totalSanctionedVessels: sc.rows.length,
        count: rows.length,
        fields: ['entNum', 'name', 'imo', 'callSign', 'vesselType', 'flag', 'program', 'owner'],
        rows,
      }, { 'cache-control': 'public, s-maxage=21600, stale-while-revalidate=86400' });
    } catch (e) {
      return send(res, 502, { ok: false, error: e?.message || String(e), count: 0, rows: [] }, { 'cache-control': 'no-store' });
    }
  }
  if (mode === 'nuclear') {
    try {
      const body = await buildNuclear();
      return send(res, 200, body, { 'cache-control': 'public, s-maxage=86400, stale-while-revalidate=604800' });
    } catch (e) {
      return send(res, 502, { ok: false, error: e?.message || String(e), count: 0, rows: [] }, { 'cache-control': 'no-store' });
    }
  }
  if (mode === 'energy') {
    try {
      const body = await buildEnergy();
      return send(res, 200, body, { 'cache-control': 'public, s-maxage=86400, stale-while-revalidate=604800' });
    } catch (e) {
      return send(res, 502, { ok: false, error: e?.message || String(e), count: 0, rows: [] }, { 'cache-control': 'no-store' });
    }
  }

  const detailMode = q.get('detail');
  if (detailMode) {
    try {
      if (detailMode === 'landing-index') {
        const list = await landingIndex();
        return send(res, 200, { ok: true, source: 'TeleGeography Submarine Cable Map', count: list.length, list },
          { 'cache-control': 'public, s-maxage=86400, stale-while-revalidate=604800' });
      }
      if (detailMode !== 'cable' && detailMode !== 'landing') return send(res, 400, { ok: false, error: 'unknown detail' }, { 'cache-control': 'no-store' });
      const id = String(q.get('id') || '');
      if (!SLUG.test(id)) return send(res, 400, { ok: false, error: 'invalid id' }, { 'cache-control': 'no-store' });
      const data = await detail(detailMode, id);
      return send(res, 200, { ok: true, source: 'TeleGeography Submarine Cable Map (CC BY-NC-SA 3.0)', data },
        { 'cache-control': 'public, s-maxage=86400, stale-while-revalidate=604800' });
    } catch (e) {
      return send(res, 502, { ok: false, error: e?.message || String(e) }, { 'cache-control': 'no-store' });
    }
  }

  try {
    const body = await buildAis();
    return send(res, 200, body, {
      'cache-control': 'public, s-maxage=30, stale-while-revalidate=60',
      'x-ais-count': String(body.count),
      'x-ais-matched': String(body.metadataMatched),
    });
  } catch (e) {
    return send(res, 502, {
      ok: false, source: 'Digitraffic', scope: 'Canlı AIS · Baltık (Digitraffic)',
      error: e?.message || String(e), count: 0, rows: [], fetchedAt: new Date().toISOString(),
    }, { 'cache-control': 'no-store' });
  }
}
