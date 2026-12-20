// Space Weather (NOAA SWPC), Upcoming Launches (Launch Library 2), and Emergency Squawks (adsb.lol + adsb.fi) proxy.
// Designed for Vercel Serverless Functions and local Vite dev/preview middleware.
import { send, query, fetchWithTimeout } from './_util.js';

const WEATHER_TTL_MS = 5 * 60 * 1000;   // 5 min
const LAUNCH_TTL_MS  = 15 * 60 * 1000;  // 15 min (rate-limit friendly for LL2)
const SQK_TTL_MS     = 15 * 1000;       // 15 sec

const cache = {
  weather:  { data: null, expiresAt: 0 },
  launches: { data: null, expiresAt: 0 },
  sqk:      { data: null, expiresAt: 0 },
};

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
};

function classifyXray(flux) {
  if (!Number.isFinite(flux) || flux <= 0) return null;
  if (flux < 1e-7) return `A${(flux / 1e-8).toFixed(1)}`;
  if (flux < 1e-6) return `B${(flux / 1e-7).toFixed(1)}`;
  if (flux < 1e-5) return `C${(flux / 1e-6).toFixed(1)}`;
  if (flux < 1e-4) return `M${(flux / 1e-5).toFixed(1)}`;
  return `X${(flux / 1e-4).toFixed(1)}`;
}

function kpToGScale(kp) {
  if (!Number.isFinite(kp)) return 'G0';
  if (kp >= 9) return 'G5';
  if (kp >= 8) return 'G4';
  if (kp >= 7) return 'G3';
  if (kp >= 6) return 'G2';
  if (kp >= 5) return 'G1';
  return 'G0';
}

function parseAlertHeadline(msg) {
  if (!msg) return '';
  const lines = String(msg).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const important = lines.find((l) => /^(ALERT|WATCH|WARNING|SUMMARY|EXTENDED WARNING):/i.test(l));
  return important || lines[0] || '';
}

