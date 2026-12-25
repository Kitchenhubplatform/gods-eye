import * as Cesium from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import './style.css';
import { readTokens, saveTokens, createRealism } from './realism.js';
import { createCinemaShaders } from './shaders/cinemaShaders.js';
import { toMgrs } from './mgrs.js';
import { createExtras } from './extras.js';
import { createContext } from './core/context.js';
import { createRegistry } from './core/registry.js';
import { createSelection } from './core/selection.js';
import { createViewMode } from './core/viewmode.js';
import { RELIABILITY } from './core/net.js';
import { registerSpecialistLayers } from './layers/index.js';
import { initCleanGlobe } from './ui/cleanGlobe.js';
import { createAircraft3DManager, altitudeCesiumColor, drawAltitudeTrail, resolveAircraftModelKey } from './layers/aerosat/aircraftModels.js';
import { twoline2satrec, propagate, gstime, eciToEcf, eciToGeodetic, degreesLat, degreesLong } from 'satellite.js';

let extras = null;

// STATIC build (GitHub Pages etc.): no serverless /api — browser talks to CORS-enabled sources directly.
const STATIC = import.meta.env.VITE_STATIC === '1';
const BASE = import.meta.env.BASE_URL || '/';
const CORS_PROXY = 'https://proxy.cors.dev/'; // free, no key; adsb.lol sends no CORS headers
function normAdsbLol(j) {
  const rows = [];
  for (const a of j.ac || []) {
    if (a.lat == null || a.lon == null) continue;
    const ground = a.alt_baro === 'ground';
    const altFt = ground ? 0 : (a.alt_geom ?? a.alt_baro ?? 0);
    rows.push([a.hex, (a.flight || '').trim(), '', a.lon, a.lat, Math.round(altFt * 0.3048), ground ? 1 : 0, (a.gs ?? 0) * 0.514444, a.track ?? a.true_heading ?? 0, (a.baro_rate ?? 0) * 0.00508, a.squawk || '', a.t || '', a.r || '', a.category || '']);
  }
  return { source: 'adsb.lol', time: Math.floor((j.now || Date.now()) / 1000), rows, errors: [] };
}

// ───────────────────────────── helpers ─────────────────────────────
const $ = (id) => document.getElementById(id);
const fmt = (n, d = 0) => Number(n).toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: d });
const timeStr = (d) => d.toLocaleTimeString('tr-TR', { hour12: false });
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let toastTimer;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3500);
}
function feedStatus(id, state, text) { const el = $(id); if (!el) return; el.className = 'feed ' + state; el.textContent = text; }
async function getJSON(url, ms = 20000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
async function getText(url, ms = 30000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.text(); }
  finally { clearTimeout(t); }
}

// ───────────────────────────── viewer ─────────────────────────────
// Tokens (Cesium ion / Google Map Tiles) are optional; without them everything runs on free Esri + NASA GIBS tiles.
const TOKENS = readTokens();

// Phones / low-power devices get a lighter default (fewer satellites, on-demand rendering, slower propagation).
const LOW_POWER = (() => {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  const narrow = Math.min(window.innerWidth, window.innerHeight) < 600;
  const mobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const lowMem = navigator.deviceMemory && navigator.deviceMemory <= 4;
  return /[?&]lite=1/.test(location.search) || (!/[?&]lite=0/.test(location.search) && (mobileUA || (coarse && narrow) || lowMem));
})();
document.documentElement.classList.toggle('low-power', LOW_POWER);

const fatal = (title, detail) => window.__gePageError?.(title, detail);
let viewer;
try {
  viewer = new Cesium.Viewer('globe', {
    baseLayer: false,
    baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false, navigationHelpButton: false,
    animation: false, timeline: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
    terrainProvider: new Cesium.EllipsoidTerrainProvider(),
    useBrowserRecommendedResolution: true, // render at CSS pixels, not device pixels (huge win on 3x phone screens)
    requestRenderMode: LOW_POWER, maximumRenderTimeChange: Infinity,
    msaaSamples: LOW_POWER ? 1 : 4,
    contextOptions: { webgl: { powerPreference: LOW_POWER ? 'low-power' : 'high-performance', failIfMajorPerformanceCaveat: false } },
  });
} catch (e) {
  fatal('3D grafik başlatılamadı', 'Tarayıcınız WebGL desteklemiyor ya da kapalı. Chrome/Safari güncel sürümünü deneyin. (' + (e?.message || e) + ')');
  throw e;
}
const scene = viewer.scene;
// Phones: render at device pixels (capped at 2x) so the globe stays as sharp as desktop.
if (LOW_POWER) {
  viewer.useBrowserRecommendedResolution = false;
  const dpr = window.devicePixelRatio || 1;
  viewer.resolutionScale = Math.min(dpr, 2) / dpr;
} else {
  viewer.resolutionScale = 1;
}
scene.backgroundColor = Cesium.Color.BLACK;
scene.fog.enabled = true;
scene.postProcessStages.fxaa.enabled = !LOW_POWER && (scene.msaaSamples ?? 1) < 2;
if (LOW_POWER) { scene.globe.maximumScreenSpaceError = 1.6; scene.globe.tileCacheSize = 160; }
scene.renderError.addEventListener((_, err) => fatal('Grafik hatası', 'Çizim sırasında hata oluştu, sayfayı yenileyin. (' + (err?.message || err) + ')'));
scene.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fatal('Grafik bağlamı kayboldu', 'Cihazın grafik belleği yetersiz kaldı. Sayfayı yenileyin; mümkünse daha az uydu (ör. “En parlaklar”) seçin.'); });
// first frame rendered → hide loading screen
const offFirst = scene.postRender.addEventListener(() => { offFirst(); window.__geReady?.(); });
const requestRender = () => scene.requestRender();
const realism = createRealism({ viewer, LOW_POWER, toast, requestRender, autoBasemap: true,
  onStatus: (text, state) => feedStatus('feed-3d', state, text),
  onBasemapsChanged: () => { renderBasemapButtons(); if (!realism.state.tiles3d) { $('l-3d').checked = false; $('l-3d').disabled = true; $('l-3d-hint').textContent = 'token geçersiz'; } } }, TOKENS);
