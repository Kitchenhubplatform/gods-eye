// Denizaltı internet kabloları + iniş noktaları (TeleGeography Submarine Cable Map, CC BY-NC-SA 3.0).
// Paketli veri: public/data/cables.geojson, public/data/landing-points.json.
// Zengin detay (sahipler, uzunluk, RFS, iniş noktaları / ülke, bağlı kablolar): /api/maritime?detail=…
//   → statik (GitHub Pages) sürümde TeleGeography CORS başlığı göndermediği için mevcut CORS vekili (ctx.CORS_PROXY) denenir;
//     alınamazsa yalnızca paketli bilgiler gösterilir.
// Mevcut extras.js "Denizaltı kabloları" (#l-cables) katmanıyla çift çizimi önlemek için karşılıklı dışlama uygulanır.

const TG = 'https://www.submarinecablemap.com/api/v3';

export function createCablesLayer(ctx) {
  const { Cesium, scene } = ctx;
  let lines = null, pts = null, hl = null;
  let cables = [], landings = [];
  let enabled = false, entry = null, loaded = false, filter = '';
  const detailCache = new Map();
  let lpIndex = null;

  async function load() {
    if (loaded) return;
    const [g, lp] = await Promise.all([
      ctx.fetchJSON(ctx.data('cables.geojson'), { timeoutMs: 25000 }),
      ctx.fetchJSON(ctx.data('landing-points.json'), { timeoutMs: 25000 }).catch(() => []),
    ]);
    cables = g.features || [];
    landings = Array.isArray(lp) ? lp : [];
    lines = scene.primitives.add(new Cesium.PolylineCollection());
    cables.forEach((f, i) => {
      f._parts = [];
      const col = Cesium.Color.fromCssColorString(f.properties.color || '#00e5ff').withAlpha(0.8);
      const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
      for (const part of parts) if (part.length > 1) {
        f._parts.push(lines.add({ positions: Cesium.Cartesian3.fromDegreesArray(part.flat()), width: 1.7, arcType: Cesium.ArcType.GEODESIC,
          material: Cesium.Material.fromType('Color', { color: col }), id: { kind: 'm-cable', key: i } }));
      }
      f._color = col;
    });
    pts = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    landings.forEach((l, i) => pts.add({ position: Cesium.Cartesian3.fromDegrees(l[1], l[0], 20), pixelSize: 4, color: Cesium.Color.WHITE.withAlpha(0.85),
      outlineColor: Cesium.Color.fromCssColorString('#003344'), outlineWidth: 1, id: { kind: 'm-landing', key: i },
      distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 9e6), disableDepthTestDistance: Number.POSITIVE_INFINITY }));
    hl = scene.primitives.add(new Cesium.PolylineCollection());
    hl.show = false;
    loaded = true;
  }

  function setVisible(on) { for (const c of [lines, pts]) if (c) c.show = on; if (hl && !on) hl.show = false; ctx.requestRender(); }

  // ── legacy extras.js cable layer mutual exclusion ──
  function legacyCheckbox() { return document.getElementById('l-cables'); }
  function turnOffLegacy() {
    const el = legacyCheckbox();
    if (el && el.checked) { el.checked = false; el.onchange?.(); el.dispatchEvent(new Event('change')); }
  }
  function watchLegacy() {
    const el = legacyCheckbox();
    if (!el || el.dataset.maritimeWatch) return;
    el.dataset.maritimeWatch = '1';
    el.addEventListener('change', () => { if (el.checked && enabled) ctx.registry.disable('maritime-cables'); });
  }

  function applyFilter() {
    if (!loaded) return;
    const q = filter.trim().toLocaleLowerCase('tr-TR');
    let n = 0;
    cables.forEach((f) => {
      const hit = !q || (f.properties.name || '').toLocaleLowerCase('tr-TR').includes(q);
      if (hit) n++;
      for (const p of f._parts) { p.show = hit; p.width = q && hit ? 3 : 1.7; }
    });
    landings.forEach((l, i) => { const p = pts.get(i); if (p) p.show = !q || (l[2] || '').toLocaleLowerCase('tr-TR').includes(q) ; });
    entry?.setCount(q ? n : cables.length);
    ctx.requestRender();
  }

  async function enable() {
    enabled = true;
    turnOffLegacy();
    try {
      await load();
      setVisible(true); applyFilter();
      entry?.setStatus('ok', 'KABLOLAR · TeleGeography · ' + ctx.fmt(cables.length) + ' kablo · ' + ctx.fmt(landings.length) + ' iniş noktası', { reliabilityLabel: ctx.RELIABILITY.OPEN_DATA });
    } catch (e) {
      entry?.setStatus('err', 'KABLOLAR · veri yüklenemedi: ' + (e?.message || e), { error: e?.message || String(e) });
    }
  }
  function disable() { enabled = false; setVisible(false); entry?.setStatus('', 'KABLOLAR · kapalı'); }

  function init(_ctx, e) {
    entry = e;
    watchLegacy();
    const inp = document.getElementById('m-cable-filter');
    inp?.addEventListener('input', async () => { filter = inp.value; if (!enabled && filter) await ctx.registry.enable(e.id); applyFilter(); });
  }

  // ── details ──
  async function fetchDetail(kind, id) {
    const key = kind + ':' + id;
    if (detailCache.has(key)) return detailCache.get(key);
    const path = kind === 'index' ? null : (kind === 'cable' ? '/cable/' + id + '.json' : '/landing-point/' + id + '.json');
    let data = null;
    if (!ctx.STATIC) {
      try {
        const q = kind === 'index' ? '/api/maritime?detail=landing-index' : '/api/maritime?detail=' + kind + '&id=' + encodeURIComponent(id);
        const r = await ctx.fetchJSON(q, { timeoutMs: 12000, retries: 0 });
        if (r?.ok) data = kind === 'index' ? r.list : r.data;
      } catch { /* fall through */ }
    }
    if (!data) {
      const direct = kind === 'index' ? TG + '/landing-point/landing-point-geo.json' : TG + path;
      for (const url of [ctx.CORS_PROXY ? ctx.CORS_PROXY + direct : null, direct].filter(Boolean)) {
        try {
          const r = await ctx.fetchJSON(url, { timeoutMs: 12000, retries: 0 });
          data = kind === 'index' ? (r.features || []).map((f) => ({ id: f.properties.id, name: f.properties.name })) : r;
          if (data) break;
        } catch { /* try next */ }
      }
    }
    if (data) detailCache.set(key, data);
    return data;
  }

  async function landingId(name) {
    if (!lpIndex) lpIndex = await fetchDetail('index', 'all');
    return lpIndex?.find((x) => x.name === name)?.id || null;
  }

  const esc = (s) => ctx.escapeHtml(String(s ?? ''));
  const link = (href, text) => '<a target="_blank" rel="noopener" href="' + esc(href) + '">' + esc(text) + ' ↗</a>';
  const selectedIs = (kind, key) => { const s = ctx.selection?.getSelected?.(); return s && s.kind === kind && String(s.key) === String(key); };

  function cableMid(f) {
    const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
    const longest = parts.reduce((a, b) => (b.length > a.length ? b : a), parts[0] || []);
    const p = longest[Math.floor(longest.length / 2)] || [0, 0];
    return Cesium.Cartesian3.fromDegrees(p[0], p[1]);
  }

  function pick(kind, key) {
    if (kind === 'm-cable') {
      const i = Number(key); const f = cables[i]; if (!f) return null;
      const p = f.properties;
      const info = {
        kind: 'DENİZALTI KABLOSU · TeleGeography',
        title: p.name,
        sourceBadge: 'TeleGeography', reliabilityLabel: ctx.RELIABILITY.OPEN_DATA,
        position: cableMid(f), range: 4e6,
        rows: [
          ['Kablo', esc(p.name)],
          ['Detay', '<span id="m-cable-detail">yükleniyor…</span>'],
          ['Kaynak', link('https://www.submarinecablemap.com/submarine-cable/' + p.id, 'TeleGeography') + ' · CC BY-NC-SA 3.0'],
        ],
      };
      fetchDetail('cable', p.id).then((d) => {
        if (!selectedIs('m-cable', key)) return;
        const rows = [['Kablo', esc(p.name)]];
        if (d) {
          rows.push(['Uzunluk', d.length ? esc(d.length) : '—']);
          rows.push(['Sahipler', d.owners ? esc(d.owners) : '—']);
          rows.push(['Hizmete giriş (RFS)', d.rfs ? esc(d.rfs) + (d.is_planned ? ' (planlanan)' : '') : '—']);
          if (d.suppliers) rows.push(['Tedarikçi', esc(d.suppliers)]);
          const lps = d.landing_points || [];
          rows.push(['İniş noktaları (' + lps.length + ')', lps.length ? lps.map((l) => esc(l.name)).join('<br>') : '—']);
          if (d.url) rows.push(['Web', link(d.url, 'Kablo sitesi')]);
        } else rows.push(['Detay', 'Zengin detay şu an alınamadı (TeleGeography)']);
        rows.push(['Kaynak', link('https://www.submarinecablemap.com/submarine-cable/' + p.id, 'TeleGeography') + ' · CC BY-NC-SA 3.0']);
        info.rows = rows;
        const body = ctx.$('info-body');
        if (body) body.innerHTML = rows.map(([k, v]) => '<dt>' + k + '</dt><dd>' + (v ?? '—') + '</dd>').join('');
      });
      return info;
    }
    if (kind === 'm-landing') {
      const i = Number(key); const l = landings[i]; if (!l) return null;
      const [lat, lon, name] = l;
      const country = name.includes(',') ? name.split(',').pop().trim() : '—';
      const info = {
        kind: 'KABLO İNİŞ NOKTASI · TeleGeography',
        title: name,
        sourceBadge: 'TeleGeography', reliabilityLabel: ctx.RELIABILITY.OPEN_DATA,
        position: Cesium.Cartesian3.fromDegrees(lon, lat), range: 6e4,
        rows: [
          ['Ülke/bölge', esc(country)],
          ['Konum', lat.toFixed(4) + ', ' + lon.toFixed(4)],
          ['Bağlı kablolar', '<span id="m-landing-detail">yükleniyor…</span>'],
          ['Kaynak', link('https://www.submarinecablemap.com/', 'TeleGeography') + ' · CC BY-NC-SA 3.0'],
        ],
      };
      (async () => {
        const id = await landingId(name);
        const d = id ? await fetchDetail('landing', id) : null;
        if (!selectedIs('m-landing', key)) return;
        const rows = [['Ülke/bölge', esc(d?.country || country)], ['Konum', lat.toFixed(4) + ', ' + lon.toFixed(4)]];
        if (d) {
          const cs = d.cables || [];
          rows.push(['Bağlı kablolar (' + cs.length + ')', cs.length ? cs.map((c) => esc(c.name) + (c.rfs_year ? ' <small>(' + c.rfs_year + (c.is_planned ? ', planlanan' : '') + ')</small>' : '')).join('<br>') : '—']);
          if (id) rows.push(['Detay', link('https://www.submarinecablemap.com/landing-point/' + id, 'TeleGeography iniş noktası')]);
        } else rows.push(['Bağlı kablolar', 'Detay şu an alınamadı']);
        rows.push(['Kaynak', link('https://www.submarinecablemap.com/', 'TeleGeography') + ' · CC BY-NC-SA 3.0']);
        info.rows = rows;
        const body = ctx.$('info-body');
        if (body) body.innerHTML = rows.map(([k, v]) => '<dt>' + k + '</dt><dd>' + (v ?? '—') + '</dd>').join('');
      })();
      return info;
    }
    return null;
  }

  function highlight(kind, key) {
    if (kind !== 'm-cable' || !hl) return;
    const f = cables[Number(key)]; if (!f) return;
    hl.removeAll();
    const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const part of parts) if (part.length > 1) hl.add({ positions: Cesium.Cartesian3.fromDegreesArray(part.flat()), width: 4.5, arcType: Cesium.ArcType.GEODESIC,
      material: Cesium.Material.fromType('Color', { color: Cesium.Color.WHITE.withAlpha(0.95) }) });
    hl.show = enabled; ctx.requestRender();
  }
  function clearHighlight() { if (hl) { hl.removeAll(); hl.show = false; } ctx.requestRender(); }

  return {
    init, enable, disable, pick,
    highlight: (key, kind) => highlight(kind || (ctx.selection?.getSelected?.().kind), key),
    unhighlight: () => clearHighlight(),
    onDeselect: () => clearHighlight(),
    getPosition: (key) => {
      const s = ctx.selection?.getSelected?.();
      if (s?.kind === 'm-landing') { const l = landings[Number(key)]; return l ? Cesium.Cartesian3.fromDegrees(l[1], l[0]) : null; }
      const f = cables[Number(key)]; return f ? cableMid(f) : null;
    },
    count: () => (enabled ? cables.length : 0),
    search: (q) => {
      const ql = q.toLocaleLowerCase('tr-TR'); const out = [];
      cables.forEach((f, i) => { if (out.length < 5 && (f.properties.name || '').toLocaleLowerCase('tr-TR').includes(ql)) out.push({ label: f.properties.name, hint: '〰 denizaltı kablosu · TeleGeography', go: async () => { if (!enabled) await ctx.registry.enable('maritime-cables'); ctx.selection.select('m-cable', i, true); } }); });
      landings.forEach((l, i) => { if (out.length < 8 && (l[2] || '').toLocaleLowerCase('tr-TR').includes(ql)) out.push({ label: l[2], hint: '⊙ kablo iniş noktası · TeleGeography', go: async () => { if (!enabled) await ctx.registry.enable('maritime-cables'); ctx.selection.select('m-landing', i, true); } }); });
      return out;
    },
    subHtml: '<input type="search" id="m-cable-filter" placeholder="Kablo adına göre filtrele…" style="font:inherit;font-size:11px;width:100%;background:#081017;color:var(--txt);border:1px solid var(--line);padding:3px 6px" />'
      + '<span>TeleGeography Submarine Cable Map (CC BY-NC-SA 3.0). Kabloya tıklayınca sahip, uzunluk, RFS ve iniş noktaları.</span>',
  };
}
