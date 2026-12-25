// Live aircraft proxy with 4-tier keyless ADS-B chain:
//   Tier 1: adsb.lol        (api.adsb.lol/v2/...)
//   Tier 2: adsb.fi         (opendata.adsb.fi/api/v2/...)
//   Tier 3: airplanes.live  (api.airplanes.live/v2/...)
//   Tier 4: OpenSky Network (opensky-network.org/api/states/all)
// Output rows (14 fields, backward-compatible with 13-field consumers):
//   [icao24, callsign, country, lon, lat, altMeters, onGround, velMs, trackDeg, vrateMs, squawk, type, reg, category]
import { send, query, fetchWithTimeout } from './_util.js';

const READSB_TIMEOUT_MS = 3200;
const OPENSKY_TIMEOUT_MS = 2500;
const OPENSKY_BACKOFF_MS = 300000;
const PROVIDER_CHAIN = ['adsb.lol', 'adsb.fi', 'airplanes.live', 'opensky'];

let openskyDownUntil = 0;

function normAdsbArray(acList) {
  const rows = [];
  for (const a of acList || []) {
    if (a.lat == null || a.lon == null || !a.hex) continue;
    const ground = a.alt_baro === 'ground';
    const altFt = ground ? 0 : (a.alt_geom ?? a.alt_baro ?? 0);
    const vrateFpm = a.baro_rate ?? a.geom_rate ?? 0;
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
      +(vrateFpm * 0.00508).toFixed(1),
      String(a.squawk || ''),
      String(a.t || '').trim().toUpperCase(),
      String(a.r || '').trim().toUpperCase(),
      String(a.category || '').trim().toUpperCase(),
    ]);
  }
  return rows;
}

async function fetchAdsbFeed(provider, name, url) {
  const r = await fetchWithTimeout(url, READSB_TIMEOUT_MS);
  if (!r.ok) throw new Error(`${name} HTTP ${r.status}`);
  const j = await r.json();
  return {
    provider,
    name,
    time: Math.floor((j.now || Date.now()) / 1000),
    rows: normAdsbArray(j.ac),
  };
}

async function fromOpenSky(bbox) {
  if (Date.now() < openskyDownUntil) throw new Error('backoff');
  let url = 'https://opensky-network.org/api/states/all';
  if (bbox) {
    const { lamin, lomin, lamax, lomax } = bbox;
    url += `?lamin=${lamin.toFixed(2)}&lomin=${lomin.toFixed(2)}&lamax=${lamax.toFixed(2)}&lomax=${lomax.toFixed(2)}`;
  }
  const r = await fetchWithTimeout(url, OPENSKY_TIMEOUT_MS);
  if (!r.ok) throw new Error('OpenSky HTTP ' + r.status);
  const j = await r.json();
  const rows = [];
  for (const s of j.states || []) {
    if (s[5] == null || s[6] == null) continue;
    // OpenSky category index is s[17] (integer 0..20) when extended=1, otherwise empty
    rows.push([
      String(s[0]).toLowerCase(),
      (s[1] || '').trim(),
      s[2] || '',
      +Number(s[5]).toFixed(4),
      +Number(s[6]).toFixed(4),
      Math.round(s[13] ?? s[7] ?? 0),
      s[8] ? 1 : 0,
      +(s[9] ?? 0).toFixed(1),
      Math.round(s[10] ?? 0),
      +(s[11] ?? 0).toFixed(1),
      String(s[14] || ''),
      '',
      '',
      '',
    ]);
  }
  return {
    provider: 'opensky',
    source: 'opensky',
    sources: ['opensky'],
    time: j.time || Math.floor(Date.now() / 1000),
    rows,
  };
}

function mergeFeeds(settled, errors) {
  const byIcao = new Map();
  const sources = [];
  const providers = [];
  let time = Math.floor(Date.now() / 1000);
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      const { provider, name, rows, time: t } = item.value;
      if (t) time = Math.max(time, t);
      sources.push(name);
      if (provider && !providers.includes(provider)) providers.push(provider);
      for (const row of rows) {
        if (!byIcao.has(row[0])) byIcao.set(row[0], row);
      }
    } else {
      errors.push(item.reason?.message || String(item.reason));
    }
  }
  return { provider: providers[0] || null, providers, sources, time, rows: [...byIcao.values()] };
}

function bboxForPoint(lat, lon, distNm) {
  const degLat = Math.min(25, (distNm * 1.852) / 111.0);
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const degLon = Math.min(45, degLat / cosLat);
  return {
    lamin: Math.max(-85, lat - degLat),
    lamax: Math.min(85, lat + degLat),
    lomin: Math.max(-180, lon - degLon),
    lomax: Math.min(180, lon + degLon),
  };
}

