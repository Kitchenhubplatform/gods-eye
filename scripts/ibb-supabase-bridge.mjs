#!/usr/bin/env node
// GOD'S EYE — TR-IP → Supabase live data bridge for İBB İstanbul transit & traffic cameras.
// Runs on a box with a Turkish IP (İBB services time out from Vercel US region).
// Writes 3 rows into public.osint_live_cache via PostgREST through the token-gated RPC public.osint_bridge_upsert.
// Secrets are never printed or written to disk.
//
// Usage: node scripts/ibb-supabase-bridge.mjs [--once]

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'eoprurraprcuhlsbjujh';
const SUPABASE_URL = process.env.SUPABASE_URL || ('https://' + PROJECT_REF + '.supabase.co');
const MGMT = 'https://api.supabase.com/v1/projects/' + PROJECT_REF;

const VEHICLES_INTERVAL_MS = 45 * 1000;
const INFRA_INTERVAL_MS = 15 * 60 * 1000;
const CAMERAS_INTERVAL_MS = 15 * 60 * 1000;
const BUS_LIMIT = 1500;

const IETT_SOAP_URL = 'https://api.ibb.gov.tr/iett/FiloDurum/SeferGerceklesme.asmx';
const METRO_LINES_URL = 'https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetLines';
const SEHIR_HATLARI_KML_URL =
  'https://data.ibb.gov.tr/dataset/b47b5391-bcca-4bb3-a575-8ece68901d5d/resource/bcbeff5d-14d7-4ec0-a211-4c4d3e96cfba/download/ehir-hatlar-iskeleleri.kml';
const IBB_CAMERA_API = 'https://tkmservices.ibb.gov.tr/web/api/IntensityMap/v1/Camera';
const METROBUS_LINES = ['34', '34A', '34AS', '34BZ', '34C', '34G', '34T', '34Z'];

function log(...a) {
  console.log(new Date().toISOString(), ...a);
}

async function fetchWithTimeout(url, ms, opts = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctl.signal, headers: { 'user-agent': 'gods-eye-tr-bridge/1.0', ...(opts.headers || {}) } });
  } finally { clearTimeout(t); }
}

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
  return s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

// ── İETT SOAP (same parsing as api/istanbul-transit.js) ─────────────────────
async function soapJson(action, innerBody, resultTag, timeoutMs = 20000) {
  const envelope =
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
    '<soap:Body>' + innerBody + '</soap:Body>' +
    '</soap:Envelope>';
  const res = await fetchWithTimeout(IETT_SOAP_URL, timeoutMs, {
    method: 'POST',
    headers: { 'content-type': 'text/xml; charset=utf-8', soapaction: 'http://tempuri.org/' + action },
    body: envelope,
  });
  if (!res.ok) throw new Error('IETT ' + action + ' HTTP ' + res.status);
  const xml = await res.text();
  const openTag = '<' + resultTag + '>', closeTag = '</' + resultTag + '>';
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
        '<GetHatOtoKonum_json xmlns="http://tempuri.org/"><HatKodu>' + line + '</HatKodu></GetHatOtoKonum_json>',
        'GetHatOtoKonum_jsonResult',
        20000
      );
      return { line, rows };
    })
  );
  const byKapino = new Map();
  const lineCounts = {};
  let okLines = 0;
  for (const r of settled) {
    if (r.status !== 'fulfilled') continue;
    okLines++;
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
  return { vehicles: [...byKapino.values()], lineCounts, okLines };
}

async function fetchIettFleet() {
  return soapJson('GetFiloAracKonum_json', '<GetFiloAracKonum_json xmlns="http://tempuri.org/" />', 'GetFiloAracKonum_jsonResult', 25000);
}

function istAgeFn() {
  const nowTsi = new Date(Date.now() + 3 * 3600 * 1000);
  const nowSec = nowTsi.getUTCHours() * 3600 + nowTsi.getUTCMinutes() * 60 + nowTsi.getUTCSeconds();
  return function ageSec(hhmmss) {
    const parts = String(hhmmss || '').split(':').map(Number);
    if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return 86400;
    const s = parts[0] * 3600 + parts[1] * 60 + (Number.isFinite(parts[2]) ? parts[2] : 0);
    let d = nowSec - s;
    if (d < -300) d += 86400;
    return Math.max(0, d);
  };
}

