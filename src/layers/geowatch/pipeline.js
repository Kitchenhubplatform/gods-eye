// GeoWatch · shared disaster data pipeline (isomorphic: runs in the Vercel/Vite Node handler AND in the browser for the static GitHub Pages build).
// Sources (all verified live, real OSINT only — no mock data):
//   AFAD apiv2 (official, UTC timestamps, no CORS) · Kandilli & AFAD mirrors via api.orhanaydogdu.com.tr (CORS *, TSİ timestamps)
//   EMSC SeismicPortal FDSN (CORS *, UTC) · GDACS events4app + RSS + SEARCH(VO)
//   NASA FIRMS VIIRS 375m C2 24h CSV (Suomi NPP → NOAA-20 → NOAA-21) with MODIS C6.1 24h fallback
//   NOAA NTWC/PTWC Tsunami Atom feeds · Smithsonian GVP weekly volcanic activity RSS · USGS Volcano Hazards status
//   Open-Meteo Air Quality API (batched multi-coordinate query)

export const TR_BBOX = { minLat: 35.5, maxLat: 42.5, minLon: 25.5, maxLon: 45.0 };          // Türkiye
export const TR_REGION_BBOX = { minLat: 33.0, maxLat: 44.0, minLon: 23.0, maxLon: 47.0 };   // Türkiye + çevresi (FIRMS)
export const DEDUP = { maxDtSec: 90, maxKm: 35 };

const UA = { 'user-agent': 'gods-eye-console/1.0 (GeoWatch)' };

export function inBBox(lat, lon, b) {
  return lat >= b.minLat && lat <= b.maxLat && lon >= b.minLon && lon <= b.maxLon;
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088, d = Math.PI / 180;
  const dLat = (lat2 - lat1) * d, dLon = (lon2 - lon1) * d;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * d) * Math.cos(lat2 * d) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

const TR_FMT = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
/** "20.12.2026 06:14:03 TSİ" */
export function toTurkeyTime(ms) {
  if (!Number.isFinite(ms)) return null;
  return TR_FMT.format(new Date(ms)).replace(',', '') + ' TSİ';
}

async function timedFetch(url, ms, as = 'json') {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  const t0 = Date.now();
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: UA, redirect: 'follow' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = as === 'json' ? await r.json() : await r.text();
    return { data, ms: Date.now() - t0 };
  } catch (e) {
    const err = e?.name === 'AbortError' ? new Error(`timeout ${ms}ms`) : e;
    err.latencyMs = Date.now() - t0;
    throw err;
  } finally { clearTimeout(t); }
}

const isoUtc = (d) => d.toISOString().slice(0, 19);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const round = (v, d = 3) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

// ───────────────────────────── Earthquakes ─────────────────────────────

function normAfadOfficial(rows) {
  const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const lat = num(r.latitude), lon = num(r.longitude);
    const t = Date.parse(String(r.date || '').replace(' ', 'T') + 'Z'); // AFAD apiv2 "date" is UTC
    if (lat == null || lon == null || !Number.isFinite(t)) continue;
    out.push({ src: 'AFAD', srcId: String(r.eventID), lat, lon, depth: num(r.depth), mag: num(r.magnitude), magType: r.type || null,
      place: r.location || [r.district, r.province].filter(Boolean).join(' ') || '', country: r.country || null, t,
      url: 'https://deprem.afad.gov.tr/event-detail/' + encodeURIComponent(r.eventID) });
  }
  return out;
}

function normMirror(rows, src) {
  const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const c = r.geojson?.coordinates || [];
    const lon = num(c[0]), lat = num(c[1]);
    const t = Date.parse(String(r.date_time || '').replace(' ', 'T') + '+03:00'); // mirror date_time is Europe/Istanbul
    if (lat == null || lon == null || !Number.isFinite(t)) continue;
    out.push({ src, srcId: String(r.earthquake_id), lat, lon, depth: num(r.depth), mag: num(r.mag), magType: null,
      place: r.title || '', country: null, t, url: src === 'KANDILLI' ? 'http://www.koeri.boun.edu.tr/scripts/lst0.asp' : 'https://deprem.afad.gov.tr/last-earthquakes.html' });
  }
  return out;
}

function normEmsc(fc) {
  const out = [];
  for (const f of fc?.features || []) {
    const p = f.properties || {};
    const lat = num(p.lat), lon = num(p.lon);
    const t = Date.parse(p.time);
    if (lat == null || lon == null || !Number.isFinite(t)) continue;
    out.push({ src: 'EMSC', srcId: String(f.id || p.unid), lat, lon, depth: num(p.depth), mag: num(p.mag), magType: p.magtype ? String(p.magtype).toUpperCase() : null,
      place: p.flynn_region || '', country: null, t, auth: p.auth || null, evtype: p.evtype || null,
      url: 'https://www.seismicportal.eu/eventdetails.html?unid=' + encodeURIComponent(f.id || p.unid) });
  }
  return out;
}

async function pagedMirror(base, timeoutMs, maxPages = 6) {
  const all = [];
  const seen = new Set();
  for (let page = 0; page < maxPages; page++) {
    const { data } = await timedFetch(`${base}?skip=${page * 100}&limit=100`, timeoutMs);
    const rows = data?.result || [];
    let added = 0;
    for (const r of rows) { if (!seen.has(r.earthquake_id)) { seen.add(r.earthquake_id); all.push(r); added++; } }
    if (rows.length < 100 || added === 0) break;
  }
  return all;
}

/**
 * Fetch AFAD + Kandilli + EMSC in parallel and merge/deduplicate.
 * opts: { days=3, timeoutMs=12000, afadMirror=false (use CORS mirror instead of official AFAD), corsProxy='' }
 */
