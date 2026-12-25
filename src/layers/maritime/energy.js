// Küresel Stratejik Enerji Santralleri katmanı — WRI Global Power Plant Database.
// Kapsam: Tüm nükleer santraller + küresel >=1000 MW + Türkiye >=250 MW (~1.689 tesis).
const FUEL_COLOR = {
  Nuclear: '#ff4d6d',
  Gas: '#22d3ee',
  Hydro: '#3b82f6',
  Oil: '#fb923c',
  Coal: '#94a3b8',
  Solar: '#facc15',
  Wind: '#4ade80',
};

export function createEnergyLayer(ctx) {
  const { Cesium, scene } = ctx;
  const byId = new Map();
  let points = null, labels = null;
  let enabled = false, loaded = false, entry = null, filterQ = '', fuelFilter = 'ALL';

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
      if (fuelFilter !== 'ALL' && p.fuel !== fuelFilter) continue;
      if (q && !(`${p.name} ${p.country} ${p.cc} ${p.fuel}`.toLowerCase().includes(q))) continue;
      shown++;
      const pos = Cesium.Cartesian3.fromDegrees(p.lon, p.lat);
      const id = { kind: 'm-energy', key: String(p.id) };
      const col = FUEL_COLOR[p.fuel] || '#cbd5e1';
      const isNuc = p.fuel === 'Nuclear';
      points.add({
        position: pos,
        pixelSize: isNuc ? 8 : (p.mw >= 3000 ? 7.5 : 5.5),
        color: Cesium.Color.fromCssColorString(col),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: isNuc ? 1.5 : 1,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        id,
      });
      if ((isNuc && p.mw >= 2500) || p.mw >= 5000 || (q && shown <= 35)) {
        labels.add({
          position: pos,
          text: `${p.name} (${p.mw} MW)`,
          font: '11px sans-serif',
          fillColor: Cesium.Color.fromCssColorString(col),
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(9, 0),
          horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, q ? 2.5e7 : 6e6),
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
    entry?.setStatus('busy', 'ENERJİ · WRI GPPD yükleniyor…');
    try {
      const d = await ctx.fetchJSON('/api/maritime?mode=energy', { timeoutMs: 25000, retries: 1, source: 'wri-gppd' });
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
      entry?.setStatus('ok', `ENERJİ · ${byId.size} stratejik santral (WRI)`, { reliabilityLabel: ctx.RELIABILITY.OPEN_DATA });
    } catch (e) {
      entry?.setStatus('err', 'ENERJİ · erişilemiyor (' + (e?.message || e) + ')');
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
    entry?.setStatus('', 'ENERJİ · kapalı');
  }

  function init(_ctx, e) {
    entry = e;
    const wrap = document.querySelector('[data-layer-id="' + e.id + '"]');
    wrap?.querySelector('[data-en-filter]')?.addEventListener('input', (ev) => {
      filterQ = ev.target.value || '';
      if (enabled && loaded) redraw();
    });
    wrap?.querySelector('[data-en-fuel]')?.addEventListener('change', (ev) => {
      fuelFilter = ev.target.value || 'ALL';
      if (enabled && loaded) redraw();
    });
  }

  const esc = (s) => ctx.escapeHtml(String(s ?? ''));
  function pick(kind, key) {
    if (kind !== 'm-energy') return null;
    const p = byId.get(String(key));
    if (!p) return null;
    return {
      kind: `ENERJİ SANTRALİ · ${p.fuel.toUpperCase()}`,
      title: p.name,
      sourceBadge: 'WRI GPPD',
      reliabilityLabel: ctx.RELIABILITY.OPEN_DATA,
      position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat),
      range: 110000,
      rows: [
        ['Yakıt / Tür', esc(p.fuel)],
        ['Kurulu Güç', `${p.mw.toLocaleString('tr-TR')} MW`],
        ['Ülke', esc(`${p.country || '—'} (${p.cc || ''})`)],
        ['İşletmeci', esc(p.owner || '—')],
        ['Devreye Alım', p.year ? String(p.year) : '—'],
        ['Koordinat', `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`],
        ['Kaynak', 'WRI Global Power Plant Database (CC BY 4.0)'],
      ],
    };
  }

  function getPosition(kind, key) {
    if (kind !== 'm-energy') return null;
    const p = byId.get(String(key));
    return p ? Cesium.Cartesian3.fromDegrees(p.lon, p.lat) : null;
  }

  function search(q) {
    const s = q.trim().toLowerCase();
    if (!s || !byId.size) return [];
    const out = [];
    for (const p of byId.values()) {
      if (`${p.name} ${p.country} ${p.cc} ${p.fuel}`.toLowerCase().includes(s)) {
        out.push({ kind: 'm-energy', key: String(p.id), label: `${p.name} (${p.fuel} · ${p.mw} MW)`, position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat) });
        if (out.length >= 12) break;
      }
    }
    return out;
  }

  return {
    init, enable, disable, pick, getPosition, search,
    count: () => byId.size,
    subHtml: `<div style="display:flex;gap:4px;margin-top:4px">
      <input data-en-filter type="search" placeholder="Santral / ülke (örn. Turkey, Nuclear)…" style="flex:1;font:inherit;font-size:10px;background:rgba(0,0,0,.35);border:1px solid var(--line);color:var(--fg);padding:2px 6px">
      <select data-en-fuel style="font:inherit;font-size:10px;background:rgba(0,0,0,.45);border:1px solid var(--line);color:var(--fg);padding:2px 4px">
        <option value="ALL">Tümü</option>
        <option value="Nuclear">Nükleer</option>
        <option value="Gas">Doğalgaz</option>
        <option value="Hydro">Hidro</option>
        <option value="Coal">Kömür</option>
        <option value="Oil">Petrol</option>
      </select>
    </div>`,
  };
}
