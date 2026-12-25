// Hyper-Realism Layer: Free Global 3D Terrain (Esri WorldElevation3D) + Cesium World Terrain (ion),
// Esri World Imagery Clarity (Maxar) + Reference Labels, Architectural Dark-Glass OSM 3D Buildings,
// Google Photorealistic 3D Tiles (optional 1-click key), Vivid Rayleigh Atmosphere, Sun/Night Lights & Oblique Zoom.
import * as Cesium from 'cesium';

const LS_ION = 'ge.ionToken', LS_GOOGLE = 'ge.googleKey';
const ESRI_TERRAIN_URL = 'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer';
const ESRI_LABELS_URL = 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

/** Tokens: URL override (?ionToken= / ?googleKey=, persisted in localStorage, empty value clears) → localStorage → build-time env. */
export function readTokens() {
  const url = new URL(location.href);
  const pick = (param, lsKey, envVal) => {
    if (url.searchParams.has(param)) {
      const v = (url.searchParams.get(param) || '').trim();
      try { v ? localStorage.setItem(lsKey, v) : localStorage.removeItem(lsKey); } catch { /* private mode */ }
      url.searchParams.delete(param);
      if (v) return v;
    }
    try { const s = localStorage.getItem(lsKey); if (s) return s; } catch { /* ignore */ }
    return (envVal || '').trim();
  };
  const ion = pick('ionToken', LS_ION, import.meta.env.VITE_CESIUM_ION_TOKEN);
  const google = pick('googleKey', LS_GOOGLE, import.meta.env.VITE_GOOGLE_MAPS_KEY);
  if (url.href !== location.href) history.replaceState(null, '', url.pathname + url.search + url.hash);
  return { ion, google };
}

/** Save or clear user-provided Cesium ion / Google Maps keys in localStorage. */
export function saveTokens({ ion, google } = {}) {
  try {
    if (ion !== undefined) {
      const v = String(ion || '').trim();
      if (v) localStorage.setItem(LS_ION, v);
      else localStorage.removeItem(LS_ION);
    }
    if (google !== undefined) {
      const v = String(google || '').trim();
      if (v) localStorage.setItem(LS_GOOGLE, v);
      else localStorage.removeItem(LS_GOOGLE);
    }
    return true;
  } catch {
    return false;
  }
}

export const NIGHT_LIGHTS = () => new Cesium.UrlTemplateImageryProvider({
  url: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png',
  maximumLevel: 8, credit: 'NASA Black Marble (GIBS/EOSDIS)',
});

export const LABELS_OVERLAY = () => new Cesium.UrlTemplateImageryProvider({
  url: ESRI_LABELS_URL,
  maximumLevel: 16,
  credit: 'Esri Reference Boundaries & Places',
});

export function makeBasemaps(tokens) {
  const maps = {
    clarity: {
      label: 'Uydu Clarity HD',
      make: () => new Cesium.UrlTemplateImageryProvider({
        url: 'https://clarity.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        maximumLevel: 19,
        credit: 'Esri World Imagery Clarity (Maxar)',
      }),
    },
    sat: {
      label: 'Uydu Standart',
      make: () => new Cesium.UrlTemplateImageryProvider({
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        maximumLevel: 19,
        credit: 'Esri, Maxar, Earthstar Geographics',
      }),
    },
    dark: {
      label: 'Karanlık',
      make: () => new Cesium.UrlTemplateImageryProvider({
        url: 'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        maximumLevel: 16,
        credit: 'Esri, HERE, Garmin, © OpenStreetMap contributors',
      }),
    },
    osm: {
      label: 'OSM',
      make: () => new Cesium.OpenStreetMapImageryProvider({ url: 'https://tile.openstreetmap.org/' }),
    },
  };
  if (tokens.ion) {
    maps.bing = {
      label: 'Bing (ion)',
      make: () => Cesium.createWorldImageryAsync({ style: Cesium.IonWorldImageryStyle.AERIAL_WITH_LABELS }),
    };
  }
  return maps;
}

/**
 * ctx: { viewer, LOW_POWER, toast, requestRender, onStatus(text, state) }
 */
