import tls from "node:tls";
import { send, fetchWithTimeout } from './_util.js';

// Verified real-world ISO-2 country geographic centroids for IODA outage & C2 fallback mapping.
const CENTROIDS = {
  AF:[33.94,67.71,'Afganistan'], AL:[41.15,20.17,'Arnavutluk'], DZ:[28.03,1.66,'Cezayir'],
  AD:[42.55,1.60,'Andorra'], AO:[-11.20,17.87,'Angola'], AR:[-38.42,-63.62,'Arjantin'],
  AM:[40.07,45.04,'Ermenistan'], AU:[-25.27,133.78,'Avustralya'], AT:[47.52,14.55,'Avusturya'],
  AZ:[40.14,47.58,'Azerbaycan'], BS:[25.03,-77.40,'Bahamalar'], BH:[25.93,50.64,'Bahreyn'],
  BD:[23.68,90.36,'Bangladeş'], BY:[53.71,27.95,'Belarus'], BE:[50.50,4.47,'Belçika'],
  BZ:[17.19,-88.50,'Belize'], BJ:[9.31,2.32,'Benin'], BT:[27.51,90.43,'Bhutan'],
  BO:[-16.29,-63.59,'Bolivya'], BA:[43.92,17.68,'Bosna-Hersek'], BW:[-22.33,24.68,'Botsvana'],
  BR:[-14.24,-51.93,'Brezilya'], BN:[4.54,114.73,'Brunei'], BG:[42.73,25.49,'Bulgaristan'],
  BF:[12.24,-1.56,'Burkina Faso'], BI:[-3.37,29.92,'Burundi'], KH:[12.57,104.99,'Kamboçya'],
  CM:[7.37,12.35,'Kamerun'], CA:[56.13,-106.35,'Kanada'], CF:[6.61,20.94,'Orta Afrika Cumh.'],
  TD:[15.45,18.73,'Çad'], CL:[-35.68,-71.54,'Şili'], CN:[35.86,104.20,'Çin'],
  CO:[4.57,-74.30,'Kolombiya'], CG:[-0.23,15.83,'Kongo'], CD:[-4.04,21.76,'Kongo DC'],
  CR:[9.75,-83.75,'Kosta Rika'], CI:[7.54,-5.55,'Fildişi Sahili'], HR:[45.10,15.20,'Hırvatistan'],
  CU:[21.52,-77.78,'Küba'], CY:[35.13,33.43,'Kıbrıs'], CZ:[49.82,15.47,'Çekya'],
  DK:[56.26,9.50,'Danimarka'], DJ:[11.83,42.59,'Cibuti'], DO:[18.74,-70.16,'Dominik Cumh.'],
  EC:[-1.83,-78.18,'Ekvador'], EG:[26.82,30.80,'Mısır'], SV:[13.79,-88.90,'El Salvador'],
  EE:[58.60,25.01,'Estonya'], ET:[9.15,40.49,'Etiyopya'], FI:[61.92,25.75,'Finlandiya'],
  FR:[46.23,2.21,'Fransa'], GA:[-0.80,11.61,'Gabon'], GM:[13.44,-15.31,'Gambiya'],
  GE:[42.32,43.36,'Gürcistan'], DE:[51.17,10.45,'Almanya'], GH:[7.95,-1.02,'Gana'],
  GR:[39.07,21.82,'Yunanistan'], GT:[15.78,-90.23,'Guatemala'], GN:[9.95,-9.70,'Gine'],
  GY:[4.86,-58.93,'Guyana'], HT:[18.97,-72.29,'Haiti'], HN:[15.20,-86.24,'Honduras'],
  HK:[22.32,114.17,'Hong Kong'], HU:[47.16,19.50,'Macaristan'], IS:[64.96,-19.02,'İzlanda'],
  IN:[20.59,78.96,'Hindistan'], ID:[-0.79,113.92,'Endonezya'], IR:[32.43,53.69,'İran'],
  IQ:[33.22,43.68,'Irak'], IE:[53.41,-8.24,'İrlanda'], IL:[31.05,34.85,'İsrail'],
  IT:[41.87,12.57,'İtalya'], JM:[18.11,-77.30,'Jamaika'], JP:[36.20,138.25,'Japonya'],
  JO:[30.59,36.24,'Ürdün'], KZ:[48.02,66.92,'Kazakistan'], KE:[-0.02,37.91,'Kenya'],
  KP:[40.34,127.51,'Kuzey Kore'], KR:[35.91,127.77,'Güney Kore'], KW:[29.31,47.48,'Kuveyt'],
  KG:[41.20,74.77,'Kırgızistan'], LA:[19.86,102.50,'Laos'], LV:[56.88,24.60,'Letonya'],
  LB:[33.85,35.86,'Lübnan'], LR:[6.43,-9.43,'Liberya'], LY:[26.34,17.23,'Libya'],
  LT:[55.17,23.88,'Litvanya'], LU:[49.82,6.13,'Lüksemburg'], MG:[-18.77,46.87,'Madagaskar'],
  MW:[-13.25,34.30,'Malavi'], MY:[4.21,101.98,'Malezya'], ML:[17.57,-4.00,'Mali'],
  MT:[35.94,14.38,'Malta'], MR:[21.01,-10.94,'Moritanya'], MX:[23.63,-102.55,'Meksika'],
  MD:[47.41,28.37,'Moldova'], MN:[46.86,103.85,'Moğolistan'], ME:[42.71,19.37,'Karadağ'],
  MA:[31.79,-7.09,'Fas'], MZ:[-18.67,35.53,'Mozambik'], MM:[21.91,95.96,'Myanmar'],
  NA:[-22.96,18.49,'Namibya'], NP:[28.39,84.12,'Nepal'], NL:[52.13,5.29,'Hollanda'],
  NZ:[-40.90,174.89,'Yeni Zelanda'], NI:[12.87,-85.21,'Nikaragua'], NE:[17.61,8.08,'Nijer'],
  NG:[9.08,8.68,'Nijerya'], MK:[41.61,21.75,'Kuzey Makedonya'], NO:[60.47,8.47,'Norveç'],
  OM:[21.51,55.92,'Umman'], PK:[30.38,69.35,'Pakistan'], PS:[31.95,35.23,'Filistin'],
  PA:[8.54,-80.78,'Panama'], PG:[-6.31,143.96,'Papua Yeni Gine'], PY:[-23.44,-58.44,'Paraguay'],
  PE:[-9.19,-75.02,'Peru'], PH:[12.88,121.77,'Filipinler'], PL:[51.92,19.15,'Polonya'],
  PT:[39.40,-8.22,'Portekiz'], PR:[18.22,-66.59,'Porto Riko'], QA:[25.35,51.18,'Katar'],
  RO:[45.94,24.97,'Romanya'], RU:[61.52,105.32,'Rusya'], RW:[-1.94,29.87,'Ruanda'],
  SA:[23.89,45.08,'Suudi Arabistan'], SN:[14.50,-14.45,'Senegal'], RS:[44.02,21.01,'Sırbistan'],
  SL:[8.46,-11.78,'Sierra Leone'], SG:[1.35,103.82,'Singapur'], SK:[48.67,19.70,'Slovakya'],
  SI:[46.15,15.00,'Slovenya'], SO:[5.15,46.20,'Somali'], ZA:[-30.56,22.94,'Güney Afrika'],
  SS:[6.88,31.31,'Güney Sudan'], ES:[40.46,-3.75,'İspanya'], LK:[7.87,80.77,'Sri Lanka'],
  SD:[12.86,30.22,'Sudan'], SR:[3.92,-56.03,'Surinam'], SE:[60.13,18.64,'İsveç'],
  CH:[46.82,8.23,'İsviçre'], SY:[34.80,38.99,'Suriye'], TW:[23.70,120.96,'Tayvan'],
  TJ:[38.86,71.28,'Tacikistan'], TZ:[-6.37,34.89,'Tanzanya'], TH:[15.87,100.99,'Tayland'],
  TG:[8.62,0.82,'Togo'], TN:[33.89,9.54,'Tunus'], TR:[38.96,35.24,'Türkiye'],
  TM:[38.97,59.56,'Türkmenistan'], UG:[1.37,32.29,'Uganda'], UA:[48.38,31.17,'Ukrayna'],
  AE:[23.42,53.85,'BAE'], GB:[55.38,-3.44,'Birleşik Krallık'], US:[39.83,-98.58,'ABD'],
  UY:[-32.52,-55.77,'Uruguay'], UZ:[41.38,64.59,'Özbekistan'], VE:[6.42,-66.59,'Venezuela'],
  VN:[14.06,108.28,'Vietnam'], YE:[15.55,48.52,'Yemen'], ZM:[-13.13,27.85,'Zambiya'],
  ZW:[-19.02,29.15,'Zimbabve'],
};