const cinemaShaders = createCinemaShaders({ viewer, LOW_POWER, requestRender });
viewer.cesiumWidget.screenSpaceEventHandler.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);

// Restore camera from URL hash (#lat,lon,altMeters[&m=2d]) or start over Türkiye.
// Portrait screens have a narrow horizontal FOV, so pull the camera back until the full globe + atmosphere fits.
function portraitGlobeAltitude() {
  const w = window.innerWidth, h = window.innerHeight;
  if (!(w < h)) return 14e6;
  const frustum = viewer.camera.frustum;
  const fovy = frustum.fovy || Cesium.Math.toRadians(60);
  const aspect = frustum.aspectRatio || (w / Math.max(1, h));
  const fovx = 2 * Math.atan(Math.tan(fovy / 2) * aspect);
  const R = 6371000;
  const halo = R * 1.10; // include atmospheric rim
  const half = Math.max(0.08, (fovx / 2) * 0.88);
  const dist = halo / Math.sin(half);
  return Math.max(14e6, dist - R);
}
(function initCamera() {
  const m = location.hash.match(/^#(-?[\d.]+),(-?[\d.]+),([\d.]+)/);
  if (m) {
    viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(+m[2], +m[1], +m[3]) });
    return;
  }
  if (window.innerWidth < window.innerHeight) {
    viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(33, 37, portraitGlobeAltitude()) });
  } else {
    // Cinematic slightly-oblique orbital framing over Europe / Türkiye / Mediterranean showing Rayleigh limb glow
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(29.5, 34.0, 13.6e6),
      orientation: {
        heading: Cesium.Math.toRadians(-4),
        pitch: Cesium.Math.toRadians(-86),
        roll: 0,
      },
    });
  }
})();

function cameraCenter() {
  const c = new Cesium.Cartesian2(scene.canvas.clientWidth / 2, scene.canvas.clientHeight / 2);
  const p = viewer.camera.pickEllipsoid(c);
  const carto = p ? Cesium.Cartographic.fromCartesian(p) : viewer.camera.positionCartographic;
  const lat = Number.isFinite(carto?.latitude) ? Cesium.Math.toDegrees(carto.latitude) : 36;
  const lon = Number.isFinite(carto?.longitude) ? Cesium.Math.toDegrees(carto.longitude) : 33;
  const rawAlt = viewer.camera.positionCartographic?.height;
  const alt = Number.isFinite(rawAlt) ? rawAlt : 14e6;
  return { lat, lon, alt };
}

function flyTo(lat, lon, alt = 1.2e6, rect) {
  selection.deselect();
  return realism.flyTo({ lat, lon, alt, rect });
}

// ───────────────────────────── modular core ─────────────────────────────
const ctx = createContext({
  Cesium, viewer, scene, realism, cinemaShaders, LOW_POWER, STATIC, BASE, CORS_PROXY,
  $, fmt, timeStr, escapeHtml, toast, requestRender, feedStatus, cameraCenter, flyTo,
});
const registry = createRegistry(ctx);
const selection = createSelection(ctx);
const viewmode = createViewMode(ctx);
ctx.registry = registry;
ctx.selection = selection;
ctx.viewmode = viewmode;

viewer.camera.moveEnd.addEventListener(() => {
  const c = cameraCenter();
  history.replaceState(null, '', `#${c.lat.toFixed(4)},${c.lon.toFixed(4)},${Math.round(c.alt)}${viewmode.hashSuffix()}`);
});

const orbitLines = scene.primitives.add(new Cesium.PolylineCollection());
selection.addDeselectHook(() => {
  orbitLines.removeAll();
  extras?.onDeselect();
});
const select = (kind, key, fly = false) => selection.select(kind, key, fly);
const deselect = () => selection.deselect();

// ───────────────────────────── flights ─────────────────────────────
const planeImage = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 2;
  g.fill(new Path2D('M32 3 C35 3 36 8 36 12 L36 24 L60 37 L60 42 L36 35 L35 50 L44 56 L44 60 L32 57 L20 60 L20 56 L29 50 L28 35 L4 42 L4 37 L28 24 L28 12 C28 8 29 3 32 3 Z'));
  return c.toDataURL();
})();
const flightBillboards = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
const flightTrailLines = scene.primitives.add(new Cesium.PolylineCollection());
const flightTrails = new Map(); // icao -> [{ lon, lat, alt, ts }]
const flights = new Map(); // icao -> record
let flightSource = '—';
function flightColor(f) { return altitudeCesiumColor(Cesium, f.alt); }
const flight3D = createAircraft3DManager({
  Cesium,
  scene,
  viewer,
  LOW_POWER,
  pickKind: 'flight',
  getSelectedKey: () => (selection.getSelected()?.kind === 'flight' ? selection.getSelected().key : null),
});
function recordCommercialTrail(icao, lon, lat, alt, now) {
  let pts = flightTrails.get(icao);
  if (!pts) { pts = []; flightTrails.set(icao, pts); }
  const cutoff = now - 20 * 60 * 1000;
  while (pts.length && pts[0].ts < cutoff) pts.shift();
  const last = pts[pts.length - 1];
  if (!last || Math.abs(lon - last.lon) > 0.0004 || Math.abs(lat - last.lat) > 0.0004 || Math.abs(alt - last.alt) > 60) {
    pts.push({ lon, lat, alt: Math.max(50, alt || 0), ts: now });
    if (pts.length > 16) pts.shift();
  } else {
    last.ts = now;
  }
}
function rebuildFlightTrails() {
  flightTrailLines.removeAll();
  if (!$('l-flights').checked) return;
  const sel = selection.getSelected();
  if (sel?.kind === 'flight') {
    const pts = flightTrails.get(sel.key);
    if (pts && pts.length >= 2) drawAltitudeTrail(Cesium, flightTrailLines, pts, { isSelected: true });
  }
}
function syncCommercial3D() {
  flight3D.sync(flights.values(), { enabled: $('l-flights').checked, show3D: true, showNadir: true });
}
function flightVisible(f) { return $('l-flights').checked && !(f.ground && $('hide-ground').checked); }

