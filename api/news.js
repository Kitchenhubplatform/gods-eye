// RSS passthrough for the news ticker + allow-listed KiwiSDR public receiver JSON proxy.
import { send, query, fetchWithTimeout } from './_util.js';

const SRC = {
  bbc: 'https://feeds.bbci.co.uk/turkce/rss.xml',
  trt: 'https://www.trthaber.com/manset_articles.rss',
};

const KIWISDR_URL = 'http://rx.linkfanel.net/kiwisdr_com.js';
let kiwiCache = { ts: 0, data: null };

function parseGps(str) {
  if (!str) return null;
  const m = String(str).match(/\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/);
  if (!m) return null;
  const lat = parseFloat(m[1]);
  const lon = parseFloat(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

async function handleKiwiSdr(res) {
  const now = Date.now();
  if (kiwiCache.data && now - kiwiCache.ts < 600_000) {
    return send(res, 200, kiwiCache.data, { 'cache-control': 'public, s-maxage=600, stale-while-revalidate=1800' });
  }
  const r = await fetchWithTimeout(KIWISDR_URL, 12000);
  if (!r.ok) throw new Error('KiwiSDR HTTP ' + r.status);
  const raw = await r.text();
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) throw new Error('KiwiSDR parse error');
  const cleaned = raw.slice(start, end + 1).replace(/,\s*([}\]])/g, "$1");
  const arr = JSON.parse(cleaned);
  const receivers = [];
  for (const item of arr) {
    if (!item || item.offline === 'yes' || (item.status && item.status !== 'active')) continue;
    const coords = parseGps(item.gps);
    if (!coords) continue;
    receivers.push({
      id: item.id || '',
      name: item.name || item.loc || 'KiwiSDR',
      url: item.url || '',
      lat: coords.lat,
      lon: coords.lon,
      loc: item.loc || '',
      grid: item.grid || '',
      bands: item.bands || '',
      users: Number(item.users) || 0,
      users_max: Number(item.users_max) || 0,
      snr: item.snr || '',
      antenna: item.antenna || '',
      asl: Number(item.asl) || 0,
      sw_version: item.sw_version || '',
      updated: item.updated || '',
    });
  }
  const payload = {
    ok: true,
    source: 'rx.linkfanel.net',
    fetchedAt: new Date(now).toISOString(),
    count: receivers.length,
    receivers,
  };
  kiwiCache = { ts: now, data: payload };
  return send(res, 200, payload, { 'cache-control': 'public, s-maxage=600, stale-while-revalidate=1800' });
}

export default async function handler(req, res) {
  const q = query(req);
  if (q.get('type') === 'kiwisdr') {
    try {
      return await handleKiwiSdr(res);
    } catch (e) {
      return send(res, 502, { ok: false, error: e.message });
    }
  }
  const url = SRC[q.get('src')];
  if (!url) return send(res, 400, { error: 'unknown src' });
  try {
    const r = await fetchWithTimeout(url, 10000);
    if (!r.ok) throw new Error('RSS HTTP ' + r.status);
    send(res, 200, await r.text(), {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, s-maxage=300, stale-while-revalidate=900',
    });
  } catch (e) {
    send(res, 502, { error: e.message });
  }
}
