// AeroSat Layer: Live Airport METAR & International SIGMET Hazards (NOAA Aviation Weather Center)
// Data source: /api/space?kind=wx (aviationweather.gov official API, 5 min cache)

const FLT_CAT_COLORS = Object.freeze({
  VFR:  '#2ee59d',
  MVFR: '#3b9eff',
  IFR:  '#ff4d5e',
  LIFR: '#d966ff',
  UNK:  '#9aa8b8',
});

const HAZARD_META = Object.freeze({
  VA:   { color: '#ff5e3a', label: 'Volkanik Kül (VA)' },
  TS:   { color: '#ffb830', label: 'Şiddetli Fırtına (TS)' },
  TURB: { color: '#c38bff', label: 'Türbülans (TURB)' },
  ICE:  { color: '#38e8ff', label: 'Buzlanma (ICE)' },
  MTW:  { color: '#ff80b5', label: 'Dağ Dalgası (MTW)' },
});

function makeMetarIcon(colorCss, isTurkey) {
  const c = document.createElement('canvas');
  c.width = 40;
  c.height = 40;
  const g = c.getContext('2d');
  g.translate(20, 20);

  if (isTurkey) {
    g.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.arc(0, 0, 15, 0, Math.PI * 2);
    g.stroke();
  }

  g.fillStyle = 'rgba(8, 14, 24, 0.88)';
  g.beginPath();
  g.arc(0, 0, 11.5, 0, Math.PI * 2);
  g.fill();

  g.strokeStyle = colorCss;
  g.lineWidth = 2.6;
  g.beginPath();
  g.arc(0, 0, 10.5, 0, Math.PI * 2);
  g.stroke();

  g.fillStyle = colorCss;
  g.beginPath();
  g.arc(0, 0, 4.5, 0, Math.PI * 2);
  g.fill();

  return c.toDataURL();
}

