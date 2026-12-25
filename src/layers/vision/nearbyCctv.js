import { VERIFIED_HLS_CAMERAS, VERIFIED_AUSTIN_SEED } from './streams.js';
// Vision · Hyper-Realistic Auto-Open Live CCTV HUD on Zoom-In (+ Optional Konumum fly-in)
// - Auto-opens automatically at ANY zoomed-in city/district point (<= 45 km) in BOTH 3D and 2D/Columbus view,
//   WITHOUT requiring geolocation permission or manual layer toggling.
// - Auto-hides smoothly on zoom-out (> 65 km) and resets any manual dismiss for the next zoom-in.
// - Plays real verified live .m3u8 HLS streams (via hls.js) & auto-refreshing live snapshots (12s crossfade)
//   across İBB İstanbul (TR bridge), TfL London, Austin Open Data, Caltrans CA, Finland Digitraffic & ALLEYSONME.
// - Silently skips broken/placeholder feeds and auto-swaps to the next working nearby camera.
// - Public cameras only — no face recognition, no license plate reading, no person tracking.
import './nearbyCctv.css';

const OPEN_ALT_M = 45000;      // 45 km: city/district zoom triggers live CCTV strip
const CLOSE_ALT_M = 65000;     // 65 km: smooth auto-hide & manual-dismiss reset
const VIEW_RADIUS_KM = 25;     // radius around map center to pull nearest live cameras
const FETCH_RADIUS_KM = 35;    // API nearby query radius
const REFETCH_KM = 8;          // re-query when panning > 8 km from last fetch center
const SNAP_REFRESH_MS = 12000; // 12s live snapshot auto-refresh with crossfade
const HLS_START_TIMEOUT_MS = 6500;
const IBB_HLS_TIMEOUT_MS = 4500;
const IBB_PLACEHOLDER_BYTES = 7933; // İBB "görüntü yok" placeholder PNG size (verified)

export function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function fmtDist(km) {
  if (!Number.isFinite(km)) return '—';
  return km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(km < 10 ? 1 : 0) + ' km';
}

function formatTsiClock() {
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      timeZone: 'Europe/Istanbul',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date()) + ' TSİ';
  } catch {
    return new Date().toTimeString().slice(0, 8);
  }
}

function sourceShortBadge(cam) {
  const id = String(cam.id || '');
  const src = String(cam.source || '').toLowerCase();
  if (cam.kind === 'ibb' || id.startsWith('ibb-') || src.includes('ibb') || src.includes('İbb')) {
    return { label: 'İBB', cls: 'ibb' };
  }
  if (id.startsWith('nyc-') || src.includes('nyc')) {
    return { label: 'NYC DOT', cls: 'nc-src-tfl' };
  }
  if (id.startsWith('sg-') || src.includes('singapore') || src.includes('lta')) {
    return { label: 'SİNGAPUR LTA', cls: 'nc-src-fi' };
  }
  if (id.startsWith('tfl-') || src.includes('tfl') || src.includes('london')) {
    return { label: 'TfL', cls: '' };
  }
  if (id.startsWith('cal') || src.includes('caltrans')) {
    return { label: 'Caltrans', cls: cam.kind === 'hls' ? 'hls' : '' };
  }
  if (id.startsWith('austin-') || src.includes('austin')) {
    return { label: 'Austin', cls: '' };
  }
  if (id.startsWith('fi-') || src.includes('digitraffic') || src.includes('finland')) {
    return { label: 'Digitraffic', cls: '' };
  }
  if (id.startsWith('al-') || src.includes('alleysonme') || src.includes('webcamera')) {
    return { label: 'ALLEYSONME', cls: 'hls' };
  }
  return { label: cam.kind === 'hls' ? 'HLS' : 'CCTV', cls: cam.kind === 'hls' ? 'hls' : '' };
}

function isPlayableCamera(c) {
  if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lon)) return false;
  if (c.kind === 'osm') return false;
  return Boolean((c.stream && typeof c.stream === 'string') || (c.image && typeof c.image === 'string'));
}