const CACHE_TTL_MS = 6 * 60_000; // 6 minutes
let cached = null;
let cachedAt = 0;
let inflight = null;

async function fetchJsonSafe(url, timeoutMs = 9000, opts = {}) {
  const t0 = Date.now();
  const r = await fetchWithTimeout(url, timeoutMs, opts);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const data = await r.json();
  return { data, latencyMs: Date.now() - t0 };
}

async function fetchTextSafe(url, timeoutMs = 9000, opts = {}) {
  const t0 = Date.now();
  const r = await fetchWithTimeout(url, timeoutMs, opts);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const text = await r.text();
  return { text, latencyMs: Date.now() - t0 };
}

async function loadIoda() {
  const now = Math.floor(Date.now() / 1000);
  const from = now - 86400; // last 24h
  const base = 'https://api.ioda.inetintel.cc.gatech.edu/v2/outages/alerts';
  const [countryRes, asnRes] = await Promise.allSettled([
    fetchJsonSafe(`${base}?entityType=country&from=${from}&until=${now}&limit=100`, 9500),
    fetchJsonSafe(`${base}?from=${from}&until=${now}&limit=60`, 9500),
  ]);

  const byCountry = new Map();
  const severityRank = { critical: 3, warning: 2, normal: 1 };

  if (countryRes.status === 'fulfilled') {
    const alerts = countryRes.value.data?.data || [];
    for (const a of alerts) {
      const code = String(a?.entity?.code || '').toUpperCase();
      if (!code || !CENTROIDS[code]) continue;
      const [lat, lon, trName] = CENTROIDS[code];
      const level = String(a.level || 'warning').toLowerCase();
      const rank = severityRank[level] || 1;
      const hist = Number(a.historyValue) || 0;
      const val = Number(a.value) || 0;
      const dropPct = hist > 0 ? Math.max(0, Math.min(100, Math.round(((hist - val) / hist) * 100))) : null;
      const prev = byCountry.get(code);
      if (!prev || rank > prev._rank || (rank === prev._rank && (a.time || 0) > prev._ts)) {
        byCountry.set(code, {
          id: `ioda-${code}`,
          countryCode: code,
          countryName: trName,
          englishName: a.entity?.name || trName,
          lat,
          lon,
          level,
          datasource: a.datasource || 'bgp',
          value: val,
          historyValue: hist,
          dropPct,
          condition: a.condition || '',
          method: a.method || '',
          alertCount: (prev?.alertCount || 0) + 1,
          time: a.time ? new Date(a.time * 1000).toISOString() : new Date().toISOString(),
          source: 'Georgia Tech IODA v2',
          _rank: rank,
          _ts: a.time || 0,
        });
      } else {
        prev.alertCount = (prev.alertCount || 1) + 1;
      }
    }
  }

  const asnAlerts = [];
  if (asnRes.status === 'fulfilled') {
    const rows = asnRes.value.data?.data || [];
    for (const a of rows) {
      if (a?.entity?.type !== 'asn') continue;
      const hist = Number(a.historyValue) || 0;
      const val = Number(a.value) || 0;
      const dropPct = hist > 0 ? Math.max(0, Math.min(100, Math.round(((hist - val) / hist) * 100))) : null;
      asnAlerts.push({
        asn: a.entity.code,
        name: a.entity.name || `AS${a.entity.code}`,
        level: String(a.level || 'warning').toLowerCase(),
        datasource: a.datasource || 'bgp',
        value: val,
        historyValue: hist,
        dropPct,
        time: a.time ? new Date(a.time * 1000).toISOString() : null,
      });
      if (asnAlerts.length >= 25) break;
    }
  }

  const outages = [...byCountry.values()]
    .sort((a, b) => b._rank - a._rank || (b.dropPct ?? 0) - (a.dropPct ?? 0))
    .map(({ _rank, _ts, ...rest }) => rest);

  const ok = countryRes.status === 'fulfilled' || asnRes.status === 'fulfilled';
  if (!ok) throw new Error(countryRes.reason?.message || asnRes.reason?.message || 'IODA erişilemedi');

  return {
    outages,
    asnAlerts,
    criticalCount: outages.filter((o) => o.level === 'critical').length,
    latencyMs: countryRes.status === 'fulfilled' ? countryRes.value.latencyMs : asnRes.value.latencyMs,
  };
}