function formatEpochIstanbul(epochSec) {
  if (!epochSec || !Number.isFinite(Number(epochSec))) return '—';
  try {
    const d = new Date(Number(epochSec) * 1000);
    const tr = new Intl.DateTimeFormat('tr-TR', {
      timeZone: 'Europe/Istanbul',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
    return `${tr} TSİ`;
  } catch {
    return String(epochSec);
  }
}

function formatAltitudeBand(base, top) {
  const fmtFl = (ft) => {
    if (ft == null || !Number.isFinite(ft)) return null;
    if (ft <= 0) return 'SFC';
    if (ft >= 10000) return `FL${Math.round(ft / 100)}`;
    return `${Math.round(ft)} ft`;
  };
  const b = fmtFl(base);
  const t = fmtFl(top);
  if (b && t) return `${b} – ${t}`;
  if (t) return `SFC – ${t}`;
  if (b) return `${b}+`;
  return '—';
}

function polygonCentroid(coords) {
  let lonSum = 0;
  let latSum = 0;
  for (const [lon, lat] of coords) {
    lonSum += lon;
    latSum += lat;
  }
  return [lonSum / coords.length, latSum / coords.length];
}

export function registerAviationWeather(ctx, registry) {
  const { Cesium, scene, fmt, timeStr, escapeHtml, RELIABILITY } = ctx;
  const LAYER_ID = 'aerosat-wx';
  const PICK_KIND_METAR = 'aerosat-wx-metar';
  const PICK_KIND_SIGMET = 'aerosat-wx-sigmet';

  const iconCache = new Map();
  function getMetarIcon(fltCat, isTurkey) {
    const cat = FLT_CAT_COLORS[fltCat] ? fltCat : 'UNK';
    const key = `${cat}:${isTurkey ? 'tr' : 'gl'}`;
    if (!iconCache.has(key)) {
      iconCache.set(key, makeMetarIcon(FLT_CAT_COLORS[cat], isTurkey));
    }
    return iconCache.get(key);
  }

  const metarBillboards = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
  const metarLabels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
  const sigmetOutlines = scene.primitives.add(new Cesium.PolylineCollection());
  const sigmetLabels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
  let sigmetFillPrimitive = null;

  const metarMap = new Map();
  const sigmetMap = new Map();

  let filterMode = 'all'; // 'all' | 'metar' | 'sigmet'
  let layerEnabled = false;
  let turkeyCount = 0;

  function removeSigmetFills() {
    if (sigmetFillPrimitive) {
      scene.primitives.remove(sigmetFillPrimitive);
      sigmetFillPrimitive = null;
    }
  }

  function applyVisibility() {
    const showMetar = layerEnabled && (filterMode === 'all' || filterMode === 'metar');
    const showSigmet = layerEnabled && (filterMode === 'all' || filterMode === 'sigmet');

    for (const rec of metarMap.values()) {
      rec.bb.show = showMetar;
      rec.lbl.show = showMetar;
    }
    for (const rec of sigmetMap.values()) {
      if (rec.outline) rec.outline.show = showSigmet;
      if (rec.lbl) rec.lbl.show = showSigmet;
    }
    if (sigmetFillPrimitive) {
      sigmetFillPrimitive.show = showSigmet;
    }

    const totalVisible = (showMetar ? metarMap.size : 0) + (showSigmet ? sigmetMap.size : 0);
    registry.setCount(LAYER_ID, totalVisible);

    const statEl = document.getElementById('aerosat-wx-stat');
    if (statEl) {
      statEl.textContent = `${fmt(metarMap.size)} METAR (${turkeyCount} TR) · ${fmt(sigmetMap.size)} aktif SIGMET`;
    }
    ctx.requestRender();
  }

  async function fetchWxData() {
    if (!ctx.STATIC) {
      const res = await ctx.fetchJSON('/api/space?kind=wx', {
        timeoutMs: 14000,
        retries: 1,
        source: 'aerosat-wx',
      });
      if (res.ok && res.data && (Array.isArray(res.data.metars) || Array.isArray(res.data.sigmets))) {
        return {
          metars: res.data.metars || [],
          sigmets: res.data.sigmets || [],
          turkeyMetars: res.data.counts?.turkeyMetars ?? (res.data.metars || []).filter((m) => m.isTurkey).length,
          source: res.data.source || 'aviationweather.gov',
        };
      }
    }

    const ids = 'LTFM,LTFJ,LTAC,LTAI,LTBJ,LTAF,LTCG,LTBS,LTFE,LTDA,KJFK,KLAX,KORD,EGLL,LFPG,EDDF,EHAM,OMDB,OTHH,RJTT,WSSS,VHHH,YSSY,SBGR,FAOR';
    const [mRes, sRes] = await Promise.allSettled([
      ctx.fetchJSON(`https://aviationweather.gov/api/data/metar?ids=${ids}&format=json`, { timeoutMs: 10000 }),
      ctx.fetchJSON('https://aviationweather.gov/api/data/isigmet?format=json', { timeoutMs: 10000 }),
    ]);

    const metars = [];
    if (mRes.status === 'fulfilled' && mRes.value.ok && Array.isArray(mRes.value.data)) {
      for (const m of mRes.value.data) {
        if (!Number.isFinite(Number(m.lat)) || !Number.isFinite(Number(m.lon))) continue;
        const icao = String(m.icaoId || '').toUpperCase();
        metars.push({
          icaoId: icao,
          name: m.name || icao,
          lat: Number(m.lat),
          lon: Number(m.lon),
          temp: m.temp != null ? Number(m.temp) : null,
          dewp: m.dewp != null ? Number(m.dewp) : null,
          wdir: m.wdir ?? null,
          wspd: m.wspd != null ? Number(m.wspd) : null,
          wgst: m.wgst != null ? Number(m.wgst) : null,
          visib: m.visib ?? null,
          altim: m.altim != null ? Number(m.altim) : null,
          fltCat: String(m.fltCat || 'UNK').toUpperCase(),
          rawOb: m.rawOb || '',
          obsTime: m.obsTime || null,
          isTurkey: icao.startsWith('LT'),
        });
      }
    }

    const sigmets = [];
    if (sRes.status === 'fulfilled' && sRes.value.ok && Array.isArray(sRes.value.data)) {
      for (let i = 0; i < sRes.value.data.length && sigmets.length < 40; i++) {
        const s = sRes.value.data[i];
        if (!Array.isArray(s.coords) || s.coords.length < 3) continue;
        const coords = s.coords
          .filter((c) => Number.isFinite(Number(c?.lon)) && Number.isFinite(Number(c?.lat)))
          .map((c) => [Number(c.lon), Number(c.lat)]);
        if (coords.length < 3) continue;
        sigmets.push({
          id: `${s.firId || s.icaoId || 'SIG'}-${s.seriesId || i}-${s.validTimeFrom || i}`,
          icaoId: s.icaoId || '',
          firId: s.firId || '',
          firName: s.firName || s.firId || 'FIR',
          hazard: String(s.hazard || 'SIGMET').toUpperCase(),
          qualifier: s.qualifier || '',
          base: s.base != null ? Number(s.base) : null,
          top: s.top != null ? Number(s.top) : null,
          validTimeFrom: s.validTimeFrom || null,
          validTimeTo: s.validTimeTo || null,
          dir: s.dir || '',
          spd: s.spd != null ? String(s.spd) : '',
          chng: s.chng || '',
          rawSigmet: s.rawSigmet || '',
          coords,
        });
      }
    }

    if (!metars.length && !sigmets.length) {
      throw new Error('NOAA AWC METAR/SIGMET verisi alınamadı');
    }
    return {
      metars,
      sigmets,
      turkeyMetars: metars.filter((m) => m.isTurkey).length,
      source: 'aviationweather.gov (doğrudan)',
    };
  }

  async function refresh() {
    if (!layerEnabled) return;
    const { metars, sigmets, turkeyMetars, source } = await fetchWxData();
    turkeyCount = turkeyMetars;

    metarBillboards.removeAll();
    metarLabels.removeAll();
    sigmetOutlines.removeAll();
    sigmetLabels.removeAll();
    removeSigmetFills();
    metarMap.clear();
    sigmetMap.clear();

    for (const m of metars) {
      const cat = FLT_CAT_COLORS[m.fltCat] ? m.fltCat : 'UNK';
      const colCss = FLT_CAT_COLORS[cat];
      const pos = Cesium.Cartesian3.fromDegrees(m.lon, m.lat, 300);

      const bb = metarBillboards.add({
        position: pos,
        image: getMetarIcon(cat, m.isTurkey),
        scale: m.isTurkey ? 0.68 : 0.56,
        scaleByDistance: new Cesium.NearFarScalar(2e5, 1.1, 3e7, 0.5),
        id: { kind: PICK_KIND_METAR, key: m.icaoId },
        show: false,
      });

      const tempPart = m.temp != null ? ` ${Math.round(m.temp)}°C` : '';
      const lbl = metarLabels.add({
        position: pos,
        text: `${m.icaoId}${tempPart}`,
        font: 'bold 10.5px ui-monospace, monospace',
        fillColor: Cesium.Color.fromCssColorString(colCss),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(13, -5),
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 1.6e7),
        id: { kind: PICK_KIND_METAR, key: m.icaoId },
        show: false,
      });

      metarMap.set(m.icaoId, { item: m, bb, lbl, color: colCss });
    }

    const fillInstances = [];
    for (const s of sigmets) {
      if (!Array.isArray(s.coords) || s.coords.length < 3) continue;
      const meta = HAZARD_META[s.hazard] || { color: '#ff80b5', label: s.hazard };
      const colCss = meta.color;
      const cesiumCol = Cesium.Color.fromCssColorString(colCss);

      const flatDeg = [];
      for (const [lon, lat] of s.coords) flatDeg.push(lon, lat);
      const ringPositions = Cesium.Cartesian3.fromDegreesArray(flatDeg);
      if (ringPositions.length < 3) continue;

      const first = s.coords[0];
      const last = s.coords[s.coords.length - 1];
      const outlinePositions = (first[0] === last[0] && first[1] === last[1])
        ? ringPositions
        : [...ringPositions, ringPositions[0]];

      const outline = sigmetOutlines.add({
        positions: outlinePositions,
        width: 2.0,
        arcType: Cesium.ArcType.GEODESIC,
        material: Cesium.Material.fromType('Color', { color: cesiumCol.withAlpha(0.88) }),
        id: { kind: PICK_KIND_SIGMET, key: s.id },
        show: false,
      });

      try {
        fillInstances.push(new Cesium.GeometryInstance({
          geometry: new Cesium.PolygonGeometry({
            polygonHierarchy: new Cesium.PolygonHierarchy(ringPositions),
            height: 2000,
            arcType: Cesium.ArcType.GEODESIC,
            vertexFormat: Cesium.PerInstanceColorAppearance.FLAT_VERTEX_FORMAT,
          }),
          attributes: {
            color: Cesium.ColorGeometryInstanceAttribute.fromColor(cesiumCol.withAlpha(0.24)),
          },
          id: { kind: PICK_KIND_SIGMET, key: s.id },
        }));
      } catch {
        // Skip degenerate polygons safely while keeping outline
      }

      const [cLon, cLat] = polygonCentroid(s.coords);
      const centroidPos = Cesium.Cartesian3.fromDegrees(cLon, cLat, 2500);
      const lbl = sigmetLabels.add({
        position: centroidPos,
        text: `⚠ ${s.hazard}${s.firId ? ' · ' + s.firId : ''}`,
        font: 'bold 10.5px ui-monospace, monospace',
        fillColor: cesiumCol,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 2.6e7),
        id: { kind: PICK_KIND_SIGMET, key: s.id },
        show: false,
      });

      sigmetMap.set(s.id, { item: s, centroidPos, outline, lbl, color: colCss, hazardLabel: meta.label });
    }

    if (fillInstances.length) {
      sigmetFillPrimitive = scene.primitives.add(new Cesium.Primitive({
        geometryInstances: fillInstances,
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
      `HAVACILIK HAVA · ${source} · ${fmt(metarMap.size)} METAR (${turkeyCount} TR) · ${fmt(sigmetMap.size)} SIGMET · ${timeStr(new Date())}`,
      { reliabilityLabel: RELIABILITY.LIVE }
    );
  }

  function wireControls() {
    const selEl = document.getElementById('aerosat-wx-filter');
    if (selEl && !selEl.dataset.bound) {
      selEl.dataset.bound = '1';
      selEl.addEventListener('change', () => {
        filterMode = selEl.value;
        applyVisibility();
      });
    }
  }

  registry.registerLayer({
    id: LAYER_ID,
    name: 'Havalimanı METAR & SIGMET',
    category: 'aviation',
    icon: '⛅',
    color: '#38e8ff',
    sourceBadge: 'NOAA AWC METAR/SIGMET',
    reliabilityLabel: RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 5 * 60 * 1000,
    subHtml: `
      <select id="aerosat-wx-filter" aria-label="METAR / SIGMET filtresi">
        <option value="all">Tümü (METAR + SIGMET)</option>
        <option value="metar">Yalnızca METAR (Havalimanları)</option>
        <option value="sigmet">Yalnızca SIGMET (Tehlike Alanları)</option>
      </select>
      <span id="aerosat-wx-stat">METAR & SIGMET: katmanı açarak yükleyin…</span>
    `,
    init() {
      wireControls();
    },
    async enable() {
      layerEnabled = true;
      wireControls();
      applyVisibility();
      await refresh();
    },
    disable() {
      layerEnabled = false;
      applyVisibility();
      const sel = ctx.selection?.getSelected();
      if (sel && (sel.kind === PICK_KIND_METAR || sel.kind === PICK_KIND_SIGMET)) {
        ctx.selection.deselect();
      }
    },
    refresh,
    getPosition(key) {
      return metarMap.get(key)?.bb?.position || sigmetMap.get(key)?.centroidPos || null;
    },
    highlight(key) {
      const m = metarMap.get(key);
      if (m) {
        m.bb.scale = 0.95;
        ctx.requestRender();
      }
    },
    unhighlight(key) {
      const m = metarMap.get(key);
      if (m) {
        m.bb.scale = m.item.isTurkey ? 0.68 : 0.56;
        ctx.requestRender();
      }
    },
    pick(kind, key) {
      if (kind === PICK_KIND_METAR) {
        const rec = metarMap.get(key);
        if (!rec) return null;
        const m = rec.item;
        const windStr = m.wspd != null
          ? `${m.wdir != null ? m.wdir + '°' : 'VRB'} / ${m.wspd} kt${m.wgst ? ` (hamle ${m.wgst} kt)` : ''}`
          : '—';
        return {
          kind: '⛅ CANLI HAVALİMANI METAR · NOAA AWC',
          title: `${m.icaoId} · ${m.name}`,
          sourceBadge: 'NOAA AWC METAR',
          reliabilityLabel: RELIABILITY.LIVE,
          position: rec.bb.position,
          trackable: false,
          range: 3.5e5,
          rows: [
            ['Uçuş Kategorisi', `<strong style="color:${rec.color}">${escapeHtml(m.fltCat)}</strong>`],
            ['Sıcaklık / Çiğ Noktası', `${m.temp != null ? m.temp + '°C' : '—'} / ${m.dewp != null ? m.dewp + '°C' : '—'}`],
            ['Rüzgar', escapeHtml(windStr)],
            ['Görüş Mesafesi', m.visib != null ? `${escapeHtml(String(m.visib))} SM` : '—'],
            ['Basınç (QNH)', m.altim != null ? `${m.altim} hPa` : '—'],
            ['Gözlem Zamanı', escapeHtml(formatEpochIstanbul(m.obsTime))],
            ['Koordinat', `${m.lat.toFixed(4)}, ${m.lon.toFixed(4)}`],
          ],
          html: m.rawOb
            ? `<pre style="font-size:10.5px;line-height:1.4;white-space:pre-wrap;word-break:break-word;background:rgba(0,0,0,.35);padding:7px 8px;border-radius:6px;margin:8px 0 0;color:#cde8ff">${escapeHtml(m.rawOb)}</pre>`
            : '',
        };
      }

      if (kind === PICK_KIND_SIGMET) {
        const rec = sigmetMap.get(key);
        if (!rec) return null;
        const s = rec.item;
        const moveStr = [s.dir, s.spd ? `${s.spd} kt` : '', s.chng].filter(Boolean).join(' · ') || '—';
        return {
          kind: '⚠ ULUSLARARASI SIGMET · NOAA AWC',
          title: `${s.hazard} · ${s.firName}`,
          sourceBadge: 'NOAA AWC ISIGMET',
          reliabilityLabel: RELIABILITY.LIVE,
          position: rec.centroidPos,
          trackable: false,
          range: 1.8e6,
          rows: [
            ['Tehlike Türü', `<strong style="color:${rec.color}">${escapeHtml(rec.hazardLabel)}</strong>`],
            ['FIR / İstasyon', escapeHtml(`${s.firName}${s.icaoId ? ' (' + s.icaoId + ')' : ''}`)],
            ['Niteleyici', escapeHtml(s.qualifier || '—')],
            ['İrtifa Bandı', escapeHtml(formatAltitudeBand(s.base, s.top))],
            ['Geçerlilik', escapeHtml(`${formatEpochIstanbul(s.validTimeFrom)} → ${formatEpochIstanbul(s.validTimeTo)}`)],
            ['Hareket / Eğilim', escapeHtml(moveStr)],
          ],
          html: s.rawSigmet
            ? `<pre style="font-size:10px;line-height:1.38;white-space:pre-wrap;word-break:break-word;background:rgba(0,0,0,.35);padding:7px 8px;border-radius:6px;margin:8px 0 0;color:#ffe2c6">${escapeHtml(s.rawSigmet)}</pre>`
            : '',
        };
      }

      return null;
    },
    search(q) {
      if (!layerEnabled) return [];
      const out = [];
      for (const { item } of metarMap.values()) {
        const hay = `${item.icaoId} ${item.name} ${item.fltCat} metar`.toLowerCase();
        if (hay.includes(q)) {
          out.push({
            label: `${item.icaoId} · ${item.fltCat}`,
            hint: `⛅ ${item.name}${item.temp != null ? ' · ' + Math.round(item.temp) + '°C' : ''}`,
            go: () => ctx.selection?.select(PICK_KIND_METAR, item.icaoId, true),
          });
          if (out.length >= 4) break;
        }
      }
      for (const { item } of sigmetMap.values()) {
        const hay = `${item.hazard} ${item.firName} ${item.firId} ${item.qualifier} sigmet`.toLowerCase();
        if (hay.includes(q)) {
          out.push({
            label: `⚠ SIGMET ${item.hazard} · ${item.firId || item.icaoId}`,
            hint: item.qualifier || item.firName,
            go: () => ctx.selection?.select(PICK_KIND_SIGMET, item.id, true),
          });
          if (out.length >= 7) break;
        }
      }
      return out;
    },
  });
}