// Shared public CORS proxy → upstream rate limits (429) and occasional 502s; retry a few times with spacing.
async function staticFlights(c) {
  let last;
  for (let i = 0; i < 4; i++) {
    try { return await getJSON(`${CORS_PROXY}https://api.adsb.lol/v2/point/${c.lat.toFixed(2)}/${c.lon.toFixed(2)}/250?_=${Date.now()}`, 20000); }
    catch (e) { last = e; await new Promise((r) => setTimeout(r, 2500 + i * 2000)); }
  }
  throw last;
}
let flightsBusy = false;
async function loadFlights() {
  if (!$('l-flights').checked || flightsBusy) return;
  flightsBusy = true;
  try { await loadFlightsInner(); } finally { flightsBusy = false; }
}
async function loadFlightsInner() {
  const c = cameraCenter();
  const src = $('flight-source').value;
  try {
    const d = STATIC
      ? normAdsbLol(await staticFlights(c))
      : await getJSON(`/api/flights?source=${src}&lat=${c.lat.toFixed(2)}&lon=${c.lon.toFixed(2)}`, 15000);
    flightSource = d.source;
    const seen = new Set(); const now = Date.now();
    const sel = selection.getSelected();
    for (const r of d.rows) {
      const [icao, callsign, country, lon, lat, alt, ground, vel, track, vrate, squawk, type, reg, category = ''] = r;
      seen.add(icao);
      let f = flights.get(icao);
      if (!f) {
        f = { icao };
        f.bb = flightBillboards.add({ image: planeImage, alignedAxis: Cesium.Cartesian3.UNIT_Z, scale: 0.42, id: { kind: 'flight', key: icao },
          scaleByDistance: new Cesium.NearFarScalar(2e5, 1.0, 1.5e7, 0.45), position: Cesium.Cartesian3.fromDegrees(lon, lat, alt) });
        flights.set(icao, f);
      }
      const altSafe = Math.max(0, alt || 0);
      Object.assign(f, { callsign, country, lon, lat, alt: altSafe, ground: !!ground, vel, track, vrate, squawk, type, reg, category, t0: now, source: d.source });
      if (!ground) recordCommercialTrail(icao, lon, lat, altSafe, now);
      f.bb.rotation = -Cesium.Math.toRadians(track || 0);
      f._hiddenBy3D = false;
      f.bb.show = flightVisible(f);
      if (!(sel?.kind === 'flight' && sel.key === icao)) f.bb.color = flightColor(f);
    }
    for (const [icao, f] of flights) if (!seen.has(icao)) { flightBillboards.remove(f.bb); flights.delete(icao); flightTrails.delete(icao); }
    syncCommercial3D();
    rebuildFlightTrails();
    const warn = d.errors?.length ? 'warn' : 'ok';
    const text = `UÇUŞ · ${d.source} · ${fmt(d.rows.length)} · ${timeStr(new Date())}${STATIC ? ' (görüş alanı, 250 nm)' : d.errors?.length ? ' (yedek kaynak)' : ''}`;
    registry.setStatus('flights', warn, text, { reliabilityLabel: d.errors?.length ? RELIABILITY.DELAYED : RELIABILITY.LIVE });
  } catch (e) {
    if (flights.size) registry.setStatus('flights', 'warn', `UÇUŞ · son veri gösteriliyor (${e.message}), yeniden denenecek`, { reliabilityLabel: RELIABILITY.STALE });
    else registry.setStatus('flights', 'err', `UÇUŞ · hata: ${e.message}`, { error: e.message });
  }
  counts();
}
function stepFlights() {
  if (!$('l-flights').checked) return;
  const now = Date.now();
  for (const f of flights.values()) {
    if ((!f.bb.show && !f._hiddenBy3D) || f.ground || !f.vel) continue;
    const dt = (now - f.t0) / 1000;
    if (dt > 45) continue;
    let lat = f.lat, lon = f.lon;
    if (f.vel > 1) {
      const d = (f.vel * dt) / 6371000;
      const h = Cesium.Math.toRadians(f.track || 0);
      const la = Cesium.Math.toRadians(lat);
      lat += Cesium.Math.toDegrees(d * Math.cos(h));
      lon += Cesium.Math.toDegrees((d * Math.sin(h)) / Math.max(0.01, Math.cos(la)));
    }
    f.cur = { lat, lon };
    f.bb.position = Cesium.Cartesian3.fromDegrees(lon, lat, f.alt);
  }
  flight3D.step(flights);
}

