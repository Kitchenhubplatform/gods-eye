// RadioSat · 4D Bulut & Yağış Zaman Çizelgesi (NASA GIBS GOES-East/West, Himawari-9 IR, IMERG 30-dk)
import { mountSection, unmountSection, formatTSI } from './hud.js';

const LAYER_ID = 'radiosat-clouds4d';
const GIBS_BASE = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';

const PRODUCTS = [
  {
    id: 'GOES-East_ABI_GeoColor',
    label: 'GOES-East GeoColor (Amerika / Atlantik · 10 dk)',
    tms: 'GoogleMapsCompatible_Level7',
    maxLevel: 7,
    stepMin: 10,
    lagMin: 30,
    frames: 12,
    credit: 'NASA GIBS / NOAA GOES-East ABI',
  },
  {
    id: 'GOES-West_ABI_GeoColor',
    label: 'GOES-West GeoColor (Pasifik · 10 dk)',
    tms: 'GoogleMapsCompatible_Level7',
    maxLevel: 7,
    stepMin: 10,
    lagMin: 30,
    frames: 12,
    credit: 'NASA GIBS / NOAA GOES-West ABI',
  },
  {
    id: 'GOES-East_ABI_Band13_Clean_Infrared',
    label: 'GOES-East Kızılötesi Bulut (Band 13 · 10 dk)',
    tms: 'GoogleMapsCompatible_Level6',
    maxLevel: 6,
    stepMin: 10,
    lagMin: 30,
    frames: 12,
    credit: 'NASA GIBS / NOAA GOES-East IR',
  },
  {
    id: 'Himawari_AHI_Band13_Clean_Infrared',
    label: 'Himawari Kızılötesi Bulut (Asya-Pasifik · 10 dk)',
    tms: 'GoogleMapsCompatible_Level6',
    maxLevel: 6,
    stepMin: 10,
    lagMin: 30,
    frames: 12,
    credit: 'NASA GIBS / JMA Himawari AHI',
  },
  {
    id: 'IMERG_Precipitation_Rate_30min',
    label: 'IMERG Küresel Yağış Hızı (30 dk)',
    tms: 'GoogleMapsCompatible_Level6',
    maxLevel: 6,
    stepMin: 30,
    lagMin: 360,
    frames: 12,
    credit: 'NASA GIBS / GPM IMERG',
  },
];

function buildFrames(prod) {
  const stepMs = prod.stepMin * 60_000;
  const anchor = Math.floor((Date.now() - prod.lagMin * 60_000) / stepMs) * stepMs;
  const out = [];
  for (let i = prod.frames - 1; i >= 0; i--) {
    const t = new Date(anchor - i * stepMs);
    const iso = t.toISOString().replace(/\.\d{3}Z$/, 'Z');
    out.push({ time: t, iso });
  }
  return out;
}