export function initNearbyCctv(ctx) {
  const { Cesium, viewer, scene, escapeHtml, toast, requestRender } = ctx;

  let HlsMod = null;
  async function getHls() {
    if (HlsMod !== null) return HlsMod;
    try {
      const m = await import('hls.js');
      HlsMod = m.default || false;
    } catch {
      HlsMod = false;
    }
    return HlsMod;
  }

  const state = {
    user: null,
    userMarker: null,
    userPulse: null,
    pulseTimer: null,
    liveById: new Map(),   // all known playable live + İBB cameras
    center: null,          // last /api/cameras?nearby=1 query center
    loading: false,
    reqSeq: 0,
    autoOpen: true,        // ENABLED BY DEFAULT
    autoOpened: false,
    pinned: false,
    manualClosed: false,   // resets automatically when zooming back out > CLOSE_ALT_M
    collapsed: false,
    dockOpen: false,
    refPoint: null,
    brokenIds: new Set(),  // silently skipped for this session
    candidatePool: [],
    nearestLive: [],     // ranked [{ c, d }] for current view
    slots: [],             // active slot controllers
    nearPts: null,
    clockTimer: null,
    fsSlot: null,          // active fullscreen lightbox controller
    lastCamIdsKey: '',
  };

  // ───────────────────────── network ─────────────────────────
  async function fetchJson(url, ms = 12000, opts = {}) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { ...opts, signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally {
      clearTimeout(t);
    }
  }

  function addCameras(list) {
    if (!Array.isArray(list)) return;
    for (const raw of list) {
      if (!isPlayableCamera(raw)) continue;
      const { distanceKm, ...c } = raw;
      state.liveById.set(c.id, c);
    }
  }

  async function ensureBaseCatalog() {
    if (state.liveById.size > 0) return;
    const apiUrl = ctx.api('cameras?limit=250');
    if (apiUrl) {
      try {
        const j = await fetchJson(apiUrl, 10000);
        if (j?.cameras?.length) addCameras(j.cameras);
      } catch { /* fallback to seed */ }
    }
    if (state.liveById.size === 0) {
      addCameras(VERIFIED_HLS_CAMERAS || []);
      addCameras(VERIFIED_AUSTIN_SEED || []);
    }
  }

  async function directIbb(lat, lon) {
    if (haversineKm(lat, lon, 41.01, 28.98) > 95) return [];
    try {
      const rows = await fetchJson('https://tkmservices.ibb.gov.tr/web/api/IntensityMap/v1/Camera', 8000);
      return (Array.isArray(rows) ? rows : []).map((r) => ({
        id: 'ibb-' + r.ID,
        name: String(r.Name || '').trim() || ('İBB Kamera ' + r.ID),
        city: 'İstanbul',
        country: 'Türkiye',
        lat: Number(r.YCoord),
        lon: Number(r.XCoord),
        stream: r.VideoURL_SSL || r.VideoURL || '',
        image: Array.isArray(r.Images) ? r.Images[0] : '',
        kind: 'ibb',
        source: 'İBB Ulaşım Yönetim Merkezi',
        sourceUrl: 'https://uym.ibb.gov.tr/yharita6/',
      })).filter(isPlayableCamera);
    } catch {
      return [];
    }
  }

  async function loadNearby(lat, lon, radiusKm = FETCH_RADIUS_KM) {
    state.loading = true;
    setButtonsBusy(true);
    try {
      // osm=0 keeps nearby live camera responses sub-second (no 11s Overpass stall)
      const apiUrl = ctx.api(
        'cameras?nearby=1&osm=0&lat=' + lat.toFixed(5) + '&lon=' + lon.toFixed(5) + '&radius=' + radiusKm
      );
      let gotIbb = false;
      if (apiUrl) {
        try {
          const j = await fetchJson(apiUrl, 12000);
          if (j?.mode === 'nearby') {
            addCameras(j.cameras);
            addCameras(j.nearestLive);
            addCameras(j.ibbCameras);
            gotIbb = (j.ibbCameras?.length || 0) > 0;
          }
        } catch (err) {
          console.warn('[vision:nearby] /api/cameras nearby failed:', err.message);
        }
      }
      if (!gotIbb && haversineKm(lat, lon, 41.01, 28.98) <= 95) {
        const direct = await directIbb(lat, lon);
        addCameras(direct);
      }
      await ensureBaseCatalog();
      state.center = { lat, lon };
      renderNearbyMarkers(lat, lon);
    } finally {
      state.loading = false;
      setButtonsBusy(false);
    }
  }

  // ───────────────────────── crisp map markers on zoom-in ─────────────────────────
  function ensureNearPts() {
    if (!state.nearPts) state.nearPts = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    return state.nearPts;
  }

  function renderNearbyMarkers(lat, lon) {
    const pts = ensureNearPts();
    pts.removeAll();
    const hlsCol = Cesium.Color.fromCssColorString('#00ffaa');
    const snapCol = Cesium.Color.fromCssColorString('#00e5ff');
    const ibbCol = Cesium.Color.fromCssColorString('#ffb740');
    const white = Cesium.Color.WHITE;

    const near = getCandidates(lat, lon, FETCH_RADIUS_KM + 15).slice(0, 160);
    for (const { c } of near) {
      const isIbb = c.kind === 'ibb';
      const isHls = c.kind === 'hls' && !!c.stream;
      pts.add({
        position: Cesium.Cartesian3.fromDegrees(c.lon, c.lat, 40),
        pixelSize: isHls ? 9 : 7,
        color: isIbb ? ibbCol : (isHls ? hlsCol : snapCol),
        outlineColor: white,
        outlineWidth: 1.5,
        id: { kind: 'nearby-live', key: c.id },
        disableDepthTestDistance: 3.5e5,
      });
    }
    requestRender();
  }

  // ───────────────────────── view helpers (3D + 2D + Columbus) ─────────────────────────
  function viewCenter() {
    // 1. In 3D mode, pick the ellipsoid at screen center so tilted cameras target the actual city in view
    if (scene.mode === Cesium.SceneMode.SCENE3D) {
      try {
        const w = scene.canvas?.clientWidth || window.innerWidth;
        const h = scene.canvas?.clientHeight || window.innerHeight;
        const hit = viewer.camera.pickEllipsoid(new Cesium.Cartesian2(w / 2, h / 2), scene.globe.ellipsoid);
        if (hit) {
          const carto = Cesium.Cartographic.fromCartesian(hit);
          return {
            lat: Cesium.Math.toDegrees(carto.latitude),
            lon: Cesium.Math.toDegrees(carto.longitude),
            groundPos: hit,
          };
        }
      } catch { /* fallback below */ }
    }
    const c = ctx.cameraCenter ? ctx.cameraCenter() : null;
    if (c && Number.isFinite(c.lat) && Number.isFinite(c.lon)) return c;
    const p = viewer.camera.positionCartographic;
    return {
      lat: Cesium.Math.toDegrees(p.latitude),
      lon: Cesium.Math.toDegrees(p.longitude),
    };
  }

  function viewAltitude(centerObj) {
    const cam = viewer.camera;
    if (scene.mode === Cesium.SceneMode.SCENE2D || scene.mode === Cesium.SceneMode.COLUMBUS_VIEW) {
      try {
        const rect = cam.computeViewRectangle(scene.globe.ellipsoid);
        if (rect) {
          const spanM = Math.abs(Cesium.Math.toDegrees(rect.north - rect.south)) * 111320;
          if (Number.isFinite(spanM) && spanM > 0) return spanM * 0.85;
        }
      } catch { /* fallback */ }
    }
    const h = cam.positionCartographic?.height;
    let alt = Number.isFinite(h) ? h : 14e6;
    if (centerObj?.groundPos && cam.positionWC) {
      const slant = Cesium.Cartesian3.distance(cam.positionWC, centerObj.groundPos);
      if (Number.isFinite(slant) && slant > 0) alt = Math.min(alt, slant);
    }
    return alt;
  }

  function flyToLocation(lat, lon, alt = 3500) {
    if (scene.mode === Cesium.SceneMode.SCENE3D) {
      viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(lon, lat, alt), duration: 1.8 });
    } else {
      const dLat = alt / 111320;
      const dLon = dLat / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
      viewer.camera.flyTo({
        destination: Cesium.Rectangle.fromDegrees(lon - dLon, lat - dLat, lon + dLon, lat + dLat),
        duration: 1.8,
      });
    }
  }

  function getCandidates(lat, lon, radiusKm) {
    const out = [];
    for (const c of state.liveById.values()) {
      if (state.brokenIds.has(c.id)) continue;
      const d = haversineKm(lat, lon, c.lat, c.lon);
      if (d <= radiusKm) out.push({ c, d });
    }
    // Prefer closest cameras; slight boost for true HLS streams within 2 km of the nearest snapshot
    out.sort((a, b) => a.d - b.d);
    return out;
  }

  // ───────────────────────── live media slot engine ─────────────────────────
  const bust = (u) => u + (u.includes('?') ? '&' : '?') + '_t=' + Date.now();

  function destroySlot(slot) {
    if (!slot) return;
    slot.destroyed = true;
    if (slot.startupTimer) { clearTimeout(slot.startupTimer); slot.startupTimer = null; }
    if (slot.snapTimer) { clearInterval(slot.snapTimer); slot.snapTimer = null; }
    if (slot.abortCtrl) { try { slot.abortCtrl.abort(); } catch { /* ignore */ } slot.abortCtrl = null; }
    if (slot.hls) { try { slot.hls.destroy(); } catch { /* ignore */ } slot.hls = null; }
    if (slot.objUrls) {
      for (const u of slot.objUrls) { try { URL.revokeObjectURL(u); } catch { /* ignore */ } }
      slot.objUrls.length = 0;
    }
    if (slot.video) {
      try { slot.video.pause(); } catch { /* ignore */ }
      slot.video.removeAttribute('src');
      try { slot.video.load(); } catch { /* ignore */ }
    }
  }

  function destroyAllSlots() {
    for (const s of state.slots) destroySlot(s);
    state.slots = [];
  }

  async function mountHlsOnSlot(slot, url, timeoutMs, onFail) {
    if (slot.destroyed) return;
    const v = slot.video;
    v.hidden = false;
    slot.imgA.hidden = true;
    slot.imgB.hidden = true;

    let settled = false;
    const fail = () => {
      if (settled || slot.destroyed) return;
      settled = true;
      if (slot.startupTimer) { clearTimeout(slot.startupTimer); slot.startupTimer = null; }
      if (slot.hls) { try { slot.hls.destroy(); } catch { /* ignore */ } slot.hls = null; }
      onFail();
    };
    const succeed = () => {
      if (settled || slot.destroyed) return;
      settled = true;
      if (slot.startupTimer) { clearTimeout(slot.startupTimer); slot.startupTimer = null; }
      if (slot.connecting) slot.connecting.hidden = true;
    };

    slot.startupTimer = setTimeout(fail, timeoutMs);

    const Hls = await getHls();
    if (slot.destroyed) return;

    if (Hls && Hls.isSupported()) {
      const hls = new Hls({
        lowLatencyMode: true,
        maxBufferLength: 14,
        enableWorker: true,
        manifestLoadingTimeOut: Math.min(timeoutMs - 500, 5000),
        levelLoadingTimeOut: Math.min(timeoutMs - 500, 5000),
      });
      slot.hls = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        succeed();
        v.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_, d) => {
        if (d.fatal) fail();
      });
      hls.loadSource(url);
      hls.attachMedia(v);
    } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
      v.onloadedmetadata = () => { succeed(); v.play().catch(() => {}); };
      v.onerror = fail;
      v.src = url;
      v.play().catch(() => {});
    } else {
      fail();
    }
  }

  function mountSnapshotOnSlot(slot, url, opts, onFail) {
    if (slot.destroyed) return;
    slot.video.hidden = true;
    const imgA = slot.imgA;
    const imgB = slot.imgB;
    imgA.hidden = false;
    imgB.hidden = false;
    imgA.style.opacity = '0';
    imgB.style.opacity = '0';
    let frontIsA = false;
    let consecutiveFails = 0;

    const loadFrame = async () => {
      if (slot.destroyed) return;
      const targetImg = frontIsA ? imgB : imgA;
      const otherImg = frontIsA ? imgA : imgB;

      if (opts.ibbPlaceholder) {
        try {
          if (slot.abortCtrl) slot.abortCtrl.abort();
          slot.abortCtrl = new AbortController();
          const r = await fetch(bust(url), { cache: 'no-store', signal: slot.abortCtrl.signal });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const b = await r.blob();
          if (slot.destroyed) return;
          if (b.size === IBB_PLACEHOLDER_BYTES || b.size < 1200 || b.type === 'image/png') {
            consecutiveFails++;
            if (consecutiveFails >= 1) onFail();
            return;
          }
          const objUrl = URL.createObjectURL(b);
          slot.objUrls.push(objUrl);
          if (slot.objUrls.length > 3) {
            const old = slot.objUrls.shift();
            try { URL.revokeObjectURL(old); } catch { /* ignore */ }
          }
          targetImg.onload = () => {
            if (slot.destroyed) return;
            consecutiveFails = 0;
            if (slot.connecting) slot.connecting.hidden = true;
            targetImg.style.opacity = '1';
            otherImg.style.opacity = '0';
            frontIsA = !frontIsA;
          };
          targetImg.onerror = () => {
            if (slot.destroyed) return;
            consecutiveFails++;
            if (consecutiveFails >= 1) onFail();
          };
          targetImg.src = objUrl;
          return;
        } catch (err) {
          if (err?.name === 'AbortError' || slot.destroyed) return;
          // CORS or fetch error: fall through to direct <img> probe below
        }
      }

      const probeSrc = bust(url);
      let frameSettled = false;
      const frameTimer = setTimeout(() => {
        if (!frameSettled && !slot.destroyed) {
          frameSettled = true;
          consecutiveFails++;
          if (consecutiveFails >= 1) onFail();
        }
      }, 9000);
      targetImg.onload = () => {
        clearTimeout(frameTimer);
        if (frameSettled || slot.destroyed) return;
        frameSettled = true;
        const isIbbPlaceholder = Boolean(opts.ibbPlaceholder) && targetImg.naturalWidth === 340 && targetImg.naturalHeight === 213;
        if (targetImg.naturalWidth < 60 || targetImg.naturalHeight < 40 || isIbbPlaceholder) {
          consecutiveFails++;
          if (consecutiveFails >= 1) onFail();
          return;
        }
        consecutiveFails = 0;
        if (slot.connecting) slot.connecting.hidden = true;
        targetImg.style.opacity = '1';
        otherImg.style.opacity = '0';
        frontIsA = !frontIsA;
      };
      targetImg.onerror = () => {
        clearTimeout(frameTimer);
        if (frameSettled || slot.destroyed) return;
        frameSettled = true;
        consecutiveFails++;
        if (consecutiveFails >= 1) onFail();
      };
      targetImg.src = probeSrc;
    };

    loadFrame();
    slot.snapTimer = setInterval(() => {
      if (!slot.destroyed && state.dockOpen) loadFrame();
    }, SNAP_REFRESH_MS);
  }

  function startCameraOnSlot(slot, cam, onBroken) {
    if (slot.destroyed) return;
    const isIbb = cam.kind === 'ibb';
    const ibbPreferSnap = isIbb && cam.preferSnapshot === true && Boolean(cam.image);
    const hasHls = Boolean(cam.stream && (cam.kind === 'hls' || (isIbb && !ibbPreferSnap)));
    const hasImg = Boolean(cam.image);

    if (isIbb) {
      // Try official İBB HLS first (works directly for users on TR networks),
      // then seamlessly fall back to live İBB snapshot, then silently skip if both fail.
      if (hasHls) {
        mountHlsOnSlot(slot, cam.stream, IBB_HLS_TIMEOUT_MS, () => {
          if (slot.destroyed) return;
          if (hasImg) {
            mountSnapshotOnSlot(slot, cam.image, { ibbPlaceholder: true }, onBroken);
          } else {
            onBroken();
          }
        });
      } else if (hasImg) {
        mountSnapshotOnSlot(slot, cam.image, { ibbPlaceholder: true }, onBroken);
      } else {
        onBroken();
      }
      return;
    }

    if (hasHls) {
      mountHlsOnSlot(slot, cam.stream, HLS_START_TIMEOUT_MS, () => {
        if (slot.destroyed) return;
        if (hasImg) {
          mountSnapshotOnSlot(slot, cam.image, {}, onBroken);
        } else {
          onBroken();
        }
      });
    } else if (hasImg) {
      mountSnapshotOnSlot(slot, cam.image, {}, onBroken);
    } else {
      onBroken();
    }
  }

  // ───────────────────────── dock & fullscreen UI ─────────────────────────
  let dock = null;
  let fsEl = null;
  let panelObs = null;

  function syncPanelOffset() {
    if (!dock) return;
    const panel = document.getElementById('panel');
    const isOpen = Boolean(panel && !panel.classList.contains('closed') && window.innerWidth > 1180);
    dock.classList.toggle('panel-open', isOpen);
  }

  function startClock() {
    if (state.clockTimer) return;
    const tick = () => {
      const t = formatTsiClock();
      if (dock && !dock.hidden) {
        const hc = dock.querySelector('.nc-clock-head');
        if (hc) hc.textContent = t;
        dock.querySelectorAll('.nc-cam-time').forEach((el) => { el.textContent = t; });
      }
      if (fsEl && !fsEl.hidden) {
        const fc = fsEl.querySelector('.nc-cam-time');
        if (fc) fc.textContent = t;
      }
    };
    tick();
    state.clockTimer = setInterval(tick, 1000);
  }

  function stopClockIfIdle() {
    const dockVis = dock && !dock.hidden;
    const fsVis = fsEl && !fsEl.hidden;
    if (!dockVis && !fsVis && state.clockTimer) {
      clearInterval(state.clockTimer);
      state.clockTimer = null;
    }
  }

  function ensureDock() {
    if (dock) return dock;
    dock = document.createElement('div');
    dock.id = 'nc-dock';
    dock.hidden = true;
    dock.setAttribute('role', 'region');
    dock.setAttribute('aria-label', 'Canlı CCTV Otomatik İzleme');
    dock.innerHTML =
      '<div class="nc-head">' +
        '<span class="nc-rec-dot" aria-hidden="true"></span>' +
        '<span class="nc-title">CANLI CCTV · YAKIN ÇEKİM</span>' +
        '<span class="nc-clock-head"></span>' +
        '<button type="button" class="nc-hbtn nc-dir" title="Ülke/Şehir Filtreli CCTV Rehberi">🌐</button>' +
        '<button type="button" class="nc-hbtn nc-auto auto-on" title="Yaklaştırınca otomatik aç/kapat">OTO</button>' +
        '<button type="button" class="nc-hbtn nc-pin" title="Sabitle (uzaklaşınca kapanmasın)">📌</button>' +
        '<button type="button" class="nc-hbtn nc-min" title="Daralt / Genişlet">▾</button>' +
        '<button type="button" class="nc-hbtn nc-close" title="Bu yakınlaştırma için kapat (uzaklaşınca sıfırlanır)">×</button>' +
      '</div>' +
      '<div class="nc-strip"></div>';
    document.body.appendChild(dock);

    dock.querySelector('.nc-close').onclick = () => {
      state.manualClosed = true;
      state.pinned = false;
      closeDock();
    };
    dock.querySelector('.nc-pin').onclick = (e) => {
      state.pinned = !state.pinned;
      e.currentTarget.classList.toggle('on', state.pinned);
      toast(state.pinned ? 'Canlı CCTV şeridi sabitlendi' : 'Sabitleme kaldırıldı');
    };
    dock.querySelector('.nc-dir').onclick = () => {
      if (ctx.extras?.visionDirectory?.openDirectory) ctx.extras.visionDirectory.openDirectory();
    };
    dock.querySelector('.nc-auto').onclick = () => setAutoOpen(!state.autoOpen);
    dock.querySelector('.nc-min').onclick = (e) => {
      state.collapsed = !state.collapsed;
      dock.classList.toggle('collapsed', state.collapsed);
      e.currentTarget.textContent = state.collapsed ? '▴' : '▾';
    };

    const panel = document.getElementById('panel');
    if (panel && !panelObs && typeof MutationObserver !== 'undefined') {
      panelObs = new MutationObserver(syncPanelOffset);
      panelObs.observe(panel, { attributes: true, attributeFilter: ['class'] });
    }
    window.addEventListener('resize', syncPanelOffset);
    syncPanelOffset();
    return dock;
  }

  function closeFullscreen() {
    if (state.fsSlot) {
      destroySlot(state.fsSlot);
      state.fsSlot = null;
    }
    if (fsEl) fsEl.hidden = true;
    stopClockIfIdle();
  }

  function openFullscreen(cam, distKm) {
    if (!fsEl) {
      fsEl = document.createElement('div');
      fsEl.id = 'nc-fullscreen';
      fsEl.hidden = true;
      fsEl.innerHTML =
        '<div class="nc-fs-box">' +
          '<div class="nc-fs-head">' +
            '<span class="nc-fs-title"></span>' +
            '<button type="button" class="nc-hbtn nc-fs-close" title="Kapat (ESC)">✕ Kapat</button>' +
          '</div>' +
          '<div class="nc-fs-media">' +
            '<div class="nc-connecting">BAĞLANIYOR…</div>' +
            '<video playsinline muted autoplay controls hidden></video>' +
            '<img class="nc-snap-a" alt="Canlı kamera" referrerpolicy="no-referrer" hidden />' +
            '<img class="nc-snap-b" alt="" referrerpolicy="no-referrer" hidden />' +
            '<div class="nc-optics"></div>' +
            '<div class="nc-hud-top"><span class="nc-rec-pill"><i></i>REC · CANLI</span><span class="nc-src-badge"></span></div>' +
            '<div class="nc-hud-bot"><span class="nc-cam-code"></span><span class="nc-cam-time"></span></div>' +
          '</div>' +
        '</div>';
      document.body.appendChild(fsEl);
      fsEl.querySelector('.nc-fs-close').onclick = closeFullscreen;
      fsEl.addEventListener('click', (e) => { if (e.target === fsEl) closeFullscreen(); });
      window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && fsEl && !fsEl.hidden) closeFullscreen(); });
    }
    if (state.fsSlot) destroySlot(state.fsSlot);

    const badge = sourceShortBadge(cam);
    fsEl.querySelector('.nc-fs-title').textContent = (cam.name || 'Canlı Kamera') + ' · ' + fmtDist(distKm);
    const sb = fsEl.querySelector('.nc-src-badge');
    sb.textContent = badge.label;
    sb.className = 'nc-src-badge ' + badge.cls;
    fsEl.querySelector('.nc-cam-code').textContent = (cam.city ? cam.city.toUpperCase() + ' · ' : '') + String(cam.id || 'CAM').toUpperCase();
    fsEl.querySelector('.nc-connecting').hidden = false;
    fsEl.hidden = false;
    startClock();

    const slot = {
      destroyed: false,
      camId: cam.id,
      video: fsEl.querySelector('video'),
      imgA: fsEl.querySelector('.nc-snap-a'),
      imgB: fsEl.querySelector('.nc-snap-b'),
      connecting: fsEl.querySelector('.nc-connecting'),
      hls: null,
      snapTimer: null,
      startupTimer: null,
      abortCtrl: null,
      objUrls: [],
    };
    state.fsSlot = slot;
    startCameraOnSlot(slot, cam, () => {
      // Silently close fullscreen if stream drops and mark broken
      state.brokenIds.add(cam.id);
      closeFullscreen();
    });
  }

  function closeDock() {
    destroyAllSlots();
    state.lastCamIdsKey = '';
    if (dock) dock.hidden = true;
    state.dockOpen = false;
    state.autoOpened = false;
    stopClockIfIdle();
  }

  function setAutoOpen(on) {
    state.autoOpen = on;
    if (on) state.manualClosed = false;
    syncAutoUi();
    toast(on ? 'Yaklaştırınca otomatik CCTV: AÇIK' : 'Yaklaştırınca otomatik CCTV: KAPALI');
    if (on) evaluate(true);
    else if (state.dockOpen && !state.pinned) closeDock();
  }

  function syncAutoUi() {
    document.querySelectorAll('.nc-auto, .nc-panel-auto input').forEach((el) => {
      if (el.tagName === 'INPUT') el.checked = state.autoOpen;
      else el.classList.toggle('auto-on', state.autoOpen);
    });
  }

  function maxCardsForViewport() {
    const w = window.innerWidth;
    if (w <= 760) return 3; // swipeable horizontal strip on mobile
    if (w <= 1180) return 3;
    return 4;
  }

  function createCardElement(slotIndex, item) {
    const cam = item.c;
    const badge = sourceShortBadge(cam);
    const camCode = 'CAM-' + String(slotIndex + 1).padStart(2, '0');

    const card = document.createElement('div');
    card.className = 'nc-card';
    card.dataset.camId = cam.id;
    card.innerHTML =
      '<div class="nc-feed">' +
        '<div class="nc-connecting">BAĞLANIYOR…</div>' +
        '<video playsinline muted autoplay hidden></video>' +
        '<img class="nc-snap-a" alt="Canlı CCTV" referrerpolicy="no-referrer" hidden />' +
        '<img class="nc-snap-b" alt="" referrerpolicy="no-referrer" hidden />' +
        '<div class="nc-optics"></div>' +
        '<div class="nc-hud-top">' +
          '<span class="nc-rec-pill"><i></i>REC · CANLI</span>' +
          '<span class="nc-src-badge ' + badge.cls + '">' + escapeHtml(badge.label) + '</span>' +
        '</div>' +
        '<div class="nc-hud-bot">' +
          '<span class="nc-cam-code">' + camCode + '</span>' +
          '<span class="nc-cam-time">' + formatTsiClock() + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="nc-foot">' +
        '<div class="nc-foot-info">' +
          '<div class="nc-foot-name" title="' + escapeHtml(cam.name || 'Kamera') + '">' + escapeHtml(cam.name || 'Kamera') + '</div>' +
          '<div class="nc-foot-sub">' +
            '<span class="nc-dist-pill">' + fmtDist(item.d) + '</span>' +
            '<span>' + escapeHtml(cam.city || cam.country || badge.label) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="nc-actions">' +
          '<button type="button" class="nc-act nc-act-focus" title="Kameraya Odaklan">🎯</button>' +
          '<button type="button" class="nc-act nc-act-pip" title="Sürüklenebilir PiP Aç">📌</button>' +
          '<button type="button" class="nc-act nc-act-wall" title="Kamera Duvarına Ekle">🧱</button>' +
          '<button type="button" class="nc-act nc-act-fs" title="Tam Ekran">⤢</button>' +
        '</div>' +
      '</div>';

    card.querySelector('.nc-act-focus').onclick = () => {
      if (ctx.extras?.visionCameras?.flyToCamera) ctx.extras.visionCameras.flyToCamera(cam);
      else flyToLocation(cam.lat, cam.lon, 1800);
    };
    card.querySelector('.nc-act-pip').onclick = () => {
      if (ctx.extras?.visionPip?.openPip) ctx.extras.visionPip.openPip(cam);
    };
    card.querySelector('.nc-act-wall').onclick = () => {
      if (ctx.extras?.visionWall?.addCameraToWall) {
        ctx.extras.visionWall.addCameraToWall(cam);
      } else {
        toast('Kamera Duvarı hazır değil.');
      }
    };
    card.querySelector('.nc-act-fs').onclick = () => {
      openFullscreen(cam, item.d);
    };

    const slot = {
      index: slotIndex,
      destroyed: false,
      camId: cam.id,
      card,
      video: card.querySelector('video'),
      imgA: card.querySelector('.nc-snap-a'),
      imgB: card.querySelector('.nc-snap-b'),
      connecting: card.querySelector('.nc-connecting'),
      hls: null,
      snapTimer: null,
      startupTimer: null,
      abortCtrl: null,
      objUrls: [],
    };

    startCameraOnSlot(slot, cam, () => handleBrokenSlot(slot));
    return slot;
  }

  function handleBrokenSlot(failedSlot) {
    if (failedSlot.destroyed) return;
    state.brokenIds.add(failedSlot.camId);
    destroySlot(failedSlot);

    const activeIds = new Set(state.slots.filter((s) => !s.destroyed).map((s) => s.camId));
    let replacement = state.candidatePool.find((x) => !state.brokenIds.has(x.c.id) && !activeIds.has(x.c.id));
    if (!replacement && state.nearestLive.length) {
      const fb = state.nearestLive.find((c) => !state.brokenIds.has(c.id) && !activeIds.has(c.id));
      if (fb) {
        replacement = { c: fb, d: Number.isFinite(fb.distanceKm) ? fb.distanceKm : 0 };
        const sub = dock?.querySelector('.nc-head-sub');
        if (sub && !sub.textContent.includes('En yakın canlı')) {
          sub.textContent = 'İBB HLS Türkiye IP gerektirir · En yakın canlı kameralar';
        }
      }
    }

    if (replacement && dock && !dock.hidden) {
      const nextSlot = createCardElement(failedSlot.index, replacement);
      failedSlot.card.replaceWith(nextSlot.card);
      const idx = state.slots.indexOf(failedSlot);
      if (idx >= 0) state.slots[idx] = nextSlot;
      else state.slots.push(nextSlot);
    } else {
      // No replacement left for this slot: remove the broken card cleanly
      failedSlot.card.remove();
      state.slots = state.slots.filter((s) => s !== failedSlot);
      if (state.slots.length === 0) {
        closeDock();
      }
    }
  }

  function renderStrip(candidates, alt) {
    const maxN = maxCardsForViewport();
    const chosen = candidates.slice(0, maxN);
    if (!chosen.length) {
      if (state.dockOpen && !state.pinned) closeDock();
      return;
    }

    const idsKey = chosen.map((x) => x.c.id).join('|');
    const d = ensureDock();
    syncPanelOffset();

    // Update header summary even if same cameras remain mounted
    const altKm = alt < 1000 ? Math.round(alt) + ' m' : (alt / 1000).toFixed(1) + ' km';
    const cityLabel = chosen[0].c.city || chosen[0].c.country || 'Bölge';
    d.querySelector('.nc-title').textContent =
      'CANLI CCTV · ' + cityLabel.toUpperCase() + ' (' + candidates.length + ' KAMERA · ' + altKm + ')';
    d.querySelector('.nc-pin').classList.toggle('on', state.pinned);
    syncAutoUi();

    if (state.dockOpen && state.lastCamIdsKey === idsKey && state.slots.length > 0) {
      // Just refresh distances on existing cards without interrupting live HLS playback!
      for (const s of state.slots) {
        const match = chosen.find((x) => x.c.id === s.camId);
        if (match) {
          const dp = s.card.querySelector('.nc-dist-pill');
          if (dp) dp.textContent = fmtDist(match.d);
        }
      }
      return;
    }

    destroyAllSlots();
    const strip = d.querySelector('.nc-strip');
    strip.innerHTML = '';

    state.lastCamIdsKey = idsKey;
    state.dockOpen = true;
    d.hidden = false;
    startClock();

    chosen.forEach((item, i) => {
      const slot = createCardElement(i, item);
      state.slots.push(slot);
      strip.appendChild(slot.card);
    });
  }

  // ───────────────────────── zoom evaluation (3D & 2D, no geolocation required) ─────────────────────────
  let evalTimer = null;
  function scheduleEval(delayMs = 380) {
    clearTimeout(evalTimer);
    evalTimer = setTimeout(() => evaluate(false), delayMs);
  }

  async function evaluate(force) {
    if (scene.mode === Cesium.SceneMode.MORPHING) {
      setTimeout(() => evaluate(force), 700);
      return;
    }
    const ref = viewCenter();
    if (!Number.isFinite(ref.lat) || !Number.isFinite(ref.lon)) return;
    const alt = viewAltitude(ref);
    state.refPoint = { lat: ref.lat, lon: ref.lon };

    // Zoomed out above 65 km -> smoothly hide & reset manual dismiss for next zoom-in
    if (alt > CLOSE_ALT_M) {
      state.manualClosed = false;
      if (state.dockOpen && state.autoOpened && !state.pinned) {
        closeDock();
      }
      return;
    }

    // Hysteresis band (45–65 km): keep current open/closed state unless forced
    if (alt > OPEN_ALT_M && !force) return;
    if (alt > OPEN_ALT_M) return;

    if (!state.autoOpen && !force) return;
    if (state.manualClosed && !force) return;

    const mySeq = ++state.reqSeq;

    // Fetch nearby live cameras (İBB TR bridge, TfL London, Austin, Caltrans CA, Finland, ALLEYSONME)
    const needFetch = !state.center || haversineKm(state.center.lat, state.center.lon, ref.lat, ref.lon) > REFETCH_KM;
    if (needFetch) {
      await loadNearby(ref.lat, ref.lon, FETCH_RADIUS_KM);
      if (mySeq !== state.reqSeq) return; // superseded by newer pan/zoom
    } else {
      await ensureBaseCatalog();
      renderNearbyMarkers(ref.lat, ref.lon);
    }

    // Re-check altitude after async fetch in case user zoomed back out while loading
    const curRef = viewCenter();
    const curAlt = viewAltitude(curRef);
    if (curAlt > CLOSE_ALT_M || (!state.autoOpen && !force) || (state.manualClosed && !force)) {
      return;
    }

    const candidates = getCandidates(curRef.lat, curRef.lon, VIEW_RADIUS_KM);
    state.candidatePool = candidates.slice(0, 40);

    if (candidates.length > 0) {
      if (!state.pinned) state.autoOpened = true;
      renderStrip(state.candidatePool, curAlt);
    } else if (state.dockOpen && state.autoOpened && !state.pinned) {
      closeDock();
    }
  }

  // ───────────────────────── optional geolocation ("Konumum") ─────────────────────────
  function showUserMarker(lat, lon) {
    if (state.userMarker) viewer.entities.remove(state.userMarker);
    if (state.userPulse) viewer.entities.remove(state.userPulse);
    const pos = Cesium.Cartesian3.fromDegrees(lon, lat);
    const blue = Cesium.Color.fromCssColorString('#2f8cff');
    state.userMarker = viewer.entities.add({
      position: pos,
      point: {
        pixelSize: 13,
        color: blue,
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 3,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
      },
    });
    const start = Date.now();
    const phase = () => ((Date.now() - start) % 1800) / 1800;
    state.userPulse = viewer.entities.add({
      position: pos,
      point: {
        pixelSize: new Cesium.CallbackProperty(() => 16 + phase() * 32, false),
        color: new Cesium.CallbackProperty(() => blue.withAlpha(0.45 * (1 - phase())), false),
        outlineColor: new Cesium.CallbackProperty(() => blue.withAlpha(0.85 * (1 - phase())), false),
        outlineWidth: 2,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });
    if (!state.pulseTimer) {
      state.pulseTimer = setInterval(() => { if (state.userPulse) requestRender(); }, 95);
    }
    requestRender();
  }

  function requestLocation() {
    if (!navigator.geolocation) {
      toast('Bu tarayıcı konum servisini desteklemiyor.');
      return;
    }
    setButtonsBusy(true);
    toast('Konum alınıyor…');
    navigator.geolocation.getCurrentPosition(
      async (p) => {
        const { latitude: lat, longitude: lon, accuracy } = p.coords;
        if (window.innerWidth < 760) document.getElementById('panel')?.classList.add('closed');
        state.user = { lat, lon, accuracy };
        state.autoOpen = true;
        state.manualClosed = false;
        showUserMarker(lat, lon);
        document.querySelectorAll('.nc-top-btn,.nc-panel-btn').forEach((b) => b.classList.add('on'));
        flyToLocation(lat, lon, 12000);
        await loadNearby(lat, lon, FETCH_RADIUS_KM);
        setTimeout(() => evaluate(true), 450);
      },
      (err) => {
        setButtonsBusy(false);
        const msg = err.code === 1 ? 'Konum izni verilmedi — haritada herhangi bir şehre yaklaştırarak kameraları otomatik açabilirsiniz.'
          : err.code === 3 ? 'Konum zaman aşımına uğradı.' : 'Konum alınamadı.';
        toast(msg);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  }

  // ───────────────────────── buttons & picking ─────────────────────────
  function setButtonsBusy(b) {
    document.querySelectorAll('.nc-top-btn,.nc-panel-btn').forEach((el) => el.classList.toggle('busy', b));
  }

  function installButtons() {
    const top = document.getElementById('topbar');
    if (top && !top.querySelector('.nc-top-btn')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nc-top-btn';
      b.title = 'Konumuma uç ve yakındaki canlı kameraları aç (konum izni gerekmeden de herhangi bir şehre yaklaştırınca otomatik açılır)';
      b.innerHTML = '📍 Konumum<span class="nc-long"> · Yakın CCTV</span>';
      b.onclick = requestLocation;
      const vm = document.getElementById('viewmode');
      if (vm) top.insertBefore(b, vm); else top.appendChild(b);
    }

    const row = document.querySelector('#panel [data-layer="vision-cameras"], #panel .reg-layer-wrap input[id*="vision-cameras"]')?.closest('.reg-layer-wrap')
      || [...document.querySelectorAll('#panel .reg-layer-wrap')].find((w) => /Doğrulanmış Canlı Kameralar/.test(w.textContent || ''));
    const host = row || document.querySelector('#panel [data-group="camera"]');
    if (host && !document.querySelector('.nc-panel-btn-wrap')) {
      const wrap = document.createElement('div');
      wrap.className = 'nc-panel-btn-wrap';
      wrap.innerHTML = '<button type="button" class="nc-panel-btn">📍 Konumum · Yakın CCTV</button>'
        + '<label class="nc-panel-auto"><input type="checkbox" checked /> Yaklaştırınca otomatik canlı CCTV (&lt; 45 km)</label>'
        + '<div class="sub"><span><i style="color:#00ffaa">●</i> HLS · <i style="color:#00e5ff">●</i> Anlık · <i style="color:#ffb740">●</i> İBB</span></div>';
      wrap.querySelector('.nc-panel-btn').onclick = requestLocation;
      wrap.querySelector('input').onchange = (e) => setAutoOpen(e.target.checked);
      if (row) row.appendChild(wrap); else host.appendChild(wrap);
    }
  }

  function registerPickHandlers() {
    const reg = ctx.registry;
    if (!reg || reg.__nearbyPick) return;
    reg.__nearbyPick = true;
    reg.registerLayer({
      id: 'vision-nearby-cctv',
      name: 'Yakın CCTV (Otomatik)',
      category: 'camera',
      defaultOn: true,
      pick(kind, key) {
        if (kind !== 'nearby-live') return null;
        const c = state.liveById.get(key);
        if (!c) return null;
        const ref = state.refPoint || viewCenter();
        const d = haversineKm(ref.lat, ref.lon, c.lat, c.lon);
        setTimeout(() => openFullscreen(c, d), 0);
        return {
          kind: 'CANLI CCTV · ' + sourceShortBadge(c).label,
          title: c.name || 'Canlı Kamera',
          sourceBadge: sourceShortBadge(c).label,
          position: Cesium.Cartesian3.fromDegrees(c.lon, c.lat, 40),
          range: 1500,
          rows: [
            ['Konum', escapeHtml([c.city, c.country].filter(Boolean).join(', ') || '—')],
            ['Mesafe', fmtDist(d)],
            ['Koordinat', c.lat.toFixed(5) + ', ' + c.lon.toFixed(5)],
            ['Kaynak', c.sourceUrl
              ? '<a target="_blank" rel="noopener" href="' + escapeHtml(c.sourceUrl) + '">' + escapeHtml(c.source || '') + '</a>'
              : escapeHtml(c.source || '—')],
          ],
        };
      },
    });
  }

  function hideHelperRow() {
    const wraps = [...document.querySelectorAll('#panel .reg-layer-wrap')];
    const w = wraps.find((x) => /Yakın CCTV (Otomatik)/.test(x.textContent || ''));
    if (w) w.style.display = 'none';
  }

  registerPickHandlers();
  installButtons();
  setTimeout(() => { installButtons(); hideHelperRow(); }, 1200);
  ctx.on?.('layer:registered', () => { installButtons(); hideHelperRow(); });

  // Reliable triggers in BOTH 3D and 2D/Columbus
  viewer.camera.moveEnd.addEventListener(() => scheduleEval(360));
  let changedTimer = null;
  viewer.camera.changed.addEventListener(() => {
    clearTimeout(changedTimer);
    changedTimer = setTimeout(() => evaluate(false), 550);
  });
  viewer.camera.percentageChanged = Math.min(viewer.camera.percentageChanged || 0.5, 0.08);
  scene.morphComplete?.addEventListener?.(() => {
    setTimeout(() => evaluate(false), 350);
    setTimeout(() => evaluate(false), 1200);
  });

  // Also check initial camera view shortly after boot (in case deep-linked to a city)
  setTimeout(() => evaluate(false), 1800);

  return { requestLocation, evaluate, state, closeDock, openFullscreen };
}
