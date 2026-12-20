// Maritime proxy (allowlisted: Digitraffic AIS + TeleGeography cable/landing details only).
//
// GET /api/maritime
//   → live AIS from Digitraffic (Finland), locations ⨝ vessel metadata by MMSI.
//   Rows: [mmsi, lon, lat, sog, cog, heading, navStat, name, shipType, destination, callSign, draughtDm, imo, eta, tsMs, meta]
//   Coverage: Baltic Sea / Finland only (Digitraffic). Never simulated.
// GET /api/maritime?detail=cable&id=<slug>     → TeleGeography cable detail (owners, length, rfs, suppliers, landing points)
// GET /api/maritime?detail=landing&id=<slug>   → TeleGeography landing point detail (country, cables)
// GET /api/maritime?detail=landing-index       → [{ id, name }] for mapping bundled landing point names → ids
import { send, query, fetchWithTimeout } from './_util.js';

const DT_HEADERS = {
  'Digitraffic-User': 'Kitchenhubplatform/gods-eye',
  'Accept-Encoding': 'gzip',
  accept: 'application/json',
};
const LOC_URL = 'https://meri.digitraffic.fi/api/ais/v1/locations';
const VES_URL = 'https://meri.digitraffic.fi/api/ais/v1/vessels';
const TG = 'https://www.submarinecablemap.com/api/v3';
const SLUG = /^[a-z0-9][a-z0-9-]{0,120}$/;

// In-memory caches per warm instance
let aisCache = { at: 0, body: null };
let metaCache = { at: 0, map: null };
let lpIndexCache = { at: 0, list: null };
const detailCache = new Map();
const AIS_TTL = 25_000;
const META_TTL = 10 * 60_000;
const DETAIL_TTL = 6 * 3600_000;

const r5 = (x) => Math.round(x * 1e5) / 1e5;
const clean = (s) => (typeof s === 'string' ? s.replace(/@+$/g, '').trim() : '');

async function getJSON(url, ms, headers) {
  const r = await fetchWithTimeout(url, ms, { headers });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
  return r.json();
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
    if (metaCache.map) return metaCache.map; // last good metadata
    throw e;
  }
}

async function buildAis() {
  if (aisCache.body && Date.now() - aisCache.at < AIS_TTL) return { ...aisCache.body, cached: true };
  const [locR, metaR] = await Promise.allSettled([getJSON(LOC_URL, 12000, DT_HEADERS), vesselMeta()]);
  if (locR.status !== 'fulfilled') throw new Error('Digitraffic locations: ' + (locR.reason?.message || locR.reason));
  const loc = locR.value;
  const meta = metaR.status === 'fulfilled' ? metaR.value : null;
  const rows = [];
  let matched = 0;
  for (const f of loc.features || []) {
    const p = f.properties || {};
    const c = f.geometry?.coordinates;
    if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
    const mmsi = Number(f.mmsi ?? p.mmsi);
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
  const body = {
    ok: true,
    source: 'Digitraffic (Fintraffic / Väylävirasto)',
    scope: 'Canlı AIS · Baltık (Digitraffic)',
    coverage: 'Baltık Denizi / Finlandiya (Digitraffic kapsama alanı) — küresel değil',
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
  const mode = q.get('detail');
  if (mode) {
    try {
      if (mode === 'landing-index') {
        const list = await landingIndex();
        return send(res, 200, { ok: true, source: 'TeleGeography Submarine Cable Map', count: list.length, list },
          { 'cache-control': 'public, s-maxage=86400, stale-while-revalidate=604800' });
      }
      if (mode !== 'cable' && mode !== 'landing') return send(res, 400, { ok: false, error: 'unknown detail' }, { 'cache-control': 'no-store' });
      const id = String(q.get('id') || '');
      if (!SLUG.test(id)) return send(res, 400, { ok: false, error: 'invalid id' }, { 'cache-control': 'no-store' });
      const data = await detail(mode, id);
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
