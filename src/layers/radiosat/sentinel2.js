// RadioSat · Sentinel-2 Uydu Görüntüsü (EOX s2cloudless-2025 WMTS + Element84 Earth Search / Copernicus STAC)
import { mountSection, unmountSection, formatTSI } from './hud.js';

const LAYER_ID = 'radiosat-sentinel2';
const EOX_URL = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg';
const STAC_ENDPOINTS = [
  { name: 'Element84 Earth Search', url: 'https://earth-search.aws.element84.com/v1/search' },
  { name: 'Copernicus Data Space', url: 'https://stac.dataspace.copernicus.eu/v1/search' },
];

export function registerSentinel2(ctx, registry) {
  const { Cesium, viewer, scene, requestRender } = ctx;
  const esc = ctx.escapeHtml || ((s) => String(s ?? ''));
  const REL = ctx.RELIABILITY || { LIVE: 'CANLI', OPEN_DATA: 'AÇIK VERİ', STALE: 'ESKİ' };

  const state = {
    enabled: false,
    mosaicOn: true,
    opacity: 0.85,
    imageryLayer: null,
    polylines: null,
    scenes: [],
    selectedId: null,
    stacSource: '',
    sec: null,
    fetchSeq: 0,
  };

  function getViewportBbox() {
    try {
      const rect = viewer.camera.computeViewRectangle(scene.globe.ellipsoid);
      if (rect) {
        let west = Cesium.Math.toDegrees(rect.west);
        let south = Cesium.Math.toDegrees(rect.south);
        let east = Cesium.Math.toDegrees(rect.east);
        let north = Cesium.Math.toDegrees(rect.north);
        const cx = (west + east) / 2;
        const cy = (south + north) / 2;
        if (east - west > 4) { west = cx - 2; east = cx + 2; }
        if (north - south > 4) { south = cy - 2; north = cy + 2; }
        west = Math.max(-180, Math.min(180, west));
        east = Math.max(-180, Math.min(180, east));
        south = Math.max(-85, Math.min(85, south));
        north = Math.max(-85, Math.min(85, north));
        if (east > west && north > south) {
          return [Number(west.toFixed(3)), Number(south.toFixed(3)), Number(east.toFixed(3)), Number(north.toFixed(3))];
        }
      }
    } catch { /* fallback below */ }
    return [28.6, 40.8, 29.4, 41.3]; // İstanbul fallback
  }

  function applyMosaic() {
    if (state.imageryLayer) {
      try { viewer.imageryLayers.remove(state.imageryLayer, true); } catch { /* ignore */ }
      state.imageryLayer = null;
    }
    if (state.enabled && state.mosaicOn) {
      const provider = new Cesium.UrlTemplateImageryProvider({
        url: EOX_URL,
        maximumLevel: 14,
        credit: 'Sentinel-2 cloudless 2025 by EOX IT Services GmbH (CC BY 4.0)',
      });
      state.imageryLayer = viewer.imageryLayers.addImageryProvider(provider);
      state.imageryLayer.alpha = state.opacity;
    }
    requestRender?.();
  }

  function clearFootprint() {
    if (state.polylines) state.polylines.removeAll();
    requestRender?.();
  }

  function drawFootprint(feature) {
    clearFootprint();
    if (!state.polylines || !feature?.geometry) return;
    const geom = feature.geometry;
    const rings = [];
    if (geom.type === 'Polygon' && Array.isArray(geom.coordinates?.[0])) {
      rings.push(geom.coordinates[0]);
    } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      for (const poly of geom.coordinates) {
        if (Array.isArray(poly?.[0])) rings.push(poly[0]);
      }
    }
    const color = Cesium.Color.fromCssColorString('#38e0c0');
    for (const ring of rings) {
      const pts = [];
      for (const coord of ring) {
        if (Array.isArray(coord) && coord.length >= 2) {
          pts.push(Cesium.Cartesian3.fromDegrees(Number(coord[0]), Number(coord[1]), 500));
        }
      }
      if (pts.length >= 2) {
        state.polylines.add({
          positions: pts,
          width: 2.5,
          material: Cesium.Material.fromType('Color', { color }),
        });
      }
    }
    if (Array.isArray(feature.bbox) && feature.bbox.length >= 4) {
      const [w, s, e, n] = feature.bbox;
      try {
        viewer.camera.flyTo({
          destination: Cesium.Rectangle.fromDegrees(w - 0.15, s - 0.15, e + 0.15, n + 0.15),
          duration: 1.1,
        });
      } catch { /* ignore */ }
    }
    requestRender?.();
  }

  function extractThumb(feat) {
    const a = feat?.assets || {};
    return a.thumbnail?.href || a.rendered_preview?.href || a.QUICKLOOK?.href || '';
  }

  function renderScenes() {
    if (!state.sec) return;
    const listEl = state.sec.content.querySelector('[data-s2-list]');
    const prevWrap = state.sec.content.querySelector('[data-s2-preview-wrap]');
    if (!listEl) return;

    if (!state.scenes.length) {
      listEl.innerHTML = '<div class="rs-muted">Bu görünümde son 30 günde Sentinel-2 sahnesi bulunamadı.</div>';
      if (prevWrap) prevWrap.innerHTML = '';
      return;
    }

    listEl.innerHTML = state.scenes.map((f) => {
      const p = f.properties || {};
      const dt = p.datetime ? formatTSI(p.datetime, true) : '—';
      const cloud = Number.isFinite(Number(p['eo:cloud_cover'])) ? Number(p['eo:cloud_cover']).toFixed(0) + '% ☁' : '—';
      const active = f.id === state.selectedId ? ' active' : '';
      return `<button type="button" class="rs-item${active}" data-s2-id="${esc(f.id)}">
        <span class="rs-item-main">${esc(dt)}</span>
        <span class="rs-muted">${esc(cloud)}</span>
      </button>`;
    }).join('');

    if (prevWrap) {
      const sel = state.scenes.find((x) => x.id === state.selectedId);
      if (!sel) {
        prevWrap.innerHTML = '';
      } else {
        const p = sel.properties || {};
        const thumb = extractThumb(sel);
        const dt = p.datetime ? formatTSI(p.datetime, true) : '—';
        const cloud = Number.isFinite(Number(p['eo:cloud_cover'])) ? Number(p['eo:cloud_cover']).toFixed(1) + '%' : '—';
        const safeThumb = /^https:\/\//i.test(thumb) ? thumb : '';
        prevWrap.innerHTML = `
          <div class="rs-muted" style="margin-bottom:4px">${esc(sel.id)} · ${esc(dt)} · Bulut: ${esc(cloud)}</div>
          ${safeThumb
            ? `<a target="_blank" rel="noopener noreferrer" href="${esc(safeThumb)}" title="Tam önizlemeyi yeni sekmede aç"><img class="rs-preview" src="${esc(safeThumb)}" alt="Sentinel-2 önizleme" loading="lazy" /></a>`
            : '<div class="rs-muted">Bu sahne için açık JPEG önizleme yok.</div>'}
        `;
      }
    }
  }

  async function queryStac() {
    if (!state.enabled) return;
    const seq = ++state.fetchSeq;
    const entry = registry.get(LAYER_ID);
    state.sec?.setMeta('STAC sorgulanıyor...');

    const bbox = getViewportBbox();
    const now = new Date();
    const from = new Date(now.getTime() - 30 * 86400_000);
    const datetime = from.toISOString().slice(0, 19) + 'Z/' + now.toISOString().slice(0, 19) + 'Z';
    const qs = `?collections=sentinel-2-l2a&bbox=${bbox.join(',')}&datetime=${encodeURIComponent(datetime)}&limit=8`;

    let lastErr = null;
    for (const ep of STAC_ENDPOINTS) {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 16000);
        const r = await fetch(ep.url + qs, { mode: 'cors', signal: ctrl.signal });
        clearTimeout(t);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const json = await r.json();
        const features = Array.isArray(json.features) ? json.features : [];
        if (seq !== state.fetchSeq || !state.enabled) return;
        features.sort((a, b) => String(b.properties?.datetime || '').localeCompare(String(a.properties?.datetime || '')));
        state.scenes = features;
        state.stacSource = ep.name;
        state.selectedId = features[0]?.id || null;
        if (features[0]) drawFootprint(features[0]); else clearFootprint();
        renderScenes();
        state.sec?.setMeta(`${features.length} sahne · ${ep.name.split(' ')[0]}`);
        entry?.setCount(features.length + (state.mosaicOn ? 1 : 0));
        entry?.setStatus('ok', `SENTINEL-2 · EOX 2025 Mozaik + ${features.length} L2A sahne (${ep.name})`, { reliabilityLabel: REL.LIVE });
        return;
      } catch (e) {
        lastErr = e;
      }
    }
    if (seq !== state.fetchSeq) return;
    state.sec?.setMeta('STAC hatası');
    entry?.setStatus('err', 'SENTINEL-2 · STAC sorgusu başarısız (' + (lastErr?.message || 'hata') + ')', { reliabilityLabel: REL.STALE });
  }

  function mountHud() {
    const sec = mountSection(LAYER_ID, '🛰 SENTINEL-2 UYDU');
    sec.content.innerHTML = `
      <div class="rs-row">
        <label class="rs-chk"><input type="checkbox" data-s2-mosaic /> EOX Bulutsuz Mozaik (2025)</label>
        <button type="button" data-s2-scan>🔍 Görünümü Tara</button>
      </div>
      <div class="rs-row">
        <span class="rs-muted">Mozaik Opaklık</span>
        <input type="range" data-s2-alpha min="15" max="100" value="85" />
      </div>
      <div class="rs-list" data-s2-list></div>
      <div data-s2-preview-wrap></div>
    `;
    state.sec = sec;

    const mosaicChk = sec.content.querySelector('[data-s2-mosaic]');
    const alphaIn = sec.content.querySelector('[data-s2-alpha]');
    mosaicChk.checked = state.mosaicOn;
    alphaIn.value = String(Math.round(state.opacity * 100));

    mosaicChk.addEventListener('change', () => {
      state.mosaicOn = mosaicChk.checked;
      applyMosaic();
      registry.get(LAYER_ID)?.setCount(state.scenes.length + (state.mosaicOn ? 1 : 0));
    });
    alphaIn.addEventListener('input', () => {
      state.opacity = Number(alphaIn.value) / 100;
      if (state.imageryLayer) { state.imageryLayer.alpha = state.opacity; requestRender?.(); }
    });
    sec.content.querySelector('[data-s2-scan]').addEventListener('click', () => queryStac());
    sec.content.querySelector('[data-s2-list]').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-s2-id]');
      if (!btn) return;
      state.selectedId = btn.dataset.s2Id;
      const feat = state.scenes.find((x) => x.id === state.selectedId);
      if (feat) drawFootprint(feat);
      renderScenes();
    });
  }

  registry.registerLayer({
    id: LAYER_ID,
    name: 'Sentinel-2 Uydu Görüntüsü & STAC',
    category: 'space',
    icon: '🛰',
    color: '#4fc3f7',
    sourceBadge: 'EOX · Earth Search',
    reliabilityLabel: REL.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 30 * 60_000,
    init: () => {
      state.polylines = scene.primitives.add(new Cesium.PolylineCollection());
      state.polylines.show = false;
    },
    enable: async () => {
      state.enabled = true;
      if (state.polylines) state.polylines.show = true;
      mountHud();
      applyMosaic();
      await queryStac();
    },
    disable: () => {
      state.enabled = false;
      state.fetchSeq++;
      if (state.imageryLayer) {
        try { viewer.imageryLayers.remove(state.imageryLayer, true); } catch { /* ignore */ }
        state.imageryLayer = null;
      }
      if (state.polylines) { state.polylines.removeAll(); state.polylines.show = false; }
      state.scenes = [];
      state.selectedId = null;
      unmountSection(LAYER_ID);
      state.sec = null;
      registry.get(LAYER_ID)?.setCount(0);
      requestRender?.();
    },
    refresh: () => queryStac(),
    count: () => (state.enabled ? state.scenes.length + (state.mosaicOn ? 1 : 0) : 0),
  });
}
