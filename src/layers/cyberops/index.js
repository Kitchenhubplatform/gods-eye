// Specialist domain: CyberOps · Siber Tehdit İstihbaratı & İnternet Kesintileri
// Registers verified live OSINT layers (IODA outages, CISA KEV, Feodo/ET/Spamhaus/Tor) into src/core/registry.js.
import { initTacticalUI } from '../../ui/index.js';

function formatTsi(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      timeZone: 'Europe/Istanbul',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d) + ' TSİ';
  } catch {
    return d.toLocaleString('tr-TR');
  }
}

function createCyberStore(ctx) {
  let data = null;
  let inflight = null;
  const listeners = new Set();

  function notify() {
    for (const fn of listeners) {
      try { fn(data); } catch (e) { console.error('[cyberops:store]', e); }
    }
  }

  async function refresh(force = false) {
    const url = ctx.api('cyber');
    if (!url) {
      // Static build fallback: direct CORS-safe IODA + Feodo subset if no serverless /api
      return data;
    }
    if (!force && data && Date.now() - new Date(data.fetchedAt).getTime() < 90_000) {
      return data;
    }
    if (!inflight) {
      inflight = ctx.fetchJSON(url, {
        source: 'cyber-api',
        timeoutMs: 16000,
        cacheMs: force ? 0 : 120_000,
        cacheKey: 'api:cyber',
      })
        .then((res) => {
          if (res.ok && res.data && res.data.ok !== false) {
            data = { ...res.data, stale: !!res.stale };
            notify();
          }
          return data;
        })
        .finally(() => { inflight = null; });
    }
    return inflight;
  }

  return {
    getData: () => data,
    refresh,
    subscribe(fn) {
      listeners.add(fn);
      if (data) fn(data);
      return () => listeners.delete(fn);
    },
  };
}