async function buildVehicles() {
  const [mbSettled, fleetSettled] = await Promise.allSettled([fetchMetrobusLines(), fetchIettFleet()]);
  const mb = mbSettled.status === 'fulfilled' ? mbSettled.value : { vehicles: [], lineCounts: {}, okLines: 0 };
  const fleet = fleetSettled.status === 'fulfilled' ? fleetSettled.value : [];
  if (!mb.vehicles.length && !fleet.length) {
    throw new Error('İETT returned no vehicles (mb: ' + (mbSettled.reason?.message || mbSettled.status) + ', fleet: ' + (fleetSettled.reason?.message || fleetSettled.status) + ')');
  }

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
    if (mbKapinos.has(kapino) || /^M\d/i.test(kapino)) continue;
    if (hiz > 0) movingTotal++;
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
  for (const v of mb.vehicles) {
    const match = fleetByKapi.get(v.kapino);
    if (match) { v.hiz = match.hiz; v.plaka = match.plaka; }
  }
  const ageSec = istAgeFn();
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
  const buses = busesRaw.slice(0, BUS_LIMIT);
  const payload = {
    type: 'all',
    source: 'İBB İETT FiloDurum (Canlı SOAP/JSON) · TR köprüsü',
    fetchedAt: new Date().toISOString(),
    metrobusCount: mb.vehicles.length,
    metrobusLineCounts: mb.lineCounts,
    metrobus: mb.vehicles,
    busTotalFleet: fleet.length ? fleet.length - mb.vehicles.length : 0,
    busMovingCount: movingTotal,
    busesInIstanbul: busesRaw.length,
    busReturned: buses.length,
    buses,
    partial: { metrobus: mb.okLines < METROBUS_LINES.length, fleet: fleetSettled.status !== 'fulfilled' },
  };
  const meta = {
    metrobusCount: mb.vehicles.length,
    buses: buses.length,
    busesInIstanbul: busesRaw.length,
    busMovingCount: movingTotal,
    fleetTotal: fleet.length,
    bytes: JSON.stringify(payload).length,
    source: 'box-tr-ip',
  };
  return { payload, meta };
}

// ── Infra: Metro İstanbul lines + Şehir Hatları piers + sea corridors ────────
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

