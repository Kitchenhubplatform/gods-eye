// AeroSat Layer 5: Live GPS / GNSS Jamming & Interference Zones
// Data source: /api/space?kind=gpsjam (GPSJam.org daily H3 resolution-4 ADS-B NACp/NIC degradation)

const HIGH_COLOR = '#ff3b52';
const MED_COLOR  = '#ffb830';

// Quick regional focus presets for active GNSS interference theatres
const FOCUS_PRESETS = Object.freeze([
  { id: 'tr-emed',  label: 'TR / D. Akdeniz', lat: 37.2, lon: 33.8, alt: 2.1e6 },
  { id: 'blacksea', label: 'Karadeniz',       lat: 43.4, lon: 34.5, alt: 1.7e6 },
  { id: 'baltic',   label: 'Baltık',          lat: 58.2, lon: 23.5, alt: 1.9e6 },
  { id: 'mideast',  label: 'Orta Doğu',       lat: 30.2, lon: 48.0, alt: 2.5e6 },
]);

function classifyRegion(lat, lon) {
  if (lat >= 34.5 && lat <= 42.2 && lon >= 25.5 && lon <= 45.0) return 'Türkiye / Doğu Akdeniz';
  if (lat > 42.2 && lat <= 47.0 && lon >= 27.0 && lon <= 42.5) return 'Karadeniz / Kırım';
  if (lat >= 31.0 && lat < 36.5 && lon >= 31.0 && lon <= 40.0) return 'Doğu Akdeniz / Levant';
  if (lat >= 53.0 && lat <= 64.5 && lon >= 13.0 && lon <= 33.0) return 'Baltık / Kuzeydoğu Avrupa';
  if (lat >= 22.0 && lat <= 35.0 && lon >= 42.0 && lon <= 60.0) return 'Orta Doğu / Basra Körfezi';
  if (lat >= 45.0 && lat <= 57.0 && lon >= 22.0 && lon <= 46.0) return 'Doğu Avrupa';
  if (lat >= 10.0 && lat <= 24.0 && lon >= 36.0 && lon <= 54.0) return 'Kızıldeniz / Aden';
  return 'Küresel';
}

// Generate 6 geodesic hexagon vertices (~24.5 km circumradius, matching H3 res-4 footprint)
function hexRingDegrees(latDeg, lonDeg, radiusKm = 24.5) {
  const latRad = (latDeg * Math.PI) / 180;
  const dLat = radiusKm / 111.32;
  const cosLat = Math.max(0.15, Math.cos(latRad));
  const dLon = radiusKm / (111.32 * cosLat);
  const out = [];
  for (let k = 0; k < 6; k++) {
    const a = (k * 60 + 30) * (Math.PI / 180);
    const vLat = Math.max(-85, Math.min(85, latDeg + dLat * Math.sin(a)));
    let vLon = lonDeg + dLon * Math.cos(a);
    if (vLon > 180) vLon -= 360;
    if (vLon < -180) vLon += 360;
    out.push(vLon, vLat);
  }
  return out;
}