export async function buildQuakes(opts = {}) {
  const days = Math.min(7, Math.max(1, Number(opts.days) || 3));
  const timeoutMs = opts.timeoutMs || 12000;
  const end = new Date(Date.now() + 3600e3);
  const start = new Date(Date.now() - days * 86400e3);
  const px = opts.corsProxy || '';

  const afadOfficial = async () => {
    const url = `${px}https://deprem.afad.gov.tr/apiv2/event/filter?start=${isoUtc(start)}&end=${isoUtc(end)}&orderby=timedesc&limit=5000`;
    const { data, ms } = await timedFetch(url, timeoutMs);
    return { rows: normAfadOfficial(data), ms, via: 'AFAD apiv2 (resmî)' };
  };
  const afadMirror = async () => {
    const rows = await pagedMirror('https://api.orhanaydogdu.com.tr/deprem/afad/live', timeoutMs);
    return { rows: normMirror(rows, 'AFAD'), ms: null, via: 'AFAD (orhanaydogdu aynası)' };
  };

  const tasks = {
    afad: opts.afadMirror
      ? async () => { try { return await afadMirror(); } catch (e) { return afadOfficial(); } }
      : async () => { try { return await afadOfficial(); } catch (e) { const m = await afadMirror(); m.via += ' · resmî AFAD hatası: ' + e.message; return m; } },
    kandilli: async () => {
      const rows = await pagedMirror('https://api.orhanaydogdu.com.tr/deprem/kandilli/live', timeoutMs);
      return { rows: normMirror(rows, 'KANDILLI'), via: 'Kandilli KRDAE (orhanaydogdu aynası)' };
    },
    emsc: async () => {
      const url = `https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=20000&orderby=time&start=${isoUtc(start)}`;
      const { data } = await timedFetch(url, timeoutMs);
      return { rows: normEmsc(data), via: 'EMSC SeismicPortal FDSN' };
    },
  };

  const names = Object.keys(tasks);
  const settled = await Promise.allSettled(names.map((n) => tasks[n]()));
  const sources = {};
  const all = [];
  settled.forEach((s, i) => {
    const n = names[i];
    if (s.status === 'fulfilled') {
      sources[n] = { ok: true, count: s.value.rows.length, via: s.value.via };
      all.push(...s.value.rows);
    } else {
      sources[n] = { ok: false, count: 0, error: String(s.reason?.message || s.reason) };
    }
  });
  if (!settled.some((s) => s.status === 'fulfilled')) {
    const err = new Error('Tüm deprem kaynakları başarısız');
    err.sources = sources;
    throw err;
  }

  const merged = dedupeQuakes(all);
  merged.sort((a, b) => b.timeMs - a.timeMs);
  const tr = merged.filter((e) => e.turkey);
  return {
    type: 'quakes',
    generatedAt: new Date().toISOString(),
    windowDays: days,
    dedup: { input: all.length, output: merged.length, merged: all.length - merged.length, multiSource: merged.filter((e) => e.sources.length > 1).length,
      rule: `|Δt| ≤ ${DEDUP.maxDtSec}s ve mesafe ≤ ${DEDUP.maxKm} km (farklı kaynaklar)` },
    counts: { total: merged.length, turkey: tr.length, turkeyMag3Plus: tr.filter((e) => (e.mag ?? 0) >= 3).length, mag4Plus: merged.filter((e) => (e.mag ?? 0) >= 4).length },
    sources,
    events: merged,
  };
}

const PRIORITY_TR = { AFAD: 0, KANDILLI: 1, EMSC: 2 };
const PRIORITY_GLOBAL = { EMSC: 0, AFAD: 1, KANDILLI: 2 };

export function dedupeQuakes(records) {
  const sorted = [...records].sort((a, b) => a.t - b.t);
  const clusters = [];
  const dtMs = DEDUP.maxDtSec * 1000;
  for (const r of sorted) {
    let best = null, bestScore = Infinity;
    // clusters are created in time order; only recent ones can match
    for (let i = clusters.length - 1; i >= 0; i--) {
      const c = clusters[i];
      if (r.t - c.tMax > dtMs) break;
      if (c.srcs.has(r.src)) continue; // never merge two events reported by the same agency
      for (const m of c.members) {
        const dt = Math.abs(r.t - m.t);
        if (dt > dtMs) continue;
        const km = haversineKm(r.lat, r.lon, m.lat, m.lon);
        if (km > DEDUP.maxKm) continue;
        const score = km / DEDUP.maxKm + dt / dtMs;
        if (score < bestScore) { bestScore = score; best = c; }
      }
    }
    if (best) {
      best.members.push(r); best.srcs.add(r.src); best.tMax = Math.max(best.tMax, r.t);
    } else {
      clusters.push({ members: [r], srcs: new Set([r.src]), tMax: r.t });
    }
  }

  return clusters.map((c) => {
    const turkey = c.members.some((m) => inBBox(m.lat, m.lon, TR_BBOX));
    const prio = turkey ? PRIORITY_TR : PRIORITY_GLOBAL;
    const p = [...c.members].sort((a, b) => prio[a.src] - prio[b.src])[0];
    const srcs = [...c.srcs].sort((a, b) => prio[a] - prio[b]);
    const ids = {};
    for (const m of c.members) ids[m.src] = m.srcId;
    const reports = c.members.map((m) => ({ src: m.src, id: m.srcId, mag: m.mag, magType: m.magType, depth: m.depth, lat: round(m.lat, 4), lon: round(m.lon, 4),
      time: new Date(m.t).toISOString(), place: m.place, ...(m.auth ? { auth: m.auth } : {}) }));
    const reliability = srcs.length >= 2 ? 'DOĞRULANDI' : (p.src === 'EMSC' ? 'AÇIK VERİ' : 'CANLI');
    return {
      id: `${p.src.toLowerCase()}-${p.srcId}`,
      mag: p.mag, magType: p.magType, depth: p.depth,
      lat: round(p.lat, 4), lon: round(p.lon, 4),
      place: p.place, country: p.country,
      time: new Date(p.t).toISOString(), timeMs: p.t, timeTR: toTurkeyTime(p.t),
      source: p.src, sources: srcs, sourceIds: ids,
      reliability, turkey, url: p.url, reports,
    };
  });
}

