// Küresel Büyük Limanlar katmanı — Natural Earth 10m Ports (1.081 doğrulanmış liman).
// Kaynak: /api/maritime?mode=ports → yoksa doğrudan Natural Earth GeoJSON.
const NE_PORTS_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_ports.geojson';

export function createPortsLayer(ctx) {
  const { Cesium, scene, viewer } = ctx;
  const byId = new Map();
  let points = null, labels = null;
  let enabled = false, loaded = false, entry = null, filterQ = '', onlyMajor = false;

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
    for (const p of byId.values()) {
      if (onlyMajor && p.scalerank > 5) continue;
      if (q && !p.name.toLowerCase().includes(q)) continue;
      shown++;
      const pos = Cesium.Cartesian3.fromDegrees(p.lon, p.lat);
      const id = { kind: 'm-port', key: String(p.id) };
      const tier1 = p.scalerank <= 3;
      const tier2 = p.scalerank <= 5;
      points.add({
        position: pos,
        pixelSize: tier1 ? 8 : (tier2 ? 6 : 4.5),
        color: Cesium.Color.fromCssColorString(tier1 ? '#38bdf8' : (tier2 ? '#0ea5e9' : '#7dd3fc')),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 1,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        id,
      });
      if (tier1 || (q && shown <= 40)) {
        labels.add({
          position: pos,
          text: p.name,
          font: '11px sans-serif',
          fillColor: Cesium.Color.fromCssColorString('#bae6fd'),
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(9, 0),
          horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, q ? 2.5e7 : 7e6),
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
    entry?.setStatus('busy', 'LİMANLAR · yükleniyor…');
    try {
      let rows = null, fields = null;
      if (!ctx.STATIC) {
        try {
          const d = await ctx.fetchJSON('/api/maritime?mode=ports', { timeoutMs: 20000, retries: 1, source: 'ne-ports' });
          if (d && d.ok && Array.isArray(d.rows)) { rows = d.rows; fields = d.fields; }
        } catch {}
      }
      if (!rows) {
        const geo = await ctx.fetchJSON(NE_PORTS_URL, { timeoutMs: 20000, retries: 1, source: 'ne-ports' });
        fields = ['id', 'name', 'lon', 'lat', 'scalerank', 'website'];
        rows = [];
        for (const f of geo.features || []) {
          const c = f.geometry?.coordinates;
          const pr = f.properties || {};
          if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1]) || !pr.name) continue;
          rows.push([pr.ne_id || rows.length + 1, String(pr.name).trim(), c[0], c[1], Number.isFinite(pr.scalerank) ? pr.scalerank : 8, pr.website || '']);
        }
      }
      byId.clear();
      for (const r of rows) {
        const o = {}; fields.forEach((k, i) => { o[k] = r[i]; });
        byId.set(String(o.id), o);
      }
      loaded = true;
      redraw();
      entry?.setStatus('ok', `LİMANLAR · ${byId.size} küresel liman (Natural Earth)`, { reliabilityLabel: ctx.RELIABILITY.OPEN_DATA });
    } catch (e) {
      entry?.setStatus('err', 'LİMANLAR · erişilemiyor (' + (e?.message || e) + ')');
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
    entry?.setStatus('', 'LİMANLAR · kapalı');
  }

  function init(_ctx, e) {
    entry = e;
    const wrap = document.querySelector('[data-layer-id="' + e.id + '"]');
    wrap?.querySelector('[data-port-filter]')?.addEventListener('input', (ev) => {
      filterQ = ev.target.value || '';
      if (enabled && loaded) redraw();
    });
    wrap?.querySelector('[data-port-major]')?.addEventListener('change', (ev) => {
      onlyMajor = !!ev.target.checked;
      if (enabled && loaded) redraw();
    });
    wrap?.querySelector('[data-port-tr]')?.addEventListener('click', async (ev) => {
      ev.preventDefault();
      if (!enabled) await ctx.registry.enable(e.id);
      viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(32.5, 39.0, 2200000), duration: 1.8 });
    });
  }

  const esc = (s) => ctx.escapeHtml(String(s ?? ''));
  function pick(kind, key) {
    if (kind !== 'm-port') return null;
    const p = byId.get(String(key));
    if (!p) return null;
    const tier = p.scalerank <= 3 ? 'Küresel Ana Liman (Tier 1)' : (p.scalerank <= 5 ? 'Bölgesel Büyük Liman (Tier 2)' : 'Ticari / Kıyı Limanı');
    const web = p.website ? `<a href="${esc(p.website.startsWith('http') ? p.website : 'https://' + p.website)}" target="_blank" rel="noopener">${esc(p.website)}</a>` : '—';
    return {
      kind: 'DENİZ LİMANI',
      title: p.name,
      sourceBadge: 'Natural Earth',
      reliabilityLabel: ctx.RELIABILITY.OPEN_DATA,
      position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat),
      range: 90000,
      rows: [
        ['Ölçek Sınıfı', `${tier} (rank ${p.scalerank})`],
        ['Koordinat', `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`],
        ['Web', web],
        ['Kaynak', 'Natural Earth 10m Ports (Public Domain)'],
      ],
    };
  }

  function getPosition(kind, key) {
    if (kind !== 'm-port') return null;
    const p = byId.get(String(key));
    return p ? Cesium.Cartesian3.fromDegrees(p.lon, p.lat) : null;
  }

  function search(q) {
    const s = q.trim().toLowerCase();
    if (!s || !byId.size) return [];
    const out = [];
    for (const p of byId.values()) {
      if (p.name.toLowerCase().includes(s)) {
        out.push({ kind: 'm-port', key: String(p.id), label: `${p.name} (Liman · rank ${p.scalerank})`, position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat) });
        if (out.length >= 12) break;
      }
    }
    return out;
  }

  const btn = 'font:inherit;font-size:10px;background:transparent;border:1px solid var(--line);color:#7dd3fc;padding:2px 6px;cursor:pointer';
  return {
    init, enable, disable, pick, getPosition, search,
    count: () => byId.size,
    subHtml: `<div style="display:flex;gap:4px;align-items:center;margin-top:4px;flex-wrap:wrap">
      <input data-port-filter type="search" placeholder="Liman ara (örn. Mersin, Rotterdam)…" style="flex:1;min-width:120px;font:inherit;font-size:10px;background:rgba(0,0,0,.35);border:1px solid var(--line);color:var(--fg);padding:2px 6px">
      <label style="font-size:10px;display:flex;align-items:center;gap:3px;cursor:pointer"><input data-port-major type="checkbox">Ana</label>
      <button data-port-tr style="${btn}">TR</button>
    </div>`,
  };
}
