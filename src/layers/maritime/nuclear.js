// Küresel Nükleer Tesisler katmanı — WRI GPPD + IAEA PRIS (Akkuyu NGS dahil).
const REGIONAL_CC = new Set(['TUR', 'ARM', 'BGR', 'ROU', 'UKR', 'IRN', 'EGY', 'ARE', 'RUS']);

export function createNuclearLayer(ctx) {
  const { Cesium, scene } = ctx;
  const byId = new Map();
  let points = null, labels = null;
  let enabled = false, loaded = false, entry = null, filterQ = '', statusFilter = 'ALL';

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

  function isConstruction(p) {
    return String(p.status || '').toLowerCase().includes('inşa');
  }

  function redraw() {
    ensureCollections();
    points.removeAll();
    labels.removeAll();
    const q = filterQ.trim().toLowerCase();
    let shown = 0;
    for (const p of byId.values()) {
      const constr = isConstruction(p);
      if (statusFilter === 'OP' && constr) continue;
      if (statusFilter === 'CONSTR' && !constr) continue;
      if (q && !(`${p.name} ${p.country} ${p.cc} ${p.reactor} ${p.status}`.toLowerCase().includes(q))) continue;
      shown++;
      const pos = Cesium.Cartesian3.fromDegrees(p.lon, p.lat);
      const id = { kind: 'm-nuclear', key: String(p.id) };
      const col = constr ? '#ff4d6d' : '#ffbe0b';
      const isTurkey = p.cc === 'TUR';
      points.add({
        position: pos,
        pixelSize: isTurkey ? 10 : (constr ? 8.5 : (p.mw >= 3000 ? 8 : 6.5)),
        color: Cesium.Color.fromCssColorString(col),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 1.5,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        id,
      });
      if (isTurkey || constr || p.mw >= 3500 || (REGIONAL_CC.has(p.cc) && p.mw >= 1000) || (q && shown <= 30)) {
        labels.add({
          position: pos,
          text: `☢ ${p.name}`,
          font: isTurkey ? '600 11.5px sans-serif' : '11px sans-serif',
          fillColor: Cesium.Color.fromCssColorString(col),
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(10, 0),
          horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, isTurkey || q ? 1.8e7 : 5.5e6),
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
    entry?.setStatus('busy', 'NÜKLEER · WRI + IAEA PRIS yükleniyor…');
    try {
      const d = await ctx.fetchJSON('/api/maritime?mode=nuclear', { timeoutMs: 25000, retries: 1, source: 'wri-iaea' });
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
      entry?.setStatus('ok', `NÜKLEER · ${byId.size} tesis (WRI + IAEA PRIS)`, { reliabilityLabel: ctx.RELIABILITY.OPEN_DATA });
    } catch (e) {
      entry?.setStatus('err', 'NÜKLEER · erişilemiyor (' + (e?.message || e) + ')');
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
    entry?.setStatus('', 'NÜKLEER · kapalı');
  }

  function init(_ctx, e) {
    entry = e;
    const wrap = document.querySelector('[data-layer-id="' + e.id + '"]');
    wrap?.querySelector('[data-nuc-filter]')?.addEventListener('input', (ev) => {
      filterQ = ev.target.value || '';
      if (enabled && loaded) redraw();
    });
    wrap?.querySelector('[data-nuc-status]')?.addEventListener('change', (ev) => {
      statusFilter = ev.target.value || 'ALL';
      if (enabled && loaded) redraw();
    });
  }

  const esc = (s) => ctx.escapeHtml(String(s ?? ''));
  function pick(kind, key) {
    if (kind !== 'm-nuclear') return null;
    const p = byId.get(String(key));
    if (!p) return null;
    return {
      kind: 'NÜKLEER TESİS · IAEA / WRI',
      title: p.name,
      sourceBadge: p.src || 'WRI + IAEA PRIS',
      reliabilityLabel: ctx.RELIABILITY.OPEN_DATA,
      position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat),
      range: 90000,
      rows: [
        ['Durum', esc(p.status || 'İşletmede')],
        ['Reaktör / Tip', esc(p.reactor || 'Nükleer Reaktör')],
        ['Kurulu Güç', p.mw ? `${Number(p.mw).toLocaleString('tr-TR')} MW` : '—'],
        ['Ülke', esc(`${p.country || '—'} (${p.cc || ''})`)],
        ['İşletmeci', esc(p.owner || '—')],
        ['Devreye Alım', p.year ? String(p.year) : 'Planlanan / İnşa'],
        ['Koordinat', `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`],
        ['Kaynak', esc(p.src === 'IAEA PRIS' ? 'IAEA PRIS (Power Reactor Information System)' : 'WRI Global Power Plant Database (CC BY 4.0)')],
      ],
    };
  }

  function getPosition(kind, key) {
    if (kind !== 'm-nuclear') return null;
    const p = byId.get(String(key));
    return p ? Cesium.Cartesian3.fromDegrees(p.lon, p.lat) : null;
  }

  function search(q) {
    const s = q.trim().toLowerCase();
    if (!s || !byId.size) return [];
    const out = [];
    for (const p of byId.values()) {
      if (`${p.name} ${p.country} ${p.cc} ${p.reactor} ${p.status}`.toLowerCase().includes(s)) {
        out.push({ kind: 'm-nuclear', key: String(p.id), label: `☢ ${p.name} (${p.mw} MW)`, position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat) });
        if (out.length >= 12) break;
      }
    }
    return out;
  }

  return {
    init, enable, disable, pick, getPosition, search,
    count: () => byId.size,
    subHtml: `<div style="display:flex;gap:4px;margin-top:4px">
      <input data-nuc-filter type="search" placeholder="Santral / ülke (örn. Akkuyu, Turkey)…" style="flex:1;font:inherit;font-size:10px;background:rgba(0,0,0,.35);border:1px solid var(--line);color:var(--fg);padding:2px 6px">
      <select data-nuc-status style="font:inherit;font-size:10px;background:rgba(0,0,0,.45);border:1px solid var(--line);color:var(--fg);padding:2px 4px">
        <option value="ALL">Tümü</option>
        <option value="OP">İşletmede</option>
        <option value="CONSTR">İnşa</option>
      </select>
    </div>`,
  };
}
