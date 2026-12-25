// Live aircraft proxy with fast timeouts and parallel fallback.
// Primary: OpenSky Network /states/all (short 3s timeout + 120s backoff when unreachable on Vercel).
// Fast parallel fallback: adsb.lol /v2/point + adsb.lol /v2/mil + adsb.fi /api/v2/mil.
// Output rows: [icao24, callsign, country, lon, lat, altMeters, onGround, velMs, trackDeg, vrateMs, squawk, type, reg]
import { send, query, fetchWithTimeout } from './_util.js';

const OPENSKY_TIMEOUT_MS = 2200;
const OPENSKY_BACKOFF_MS = 300000;
const FALLBACK_TIMEOUT_MS = 3500;

let openskyDownUntil = 0;

function normAdsbArray(acList) {
  const rows = [];
  for (const a of acList || []) {
    if (a.lat == null || a.lon == null || !a.hex) continue;
    const ground = a.alt_baro === 'ground';
    const altFt = ground ? 0 : (a.alt_geom ?? a.alt_baro ?? 0);
    rows.push([
      String(a.hex).toLowerCase(),
      (a.flight || '').trim(),
      '',
      +Number(a.lon).toFixed(4),
      +Number(a.lat).toFixed(4),
      Math.round(altFt * 0.3048),
      ground ? 1 : 0,
      +((a.gs ?? 0) * 0.514444).toFixed(1),
      Math.round(a.track ?? a.true_heading ?? 0),
      +((a.baro_rate ?? 0) * 0.00508).toFixed(1),
      a.squawk || '',
      a.t || '',
      a.r || '',
    ]);
  }
  return rows;
}

async function fromOpenSky() {
  if (Date.now() < openskyDownUntil) throw new Error('backoff');
  const r = await fetchWithTimeout('https://opensky-network.org/api/states/all', OPENSKY_TIMEOUT_MS);
  if (!r.ok) throw new Error('OpenSky HTTP ' + r.status);
  const j = await r.json();
  const rows = [];
  for (const s of j.states || []) {
    if (s[5] == null || s[6] == null) continue;
    rows.push([
      s[0],
      (s[1] || '').trim(),
      s[2] || '',
      +s[5].toFixed(4),
      +s[6].toFixed(4),
      Math.round(s[13] ?? s[7] ?? 0),
      s[8] ? 1 : 0,
      +(s[9] ?? 0).toFixed(1),
      Math.round(s[10] ?? 0),
      +(s[11] ?? 0).toFixed(1),
      s[14] || '',
      '',
      '',
    ]);
  }
  return { source: 'opensky', sources: ['opensky'], time: j.time || Math.floor(Date.now() / 1000), rows };
}

async function fetchAdsbFeed(name, url) {
  const r = await fetchWithTimeout(url, FALLBACK_TIMEOUT_MS);
  if (!r.ok) throw new Error(`${name} HTTP ${r.status}`);
  const j = await r.json();
  return {
    name,
    time: Math.floor((j.now || Date.now()) / 1000),
    rows: normAdsbArray(j.ac),
  };
}

function mergeFeeds(settled, errors) {
  const byIcao = new Map();
  const sources = [];
  let time = Math.floor(Date.now() / 1000);
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      const { name, rows, time: t } = item.value;
      if (t) time = Math.max(time, t);
      sources.push(name);
      for (const row of rows) {
        if (!byIcao.has(row[0])) byIcao.set(row[0], row);
      }
    } else {
      errors.push(item.reason?.message || String(item.reason));
    }
  }
  return { sources, time, rows: [...byIcao.values()] };
}

export default async function handler(req, res) {
  const t0 = Date.now();
  const q = query(req);
  const lat = Math.max(-85, Math.min(85, parseFloat(q.get('lat')) || 41));
  const lon = Math.max(-180, Math.min(180, parseFloat(q.get('lon')) || 29));
  const sourceParam = (q.get('source') || 'auto').toLowerCase();
  const kind = (q.get('kind') || 'all').toLowerCase();
  const scope = (q.get('scope') || '').toLowerCase();
  const errors = [];

  const reply = (status, payload) => {
    const latency = Date.now() - t0;
    const srcHeader = payload.source || 'none';
    return send(
      res,
      status,
      { ...payload, count: payload.rows.length, latencyMs: latency, errors },
      {
        'cache-control': status === 200 ? 'public, s-maxage=10, stale-while-revalidate=20' : 'no-store',
        'x-flights-source': srcHeader,
        'x-flights-count': String(payload.rows.length),
        'x-flights-latency-ms': String(latency),
      }
    );
  };

  // Military-only mode: fast parallel adsb.lol /v2/mil + adsb.fi /api/v2/mil
  if (kind === 'mil') {
    const settled = await Promise.allSettled([
      fetchAdsbFeed('adsb.lol/mil', 'https://api.adsb.lol/v2/mil'),
      fetchAdsbFeed('adsb.fi/mil', 'https://opendata.adsb.fi/api/v2/mil'),
    ]);
    const merged = mergeFeeds(settled, errors);
    if (merged.rows.length || merged.sources.length) {
      return reply(200, { source: merged.sources.join('+'), sources: merged.sources, time: merged.time, rows: merged.rows });
    }
    return reply(502, { source: null, sources: [], time: Math.floor(Date.now() / 1000), rows: [] });
  }

  // Try OpenSky first when auto & not in backoff & not explicitly adsb/global-fallback
  if (sourceParam !== 'adsb' && scope !== 'adsb-global' && Date.now() >= openskyDownUntil) {
    try {
      const d = await fromOpenSky();
      if (d.rows.length > 0) return reply(200, d);
      openskyDownUntil = Date.now() + OPENSKY_BACKOFF_MS;
    } catch (e) {
      openskyDownUntil = Date.now() + OPENSKY_BACKOFF_MS;
      errors.push('opensky: ' + (e.name === 'AbortError' ? 'timeout' : e.message));
    }
  }

  // Fast parallel fallback: local point + global mil feeds (adsb.lol + adsb.fi)
  const feeds = [
    fetchAdsbFeed('adsb.lol/point', `https://api.adsb.lol/v2/point/${lat.toFixed(2)}/${lon.toFixed(2)}/250`),
    fetchAdsbFeed('adsb.lol/mil', 'https://api.adsb.lol/v2/mil'),
    fetchAdsbFeed('adsb.fi/mil', 'https://opendata.adsb.fi/api/v2/mil'),
  ];

  // Optional multi-region global coverage when scope=global
  if (scope === 'global' || scope === 'adsb-global') {
    for (const [label, rLat, rLon] of [['eu', 49, 10], ['us', 39, -95], ['ea', 35, 135]]) {
      feeds.push(fetchAdsbFeed(`adsb.lol/${label}`, `https://api.adsb.lol/v2/point/${rLat}/${rLon}/250`));
    }
  }

  const settled = await Promise.allSettled(feeds);
  const merged = mergeFeeds(settled, errors);

  if (merged.sources.length) {
    return reply(200, {
      source: merged.sources.join('+'),
      sources: merged.sources,
      time: merged.time,
      rows: merged.rows,
    });
  }

  return reply(502, { source: null, sources: [], time: Math.floor(Date.now() / 1000), rows: [] });
}