// ───────────────────────────── GDACS ─────────────────────────────

export const GDACS_TYPES = { EQ: 'Deprem', TC: 'Tropikal Siklon', FL: 'Sel', VO: 'Volkan', DR: 'Kuraklık', WF: 'Orman Yangını', TS: 'Tsunami' };

function gdacsDate(v) {
  if (!v) return null;
  const s = String(v).trim();
  let t = Date.parse(s);
  if (!/Z|[+-]\d\d:?\d\d$/.test(s) && /^\d{4}-\d\d-\d\dT/.test(s)) t = Date.parse(s + 'Z'); // GDACS API dates are UTC without zone
  return Number.isFinite(t) ? t : null;
}

function normGdacsFeature(f, via) {
  const p = f.properties || {};
  const c = f.geometry?.coordinates || [];
  const lon = num(c[0]), lat = num(c[1]);
  if (lat == null || lon == null) return null;
  const type = String(p.eventtype || '').toUpperCase();
  const from = gdacsDate(p.fromdate), to = gdacsDate(p.todate), mod = gdacsDate(p.datemodified);
  const report = p.url?.report || `https://www.gdacs.org/report.aspx?eventtype=${type}&eventid=${p.eventid}`;
  return {
    id: `${type}${p.eventid}`, eventType: type, eventTypeTR: GDACS_TYPES[type] || type, eventId: p.eventid, episodeId: p.episodeid ?? null,
    name: (p.eventname || '').trim() || null,
    title: p.name || p.description || `${GDACS_TYPES[type] || type}`,
    description: p.htmldescription || p.description || '',
    alertLevel: p.alertlevel || 'Green', alertScore: num(p.alertscore),
    episodeAlertLevel: p.episodealertlevel || null,
    country: p.country || (p.affectedcountries || []).map((x) => x.countryname).filter(Boolean).join(', ') || null,
    iso3: p.iso3 || null,
    severity: p.severitydata?.severitytext || null, severityValue: num(p.severitydata?.severity), severityUnit: p.severitydata?.severityunit || null,
    lat: round(lat, 4), lon: round(lon, 4),
    fromDate: from ? new Date(from).toISOString() : null, toDate: to ? new Date(to).toISOString() : null,
    modified: mod ? new Date(mod).toISOString() : null,
    timeTR: toTurkeyTime(from ?? mod),
    isCurrent: String(p.iscurrent) === 'true',
    glide: p.glide || null, source: p.source || null,
    url: report.replace(/^http:/, 'https:'), icon: p.icon || null,
    feeds: [via],
  };
}

function decodeXml(s) {
  return String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
}