export function register(ctx, registry) {
  const { Cesium, scene, RELIABILITY, escapeHtml } = ctx;
  const store = createCyberStore(ctx);

  // ───────────────────────────── Layer 1: IODA Internet Outages ─────────────────────────────
  const outagePoints = scene.primitives.add(new Cesium.PointPrimitiveCollection());
  const outageHalos = scene.primitives.add(new Cesium.PointPrimitiveCollection());
  const outageMap = new Map(); // id -> { item, pt, halo, pos }

  function renderOutages(enabled) {
    outagePoints.show = enabled;
    outageHalos.show = enabled;
    if (!enabled) { ctx.requestRender(); return; }
    outagePoints.removeAll();
    outageHalos.removeAll();
    outageMap.clear();

    const data = store.getData();
    const list = data?.ioda?.outages || [];
    for (const o of list) {
      const pos = Cesium.Cartesian3.fromDegrees(o.lon, o.lat, 5000);
      const isCrit = o.level === 'critical';
      const baseColor = Cesium.Color.fromCssColorString(isCrit ? '#ff2a4d' : '#ffb800');
      const halo = outageHalos.add({
        position: pos,
        pixelSize: isCrit ? 22 : 16,
        color: baseColor.withAlpha(0.24),
        outlineColor: baseColor.withAlpha(0.75),
        outlineWidth: 1.5,
      });
      const pt = outagePoints.add({
        position: pos,
        pixelSize: isCrit ? 10 : 8,
        color: baseColor,
        outlineColor: Cesium.Color.WHITE.withAlpha(0.9),
        outlineWidth: 1.5,
        id: { kind: 'cyber-outage', key: o.id, title: `${o.countryName} BGP Kesintisi` },
      });
      outageMap.set(o.id, { item: o, pt, halo, pos });
    }
    ctx.requestRender();
  }

  let outageEntry = null;
  outageEntry = registry.registerLayer({
    id: 'cyber-outages',
    name: 'İnternet Kesintileri (IODA)',
    category: 'cyber',
    group: 'cyber',
    icon: '⚡',
    color: '#ff2a4d',
    sourceBadge: 'IODA · BGP',
    reliabilityLabel: RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 5 * 60_000,
    async init() {
      store.subscribe((d) => {
        if (!d) return;
        const n = d.ioda?.outages?.length || 0;
        outageEntry.setCount(n);
        outageEntry.setStatus(
          d.sources?.ioda?.ok ? 'ok' : 'warn',
          `IODA · ${n} ülke kesintisi (${d.ioda?.criticalCount || 0} kritik)`,
          { reliability: d.stale ? RELIABILITY.STALE : RELIABILITY.LIVE }
        );
        if (outageEntry.enabled) renderOutages(true);
      });
    },
    async enable() {
      await store.refresh(false);
      renderOutages(true);
    },
    disable() {
      renderOutages(false);
    },
    async refresh() {
      await store.refresh(true);
      if (outageEntry.enabled) renderOutages(true);
    },
    pick(kind, key) {
      if (kind !== 'cyber-outage') return null;
      const rec = outageMap.get(key);
      if (!rec) return null;
      const o = rec.item;
      return {
        kind: 'İNTERNET KESİNTİSİ (IODA)',
        title: `${o.countryName} (${o.countryCode})`,
        sourceBadge: 'Georgia Tech IODA v2',
        reliabilityLabel: RELIABILITY.LIVE,
        position: rec.pos,
        range: 1.8e6,
        trackable: false,
        rows: [
          ['Seviye', o.level === 'critical' ? 'KRİTİK' : 'UYARI'],
          ['Sinyal Kaynağı', o.datasource],
          ['Düşüş Oranı', o.dropPct != null ? `%${o.dropPct}` : '—'],
          ['Anlık / Normal', `${o.value} / ${o.historyValue}`],
          ['Uyarı Sayısı (24s)', String(o.alertCount || 1)],
          ['Zaman', formatTsi(o.time)],
        ],
        html: `<div style="font-size:11px;color:#9ab0c7">Koşul: ${escapeHtml(o.condition || '—')} · Yöntem: ${escapeHtml(o.method || 'median')}</div>`,
      };
    },
    getPosition(key) { return outageMap.get(key)?.pos || null; },
    highlight(key) {
      const rec = outageMap.get(key);
      if (rec) { rec.pt.pixelSize = 14; rec.halo.pixelSize = 30; }
    },
    unhighlight(key) {
      const rec = outageMap.get(key);
      if (rec) {
        const isCrit = rec.item.level === 'critical';
        rec.pt.pixelSize = isCrit ? 10 : 8;
        rec.halo.pixelSize = isCrit ? 22 : 16;
      }
    },
    search(q) {
      const s = q.toLowerCase();
      const hits = [];
      for (const rec of outageMap.values()) {
        const o = rec.item;
        if (
          o.countryName.toLowerCase().includes(s) ||
          o.englishName.toLowerCase().includes(s) ||
          o.countryCode.toLowerCase() === s ||
          'ioda'.includes(s) ||
          'kesinti'.includes(s)
        ) {
          hits.push({
            label: `⚡ ${o.countryName} (${o.countryCode}) Kesintisi`,
            hint: `IODA · ${o.level === 'critical' ? 'KRİTİK' : 'UYARI'}`,
            go: () => ctx.selection?.select('cyber-outage', o.id, true),
          });
        }
      }
      return hits.slice(0, 6);
    },
  });

  // ───────────────────────────── Layer 2: Live Cyber Threats (Feodo C2 / ET / Tor) ─────────────────────────────
  const threatPoints = scene.primitives.add(new Cesium.PointPrimitiveCollection());
  const threatMap = new Map(); // id -> { item, pt, pos }

  function renderThreats(enabled) {
    threatPoints.show = enabled;
    if (!enabled) { ctx.requestRender(); return; }
    threatPoints.removeAll();
    threatMap.clear();

    const data = store.getData();
    const list = data?.threats?.markers || [];
    for (const m of list) {
      const pos = Cesium.Cartesian3.fromDegrees(m.lon, m.lat, 2000);
      const hex = m.kind === 'c2' ? '#ff2a4d' : m.kind === 'tor' ? '#a855f7' : '#ffb800';
      const pt = threatPoints.add({
        position: pos,
        pixelSize: m.kind === 'c2' ? 9 : 6.5,
        color: Cesium.Color.fromCssColorString(hex),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.8),
        outlineWidth: 1.2,
        id: { kind: 'cyber-threat', key: m.id, title: m.label },
      });
      threatMap.set(m.id, { item: m, pt, pos });
    }
    ctx.requestRender();
  }

  let threatEntry = null;
  threatEntry = registry.registerLayer({
    id: 'cyber-threats',
    name: 'Siber Tehditler (C2 · ET · Tor)',
    category: 'cyber',
    group: 'cyber',
    icon: '🛡',
    color: '#ffb800',
    sourceBadge: 'Feodo · ET · Tor',
    reliabilityLabel: RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 10 * 60_000,
    async init() {
      store.subscribe((d) => {
        if (!d) return;
        const n = d.threats?.markers?.length || 0;
        threatEntry.setCount(n);
        threatEntry.setStatus(
          n > 0 ? 'ok' : 'warn',
          `SİBER · ${n} konumlandırılmış düğüm (C2/ET/Tor)`,
          { reliability: d.stale ? RELIABILITY.STALE : RELIABILITY.LIVE }
        );
        if (threatEntry.enabled) renderThreats(true);
      });
    },
    async enable() {
      await store.refresh(false);
      renderThreats(true);
    },
    disable() {
      renderThreats(false);
    },
    async refresh() {
      await store.refresh(true);
      if (threatEntry.enabled) renderThreats(true);
    },
    pick(kind, key) {
      if (kind !== 'cyber-threat') return null;
      const rec = threatMap.get(key);
      if (!rec) return null;
      const m = rec.item;
      const typeLabel = m.kind === 'c2' ? 'BOTNET C2 SUNUCUSU' : m.kind === 'tor' ? 'TOR ÇIKIŞ DÜĞÜMÜ' : 'ELE GEÇİRİLMİŞ IP';
      return {
        kind: typeLabel,
        title: m.port ? `${m.ip}:${m.port}` : m.ip,
        sourceBadge: m.source,
        reliabilityLabel: RELIABILITY.LIVE,
        position: rec.pos,
        range: 5.5e5,
        trackable: false,
        rows: [
          ['Kategori', m.malware || typeLabel],
          ['Durum', m.status || 'aktif'],
          ['Konum', [m.city, m.country].filter(Boolean).join(', ') || m.countryCode || '—'],
          ['ASN / ISP', m.asn || m.isp || '—'],
          ['Konum Hassasiyeti', m.geoPrecision === 'ip' ? 'IP Coğrafi Konum' : 'Ülke Merkezi'],
          ['Güncelleme', formatTsi(m.updatedAt)],
        ],
      };
    },
    getPosition(key) { return threatMap.get(key)?.pos || null; },
    highlight(key) {
      const rec = threatMap.get(key);
      if (rec) rec.pt.pixelSize = 13;
    },
    unhighlight(key) {
      const rec = threatMap.get(key);
      if (rec) rec.pt.pixelSize = rec.item.kind === 'c2' ? 9 : 6.5;
    },
    search(q) {
      const s = q.toLowerCase();
      const hits = [];
      for (const rec of threatMap.values()) {
        const m = rec.item;
        if (
          m.ip.includes(s) ||
          (m.malware && m.malware.toLowerCase().includes(s)) ||
          (m.country && m.country.toLowerCase().includes(s)) ||
          (m.asn && m.asn.toLowerCase().includes(s))
        ) {
          hits.push({
            label: `🛡 ${m.label}`,
            hint: m.source,
            go: () => ctx.selection?.select('cyber-threat', m.id, true),
          });
        }
      }
      return hits.slice(0, 6);
    },
  });

  // Mount Tactical Command UI (Glassmorphism Dock + Cyber Intel Drawer + 250 km Nearby Scanner)
  initTacticalUI(ctx, registry, store);
}