// ───────────────────────────── satellites ─────────────────────────────
const satPoints = scene.primitives.add(new Cesium.PointPrimitiveCollection());
let sats = [];
const SAT_COL = { LEO: Cesium.Color.fromCssColorString('#00e5ff'), MEO: Cesium.Color.fromCssColorString('#7cff8a'), GEO: Cesium.Color.fromCssColorString('#c38bff'), HEO: Cesium.Color.fromCssColorString('#ff7ad9') };
function orbitClass(alt) { if (alt == null) return '—'; if (alt < 2000) return 'LEO'; if (alt < 30000) return 'MEO'; if (alt < 40000) return 'GEO'; return 'HEO'; }
function parseTLE(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean); const out = [];
  for (let i = 0; i + 2 <= lines.length - 1; i += 3) {
    const name = lines[i].trim(), l1 = lines[i + 1], l2 = lines[i + 2];
    if (!l1.startsWith('1 ') || !l2.startsWith('2 ')) { i -= 2; continue; }
    try { const rec = twoline2satrec(l1, l2); out.push({ id: l1.slice(2, 7).trim(), name, rec }); } catch { /* skip bad element set */ }
  }
  return out;
}
async function loadSats() {
  const group = $('sat-group').value;
  registry.setStatus('sats', 'warn', `UYDU · ${group} yükleniyor…`);
  let text, via = 'proxy';
  // proxy (CDN-cached) → CelesTrak direct → bundled snapshot (CelesTrak returns 403 on repeat downloads within 2h)
  const valid = (t) => t && /\n1 \d/.test(t);
  const attempts = [
    ...(STATIC ? [] : [['proxy', `/api/tle?group=${group}`]]),
    ['direct', `https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=tle`],
    ['snapshot', `${BASE}tle/${group}.txt`],
  ];
  let lastErr = '';
  for (const [name, url] of attempts) {
    try { const t = await getText(url, 40000); if (valid(t)) { text = t; via = name; break; } lastErr = 'geçersiz veri'; }
    catch (e) { lastErr = e.message; }
  }
  if (!text) return registry.setStatus('sats', 'err', `UYDU · hata: ${lastErr}`, { error: lastErr });
  satPoints.removeAll(); orbitLines.removeAll();
  if (selection.getSelected()?.kind === 'sat') deselect();
  sats = parseTLE(text);
  for (const s of sats) {
    const big = /ISS \(ZARYA\)|CSS \(TIANHE\)|HST$/.test(s.name);
    s.big = big;
    s.pt = satPoints.add({ pixelSize: big ? 8 : 3, color: SAT_COL.LEO, outlineColor: Cesium.Color.WHITE, outlineWidth: big ? 1.5 : 0, id: { kind: 'sat', key: s.id },
      scaleByDistance: new Cesium.NearFarScalar(1e6, 1.6, 4e7, 0.8), show: $('l-sats').checked });
  }
  stepSats();
  registry.setStatus('sats', 'ok', `UYDU · CelesTrak ${group} · ${fmt(sats.length)} · ${timeStr(new Date())}${via === 'direct' ? ' (doğrudan)' : via === 'snapshot' ? ' (yerel anlık görüntü)' : ''}`, {
    reliabilityLabel: via === 'snapshot' ? RELIABILITY.STALE : RELIABILITY.LIVE,
  });
  counts();
}
const scratchEcf = new Cesium.Cartesian3();
function stepSats() {
  if (!$('l-sats').checked || !sats.length) return;
  const now = new Date(); const gmst = gstime(now);
  const selObj = selection.getSelected();
  for (const s of sats) {
    const pv = propagate(s.rec, now);
    if (!pv || !pv.position || typeof pv.position === 'boolean') { s.pt.show = false; s.dead = true; continue; }
    const ecf = eciToEcf(pv.position, gmst);
    s.pt.position = Cesium.Cartesian3.fromElements(ecf.x * 1000, ecf.y * 1000, ecf.z * 1000, scratchEcf);
    s.pt.show = true; s.dead = false;
    const sel = selObj?.kind === 'sat' && selObj.key === s.id;
    if (sel || s.big || !s.cls) {
      const geo = eciToGeodetic(pv.position, gmst);
      s.alt = geo.height; s.lat = degreesLat(geo.latitude); s.lon = degreesLong(geo.longitude);
      const v = pv.velocity; s.speed = Math.hypot(v.x, v.y, v.z);
      if (!s.cls) { s.cls = orbitClass(s.alt); if (!sel) s.pt.color = SAT_COL[s.cls]; }
    }
  }
}
function drawOrbit() {
  orbitLines.removeAll();
  const sel = selection.getSelected();
  if (sel?.kind !== 'sat' || !$('sat-orbit').checked) return;
  const s = sats.find((x) => x.id === sel.key); if (!s) return;
  const periodMin = (2 * Math.PI) / s.rec.no; const now = new Date(); const gmst = gstime(now); const pts = [];
  for (let i = 0; i <= 240; i++) {
    const t = new Date(now.getTime() + (i / 240) * periodMin * 60000);
    const pv = propagate(s.rec, t); if (!pv?.position) continue;
    const e = eciToEcf(pv.position, gmst); // freeze Earth rotation → closed inertial orbit drawn in today's frame
    pts.push(new Cesium.Cartesian3(e.x * 1000, e.y * 1000, e.z * 1000));
  }
  orbitLines.add({ positions: pts, width: 1.5, material: Cesium.Material.fromType('Color', { color: SAT_COL[s.cls || 'LEO'].withAlpha(0.8) }) });
}

// ───────────────────────────── earthquakes ─────────────────────────────
const quakePoints = scene.primitives.add(new Cesium.PointPrimitiveCollection());
const quakes = new Map();
async function loadQuakes() {
  const feed = $('quake-feed').value;
  let d, via = 'proxy';
  try { if (STATIC) throw 0; d = await getJSON(`/api/quakes?feed=${feed}`); }
  catch { via = 'direct'; try { d = await getJSON(`https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/${feed}.geojson`); } catch (e) { registry.setStatus('quakes', 'err', `DEPREM · hata: ${e.message}`, { error: e.message }); return; } }
  if (selection.getSelected()?.kind === 'quake') deselect();
  quakePoints.removeAll(); quakes.clear();
  const now = Date.now();
  for (const f of d.features) {
    const [lon, lat] = f.geometry.coordinates; const m = Math.max(0, f.properties.mag || 0);
    const ageH = (now - f.properties.time) / 3.6e6;
    const col = Cesium.Color.fromCssColorString(m >= 5 ? '#ff2a45' : m >= 3 ? '#ff6a3d' : '#ffa040').withAlpha(Math.max(0.35, 0.95 - ageH / 48));
    const pt = quakePoints.add({ position: Cesium.Cartesian3.fromDegrees(lon, lat, 0), pixelSize: 4 + m * m * 1.3, color: col, outlineColor: Cesium.Color.fromCssColorString('#ff2a45').withAlpha(0.9), outlineWidth: m >= 4.5 ? 2 : 0,
      id: { kind: 'quake', key: f.id }, show: $('l-quakes').checked, disableDepthTestDistance: 0 });
    quakes.set(f.id, { f, pt });
  }
  registry.setStatus('quakes', 'ok', `DEPREM · USGS ${feed} · ${fmt(d.features.length)} · ${timeStr(new Date())}${via === 'direct' ? ' (doğrudan)' : ''}`);
  counts();
}

