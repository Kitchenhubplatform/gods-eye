// GeoWatch · 4D yağış radarı zaman çubuğu (RainViewer) + NASA GIBS güncel uydu görüntüsü
// Sources (free, keyless, CORS *):
//   https://api.rainviewer.com/public/weather-maps.json  → radar.past / radar.nowcast / satellite.infrared
//   https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/{layer}/default/{YYYY-MM-DD}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg
// VIIRS SNPP True Color and MODIS Terra Bands 7-2-1 stopped publishing before Dec 2026, so each product
// falls back to the currently publishing equivalent (VIIRS NOAA-20 True Color, MODIS Aqua Bands 7-2-1)
// when the requested layer has no tile for the chosen date. The product actually shown is labelled.

const RV_MANIFEST = 'https://api.rainviewer.com/public/weather-maps.json';
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';

const GIBS_PRODUCTS = {
  true: {
    label: 'Gerçek Renk',
    candidates: [
      { id: 'VIIRS_SNPP_CorrectedReflectance_TrueColor', name: 'VIIRS SNPP Gerçek Renk' },
      { id: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', name: 'VIIRS NOAA-20 Gerçek Renk' },
      { id: 'VIIRS_NOAA21_CorrectedReflectance_TrueColor', name: 'VIIRS NOAA-21 Gerçek Renk' },
    ],
  },
  thermal: {
    label: 'Termal & Bulut',
    candidates: [
      { id: 'MODIS_Terra_CorrectedReflectance_Bands721', name: 'MODIS Terra 7-2-1' },
      { id: 'MODIS_Aqua_CorrectedReflectance_Bands721', name: 'MODIS Aqua 7-2-1' },
      { id: 'VIIRS_NOAA20_CorrectedReflectance_BandsM11-I2-I1', name: 'VIIRS NOAA-20 M11-I2-I1' },
    ],
  },
};

const utcDate = (daysAgo) => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);

function tsi(unixSec) {
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(unixSec * 1000));
}

const gibsTile = (layer, date) =>
  GIBS + '/' + layer + '/default/' + date + '/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg';

async function probeImage(url) {
  try {
    const r = await fetch(url, { mode: 'cors', cache: 'force-cache' });
    if (!r.ok) return false;
    const b = await r.blob();
    return b.size > 400 && (!b.type || b.type.startsWith('image/'));
  } catch {
    return false;
  }
}