function normGdacsRss(xml) {
  const out = [];
  const items = String(xml || '').split('<item>').slice(1);
  for (const raw of items) {
    const it = raw.split('</item>')[0];
    const g = (tag) => { const m = it.match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>')); return m ? decodeXml(m[1]) : ''; };
    const attr = (tag, a) => { const m = it.match(new RegExp('<' + tag + '\\s[^>]*\\b' + a + '="([^"]*)"')); return m ? decodeXml(m[1]) : ''; };
    const type = g('gdacs:eventtype').toUpperCase();
    const eventId = g('gdacs:eventid');
    const lat = num(g('geo:lat')), lon = num(g('geo:long'));
    if (!type || !eventId || lat == null || lon == null) continue;
    const from = gdacsDate(g('gdacs:fromdate')), to = gdacsDate(g('gdacs:todate')), mod = gdacsDate(g('gdacs:datemodified'));
    out.push({
      id: `${type}${eventId}`, eventType: type, eventTypeTR: GDACS_TYPES[type] || type, eventId: num(eventId) ?? eventId, episodeId: num(g('gdacs:episodeid')),
      name: g('gdacs:eventname') || null, title: g('title'), description: g('description'),
      alertLevel: g('gdacs:alertlevel') || 'Green', alertScore: num(g('gdacs:alertscore')), episodeAlertLevel: g('gdacs:episodealertlevel') || null,
      country: g('gdacs:country') || null, iso3: g('gdacs:iso3') || null,
      severity: g('gdacs:severity') || null, severityValue: num(attr('gdacs:severity', 'value')), severityUnit: attr('gdacs:severity', 'unit') || null,
      lat: round(lat, 4), lon: round(lon, 4),
      fromDate: from ? new Date(from).toISOString() : null, toDate: to ? new Date(to).toISOString() : null, modified: mod ? new Date(mod).toISOString() : null,
      timeTR: toTurkeyTime(from ?? mod),
      isCurrent: g('gdacs:iscurrent') === 'true',
      glide: g('gdacs:glide') || null, source: 'GDACS',
      url: (g('link') || `https://www.gdacs.org/report.aspx?eventtype=${type}&eventid=${eventId}`).replace(/^http:/, 'https:'),
      icon: g('gdacs:icon') || null, feeds: ['rss'],
      modifiedMs: mod,
    });
  }
  return out;
}

const ALERT_RANK = { Red: 3, Orange: 2, Green: 1 };

export async function buildGdacs(opts = {}) {
  // RSS sends no CORS header: static builds pass the app's public CORS proxy via opts.corsProxy.
  const timeoutMs = opts.timeoutMs || 15000;
  const tasks = {
    events4app: async () => normList((await timedFetch('https://www.gdacs.org/gdacsapi/api/events/geteventlist/events4app', timeoutMs)).data, 'events4app'),
    rss: async () => normGdacsRss((await timedFetch((opts.corsProxy || '') + 'https://www.gdacs.org/xml/rss.xml', timeoutMs, 'text')).data),
    volcano: async () => normList((await timedFetch('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=VO&alertlevel=Green;Orange;Red', timeoutMs)).data, 'search-vo'),
  };
  const names = Object.keys(tasks);
  const settled = await Promise.allSettled(names.map((n) => tasks[n]()));
  const sources = {};
  const lists = {};
  settled.forEach((s, i) => {
    const n = names[i];
    if (s.status === 'fulfilled') { sources[n] = { ok: true, count: s.value.length }; lists[n] = s.value; }
    else { sources[n] = { ok: false, count: 0, error: String(s.reason?.message || s.reason) }; lists[n] = []; }
  });
  if (!settled.some((s) => s.status === 'fulfilled')) { const err = new Error('GDACS kaynakları başarısız'); err.sources = sources; throw err; }

  const now = Date.now();
  const map = new Map();
  const put = (e) => {
    const prev = map.get(e.id);
    if (!prev) { map.set(e.id, e); return; }
    const feeds = [...new Set([...prev.feeds, ...e.feeds])];
    // prefer the richer API record, but keep the highest alert level seen
    const base = prev.feeds.includes('rss') && !e.feeds.includes('rss') ? e : prev;
    const other = base === prev ? e : prev;
    const alertLevel = (ALERT_RANK[other.alertLevel] || 0) > (ALERT_RANK[base.alertLevel] || 0) ? other.alertLevel : base.alertLevel;
    map.set(e.id, { ...base, alertLevel, feeds, isCurrent: prev.isCurrent || e.isCurrent });
  };
  for (const e of lists.events4app) put(e);
  for (const e of lists.rss) {
    const mod = e.modified ? Date.parse(e.modified) : 0;
    if (e.isCurrent || now - mod <= 7 * 86400e3) put(e); // current alerts + recently updated (e.g. droughts)
  }
  for (const e of lists.volcano) {
    const to = e.toDate ? Date.parse(e.toDate) : (e.modified ? Date.parse(e.modified) : 0);
    if (e.isCurrent || now - to <= 30 * 86400e3) put({ ...e, recentVolcano: !e.isCurrent });
  }

  const events = [...map.values()].sort((a, b) => (ALERT_RANK[b.alertLevel] || 0) - (ALERT_RANK[a.alertLevel] || 0)
    || Date.parse(b.modified || b.fromDate || 0) - Date.parse(a.modified || a.fromDate || 0));
  const byType = {}, byAlert = { Red: 0, Orange: 0, Green: 0 };
  for (const e of events) { byType[e.eventType] = (byType[e.eventType] || 0) + 1; byAlert[e.alertLevel] = (byAlert[e.alertLevel] || 0) + 1; }
  return { type: 'gdacs', generatedAt: new Date().toISOString(), count: events.length, byType, byAlert, sources, events };
}

function normList(fc, via) {
  const out = [];
  for (const f of fc?.features || []) { const e = normGdacsFeature(f, via); if (e) out.push(e); }
  return out;
}


// ───────────────────────────── NASA FIRMS (VIIRS 375m → MODIS fallback) ─────────────────────────────

export const FIRMS_URL = 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/csv/MODIS_C6_1_Global_24h.csv';
export const FIRMS_VIIRS_URL = 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_Global_24h.csv';

// Preference order. Suomi NPP VIIRS C2 is the requested primary; when its public 24h file is empty (header only,
// as observed since 12 Nov 2026) the other VIIRS 375m sensors (NOAA-20, NOAA-21) are tried before dropping to MODIS 1 km.
export const FIRMS_SOURCES = [
  { id: 'viirs-snpp', sensor: 'VIIRS', satellite: 'Suomi NPP', resolution: '375m', label: 'NASA FIRMS · VIIRS 375m (Suomi NPP C2) Global 24h', url: FIRMS_VIIRS_URL },
  { id: 'viirs-noaa20', sensor: 'VIIRS', satellite: 'NOAA-20', resolution: '375m', label: 'NASA FIRMS · VIIRS 375m (NOAA-20 C2) Global 24h', url: 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-20-viirs-c2/csv/J1_VIIRS_C2_Global_24h.csv' },
  { id: 'viirs-noaa21', sensor: 'VIIRS', satellite: 'NOAA-21', resolution: '375m', label: 'NASA FIRMS · VIIRS 375m (NOAA-21 C2) Global 24h', url: 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-21-viirs-c2/csv/J2_VIIRS_C2_Global_24h.csv' },
  { id: 'modis', sensor: 'MODIS', satellite: 'Terra/Aqua', resolution: '1km', label: 'NASA FIRMS · MODIS C6.1 Global 24h (NRT)', url: FIRMS_URL },
];

const VIIRS_CONF = { l: 20, low: 20, n: 60, nominal: 60, h: 90, high: 90 };
const VIIRS_CONF_LABEL = { 20: 'düşük (low)', 60: 'nominal', 90: 'yüksek (high)' };

/** Parse FIRMS CSV (MODIS numeric confidence 0–100 or VIIRS l/n/h · low/nominal/high). */
export function parseFirmsCsv(csv) {
  const lines = String(csv || '').trim().split(/\r?\n/);
  const head = (lines.shift() || '').split(',').map((s) => s.trim());
  const ix = Object.fromEntries(head.map((h, i) => [h, i]));
  if (ix.latitude == null || ix.longitude == null) throw new Error('FIRMS CSV başlığı beklenmedik');
  const rows = [];
  for (const line of lines) {
    if (!line) continue;
    const c = line.split(',');
    const lat = num(c[ix.latitude]), lon = num(c[ix.longitude]);
    if (lat == null || lon == null) continue;
    const d = c[ix.acq_date] || '', hm = String(c[ix.acq_time] || '').padStart(4, '0');
    const t = Date.parse(`${d}T${hm.slice(0, 2)}:${hm.slice(2, 4)}:00Z`);
    const confRaw = String(c[ix.confidence] ?? '').trim().toLowerCase();
    const conf = /^\d+$/.test(confRaw) ? Number(confRaw) : (VIIRS_CONF[confRaw] ?? null);
    const bright = ix.brightness != null ? num(c[ix.brightness]) : (ix.bright_ti4 != null ? num(c[ix.bright_ti4]) : null);
    rows.push({ lat, lon, brightness: bright, frp: num(c[ix.frp]) ?? 0, confidence: conf,
      confidenceLabel: /^\d+$/.test(confRaw) ? null : (VIIRS_CONF_LABEL[conf] || confRaw || null),
      satellite: c[ix.satellite] || null, daynight: c[ix.daynight] || null, t: Number.isFinite(t) ? t : null });
  }
  return rows;
}

/** Filter parsed FIRMS rows: all Türkiye+region points + top global by FRP/confidence, capped at limit. */
export function filterFirmsRows(rows, limit = 1000) {
  const region = [], global = [];
  let highConf = 0, maxFrp = 0, latest = 0;
  for (const r of rows) {
    if ((r.confidence ?? 0) >= 80) highConf++;
    if (r.frp > maxFrp) maxFrp = r.frp;
    if (r.t && r.t > latest) latest = r.t;
    r.region = inBBox(r.lat, r.lon, TR_REGION_BBOX);
    if (r.region) region.push(r);
    else if ((r.confidence ?? 0) >= 30) global.push(r); // drop low-confidence global noise
  }
  global.sort((a, b) => (b.frp * (0.5 + (b.confidence ?? 50) / 200)) - (a.frp * (0.5 + (a.confidence ?? 50) / 200)));
  const keepGlobal = global.slice(0, Math.max(0, limit - region.length));
  const kept = [...region, ...keepGlobal];
  const turkey = region.filter((r) => inBBox(r.lat, r.lon, TR_BBOX)).length;
  const dates = {};
  for (const r of rows) { if (r.t) { const d = new Date(r.t).toISOString().slice(0, 10); dates[d] = (dates[d] || 0) + 1; } }
  return {
    kept,
    stats: {
      totalGlobal: rows.length, returned: kept.length, region: region.length, turkey, globalTop: keepGlobal.length,
      globalCandidates: global.length, highConfidence: highConf, maxFrp: round(maxFrp, 1), limit,
      latestAcquisition: latest ? new Date(latest).toISOString() : null, latestAcquisitionTR: latest ? toTurkeyTime(latest) : null,
      acquisitionDates: dates,
    },
  };
}

export function firmsPayload(rows, src, limit, t0, attempts) {
  const { kept, stats } = filterFirmsRows(rows, limit);
  return {
    type: 'firms',
    generatedAt: new Date().toISOString(),
    source: src.label,
    sensor: src.sensor, satellite: src.satellite, resolution: src.resolution, sensorId: src.id,
    sourceUrl: src.url,
    attempts,
    latencyMs: Date.now() - t0,
    stats,
    // compact rows: [lat, lon, frp, confidence, brightness, acqEpochSec, daynight(D/N), region(1/0)]
    fields: ['lat', 'lon', 'frp', 'confidence', 'brightness', 'acq', 'daynight', 'region'],
    points: kept.map((r) => [round(r.lat, 3), round(r.lon, 3), round(r.frp, 1), r.confidence, round(r.brightness, 1), r.t ? Math.round(r.t / 1000) : null, r.daynight, r.region ? 1 : 0]),
  };
}

/**
 * VIIRS 375m first (Suomi NPP → NOAA-20 → NOAA-21), MODIS C6.1 fallback.
 * A source counts as unavailable when the request fails or the CSV has no detection rows.
 */
export async function buildFirms(opts = {}) {
  const timeoutMs = opts.timeoutMs || 40000;
  const limit = Math.min(3000, Math.max(100, Number(opts.limit) || (opts.lowPower ? 600 : 1000)));
  const px = opts.corsProxy || '';
  const t0 = Date.now();
  const attempts = [];
  for (const src of FIRMS_SOURCES) {
    try {
      const { data } = await timedFetch(px + src.url, timeoutMs, 'text');
      const rows = parseFirmsCsv(data);
      if (!rows.length) { attempts.push({ id: src.id, ok: false, error: 'boş dosya (0 tespit satırı)' }); continue; }
      attempts.push({ id: src.id, ok: true, rows: rows.length });
      return firmsPayload(rows, src, limit, t0, attempts);
    } catch (e) {
      attempts.push({ id: src.id, ok: false, error: String(e?.message || e) });
    }
  }
  const err = new Error('NASA FIRMS kaynakları başarısız');
  err.sources = Object.fromEntries(attempts.map((a) => [a.id, a]));
  throw err;
}

// ───────────────────────────── NOAA Tsunami + Active Volcanoes ─────────────────────────────

export const TSUNAMI_FEEDS = [
  { id: 'ntwc', center: 'NTWC', name: 'NOAA National Tsunami Warning Center (Palmer, AK)', url: 'https://www.tsunami.gov/events/xml/PAAQAtom.xml' },
  { id: 'ptwc', center: 'PTWC', name: 'NOAA Pacific Tsunami Warning Center (Honolulu, HI)', url: 'https://www.tsunami.gov/events/xml/PHEBAtom.xml' },
];
export const GVP_WEEKLY_URL = 'https://volcano.si.edu/news/WeeklyVolcanoRSS.xml';
export const USGS_VOLCANO_URL = 'https://volcanoes.usgs.gov/vsc/api/volcanoApi/vhpstatus';

const TSUNAMI_CAT_TR = { Warning: 'Tsunami Uyarısı', Advisory: 'Tsunami Tavsiyesi', Watch: 'Tsunami Gözetimi', Information: 'Bilgi Notu', Cancellation: 'İptal' };

function stripHtml(s) {
  return decodeXml(String(s || '').replace(/<br\s*\/?>/gi, ' · ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}
function xmlTag(block, tag) {
  const m = String(block).match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>'));
  return m ? m[1] : '';
}

export function parseTsunamiAtom(xml, feed) {
  const out = [];
  const feedTitle = decodeXml(xmlTag(String(xml).split('<entry>')[0], 'title')).replace(/\s+/g, ' ');
  const entries = String(xml || '').split('<entry>').slice(1);
  for (const raw of entries) {
    const e = raw.split('</entry>')[0];
    const lat = num(decodeXml(xmlTag(e, 'geo:lat'))), lon = num(decodeXml(xmlTag(e, 'geo:long')));
    if (lat == null || lon == null) continue;
    const summaryRaw = xmlTag(e, 'summary');
    const summary = stripHtml(decodeXml(summaryRaw).replace(/<!\[CDATA\[|\]\]>/g, ''));
    const field = (label) => { const m = summary.match(new RegExp(label + ':\\s*([^·]+?)(?:\\s*·|$)')); return m ? m[1].trim() : null; };
    const category = field('Category') || (feedTitle.match(/warning/i) ? 'Warning' : feedTitle.match(/advisory/i) ? 'Advisory' : feedTitle.match(/watch/i) ? 'Watch' : feedTitle.match(/cancellation/i) ? 'Cancellation' : 'Information');
    const updated = Date.parse(decodeXml(xmlTag(e, 'updated')));
    const links = [...e.matchAll(/<link\s[^>]*href="([^"]+)"[^>]*>/g)].map((m) => decodeXml(m[1]).trim());
    const bulletin = links.find((h) => /\.txt$/i.test(h)) || links.find((h) => /CAP\.xml$/i.test(h)) || 'https://www.tsunami.gov/';
    const note = (() => { const m = summary.match(/Note:\s*([^·]*(?:·(?!\s*Definition)[^·]*)*)/); return m ? m[1].trim() : null; })();
    const id = decodeXml(xmlTag(e, 'id')) || `${feed.center}-${updated}`;
    out.push({
      id: `tsunami-${feed.center.toLowerCase()}-${id.replace(/^urn:uuid:/, '')}`,
      kind: 'tsunami', center: feed.center, centerName: feed.name,
      title: decodeXml(xmlTag(e, 'title')).replace(/\s+/g, ' '),
      feedTitle,
      category, categoryTR: TSUNAMI_CAT_TR[category] || category,
      active: /^(Warning|Advisory|Watch)$/i.test(category),
      magnitude: field('Preliminary Magnitude'),
      note,
      lat: round(lat, 4), lon: round(lon, 4),
      time: Number.isFinite(updated) ? new Date(updated).toISOString() : null,
      timeMs: Number.isFinite(updated) ? updated : null,
      timeTR: Number.isFinite(updated) ? toTurkeyTime(updated) : null,
      url: bulletin, source: `NOAA ${feed.center}`,
    });
  }
  return out;
}

export function parseGvpWeekly(xml) {
  const out = [];
  for (const raw of String(xml || '').split('<item>').slice(1)) {
    const it = raw.split('</item>')[0];
    const title = decodeXml(xmlTag(it, 'title'));
    const pt = decodeXml(xmlTag(it, 'georss:point')).split(/\s+/).map(Number);
    const lat = num(pt[0]), lon = num(pt[1]);
    if (lat == null || lon == null) continue;
    const guid = decodeXml(xmlTag(it, 'guid'));
    const vnum = (guid.match(/vn_(\d+)/) || [])[1] || null;
    const m = title.match(/^(.+?)\s*\((.+?)\)\s*-\s*Report for\s*(.+?)\s+-\s+(.+)$/);
    const pub = Date.parse(decodeXml(xmlTag(it, 'pubDate')));
    const desc = stripHtml(decodeXml(xmlTag(it, 'description')));
    out.push({
      vnum, name: m ? m[1] : title, country: m ? m[2] : null, period: m ? m[3] : null, activity: m ? m[4] : null,
      title, description: desc, lat: round(lat, 4), lon: round(lon, 4),
      timeMs: Number.isFinite(pub) ? pub : null,
      url: vnum ? `https://volcano.si.edu/volcano.cfm?vn=${vnum}` : 'https://volcano.si.edu/reports_weekly.cfm',
    });
  }
  return out;
}

const USGS_ELEVATED = new Set(['ADVISORY', 'WATCH', 'WARNING']);
const USGS_ALERT_TR = { NORMAL: 'Normal', ADVISORY: 'Tavsiye', WATCH: 'Gözetim', WARNING: 'Uyarı', UNASSIGNED: 'Atanmamış' };

export function parseUsgsVolcanoes(json) {
  const arr = typeof json === 'string' ? JSON.parse(json) : json;
  const out = [];
  for (const v of Array.isArray(arr) ? arr : []) {
    const lat = num(v.lat), lon = num(v.long);
    if (lat == null || lon == null) continue;
    const alert = String(v.alertLevel || 'UNASSIGNED').toUpperCase();
    const color = String(v.colorCode || 'UNASSIGNED').toUpperCase();
    const t = v.alertDate ? Date.parse(String(v.alertDate).replace(' ', 'T') + 'Z') : NaN; // USGS VHP dates are UTC
    out.push({
      vnum: v.vnum ? String(v.vnum) : null, name: v.vName, region: v.region || null, obs: v.obs || null,
      alertLevel: alert, alertLevelTR: USGS_ALERT_TR[alert] || alert, colorCode: color,
      elevated: USGS_ELEVATED.has(alert) || ['YELLOW', 'ORANGE', 'RED'].includes(color),
      synopsis: v.noticeSynopsis || null, threat: v.nvewsThreat || null,
      lat: round(lat, 4), lon: round(lon, 4), timeMs: Number.isFinite(t) ? t : null,
      url: v.vUrl || (v.vnum ? `https://volcano.si.edu/volcano.cfm?vn=${v.vnum}` : null),
    });
  }
  return out;
}

/**
 * NOAA tsunami bulletins (NTWC + PTWC) + active volcanoes (GVP weekly activity ∪ USGS elevated alert levels).
 * opts: { timeoutMs, corsProxy } — NOAA/GVP feeds send no CORS header, so static builds pass ctx.CORS_PROXY.
 */
export async function buildTsunamiVolcano(opts = {}) {
  const timeoutMs = opts.timeoutMs || 15000;
  const px = opts.corsProxy || '';
  const tasks = {};
  for (const f of TSUNAMI_FEEDS) tasks[f.id] = async () => parseTsunamiAtom((await timedFetch(px + f.url, timeoutMs, 'text')).data, f);
  tasks.gvp = async () => parseGvpWeekly((await timedFetch(px + GVP_WEEKLY_URL, timeoutMs, 'text')).data);
  tasks.usgs = async () => parseUsgsVolcanoes((await timedFetch(USGS_VOLCANO_URL, timeoutMs, 'text')).data);

  const names = Object.keys(tasks);
  const settled = await Promise.allSettled(names.map((n) => tasks[n]()));
  const sources = {}, lists = {};
  settled.forEach((s, i) => {
    const n = names[i];
    if (s.status === 'fulfilled') { sources[n] = { ok: true, count: s.value.length }; lists[n] = s.value; }
    else { sources[n] = { ok: false, count: 0, error: String(s.reason?.message || s.reason) }; lists[n] = []; }
  });
  if (!settled.some((s) => s.status === 'fulfilled')) { const err = new Error('Tsunami/volkan kaynakları başarısız'); err.sources = sources; throw err; }

  const tsunamis = [...(lists.ntwc || []), ...(lists.ptwc || [])].sort((a, b) => (b.timeMs || 0) - (a.timeMs || 0));

  const volc = new Map();
  for (const g of lists.gvp || []) {
    const key = g.vnum || `gvp-${g.name}`;
    volc.set(key, {
      id: `volcano-${key}`, kind: 'volcano', vnum: g.vnum, name: g.name, country: g.country,
      activity: g.activity, period: g.period, description: g.description,
      lat: g.lat, lon: g.lon, timeMs: g.timeMs, time: g.timeMs ? new Date(g.timeMs).toISOString() : null, timeTR: g.timeMs ? toTurkeyTime(g.timeMs) : null,
      url: g.url, gvpWeekly: true, sources: ['GVP'],
    });
  }
  for (const u of lists.usgs || []) {
    const key = u.vnum || `usgs-${u.name}`;
    const prev = volc.get(key);
    if (prev) {
      Object.assign(prev, { alertLevel: u.alertLevel, alertLevelTR: u.alertLevelTR, colorCode: u.colorCode, synopsis: u.synopsis, region: u.region, threat: u.threat, usgsUrl: u.url, elevated: u.elevated });
      prev.sources.push('USGS');
      if (u.timeMs && (!prev.timeMs || u.timeMs > prev.timeMs)) { prev.usgsTimeMs = u.timeMs; }
    } else if (u.elevated) {
      volc.set(key, {
        id: `volcano-${key}`, kind: 'volcano', vnum: u.vnum, name: u.name, country: u.region, region: u.region,
        activity: `USGS ${u.alertLevel}/${u.colorCode}`, description: u.synopsis,
        alertLevel: u.alertLevel, alertLevelTR: u.alertLevelTR, colorCode: u.colorCode, synopsis: u.synopsis, threat: u.threat, elevated: true,
        lat: u.lat, lon: u.lon, timeMs: u.timeMs, time: u.timeMs ? new Date(u.timeMs).toISOString() : null, timeTR: u.timeMs ? toTurkeyTime(u.timeMs) : null,
        url: u.url, usgsUrl: u.url, gvpWeekly: false, sources: ['USGS'],
      });
    }
  }
  const volcanoes = [...volc.values()].sort((a, b) => (b.timeMs || 0) - (a.timeMs || 0));
  const events = [...tsunamis, ...volcanoes];
  return {
    type: 'tsunami',
    generatedAt: new Date().toISOString(),
    counts: {
      total: events.length, tsunamiBulletins: tsunamis.length, activeTsunamiWarnings: tsunamis.filter((t) => t.active).length,
      volcanoes: volcanoes.length, gvpWeekly: volcanoes.filter((v) => v.gvpWeekly).length,
      usgsElevated: volcanoes.filter((v) => v.elevated).length,
    },
    sources,
    events,
  };
}

// ───────────────────────────── Open-Meteo Air Quality ─────────────────────────────

export const AQ_CITIES = [
  // Türkiye (20+)
  { name: 'İstanbul', country: 'TR', lat: 41.0082, lon: 28.9784 }, { name: 'Ankara', country: 'TR', lat: 39.9334, lon: 32.8597 },
  { name: 'İzmir', country: 'TR', lat: 38.4237, lon: 27.1428 }, { name: 'Bursa', country: 'TR', lat: 40.1885, lon: 29.0610 },
  { name: 'Antalya', country: 'TR', lat: 36.8969, lon: 30.7133 }, { name: 'Adana', country: 'TR', lat: 37.0000, lon: 35.3213 },
  { name: 'Gaziantep', country: 'TR', lat: 37.0662, lon: 37.3833 }, { name: 'Konya', country: 'TR', lat: 37.8746, lon: 32.4932 },
  { name: 'Trabzon', country: 'TR', lat: 41.0027, lon: 39.7168 }, { name: 'Erzurum', country: 'TR', lat: 39.9055, lon: 41.2658 },
  { name: 'Diyarbakır', country: 'TR', lat: 37.9144, lon: 40.2306 }, { name: 'Van', country: 'TR', lat: 38.4942, lon: 43.3800 },
  { name: 'Samsun', country: 'TR', lat: 41.2867, lon: 36.3300 }, { name: 'Eskişehir', country: 'TR', lat: 39.7767, lon: 30.5206 },
  { name: 'Kayseri', country: 'TR', lat: 38.7312, lon: 35.4787 }, { name: 'Mersin', country: 'TR', lat: 36.8121, lon: 34.6415 },
  { name: 'Kocaeli', country: 'TR', lat: 40.7654, lon: 29.9408 }, { name: 'Malatya', country: 'TR', lat: 38.3552, lon: 38.3095 },
  { name: 'Şanlıurfa', country: 'TR', lat: 37.1591, lon: 38.7969 }, { name: 'Muğla', country: 'TR', lat: 37.2153, lon: 28.3636 },
  { name: 'Sivas', country: 'TR', lat: 39.7477, lon: 37.0179 }, { name: 'Hatay', country: 'TR', lat: 36.2023, lon: 36.1613 },
  { name: 'Çanakkale', country: 'TR', lat: 40.1553, lon: 26.4142 }, { name: 'Edirne', country: 'TR', lat: 41.6771, lon: 26.5557 },
  // Küresel
  { name: 'Londra', country: 'GB', lat: 51.5074, lon: -0.1278 }, { name: 'Paris', country: 'FR', lat: 48.8566, lon: 2.3522 },
  { name: 'Berlin', country: 'DE', lat: 52.5200, lon: 13.4050 }, { name: 'Madrid', country: 'ES', lat: 40.4168, lon: -3.7038 },
  { name: 'Roma', country: 'IT', lat: 41.9028, lon: 12.4964 }, { name: 'Atina', country: 'GR', lat: 37.9838, lon: 23.7275 },
  { name: 'Moskova', country: 'RU', lat: 55.7558, lon: 37.6173 }, { name: 'Kahire', country: 'EG', lat: 30.0444, lon: 31.2357 },
  { name: 'Tahran', country: 'IR', lat: 35.6892, lon: 51.3890 }, { name: 'Dubai', country: 'AE', lat: 25.2048, lon: 55.2708 },
  { name: 'Yeni Delhi', country: 'IN', lat: 28.6139, lon: 77.2090 }, { name: 'Pekin', country: 'CN', lat: 39.9042, lon: 116.4074 },
  { name: 'Tokyo', country: 'JP', lat: 35.6762, lon: 139.6503 }, { name: 'Cakarta', country: 'ID', lat: -6.2088, lon: 106.8456 },
  { name: 'New York', country: 'US', lat: 40.7128, lon: -74.0060 }, { name: 'Los Angeles', country: 'US', lat: 34.0522, lon: -118.2437 },
  { name: 'Mexico City', country: 'MX', lat: 19.4326, lon: -99.1332 }, { name: 'São Paulo', country: 'BR', lat: -23.5505, lon: -46.6333 },
  { name: 'Lagos', country: 'NG', lat: 6.5244, lon: 3.3792 }, { name: 'Sidney', country: 'AU', lat: -33.8688, lon: 151.2093 },
];

// European AQI bands (EEA): 0–20 Good, 20–40 Fair, 40–60 Moderate, 60–80 Poor, 80–100 Very poor, >100 Extremely poor
export const EAQI_BANDS = [
  { max: 20, key: 'good', tr: 'İyi', color: '#50f0e6' },
  { max: 40, key: 'fair', tr: 'Makul', color: '#50ccaa' },
  { max: 60, key: 'moderate', tr: 'Orta', color: '#f0e641' },
  { max: 80, key: 'poor', tr: 'Kötü', color: '#ff5050' },
  { max: 100, key: 'very-poor', tr: 'Çok Kötü', color: '#960032' },
  { max: Infinity, key: 'extremely-poor', tr: 'Aşırı Kötü', color: '#7d2181' },
];
export function eaqiBand(v) {
  if (v == null || !Number.isFinite(Number(v))) return { key: 'unknown', tr: 'Bilinmiyor', color: '#9e9e9e' };
  return EAQI_BANDS.find((b) => Number(v) <= b.max);
}

export async function buildAirQuality(opts = {}) {
  const timeoutMs = opts.timeoutMs || 20000;
  const cities = AQ_CITIES;
  const url = 'https://air-quality-api.open-meteo.com/v1/air-quality'
    + `?latitude=${cities.map((c) => c.lat).join(',')}&longitude=${cities.map((c) => c.lon).join(',')}`
    + '&current=european_aqi,us_aqi,pm2_5,pm10,dust,nitrogen_dioxide,ozone&timezone=UTC';
  const t0 = Date.now();
  const { data } = await timedFetch(url, timeoutMs);
  const arr = Array.isArray(data) ? data : [data];
  if (arr.length !== cities.length) throw new Error(`Open-Meteo yanıt sayısı uyuşmuyor (${arr.length}/${cities.length})`);
  const out = [];
  arr.forEach((r, i) => {
    const c = cities[i], cur = r?.current || {};
    const t = cur.time ? Date.parse(cur.time + (/Z|[+-]\d\d:?\d\d$/.test(cur.time) ? '' : 'Z')) : NaN;
    const band = eaqiBand(cur.european_aqi);
    out.push({
      id: `aq-${c.country}-${c.name}`, name: c.name, country: c.country, turkey: c.country === 'TR',
      lat: c.lat, lon: c.lon, gridLat: r?.latitude ?? null, gridLon: r?.longitude ?? null,
      europeanAqi: num(cur.european_aqi), usAqi: num(cur.us_aqi),
      pm25: num(cur.pm2_5), pm10: num(cur.pm10), dust: num(cur.dust), no2: num(cur.nitrogen_dioxide), o3: num(cur.ozone),
      band: band.key, bandTR: band.tr, color: band.color,
      time: Number.isFinite(t) ? new Date(t).toISOString() : null, timeTR: Number.isFinite(t) ? toTurkeyTime(t) : null,
    });
  });
  const valid = out.filter((c) => c.europeanAqi != null);
  const byBand = {};
  for (const c of valid) byBand[c.band] = (byBand[c.band] || 0) + 1;
  const worst = [...valid].sort((a, b) => b.europeanAqi - a.europeanAqi)[0] || null;
  return {
    type: 'airquality',
    generatedAt: new Date().toISOString(),
    source: 'Open-Meteo Air Quality API (CAMS global/European atmospheric composition)',
    latencyMs: Date.now() - t0,
    counts: { cities: out.length, withData: valid.length, turkey: out.filter((c) => c.turkey).length },
    byBand,
    worst: worst ? { name: worst.name, europeanAqi: worst.europeanAqi, bandTR: worst.bandTR } : null,
    cities: out,
  };
}