export function createRealism(ctx, tokens) {
  const { viewer, LOW_POWER } = ctx;
  const scene = viewer.scene, globe = scene.globe;
  const hasTiles = !!(tokens.ion || tokens.google);
  const basemaps = makeBasemaps(tokens);
  const state = { mode: 'real', basemap: null, night: false, tiles3d: hasTiles, sunNow: true, tilesActive: false, terrainReady: false };
  let baseLayer = null, labelsLayer = null, nightLayer = null, tileset = null, tilesetLoading = null, geocoder = null;

  // Sharp HiDPI rendering + MSAA + smooth camera controller inertia
  try {
    if (LOW_POWER) {
      viewer.useBrowserRecommendedResolution = false;
      const dpr = window.devicePixelRatio || 1;
      viewer.resolutionScale = Math.min(dpr, 2) / dpr;
    } else {
      viewer.resolutionScale = Math.min(window.devicePixelRatio || 1, 1.75);
    }
    if (!LOW_POWER && typeof scene.msaaSamples === 'number') scene.msaaSamples = 4;
    globe.maximumScreenSpaceError = LOW_POWER ? 1.5 : 1.25;
    globe.tileCacheSize = LOW_POWER ? 200 : 320;
    const ctrl = scene.screenSpaceCameraController;
    ctrl.inertiaSpin = 0.92;
    ctrl.inertiaTranslate = 0.92;
    ctrl.inertiaZoom = 0.85;
    ctrl.minimumZoomDistance = 160;
    ctrl.maximumZoomDistance = 3.6e7;
    ctrl.enableCollisionDetection = true;
  } catch { /* graceful on older WebGL */ }

  if (tokens.google) Cesium.GoogleMaps.defaultApiKey = tokens.google;
  if (tokens.ion) Cesium.Ion.defaultAccessToken = tokens.ion;

  // Google ToS: Photorealistic 3D Tiles must be paired with the Google geocoder.
  if (tokens.google) geocoder = new Cesium.GoogleGeocoderService({ key: tokens.google });
  else if (tokens.ion) geocoder = new Cesium.IonGeocoderService({ scene, geocodeProviderType: Cesium.IonGeocodeProviderType.GOOGLE });

  // 3D Global Terrain: Cesium World Terrain if ion token present, otherwise FREE Esri WorldElevation3D!
  async function initTerrain() {
    if (tokens.ion) {
      try {
        const t = await Cesium.createWorldTerrainAsync({ requestVertexNormals: true, requestWaterMask: !LOW_POWER });
        viewer.terrainProvider = t;
        state.terrainReady = true;
        globe.depthTestAgainstTerrain = false; // keep OSINT markers visible above terrain
        if (typeof scene.verticalExaggeration === 'number') {
          scene.verticalExaggeration = state.mode === 'real' ? 1.35 : 1.0;
        }
        ctx.onStatus('ARAZİ · Cesium World 3D Terrain aktif (1.35× kabartma)', 'ok');
        ctx.requestRender();
        return;
      } catch (e) {
        ctx.onStatus(`ARAZİ · ion arazi başarısız (${e.message || e}); ücretsiz 3D araziye geçiliyor`, 'warn');
      }
    }
    try {
      const esriTerrain = await Cesium.ArcGISTiledElevationTerrainProvider.fromUrl(ESRI_TERRAIN_URL);
      viewer.terrainProvider = esriTerrain;
      state.terrainReady = true;
      globe.depthTestAgainstTerrain = false;
      if (typeof scene.verticalExaggeration === 'number') {
        scene.verticalExaggeration = state.mode === 'real' ? 1.35 : 1.0;
      }
      ctx.onStatus('ARAZİ · Esri World 3D Elevation aktif (1.35× kabartma)', 'ok');
      ctx.requestRender();
    } catch (e) {
      ctx.onStatus(`ARAZİ · 3D arazi alınamadı (${e.message || e})`, 'warn');
    }
  }
  initTerrain();

  // Real-time clock so the sun / terminator / night lights match the actual time.
  viewer.clock.currentTime = Cesium.JulianDate.now();
  viewer.clock.clockStep = Cesium.ClockStep.SYSTEM_CLOCK;
  viewer.clock.shouldAnimate = true;

  // === Zero-Token Architectural Dark-Glass OSM 3D Buildings (Overpass API) ===
  const osmBuildingsDs = new Cesium.CustomDataSource('osm-3d-buildings');
  viewer.dataSources.add(osmBuildingsDs);
  const loadedCells = new Set();
  const seenBuildingIds = new Set();
  let buildingTimer = null;
  let buildingInflight = false;

  function estimateBuildingHeight(tags = {}, id = 0) {
    const rawH = parseFloat(String(tags.height || '').replace(',', '.'));
    if (Number.isFinite(rawH) && rawH > 2 && rawH < 650) return rawH;
    const levels = parseFloat(String(tags['building:levels'] || '').replace(',', '.'));
    if (Number.isFinite(levels) && levels > 0 && levels < 160) return levels * 3.5;
    // Deterministic realistic height variation per building ID
    const jitter = ((Math.abs(Number(id) || 0) * 2654435761) % 100) / 100;
    const b = String(tags.building || '').toLowerCase();
    if (b === 'skyscraper' || b === 'tower') return 62 + jitter * 48;
    if (b === 'office' || b === 'commercial' || b === 'hotel') return 22 + jitter * 26;
    if (b === 'apartments' || b === 'residential') return 14 + jitter * 18;
    if (b === 'hospital' || b === 'university' || b === 'public') return 16 + jitter * 14;
    if (b === 'industrial' || b === 'warehouse' || b === 'retail') return 9 + jitter * 7;
    if (b === 'house' || b === 'detached') return 6.5 + jitter * 4;
    return 10 + jitter * 14;
  }

  async function fetchOsmBuildingsAround(lat, lon) {
    if (buildingInflight || LOW_POWER) return;
    const cellKey = `${(Math.round(lat * 220) / 220).toFixed(3)},${(Math.round(lon * 220) / 220).toFixed(3)}`;
    if (loadedCells.has(cellKey)) return;
    loadedCells.add(cellKey);
    buildingInflight = true;
    try {
      const q = `[out:json][timeout:7];way["building"](around:560,${lat.toFixed(5)},${lon.toFixed(5)});out geom 240;`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7500);
      const r = await fetch(OVERPASS_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8', Accept: 'application/json' },
        body: `data=${encodeURIComponent(q)}`,
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!r.ok) { loadedCells.delete(cellKey); return; }
      const json = await r.json();
      const els = Array.isArray(json?.elements) ? json.elements : [];

      // Keep total entity count bounded for 60fps
      if (osmBuildingsDs.entities.values.length > 560) {
        osmBuildingsDs.entities.removeAll();
        seenBuildingIds.clear();
        loadedCells.clear();
        loadedCells.add(cellKey);
      }

      osmBuildingsDs.entities.suspendEvents();
      for (const el of els) {
        if (!el?.id || seenBuildingIds.has(el.id) || !Array.isArray(el.geometry) || el.geometry.length < 3) continue;
        const coords = [];
        for (const pt of el.geometry) {
          if (typeof pt.lon === 'number' && typeof pt.lat === 'number') coords.push(pt.lon, pt.lat);
        }
        if (coords.length < 6) continue;
        seenBuildingIds.add(el.id);
        const h = estimateBuildingHeight(el.tags, el.id);
        // Sleek architectural dark-glass / tactical-lit palette by height tier
        let fillCss = '#1c2c3d', fillAlpha = 0.78, outCss = '#4b6b88', outAlpha = 0.34;
        if (h >= 34) {
          fillCss = '#0e243d'; fillAlpha = 0.88; outCss = '#38bdf8'; outAlpha = 0.58;
        } else if (h >= 16) {
          fillCss = '#152e48'; fillAlpha = 0.83; outCss = '#5da9d9'; outAlpha = 0.44;
        }
        osmBuildingsDs.entities.add({
          id: `osm-bldg-${el.id}`,
          polygon: {
            hierarchy: Cesium.Cartesian3.fromDegreesArray(coords),
            height: 0,
            extrudedHeight: h,
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
            extrudedHeightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
            material: Cesium.Color.fromCssColorString(fillCss).withAlpha(fillAlpha),
            outline: true,
            outlineColor: Cesium.Color.fromCssColorString(outCss).withAlpha(outAlpha),
            closeTop: true,
            closeBottom: false,
          },
        });
      }
      osmBuildingsDs.entities.resumeEvents();
      ctx.requestRender();
    } catch {
      loadedCells.delete(cellKey);
    } finally {
      buildingInflight = false;
    }
  }

  function scheduleOsmBuildings() {
    if (LOW_POWER || state.tilesActive || state.mode !== 'real' || scene.mode !== Cesium.SceneMode.SCENE3D) {
      osmBuildingsDs.show = false;
      return;
    }
    const carto = viewer.camera.positionCartographic;
    const h = carto?.height ?? 1e7;
    if (h > 6500) {
      osmBuildingsDs.show = false;
      return;
    }
    osmBuildingsDs.show = true;
    clearTimeout(buildingTimer);
    buildingTimer = setTimeout(() => {
      let lat = Cesium.Math.toDegrees(carto.latitude);
      let lon = Cesium.Math.toDegrees(carto.longitude);
      try {
        const ray = viewer.camera.getPickRay(new Cesium.Cartesian2(scene.canvas.clientWidth / 2, scene.canvas.clientHeight / 2));
        const hit = ray ? globe.pick(ray, scene) : null;
        if (hit) {
          const c = Cesium.Cartographic.fromCartesian(hit);
          lat = Cesium.Math.toDegrees(c.latitude);
          lon = Cesium.Math.toDegrees(c.longitude);
        }
      } catch { /* use nadir */ }
      fetchOsmBuildingsAround(lat, lon);
    }, 500);
  }

  function tuneBaseLayer() {
    if (!baseLayer) return;
    if (state.mode === 'real' && state.basemap === 'clarity') {
      baseLayer.brightness = 1.03;
      baseLayer.contrast = 1.18;
      baseLayer.saturation = 1.22;
      baseLayer.gamma = 0.94;
    } else if (state.mode === 'real' && (state.basemap === 'sat' || state.basemap === 'bing')) {
      baseLayer.brightness = 1.04;
      baseLayer.contrast = 1.16;
      baseLayer.saturation = 1.18;
      baseLayer.gamma = 0.95;
    } else {
      baseLayer.brightness = 1.0;
      baseLayer.contrast = 1.0;
      baseLayer.saturation = 1.0;
      baseLayer.gamma = 1.0;
    }
  }

  function applyLabelsOverlay() {
    const want = state.mode === 'real' && (state.basemap === 'sat' || state.basemap === 'clarity');
    if (want && !labelsLayer) {
      labelsLayer = viewer.imageryLayers.addImageryProvider(LABELS_OVERLAY());
      labelsLayer.alpha = 0.62;
      labelsLayer.brightness = 1.06;
    }
    if (labelsLayer) {
      labelsLayer.show = want;
      if (want) viewer.imageryLayers.raiseToTop(labelsLayer);
    }
  }

  async function setBasemap(key) {
    if (!basemaps[key]) key = 'clarity';
    state.basemap = key;
    let provider;
    try {
      provider = await basemaps[key].make();
    } catch (e) {
      console.warn('basemap failed', key, e?.message || e);
      if (key === 'bing') {
        delete basemaps.bing;
        if (!tokens.google) { geocoder = null; state.tiles3d = false; }
        ctx.onStatus(`ION · token reddedildi (${e?.message || e}); ücretsiz Esri Clarity HD moduna geçildi`, 'err');
        ctx.toast('Cesium ion token geçersiz — Esri Clarity HD uydu görüntüsüne geçildi');
        ctx.onBasemapsChanged?.();
      }
      if (key !== 'clarity') return setBasemap('clarity');
      if (key !== 'sat') return setBasemap('sat');
      return;
    }
    if (state.basemap !== key) return;
    if (baseLayer) viewer.imageryLayers.remove(baseLayer, true);
    baseLayer = viewer.imageryLayers.addImageryProvider(provider, 0);
    tuneBaseLayer();
    applyNight();
    applyLabelsOverlay();
    ctx.requestRender();
  }

  function applyNight() {
    const want = state.mode === 'real' && state.night;
    if (want && !nightLayer) {
      nightLayer = viewer.imageryLayers.addImageryProvider(NIGHT_LIGHTS());
      nightLayer.dayAlpha = 0.0;
      nightLayer.nightAlpha = 1.0;
      nightLayer.brightness = 1.9;
      nightLayer.contrast = 1.28;
    }
    if (nightLayer) {
      nightLayer.show = want;
      viewer.imageryLayers.raiseToTop(nightLayer);
    }
    if (labelsLayer && labelsLayer.show) viewer.imageryLayers.raiseToTop(labelsLayer);
  }

  function applyMode(mode) {
    state.mode = mode;
    const real = mode === 'real';
    document.documentElement.classList.toggle('mode-real', real);
    document.documentElement.classList.toggle('mode-tactical', !real);

    // Vivid daytime satellite Earth on every device; night shading activates when user toggles night lights.
    globe.enableLighting = real && state.night;
    globe.dynamicAtmosphereLighting = real;
    globe.dynamicAtmosphereLightingFromSun = real;
    globe.showGroundAtmosphere = true;
    globe.atmosphereLightIntensity = real ? 16.5 : 6.0;
    globe.baseColor = real ? Cesium.Color.fromCssColorString('#051224') : Cesium.Color.fromCssColorString('#03060a');
    if (typeof scene.verticalExaggeration === 'number') {
      scene.verticalExaggeration = real ? (state.terrainReady ? 1.35 : 1.25) : 1.0;
    }

    // Vivid blue Rayleigh atmospheric limb glow & orbital scattering
    if (scene.skyAtmosphere) {
      scene.skyAtmosphere.show = true;
      scene.skyAtmosphere.atmosphereLightIntensity = real ? 18.0 : 6.0;
      scene.skyAtmosphere.atmosphereRayleighScaleHeight = 10000;
      scene.skyAtmosphere.atmosphereMieScaleHeight = 3200;
      scene.skyAtmosphere.saturationShift = real ? 0.14 : -0.15;
      scene.skyAtmosphere.brightnessShift = real ? 0.05 : -0.05;
      scene.skyAtmosphere.hueShift = real ? -0.015 : 0.0;
    }

    scene.skyBox.show = true;
    scene.sun.show = real;
    scene.moon.show = real;
    if (typeof scene.sunBloom === 'boolean') scene.sunBloom = real && !LOW_POWER;
    scene.fog.enabled = true;
    scene.fog.density = real ? 1.1e-4 : 0.9e-4;
    scene.fog.screenSpaceErrorFactor = 2.0;
    scene.fog.minimumBrightness = real ? 0.05 : 0.02;

    if (scene.highDynamicRangeSupported) {
      scene.highDynamicRange = real;
    }

    // Keep day/night terminator crisp from orbit through low altitude
    globe.lightingFadeOutDistance = real ? 6.5e7 : Cesium.Math.PI_OVER_TWO * 6356752;
    globe.lightingFadeInDistance = real ? 9.0e7 : Cesium.Math.PI * 6356752;
    globe.nightFadeOutDistance = real ? 8.0e5 : Cesium.Math.PI_OVER_TWO * 6356752;
    globe.nightFadeInDistance = real ? 9.0e7 : 5 * Cesium.Math.PI_OVER_TWO * 6356752;

    const wantBase = real ? (tokens.ion ? 'bing' : 'clarity') : 'dark';
    if (state.basemap == null || ctx.autoBasemap) setBasemap(wantBase).catch(() => {});
    else {
      tuneBaseLayer();
      applyLabelsOverlay();
    }
    applyNight();
    updateTiles();
    scheduleOsmBuildings();
    ctx.requestRender();
    return wantBase;
  }

  async function ensureTileset() {
    if (tileset || tilesetLoading || !hasTiles) return tilesetLoading;
    ctx.onStatus('3D · Google Photorealistic 3D Tiles yükleniyor…', 'warn');
    tilesetLoading = Cesium.createGooglePhotorealistic3DTileset({ onlyUsingWithGoogleGeocoder: true }, {
      maximumScreenSpaceError: LOW_POWER ? 40 : 14,
      cacheBytes: (LOW_POWER ? 192 : 768) * 1024 * 1024,
      maximumCacheOverflowBytes: (LOW_POWER ? 64 : 512) * 1024 * 1024,
      dynamicScreenSpaceError: true,
      foveatedScreenSpaceError: true,
      skipLevelOfDetail: LOW_POWER,
      showCreditsOnScreen: true,
      shadows: Cesium.ShadowMode.ENABLED,
    }).then((ts) => {
      tileset = ts; tileset.show = false;
      scene.primitives.add(tileset, 0);
      tileset.tileFailed.addEventListener((e) => console.warn('3D tile failed', e?.message));
      ctx.onStatus(`3D · Google Photorealistic 3D Tiles (${tokens.google ? 'Google anahtarı' : 'Cesium ion'})`, 'ok');
      updateTiles();
      return ts;
    }).catch((e) => {
      tilesetLoading = null; state.tiles3d = false;
      ctx.onStatus(`3D · yüklenemedi: ${e.message || e}`, 'err');
      ctx.toast('Google 3D karolar yüklenemedi; ücretsiz 3D arazi + OSM binalar aktif');
    });
    return tilesetLoading;
  }

  const ON_BELOW = 350e3, OFF_ABOVE = 450e3;
  function updateTiles() {
    const h = viewer.camera.positionCartographic.height;
    const allowed = state.tiles3d && hasTiles && scene.mode === Cesium.SceneMode.SCENE3D;
    if (allowed && h < OFF_ABOVE * 2) ensureTileset();
    let active = state.tilesActive;
    if (!allowed || !tileset) active = false;
    else if (h < ON_BELOW) active = true;
    else if (h > OFF_ABOVE) active = false;
    if (tileset) tileset.show = active;
    globe.show = !active;
    if (active && !LOW_POWER) {
      viewer.shadows = true;
      const sm = scene.shadowMap;
      if (sm) {
        sm.softShadows = true;
        sm.darkness = 0.35;
        sm.size = 2048;
        sm.maximumDistance = 5000;
      }
    }
    if (active !== state.tilesActive) {
      state.tilesActive = active;
      ctx.requestRender();
    }
    scheduleOsmBuildings();
  }

  viewer.camera.changed.addEventListener(updateTiles);
  viewer.camera.percentageChanged = 0.04;
  viewer.camera.moveEnd.addEventListener(updateTiles);

  /** Smooth, eased fly-to with cinematic oblique 3D tilt for city/terrain targets. */
  function flyTo({ lat, lon, alt, rect, duration }) {
    const opts = {
      duration: duration ?? 2.2,
      easingFunction: Cesium.EasingFunction.CUBIC_IN_OUT,
      maximumHeight: 5.5e6,
    };
    if (rect) return viewer.camera.flyTo({ ...opts, destination: rect });
    const in3dReal = scene.mode === Cesium.SceneMode.SCENE3D && state.mode === 'real';
    if (in3dReal && alt <= 8e4) {
      const h = hasTiles && state.tiles3d
        ? Math.max(850, Math.min(alt, 2400))
        : Math.max(1200, Math.min(alt, 18000));
      const pitchDeg = h <= 4500 ? -36 : -46;
      const back = (h * (h <= 4500 ? 1.25 : 0.9)) / 111320;
      return viewer.camera.flyTo({
        ...opts,
        destination: Cesium.Cartesian3.fromDegrees(lon, lat - back, h),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(pitchDeg), roll: 0 },
      });
    }
    return viewer.camera.flyTo({ ...opts, destination: Cesium.Cartesian3.fromDegrees(lon, lat, alt) });
  }

  return {
    state, hasTiles, basemaps, tokens, get geocoder() { return geocoder; },
    setMode: applyMode, setBasemap, flyTo,
    setAutoBasemap(v) { ctx.autoBasemap = v; },
    setNight(v) { state.night = !!v; globe.enableLighting = state.mode === 'real' && state.night; applyNight(); ctx.requestRender(); },
    setTiles(v) { state.tiles3d = v; updateTiles(); ctx.requestRender(); },
    useGoogleGeocoder() { return !!geocoder; },
  };
}