async function loadCisaKev() {
  const { data, latencyMs } = await fetchJsonSafe(
    'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json',
    10000
  );
  const vulns = Array.isArray(data?.vulnerabilities) ? data.vulnerabilities : [];
  const ransomwareCount = vulns.filter((v) => String(v.knownRansomwareCampaignUse || '').toLowerCase() === 'known').length;
  const sorted = [...vulns].sort((a, b) => String(b.dateAdded || '').localeCompare(String(a.dateAdded || '')));
  const latest = sorted.slice(0, 18).map((v) => ({
    cveID: v.cveID,
    vendor: v.vendorProject || '',
    product: v.product || '',
    name: v.vulnerabilityName || '',
    dateAdded: v.dateAdded || '',
    dueDate: v.dueDate || '',
    ransomware: v.knownRansomwareCampaignUse || 'Unknown',
    description: v.shortDescription || '',
    action: v.requiredAction || '',
  }));
  return {
    catalogVersion: data?.catalogVersion || null,
    dateReleased: data?.dateReleased || null,
    totalCount: vulns.length,
    ransomwareCount,
    latest,
    latencyMs,
  };
}

async function loadFeodo() {
  const [recRes, fullRes] = await Promise.allSettled([
    fetchJsonSafe('https://feodotracker.abuse.ch/downloads/ipblocklist_recommended.json', 8000),
    fetchJsonSafe('https://feodotracker.abuse.ch/downloads/ipblocklist.json', 8000),
  ]);
  const rec = recRes.status === 'fulfilled' && Array.isArray(recRes.value.data) ? recRes.value.data : [];
  const full = fullRes.status === 'fulfilled' && Array.isArray(fullRes.value.data) ? fullRes.value.data : [];
  if (recRes.status !== 'fulfilled' && fullRes.status !== 'fulfilled') {
    throw new Error(recRes.reason?.message || fullRes.reason?.message || 'Feodo erişilemedi');
  }
  const map = new Map();
  for (const r of [...rec, ...full]) {
    if (!r?.ip_address || map.has(r.ip_address)) continue;
    map.set(r.ip_address, {
      ip: r.ip_address,
      port: r.port ?? null,
      status: r.status || 'unknown',
      malware: r.malware || 'Botnet C2',
      country: r.country || '',
      asn: r.as_number ?? null,
      asName: r.as_name || '',
      hostname: r.hostname || '',
      firstSeen: r.first_seen || '',
      lastOnline: r.last_online || '',
      source: 'Abuse.ch Feodo Tracker',
    });
  }
  const items = [...map.values()];
  return {
    recommendedCount: rec.length,
    totalCount: items.length,
    onlineCount: items.filter((i) => i.status === 'online').length,
    items,
    latencyMs: recRes.status === 'fulfilled' ? recRes.value.latencyMs : fullRes.value.latencyMs,
  };
}

async function loadSpamhaus() {
  const { text, latencyMs } = await fetchTextSafe('https://www.spamhaus.org/drop/drop_v4.json', 8500);
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rirCounts = {};
  const sample = [];
  let totalCount = 0;
  let copyright = null;
  for (const line of lines) {
    try {
      const obj = JSON.parse(line);
      if (obj.type === 'metadata') { copyright = obj.copyright || null; continue; }
      if (!obj.cidr) continue;
      totalCount++;
      const rir = obj.rir || 'other';
      rirCounts[rir] = (rirCounts[rir] || 0) + 1;
      if (sample.length < 10) sample.push({ cidr: obj.cidr, sblid: obj.sblid || '', rir });
    } catch { /* skip malformed line */ }
  }
  return { totalCount, rirCounts, sample, copyright, latencyMs };
}