async function fetchJson(url, timeoutMs = 10000) {
  const r = await fetchWithTimeout(url, timeoutMs, {
    headers: { accept: 'application/json' },
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function getSpaceWeather(errors) {
  const now = Date.now();
  if (cache.weather.data && cache.weather.expiresAt > now) {
    return { ...cache.weather.data, cached: true };
  }

  const [kpRes, scalesRes, alertsRes, xrayRes] = await Promise.allSettled([
    fetchJson('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json', 10000),
    fetchJson('https://services.swpc.noaa.gov/products/noaa-scales.json', 10000),
    fetchJson('https://services.swpc.noaa.gov/products/alerts.json', 10000),
    fetchJson('https://services.swpc.noaa.gov/json/goes/primary/xrays-6-hour.json', 10000),
  ]);

  let kp = null;
  let kpTime = null;
  let kpHistory = [];
  if (kpRes.status === 'fulfilled' && Array.isArray(kpRes.value)) {
    const rows = kpRes.value.filter((row) => {
      if (Array.isArray(row)) return row.length >= 2 && Number.isFinite(parseFloat(row[1]));
      return row && Number.isFinite(parseFloat(row.Kp ?? row.kp));
    });
    const norm = rows.map((row) => {
      if (Array.isArray(row)) {
        return { time: row[0], kp: parseFloat(row[1]), aRunning: parseFloat(row[2]) || null };
      }
      return { time: row.time_tag, kp: parseFloat(row.Kp ?? row.kp), aRunning: row.a_running ?? null };
    });
    if (norm.length) {
      const latest = norm[norm.length - 1];
      kp = latest.kp;
      kpTime = latest.time;
      kpHistory = norm.slice(-8);
    }
  } else if (kpRes.status === 'rejected') {
    errors.push(`noaa-kp: ${kpRes.reason?.message || kpRes.reason}`);
  }

  let scales = null;
  if (scalesRes.status === 'fulfilled' && scalesRes.value && scalesRes.value['0']) {
    const cur = scalesRes.value['0'];
    const d1 = scalesRes.value['1'] || null;
    scales = {
      timestamp: `${cur.DateStamp || ''} ${cur.TimeStamp || ''}`.trim(),
      R: { scale: Number(cur.R?.Scale || 0), text: cur.R?.Text || 'none' },
      S: { scale: Number(cur.S?.Scale || 0), text: cur.S?.Text || 'none' },
      G: { scale: Number(cur.G?.Scale || 0), text: cur.G?.Text || 'none' },
      forecastG1: d1?.G ? { scale: Number(d1.G.Scale || 0), text: d1.G.Text || 'none' } : null,
    };
  } else if (scalesRes.status === 'rejected') {
    errors.push(`noaa-scales: ${scalesRes.reason?.message || scalesRes.reason}`);
  }

  let alerts = [];
  if (alertsRes.status === 'fulfilled' && Array.isArray(alertsRes.value)) {
    alerts = alertsRes.value.slice(0, 6).map((a) => ({
      id: a.product_id || '',
      issued: a.issue_datetime || '',
      headline: parseAlertHeadline(a.message),
    }));
  } else if (alertsRes.status === 'rejected') {
    errors.push(`noaa-alerts: ${alertsRes.reason?.message || alertsRes.reason}`);
  }

  let xray = null;
  if (xrayRes.status === 'fulfilled' && Array.isArray(xrayRes.value)) {
    const longBand = xrayRes.value.filter((x) => x.energy === '0.1-0.8nm' && Number.isFinite(x.flux));
    const latest = longBand[longBand.length - 1];
    if (latest) {
      xray = {
        time: latest.time_tag,
        flux: latest.flux,
        flareClass: classifyXray(latest.flux),
        satellite: latest.satellite ? `GOES-${latest.satellite}` : 'GOES',
      };
    }
  } else if (xrayRes.status === 'rejected') {
    errors.push(`noaa-xray: ${xrayRes.reason?.message || xrayRes.reason}`);
  }

  const data = {
    source: 'NOAA SWPC',
    fetchedAt: new Date().toISOString(),
    kp,
    kpTime,
    gLevel: kpToGScale(kp),
    kpHistory,
    scales,
    xray,
    alerts,
    cached: false,
  };

  if (kp != null || scales || alerts.length || xray) {
    cache.weather = { data, expiresAt: now + WEATHER_TTL_MS };
  }
  return data;
}

function normalizeLaunches(results, sourceName) {
  const items = [];
  for (const l of results || []) {
    const lat = parseFloat(l.pad?.latitude);
    const lon = parseFloat(l.pad?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    items.push({
      id: String(l.id),
      name: l.name || 'Unnamed Launch',
      net: l.net || null,
      status: {
        abbrev: l.status?.abbrev || 'TBD',
        name: l.status?.name || 'Unknown',
      },
      provider: l.launch_service_provider?.name || '—',
      rocket: l.rocket?.configuration?.full_name || l.rocket?.configuration?.name || '—',
      mission: {
        name: l.mission?.name || l.name || '—',
        type: l.mission?.type || '—',
        orbit: l.mission?.orbit?.abbrev || l.mission?.orbit?.name || '—',
        description: l.mission?.description ? String(l.mission.description).slice(0, 320) : '',
      },
      pad: {
        name: l.pad?.name || '—',
        lat: +lat.toFixed(5),
        lon: +lon.toFixed(5),
        location: l.pad?.location?.name || '—',
        country: l.pad?.country?.alpha_2_code || l.pad?.location?.country_code || '',
      },
      webcastLive: !!l.webcast_live,
      url: l.slug ? `https://thespacedevs.com/launch/${l.slug}` : 'https://thespacedevs.com/',
    });
  }
  return {
    source: sourceName,
    fetchedAt: new Date().toISOString(),
    count: items.length,
    items,
    cached: false,
  };
}

async function getLaunches(errors) {
  const now = Date.now();
  if (cache.launches.data && cache.launches.expiresAt > now) {
    return { ...cache.launches.data, cached: true };
  }

  const endpoints = [
    ['Launch Library 2', 'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=15'],
    ['Launch Library 2 (dev mirror)', 'https://lldev.thespacedevs.com/2.3.0/launches/upcoming/?limit=15'],
  ];

  for (const [label, url] of endpoints) {
    try {
      const j = await fetchJson(url, 12000);
      if (Array.isArray(j.results) && j.results.length) {
        const data = normalizeLaunches(j.results, label);
        cache.launches = { data, expiresAt: now + LAUNCH_TTL_MS };
        return data;
      }
      errors.push(`${label}: empty results`);
    } catch (e) {
      errors.push(`${label}: ${e.message}`);
    }
  }

  if (cache.launches.data) {
    return { ...cache.launches.data, cached: true, stale: true };
  }
  return { source: 'Launch Library 2', fetchedAt: new Date().toISOString(), count: 0, items: [], cached: false };
}

function normAdsbRows(acList, sourceTag) {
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
      String(a.squawk || ''),
      a.t || '',
      a.r || '',
      sourceTag,
    ]);
  }
  return rows;
}

async function getEmergencySquawks(errors) {
  const now = Date.now();
  if (cache.sqk.data && cache.sqk.expiresAt > now) {
    return { ...cache.sqk.data, cached: true };
  }

  const codes = ['7700', '7600', '7500'];
  const jobs = codes.flatMap((code) => [
    fetchJson(`https://api.adsb.lol/v2/sqk/${code}`, 4000).then((j) => ({ src: `adsb.lol/sqk/${code}`, ac: j.ac || [] })),
    fetchJson(`https://opendata.adsb.fi/api/v2/sqk/${code}`, 4000).then((j) => ({ src: `adsb.fi/sqk/${code}`, ac: j.ac || [] })),
  ]);

  const settled = await Promise.allSettled(jobs);
  const byIcao = new Map();
  const sources = [];
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      sources.push(item.value.src);
      for (const row of normAdsbRows(item.value.ac, item.value.src)) {
        if (!byIcao.has(row[0])) byIcao.set(row[0], row);
      }
    } else {
      errors.push(`sqk: ${item.reason?.message || item.reason}`);
    }
  }

  const data = {
    source: sources.length ? 'adsb.lol+adsb.fi' : null,
    sources,
    time: Math.floor(Date.now() / 1000),
    count: byIcao.size,
    rows: [...byIcao.values()],
    cached: false,
  };
  if (sources.length) {
    cache.sqk = { data, expiresAt: now + SQK_TTL_MS };
  }
  return data;
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    return send(res, 204, '', CORS_HEADERS);
  }
  const t0 = Date.now();
  const kind = (query(req).get('kind') || 'all').toLowerCase();
  const errors = [];

  try {
    if (kind === 'weather') {
      const spaceWeather = await getSpaceWeather(errors);
      return send(res, 200, { ok: true, latencyMs: Date.now() - t0, spaceWeather, errors }, {
        ...CORS_HEADERS,
        'cache-control': 'public, s-maxage=300, stale-while-revalidate=600',
      });
    }

    if (kind === 'launches') {
      const launches = await getLaunches(errors);
      return send(res, 200, { ok: true, latencyMs: Date.now() - t0, launches, errors }, {
        ...CORS_HEADERS,
        'cache-control': 'public, s-maxage=900, stale-while-revalidate=1800',
      });
    }

    if (kind === 'sqk') {
      const sqk = await getEmergencySquawks(errors);
      return send(res, 200, { ok: true, latencyMs: Date.now() - t0, ...sqk, errors }, {
        ...CORS_HEADERS,
        'cache-control': 'public, s-maxage=15, stale-while-revalidate=30',
      });
    }

    // Default: combined space weather + upcoming launches
    const [spaceWeather, launches] = await Promise.all([
      getSpaceWeather(errors),
      getLaunches(errors),
    ]);

    return send(res, 200, {
      ok: true,
      time: Math.floor(Date.now() / 1000),
      latencyMs: Date.now() - t0,
      spaceWeather,
      launches,
      errors,
    }, {
      ...CORS_HEADERS,
      'cache-control': 'public, s-maxage=300, stale-while-revalidate=900',
    });
  } catch (e) {
    return send(res, 502, { ok: false, error: e.message || String(e), errors }, {
      ...CORS_HEADERS,
      'cache-control': 'no-store',
    });
  }
}
