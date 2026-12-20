// GeoWatch · shared disaster data pipeline (isomorphic: runs in the Vercel/Vite Node handler AND in the browser for the static GitHub Pages build).
// Sources (all verified live, real OSINT only — no mock data):
//   AFAD apiv2 (official, UTC timestamps, no CORS) · Kandilli & AFAD mirrors via api.orhanaydogdu.com.tr (CORS *, TSİ timestamps)
//   EMSC SeismicPortal FDSN (CORS *, UTC) · GDACS events4app + RSS + SEARCH(VO) · NASA FIRMS MODIS C6.1 24h CSV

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

// ───────────────────────────── NASA FIRMS ─────────────────────────────

export const FIRMS_URL = 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/csv/MODIS_C6_1_Global_24h.csv';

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
    const confRaw = c[ix.confidence];
    const conf = /^\d+$/.test(confRaw) ? Number(confRaw) : ({ l: 20, n: 60, h: 90 }[confRaw] ?? null);
    rows.push({ lat, lon, brightness: num(c[ix.brightness]), frp: num(c[ix.frp]) ?? 0, confidence: conf, satellite: c[ix.satellite] || null,
      daynight: c[ix.daynight] || null, t: Number.isFinite(t) ? t : null });
  }
  return rows;
}

export async function buildFirms(opts = {}) {
  const timeoutMs = opts.timeoutMs || 25000;
  const limit = Math.min(3000, Math.max(100, Number(opts.limit) || (opts.lowPower ? 600 : 1000)));
  const url = (opts.corsProxy || '') + FIRMS_URL;
  const t0 = Date.now();
  const { data } = await timedFetch(url, timeoutMs, 'text');
  const rows = parseFirmsCsv(data);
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
  // rank global hotspots by FRP weighted by confidence
  global.sort((a, b) => (b.frp * (0.5 + (b.confidence ?? 50) / 200)) - (a.frp * (0.5 + (a.confidence ?? 50) / 200)));
  const keepGlobal = global.slice(0, Math.max(0, limit - region.length));
  const kept = [...region, ...keepGlobal];
  const turkey = region.filter((r) => inBBox(r.lat, r.lon, TR_BBOX)).length;
  const dates = {};
  for (const r of rows) { if (r.t) { const d = new Date(r.t).toISOString().slice(0, 10); dates[d] = (dates[d] || 0) + 1; } }
  return {
    type: 'firms',
    generatedAt: new Date().toISOString(),
    source: 'NASA FIRMS · MODIS C6.1 Global 24h (NRT)',
    latencyMs: Date.now() - t0,
    stats: {
      totalGlobal: rows.length, returned: kept.length, region: region.length, turkey, globalTop: keepGlobal.length,
      globalCandidates: global.length, highConfidence: highConf, maxFrp: round(maxFrp, 1), limit,
      latestAcquisition: latest ? new Date(latest).toISOString() : null, latestAcquisitionTR: latest ? toTurkeyTime(latest) : null,
      acquisitionDates: dates,
    },
    // compact rows: [lat, lon, frp, confidence, brightness, acqEpochSec, daynight(D/N), region(1/0)]
    fields: ['lat', 'lon', 'frp', 'confidence', 'brightness', 'acq', 'daynight', 'region'],
    points: kept.map((r) => [round(r.lat, 3), round(r.lon, 3), round(r.frp, 1), r.confidence, round(r.brightness, 1), r.t ? Math.round(r.t / 1000) : null, r.daynight, r.region ? 1 : 0]),
  };
}