async function loadEmergingThreats() {
  const { text, latencyMs } = await fetchTextSafe('https://rules.emergingthreats.net/blockrules/compromised-ips.txt', 8500);
  const ips = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && /^\d+\.\d+\.\d+\.\d+$/.test(l));
  return { totalCount: ips.length, sampleIps: ips.slice(0, 20), latencyMs };
}

async function loadTorExits() {
  const { text, latencyMs } = await fetchTextSafe('https://check.torproject.org/torbulkexitlist', 8500);
  const ips = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && /^\d+\.\d+\.\d+\.\d+$/.test(l));
  // Evenly spaced sample across the exit list for geographic diversity
  const step = Math.max(1, Math.floor(ips.length / 24));
  const sampleIps = [];
  for (let i = 0; i < ips.length && sampleIps.length < 24; i += step) sampleIps.push(ips[i]);
  return { totalCount: ips.length, sampleIps, latencyMs };
}

async function batchGeolocate(ips) {
  const unique = [...new Set(ips.filter(Boolean))].slice(0, 60);
  const map = new Map();
  if (!unique.length) return map;
  try {
    const r = await fetchWithTimeout(
      'http://ip-api.com/batch?fields=status,country,countryCode,city,lat,lon,isp,as,query',
      5500,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(unique),
      }
    );
    if (!r.ok) return map;
    const rows = await r.json();
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row?.status === 'success' && typeof row.lat === 'number' && typeof row.lon === 'number') {
          map.set(row.query, {
            lat: row.lat,
            lon: row.lon,
            city: row.city || '',
            country: row.country || '',
            countryCode: row.countryCode || '',
            isp: row.isp || '',
            as: row.as || '',
          });
        }
      }
    }
  } catch { /* graceful fallback */ }
  return map;
}


const LOOKUP_CACHE = new Map();
const LOOKUP_TTL_MS = 5 * 60_000;

async function loadRipeTrStats() {
  const { data, latencyMs } = await fetchJsonSafe(
    "https://stat.ripe.net/data/country-routing-stats/data.json?resource=TR",
    7500
  );
  const stats = data?.data?.stats || [];
  const latest = stats.length ? stats[stats.length - 1] : null;
  const prev = stats.length > 1 ? stats[stats.length - 2] : null;
  return {
    resource: "TR",
    latest: latest ? {
      time: Array.isArray(latest.timeline) ? (latest.timeline[0]?.starttime || null) : (latest.timeline || data?.data?.latest_time || null),
      asnsRouted: latest.asns_ris ?? null,
      v4Prefixes: latest.v4_prefixes_ris ?? null,
      v6Prefixes: latest.v6_prefixes_ris ?? null,
      asnsDelta: prev && latest.asns_ris != null && prev.asns_ris != null ? latest.asns_ris - prev.asns_ris : 0,
      v4Delta: prev && latest.v4_prefixes_ris != null && prev.v4_prefixes_ris != null ? latest.v4_prefixes_ris - prev.v4_prefixes_ris : 0,
    } : null,
    latencyMs,
  };
}

async function loadAbuseChOptional() {
  const key = (process.env.ABUSECH_AUTH_KEY || "").trim();
  if (!key) return { configured: false, urlhaus: null, threatfox: null };
  const t0 = Date.now();
  const [uhR, tfR] = await Promise.allSettled([
    fetchJsonSafe("https://urlhaus-api.abuse.ch/v1/urls/recent/limit/20/", 7500, {
      headers: { "Auth-Key": key },
    }),
    fetchJsonSafe("https://threatfox-api.abuse.ch/api/v1/", 7500, {
      method: "POST",
      headers: { "content-type": "application/json", "Auth-Key": key },
      body: JSON.stringify({ query: "get_iocs", days: 1 }),
    }),
  ]);
  const urlhaus = uhR.status === "fulfilled" && Array.isArray(uhR.value.data?.urls)
    ? {
        count: uhR.value.data.urls.length,
        items: uhR.value.data.urls.slice(0, 12).map((u) => ({
          id: u.id,
          url: u.url,
          host: u.host,
          threat: u.threat || "malware_download",
          status: u.url_status || "unknown",
          tags: u.tags || [],
          dateAdded: u.date_added || null,
        })),
      }
    : null;
  const tfRaw = tfR.status === "fulfilled" && Array.isArray(tfR.value.data?.data) ? tfR.value.data.data : null;
  const threatfox = tfRaw
    ? {
        count: tfRaw.length,
        items: tfRaw.slice(0, 12).map((x) => ({
          id: x.id,
          ioc: x.ioc,
          iocType: x.ioc_type,
          malware: x.malware_printable || x.malware || "Unknown",
          confidence: x.confidence_level ?? null,
          firstSeen: x.first_seen || null,
        })),
      }
    : null;
  return { configured: true, urlhaus, threatfox, latencyMs: Date.now() - t0 };
}