// ───────────────────────────── selection pickers ─────────────────────────────
selection.registerPicker('flight', {
  getPosition: (key) => flights.get(key)?.bb.position || null,
  highlight: (key) => { const f = flights.get(key); if (f) { f.bb.color = Cesium.Color.WHITE; f.bb.scale = 0.75; syncCommercial3D(); rebuildFlightTrails(); } },
  unhighlight: (key) => { const f = flights.get(key); if (f) { f.bb.color = flightColor(f); f.bb.scale = 0.42; syncCommercial3D(); rebuildFlightTrails(); } },
  info: (key) => {
    const f = flights.get(key); if (!f) return null;
    return {
      kind: 'UÇUŞ · AIRCRAFT',
      title: f.callsign || f.icao.toUpperCase(),
      sourceBadge: f.source,
      reliabilityLabel: RELIABILITY.LIVE,
      trackable: true,
      range: 9e4,
      position: f.bb.position,
      rows: [
        ['ICAO24', f.icao.toUpperCase()],
        ['Ülke', f.country || '—'],
        ['Tip / Tescil', [f.type, f.reg].filter(Boolean).join(' · ') || '—'],
        ['3D Model', resolveAircraftModelKey(f.type, f.category) + (f.category ? ` (${f.category})` : '')],
        ['İrtifa', f.ground ? 'YERDE' : `${fmt(f.alt * 3.28084)} ft · ${fmt(f.alt)} m`],
        ['Hız', `${fmt(f.vel * 1.94384)} kt · ${fmt(f.vel * 3.6)} km/s`],
        ['Rota', `${fmt(f.track)}°`],
        ['Dikey hız', `${fmt(f.vrate * 196.85)} ft/dk`],
        ['Squawk', f.squawk || '—'],
        ['Konum', `${f.lat.toFixed(3)}, ${f.lon.toFixed(3)}`],
        ['Kaynak', f.source],
        ['Bağlantı', `<a target="_blank" rel="noopener" href="https://globe.adsb.lol/?icao=${f.icao}">adsb.lol ↗</a>`],
      ],
    };
  },
});

selection.registerPicker('sat', {
  getPosition: (key) => sats.find((s) => s.id === key)?.pt.position || null,
  onSelect: () => drawOrbit(),
  highlight: (key) => { const s = sats.find((x) => x.id === key); if (s) { s.pt.color = Cesium.Color.WHITE; s.pt.pixelSize = 10; s.pt.outlineWidth = 2; s.pt.outlineColor = Cesium.Color.fromCssColorString('#00e5ff'); } },
  unhighlight: (key) => { const s = sats.find((x) => x.id === key); if (s) { s.pt.color = SAT_COL[s.cls || 'LEO']; s.pt.pixelSize = s.big ? 8 : 3; s.pt.outlineWidth = s.big ? 1.5 : 0; s.pt.outlineColor = Cesium.Color.WHITE; } },
  info: (key) => {
    const s = sats.find((x) => x.id === key); if (!s) return null;
    const period = (2 * Math.PI) / s.rec.no;
    return {
      kind: 'UYDU · SATELLITE',
      title: s.name,
      sourceBadge: 'CelesTrak',
      reliabilityLabel: RELIABILITY.LIVE,
      trackable: true,
      range: 2.5e6,
      position: s.pt.position,
      rows: [
        ['NORAD', s.id],
        ['İrtifa', `${fmt(s.alt || 0)} km`],
        ['Hız', `${fmt(s.speed || 0, 2)} km/sn`],
        ['Konum', s.lat != null ? `${s.lat.toFixed(2)}, ${s.lon.toFixed(2)}` : '—'],
        ['Eğim', `${fmt(Cesium.Math.toDegrees(s.rec.inclo), 2)}°`],
        ['Periyot', `${fmt(period, 1)} dk`],
        ['Yörünge', orbitClass(s.alt)],
        ['Bağlantı', `<a target="_blank" rel="noopener" href="https://www.n2yo.com/satellite/?s=${s.id}">n2yo ↗</a> · <a target="_blank" rel="noopener" href="https://celestrak.org/satcat/table-satcat.php?CATNR=${s.id}">CelesTrak ↗</a>`],
      ],
    };
  },
});

selection.registerPicker('quake', {
  getPosition: (key) => quakes.get(key)?.pt.position || null,
  highlight: (key) => { const q = quakes.get(key); if (q) { q.prevOutline = q.pt.outlineWidth; q.pt.outlineWidth = 3; q.pt.outlineColor = Cesium.Color.WHITE; } },
  unhighlight: (key) => { const q = quakes.get(key); if (q) { q.pt.outlineWidth = q.prevOutline || 0; q.pt.outlineColor = Cesium.Color.fromCssColorString('#ff2a45'); } },
  info: (key) => {
    const q = quakes.get(key); if (!q) return null;
    const p = q.f.properties; const [lon, lat, depth] = q.f.geometry.coordinates;
    return {
      kind: 'DEPREM · EARTHQUAKE',
      title: `M${p.mag?.toFixed(1)} · ${p.place || ''}`,
      sourceBadge: 'USGS',
      reliabilityLabel: RELIABILITY.LIVE,
      trackable: true,
      range: 6e5,
      position: q.pt.position,
      rows: [
        ['Büyüklük', `${p.mag?.toFixed(1)} ${p.magType || ''}`],
        ['Derinlik', `${fmt(depth, 1)} km`],
        ['Zaman', new Date(p.time).toLocaleString('tr-TR')],
        ['Konum', `${lat.toFixed(3)}, ${lon.toFixed(3)}`],
        ['Tsunami', p.tsunami ? 'UYARI' : 'yok'],
        ['Durum', p.status],
        ['Bağlantı', `<a target="_blank" rel="noopener" href="${p.url}">USGS ↗</a>`],
      ],
    };
  },
});

for (const kind of ['event', 'cam', 'dc', 'cable', 'station', 'rail', 'wx', 'landing']) {
  selection.registerPicker(kind, {
    info: (key) => extras?.info({ kind, key }) || null,
    getPosition: (key) => extras?.info({ kind, key })?.position || null,
  });
}