export function registerGpsJamming(ctx, registry) {
  const { Cesium, viewer, scene, fmt, timeStr, escapeHtml, RELIABILITY } = ctx;
  const LAYER_ID = 'aerosat-gpsjam';
  const PICK_KIND = 'aerosat-gpsjam';

  const hotspotLabels = scene.primitives.add(new Cesium.LabelCollection());
  const highlightRing = scene.primitives.add(new Cesium.PolylineCollection());

  let highPrimitive = null;
  let medPrimitive = null;

  let layerEnabled = false;
  let severityFilter = 'all'; // 'all' | 'high' | 'medium'
  let obsDate = null;
  let sourceName = 'GPSJam.org (ADS-B NACp/NIC H3-4)';
  let totalScanned = 0;

  /** @type {Map<string, { cell: any, pos: any, region: string, lbl?: any }>} */
  const cellMap = new Map();

  function destroyPrimitives() {
    if (highPrimitive) {
      scene.primitives.remove(highPrimitive);
      highPrimitive = null;
    }
    if (medPrimitive) {
      scene.primitives.remove(medPrimitive);
      medPrimitive = null;
    }
    hotspotLabels.removeAll();
    highlightRing.removeAll();
  }

  function updateStatText() {
    const statEl = document.getElementById('aerosat-gpsjam-stat');
    if (!statEl) return;
    if (!cellMap.size) {
      statEl.textContent = 'GPS/GNSS parazit verisi: katmanı açarak yükleyin…';
      return;
    }
    let hi = 0;
    let med = 0;
    let trReg = 0;
    for (const entry of cellMap.values()) {
      if (entry.cell.s === 'high') hi++;
      else med++;
      if (entry.cell.lat >= 32 && entry.cell.lat <= 46.5 && entry.cell.lon >= 24 && entry.cell.lon <= 46) trReg++;
    }
    statEl.textContent = `${obsDate || 'Güncel'} · ${fmt(hi)} yüksek (≥%10) · ${fmt(med)} orta (%2–10) · TR/Karadeniz/D.Akdeniz: ${fmt(trReg)}`;
  }

  function applyVisibility() {
    const showHigh = layerEnabled && (severityFilter === 'all' || severityFilter === 'high');
    const showMed  = layerEnabled && (severityFilter === 'all' || severityFilter === 'medium');

    if (highPrimitive) highPrimitive.show = showHigh;
    if (medPrimitive)  medPrimitive.show  = showMed;

    let visibleCount = 0;
    for (const entry of cellMap.values()) {
      const vis = entry.cell.s === 'high' ? showHigh : showMed;
      if (vis) visibleCount++;
      if (entry.lbl) entry.lbl.show = vis;
    }

    if (!layerEnabled) {
      highlightRing.removeAll();
    }

    registry.setCount(LAYER_ID, visibleCount);
    updateStatText();
    ctx.requestRender();
  }

  function drawHighlight(cell) {
    highlightRing.removeAll();
    if (!cell || !layerEnabled) return;
    const degs = hexRingDegrees(cell.lat, cell.lon, 25.5);
    degs.push(degs[0], degs[1]);
    highlightRing.add({
      positions: Cesium.Cartesian3.fromDegreesArray(degs),
      width: 2.8,
      material: Cesium.Material.fromType('Color', {
        color: Cesium.Color.WHITE.withAlpha(0.95),
      }),
    });
    ctx.requestRender();
  }

  async function refresh() {
    if (!layerEnabled) return;
    if (ctx.STATIC) {
      registry.setStatus(
        LAYER_ID,
        'err',
        'GPS/GNSS JAMMING · Statik modda /api/space proxy gerekir',
        { reliabilityLabel: RELIABILITY.STALE }
      );
      return;
    }

    const res = await ctx.fetchJSON('/api/space?kind=gpsjam', {
      timeoutMs: 22000,
      retries: 1,
      source: 'aerosat-gpsjam',
    });

    if (!res.ok || !res.data || !res.data.ok) {
      throw new Error(res.error || 'GPSJam verisi alınamadı');
    }

    const data = res.data;
    obsDate = data.date || null;
    sourceName = data.source || sourceName;
    totalScanned = data.totalScanned || 0;
    const cells = Array.isArray(data.cells) ? data.cells : [];

    destroyPrimitives();
    cellMap.clear();

    const highInstances = [];
    const medInstances = [];
    const highCol = Cesium.Color.fromCssColorString(HIGH_COLOR).withAlpha(0.42);
    const medCol  = Cesium.Color.fromCssColorString(MED_COLOR).withAlpha(0.28);

    for (const c of cells) {
      if (!Number.isFinite(c.lat) || !Number.isFinite(c.lon)) continue;
      const isHigh = c.s === 'high';
      const ringDegs = hexRingDegrees(c.lat, c.lon, 24.5);
      const pos = Cesium.Cartesian3.fromDegrees(c.lon, c.lat, 2500);
      const region = classifyRegion(c.lat, c.lon);

      try {
        const inst = new Cesium.GeometryInstance({
          geometry: new Cesium.PolygonGeometry({
            polygonHierarchy: new Cesium.PolygonHierarchy(
              Cesium.Cartesian3.fromDegreesArray(ringDegs)
            ),
            height: 1500,
            arcType: Cesium.ArcType.GEODESIC,
            vertexFormat: Cesium.PerInstanceColorAppearance.FLAT_VERTEX_FORMAT,
          }),
          attributes: {
            color: Cesium.ColorGeometryInstanceAttribute.fromColor(isHigh ? highCol : medCol),
          },
          id: { kind: PICK_KIND, key: c.h },
        });
        if (isHigh) highInstances.push(inst);
        else medInstances.push(inst);
      } catch {
        continue;
      }

      let lbl = null;
      if (isHigh && c.b >= 25) {
        lbl = hotspotLabels.add({
          position: pos,
          text: `📡 %${c.r.toFixed(0)}`,
          font: 'bold 10px ui-monospace, monospace',
          fillColor: Cesium.Color.fromCssColorString('#ffd2d7'),
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 5.5e6),
          id: { kind: PICK_KIND, key: c.h },
          show: false,
        });
      }

      cellMap.set(c.h, { cell: c, pos, region, lbl });
    }

    if (highInstances.length) {
      highPrimitive = scene.primitives.add(new Cesium.Primitive({
        geometryInstances: highInstances,
        appearance: new Cesium.PerInstanceColorAppearance({
          flat: true,
          translucent: true,
        }),
        asynchronous: false,
        show: false,
      }));
    }

    if (medInstances.length) {
      medPrimitive = scene.primitives.add(new Cesium.Primitive({
        geometryInstances: medInstances,
        appearance: new Cesium.PerInstanceColorAppearance({
          flat: true,
          translucent: true,
        }),
        asynchronous: false,
        show: false,
      }));
    }

    applyVisibility();
    registry.setStatus(
      LAYER_ID,
      'ok',
      `GPS/GNSS JAMMING · ${obsDate || 'Güncel'} · ${fmt(data.highCount || highInstances.length)} yüksek · ${fmt(data.mediumCount || medInstances.length)} orta · ${timeStr(new Date())}`,
      { reliabilityLabel: RELIABILITY.LIVE }
    );
  }

  function wireControls() {
    const selEl = document.getElementById('aerosat-gpsjam-filter');
    if (selEl && !selEl.dataset.bound) {
      selEl.dataset.bound = '1';
      selEl.value = severityFilter;
      selEl.addEventListener('change', () => {
        severityFilter = selEl.value;
        applyVisibility();
      });
    }

    for (const preset of FOCUS_PRESETS) {
      const btn = document.getElementById(`aerosat-gpsjam-go-${preset.id}`);
      if (btn && !btn.dataset.bound) {
        btn.dataset.bound = '1';
        btn.addEventListener('click', () => {
          viewer.camera.flyTo({
            destination: Cesium.Cartesian3.fromDegrees(preset.lon, preset.lat, preset.alt),
            duration: 1.5,
          });
        });
      }
    }
  }

  const focusBtnsHtml = FOCUS_PRESETS.map(
    (p) => `<button type="button" id="aerosat-gpsjam-go-${p.id}" style="font-size:10px;padding:2px 6px;border-radius:4px;border:1px solid rgba(255,77,94,0.35);background:rgba(255,77,94,0.12);color:#ffd6da;cursor:pointer;">${p.label}</button>`
  ).join('');

  registry.registerLayer({
    id: LAYER_ID,
    name: 'GPS / GNSS Jamming',
    category: 'aviation',
    icon: '📡',
    color: HIGH_COLOR,
    sourceBadge: 'GPSJam / ADS-B NACp',
    reliabilityLabel: RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 30 * 60 * 1000,
    subHtml: `
      <select id="aerosat-gpsjam-filter" aria-label="GPS Jamming şiddet filtresi">
        <option value="all">Tümü (Yüksek + Orta)</option>
        <option value="high">Yüksek Parazit (≥ %10)</option>
        <option value="medium">Orta Parazit (%2–10)</option>
      </select>
      <div style="display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;">${focusBtnsHtml}</div>
      <span id="aerosat-gpsjam-stat">GPS/GNSS parazit verisi: katmanı açarak yükleyin…</span>
    `,
    init() {
      wireControls();
    },
    async enable() {
      layerEnabled = true;
      wireControls();
      applyVisibility();
      if (!cellMap.size) {
        await refresh();
      }
    },
    disable() {
      layerEnabled = false;
      applyVisibility();
      if (ctx.selection?.getSelected()?.kind === PICK_KIND) ctx.selection.deselect();
    },
    refresh,
    getPosition(key) {
      return cellMap.get(key)?.pos || null;
    },
    highlight(key) {
      const entry = cellMap.get(key);
      if (entry) drawHighlight(entry.cell);
    },
    unhighlight() {
      highlightRing.removeAll();
      ctx.requestRender();
    },
    onDeselect() {
      highlightRing.removeAll();
      ctx.requestRender();
    },
    pick(kind, key) {
      if (kind !== PICK_KIND) return null;
      const entry = cellMap.get(key);
      if (!entry) return null;
      const c = entry.cell;
      const tot = c.g + c.b;
      const isHigh = c.s === 'high';
      const gpsjamUrl = `https://gpsjam.org/?lat=${c.lat.toFixed(3)}&lon=${c.lon.toFixed(3)}&z=6${obsDate ? '&date=' + encodeURIComponent(obsDate) : ''}`;
      return {
        kind: isHigh ? '📡 GPS / GNSS JAMMING · YÜKSEK' : '📡 GPS / GNSS JAMMING · ORTA',
        title: `${entry.region} (%${c.r.toFixed(1)})`,
        sourceBadge: 'GPSJam / ADS-B NACp',
        reliabilityLabel: RELIABILITY.LIVE,
        position: entry.pos,
        range: 9e5,
        rows: [
          ['Şiddet', isHigh ? '🔴 YÜKSEK PARAZİT (≥ %10)' : '🟡 ORTA PARAZİT (%2–10)'],
          ['Bozulma Oranı', `%${c.r.toFixed(1)} (NACp/NIC düşüşü)`],
          ['Etkilenen Uçak', `${fmt(c.b)} bozuk / ${fmt(tot)} toplam (${fmt(c.g)} normal)`],
          ['Bölge', escapeHtml(entry.region)],
          ['H3 Hücresi (Res-4)', escapeHtml(c.h)],
          ['Merkez Konum', `${c.lat.toFixed(3)}, ${c.lon.toFixed(3)}`],
          ['Gözlem Tarihi', escapeHtml(obsDate || '—')],
          ['Taranan Küresel Hücre', totalScanned ? fmt(totalScanned) : '—'],
          ['Kaynak', `${escapeHtml(sourceName)} · <a target="_blank" rel="noopener" href="${gpsjamUrl}">GPSJam.org ↗</a>`],
        ],
      };
    },
    search(q) {
      if (!layerEnabled || !cellMap.size) return [];
      const ql = q.toLowerCase();
      const generic = ql.includes('gps') || ql.includes('jam') || ql.includes('gnss') || ql.includes('parazit') || ql.includes('karıştırma');
      const out = [];
      for (const entry of cellMap.values()) {
        const c = entry.cell;
        const match =
          generic ||
          c.h.toLowerCase().includes(ql) ||
          entry.region.toLowerCase().includes(ql);
        if (!match) continue;
        out.push({
          label: `📡 ${entry.region} · %${c.r.toFixed(1)} (${c.b}/${c.g + c.b} uçak)`,
          sub: `GPSJam ${obsDate || ''} · H3 ${c.h.slice(0, 7)}…`,
          kind: PICK_KIND,
          key: c.h,
          layerId: LAYER_ID,
          score: c.r,
        });
      }
      out.sort((a, b) => b.score - a.score);
      return out.slice(0, 10);
    },
  });
}