export function registerClouds4d(ctx, registry) {
  const { Cesium, viewer, requestRender } = ctx;
  const REL = ctx.RELIABILITY || { LIVE: 'CANLI', DELAYED: 'GECİKMİŞ' };

  const state = {
    enabled: false,
    productIdx: 0,
    frames: [],
    frameIdx: 0,
    opacity: 0.78,
    playing: false,
    timer: null,
    layerCache: new Map(), // key -> ImageryLayer
    activeKey: null,
    sec: null,
  };

  function currentProduct() {
    return PRODUCTS[state.productIdx] || PRODUCTS[0];
  }

  function clearLayers() {
    for (const lyr of state.layerCache.values()) {
      try { viewer.imageryLayers.remove(lyr, true); } catch { /* ignore */ }
    }
    state.layerCache.clear();
    state.activeKey = null;
    requestRender?.();
  }

  function stopPlay() {
    state.playing = false;
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
  }

  function ensureFrameLayer(prod, fr) {
    const key = prod.id + '|' + fr.iso;
    let lyr = state.layerCache.get(key);
    if (!lyr) {
      const url = `${GIBS_BASE}/${prod.id}/default/${fr.iso}/${prod.tms}/{z}/{y}/{x}.png`;
      lyr = viewer.imageryLayers.addImageryProvider(new Cesium.UrlTemplateImageryProvider({
        url,
        maximumLevel: prod.maxLevel,
        credit: prod.credit,
      }));
      lyr.alpha = 0;
      lyr.show = false;
      state.layerCache.set(key, lyr);
    }
    return { key, lyr };
  }

  function showFrame(idx) {
    if (!state.enabled || !state.frames.length) return;
    const clamped = ((idx % state.frames.length) + state.frames.length) % state.frames.length;
    state.frameIdx = clamped;
    const prod = currentProduct();
    const fr = state.frames[clamped];
    const { key, lyr } = ensureFrameLayer(prod, fr);

    for (const [k, other] of state.layerCache) {
      if (k !== key) { other.show = false; other.alpha = 0; }
    }
    lyr.show = true;
    lyr.alpha = state.opacity;
    state.activeKey = key;
    paintHud();
    requestRender?.();
  }

  function startPlay() {
    if (state.frames.length < 2) return;
    stopPlay();
    state.playing = true;
    state.timer = setInterval(() => {
      if (!state.enabled) { stopPlay(); return; }
      showFrame(state.frameIdx + 1);
    }, 900);
    paintHud();
  }

  function loadProduct() {
    stopPlay();
    clearLayers();
    const prod = currentProduct();
    state.frames = buildFrames(prod);
    state.frameIdx = state.frames.length - 1;
    showFrame(state.frameIdx);
    const entry = registry.get(LAYER_ID);
    entry?.setCount(state.frames.length);
    entry?.setStatus('ok', `4D BULUT · ${prod.label} · ${formatTSI(state.frames[state.frameIdx].time)}`, { reliabilityLabel: REL.LIVE });
  }

  function paintHud() {
    if (!state.sec) return;
    const fr = state.frames[state.frameIdx];
    const slider = state.sec.content.querySelector('[data-c4-slider]');
    const timeEl = state.sec.content.querySelector('[data-c4-time]');
    const playBtn = state.sec.content.querySelector('[data-c4-play]');
    if (slider) {
      slider.max = String(Math.max(0, state.frames.length - 1));
      slider.value = String(state.frameIdx);
    }
    if (timeEl) timeEl.textContent = fr ? formatTSI(fr.time, true) : '—';
    if (playBtn) playBtn.textContent = state.playing ? '⏸' : '▶';
    state.sec.setMeta(`${state.frameIdx + 1}/${state.frames.length} kare`);
  }

  function mountHud() {
    const sec = mountSection(LAYER_ID, '☁ 4D BULUT & YAĞIŞ');
    sec.content.innerHTML = `
      <div class="rs-row">
        <select data-c4-prod aria-label="4D Bulut katmanı">
          ${PRODUCTS.map((p, i) => `<option value="${i}">${p.label}</option>`).join('')}
        </select>
      </div>
      <div class="rs-row">
        <button type="button" data-c4-prev title="Önceki kare">◀</button>
        <button type="button" data-c4-play title="Oynat / Duraklat">▶</button>
        <button type="button" data-c4-next title="Sonraki kare">▶|</button>
        <input type="range" data-c4-slider min="0" max="11" value="11" aria-label="Zaman karesi" />
      </div>
      <div class="rs-row" style="justify-content:space-between">
        <span class="rs-muted" data-c4-time>—</span>
        <label class="rs-chk">Opaklık <input type="range" data-c4-alpha min="15" max="100" value="78" style="width:72px" /></label>
      </div>
    `;
    state.sec = sec;

    const prodSel = sec.content.querySelector('[data-c4-prod]');
    const alphaIn = sec.content.querySelector('[data-c4-alpha]');
    prodSel.value = String(state.productIdx);
    alphaIn.value = String(Math.round(state.opacity * 100));

    prodSel.addEventListener('change', () => { state.productIdx = Number(prodSel.value); loadProduct(); });
    sec.content.querySelector('[data-c4-play]').addEventListener('click', () => { if (state.playing) { stopPlay(); paintHud(); } else startPlay(); });
    sec.content.querySelector('[data-c4-prev]').addEventListener('click', () => { stopPlay(); showFrame(state.frameIdx - 1); });
    sec.content.querySelector('[data-c4-next]').addEventListener('click', () => { stopPlay(); showFrame(state.frameIdx + 1); });
    sec.content.querySelector('[data-c4-slider]').addEventListener('input', (ev) => { stopPlay(); showFrame(Number(ev.target.value)); });
    alphaIn.addEventListener('input', () => {
      state.opacity = Number(alphaIn.value) / 100;
      const cur = state.activeKey && state.layerCache.get(state.activeKey);
      if (cur) { cur.alpha = state.opacity; requestRender?.(); }
    });
  }

  registry.registerLayer({
    id: LAYER_ID,
    name: '4D Bulut & Yağış Zaman Çizelgesi',
    category: 'weather',
    icon: '☁',
    color: '#90caf9',
    sourceBadge: 'NASA GIBS · 4D',
    reliabilityLabel: REL.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 10 * 60_000,
    enable: async () => {
      state.enabled = true;
      mountHud();
      loadProduct();
    },
    disable: () => {
      state.enabled = false;
      stopPlay();
      clearLayers();
      unmountSection(LAYER_ID);
      state.sec = null;
      registry.get(LAYER_ID)?.setCount(0);
      requestRender?.();
    },
    refresh: () => { if (state.enabled) loadProduct(); },
    count: () => (state.enabled ? state.frames.length : 0),
  });
}