// ───────────────────────────── HUD / counts ─────────────────────────────
function counts() {
  requestRender();
  let nf = 0; for (const f of flights.values()) if (f.bb.show || f._hiddenBy3D) nf++;
  const ns = $('l-sats').checked ? sats.filter((s) => !s.dead).length : 0;
  const nq = $('l-quakes').checked ? quakes.size : 0;
  $('n-flights').textContent = $('h-flights').textContent = fmt(nf);
  $('n-sats').textContent = $('h-sats').textContent = fmt(ns);
  $('n-quakes').textContent = $('h-quakes').textContent = fmt(nq);
}
function hud() {
  const n = new Date(); $('utc').textContent = n.toISOString().slice(11, 19);
  const c = cameraCenter();
  $('h-cam').textContent = `${Math.abs(c.lat).toFixed(2)}°${c.lat >= 0 ? 'K' : 'G'} ${Math.abs(c.lon).toFixed(2)}°${c.lon >= 0 ? 'D' : 'B'} · MGRS ${toMgrs(c.lat, c.lon)} · İRT ${c.alt < 1e4 ? fmt(c.alt) + ' m' : fmt(c.alt / 1000) + ' km'}`;
}

// Fly-to scenes (ported from the OSIRIS "Sahneler" presets)
const SCENES = {
  globe: { lat: 30, lon: 32, alt: 1.6e7 },
  tr: { lat: 39, lon: 35, alt: 1.6e6 },
  ist: { lat: 41.045, lon: 29.03, alt: 1800 },
  canakkale: { lat: 40.15, lon: 26.4, alt: 6000 },
  kapadokya: { lat: 38.643, lon: 34.83, alt: 2500 },
  ankara: { lat: 39.925, lon: 32.837, alt: 2000 },
  medi: { lat: 35.2, lon: 33.5, alt: 6e5 },
  se: { lat: 37.0, lon: 41.6, alt: 4e5 },
};

// ───────────────────────────── search ─────────────────────────────
const results = $('search-results');
function localMatches(q) {
  q = q.toLowerCase(); const out = [];
  for (const f of flights.values()) {
    if ((f.callsign && f.callsign.toLowerCase().includes(q)) || f.icao.includes(q) || (f.reg && f.reg.toLowerCase().includes(q))) out.push({ label: f.callsign || f.icao.toUpperCase(), hint: `✈ uçuş · ${fmt(f.alt * 3.28084)} ft`, go: () => select('flight', f.icao, true) });
    if (out.length >= 6) break;
  }
  let n = 0;
  for (const s of sats) { if (s.name.toLowerCase().includes(q) || s.id === q) { out.push({ label: s.name, hint: `◉ uydu · ${s.id}`, go: () => select('sat', s.id, true) }); if (++n >= 6) break; } }
  n = 0;
  for (const [id, x] of quakes) { const p = x.f.properties; if ((p.place || '').toLowerCase().includes(q)) { out.push({ label: `M${p.mag?.toFixed(1)} ${p.place}`, hint: '◎ deprem', go: () => select('quake', id, true) }); if (++n >= 4) break; } }
  for (const hit of registry.searchAll(q)) {
    out.push(hit);
    if (out.length >= 16) break;
  }
  return out;
}
function showResults(items) {
  results.innerHTML = ''; results.hidden = !items.length;
  items.forEach((it) => { const li = document.createElement('li'); li.innerHTML = `${escapeHtml(it.label)}<small>${escapeHtml(it.hint)}</small>`; li.onclick = () => { results.hidden = true; it.go(); }; results.appendChild(li); });
}
async function geocode(q) {
  if (realism.useGoogleGeocoder()) { // Google ToS: Photorealistic 3D Tiles are paired with the Google geocoder
    try {
      const r = await realism.geocoder.geocode(q);
      return r.slice(0, 6).map((x) => ({ label: x.displayName, hint: '⌖ Google', go: () => {
        deselect();
        if (x.destination instanceof Cesium.Rectangle) {
          const c = Cesium.Rectangle.center(x.destination); const w = Math.max(x.destination.width, x.destination.height);
          if (w < 0.002) return realism.flyTo({ lat: Cesium.Math.toDegrees(c.latitude), lon: Cesium.Math.toDegrees(c.longitude), alt: 1500 });
          return realism.flyTo({ rect: x.destination });
        }
        const cg = Cesium.Cartographic.fromCartesian(x.destination);
        return realism.flyTo({ lat: Cesium.Math.toDegrees(cg.latitude), lon: Cesium.Math.toDegrees(cg.longitude), alt: 1500 });
      } }));
    } catch (e) { console.warn('Google geocoder failed', e); return []; }
  }
  try {
    const r = await getJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=tr,en&q=${encodeURIComponent(q)}`, 8000);
    return r.map((p) => ({ label: p.display_name.split(',').slice(0, 3).join(','), hint: `⌖ ${p.type}`, go: () => { const b = p.boundingbox.map(Number); flyTo(+p.lat, +p.lon, 0, Cesium.Rectangle.fromDegrees(b[2], b[0], b[3], b[1])); } }));
  } catch {
    const r = await getJSON(`https://photon.komoot.io/api/?limit=5&q=${encodeURIComponent(q)}`, 8000).catch(() => ({ features: [] }));
    return r.features.map((f) => ({ label: [f.properties.name, f.properties.country].filter(Boolean).join(', '), hint: `⌖ ${f.properties.type || 'yer'}`, go: () => flyTo(f.geometry.coordinates[1], f.geometry.coordinates[0], 4e5) }));
  }
}
let typeTimer;
$('search-input').addEventListener('input', (e) => {
  clearTimeout(typeTimer); const q = e.target.value.trim();
  if (q.length < 2) return (results.hidden = true);
  typeTimer = setTimeout(() => showResults(localMatches(q).slice(0, 10)), 150);
});
$('search').addEventListener('submit', async (e) => {
  e.preventDefault(); const q = $('search-input').value.trim(); if (!q) return;
  const m = q.replace(/^geo:/i, '').match(/^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (m) { results.hidden = true; return flyTo(+m[1], +m[2], 3e5); }
  const local = localMatches(q);
  showResults([...local.slice(0, 6), { label: 'Yer aranıyor…', hint: '', go: () => {} }]);
  const geo = await geocode(q);
  const all = [...local.slice(0, 6), ...geo];
  if (!all.length) { results.hidden = true; return toast('Sonuç bulunamadı / No results'); }
  if (all.length === 1) { results.hidden = true; return all[0].go(); }
  showResults(all);
});
document.addEventListener('click', (e) => { if (!$('search').contains(e.target)) results.hidden = true; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { results.hidden = true; deselect(); } if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); $('search-input').focus(); } });

