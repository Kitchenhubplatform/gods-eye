import { send, fetchWithTimeout } from './_util.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './_bridge.js';

export default async function handler(req, res) {
  const t0 = Date.now();
  const checks = {};

  // 1. Check Supabase TR-IP bridge freshness (lightweight metadata-only query, no big payload)
  const b0 = Date.now();
  try {
    const url = SUPABASE_URL + '/rest/v1/osint_live_cache?select=key,meta,updated_at';
    const r = await fetchWithTimeout(url, 3500, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, accept: 'application/json' },
    });
    if (r.ok) {
      const rows = await r.json();
      const map = {};
      for (const row of Array.isArray(rows) ? rows : []) {
        const ts = Date.parse(row.updated_at);
        const ageSec = Number.isFinite(ts) ? Math.max(0, Math.round((Date.now() - ts) / 1000)) : null;
        map[row.key] = { updatedAt: row.updated_at, ageSec, meta: row.meta || {} };
      }
      const vehAge = map.istanbul_transit_vehicles?.ageSec ?? null;
      checks.supabaseBridge = {
        ok: vehAge !== null && vehAge < 600,
        status: vehAge === null ? 'empty' : vehAge < 180 ? 'live' : vehAge < 600 ? 'warn' : 'stale',
        latencyMs: Date.now() - b0,
        ageSec: vehAge,
        keys: map,
      };
    } else {
      checks.supabaseBridge = { ok: false, status: 'error', http: r.status, latencyMs: Date.now() - b0 };
    }
  } catch (e) {
    checks.supabaseBridge = { ok: false, status: 'error', error: e.message, latencyMs: Date.now() - b0 };
  }

  send(res, 200, {
    ok: true,
    time: new Date().toISOString(),
    latencyMs: Date.now() - t0,
    checks,
  }, 15);
}
