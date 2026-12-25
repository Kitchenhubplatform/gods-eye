import { send, query, fetchWithTimeout } from './_util.js';
import { handleGeopol } from './_geopol.js';

// Unified Live Alert Center: aggregates ONLY real, verified alerts from:
// 1. AFAD / EMSC (Turkey & nearby M4.0+ quakes in last 24h, plus global M6.0+)
// 2. adsb.lol (Emergency squawks: 7500 Hijack, 7600 Radio Failure, 7700 Emergency)
// 3. GDACS (Red & Orange global disaster alerts)
// 4. IODA (Active BGP/Internet outage alerts)

const TR_BOUNDS = { minLat: 35.5, maxLat: 42.6, minLon: 25.5, maxLon: 45.2 };
const SQUAWK_LABELS = {
  '7500': { label: 'HIJACK (7500)', severity: 'critical' },
  '7600': { label: 'TELSİZ KAYBI (7600)', severity: 'high' },
  '7700': { label: 'ACİL DURUM (7700)', severity: 'critical' },
};

function isTR(lat, lon) {
  return lat >= TR_BOUNDS.minLat && lat <= TR_BOUNDS.maxLat && lon >= TR_BOUNDS.minLon && lon <= TR_BOUNDS.maxLon;
}

async function fetchQuakeAlerts() {
  const alerts = [];
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  try {
    const r = await fetchWithTimeout(
      `https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=80&minmag=4.0&start=${encodeURIComponent(since)}`,
      5500
    );
    if (!r.ok) return { alerts, ok: false };
    const j = await r.json();
    for (const f of j.features || []) {
      const p = f.properties || {};
      const coords = f.geometry?.coordinates || [];
      const lon = Number(coords[0]);
      const lat = Number(coords[1]);
      const mag = Number(p.mag);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(mag)) continue;
      const inTr = isTR(lat, lon);
      if (!inTr && mag < 5.8) continue;
      const severity = (inTr && mag >= 5.0) || mag >= 6.5 ? 'critical' : (inTr && mag >= 4.0) || mag >= 6.0 ? 'high' : 'warn';
      alerts.push({
        id: 'eq-' + (f.id || p.unid || `${lat}-${lon}-${mag}`),
        severity,
        category: 'quake',
        title: `M${mag.toFixed(1)} Deprem — ${p.flynn_region || 'Bilinmiyor'}`,
        subtitle: `${inTr ? 'Türkiye / Yakın Çevre' : 'Küresel'} · Derinlik ${Math.round(Math.abs(coords[2] || 10))} km`,
        lat,
        lon,
        time: p.time || new Date().toISOString(),
        source: 'EMSC/AFAD',
      });
    }
    return { alerts, ok: true };
  } catch {
    return { alerts, ok: false };
  }
}

async function fetchEmergencySquawks() {
  const alerts = [];
  const results = await Promise.allSettled(
    ['7700', '7600', '7500'].map(async (sq) => {
      const r = await fetchWithTimeout(`https://api.adsb.lol/v2/sqk/${sq}`, 4500);
      if (!r.ok) return [];
      const j = await r.json();
      return (j.ac || []).map((a) => ({ ...a, _sq: sq }));
    })
  );
  let ok = false;
  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    ok = true;
    for (const a of res.value) {
      if (a.lat == null || a.lon == null) continue;
      const info = SQUAWK_LABELS[a._sq] || { label: `SQUAWK ${a._sq}`, severity: 'high' };
      const call = (a.flight || a.r || a.hex || 'Bilinmeyen').trim();
      const altM = a.alt_baro === 'ground' ? 0 : Math.round((a.alt_geom ?? a.alt_baro ?? 0) * 0.3048);
      alerts.push({
        id: `sq-${a._sq}-${a.hex || call}`,
        severity: info.severity,
        category: 'squawk',
        title: `${info.label} · ${call}`,
        subtitle: `${a.t || 'Hava aracı'} · İrtifa ${altM.toLocaleString('tr-TR')} m`,
        lat: Number(a.lat),
        lon: Number(a.lon),
        time: new Date().toISOString(),
        source: 'adsb.lol',
      });
    }
  }
  return { alerts, ok };
}