// ───────────────────────────── controls ─────────────────────────────
$('panel-toggle').onclick = () => $('panel').classList.toggle('closed');
$('l-flights').onchange = () => { for (const f of flights.values()) { f._hiddenBy3D = false; f.bb.show = flightVisible(f); } if ($('l-flights').checked) { loadFlights(); } else { flight3D.clear(); flightTrailLines.removeAll(); } counts(); };
$('hide-ground').onchange = () => { for (const f of flights.values()) { f._hiddenBy3D = false; f.bb.show = flightVisible(f); } syncCommercial3D(); counts(); };
$('flight-source').onchange = () => loadFlights();
$('l-sats').onchange = () => { satPoints.show = orbitLines.show = $('l-sats').checked; counts(); };
$('sat-group').onchange = () => loadSats();
$('sat-orbit').onchange = () => drawOrbit();
$('l-quakes').onchange = () => { quakePoints.show = $('l-quakes').checked; for (const q of quakes.values()) q.pt.show = true; counts(); };
$('quake-feed').onchange = () => loadQuakes();
function renderBasemapButtons() {
  const box = $('basemap'); box.innerHTML = '';
  for (const [key, bm] of Object.entries(realism.basemaps)) {
    const b = document.createElement('button'); b.textContent = bm.label; b.dataset.b = key;
    b.classList.toggle('on', realism.state.basemap === key);
    b.onclick = () => { realism.setAutoBasemap(false); realism.setBasemap(key).then(renderBasemapButtons); renderBasemapButtons(); };
    box.appendChild(b);
  }
}
function setMode(mode) {
  realism.setAutoBasemap(true);
  realism.setMode(mode);
  document.querySelectorAll('#mode button').forEach((x) => x.classList.toggle('on', x.dataset.m === mode));
  setTimeout(renderBasemapButtons, 50);
}
document.querySelectorAll('#mode button').forEach((b) => (b.onclick = () => setMode(b.dataset.m)));
$('l-night').onchange = () => realism.setNight($('l-night').checked);
$('l-3d').onchange = () => realism.setTiles($('l-3d').checked);
if (!realism.hasTiles) { $('l-3d').checked = false; $('l-3d').disabled = true; $('l-3d-hint').textContent = 'token yok · ?ionToken= ile ekleyin'; feedStatus('feed-3d', 'warn', '3D · Google/ion token tanımlı değil (ücretsiz Esri modu)'); }
else $('l-3d-hint').textContent = TOKENS.google ? 'Google Map Tiles' : 'Cesium ion';
$('scene-select').onchange = (e) => {
  const sc = SCENES[e.target.value]; e.target.value = '';
  if (sc) realism.flyTo(sc);
};
setMode('real');
cinemaShaders.setMode('none');
document.querySelectorAll('#look button').forEach((b) => (b.onclick = () => {
  document.querySelectorAll('#look button').forEach((x) => x.classList.toggle('on', x === b));
  $('globe').className = b.dataset.l === 'none' ? '' : b.dataset.l;
  cinemaShaders.setMode(b.dataset.l);
}));

// 1-click Photorealistic 3D Tiles / Cesium ion token modal
(function initTokenModal() {
  const modal = $('token-modal');
  const inpIon = $('tm-ion');
  const inpGoogle = $('tm-google');
  const btnTop = $('token-open');
  const btnPanel = $('token-open-panel');
  if (!modal) return;
  if (realism.hasTiles && btnTop) {
    btnTop.classList.add('active');
    btnTop.textContent = '3D AKTİF';
  }
  const open = () => {
    if (inpIon) inpIon.value = TOKENS.ion || '';
    if (inpGoogle) inpGoogle.value = TOKENS.google || '';
    modal.hidden = false;
    setTimeout(() => inpIon?.focus(), 30);
  };
  const close = () => { modal.hidden = true; };
  btnTop?.addEventListener('click', open);
  btnPanel?.addEventListener('click', open);
  $('token-close')?.addEventListener('click', close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });
  $('tm-save')?.addEventListener('click', () => {
    const ion = inpIon?.value?.trim() || '';
    const google = inpGoogle?.value?.trim() || '';
    saveTokens({ ion, google });
    toast(ion || google ? '3D anahtar kaydedildi — fotogerçekçi 3D yükleniyor…' : 'Anahtar temizlendi — yeniden yükleniyor…');
    setTimeout(() => location.reload(), 450);
  });
  $('tm-clear')?.addEventListener('click', () => {
    saveTokens({ ion: '', google: '' });
    toast('3D anahtarlar temizlendi — yeniden yükleniyor…');
    setTimeout(() => location.reload(), 450);
  });
})();

// ───────────────────────────── register existing layers ─────────────────────────────
function bindExistingCheckbox(id, cbId) {
  const el = $(cbId);
  if (!el) return;
  el.addEventListener('change', () => {
    const entry = registry.get(id);
    if (entry) entry.enabled = el.checked;
  });
}

