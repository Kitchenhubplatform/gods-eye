// Space Weather (NOAA SWPC), Upcoming Launches (Launch Library 2), Emergency Squawks (adsb.lol + adsb.fi),
// Flight Routes (adsbdb.com), Aviation Weather (NOAA AWC METAR/ISIGMET), and Live Aurora Oval (NOAA SWPC OVATION).
// Designed for Vercel Serverless Functions and local Vite dev/preview middleware.
import { send, query, fetchWithTimeout } from './_util.js';

const WEATHER_TTL_MS = 5 * 60 * 1000;   // 5 min
const LAUNCH_TTL_MS  = 15 * 60 * 1000;  // 15 min (rate-limit friendly for LL2)
const SQK_TTL_MS     = 15 * 1000;       // 15 sec
const ROUTE_TTL_MS   = 60 * 60 * 1000;  // 1 hour
const WX_TTL_MS      = 5 * 60 * 1000;   // 5 min
const AURORA_TTL_MS  = 10 * 60 * 1000;  // 10 min
const GPSJAM_TTL_MS  = 30 * 60 * 1000;  // 30 min

const ROUTE_CACHE_MAX = 500;

const METAR_TURKEY_IDS = [
  'LTFM', 'LTFJ', 'LTAC', 'LTAI', 'LTBJ',
  'LTAF', 'LTCG', 'LTBS', 'LTFE', 'LTDA',
];
const METAR_GLOBAL_IDS = [
  'KJFK', 'KLAX', 'KORD', 'EGLL', 'LFPG',
  'EDDF', 'EHAM', 'OMDB', 'OTHH', 'RJTT',
  'WSSS', 'VHHH', 'YSSY', 'SBGR', 'FAOR',
];
const METAR_ALL_IDS = [...METAR_TURKEY_IDS, ...METAR_GLOBAL_IDS].join(',');