const FERRY_ROUTES = [
  { id: 'sh-kadikoy-eminonu', name: 'Kadıköy – Karaköy – Eminönü', kind: 'Vapur Hattı', color: '#00e5ff',
    coords: [[29.0217, 40.9916], [29.0130, 40.9975], [29.0010, 41.0065], [28.9900, 41.0140], [28.9810, 41.0195], [28.9768, 41.0215], [28.9762, 41.0170]] },
  { id: 'sh-kadikoy-besiktas', name: 'Kadıköy – Beşiktaş', kind: 'Vapur Hattı', color: '#00d2ff',
    coords: [[29.0217, 40.9916], [29.0140, 41.0010], [29.0075, 41.0145], [29.0055, 41.0290], [29.0073, 41.0410]] },
  { id: 'sh-uskudar-besiktas', name: 'Üsküdar – Beşiktaş', kind: 'Vapur Hattı', color: '#38bdf8',
    coords: [[29.0152, 41.0276], [29.0110, 41.0335], [29.0073, 41.0410]] },
  { id: 'sh-uskudar-kabatas', name: 'Üsküdar – Kabataş', kind: 'Vapur Hattı', color: '#38bdf8',
    coords: [[29.0152, 41.0276], [29.0050, 41.0305], [28.9943, 41.0328]] },
  { id: 'sh-uskudar-eminonu', name: 'Üsküdar – Eminönü', kind: 'Vapur Hattı', color: '#22d3ee',
    coords: [[29.0152, 41.0276], [29.0020, 41.0230], [28.9890, 41.0195], [28.9762, 41.0170]] },
  { id: 'sh-halic', name: 'Üsküdar – Karaköy – Haliç (Eyüpsultan)', kind: 'Haliç Hattı', color: '#06b6d4',
    coords: [[28.9768, 41.0215], [28.9690, 41.0194], [28.9663, 41.0304], [28.9526, 41.0310], [28.9492, 41.0349], [28.9491, 41.0407], [28.9448, 41.0408], [28.9408, 41.0467], [28.9378, 41.0473]] },
  { id: 'sh-bogaz', name: 'Boğaz Hattı (Eminönü – Sarıyer – Anadolu Kavağı)', kind: 'Boğaz Hattı', color: '#0ea5e9',
    coords: [[28.9943, 41.0328], [29.0073, 41.0410], [29.0255, 41.0474], [29.0446, 41.0449], [29.0434, 41.0668], [29.0510, 41.0750], [29.0582, 41.0745], [29.0649, 41.0797], [29.0600, 41.0920], [29.0600, 41.1030], [29.0680, 41.1120], [29.0750, 41.1220], [29.0840, 41.1350], [29.0700, 41.1550], [29.0572, 41.1664], [29.0750, 41.1817], [29.0882, 41.1735]] },
  { id: 'sh-istinye-cubuklu', name: 'İstinye – Çubuklu Arabalı Vapur', kind: 'Arabalı Vapur', color: '#67e8f9',
    coords: [[29.0568, 41.1134], [29.0700, 41.1108], [29.0831, 41.1086]] },
  { id: 'sh-adalar', name: 'Kabataş – Kadıköy – Adalar (Kınalıada · Burgazada · Heybeliada · Büyükada)', kind: 'Adalar Hattı', color: '#00f0ff',
    coords: [[28.9943, 41.0328], [29.0050, 41.0120], [29.0217, 40.9916], [29.0180, 40.9700], [29.0350, 40.9350], [29.0555, 40.9106], [29.0704, 40.8811], [29.1016, 40.8768], [29.1283, 40.8749]] },
  { id: 'sh-bostanci-adalar', name: 'Bostancı – Adalar', kind: 'Adalar Hattı', color: '#22d3ee',
    coords: [[29.0940, 40.9516], [29.1100, 40.9100], [29.1283, 40.8749]] },
];