function registerCoreLayers() {
  registry.registerLayer({
    id: 'flights', name: 'Uçuşlar', category: 'aviation', dotClass: 'c-flight',
    sourceBadge: 'OpenSky / adsb.lol', reliabilityLabel: RELIABILITY.LIVE, defaultOn: false, mobileDefault: false,
    existingCheckboxId: 'l-flights', existingCountId: 'n-flights', existingFeedId: 'feed-flights',
    count: () => { let n = 0; for (const f of flights.values()) if (f.bb.show || f._hiddenBy3D) n++; return n; },
    toggle: (on) => { $('l-flights').checked = on; $('l-flights').onchange(); },
    refresh: () => loadFlights(),
  });
  registry.registerLayer({
    id: 'sats', name: 'Uydular', category: 'space', dotClass: 'c-sat',
    sourceBadge: 'CelesTrak', reliabilityLabel: RELIABILITY.LIVE, defaultOn: false, mobileDefault: false,
    existingCheckboxId: 'l-sats', existingCountId: 'n-sats', existingFeedId: 'feed-sats',
    count: () => ($('l-sats').checked ? sats.filter((s) => !s.dead).length : 0),
    toggle: (on) => { $('l-sats').checked = on; $('l-sats').onchange(); },
    refresh: () => loadSats(),
  });
  registry.registerLayer({
    id: 'quakes', name: 'Depremler (24s)', category: 'seismic', dotClass: 'c-quake',
    sourceBadge: 'USGS', reliabilityLabel: RELIABILITY.LIVE, defaultOn: false, mobileDefault: false,
    existingCheckboxId: 'l-quakes', existingCountId: 'n-quakes', existingFeedId: 'feed-quakes',
    count: () => ($('l-quakes').checked ? quakes.size : 0),
    toggle: (on) => { $('l-quakes').checked = on; $('l-quakes').onchange(); },
    refresh: () => loadQuakes(),
  });

  const extraDefs = [
    { id: 'events', name: 'Doğal olaylar (NASA)', category: 'disaster', dotClass: 'c-event', sourceBadge: 'NASA EONET', reliabilityLabel: RELIABILITY.LIVE, cb: 'l-events', cnt: 'n-events', feed: 'feed-events' },
    { id: 'wx', name: 'Hava durumu', category: 'weather', dotClass: 'c-wx', sourceBadge: 'Open-Meteo', reliabilityLabel: RELIABILITY.LIVE, cb: 'l-wx', feed: 'feed-wx' },
    { id: 'radar', name: 'Yağış radarı', category: 'weather', dotClass: 'c-radar', sourceBadge: 'RainViewer', reliabilityLabel: RELIABILITY.LIVE, cb: 'l-radar' },
    { id: 'rail', name: 'İstanbul raylı sistem', category: 'transit', dotClass: 'c-rail', sourceBadge: 'İBB Açık Veri', reliabilityLabel: RELIABILITY.OPEN_DATA, cb: 'l-rail' },
    { id: 'cables', name: 'Denizaltı kabloları', category: 'infra', dotClass: 'c-cable', sourceBadge: 'TeleGeography', reliabilityLabel: RELIABILITY.OPEN_DATA, cb: 'l-cables', cnt: 'n-cables' },
    { id: 'dc', name: 'Veri merkezleri', category: 'infra', dotClass: 'c-dc', sourceBadge: 'PeeringDB', reliabilityLabel: RELIABILITY.OPEN_DATA, cb: 'l-dc', cnt: 'n-dc' },
    { id: 'cctv', name: 'Trafik kameraları', category: 'camera', dotClass: 'c-cctv', sourceBadge: 'Caltrans / Austin', reliabilityLabel: RELIABILITY.LIVE, cb: 'l-cctv', cnt: 'n-cctv' },
    { id: 'news', name: 'Haber bandı', category: 'media', dotClass: 'c-news', sourceBadge: 'BBC / TRT', reliabilityLabel: RELIABILITY.LIVE, cb: 'l-news', feed: 'feed-news' },
  ];
  for (const d of extraDefs) {
    registry.registerLayer({
      id: d.id, name: d.name, category: d.category, dotClass: d.dotClass,
      sourceBadge: d.sourceBadge, reliabilityLabel: d.reliabilityLabel,
      existingCheckboxId: d.cb, existingCountId: d.cnt, existingFeedId: d.feed,
      toggle: (on) => { const el = $(d.cb); if (el) { el.checked = on; el.onchange?.(); } },
    });
    bindExistingCheckbox(d.id, d.cb);
  }
  bindExistingCheckbox('flights', 'l-flights');
  bindExistingCheckbox('sats', 'l-sats');
  bindExistingCheckbox('quakes', 'l-quakes');
}

// ───────────────────────────── loops & bootstrap ─────────────────────────────
let tick = 0;
setInterval(() => {
  tick++;
  stepFlights();
  if (!LOW_POWER || tick % 3 === 0) stepSats(); // phones: propagate every 3 s
  selection.followSelected();
  const sel = selection.getSelected();
  if (sel && ['flight', 'sat', 'quake'].includes(sel.kind)) selection.renderInfo();
  hud(); requestRender();
}, 1000);
setInterval(loadFlights, STATIC ? 20000 : 15000);
setInterval(loadQuakes, 5 * 60000);
viewer.camera.moveEnd.addEventListener(() => {
  syncCommercial3D();
  if (STATIC || $('flight-source').value === 'adsb' || String(flightSource).includes('adsb')) { clearTimeout(window.__mf); window.__mf = setTimeout(loadFlights, 800); }
});
if (LOW_POWER) {
  $('sat-group').value = 'visual';
  $('panel').classList.add('closed');
  const opt = [...$('sat-group').options].find((o) => o.value === 'active'); if (opt) opt.textContent += ' (ağır, ~16 bin)';
}
if (STATIC) {
  const fs = $('flight-source'); fs.innerHTML = '<option value="adsb">adsb.lol (görüş alanı)</option>';
}

extras = createExtras({ viewer, LOW_POWER, STATIC, BASE, CORS_PROXY, $, fmt, escapeHtml, toast, feedStatus, requestRender });
ctx.extras = extras;
selection.addEmptyClickHandler((pos, selFn) => extras.onEmptyClick(pos, selFn));

registerCoreLayers();
registerSpecialistLayers(ctx, registry);
registry.initAll();
try { initCleanGlobe(ctx, registry); } catch (e) { console.warn('[cleanGlobe]', e); }

hud(); loadFlights(); loadSats(); loadQuakes();

// PWA: installable app + offline shell (production builds only)
if ('serviceWorker' in navigator && import.meta.env.PROD) window.addEventListener('load', () => navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE }).catch((e) => console.warn('sw', e.message)));
window.godsEye = { Cesium, realism, cinemaShaders, viewer, ctx, registry, selection, viewmode, flights, get sats() { return sats; }, quakes }; // handy for console debugging