const cache = {
  weather:  { data: null, expiresAt: 0 },
  launches: { data: null, expiresAt: 0 },
  sqk:      { data: null, expiresAt: 0 },
  wx:       { data: null, expiresAt: 0 },
  aurora:   { data: null, expiresAt: 0 },
  gpsjam:   { data: null, expiresAt: 0 },
  routes:   new Map(), // callsign -> { data, expiresAt }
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
    source: sources.length ? 'adsb.lol+adsb.fi/sqk' : 'unavailable',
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

function setRouteCache(key, data, now) {
  if (cache.routes.size >= ROUTE_CACHE_MAX) {
    const oldestKey = cache.routes.keys().next().value;
    if (oldestKey !== undefined) cache.routes.delete(oldestKey);
  }
  cache.routes.set(key, { data, expiresAt: now + ROUTE_TTL_MS });
}

function normalizeAirport(ap) {
  if (!ap) return null;
  const lat = Number(ap.latitude);
  const lon = Number(ap.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return {
    icao: ap.icao_code || '',
    iata: ap.iata_code || '',
    name: ap.name || '',
    municipality: ap.municipality || '',
    country: ap.country_name || ap.country_iso_name || '',
    lat: +lat.toFixed(5),
    lon: +lon.toFixed(5),
  };
}

async function getFlightRoute(rawCallsign, errors) {
  const callsign = String(rawCallsign || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z0-9]{2,10}$/.test(callsign)) {
    return { ok: true, found: false, callsign: '' };
  }

  const now = Date.now();
  const cached = cache.routes.get(callsign);
  if (cached && cached.expiresAt > now) {
    return { ...cached.data, cached: true };
  }

  try {
    const r = await fetchWithTimeout(`https://api.adsbdb.com/v0/callsign/${callsign}`, 8000, {
      headers: { accept: 'application/json' },
    });
    if (r.status === 404 || (r.status >= 400 && r.status < 500)) {
      const notFound = { ok: true, found: false, callsign, source: 'adsbdb.com', cached: false };
      setRouteCache(callsign, notFound, now);
      return notFound;
    }
    if (!r.ok) {
      throw new Error(`HTTP ${r.status}`);
    }
    const json = await r.json();
    const fr = json?.response?.flightroute;
    const origin = normalizeAirport(fr?.origin);
    const destination = normalizeAirport(fr?.destination);
    if (!fr || !origin || !destination) {
      const notFound = { ok: true, found: false, callsign, source: 'adsbdb.com', cached: false };
      setRouteCache(callsign, notFound, now);
      return notFound;
    }

    const data = {
      ok: true,
      found: true,
      callsign: fr.callsign || callsign,
      callsignIata: fr.callsign_iata || '',
      airline: fr.airline ? {
        name: fr.airline.name || '',
        iata: fr.airline.iata || '',
        icao: fr.airline.icao || '',
        country: fr.airline.country || '',
      } : null,
      origin,
      destination,
      source: 'adsbdb.com',
      cached: false,
    };
    setRouteCache(callsign, data, now);
    return data;
  } catch (e) {
    errors.push(`adsbdb(${callsign}): ${e.message || e}`);
    return { ok: true, found: false, callsign, source: 'adsbdb.com', cached: false };
  }
}

function normalizeMetars(list) {
  const out = [];
  const seen = new Set();
  for (const m of list || []) {
    const icao = String(m.icaoId || '').trim().toUpperCase();
    const lat = Number(m.lat);
    const lon = Number(m.lon);
    if (!icao || seen.has(icao) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    seen.add(icao);
    out.push({
      icaoId: icao,
      name: m.name || icao,
      lat: +lat.toFixed(4),
      lon: +lon.toFixed(4),
      temp: m.temp != null && Number.isFinite(Number(m.temp)) ? Number(m.temp) : null,
      dewp: m.dewp != null && Number.isFinite(Number(m.dewp)) ? Number(m.dewp) : null,
      wdir: m.wdir ?? null,
      wspd: m.wspd != null && Number.isFinite(Number(m.wspd)) ? Number(m.wspd) : null,
      wgst: m.wgst != null && Number.isFinite(Number(m.wgst)) ? Number(m.wgst) : null,
      visib: m.visib ?? null,
      altim: m.altim != null && Number.isFinite(Number(m.altim)) ? Number(m.altim) : null,
      fltCat: String(m.fltCat || 'UNK').toUpperCase(),
      rawOb: m.rawOb || '',
      obsTime: m.obsTime || null,
      isTurkey: icao.startsWith('LT'),
    });
  }
  return out;
}

const SIGMET_PRIORITY = { VA: 0, TS: 1, TURB: 2, ICE: 3, MTW: 4 };

function normalizeSigmets(list) {
  const nowSec = Math.floor(Date.now() / 1000);
  const candidates = [];
  for (let i = 0; i < (list || []).length; i++) {
    const s = list[i];
    if (!s || !Array.isArray(s.coords) || s.coords.length < 3) continue;
    if (s.validTimeTo && Number(s.validTimeTo) < nowSec - 300) continue;
    const coords = [];
    for (const pt of s.coords) {
      const lon = Number(pt?.lon);
      const lat = Number(pt?.lat);
      if (Number.isFinite(lon) && Number.isFinite(lat)) {
        coords.push([+lon.toFixed(3), +lat.toFixed(3)]);
      }
    }
    if (coords.length < 3) continue;
    const hazard = String(s.hazard || 'SIGMET').toUpperCase();
    candidates.push({
      id: `${s.firId || s.icaoId || 'SIG'}-${s.seriesId || i}-${s.validTimeFrom || i}`,
      icaoId: s.icaoId || '',
      firId: s.firId || '',
      firName: s.firName || s.firId || 'FIR',
      hazard,
      qualifier: s.qualifier || '',
      base: s.base != null && Number.isFinite(Number(s.base)) ? Number(s.base) : null,
      top: s.top != null && Number.isFinite(Number(s.top)) ? Number(s.top) : null,
      validTimeFrom: s.validTimeFrom || null,
      validTimeTo: s.validTimeTo || null,
      dir: s.dir || '',
      spd: s.spd != null ? String(s.spd) : '',
      chng: s.chng || '',
      rawSigmet: s.rawSigmet || '',
      coords,
      _prio: SIGMET_PRIORITY[hazard] ?? 5,
    });
  }

  candidates.sort((a, b) => a._prio - b._prio || (b.validTimeFrom || 0) - (a.validTimeFrom || 0));
  return candidates.slice(0, 40).map(({ _prio, ...rest }) => rest);
}

async function getAviationWeather(errors) {
  const now = Date.now();
  if (cache.wx.data && cache.wx.expiresAt > now) {
    return { ...cache.wx.data, cached: true };
  }

  const [metarRes, sigmetRes] = await Promise.allSettled([
    fetchJson(`https://aviationweather.gov/api/data/metar?ids=${METAR_ALL_IDS}&format=json`, 10000),
    fetchJson('https://aviationweather.gov/api/data/isigmet?format=json', 10000),
  ]);

  let metars = [];
  if (metarRes.status === 'fulfilled' && Array.isArray(metarRes.value)) {
    metars = normalizeMetars(metarRes.value);
  } else if (metarRes.status === 'rejected') {
    errors.push(`awc-metar: ${metarRes.reason?.message || metarRes.reason}`);
  }

  let sigmets = [];
  if (sigmetRes.status === 'fulfilled' && Array.isArray(sigmetRes.value)) {
    sigmets = normalizeSigmets(sigmetRes.value);
  } else if (sigmetRes.status === 'rejected') {
    errors.push(`awc-isigmet: ${sigmetRes.reason?.message || sigmetRes.reason}`);
  }

  const turkeyMetars = metars.filter((m) => m.isTurkey).length;
  const data = {
    source: 'aviationweather.gov',
    fetchedAt: new Date().toISOString(),
    metars,
    sigmets,
    counts: {
      metars: metars.length,
      turkeyMetars,
      sigmets: sigmets.length,
    },
    cached: false,
  };

  if (metars.length || sigmets.length) {
    cache.wx = { data, expiresAt: now + WX_TTL_MS };
  }
  return data;
}

function downsampleAurora(coords, stepDeg) {
  const bins = new Map();
  let maxProb = 0;
  for (const pt of coords || []) {
    if (!Array.isArray(pt) || pt.length < 3) continue;
    const prob = Number(pt[2]);
    if (!Number.isFinite(prob) || prob < 15) continue;
    if (prob > maxProb) maxProb = prob;
    let lon = Number(pt[0]);
    const lat = Number(pt[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (lon > 180) lon -= 360;
    const bLon = Math.round(lon / stepDeg) * stepDeg;
    const bLat = Math.round(lat / stepDeg) * stepDeg;
    const key = `${bLon},${bLat}`;
    const prev = bins.get(key);
    if (prev == null || prob > prev) {
      bins.set(key, Math.round(prob));
    }
  }
  const points = [];
  let northCount = 0;
  let southCount = 0;
  for (const [key, prob] of bins.entries()) {
    const [lonStr, latStr] = key.split(',');
    const lon = Number(lonStr);
    const lat = Number(latStr);
    if (lat >= 0) northCount++;
    else southCount++;
    points.push([lon, lat, prob]);
  }
  return { points, maxProb: Math.round(maxProb), northCount, southCount };
}

async function getAuroraOval(errors) {
  const now = Date.now();
  if (cache.aurora.data && cache.aurora.expiresAt > now) {
    return { ...cache.aurora.data, cached: true };
  }

  try {
    const raw = await fetchJson('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json', 14000);
    let stepDeg = 2;
    let sampled = downsampleAurora(raw?.coordinates, stepDeg);
    if (sampled.points.length > 2200) {
      stepDeg = 3;
      sampled = downsampleAurora(raw?.coordinates, stepDeg);
    }
    const data = {
      source: 'NOAA SWPC OVATION',
      fetchedAt: new Date().toISOString(),
      obsTime: raw?.['Observation Time'] || null,
      forecastTime: raw?.['Forecast Time'] || null,
      stepDeg,
      minProb: 15,
      maxProb: sampled.maxProb,
      count: sampled.points.length,
      northCount: sampled.northCount,
      southCount: sampled.southCount,
      points: sampled.points,
      cached: false,
    };
    cache.aurora = { data, expiresAt: now + AURORA_TTL_MS };
    return data;
  } catch (e) {
    errors.push(`noaa-aurora: ${e.message || e}`);
    if (cache.aurora.data) {
      return { ...cache.aurora.data, cached: true, stale: true };
    }
    return {
      source: 'NOAA SWPC OVATION',
      fetchedAt: new Date().toISOString(),
      obsTime: null,
      forecastTime: null,
      stepDeg: 2,
      minProb: 15,
      maxProb: 0,
      count: 0,
      northCount: 0,
      southCount: 0,
      points: [],
      cached: false,
    };
  }
}


// ── 7. Live GPS / GNSS Jamming (GPSJam.org daily H3 resolution-4 ADS-B NACp/NIC data) ──
// Pure-JS H3 resolution-4 cellToLatLng (Uber H3 Apache-2.0 icosahedral face-IJK tables, zero npm deps).
const H3_BASE_CELLS = [[1,1,0,0,0],[2,1,1,0,0],[1,0,0,0,0],[2,1,0,0,0],[0,2,0,0,1],[1,1,1,0,0],[1,0,0,1,0],[2,0,0,0,0],[0,1,0,0,0],[2,0,1,0,0],[1,0,1,0,0],[1,0,1,1,0],[3,1,0,0,0],[3,1,1,0,0],[11,2,0,0,1],[4,1,0,0,0],[0,0,0,0,0],[6,0,1,0,0],[0,0,0,1,0],[2,0,1,1,0],[7,0,0,1,0],[2,0,0,1,0],[0,1,1,0,0],[6,0,0,1,0],[10,2,0,0,1],[6,0,0,0,0],[3,0,0,0,0],[11,1,0,0,0],[4,1,1,0,0],[3,0,1,0,0],[0,0,1,1,0],[4,0,0,0,0],[5,0,1,0,0],[0,0,1,0,0],[7,0,1,0,0],[11,1,1,0,0],[7,0,0,0,0],[10,1,0,0,0],[12,2,0,0,1],[6,1,0,1,0],[7,1,0,1,0],[4,0,0,1,0],[3,0,0,1,0],[3,0,1,1,0],[4,0,1,0,0],[6,1,0,0,0],[11,0,0,0,0],[8,0,0,1,0],[5,0,0,1,0],[14,2,0,0,1],[5,0,0,0,0],[12,1,0,0,0],[10,1,1,0,0],[4,0,1,1,0],[12,1,1,0,0],[7,1,0,0,0],[11,0,1,0,0],[10,0,0,0,0],[13,2,0,0,1],[10,0,0,1,0],[11,0,0,1,0],[9,0,1,0,0],[8,0,1,0,0],[6,2,0,0,1],[8,0,0,0,0],[9,0,0,1,0],[14,1,0,0,0],[5,1,0,1,0],[16,0,1,1,0],[8,1,0,1,0],[5,1,0,0,0],[12,0,0,0,0],[7,2,0,0,1],[12,0,1,0,0],[10,0,1,0,0],[9,0,0,0,0],[13,1,0,0,0],[16,0,0,1,0],[15,0,1,1,0],[15,0,1,0,0],[16,0,1,0,0],[14,1,1,0,0],[13,1,1,0,0],[5,2,0,0,1],[8,1,0,0,0],[14,0,0,0,0],[9,1,0,1,0],[14,0,0,1,0],[17,0,0,1,0],[12,0,0,1,0],[16,0,0,0,0],[17,0,1,1,0],[15,0,0,1,0],[16,1,0,1,0],[9,1,0,0,0],[15,0,0,0,0],[13,0,0,0,0],[8,2,0,0,1],[13,0,1,0,0],[17,1,0,1,0],[19,0,1,0,0],[14,0,1,0,0],[19,0,1,1,0],[17,0,1,0,0],[13,0,0,1,0],[17,0,0,0,0],[16,1,0,0,0],[9,2,0,0,1],[15,1,0,1,0],[15,1,0,0,0],[18,0,1,1,0],[18,0,0,1,0],[19,0,0,1,0],[17,1,0,0,0],[19,0,0,0,0],[18,0,1,0,0],[18,1,0,1,0],[19,2,0,0,1],[19,1,0,0,0],[18,0,0,0,0],[19,1,0,1,0],[18,1,0,0,0]];
const H3_FACE_CENTER = [[0.21993077914,0.658369178027,0.719847537893],[-0.21392348345,0.147817182955,0.965601793521],[0.109262527878,-0.481195157287,0.869777512129],[0.742856730159,-0.359394167828,0.564800593652],[0.811253470914,0.344895323764,0.472138773641],[-0.105549814961,0.979445729641,0.171887461001],[-0.807540757997,0.15335524859,0.569526199488],[-0.284614806979,-0.864408097265,0.414479255247],[0.740562147385,-0.667329956457,-0.078983764633],[0.851230398647,0.472234378858,-0.228913738869],[-0.740562147385,0.667329956457,0.078983764633],[-0.851230398647,-0.472234378858,0.228913738869],[0.105549814961,-0.979445729641,-0.171887461001],[0.807540757997,-0.15335524859,-0.569526199488],[0.284614806979,0.864408097265,-0.414479255247],[-0.742856730159,0.359394167828,-0.564800593652],[-0.811253470914,-0.344895323764,-0.472138773641],[-0.21993077914,-0.658369178027,-0.719847537893],[0.21392348345,-0.147817182955,-0.965601793521],[-0.109262527878,0.481195157287,-0.869777512129]];
const H3_FACE_AZ0 = [5.619958268524,5.760339081714,0.780213654393,0.43046936398,6.130269123335,2.692877706531,2.982963003477,3.53291200279,3.49430500426,3.0032141695,5.93047295651,0.13837848409,0.448714947059,0.158629650113,5.891865957979,2.71112328961,3.294508837434,3.804819692245,3.664438879055,2.361378999196];
const H3_FACE_NEIGHBORS = [[[0,0,0,0,0],[4,2,0,2,1],[1,2,2,0,5],[5,0,2,2,3]],[[1,0,0,0,0],[0,2,0,2,1],[2,2,2,0,5],[6,0,2,2,3]],[[2,0,0,0,0],[1,2,0,2,1],[3,2,2,0,5],[7,0,2,2,3]],[[3,0,0,0,0],[2,2,0,2,1],[4,2,2,0,5],[8,0,2,2,3]],[[4,0,0,0,0],[3,2,0,2,1],[0,2,2,0,5],[9,0,2,2,3]],[[5,0,0,0,0],[10,2,2,0,3],[14,2,0,2,3],[0,0,2,2,3]],[[6,0,0,0,0],[11,2,2,0,3],[10,2,0,2,3],[1,0,2,2,3]],[[7,0,0,0,0],[12,2,2,0,3],[11,2,0,2,3],[2,0,2,2,3]],[[8,0,0,0,0],[13,2,2,0,3],[12,2,0,2,3],[3,0,2,2,3]],[[9,0,0,0,0],[14,2,2,0,3],[13,2,0,2,3],[4,0,2,2,3]],[[10,0,0,0,0],[5,2,2,0,3],[6,2,0,2,3],[15,0,2,2,3]],[[11,0,0,0,0],[6,2,2,0,3],[7,2,0,2,3],[16,0,2,2,3]],[[12,0,0,0,0],[7,2,2,0,3],[8,2,0,2,3],[17,0,2,2,3]],[[13,0,0,0,0],[8,2,2,0,3],[9,2,0,2,3],[18,0,2,2,3]],[[14,0,0,0,0],[9,2,2,0,3],[5,2,0,2,3],[19,0,2,2,3]],[[15,0,0,0,0],[16,2,0,2,1],[19,2,2,0,5],[10,0,2,2,3]],[[16,0,0,0,0],[17,2,0,2,1],[15,2,2,0,5],[11,0,2,2,3]],[[17,0,0,0,0],[18,2,0,2,1],[16,2,2,0,5],[12,0,2,2,3]],[[18,0,0,0,0],[19,2,0,2,1],[17,2,2,0,5],[13,0,2,2,3]],[[19,0,0,0,0],[15,2,0,2,1],[18,2,2,0,5],[14,0,2,2,3]]];
const H3_RES0_U_GNOMONIC = 0.381966011250105;
const H3_RSQRT7_4 = 1 / 49; // (1/sqrt(7))^4
const H3_SIN60 = 0.8660254037844386;
const H3_UNIT_VECS = [
  [0, 0, 0], [0, 0, 1], [0, 1, 0], [0, 1, 1],
  [1, 0, 0], [1, 0, 1], [1, 1, 0],
];
const H3_ROT_CW_DIGIT = [0, 5, 3, 1, 6, 4, 2];

function h3IjkNorm(c) {
  const m = Math.min(c[0], c[1], c[2]);
  c[0] -= m; c[1] -= m; c[2] -= m;
}
function h3DownAp7(c) {
  const i = c[0], j = c[1], k = c[2];
  c[0] = 3 * i + k; c[1] = i + 3 * j; c[2] = j + 3 * k;
  h3IjkNorm(c);
}
function h3DownAp7r(c) {
  const i = c[0], j = c[1], k = c[2];
  c[0] = 3 * i + j; c[1] = 3 * j + k; c[2] = i + 3 * k;
  h3IjkNorm(c);
}
function h3Rot60ccw(c) {
  const i = c[0], j = c[1], k = c[2];
  c[0] = i + k; c[1] = i + j; c[2] = j + k;
  h3IjkNorm(c);
}
function h3Rot60cw(c) {
  const i = c[0], j = c[1], k = c[2];
  c[0] = i + j; c[1] = j + k; c[2] = i + k;
  h3IjkNorm(c);
}

function h3Res4ToLatLon(hexStr) {
  try {
    const h = BigInt('0x' + hexStr);
    const res = Number((h >> 52n) & 0xfn);
    const baseCell = Number((h >> 45n) & 0x7fn);
    if (res !== 4 || baseCell < 0 || baseCell >= 122) return null;

    const digits = [
      Number((h >> 42n) & 7n),
      Number((h >> 39n) & 7n),
      Number((h >> 36n) & 7n),
      Number((h >> 33n) & 7n),
    ];

    const bc = H3_BASE_CELLS[baseCell];
    const isPent = bc[4] === 1;
    let leading = 0;
    for (let d = 0; d < 4; d++) {
      if (digits[d] !== 0) { leading = digits[d]; break; }
    }
    if (isPent && leading === 5) {
      for (let d = 0; d < 4; d++) digits[d] = H3_ROT_CW_DIGIT[digits[d]];
      leading = 4;
    }

    let face = bc[0];
    const c = [bc[1], bc[2], bc[3]];
    const possibleOverage = !(!isPent && c[0] === 0 && c[1] === 0 && c[2] === 0);

    for (let r = 1; r <= 4; r++) {
      if (r & 1) h3DownAp7(c); else h3DownAp7r(c);
      const uv = H3_UNIT_VECS[digits[r - 1]];
      c[0] += uv[0]; c[1] += uv[1]; c[2] += uv[2];
      h3IjkNorm(c);
    }

    if (possibleOverage && c[0] + c[1] + c[2] > 98) {
      let quad;
      if (c[2] > 0) {
        if (c[1] > 0) quad = 3;
        else {
          quad = 2;
          if (isPent && leading === 4) {
            c[0] -= 98;
            h3Rot60cw(c);
            c[0] += 98;
            h3IjkNorm(c);
          }
        }
      } else {
        quad = 1;
      }
      const orient = H3_FACE_NEIGHBORS[face][quad];
      face = orient[0];
      for (let t = 0; t < orient[4]; t++) h3Rot60ccw(c);
      c[0] += orient[1] * 49;
      c[1] += orient[2] * 49;
      c[2] += orient[3] * 49;
      h3IjkNorm(c);
    }

    const i = c[0] - c[2];
    const j = c[1] - c[2];
    const vx = i - 0.5 * j;
    const vy = j * H3_SIN60;

    let r = Math.hypot(vx, vy);
    const p = H3_FACE_CENTER[face];
    let x = p[0], y = p[1], z = p[2];
    if (r > 1e-12) {
      const theta0 = Math.atan2(vy, vx);
      r = Math.atan(r * H3_RSQRT7_4 * H3_RES0_U_GNOMONIC);
      const az = H3_FACE_AZ0[face] - theta0;
      let nx = -p[2] * p[0], ny = -p[2] * p[1], nz = 1 - p[2] * p[2];
      const nLen = Math.hypot(nx, ny, nz);
      nx /= nLen; ny /= nLen; nz /= nLen;
      const ex = ny * p[2] - nz * p[1];
      const ey = nz * p[0] - nx * p[2];
      const ez = nx * p[1] - ny * p[0];
      const ca = Math.cos(az), sa = Math.sin(az);
      const dx = ca * nx + sa * ex;
      const dy = ca * ny + sa * ey;
      const dz = ca * nz + sa * ez;
      const cr = Math.cos(r), sr = Math.sin(r);
      x = cr * p[0] + sr * dx;
      y = cr * p[1] + sr * dy;
      z = cr * p[2] + sr * dz;
    }
    const lat = Math.asin(Math.max(-1, Math.min(1, z))) * (180 / Math.PI);
    const lon = Math.atan2(y, x) * (180 / Math.PI);
    return [Math.round(lat * 100) / 100, Math.round(lon * 100) / 100];
  } catch {
    return null;
  }
}

async function getGpsJamming(errors) {
  const now = Date.now();
  if (cache.gpsjam.data && now < cache.gpsjam.expiresAt) {
    return { ...cache.gpsjam.data, cached: true };
  }

  let latestDate = null;
  try {
    const mRes = await fetchWithTimeout('https://gpsjam.org/data/manifest.csv', 12000, {
      headers: { 'user-agent': 'gods-eye-osint/1.0 (aerosat-gpsjam)' },
    });
    if (!mRes.ok) throw new Error(`HTTP ${mRes.status}`);
    const lines = (await mRes.text()).trim().split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
      const m = lines[i].match(/^(\d{4}-\d{2}-\d{2}),/);
      if (m) { latestDate = m[1]; break; }
    }
  } catch (e) {
    errors.push(`gpsjam-manifest: ${e.message}`);
  }

  if (!latestDate) {
    if (cache.gpsjam.data) return { ...cache.gpsjam.data, cached: true, stale: true };
    return {
      source: 'GPSJam.org (ADS-B NACp/NIC)',
      date: null,
      totalScanned: 0,
      count: 0,
      highCount: 0,
      mediumCount: 0,
      cells: [],
    };
  }

  const cells = [];
  let totalScanned = 0;
  let highCount = 0;
  let mediumCount = 0;

  try {
    const cRes = await fetchWithTimeout(`https://gpsjam.org/data/${latestDate}-h3_4.csv`, 18000, {
      headers: { 'user-agent': 'gods-eye-osint/1.0 (aerosat-gpsjam)' },
    });
    if (!cRes.ok) throw new Error(`HTTP ${cRes.status}`);
    const rows = (await cRes.text()).trim().split(/\r?\n/);
    for (let i = 1; i < rows.length; i++) {
      const line = rows[i];
      if (!line) continue;
      const c1 = line.indexOf(',');
      const c2 = line.indexOf(',', c1 + 1);
      if (c1 < 0 || c2 < 0) continue;
      const hex = line.slice(0, c1).trim();
      const g = parseInt(line.slice(c1 + 1, c2), 10) || 0;
      const b = parseInt(line.slice(c2 + 1), 10) || 0;
      const tot = g + b;
      if (tot < 1) continue;
      totalScanned++;
      if (b < 2) continue;
      const ratio = b / tot;
      if (ratio < 0.02) continue;
      const ll = h3Res4ToLatLon(hex);
      if (!ll) continue;
      const severity = ratio >= 0.10 ? 'high' : 'medium';
      if (severity === 'high') highCount++;
      else mediumCount++;
      cells.push({
        h: hex,
        lat: ll[0],
        lon: ll[1],
        g,
        b,
        r: Math.round(ratio * 1000) / 10,
        s: severity,
      });
    }
  } catch (e) {
    errors.push(`gpsjam-csv: ${e.message}`);
    if (cache.gpsjam.data) return { ...cache.gpsjam.data, cached: true, stale: true };
  }

  cells.sort((a, b) => (a.s === b.s ? (b.b - a.b) || (b.r - a.r) : (a.s === 'high' ? -1 : 1)));
  const capped = cells.length > 900 ? cells.slice(0, 900) : cells;

  const data = {
    source: 'GPSJam.org (ADS-B NACp/NIC H3-4)',
    date: latestDate,
    totalScanned,
    count: capped.length,
    highCount,
    mediumCount,
    cells: capped,
  };

  if (capped.length > 0) {
    cache.gpsjam = { data, expiresAt: now + GPSJAM_TTL_MS };
  }
  return { ...data, cached: false };
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    return send(res, 204, '', CORS_HEADERS);
  }
  const t0 = Date.now();
  const params = query(req);
  const kind = (params.get('kind') || 'all').toLowerCase();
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

    if (kind === 'route') {
      const route = await getFlightRoute(params.get('callsign') || '', errors);
      return send(res, 200, { latencyMs: Date.now() - t0, ...route, errors }, {
        ...CORS_HEADERS,
        'cache-control': 'public, s-maxage=3600, stale-while-revalidate=7200',
      });
    }

    if (kind === 'wx') {
      const wx = await getAviationWeather(errors);
      return send(res, 200, { ok: true, time: Math.floor(Date.now() / 1000), latencyMs: Date.now() - t0, ...wx, errors }, {
        ...CORS_HEADERS,
        'cache-control': 'public, s-maxage=300, stale-while-revalidate=600',
      });
    }

    if (kind === 'aurora') {
      const aurora = await getAuroraOval(errors);
      return send(res, 200, { ok: true, time: Math.floor(Date.now() / 1000), latencyMs: Date.now() - t0, ...aurora, errors }, {
        ...CORS_HEADERS,
        'cache-control': 'public, s-maxage=600, stale-while-revalidate=1200',
      });
    }

    if (kind === 'gpsjam') {
      const gpsjam = await getGpsJamming(errors);
      return send(res, 200, { ok: true, time: Math.floor(Date.now() / 1000), latencyMs: Date.now() - t0, ...gpsjam, errors }, {
        ...CORS_HEADERS,
        'cache-control': 'public, s-maxage=1800, stale-while-revalidate=3600',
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
