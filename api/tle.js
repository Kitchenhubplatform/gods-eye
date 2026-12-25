// CelesTrak TLE proxy with CDN caching and local static fallback (public/tle/<group>.txt).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { send, query, fetchWithTimeout } from './_util.js';

const GROUPS = new Set(['stations', 'visual', 'active', 'starlink', 'gps-ops', 'weather', 'science', 'geo', 'oneweb', 'military', 'last-30-days']);

async function readLocalFallback(group) {
  const candidates = [
    path.resolve(process.cwd(), 'public', 'tle', `${group}.txt`),
    path.resolve(process.cwd(), 'dist', 'tle', `${group}.txt`),
  ];
  for (const p of candidates) {
    try {
      const txt = await readFile(p, 'utf8');
      if (txt && txt.includes('\n1 ')) return txt;
    } catch { /* try next */ }
  }
  return null;
}

export default async function handler(req, res) {
  const group = query(req).get('group') || 'visual';
  if (!GROUPS.has(group)) return send(res, 400, { error: 'unknown group' });
  try {
    const r = await fetchWithTimeout(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=tle`, 15000);
    const text = await r.text();
    if (!r.ok || !text.includes('\n1 ')) throw new Error('CelesTrak HTTP ' + r.status + ': ' + text.slice(0, 120));
    return send(res, 200, text, {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, s-maxage=7200, stale-while-revalidate=86400',
      'x-tle-source': 'celestrak-live',
    });
  } catch (e) {
    const fallback = await readLocalFallback(group);
    if (fallback) {
      return send(res, 200, fallback, {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'public, s-maxage=3600, stale-while-revalidate=86400',
        'x-tle-source': 'local-fallback',
      });
    }
    return send(res, 502, { error: e.message });
  }
}
