// Shared AIS normalization helpers (browser side; mirrors api/maritime.js output rows).

export const AIS_FIELDS = ['mmsi', 'lon', 'lat', 'sog', 'cog', 'heading', 'navStat', 'name', 'shipType', 'destination', 'callSign', 'draughtDm', 'imo', 'eta', 'tsMs', 'meta'];

const clean = (s) => (typeof s === 'string' ? s.replace(/@+$/g, '').trim() : '');
const r5 = (x) => Math.round(x * 1e5) / 1e5;

export function normalizeDigitraffic(loc, ves) {
  const meta = Array.isArray(ves) ? new Map(ves.filter((v) => v && v.mmsi != null).map((v) => [Number(v.mmsi), v])) : null;
  const rows = []; let matched = 0;
  for (const f of loc?.features || []) {
    const p = f.properties || {}; const c = f.geometry?.coordinates;
    if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
    const mmsi = Number(f.mmsi ?? p.mmsi);
    const v = meta?.get(mmsi); if (v) matched++;
    rows.push([mmsi, r5(c[0]), r5(c[1]), p.sog ?? null, p.cog ?? null, p.heading ?? null, p.navStat ?? null,
      v ? clean(v.name) : '', v ? (v.shipType ?? null) : null, v ? clean(v.destination) : '', v ? clean(v.callSign) : '',
      v ? (v.draught ?? null) : null, v ? (v.imo || null) : null, v ? (v.eta ?? null) : null, p.timestampExternal ?? null, v ? 1 : 0]);
  }
  return { ok: true, updated: loc?.dataUpdatedTime || null, count: rows.length, metadataCount: meta ? meta.size : 0, metadataMatched: matched, metadataOk: !!meta, fields: AIS_FIELDS, rows };
}

export const validHeading = (h) => Number.isFinite(h) && h >= 0 && h < 360;
export const validCog = (c) => Number.isFinite(c) && c >= 0 && c < 360;
export const validSog = (s) => Number.isFinite(s) && s >= 0 && s < 102.3;

export function shipTypeInfo(t) {
  if (t == null || t === 0) return { label: 'Bilinmiyor', color: '#cfd8dc' };
  if (t >= 60 && t <= 69) return { label: 'Yolcu gemisi', color: '#4fc3f7' };
  if (t >= 70 && t <= 79) return { label: 'Yük gemisi', color: '#69f0ae' };
  if (t >= 80 && t <= 89) return { label: 'Tanker', color: '#ff5252' };
  if (t >= 40 && t <= 49) return { label: 'Yüksek hızlı tekne (HSC)', color: '#ffd740' };
  if (t === 30) return { label: 'Balıkçı', color: '#ffab40' };
  if (t === 31 || t === 32 || t === 52) return { label: t === 52 ? 'Römorkör' : 'Çekici', color: '#b388ff' };
  if (t === 35) return { label: 'Askeri', color: '#eeeeee' };
  if (t === 36) return { label: 'Yelkenli', color: '#80d8ff' };
  if (t === 37) return { label: 'Gezi teknesi', color: '#80d8ff' };
  if (t === 50) return { label: 'Kılavuz', color: '#ea80fc' };
  if (t === 51) return { label: 'Arama-kurtarma', color: '#ff80ab' };
  if (t === 55) return { label: 'Kolluk', color: '#eeeeee' };
  if (t >= 90) return { label: 'Diğer', color: '#b0bec5' };
  if (t >= 20 && t <= 29) return { label: 'Kanatlı / WIG', color: '#b0bec5' };
  return { label: 'Özel/diğer (' + t + ')', color: '#b0bec5' };
}

const NAV = ['Seyirde (makine)', 'Demirli', 'Kumanda altında değil', 'Manevra kabiliyeti kısıtlı', 'Su çekimi nedeniyle kısıtlı', 'Bağlı (rıhtımda)', 'Karaya oturmuş', 'Balık avında', 'Seyirde (yelken)', 'Ayrılmış', 'Ayrılmış', 'Yedekte (kıçtan)', 'Yedekte (yandan/iterek)', 'Ayrılmış', 'AIS-SART / acil', 'Tanımsız'];
export const navStatLabel = (n) => (Number.isInteger(n) && n >= 0 && n < NAV.length ? NAV[n] : '—');

export function fmtTr(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' TSİ';
}
