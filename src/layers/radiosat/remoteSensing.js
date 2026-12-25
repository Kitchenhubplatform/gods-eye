// RadioSat · Açık Uzaktan Algılama Katmanları (NASA GIBS Günlük WMTS — Aerosol, SST, Bulut, Kar, Taşkın)
import { mountSection, unmountSection, utcDateStr } from './hud.js';

const LAYER_ID = 'radiosat-sensing';
const GIBS_BASE = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';

const OVERLAYS = [
  {
    id: 'MODIS_Aqua_Aerosol_Optical_Depth_3km',
    label: 'Aerosol Optik Derinliği (MODIS Aqua AOD 3km)',
    tms: 'GoogleMapsCompatible_Level6',
    maxLevel: 6,
  },
  {
    id: 'MODIS_Aqua_Cloud_Top_Temp_Day',
    label: 'Bulut Tepe Sıcaklığı (MODIS Aqua Gündüz)',
    tms: 'GoogleMapsCompatible_Level6',
    maxLevel: 6,
  },
  {
    id: 'VIIRS_NOAA20_Brightness_Temp_BandI5_Day',
    label: 'Parlaklık Sıcaklığı — Gündüz (VIIRS NOAA-20 I5)',
    tms: 'GoogleMapsCompatible_Level9',
    maxLevel: 9,
  },
  {
    id: 'VIIRS_NOAA20_Brightness_Temp_BandI5_Night',
    label: 'Parlaklık Sıcaklığı — Gece (VIIRS NOAA-20 I5)',
    tms: 'GoogleMapsCompatible_Level9',
    maxLevel: 9,
  },
  {
    id: 'GHRSST_L4_MUR_Sea_Surface_Temperature',
    label: 'Deniz Yüzeyi Sıcaklığı (GHRSST MUR SST)',
    tms: 'GoogleMapsCompatible_Level7',
    maxLevel: 7,
  },
  {
    id: 'VIIRS_NOAA20_NDSI_Snow_Cover',
    label: 'Kar Örtüsü (VIIRS NOAA-20 NDSI)',
    tms: 'GoogleMapsCompatible_Level8',
    maxLevel: 8,
  },
  {
    id: 'VIIRS_Combined_Flood_1-Day',
    label: '1 Günlük Taşkın Tespiti (VIIRS Flood)',
    tms: 'GoogleMapsCompatible_Level9',
    maxLevel: 9,
  },
];

function shiftDate(ymd, deltaDays) {
  const parts = String(ymd).split('-').map(Number);
  const d = new Date(Date.UTC(parts[0], (parts[1] || 1) - 1, parts[2] || 1));
  d.setUTCDate(d.getUTCDate() + deltaDays);
  const today = utcDateStr(0);
  const pad = (n) => String(n).padStart(2, '0');
  const next = d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  return next > today ? today : next;
}

export function registerRemoteSensing(ctx, registry) {
  const { Cesium, viewer, requestRender } = ctx;
  const REL = ctx.RELIABILITY || { LIVE: 'CANLI', OPEN_DATA: 'AÇIK VERİ' };

  const state = {
    enabled: false,
    overlayIdx: 0,
    date: utcDateStr(1), // Yesterday UTC guarantees complete global tiles
    opacity: 0.78,
    imageryLayer: null,
    sec: null,
  };

  function removeImagery() {
    if (state.imageryLayer) {
      try { viewer.imageryLayers.remove(state.imageryLayer, true); } catch { /* ignore */ }
      state.imageryLayer = null;
    }
  }

  function applyOverlay() {
    removeImagery();
    if (!state.enabled) return;
    const ov = OVERLAYS[state.overlayIdx] || OVERLAYS[0];
    const url = `${GIBS_BASE}/${ov.id}/default/${state.date}/${ov.tms}/{z}/{y}/{x}.png`;
    const provider = new Cesium.UrlTemplateImageryProvider({
      url,
      maximumLevel: ov.maxLevel,
      credit: 'NASA GIBS / EOSDIS (' + ov.id + ')',
    });
    state.imageryLayer = viewer.imageryLayers.addImageryProvider(provider);
    state.imageryLayer.alpha = state.opacity;

    const dateIn = state.sec?.content.querySelector('[data-rs-date]');
    if (dateIn) dateIn.value = state.date;
    state.sec?.setMeta(state.date + ' UTC');

    const entry = registry.get(LAYER_ID);
    entry?.setCount(1);
    entry?.setStatus('ok', `UZAKTAN ALGILAMA · ${ov.label} (${state.date} UTC)`, { reliabilityLabel: REL.LIVE });
    requestRender?.();
  }

  function mountHud() {
    const sec = mountSection(LAYER_ID, '🌡 UZAKTAN ALGILAMA');
    sec.content.innerHTML = `
      <div class="rs-row">
        <select data-rs-ov aria-label="Uzaktan algılama katmanı">
          ${OVERLAYS.map((o, i) => `<option value="${i}">${o.label}</option>`).join('')}
        </select>
      </div>
      <div class="rs-row">
        <button type="button" data-rs-prev title="Önceki gün">◀</button>
        <input type="date" data-rs-date max="${utcDateStr(0)}" value="${state.date}" aria-label="Tarih (UTC)" />
        <button type="button" data-rs-next title="Sonraki gün">▶</button>
      </div>
      <div class="rs-row">
        <span class="rs-muted">Opaklık</span>
        <input type="range" data-rs-alpha min="15" max="100" value="78" />
      </div>
    `;
    state.sec = sec;

    const ovSel = sec.content.querySelector('[data-rs-ov]');
    const dateIn = sec.content.querySelector('[data-rs-date]');
    const alphaIn = sec.content.querySelector('[data-rs-alpha]');
    ovSel.value = String(state.overlayIdx);
    alphaIn.value = String(Math.round(state.opacity * 100));

    ovSel.addEventListener('change', () => { state.overlayIdx = Number(ovSel.value); applyOverlay(); });
    dateIn.addEventListener('change', () => { if (dateIn.value) { state.date = dateIn.value; applyOverlay(); } });
    sec.content.querySelector('[data-rs-prev]').addEventListener('click', () => { state.date = shiftDate(state.date, -1); applyOverlay(); });
    sec.content.querySelector('[data-rs-next]').addEventListener('click', () => { state.date = shiftDate(state.date, 1); applyOverlay(); });
    alphaIn.addEventListener('input', () => {
      state.opacity = Number(alphaIn.value) / 100;
      if (state.imageryLayer) { state.imageryLayer.alpha = state.opacity; requestRender?.(); }
    });
  }

  registry.registerLayer({
    id: LAYER_ID,
    name: 'Açık Uzaktan Algılama Katmanları',
    category: 'weather',
    icon: '🌡',
    color: '#ff9a1f',
    sourceBadge: 'NASA GIBS',
    reliabilityLabel: REL.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 6 * 60 * 60_000,
    enable: async () => {
      state.enabled = true;
      mountHud();
      applyOverlay();
    },
    disable: () => {
      state.enabled = false;
      removeImagery();
      unmountSection(LAYER_ID);
      state.sec = null;
      registry.get(LAYER_ID)?.setCount(0);
      requestRender?.();
    },
    refresh: () => applyOverlay(),
    count: () => (state.enabled && state.imageryLayer ? 1 : 0),
  });
}