async function handleRipeLookup(raw) {
  const q = String(raw || "").trim();
  if (!q || q.length > 64) return { ok: false, error: "Geçersiz sorgu" };
  const key = q.toUpperCase();
  const hit = LOOKUP_CACHE.get(key);
  if (hit && Date.now() - hit.ts < LOOKUP_TTL_MS) {
    return { ...hit.data, fromCache: true };
  }

  const isIp = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(q);
  const asnMatch = key.match(/^(?:AS)?(\d{1,10})$/);
  const isCc = /^[A-Z]{2}$/.test(key) && !!CENTROIDS[key];
  const queriedAt = new Date().toISOString();

  if (isIp) {
    const [netR, geoR] = await Promise.allSettled([
      fetchJsonSafe(`https://stat.ripe.net/data/network-info/data.json?resource=${encodeURIComponent(q)}`, 6500),
      fetchJsonSafe(`http://ip-api.com/json/${encodeURIComponent(q)}?fields=status,country,countryCode,city,lat,lon,isp,org,as,query`, 5000),
    ]);
    const netData = netR.status === "fulfilled" ? netR.value.data?.data : null;
    const asns = Array.isArray(netData?.asns) ? netData.asns : [];
    const primaryAsn = asns[0] ? `AS${asns[0]}` : null;
    let holder = null;
    if (primaryAsn) {
      try {
        const ov = await fetchJsonSafe(`https://stat.ripe.net/data/as-overview/data.json?resource=${primaryAsn}`, 5500);
        holder = ov.data?.data?.holder || null;
      } catch { /* optional */ }
    }
    const geo = geoR.status === "fulfilled" && geoR.value.data?.status === "success" ? geoR.value.data : null;
    const result = {
      ok: true,
      kind: "ip",
      query: q,
      queriedAt,
      source: "RIPEstat + ip-api",
      prefix: netData?.prefix || null,
      asns: asns.map((a) => `AS${a}`),
      primaryAsn,
      holder,
      geo: geo ? {
        lat: geo.lat,
        lon: geo.lon,
        city: geo.city || "",
        country: geo.country || "",
        countryCode: geo.countryCode || "",
        isp: geo.isp || "",
        org: geo.org || "",
      } : null,
    };
    if (LOOKUP_CACHE.size > 100) LOOKUP_CACHE.clear();
    LOOKUP_CACHE.set(key, { ts: Date.now(), data: result });
    return result;
  }

  if (asnMatch) {
    const asn = `AS${asnMatch[1]}`;
    const [ovR, prefR] = await Promise.allSettled([
      fetchJsonSafe(`https://stat.ripe.net/data/as-overview/data.json?resource=${asn}`, 6500),
      fetchJsonSafe(`https://stat.ripe.net/data/announced-prefixes/data.json?resource=${asn}`, 7500),
    ]);
    const ov = ovR.status === "fulfilled" ? ovR.value.data?.data : null;
    const prefixes = prefR.status === "fulfilled" && Array.isArray(prefR.value.data?.data?.prefixes)
      ? prefR.value.data.data.prefixes
      : [];
    const v4 = prefixes.filter((x) => x.prefix && !x.prefix.includes(":"));
    const v6 = prefixes.filter((x) => x.prefix && x.prefix.includes(":"));
    const result = {
      ok: true,
      kind: "asn",
      query: asn,
      queriedAt,
      source: "RIPEstat",
      asn,
      holder: ov?.holder || "Bilinmiyor",
      announced: ov?.announced ?? (prefixes.length > 0),
      block: ov?.block?.name || ov?.block?.desc || null,
      v4PrefixCount: v4.length,
      v6PrefixCount: v6.length,
      samplePrefixes: prefixes.slice(0, 12).map((x) => x.prefix),
    };
    if (LOOKUP_CACHE.size > 100) LOOKUP_CACHE.clear();
    LOOKUP_CACHE.set(key, { ts: Date.now(), data: result });
    return result;
  }

  if (isCc) {
    const [lat, lon, trName] = CENTROIDS[key];
    const statsR = await fetchJsonSafe(`https://stat.ripe.net/data/country-routing-stats/data.json?resource=${key}`, 7500);
    const stats = statsR.data?.data?.stats || [];
    const latest = stats.length ? stats[stats.length - 1] : null;
    const result = {
      ok: true,
      kind: "country",
      query: key,
      countryName: trName,
      queriedAt,
      source: "RIPEstat",
      geo: { lat, lon, country: trName, countryCode: key },
      asnsRouted: latest?.asns_ris ?? null,
      v4Prefixes: latest?.v4_prefixes_ris ?? null,
      v6Prefixes: latest?.v6_prefixes_ris ?? null,
      timeline: latest?.timeline || null,
    };
    if (LOOKUP_CACHE.size > 100) LOOKUP_CACHE.clear();
    LOOKUP_CACHE.set(key, { ts: Date.now(), data: result });
    return result;
  }

  return { ok: false, error: "IPv4 (örn. 1.1.1.1), ASN (örn. AS9121) veya ISO-2 ülke kodu (örn. TR) girin." };
}