async function fetchGdacsAlerts() {
  const alerts = [];
  try {
    const r = await fetchWithTimeout(
      'https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?alertlevel=Red;Orange&limit=15',
      5000
    );
    if (!r.ok) return { alerts, ok: false };
    const j = await r.json();
    for (const f of j.features || []) {
      const p = f.properties || {};
      const coords = f.geometry?.coordinates || [];
      const lon = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const level = String(p.alertlevel || '').toLowerCase();
      alerts.push({
        id: 'gdacs-' + (p.eventid || `${p.eventtype}-${lat}-${lon}`),
        severity: level === 'red' ? 'critical' : 'high',
        category: 'disaster',
        title: `GDACS ${level === 'red' ? 'KIRMIZI' : 'TURUNCU'} · ${p.name || p.eventtype || 'Afet'}`,
        subtitle: p.country || p.htmldescription?.replace(/<[^>]+>/g, '').slice(0, 72) || 'Küresel afet uyarısı',
        lat,
        lon,
        time: p.fromdate || p.datemodified || new Date().toISOString(),
        source: 'GDACS',
      });
    }
    return { alerts, ok: true };
  } catch {
    return { alerts, ok: false };
  }
}

async function fetchIodaAlerts() {
  const alerts = [];
  try {
    const now = Math.floor(Date.now() / 1000);
    const from = now - 6 * 3600;
    const r = await fetchWithTimeout(
      `https://api.ioda.inetintel.cc.gatech.edu/v2/outages/alerts?from=${from}&until=${now}&limit=12`,
      5000
    );
    if (!r.ok) return { alerts, ok: false };
    const j = await r.json();
    const list = Array.isArray(j.data) ? j.data : [];
    for (const a of list.slice(0, 10)) {
      const entity = a.entity || {};
      if (a.level !== 'critical' && a.level !== 'warning') continue;
      alerts.push({
        id: `ioda-${entity.code || a.time}-${a.datasource || 'bgp'}`,
        severity: a.level === 'critical' ? 'high' : 'warn',
        category: 'cyber',
        title: `BGP/İnternet Kesintisi · ${entity.name || entity.code || 'ASN'}`,
        subtitle: `${a.datasource || 'IODA'} · Değer ${a.value ?? '-'}`,
        lat: null,
        lon: null,
        time: a.time ? new Date(a.time * 1000).toISOString() : new Date().toISOString(),
        source: 'IODA',
      });
    }
    return { alerts, ok: true };
  } catch {
    return { alerts, ok: false };
  }
}

const SEV_RANK = { critical: 0, high: 1, warn: 2 };

export default async function handler(req, res) {
  const q = query(req);
  if ((q.get('mode') || '').toLowerCase() === 'geopol') {
    return handleGeopol(req, res, q);
  }
  const t0 = Date.now();
  const [quakes, squawks, gdacs, ioda] = await Promise.all([
    fetchQuakeAlerts(),
    fetchEmergencySquawks(),
    fetchGdacsAlerts(),
    fetchIodaAlerts(),
  ]);

  const all = [...squawks.alerts, ...quakes.alerts, ...gdacs.alerts, ...ioda.alerts];
  all.sort((a, b) => {
    const d = (SEV_RANK[a.severity] ?? 9) - (SEV_RANK[b.severity] ?? 9);
    if (d !== 0) return d;
    return Date.parse(b.time || 0) - Date.parse(a.time || 0);
  });

  const counts = {
    total: all.length,
    critical: all.filter((x) => x.severity === 'critical').length,
    quake: quakes.alerts.length,
    squawk: squawks.alerts.length,
    disaster: gdacs.alerts.length,
    cyber: ioda.alerts.length,
  };

  send(res, 200, {
    updatedAt: new Date().toISOString(),
    latencyMs: Date.now() - t0,
    sources: {
      quakes: quakes.ok,
      squawks: squawks.ok,
      gdacs: gdacs.ok,
      ioda: ioda.ok,
    },
    counts,
    alerts: all.slice(0, 60),
  }, 30);
}
