// Shared network helper: timeout, retry, last-good-data cache, and source reliability status.

export const RELIABILITY = Object.freeze({
  LIVE: 'CANLI',
  DELAYED: 'GECİKMİŞ',
  STALE: 'ESKİ',
  OPEN_DATA: 'AÇIK VERİ',
  SIMULATION: 'SİMÜLASYON',
});

const cache = new Map();        // key -> { data, fetchedAt, expiresAt, source }
const sourceStatus = new Map(); // source -> { state, reliability, latencyMs, lastOk, lastErr, message }

function recordStatus(source, patch) {
  if (!source) return;
  const prev = sourceStatus.get(source) || {
    source, state: 'idle', reliability: RELIABILITY.LIVE, latencyMs: 0, lastOk: null, lastErr: null, message: '',
  };
  sourceStatus.set(source, { ...prev, ...patch });
}

export function getSourceStatus(source) {
  return sourceStatus.get(source) || null;
}

export function listSourceStatuses() {
  return [...sourceStatus.values()];
}

export function clearCache(key) {
  if (key) cache.delete(key);
  else cache.clear();
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Fetch with abort timeout, retry backoff, in-memory TTL cache, and stale fallback.
 */
export async function fetchWithRetry(url, opts = {}) {
  const {
    timeoutMs = 15000,
    retries = 1,
    retryDelayMs = 800,
    parse = 'json',
    cacheKey = null,
    cacheTtlMs = 0,
    fallbackToStale = true,
    source = null,
    reliability = RELIABILITY.LIVE,
    headers = undefined,
    method = 'GET',
  } = opts;

  const key = cacheKey || (cacheTtlMs > 0 ? `${method}:${url}` : null);
  const now = Date.now();
  if (key && cacheTtlMs > 0) {
    const hit = cache.get(key);
    if (hit && hit.expiresAt > now) {
      return {
        ok: true,
        data: hit.data,
        fromCache: true,
        stale: false,
        reliability,
        status: 200,
        latencyMs: 0,
        fetchedAt: hit.fetchedAt,
        source: source || hit.source,
        error: null,
      };
    }
  }

  let lastErr = null;
  let lastStatus = 0;
  const tStart = performance.now();

  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { method, headers, signal: ctl.signal });
      lastStatus = res.status;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = parse === 'json' ? await res.json() : parse === 'text' ? await res.text() : res;
      const latencyMs = Math.round(performance.now() - tStart);
      const fetchedAt = Date.now();
      if (key) {
        cache.set(key, {
          data,
          fetchedAt,
          expiresAt: cacheTtlMs > 0 ? fetchedAt + cacheTtlMs : fetchedAt,
          source,
        });
      }
      recordStatus(source, {
        state: 'ok',
        reliability,
        latencyMs,
        lastOk: fetchedAt,
        message: 'OK',
      });
      return {
        ok: true,
        data,
        fromCache: false,
        stale: false,
        reliability,
        status: res.status,
        latencyMs,
        fetchedAt,
        source,
        error: null,
      };
    } catch (err) {
      lastErr = err?.name === 'AbortError' ? new Error(`Zaman aşımı (${timeoutMs} ms)`) : err;
      if (attempt < retries) await sleep(retryDelayMs * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }

  const latencyMs = Math.round(performance.now() - tStart);
  const errMsg = lastErr?.message || String(lastErr || 'İstek başarısız');
  if (key && fallbackToStale && cache.has(key)) {
    const hit = cache.get(key);
    recordStatus(source, {
      state: 'warn',
      reliability: RELIABILITY.STALE,
      latencyMs,
      lastErr: Date.now(),
      message: `Son iyi veri (${errMsg})`,
    });
    return {
      ok: true,
      data: hit.data,
      fromCache: true,
      stale: true,
      reliability: RELIABILITY.STALE,
      status: lastStatus,
      latencyMs,
      fetchedAt: hit.fetchedAt,
      source: source || hit.source,
      error: errMsg,
    };
  }

  recordStatus(source, {
    state: 'err',
    reliability: RELIABILITY.STALE,
    latencyMs,
    lastErr: Date.now(),
    message: errMsg,
  });
  throw lastErr || new Error(errMsg);
}

export async function fetchJSON(url, opts = {}) {
  const o = typeof opts === 'number' ? { timeoutMs: opts } : opts;
  const r = await fetchWithRetry(url, { ...o, parse: 'json' });
  return r.data;
}

export async function fetchText(url, opts = {}) {
  const o = typeof opts === 'number' ? { timeoutMs: opts } : opts;
  const r = await fetchWithRetry(url, { ...o, parse: 'text' });
  return r.data;
}