export default async function handler(req, res) {
  const t0 = Date.now();
  const q = query(req);
  const lat = Math.max(-85, Math.min(85, parseFloat(q.get('lat')) || 41));
  const lon = Math.max(-180, Math.min(180, parseFloat(q.get('lon')) || 29));
  const dist = Math.max(25, Math.min(250, Math.round(parseFloat(q.get('dist')) || 250)));
  const sourceParam = (q.get('source') || 'auto').toLowerCase();
  const kind = (q.get('kind') || 'all').toLowerCase();
  const scope = (q.get('scope') || '').toLowerCase();
  const errors = [];

  const reply = (status, payload) => {
    const latency = Date.now() - t0;
    const srcHeader = payload.source || 'none';
    const provHeader = payload.provider || 'none';
    return send(
      res,
      status,
      {
        ...payload,
        chain: PROVIDER_CHAIN,
        count: payload.rows.length,
        latencyMs: latency,
        errors,
      },
      {
        'cache-control': status === 200 ? 'public, s-maxage=10, stale-while-revalidate=20' : 'no-store',
        'x-flights-source': srcHeader,
        'x-flights-provider': provHeader,
        'x-flights-count': String(payload.rows.length),
        'x-flights-latency-ms': String(latency),
      }
    );
  };

  // Military-only mode: resilient parallel merge across adsb.lol + adsb.fi + airplanes.live
  if (kind === 'mil') {
    const settled = await Promise.allSettled([
      fetchAdsbFeed('adsb.lol', 'adsb.lol/mil', 'https://api.adsb.lol/v2/mil'),
      fetchAdsbFeed('adsb.fi', 'adsb.fi/mil', 'https://opendata.adsb.fi/api/v2/mil'),
      fetchAdsbFeed('airplanes.live', 'airplanes.live/mil', 'https://api.airplanes.live/v2/mil'),
    ]);
    const merged = mergeFeeds(settled, errors);
    if (merged.rows.length || merged.sources.length) {
      return reply(200, {
        provider: merged.provider,
        source: merged.sources.join('+'),
        sources: merged.sources,
        time: merged.time,
        rows: merged.rows,
      });
    }
    return reply(502, { provider: null, source: null, sources: [], time: Math.floor(Date.now() / 1000), rows: [] });
  }

  const latS = lat.toFixed(2);
  const lonS = lon.toFixed(2);

  // Explicit OpenSky preference tries OpenSky first before falling back to readsb chain
  if (sourceParam === 'opensky' && Date.now() >= openskyDownUntil) {
    try {
      const d = await fromOpenSky(scope === 'global' ? null : bboxForPoint(lat, lon, dist));
      if (d.rows.length > 0) return reply(200, d);
      openskyDownUntil = Date.now() + OPENSKY_BACKOFF_MS;
    } catch (e) {
      openskyDownUntil = Date.now() + OPENSKY_BACKOFF_MS;
      errors.push('opensky: ' + (e.name === 'AbortError' ? 'timeout' : e.message));
    }
  }

  // 4-tier keyless ADS-B fallback chain: adsb.lol -> adsb.fi -> airplanes.live -> OpenSky
  const readsbTiers = [
    {
      provider: 'adsb.lol',
      name: 'adsb.lol/point',
      url: `https://api.adsb.lol/v2/point/${latS}/${lonS}/${dist}`,
    },
    {
      provider: 'adsb.fi',
      name: 'adsb.fi/point',
      url: `https://opendata.adsb.fi/api/v2/lat/${latS}/lon/${lonS}/dist/${dist}`,
    },
    {
      provider: 'airplanes.live',
      name: 'airplanes.live/point',
      url: `https://api.airplanes.live/v2/point/${latS}/${lonS}/${dist}`,
    },
  ];

  for (const tier of readsbTiers) {
    try {
      const resTier = await fetchAdsbFeed(tier.provider, tier.name, tier.url);
      if (resTier.rows.length > 0) {
        // Optional multi-region enrichment when scope=global
        if (scope === 'global' || scope === 'adsb-global') {
          const extra = await Promise.allSettled([
            fetchAdsbFeed('adsb.lol', 'adsb.lol/eu', 'https://api.adsb.lol/v2/point/49.00/10.00/250'),
            fetchAdsbFeed('adsb.lol', 'adsb.lol/us', 'https://api.adsb.lol/v2/point/39.00/-95.00/250'),
            fetchAdsbFeed('adsb.lol', 'adsb.lol/ea', 'https://api.adsb.lol/v2/point/35.00/135.00/250'),
          ]);
          const merged = mergeFeeds([{ status: 'fulfilled', value: resTier }, ...extra], errors);
          return reply(200, {
            provider: tier.provider,
            source: merged.sources.join('+'),
            sources: merged.sources,
            time: merged.time,
            rows: merged.rows,
          });
        }
        return reply(200, {
          provider: resTier.provider,
          source: resTier.name,
          sources: [resTier.name],
          time: resTier.time,
          rows: resTier.rows,
        });
      }
      errors.push(`${tier.name}: 0 aircraft`);
    } catch (e) {
      errors.push(`${tier.name}: ${e.name === 'AbortError' ? 'timeout' : e.message}`);
    }
  }

  // Tier 4 fallback: OpenSky Network
  if (sourceParam !== 'opensky' && Date.now() >= openskyDownUntil) {
    try {
      const d = await fromOpenSky(scope === 'global' ? null : bboxForPoint(lat, lon, dist));
      if (d.rows.length > 0) return reply(200, d);
      openskyDownUntil = Date.now() + OPENSKY_BACKOFF_MS;
    } catch (e) {
      openskyDownUntil = Date.now() + OPENSKY_BACKOFF_MS;
      errors.push('opensky: ' + (e.name === 'AbortError' ? 'timeout' : e.message));
    }
  }

  return reply(502, {
    provider: null,
    source: null,
    sources: [],
    time: Math.floor(Date.now() / 1000),
    rows: [],
  });
}