async function buildPayload() {
  const startedAt = new Date().toISOString();
  const [iodaR, kevR, feodoR, spamR, etR, torR, ripeR, abuseR] = await Promise.allSettled([
    loadIoda(),
    loadCisaKev(),
    loadFeodo(),
    loadSpamhaus(),
    loadEmergingThreats(),
    loadTorExits(),
    loadRipeTrStats(),
    loadAbuseChOptional(),
  ]);

  const sources = {
    ioda: iodaR.status === 'fulfilled'
      ? { ok: true, count: iodaR.value.outages.length, latencyMs: iodaR.value.latencyMs, label: 'Georgia Tech IODA v2' }
      : { ok: false, error: iodaR.reason?.message || 'Hata', label: 'Georgia Tech IODA v2' },
    cisaKev: kevR.status === 'fulfilled'
      ? { ok: true, count: kevR.value.totalCount, latencyMs: kevR.value.latencyMs, label: 'CISA KEV' }
      : { ok: false, error: kevR.reason?.message || 'Hata', label: 'CISA KEV' },
    feodo: feodoR.status === 'fulfilled'
      ? { ok: true, count: feodoR.value.totalCount, latencyMs: feodoR.value.latencyMs, label: 'Abuse.ch Feodo Tracker' }
      : { ok: false, error: feodoR.reason?.message || 'Hata', label: 'Abuse.ch Feodo Tracker' },
    spamhaus: spamR.status === 'fulfilled'
      ? { ok: true, count: spamR.value.totalCount, latencyMs: spamR.value.latencyMs, label: 'Spamhaus DROP v4' }
      : { ok: false, error: spamR.reason?.message || 'Hata', label: 'Spamhaus DROP v4' },
    emergingThreats: etR.status === 'fulfilled'
      ? { ok: true, count: etR.value.totalCount, latencyMs: etR.value.latencyMs, label: 'Emerging Threats' }
      : { ok: false, error: etR.reason?.message || 'Hata', label: 'Emerging Threats' },
    tor: torR.status === 'fulfilled'
      ? { ok: true, count: torR.value.totalCount, latencyMs: torR.value.latencyMs, label: 'Tor Project Exit List' }
      : { ok: false, error: torR.reason?.message || 'Hata', label: 'Tor Project Exit List' },
    ripestat: ripeR.status === 'fulfilled'
      ? { ok: true, count: ripeR.value.latest?.asnsRouted ?? 0, latencyMs: ripeR.value.latencyMs, label: 'RIPEstat BGP (TR & Sorgu)' }
      : { ok: false, error: ripeR.reason?.message || 'Hata', label: 'RIPEstat BGP' },
    abusechAuth: abuseR.status === 'fulfilled' && abuseR.value.configured
      ? { ok: true, mode: 'configured', count: (abuseR.value.urlhaus?.count || 0) + (abuseR.value.threatfox?.count || 0), latencyMs: abuseR.value.latencyMs, label: 'URLhaus & ThreatFox (Abuse.ch)' }
      : { ok: false, mode: 'optional-no-key', label: 'URLhaus/ThreatFox (Auth-Key isteğe bağlı)' },
  };

  // Collect real IPs for single-shot batch geolocation
  const feodoItems = feodoR.status === 'fulfilled' ? feodoR.value.items : [];
  const etIps = etR.status === 'fulfilled' ? etR.value.sampleIps : [];
  const torIps = torR.status === 'fulfilled' ? torR.value.sampleIps : [];

  const geoMap = await batchGeolocate([
    ...feodoItems.map((x) => x.ip),
    ...etIps,
    ...torIps,
  ]);

  const markers = [];

  for (const f of feodoItems) {
    const g = geoMap.get(f.ip);
    const fallback = !g && f.country && CENTROIDS[f.country] ? CENTROIDS[f.country] : null;
    const lat = g ? g.lat : fallback?.[0];
    const lon = g ? g.lon : fallback?.[1];
    if (lat == null || lon == null) continue;
    markers.push({
      id: `c2-${f.ip}`,
      kind: 'c2',
      label: `${f.malware} C2 · ${f.ip}`,
      ip: f.ip,
      port: f.port,
      status: f.status,
      malware: f.malware,
      lat,
      lon,
      city: g?.city || '',
      countryCode: g?.countryCode || f.country || '',
      country: g?.country || fallback?.[2] || f.country || '',
      asn: f.asName || g?.as || (f.asn ? `AS${f.asn}` : ''),
      isp: g?.isp || '',
      firstSeen: f.firstSeen,
      lastOnline: f.lastOnline,
      geoPrecision: g ? 'ip' : 'country',
      source: 'Abuse.ch Feodo Tracker',
      updatedAt: startedAt,
    });
  }

  for (const ip of etIps) {
    const g = geoMap.get(ip);
    if (!g) continue;
    markers.push({
      id: `et-${ip}`,
      kind: 'compromised',
      label: `Ele Geçirilmiş IP · ${ip}`,
      ip,
      lat: g.lat,
      lon: g.lon,
      city: g.city,
      countryCode: g.countryCode,
      country: g.country,
      asn: g.as,
      isp: g.isp,
      geoPrecision: 'ip',
      source: 'Emerging Threats Compromised IPs',
      updatedAt: startedAt,
    });
  }

  for (const ip of torIps) {
    const g = geoMap.get(ip);
    if (!g) continue;
    markers.push({
      id: `tor-${ip}`,
      kind: 'tor',
      label: `Tor Çıkış Düğümü · ${ip}`,
      ip,
      lat: g.lat,
      lon: g.lon,
      city: g.city,
      countryCode: g.countryCode,
      country: g.country,
      asn: g.as,
      isp: g.isp,
      geoPrecision: 'ip',
      source: 'Tor Project Bulk Exit List',
      updatedAt: startedAt,
    });
  }

  return {
    ok: true,
    fetchedAt: startedAt,
    cacheTtlSec: Math.round(CACHE_TTL_MS / 1000),
    sources,
    ioda: iodaR.status === 'fulfilled'
      ? {
          outages: iodaR.value.outages,
          asnAlerts: iodaR.value.asnAlerts,
          criticalCount: iodaR.value.criticalCount,
        }
      : { outages: [], asnAlerts: [], criticalCount: 0 },
    kev: kevR.status === 'fulfilled'
      ? {
          catalogVersion: kevR.value.catalogVersion,
          dateReleased: kevR.value.dateReleased,
          totalCount: kevR.value.totalCount,
          ransomwareCount: kevR.value.ransomwareCount,
          latest: kevR.value.latest,
        }
      : { catalogVersion: null, dateReleased: null, totalCount: 0, ransomwareCount: 0, latest: [] },
    threats: {
      feodo: feodoR.status === 'fulfilled'
        ? { totalCount: feodoR.value.totalCount, onlineCount: feodoR.value.onlineCount, recommendedCount: feodoR.value.recommendedCount }
        : { totalCount: 0, onlineCount: 0, recommendedCount: 0 },
      spamhaus: spamR.status === 'fulfilled'
        ? { totalCount: spamR.value.totalCount, rirCounts: spamR.value.rirCounts, sample: spamR.value.sample }
        : { totalCount: 0, rirCounts: {}, sample: [] },
      emergingThreats: etR.status === 'fulfilled'
        ? { totalCount: etR.value.totalCount, mappedCount: markers.filter((m) => m.kind === 'compromised').length }
        : { totalCount: 0, mappedCount: 0 },
      tor: torR.status === 'fulfilled'
        ? { totalCount: torR.value.totalCount, mappedCount: markers.filter((m) => m.kind === 'tor').length }
        : { totalCount: 0, mappedCount: 0 },
      urlhaus: abuseR.status === 'fulfilled' ? abuseR.value.urlhaus : null,
      threatfox: abuseR.status === 'fulfilled' ? abuseR.value.threatfox : null,
      markers,
    },
    ripestat: ripeR.status === 'fulfilled' ? ripeR.value : { resource: 'TR', latest: null },
  };
}