async function buildInfra() {
  const [metroRes, kmlRes] = await Promise.allSettled([
    fetchWithTimeout(METRO_LINES_URL, 20000).then((r) => (r.ok ? r.json() : null)),
    fetchWithTimeout(SEHIR_HATLARI_KML_URL, 20000).then((r) => (r.ok ? r.text() : '')),
  ]);
  const metroLines = [];
  if (metroRes.status === 'fulfilled' && Array.isArray(metroRes.value?.Data)) {
    for (const ln of metroRes.value.Data) {
      const col = ln.Color ? 'rgb(' + (ln.Color.Color_R ?? 0) + ', ' + (ln.Color.Color_G ?? 229) + ', ' + (ln.Color.Color_B ?? 255) + ')' : null;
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
  if (kmlRes.status === 'fulfilled' && kmlRes.value) piers = parseKmlPiers(kmlRes.value);
  if (!metroLines.length && !piers.length) throw new Error('infra: metro lines and piers both empty');
  const payload = {
    type: 'infra',
    source: 'İBB Açık Veri · Metro İstanbul · Şehir Hatları · TR köprüsü',
    fetchedAt: new Date().toISOString(),
    metroLines,
    piers,
    ferryRoutes: FERRY_ROUTES,
  };
  return { payload, meta: { metroLines: metroLines.length, piers: piers.length, ferryRoutes: FERRY_ROUTES.length, source: 'box-tr-ip' } };
}

// ── İBB traffic cameras (same shape as api/cameras.js) ───────────────────────
async function buildCameras() {
  const r = await fetchWithTimeout(IBB_CAMERA_API, 20000, { headers: { referer: 'https://uym.ibb.gov.tr/yharita6/' } });
  if (!r.ok) throw new Error('İBB camera HTTP ' + r.status);
  const rows = await r.json();
  const out = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const lon = Number(row.XCoord);
    const lat = Number(row.YCoord);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !lat || !lon) continue;
    out.push({
      id: 'ibb-' + row.ID,
      name: String(row.Name || ('İBB Kamera ' + row.ID)).trim(),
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
  if (!out.length) throw new Error('İBB empty camera list');
  let videoHost = null;
  try {
    const p = await fetchWithTimeout('https://hls.ibb.gov.tr/tkm4/hls/3.stream/playlist.m3u8', 6000);
    const txt = p.ok ? await p.text() : '';
    videoHost = p.ok && txt.includes('#EXTM3U');
  } catch { videoHost = false; }
  const payload = { fetchedAt: new Date().toISOString(), total: out.length, videoHostReachableFromBridge: videoHost, cameras: out };
  return { payload, meta: { total: out.length, videoHostReachableFromBridge: videoHost, source: 'box-tr-ip' } };
}

// ── Supabase write ─────────────────────────────────────────────────────────
// SUPABASE_ACCESS_TOKEN in this box's environment is not a Management API PAT, so the
// bridge writes through the token-gated SECURITY DEFINER RPC public.osint_bridge_upsert.
// The bridge write token lives only in /workspace/gods-eye-bridge/bridge.token (chmod 600)
// or BRIDGE_WRITE_TOKEN; the database stores only its SHA-256. Nothing secret is logged.
import { readFileSync } from 'node:fs';

const PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_4B9FgFUyKr_obCZ_vL2xHA_luaIUBwI';
const TOKEN_FILE = process.env.BRIDGE_TOKEN_FILE || '/workspace/gods-eye-bridge/bridge.token';

function bridgeToken() {
  if (process.env.BRIDGE_WRITE_TOKEN) return process.env.BRIDGE_WRITE_TOKEN.trim();
  return readFileSync(TOKEN_FILE, 'utf8').trim();
}

async function upsert(key, payload, meta) {
  const body = JSON.stringify({ p_token: bridgeToken(), p_key: key, p_payload: payload, p_meta: meta || {} });
  const r = await fetchWithTimeout(SUPABASE_URL + '/rest/v1/rpc/osint_bridge_upsert', 30000, {
    method: 'POST',
    headers: { apikey: PUBLISHABLE_KEY, 'content-type': 'application/json' },
    body,
  });
  if (!r.ok) {
    const txt = (await r.text()).slice(0, 200);
    throw new Error('Supabase upsert ' + key + ' HTTP ' + r.status + ' ' + txt);
  }
  return body.length;
}

const JOBS = {
  istanbul_transit_vehicles: { build: buildVehicles, interval: VEHICLES_INTERVAL_MS, next: 0 },
  istanbul_transit_infra: { build: buildInfra, interval: INFRA_INTERVAL_MS, next: 0 },
  ibb_cameras: { build: buildCameras, interval: CAMERAS_INTERVAL_MS, next: 0 },
};

async function runJob(name) {
  const job = JOBS[name];
  const t0 = Date.now();
  try {
    const { payload, meta } = await job.build();
    const bytes = await upsert(name, payload, { ...meta, buildMs: Date.now() - t0 });
    log('OK', name, JSON.stringify(meta), 'upsertBytes=' + bytes, 'ms=' + (Date.now() - t0));
    job.next = Date.now() + job.interval;
    return true;
  } catch (err) {
    log('ERR', name, String(err?.message || err).slice(0, 300), 'ms=' + (Date.now() - t0));
    job.next = Date.now() + Math.min(job.interval, 60 * 1000); // retry sooner after failure
    return false;
  }
}

async function main() {
  const once = process.argv.includes('--once');
  log('bridge start pid=' + process.pid, once ? '(once)' : '(daemon)', 'project=' + PROJECT_REF);
  if (once) {
    let ok = true;
    for (const n of Object.keys(JOBS)) ok = (await runJob(n)) && ok;
    process.exit(ok ? 0 : 1);
  }
  let stopping = false;
  const stop = (sig) => { log('bridge stop', sig); stopping = true; process.exit(0); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  while (!stopping) {
    for (const n of Object.keys(JOBS)) {
      if (Date.now() >= JOBS[n].next) await runJob(n);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

main().catch((e) => { log('fatal', String(e?.message || e)); process.exit(1); });
