// PeeringDB Küresel İnternet Değişim Noktaları (IXP) katmanı.
// Kaynak: /api/maritime?mode=ixp (PeeringDB Public API: ix ⨝ ixfac ⨝ fac).
export function createIxpLayer(ctx) {
  const { Cesium, scene } = ctx;
  const byId = new Map();
  let points = null, labels = null;
  let enabled = false, loaded = false, entry = null, filterQ = '';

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

  function redraw() {
    ensureCollections();
    points.removeAll(); labels.removeAll();
    const q = filterQ.trim().toLowerCase();
    let shown = 0;
    for (const ix of byId.values()) {
      if (q && !(`${ix.name} ${ix.city} ${ix.country}`.toLowerCase().includes(q))) continue;
      shown++;
      const pos = Cesium.Cartesian3.fromDegrees(ix.lon, ix.lat);
      const id = { kind: 'm-ixp', key: String(ix.id) };
      const major = ix.netCount >= 100;
      const color = ix.netCount >= 300 ? '#ff6bff' : (major ? '#c77dff' : '#7b8cde');
      points.add({
        position: pos,
        pixelSize: ix.netCount >= 300 ? 9 : (major ? 7 : 5),
        color: Cesium.Color.fromCssColorString(color),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 1,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        id,
      });
      if (ix.netCount >= 200 || (q && shown <= 40)) {
        labels.add({
          position: pos,
          text: ix.name,
          font: '11px sans-serif',
          fillColor: Cesium.Color.fromCssColorString('#e0aaff'),
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(10, 0),
          horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, q ? 2.5e7 : 8e6),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          id,
        });
      }
    }
    entry?.setCount(shown);
    ctx.requestRender();
  }

  async function load() {
    if (loaded && byId.size > 0) return;
    entry?.setStatus('busy', 'IXP · PeeringDB yükleniyor…');
    try {
      const d = await ctx.fetchJSON('/api/maritime?mode=ixp', { timeoutMs: 25000, retries: 1, source: 'peeringdb-ix' });
      if (!d || !d.ok || !Array.isArray(d.rows)) throw new Error(d?.error || 'geçersiz yanıt');
      byId.clear();
      const f = d.fields;
      for (const r of d.rows) {
        const o = {}; f.forEach((k, i) => { o[k] = r[i]; });
        if (!Number.isFinite(o.lon) || !Number.isFinite(o.lat)) continue;
        byId.set(String(o.id), o);
      }
      loaded = true;
      redraw();
      entry?.setStatus('ok', `IXP · ${byId.size} nokta (PeeringDB)`, { reliabilityLabel: ctx.RELIABILITY.OPEN_DATA });
    } catch (e) {
      entry?.setStatus('err', 'IXP · erişilemiyor (' + (e?.message || e) + ')');
    }
  }

  async function enable() {
    enabled = true;
    ensureCollections();
    setVisible(true);
    await load();
  }

  function disable() {
    enabled = false;
    setVisible(false);
    entry?.setStatus('', 'IXP · kapalı');
  }

  function init(_ctx, e) {
    entry = e;
    const wrap = document.querySelector('[data-layer-id="' + e.id + '"]');
    const inp = wrap?.querySelector('[data-ixp-filter]');
    inp?.addEventListener('input', () => {
      filterQ = inp.value || '';
      if (enabled && loaded) redraw();
    });
  }

  const esc = (s) => ctx.escapeHtml(String(s ?? ''));
  function pick(kind, key) {
    if (kind !== 'm-ixp') return null;
    const ix = byId.get(String(key));
    if (!ix) return null;
    const web = ix.website ? `<a href="${esc(ix.website.startsWith('http') ? ix.website : 'https://' + ix.website)}" target="_blank" rel="noopener">${esc(ix.website)}</a>` : '—';
    return {
      kind: 'İNTERNET DEĞİŞİM NOKTASI (IXP)',
      title: ix.name,
      sourceBadge: 'PeeringDB',
      reliabilityLabel: ctx.RELIABILITY.OPEN_DATA,
      position: Cesium.Cartesian3.fromDegrees(ix.lon, ix.lat),
      range: 120000,
      rows: [
        ['Şehir / Ülke', esc([ix.city, ix.country].filter(Boolean).join(', ') || '—')],
        ['Bölge', esc(ix.region || '—')],
        ['Bağlı Ağ (ASN)', String(ix.netCount)],
        ['Tesis Sayısı', String(ix.facCount)],
        ['IPv6 Desteği', ix.ipv6 ? 'Evet' : 'Belirtilmemiş'],
        ['Web', web],
        ['Koordinat', `${ix.lat.toFixed(4)}, ${ix.lon.toFixed(4)}`],
        ['Kaynak', 'PeeringDB Public API (canlı)'],
      ],
    };
  }

  function getPosition(kind, key) {
    if (kind !== 'm-ixp') return null;
    const ix = byId.get(String(key));
    return ix ? Cesium.Cartesian3.fromDegrees(ix.lon, ix.lat) : null;
  }

  function search(q) {
    const s = q.trim().toLowerCase();
    if (!s || !byId.size) return [];
    const out = [];
    for (const ix of byId.values()) {
      if (`${ix.name} ${ix.city} ${ix.country}`.toLowerCase().includes(s)) {
        out.push({ kind: 'm-ixp', key: String(ix.id), label: `${ix.name} (${ix.country || 'IXP'}) · ${ix.netCount} ASN`, position: Cesium.Cartesian3.fromDegrees(ix.lon, ix.lat) });
        if (out.length >= 12) break;
      }
    }
    return out;
  }

  return {
    init, enable, disable, pick, getPosition, search,
    count: () => byId.size,
    subHtml: `<div style="display:flex;gap:4px;margin-top:4px"><input data-ixp-filter type="search" placeholder="IXP / şehir / ülke (örn. TR, DE-CIX)…" style="width:100%;font:inherit;font-size:10px;background:rgba(0,0,0,.35);border:1px solid var(--line);color:var(--fg);padding:2px 6px"></div>`,
  };
}