// === OSIRIS-Inspired Live OSINT Recon Engine (DNS DoH + RDAP/WHOIS + Live TLS Cert + HTTP Security Headers + BGP/Geo) ===
const reconCache = new Map();
const RECON_TTL_MS = 5 * 60 * 1000;
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

function isPrivateIpv4(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

async function queryDoH(name, type) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`, {
      headers: { Accept: "application/dns-json" },
      signal: ctrl.signal,
    });
    if (!r.ok) return [];
    const j = await r.json();
    return Array.isArray(j?.Answer)
      ? j.Answer.map((a) => ({ name: a.name, ttl: a.TTL, data: String(a.data || "").replace(/^"|"$/g, "") }))
      : [];
  } catch {
    return [];
  } finally {
    clearTimeout(t);
  }
}

async function fetchRdap(target, isIp) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 5500);
  try {
    const url = isIp
      ? `https://rdap.org/ip/${encodeURIComponent(target)}`
      : `https://rdap.org/domain/${encodeURIComponent(target)}`;
    const r = await fetch(url, { headers: { Accept: "application/rdap+json, application/json" }, signal: ctrl.signal });
    if (!r.ok) return null;
    const j = await r.json();
    const events = {};
    for (const ev of j.events || []) {
      if (ev.eventAction && ev.eventDate) events[ev.eventAction] = ev.eventDate;
    }
    let registrar = "";
    for (const ent of j.entities || []) {
      if ((ent.roles || []).includes("registrar")) {
        const vcard = ent.vcardArray?.[1] || [];
        const fn = vcard.find((x) => x[0] === "fn");
        registrar = fn?.[3] || ent.handle || "";
        break;
      }
    }
    return {
      handle: j.handle || j.ldhName || target,
      name: j.name || j.ldhName || target,
      country: j.country || "",
      registrar: registrar || j.name || "",
      status: (j.status || []).slice(0, 6),
      created: events.registration || events["last changed"] || null,
      expires: events.expiration || null,
      nameservers: (j.nameservers || []).map((ns) => ns.ldhName).filter(Boolean).slice(0, 6),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function inspectTlsCert(host) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => { if (!settled) { settled = true; resolve(val); } };
    const timer = setTimeout(() => { try { sock.destroy(); } catch {} done(null); }, 4000);
    let sock;
    try {
      sock = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false }, () => {
        clearTimeout(timer);
        try {
          const cert = sock.getPeerCertificate(false);
          const protocol = sock.getProtocol?.() || "";
          const cipher = sock.getCipher?.()?.name || "";
          sock.end();
          if (!cert || !cert.subject) return done(null);
          const validToMs = cert.valid_to ? Date.parse(cert.valid_to) : NaN;
          const daysLeft = Number.isFinite(validToMs) ? Math.round((validToMs - Date.now()) / 86400000) : null;
          const sans = String(cert.subjectaltname || "")
            .split(",")
            .map((s) => s.trim().replace(/^DNS:/i, ""))
            .filter(Boolean)
            .slice(0, 14);
          done({
            subject: cert.subject.CN || host,
            issuer: cert.issuer?.O || cert.issuer?.CN || "Bilinmiyor",
            validFrom: cert.valid_from || null,
            validTo: cert.valid_to || null,
            daysLeft,
            protocol,
            cipher,
            fingerprint256: cert.fingerprint256 || "",
            sans,
          });
        } catch {
          done(null);
        }
      });
      sock.on("error", () => { clearTimeout(timer); done(null); });
    } catch {
      clearTimeout(timer);
      done(null);
    }
  });
}

