// GeoPol · Canlı Kriz & Çatışma Akışı Katmanı (GDELT 2.0 15dk + ReliefWeb RSS/API)
const SEV_COLOR = {
  critical: '#ff3b5c',
  high: '#ff8c00',
  medium: '#ffd166',
};

function fmtTsi(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      timeZone: 'Europe/Istanbul',
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(d) + ' TSİ';
  } catch { return d.toLocaleString('tr-TR'); }
}

export function createConflictsLayer(ctx, onData) {
  const { Cesium, scene, escapeHtml, fmt } = ctx;
  const byId = new Map();
  let points = null, labels = null;
  let enabled = false, entry = null, lastData = null;

  function ensureCollections() {
    if (points) return;
    points = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
  }

  function setVisible(on) {
    if (points) points.show = on;
    if (labels) labels.show = on;
    ctx.requestRender();
  }

  function render(data) {
    ensureCollections();
    points.removeAll();
    labels.removeAll();
    byId.clear();

    const events = data?.events || [];
    for (const ev of events) {
      if (typeof ev.lat !== 'number' || typeof ev.lon !== 'number') continue;
      byId.set(ev.id, ev);
      const pos = Cesium.Cartesian3.fromDegrees(ev.lon, ev.lat);
      const color = Cesium.Color.fromCssColorString(SEV_COLOR[ev.severity] || '#ffd166');
      const id = { kind: 'geopol-conflict', key: ev.id };
      points.add({
        position: pos,
        pixelSize: ev.severity === 'critical' ? 9 : ev.severity === 'high' ? 7 : 5.5,
        color,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 1.5,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        id,
      });
      if (ev.severity === 'critical' && ev.mentions >= 10) {
        labels.add({
          position: pos,
          text: `${ev.eventTypeTr.toUpperCase()} · ${ev.iso2 || ev.location.slice(0, 14)}`,
          font: 'bold 10px sans-serif',
          fillColor: color,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(10, 0),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 5.5e6),
          id,
        });
      }
    }
    setVisible(enabled);
  }

  async function refresh() {
    if (!enabled) return;
    const url = ctx.api('/api/alerts?mode=geopol&feed=conflicts');
    if (!url) {
      entry?.setStatus('warn', 'KRİZ · Statik modda /api yok');
      return;
    }
    try {
      entry?.setStatus('', 'KRİZ · GDELT 2.0 + ReliefWeb yükleniyor…');
      const d = await ctx.fetchJSON(url, { timeoutMs: 20000, retries: 1, source: 'geopol-conflicts' });
      lastData = d;
      if (typeof onData === 'function') onData(d);
      render(d);
      entry?.setCount(d.counts?.events || 0);
      const rel = d.degraded ? ctx.RELIABILITY.DELAYED : ctx.RELIABILITY.LIVE;
      entry?.setStatus(d.degraded ? 'warn' : 'ok',
        `KRİZ · GDELT ${fmt(d.counts?.events || 0)} olay · ReliefWeb ${fmt(d.counts?.reports || 0)} rapor`,
        { reliabilityLabel: rel }
      );
    } catch (err) {
      entry?.setStatus('err', 'KRİZ · veri alınamadı: ' + (err?.message || err));
    }
  }

  return {
    init(_ctx, e) { entry = e; },
    async enable() { enabled = true; await refresh(); },
    disable() { enabled = false; setVisible(false); entry?.setStatus('', 'KRİZ · kapalı'); },
    refresh,
    getData: () => lastData,
    count: () => (enabled ? byId.size : 0),
    getPosition: (key) => {
      const ev = byId.get(key);
      return ev ? Cesium.Cartesian3.fromDegrees(ev.lon, ev.lat) : null;
    },
    pick(kind, key) {
      if (kind !== 'geopol-conflict') return null;
      const ev = byId.get(key);
      if (!ev) return null;
      const esc = (s) => escapeHtml(String(s ?? ''));
      const actors = [ev.actor1, ev.actor2].filter(Boolean).join(' → ') || 'Belirtilmemiş';
      const rows = [
        ['Olay Türü', `${esc(ev.eventTypeTr)} (CAMEO ${esc(ev.eventCode)} · Quad ${ev.quadClass})`],
        ['Aktörler', esc(actors)],
        ['Konum', `${esc(ev.location)} (${ev.lat.toFixed(3)}, ${ev.lon.toFixed(3)})`],
        ['Goldstein / Ton', `${ev.goldstein ?? '—'} / ${ev.tone ?? '—'}`],
        ['Anılma Sayısı', fmt(ev.mentions)],
        ['GDELT Dilimi', fmtTsi(lastData?.sources?.gdelt?.slotIso)],
      ];
      if (ev.sourceUrl) {
        rows.push(['Haber Kaynağı', `<a href="${esc(ev.sourceUrl)}" target="_blank" rel="noopener">Kaynağa git ↗</a>`]);
      }
      return {
        kind: 'JEOPOLİTİK KRİZ · GDELT 2.0',
        title: `${ev.eventTypeTr} — ${ev.location}`,
        sourceBadge: 'GDELT 2.0 (15 dk)',
        reliabilityLabel: ctx.RELIABILITY.LIVE,
        position: Cesium.Cartesian3.fromDegrees(ev.lon, ev.lat),
        range: 650000,
        rows,
      };
    },
  };
}
