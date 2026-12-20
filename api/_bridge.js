// Read-only access to the TR-IP → Supabase bridge cache (public.osint_live_cache).
// The publishable key is public by design; the table is RLS-protected and anon has SELECT only.
import { fetchWithTimeout } from './_util.js';

export const SUPABASE_URL = process.env.SUPABASE_URL || 'https://eoprurraprcuhlsbjujh.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY =
  process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_4B9FgFUyKr_obCZ_vL2xHA_luaIUBwI';

export const BRIDGE_SOURCE = 'supabase-tr-bridge';

// Returns { payload, meta, updatedAt, ageMs } or null.
export async function readBridge(key, timeoutMs = 4000) {
  try {
    const url = SUPABASE_URL + '/rest/v1/osint_live_cache?select=payload,meta,updated_at&key=eq.' + encodeURIComponent(key);
    const r = await fetchWithTimeout(url, timeoutMs, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, accept: 'application/json' },
    });
    if (!r.ok) return null;
    const rows = await r.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row || !row.payload) return null;
    const t = Date.parse(row.updated_at);
    return {
      payload: row.payload,
      meta: row.meta || {},
      updatedAt: row.updated_at,
      ageMs: Number.isFinite(t) ? Date.now() - t : Infinity,
    };
  } catch {
    return null;
  }
}
