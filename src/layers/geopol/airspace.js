// GeoPol · Hava Sahası Çatışma Bölgeleri (EASA CZIB) + FAA TFR + Seyahat Uyarıları
export function createAirspaceLayer(ctx, onData) {
  const { Cesium, scene, escapeHtml, fmt } = ctx;
  const byId = new Map();
  let points = null, rings = null, labels = null;
  let enabled = false, entry = null, lastData = null;

  function ensureCollections() {
    if (points) return;
    points = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    rings = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
  }

  function setVisible(on) {
    if (points) points.show = on;
    if (rings) rings.show = on;
    if (labels) labels.show = on;
    ctx.requestRender();
  }

  function render(data) {
    ensureCollections();
    points.removeAll();
    rings.removeAll();
    labels.removeAll();
    byId.clear();

    const czibs = data?.czibs || [];
    for (const c of czibs) {
      if (typeof c.lat !== 'number' || typeof c.lon !== 'number') continue;
      byId.set(c.id, c);
      const pos = Cesium.Cartesian3.fromDegrees(c.lon, c.lat);
      const id = { kind: 'geopol-czib', key: c.id };
      const col = Cesium.Color.fromCssColorString('#f43f5e');
      points.add({
        position: pos,
        pixelSize: 9,
        color: col,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 1.5,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        id,
      });
      rings.add({
        position: pos,
        pixelSize: 24,
        color: col.withAlpha(0.12),
        outlineColor: col.withAlpha(0.85),
        outlineWidth: 1.6,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        id,
      });
      labels.add({
        position: pos,
        text: `CZIB · ${(c.country || c.name).slice(0, 22).toUpperCase()}`,
        font: 'bold 10px sans-serif',
        fillColor: Cesium.Color.fromCssColorString('#fda4af'),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(14, 0),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 9e6),
        id,
      });
    }
    setVisible(enabled);
  }

  async function refresh() {
    if (!enabled) return;
    const url = ctx.api('/api/alerts?mode=geopol&feed=airspace');
    if (!url) {
      entry?.setStatus('warn', 'HAVA SAHASI · Statik modda /api yok');
      return;
    }
    try {
      entry?.setStatus('', 'HAVA SAHASI · EASA CZIB & uyarılar yükleniyor…');
      const d = await ctx.fetchJSON(url, { timeoutMs: 20000, retries: 1, source: 'geopol-airspace' });
      lastData = d;
      if (typeof onData === 'function') onData(d);
      render(d);
      entry?.setCount(d.counts?.activeCzibs || 0);
      entry?.setStatus(d.degraded ? 'warn' : 'ok',
        `HAVA SAHASI · ${fmt(d.counts?.activeCzibs || 0)} aktif CZIB · ${fmt(d.counts?.faaTfrs || 0)} FAA TFR`,
        { reliabilityLabel: ctx.RELIABILITY.LIVE }
      );
    } catch (err) {
      entry?.setStatus('err', 'HAVA SAHASI · veri alınamadı: ' + (err?.message || err));
    }
  }

  return {
    init(_ctx, e) { entry = e; },
    async enable() { enabled = true; await refresh(); },
    disable() { enabled = false; setVisible(false); entry?.setStatus('', 'HAVA SAHASI · kapalı'); },
    refresh,
    getData: () => lastData,
    count: () => (enabled ? byId.size : 0),
    getPosition: (key) => {
      const c = byId.get(key);
      return c ? Cesium.Cartesian3.fromDegrees(c.lon, c.lat) : null;
    },
    pick(kind, key) {
      if (kind !== 'geopol-czib') return null;
      const c = byId.get(key);
      if (!c) return null;
      const esc = (s) => escapeHtml(String(s ?? ''));
      return {
        kind: 'HAVA SAHASI ÇATIŞMA BÖLGESİ · EASA CZIB',
        title: c.name,
        sourceBadge: 'EASA CZIB (Resmî)',
        reliabilityLabel: ctx.RELIABILITY.LIVE,
        position: Cesium.Cartesian3.fromDegrees(c.lon, c.lat),
        range: 1800000,
        rows: [
          ['Durum', 'AKTİF Çatışma Bölgesi Bilgi Bülteni'],
          ['Etkilenen Ülke/Bölge', esc(c.country || '—')],
          ['Geçerlilik Sonu', esc(c.validUntil || '—')],
          ['Son Güncelleme', esc(c.updated || c.issuedDate || '—')],
          ['Konum Kaynağı', c.coordSource === 'easa' ? 'EASA koordinatı' : 'Ülke merkezi (yaklaşık)'],
          ['Resmî Kaynak', `<a href="${esc(c.url)}" target="_blank" rel="noopener">EASA CZIB Portalı ↗</a>`],
        ],
      };
    },
  };
}