async function inspectHttpHeaders(host) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(`https://${host}/`, {
      method: "HEAD",
      redirect: "follow",
      signal: ctrl.signal,
      headers: { "User-Agent": "GodsEye-OSINT-Recon/1.0" },
    });
    const h = (k) => r.headers.get(k) || "";
    const checks = {
      hsts: !!h("strict-transport-security"),
      csp: !!h("content-security-policy"),
      xFrame: !!h("x-frame-options"),
      xContentType: !!h("x-content-type-options"),
      referrer: !!h("referrer-policy"),
    };
    const score = Object.values(checks).filter(Boolean).length * 20;
    const grade = score >= 80 ? "A" : score >= 60 ? "B" : score >= 40 ? "C" : "D";
    return {
      status: r.status,
      finalUrl: r.url || `https://${host}/`,
      server: h("server") || "Gizli / Belirtilmemiş",
      poweredBy: h("x-powered-by") || "",
      checks,
      score,
      grade,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function handleOsintRecon(rawInput) {
  const target = String(rawInput || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[\/?#].*$/, "")
    .replace(/:\d+$/, "");

  const isIp = IPV4_RE.test(target);
  const isDomain = !isIp && DOMAIN_RE.test(target) && !/(?:\.local|\.internal|\.lan|\.home|localhost)$/i.test(target);
  if (!isIp && !isDomain) {
    return { ok: false, error: "Geçerli bir alan adı (ör. turkiye.gov.tr) veya genel IPv4 adresi girin." };
  }
  if (isIp && isPrivateIpv4(target)) {
    return { ok: false, error: "Özel / yerel ağ IP adresleri sorgulanamaz." };
  }

  const now = Date.now();
  const hit = reconCache.get(target);
  if (hit && now - hit.at < RECON_TTL_MS) {
    return { ...hit.data, fromCache: true };
  }

  const started = Date.now();
  let dns = {};
  let primaryIp = isIp ? target : null;

  if (isDomain) {
    const [a, aaaa, mx, ns, txt, cname] = await Promise.all([
      queryDoH(target, "A"),
      queryDoH(target, "AAAA"),
      queryDoH(target, "MX"),
      queryDoH(target, "NS"),
      queryDoH(target, "TXT"),
      queryDoH(target, "CNAME"),
    ]);
    dns = {
      A: a.map((x) => x.data).slice(0, 8),
      AAAA: aaaa.map((x) => x.data).slice(0, 6),
      MX: mx.map((x) => x.data).slice(0, 6),
      NS: ns.map((x) => x.data).slice(0, 6),
      TXT: txt.map((x) => x.data).slice(0, 6),
      CNAME: cname.map((x) => x.data).slice(0, 4),
    };
    primaryIp = dns.A.find((ip) => IPV4_RE.test(ip) && !isPrivateIpv4(ip)) || null;
  } else {
    const rev = target.split(".").reverse().join(".") + ".in-addr.arpa";
    const ptr = await queryDoH(rev, "PTR");
    dns = { PTR: ptr.map((x) => x.data).slice(0, 4) };
  }

  const [rdap, tlsInfo, httpInfo, bgpInfo] = await Promise.all([
    fetchRdap(target, isIp),
    isDomain ? inspectTlsCert(target) : Promise.resolve(null),
    isDomain ? inspectHttpHeaders(target) : Promise.resolve(null),
    primaryIp ? handleRipeLookup(primaryIp).catch(() => null) : Promise.resolve(null),
  ]);

  const data = {
    ok: true,
    target,
    kind: isIp ? "ip" : "domain",
    primaryIp,
    latencyMs: Date.now() - started,
    fetchedAt: new Date().toISOString(),
    dns,
    rdap,
    tls: tlsInfo,
    http: httpInfo,
    bgp: bgpInfo?.ok ? bgpInfo : null,
    geo: bgpInfo?.geo || null,
  };

  if (reconCache.size > 48) {
    const oldest = reconCache.keys().next().value;
    if (oldest) reconCache.delete(oldest);
  }
  reconCache.set(target, { at: Date.now(), data });
  return { ...data, fromCache: false };
}

export default async function handler(req, res) {
  const urlObj = new URL(req.url || "/api/cyber", "http://localhost");
  const recon = (req.query?.recon || urlObj.searchParams.get("recon") || "").trim();
  if (recon) {
    try {
      const result = await handleOsintRecon(recon);
      return send(res, result.ok ? 200 : 400, result, {
        "cache-control": "public, max-age=180, s-maxage=300",
      });
    } catch (err) {
      return send(res, 502, { ok: false, error: err?.message || String(err) });
    }
  }
  const lookup = (req.query?.lookup || urlObj.searchParams.get("lookup") || "").trim();
  if (lookup) {
    try {
      const result = await handleRipeLookup(lookup);
      return send(res, result.ok ? 200 : 400, result, {
        "cache-control": "public, max-age=180, s-maxage=300",
      });
    } catch (err) {
      return send(res, 502, { ok: false, error: err?.message || String(err) });
    }
  }
  const now = Date.now();
  if (cached && now - cachedAt < CACHE_TTL_MS) {
    return send(res, 200, { ...cached, fromCache: true }, {
      'cache-control': 'public, max-age=180, s-maxage=300',
    });
  }
  try {
    if (!inflight) {
      inflight = buildPayload().finally(() => { inflight = null; });
    }
    const payload = await inflight;
    cached = payload;
    cachedAt = Date.now();
    return send(res, 200, { ...payload, fromCache: false }, {
      'cache-control': 'public, max-age=180, s-maxage=300',
    });
  } catch (err) {
    if (cached) {
      return send(res, 200, { ...cached, fromCache: true, stale: true, error: err?.message || String(err) });
    }
    return send(res, 502, { ok: false, error: err?.message || String(err) });
  }
}