export function registerWeather4d(ctx, registry) {
  const { Cesium } = ctx;
  const viewer = ctx.viewer;
  const REL = ctx.RELIABILITY || { LIVE: 'CANLI', STALE: 'ESKİ' };
  if (!viewer || !Cesium) return;

  const state = {
    radarOn: false,
    gibsOn: false,
    host: 'https://tilecache.rainviewer.com',
    radarFrames: [],
    irFrames: [],
    mode: 'radar',
    index: 0,
    playing: false,
    opacity: 0.65,
    gibsOpacity: 0.85,
    gibsKind: 'true',
    dayBack: 0,
    gibsResolved: null,
    radarLayers: new Map(),
    activeRadarKey: null,
    gibsLayer: null,
    gibsKey: null,
    playTimer: null,
    swapSeq: 0,
    gibsSeq: 0,
    bar: null,
  };

  const requestRender = () => {
    try { if (ctx.requestRender) ctx.requestRender(); else viewer.scene.requestRender(); } catch { /* noop */ }
  };

  function frames() {
    return state.mode === 'ir' ? state.irFrames : state.radarFrames;
  }

  function frameUrl(fr) {
    if (fr.kind === 'ir') return state.host + fr.path + '/256/{z}/{x}/{y}/0/0_0.png';
    return state.host + fr.path + '/256/{z}/{x}/{y}/2/1_1.png';
  }

  function frameBadge(list, i) {
    const fr = list[i];
    if (!fr) return 'GEÇMİŞ';
    if (fr.kind === 'nowcast') return 'TAHMİN';
    const observed = list.filter((f) => f.kind !== 'nowcast');
    const latest = observed[observed.length - 1];
    return latest && fr.time === latest.time ? 'CANLI' : 'GEÇMİŞ';
  }

  function removeLayer(layer) {
    if (!layer) return;
    try { viewer.imageryLayers.remove(layer, true); } catch { /* already gone */ }
  }

  function ensureRadarLayer(fr) {
    const key = fr.kind + ':' + fr.path;
    let layer = state.radarLayers.get(key);
    if (layer) return layer;
    const provider = new Cesium.UrlTemplateImageryProvider({
      url: frameUrl(fr),
      maximumLevel: 7,
      credit: fr.kind === 'ir' ? 'Uydu IR: RainViewer.com' : 'Radar: RainViewer.com',
    });
    layer = viewer.imageryLayers.addImageryProvider(provider);
    layer.alpha = 0;
    state.radarLayers.set(key, layer);
    return layer;
  }

  function clearRadarLayers() {
    for (const layer of state.radarLayers.values()) removeLayer(layer);
    state.radarLayers.clear();
    state.activeRadarKey = null;
  }

  function showRadarFrame(i) {
    const list = frames();
    if (!state.radarOn || !list.length) return;
    state.index = Math.max(0, Math.min(list.length - 1, i));
    const fr = list[state.index];
    const key = fr.kind + ':' + fr.path;
    const next = ensureRadarLayer(fr);
    for (const j of [state.index + 1, state.index - 1]) {
      const n = list[(j + list.length) % list.length];
      if (n) ensureRadarLayer(n);
    }
    const seq = ++state.swapSeq;
    const reveal = () => {
      if (seq !== state.swapSeq || !state.radarOn) return;
      next.alpha = state.opacity;
      for (const [k, layer] of state.radarLayers) if (k !== key) layer.alpha = 0;
      state.activeRadarKey = key;
      try { viewer.imageryLayers.raiseToTop(next); } catch { /* noop */ }
      requestRender();
    };
    if (state.activeRadarKey === key || next._gwPainted) reveal();
    else {
      setTimeout(() => { next._gwPainted = true; reveal(); }, state.activeRadarKey ? 280 : 0);
    }
    paintBar();
  }

  async function loadManifest() {
    const r = await fetch(RV_MANIFEST, { mode: 'cors', cache: 'no-store' });
    if (!r.ok) throw new Error('RainViewer HTTP ' + r.status);
    const m = await r.json();
    state.host = m.host || state.host;
    const past = (m.radar?.past || []).map((f) => ({ ...f, kind: 'past' }));
    const nowcast = (m.radar?.nowcast || []).map((f) => ({ ...f, kind: 'nowcast' }));
    const ir = (m.satellite?.infrared || []).map((f) => ({ ...f, kind: 'ir' }));
    state.radarFrames = past.concat(nowcast);
    state.irFrames = ir;
    if (state.mode === 'ir' && !ir.length) state.mode = 'radar';
    return { past: past.length, nowcast: nowcast.length, ir: ir.length };
  }

  function stopPlay() {
    state.playing = false;
    if (state.playTimer) { clearInterval(state.playTimer); state.playTimer = null; }
  }

  function startPlay() {
    if (frames().length < 2) return;
    state.playing = true;
    if (state.playTimer) clearInterval(state.playTimer);
    state.playTimer = setInterval(() => {
      const cur = frames();
      if (!state.radarOn || cur.length < 2) { stopPlay(); paintBar(); return; }
      showRadarFrame((state.index + 1) % cur.length);
    }, 650);
    paintBar();
  }

  const probeCache = new Map();
  async function gibsAvailable(layer, date) {
    const key = layer + '|' + date;
    if (probeCache.has(key)) return probeCache.get(key);
    const url = GIBS + '/' + layer + '/default/' + date + '/GoogleMapsCompatible_Level9/3/2/4.jpg';
    const ok = await probeImage(url);
    probeCache.set(key, ok);
    return ok;
  }

  async function resolveGibs(kind, dayBack) {
    const product = GIBS_PRODUCTS[kind] || GIBS_PRODUCTS.true;
    for (let extra = 0; extra <= 10; extra++) {
      const date = utcDate(1 + dayBack + extra);
      for (const cand of product.candidates) {
        if (await gibsAvailable(cand.id, date)) return { ...cand, date, kind, shifted: extra };
      }
    }
    return null;
  }

  async function applyGibs() {
    if (!state.gibsOn) return;
    const seq = ++state.gibsSeq;
    const entry = registry.get('gw-gibs');
    entry?.setStatus('loading', 'GIBS · uydu görüntüsü aranıyor…');
    const resolved = await resolveGibs(state.gibsKind, state.dayBack);
    if (seq !== state.gibsSeq || !state.gibsOn) return;
    if (!resolved) {
      entry?.setStatus('err', 'GIBS · seçilen tarih için uydu görüntüsü bulunamadı', { reliabilityLabel: REL.STALE });
      state.gibsResolved = null;
      paintBar();
      return;
    }
    const key = resolved.id + '|' + resolved.date;
    if (state.gibsKey !== key) {
      const provider = new Cesium.UrlTemplateImageryProvider({
        url: gibsTile(resolved.id, resolved.date),
        maximumLevel: 9,
        credit: 'NASA GIBS / EOSDIS',
      });
      const layer = viewer.imageryLayers.addImageryProvider(provider);
      layer.alpha = 0;
      const prev = state.gibsLayer;
      state.gibsLayer = layer;
      state.gibsKey = key;
      setTimeout(() => {
        if (state.gibsLayer !== layer) { removeLayer(layer); return; }
        layer.alpha = state.gibsOpacity;
        if (prev && prev !== layer) removeLayer(prev);
        if (state.activeRadarKey) {
          const rl = state.radarLayers.get(state.activeRadarKey);
          if (rl) { try { viewer.imageryLayers.raiseToTop(rl); } catch { /* noop */ } }
        }
        requestRender();
      }, prev ? 350 : 0);
    } else if (state.gibsLayer) {
      state.gibsLayer.alpha = state.gibsOpacity;
    }
    state.gibsResolved = resolved;
    const req = utcDate(1 + state.dayBack);
    const note = resolved.date !== req ? ' · istenen ' + req + ' yok, gösterilen ' + resolved.date : '';
    const clock = ctx.timeStr ? ctx.timeStr(new Date()) : '';
    entry?.setStatus('ok', 'GIBS · ' + resolved.name + ' · ' + resolved.date + note + (clock ? ' · ' + clock : ''), { reliabilityLabel: REL.LIVE });
    entry?.setCount(1);
    paintBar();
    requestRender();
  }

  function clearGibs() {
    state.gibsSeq++;
    removeLayer(state.gibsLayer);
    state.gibsLayer = null;
    state.gibsKey = null;
    state.gibsResolved = null;
  }

  function injectStyle() {
    if (document.getElementById('gw-4d-style')) return;
    const s = document.createElement('style');
    s.id = 'gw-4d-style';
    s.textContent = [
      '#gw-4d-bar{position:fixed;left:316px;bottom:122px;z-index:36;display:none;flex-direction:column;gap:6px;',
      'min-width:320px;max-width:min(560px,calc(100vw - 340px));padding:8px 10px;border-radius:14px;',
      'background:rgba(6,12,20,.78);border:1px solid rgba(0,229,255,.28);box-shadow:0 10px 28px rgba(0,0,0,.45);',
      'backdrop-filter:blur(14px) saturate(130%);-webkit-backdrop-filter:blur(14px) saturate(130%);',
      'color:#d7f6ff;font:11px/1.3 "JetBrains Mono",ui-monospace,monospace;pointer-events:auto}',
      '#gw-4d-bar.on{display:flex}',
      '#panel.closed ~ #gw-4d-bar{left:14px;max-width:min(560px,calc(100vw - 28px))}',
      '#gw-4d-bar .gw4-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '#gw-4d-bar button{appearance:none;border:1px solid rgba(0,229,255,.35);background:rgba(0,229,255,.08);color:#e8fbff;',
      'border-radius:8px;padding:3px 8px;cursor:pointer;font:inherit}',
      '#gw-4d-bar button.on{background:rgba(0,229,255,.28);border-color:#00e5ff}',
      '#gw-4d-bar button:disabled{opacity:.35;cursor:default}',
      '#gw-4d-bar input[type=range]{flex:1 1 120px;min-width:90px;accent-color:#00e5ff}',
      '#gw-4d-bar .gw4-badge{font-size:10px;letter-spacing:.08em;padding:1px 6px;border-radius:999px;border:1px solid currentColor}',
      '#gw-4d-bar .gw4-badge.live{color:#3ddc84}',
      '#gw-4d-bar .gw4-badge.past{color:#ffd166}',
      '#gw-4d-bar .gw4-badge.fcst{color:#7cc7ff}',
      '#gw-4d-bar .gw4-time{white-space:nowrap}',
      '#gw-4d-bar .gw4-muted{color:#8fb4c4}',
      '#gw-4d-bar .gw4-title{letter-spacing:.12em;color:#7ce7ff;font-size:10px}',
      '@media (max-width:768px){',
      '#gw-4d-bar,#panel.closed ~ #gw-4d-bar{left:8px;right:8px;bottom:calc(118px + env(safe-area-inset-bottom,0px));min-width:0;max-width:none}',
      '}',
    ].join('');
    document.head.appendChild(s);
  }

  function mountBar() {
    injectStyle();
    if (state.bar) return state.bar;
    const bar = document.createElement('div');
    bar.id = 'gw-4d-bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', '4D zaman çubuğu');
    bar.innerHTML = [
      '<div class="gw4-row" data-sec="radar">',
      '<span class="gw4-title">4D RADAR</span>',
      '<button type="button" data-act="play" title="Oynat / Duraklat">▶</button>',
      '<input type="range" data-act="frame" min="0" max="0" value="0" aria-label="Zaman çizelgesi">',
      '<span class="gw4-time" data-el="time">—</span>',
      '<span class="gw4-badge" data-el="badge">GEÇMİŞ</span>',
      '<label class="gw4-muted">Opaklık <input type="range" data-act="opacity" min="10" max="100" value="65" aria-label="Opaklık"></label>',
      '<button type="button" data-act="mode-radar" class="on">Yağış Radarı</button>',
      '<button type="button" data-act="mode-ir" hidden>IR Bulut (Uydu)</button>',
      '</div>',
      '<div class="gw4-row" data-sec="gibs" hidden>',
      '<span class="gw4-title">NASA GIBS</span>',
      '<button type="button" data-act="gibs-true" class="on">Gerçek Renk</button>',
      '<button type="button" data-act="gibs-thermal">Termal &amp; Bulut</button>',
      '<button type="button" data-act="day-newer" title="Daha yeni gün">◀</button>',
      '<span class="gw4-time" data-el="gibs-date">—</span>',
      '<button type="button" data-act="day-older" title="Daha eski gün">▶</button>',
      '<label class="gw4-muted">Opaklık <input type="range" data-act="gibs-opacity" min="15" max="100" value="85" aria-label="Uydu opaklığı"></label>',
      '<span class="gw4-muted" data-el="gibs-src"></span>',
      '</div>',
    ].join('');
    document.body.appendChild(bar);
    bar.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'play') { if (state.playing) stopPlay(); else startPlay(); paintBar(); }
      else if (act === 'mode-radar') {
        state.mode = 'radar';
        const latestPast = [...state.radarFrames].reverse().find((f) => f.kind === 'past');
        state.index = latestPast ? state.radarFrames.indexOf(latestPast) : Math.max(0, state.radarFrames.length - 1);
        showRadarFrame(state.index);
      } else if (act === 'mode-ir') {
        if (!state.irFrames.length) return;
        state.mode = 'ir';
        showRadarFrame(state.irFrames.length - 1);
      } else if (act === 'gibs-true') { state.gibsKind = 'true'; applyGibs(); }
      else if (act === 'gibs-thermal') { state.gibsKind = 'thermal'; applyGibs(); }
      else if (act === 'day-older') { if (state.dayBack < 7) { state.dayBack++; applyGibs(); } }
      else if (act === 'day-newer') { if (state.dayBack > 0) { state.dayBack--; applyGibs(); } }
    });
    bar.addEventListener('input', (ev) => {
      const el = ev.target;
      const act = el.dataset.act;
      if (act === 'frame') { stopPlay(); showRadarFrame(Number(el.value)); }
      else if (act === 'opacity') {
        state.opacity = Number(el.value) / 100;
        const layer = state.activeRadarKey && state.radarLayers.get(state.activeRadarKey);
        if (layer) layer.alpha = state.opacity;
        requestRender();
      } else if (act === 'gibs-opacity') {
        state.gibsOpacity = Number(el.value) / 100;
        if (state.gibsLayer) state.gibsLayer.alpha = state.gibsOpacity;
        requestRender();
      }
    });
    state.bar = bar;
    return bar;
  }

  function paintBar() {
    const bar = mountBar();
    bar.classList.toggle('on', state.radarOn || state.gibsOn);
    bar.querySelector('[data-sec="radar"]').hidden = !state.radarOn;
    bar.querySelector('[data-sec="gibs"]').hidden = !state.gibsOn;
    if (state.radarOn) {
      const list = frames();
      const slider = bar.querySelector('[data-act="frame"]');
      slider.max = String(Math.max(0, list.length - 1));
      slider.value = String(state.index);
      const fr = list[state.index];
      bar.querySelector('[data-el="time"]').textContent = fr ? tsi(fr.time) + ' TSİ' : 'kare yok';
      const badge = frameBadge(list, state.index);
      const badgeEl = bar.querySelector('[data-el="badge"]');
      badgeEl.textContent = badge;
      badgeEl.className = 'gw4-badge ' + (badge === 'CANLI' ? 'live' : badge === 'TAHMİN' ? 'fcst' : 'past');
      bar.querySelector('[data-act="play"]').textContent = state.playing ? '⏸' : '▶';
      const irBtn = bar.querySelector('[data-act="mode-ir"]');
      irBtn.hidden = !state.irFrames.length;
      bar.querySelector('[data-act="mode-radar"]').classList.toggle('on', state.mode === 'radar');
      irBtn.classList.toggle('on', state.mode === 'ir');
    }
    if (state.gibsOn) {
      const g = state.gibsResolved;
      const req = utcDate(1 + state.dayBack);
      bar.querySelector('[data-el="gibs-date"]').textContent = (g ? g.date : req) + ' UTC';
      bar.querySelector('[data-el="gibs-src"]').textContent = g ? g.name : '';
      bar.querySelector('[data-act="gibs-true"]').classList.toggle('on', state.gibsKind === 'true');
      bar.querySelector('[data-act="gibs-thermal"]').classList.toggle('on', state.gibsKind === 'thermal');
      bar.querySelector('[data-act="day-newer"]').disabled = state.dayBack <= 0;
      bar.querySelector('[data-act="day-older"]').disabled = state.dayBack >= 7;
    }
  }

  registry.registerLayer({
    id: 'gw-radar4d',
    name: '4D Yağış Radarı Zaman Çubuğu',
    category: 'weather',
    icon: '🌧',
    color: '#4fc3f7',
    sourceBadge: 'RainViewer 4D',
    reliabilityLabel: REL.LIVE,
    defaultOn: false,
    defaultEnabled: false,
    mobileDefault: false,
    refreshMs: 10 * 60_000,
    enable: async () => {
      state.radarOn = true;
      const entry = registry.get('gw-radar4d');
      mountBar();
      try {
        const counts = await loadManifest();
        if (!state.radarOn) return;
        if (!state.radarFrames.length && !state.irFrames.length) throw new Error('RainViewer kare listesi boş');
        const latestPast = [...state.radarFrames].reverse().find((f) => f.kind === 'past');
        state.index = latestPast ? state.radarFrames.indexOf(latestPast) : Math.max(0, frames().length - 1);
        for (const fr of frames()) ensureRadarLayer(fr);
        showRadarFrame(state.index);
        entry?.setCount(frames().length);
        entry?.setStatus('ok', 'RADAR 4D · RainViewer ' + counts.past + ' geçmiş + ' + counts.nowcast + ' tahmin' + (counts.ir ? ' + ' + counts.ir + ' IR' : ''), { reliabilityLabel: REL.LIVE });
      } catch (err) {
        entry?.setStatus('err', 'RADAR 4D · RainViewer alınamadı (' + err.message + ')', { reliabilityLabel: REL.STALE });
      }
      paintBar();
    },
    disable: () => {
      state.radarOn = false;
      stopPlay();
      clearRadarLayers();
      registry.get('gw-radar4d')?.setCount(0);
      paintBar();
      requestRender();
    },
    refresh: async () => {
      if (!state.radarOn) return;
      const prev = frames()[state.index];
      const counts = await loadManifest();
      clearRadarLayers();
      const list = frames();
      let idx = prev ? list.findIndex((f) => f.path === prev.path) : -1;
      if (idx < 0) {
        const latestPast = [...state.radarFrames].reverse().find((f) => f.kind === 'past');
        idx = latestPast ? state.radarFrames.indexOf(latestPast) : Math.max(0, list.length - 1);
      }
      for (const fr of list) ensureRadarLayer(fr);
      showRadarFrame(idx);
      registry.get('gw-radar4d')?.setStatus('ok', 'RADAR 4D · RainViewer ' + counts.past + ' geçmiş + ' + counts.nowcast + ' tahmin' + (counts.ir ? ' + ' + counts.ir + ' IR' : ''), { reliabilityLabel: REL.LIVE });
    },
    count: () => (state.radarOn ? frames().length : 0),
  });

  registry.registerLayer({
    id: 'gw-gibs',
    name: 'NASA GIBS Güncel Uydu Görüntüsü',
    category: 'disaster',
    icon: '🛰',
    color: '#ffb74d',
    sourceBadge: 'NASA GIBS · Uydu',
    reliabilityLabel: REL.LIVE,
    defaultOn: false,
    defaultEnabled: false,
    mobileDefault: false,
    refreshMs: 6 * 60 * 60_000,
    enable: async () => {
      state.gibsOn = true;
      mountBar();
      paintBar();
      await applyGibs();
    },
    disable: () => {
      state.gibsOn = false;
      clearGibs();
      registry.get('gw-gibs')?.setCount(0);
      paintBar();
      requestRender();
    },
    refresh: () => applyGibs(),
    count: () => (state.gibsOn && state.gibsLayer ? 1 : 0),
  });
}
