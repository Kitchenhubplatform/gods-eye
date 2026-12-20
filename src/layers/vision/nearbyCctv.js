// Vision · Konumum · Yakın CCTV + "Yaklaştırınca Otomatik Aç" canlı CCTV paneli.
// Pattern ported from the user's earlier ALLEYSONME (shadow-cliff) build: when the view altitude
// drops below 14 km, the up-to-4 live CCTV feeds within 8 km of the view centre were offered in a
// bottom-left "Yakın kameralar" card with metre/km distances. Here it is extended with browser
// geolocation, nearby official İBB traffic cameras and OpenStreetMap man_made=surveillance nodes.
// Public cameras only — no face recognition, no license plate reading, no person tracking.
import './nearbyCctv.css';

const OPEN_ALT_M = 15000; // ALLEYSONME used 14 km; 15 km lets the 10 km location fly-in trigger cleanly
const CLOSE_ALT_M = 30000;
const VIEW_RADIUS_KM = 8; // ALLEYSONME nearby radius
const FETCH_RADIUS_KM = 25;
const REFETCH_KM = 10;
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

const OSM_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

export function initNearbyCctv(ctx) {
  const { Cesium, viewer, scene, escapeHtml, toast, requestRender } = ctx;

  const state = {
    user: null, // { lat, lon, accuracy }
    userMarker: null,
    userPulse: null,
    live: [], // verified live cameras (global set)
    ibb: [],
    osm: [],
    ibbVideoReachable: null,
    center: null, // last nearby query centre
    loading: false,
    autoOpen: true,
    autoOpened: false,
    pinned: false,
    manualClosed: false,
    collapsed: false,
    dockOpen: false,
    listMode: false,
    playable: [],
    idx: 0,
    currentId: null,
    hls: null,
    snapTimer: null,
    nearPts: null,
    lastEvalAlt: null,
  };

  // ───────────────────────── data ─────────────────────────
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

  async function loadGlobalLive() {
    if (state.live.length) return state.live;
    const apiUrl = ctx.api('cameras?limit=500');
    if (apiUrl) {
      try {
        const j = await fetchJson(apiUrl, 15000);
        if (j?.cameras?.length) {
          state.live = j.cameras.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lon));
          return state.live;
        }
      } catch { /* fall through */ }
    }
    try {
      const mod = await import('./streams.js');
      state.live = [...(mod.VERIFIED_HLS_CAMERAS || []), ...(mod.VERIFIED_AUSTIN_SEED || [])];
    } catch { /* ignore */ }
    return state.live;
  }

  async function directOsm(lat, lon, radiusKm) {
    const rM = Math.round(radiusKm * 1000);
    const q = '[out:json][timeout:10];(node["man_made"="surveillance"](around:' + rM + ',' + lat.toFixed(5) + ',' + lon.toFixed(5) + ');way["man_made"="surveillance"](around:' + rM + ',' + lat.toFixed(5) + ',' + lon.toFixed(5) + '););out center tags;';
    for (const ep of OSM_ENDPOINTS) {
      try {
        const j = await fetchJson(ep, 12000, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(q),
        });
        return (j.elements || []).map((el) => {
          const tags = el.tags || {};
          return {
            id: 'osm-' + el.type + '-' + el.id,
            name: tags.name || (tags['surveillance:type'] === 'camera' ? 'Kamera' : 'Gözetleme kamerası'),
            lat: el.lat ?? el.center?.lat,
            lon: el.lon ?? el.center?.lon,
            kind: 'osm',
            surveillance: tags.surveillance || '',
            source: 'OpenStreetMap · man_made=surveillance',
            sourceUrl: 'https://www.openstreetmap.org/' + el.type + '/' + el.id,
          };
        }).filter((n) => Number.isFinite(n.lat) && Number.isFinite(n.lon));
      } catch { /* next mirror */ }
    }
    return null;
  }

  async function directIbb(lat, lon) {
    if (haversineKm(lat, lon, 41.01, 28.98) > 90) return [];
    try {
      const rows = await fetchJson('https://tkmservices.ibb.gov.tr/web/api/IntensityMap/v1/Camera', 12000);
      return (Array.isArray(rows) ? rows : []).map((r) => ({
        id: 'ibb-' + r.ID,
        name: String(r.Name || '').trim(),
        city: 'İstanbul',
        country: 'Türkiye',
        lat: Number(r.YCoord),
        lon: Number(r.XCoord),
        stream: r.VideoURL_SSL || r.VideoURL || '',
        image: Array.isArray(r.Images) ? r.Images[0] : '',
        kind: 'ibb',
        source: 'İBB Ulaşım Yönetim Merkezi · Trafik Kameraları',
        sourceUrl: 'https://uym.ibb.gov.tr/yharita6/',
      })).filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lon) && c.lat && c.lon);
    } catch {
      return [];
    }
  }

  async function loadNearby(lat, lon, radiusKm = FETCH_RADIUS_KM) {
    state.loading = true;
    setButtonsBusy(true);
    try {
      const apiUrl = ctx.api('cameras?lat=' + lat.toFixed(5) + '&lon=' + lon.toFixed(5) + '&radius=' + radiusKm);
      let done = false;
      if (apiUrl) {
        try {
          const j = await fetchJson(apiUrl, 25000);
          if (j?.mode === 'nearby') {
            const globalLive = await loadGlobalLive();
            const extra = (j.nearestLive || []).concat(j.cameras || []).filter((c) => !globalLive.some((g) => g.id === c.id));
            state.live = globalLive.concat(extra).map(stripDist);
            // Caltrans snapshot cameras returned only in nearby mode
            state.ibb = (j.ibbCameras || []).map(stripDist);
            state.osm = (j.osmCameras || []).map(stripDist);
            state.ibbVideoReachable = j.sources?.ibb?.videoHostReachable ?? null;
            // Server returned no İBB cameras (e.g. bridge stale + İBB unreachable from server): try browser-direct İBB (CORS *).
            if (!state.ibb.length && haversineKm(lat, lon, 41.01, 28.98) <= 90) {
              const direct = await directIbb(lat, lon);
              if (direct.length) state.ibb = direct;
            }
            if (!j.sources?.osm?.ok && !state.osm.length) {
              const d = await directOsm(lat, lon, radiusKm);
              if (d) state.osm = d;
            }
            done = true;
          }
        } catch (err) {
          console.warn('[vision:nearby] /api nearby failed, using direct sources:', err.message);
        }
      }
      if (!done) {
        await loadGlobalLive();
        const [osm, ibb] = await Promise.all([directOsm(lat, lon, radiusKm), directIbb(lat, lon)]);
        state.osm = osm || [];
        state.ibb = ibb;
      }
      state.center = { lat, lon };
      renderNearbyPoints();
    } finally {
      state.loading = false;
      setButtonsBusy(false);
    }
  }

  function stripDist(c) {
    const { distanceKm, ...rest } = c;
    return rest;
  }

  // ───────────────────────── map graphics ─────────────────────────
  function ensureNearPts() {
    if (!state.nearPts) state.nearPts = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    return state.nearPts;
  }

  function renderNearbyPoints() {
    const pts = ensureNearPts();
    pts.removeAll();
    const osmCol = Cesium.Color.fromCssColorString('#00e5ff');
    const ibbCol = Cesium.Color.fromCssColorString('#ffb740');
    for (const n of state.osm) {
      pts.add({
        position: Cesium.Cartesian3.fromDegrees(n.lon, n.lat, 30),
        pixelSize: 6,
        color: osmCol.withAlpha(0.9),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 1,
        id: { kind: 'nearby-osm', key: n.id },
        disableDepthTestDistance: 2.5e5,
      });
    }
    for (const c of state.ibb) {
      pts.add({
        position: Cesium.Cartesian3.fromDegrees(c.lon, c.lat, 35),
        pixelSize: 8,
        color: ibbCol,
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 1,
        id: { kind: 'nearby-ibb', key: c.id },
        disableDepthTestDistance: 2.5e5,
      });
    }
    requestRender();
  }

  function showUserMarker(lat, lon, accuracy) {
    if (state.userMarker) viewer.entities.remove(state.userMarker);
    if (state.userPulse) viewer.entities.remove(state.userPulse);
    const pos = Cesium.Cartesian3.fromDegrees(lon, lat);
    const blue = Cesium.Color.fromCssColorString('#2f8cff');
    state.userMarker = viewer.entities.add({
      position: pos,
      point: {
        pixelSize: 14,
        color: blue,
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 3,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
        height: 0,
      },
    });
    const start = Date.now();
    const period = 1800;
    const phase = () => ((Date.now() - start) % period) / period;
    // Pulsing halo drawn as a point (screen-space) — avoids ground-ellipse axis constraints entirely.
    state.userPulse = viewer.entities.add({
      position: pos,
      point: {
        pixelSize: new Cesium.CallbackProperty(() => 16 + phase() * 34, false),
        color: new Cesium.CallbackProperty(() => blue.withAlpha(0.5 * (1 - phase())), false),
        outlineColor: new Cesium.CallbackProperty(() => blue.withAlpha(0.9 * (1 - phase())), false),
        outlineWidth: 2,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });
    // keep the pulse animating even in requestRenderMode
    if (!state.pulseTimer) {
      state.pulseTimer = setInterval(() => { if (state.userPulse) requestRender(); }, 90);
    }
    requestRender();
  }

  function flyToLocation(lat, lon, alt) {
    const mode = scene.mode;
    if (mode === Cesium.SceneMode.SCENE3D) {
      viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(lon, lat, alt), duration: 2.4 });
    } else {
      // 2D / Columbus: size the view rectangle so the resulting altitude is ~alt
      const dLat = alt / 111320;
      const dLon = dLat / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
      viewer.camera.flyTo({
        destination: Cesium.Rectangle.fromDegrees(lon - dLon, lat - dLat, lon + dLon, lat + dLat),
        duration: 2.4,
      });
    }
  }

  // ───────────────────────── geolocation ─────────────────────────
  function requestLocation() {
    if (!navigator.geolocation) {
      toast('Bu tarayıcı konum servisini desteklemiyor.');
      return;
    }
    setButtonsBusy(true);
    toast('Konum izni bekleniyor…');
    navigator.geolocation.getCurrentPosition(
      (p) => onLocation(p.coords.latitude, p.coords.longitude, p.coords.accuracy),
      (err) => {
        setButtonsBusy(false);
        const msg = err.code === 1 ? 'Konum izni verilmedi. Tarayıcı ayarlarından konum iznini açabilirsiniz.'
          : err.code === 3 ? 'Konum zaman aşımına uğradı, tekrar deneyin.' : 'Konum alınamadı.';
        toast(msg);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  }

  async function onLocation(lat, lon, accuracy) {
    if (window.innerWidth < 760) document.getElementById('panel')?.classList.add('closed');
    state.user = { lat, lon, accuracy };
    state.autoOpen = true;
    state.manualClosed = false;
    showUserMarker(lat, lon, accuracy);
    document.querySelectorAll('.nc-top-btn,.nc-panel-btn').forEach((b) => b.classList.add('on'));
    try { ctx.registry?.enable?.('vision-cameras'); } catch { /* ignore */ }
    flyToLocation(lat, lon, 10000);
    toast('Konum alındı · çevrenizdeki açık kaynak kameralar yükleniyor…');
    await loadNearby(lat, lon, FETCH_RADIUS_KM);
    const live = nearbyLive(lat, lon, FETCH_RADIUS_KM).length;
    toast('Yakınınızda (' + FETCH_RADIUS_KM + ' km): ' + live + ' canlı yayın · ' + state.ibb.length + ' İBB trafik kamerası · ' + state.osm.length + ' OSM kamera');
    setTimeout(() => evaluate(true), 400);
  }

  // ───────────────────────── view helpers ─────────────────────────
  function viewCenter() {
    const c = ctx.cameraCenter ? ctx.cameraCenter() : null;
    if (c && Number.isFinite(c.lat) && Number.isFinite(c.lon)) return c;
    const p = viewer.camera.positionCartographic;
    return { lat: Cesium.Math.toDegrees(p.latitude), lon: Cesium.Math.toDegrees(p.longitude), alt: p.height };
  }

  function viewAltitude() {
    const c = viewer.camera;
    if (scene.mode === Cesium.SceneMode.SCENE2D) {
      try {
        const rect = c.computeViewRectangle(scene.globe.ellipsoid);
        if (rect) {
          const h = Cesium.Math.toDegrees(rect.north - rect.south) * 111320;
          if (Number.isFinite(h) && h > 0) return h * 0.9;
        }
      } catch { /* ignore */ }
    }
    const h = c.positionCartographic?.height;
    return Number.isFinite(h) ? h : 14e6;
  }

  function nearbyLive(lat, lon, radiusKm) {
    return state.live
      .map((c) => ({ c, d: haversineKm(lat, lon, c.lat, c.lon) }))
      .filter((x) => x.d <= radiusKm)
      .sort((a, b) => a.d - b.d);
  }

  function nearestOf(list, lat, lon, radiusKm, max) {
    return list
      .map((c) => ({ c, d: haversineKm(lat, lon, c.lat, c.lon) }))
      .filter((x) => radiusKm == null || x.d <= radiusKm)
      .sort((a, b) => a.d - b.d)
      .slice(0, max || 50);
  }

  // ───────────────────────── dock UI ─────────────────────────
  let dock = null;
  function ensureDock() {
    if (dock) return dock;
    dock = document.createElement('div');
    dock.id = 'nc-dock';
    dock.hidden = true;
    dock.setAttribute('role', 'dialog');
    dock.setAttribute('aria-label', 'Canlı CCTV Otomatik İzleme');
    dock.innerHTML =
      '<div class="nc-head">' +
      '<span class="nc-title">◉ CANLI CCTV · OTOMATİK İZLEME</span>' +
      '<button type="button" class="nc-hbtn nc-auto" title="Yaklaştırınca otomatik aç">OTO</button>' +
      '<button type="button" class="nc-hbtn nc-listbtn" title="Yakındaki kamera listesi">☰</button>' +
      '<button type="button" class="nc-hbtn nc-pin" title="Sabitle (uzaklaşınca kapanmasın)">📌</button>' +
      '<button type="button" class="nc-hbtn nc-close" title="Kapat">×</button>' +
      '</div>' +
      '<div class="nc-media"><video class="nc-video" playsinline muted autoplay controls></video><img class="nc-img" alt="Canlı kamera görüntüsü" referrerpolicy="no-referrer" hidden /><div class="nc-msg" hidden></div></div>' +
      '<div class="nc-meta"><div class="nc-name">—</div><div class="nc-badges"></div><div class="nc-src"></div></div>' +
      '<div class="nc-nav"><button type="button" class="nc-prev">‹ Önceki</button><span class="nc-idx">0 / 0</span><button type="button" class="nc-next">Sonraki ›</button></div>' +
      '<div class="nc-list" hidden></div>' +
      '<div class="nc-note" hidden></div>';
    document.body.appendChild(dock);
    dock.querySelector('.nc-close').onclick = () => { state.manualClosed = true; state.pinned = false; closeDock(); };
    dock.querySelector('.nc-pin').onclick = (e) => {
      state.pinned = !state.pinned;
      e.currentTarget.classList.toggle('on', state.pinned);
      toast(state.pinned ? 'CCTV paneli sabitlendi' : 'CCTV paneli sabitlemesi kaldırıldı');
    };
    dock.querySelector('.nc-auto').onclick = () => setAutoOpen(!state.autoOpen);
    dock.querySelector('.nc-listbtn').onclick = () => { state.listMode = !state.listMode; renderList(); };
    dock.querySelector('.nc-prev').onclick = () => step(-1);
    dock.querySelector('.nc-next').onclick = () => step(1);
    return dock;
  }

  function setAutoOpen(on) {
    state.autoOpen = on;
    if (on) state.manualClosed = false;
    syncAutoUi();
    toast(on ? 'Yaklaştırınca otomatik aç: AÇIK' : 'Yaklaştırınca otomatik aç: KAPALI');
    if (on) evaluate(true);
  }

  function syncAutoUi() {
    document.querySelectorAll('.nc-auto, .nc-panel-auto input').forEach((el) => {
      if (el.tagName === 'INPUT') el.checked = state.autoOpen;
      else el.classList.toggle('auto-on', state.autoOpen);
    });
  }

  function stopPlayback() {
    if (state.hls) {
      try { state.hls.destroy(); } catch { /* ignore */ }
      state.hls = null;
    }
    if (state.snapTimer) {
      clearInterval(state.snapTimer);
      state.snapTimer = null;
    }
    if (dock) {
      const v = dock.querySelector('.nc-video');
      try { v.pause(); } catch { /* ignore */ }
      v.removeAttribute('src');
      try { v.load(); } catch { /* ignore */ }
    }
  }

  function closeDock() {
    if (!dock) return;
    stopPlayback();
    dock.hidden = true;
    state.dockOpen = false;
    state.autoOpened = false;
    state.currentId = null;
  }

  function setMsg(text) {
    const m = dock.querySelector('.nc-msg');
    if (!text) { m.hidden = true; return; }
    m.textContent = text;
    m.hidden = false;
  }

  const bust = (u) => u + (u.includes('?') ? '&' : '?') + 't=' + Math.floor(Date.now() / 15000);

  async function playHls(url) {
    const v = dock.querySelector('.nc-video');
    v.hidden = false;
    dock.querySelector('.nc-img').hidden = true;
    setMsg('HLS akışı bağlanıyor…');
    let Hls = null;
    try { ({ default: Hls } = await import('hls.js')); } catch { /* ignore */ }
    if (Hls?.isSupported()) {
      const hls = new Hls({ lowLatencyMode: true, maxBufferLength: 18, enableWorker: true, manifestLoadingTimeOut: 8000 });
      state.hls = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, () => { setMsg(null); v.play().catch(() => {}); });
      hls.on(Hls.Events.ERROR, (_, d) => {
        if (d.fatal) {
          setMsg('Akış şu an alınamıyor (kaynak geçici kapalı veya bu ağdan erişilemiyor olabilir).');
          try { hls.destroy(); } catch { /* ignore */ }
          if (state.hls === hls) state.hls = null;
        }
      });
      hls.loadSource(url);
      hls.attachMedia(v);
    } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
      v.src = url;
      v.play().catch(() => {});
      setMsg(null);
      v.onerror = () => setMsg('Akış şu an alınamıyor.');
    } else {
      setMsg('Bu tarayıcı HLS oynatmayı desteklemiyor.');
    }
  }

  function playSnapshot(url, opts = {}) {
    const img = dock.querySelector('.nc-img');
    const v = dock.querySelector('.nc-video');
    v.hidden = true;
    img.hidden = false;
    setMsg(null);
    const check = async () => {
      if (opts.ibbPlaceholder) {
        try {
          const r = await fetch(bust(url), { cache: 'no-store' });
          const b = await r.blob();
          if (b.size === IBB_PLACEHOLDER_BYTES || b.type === 'image/png') {
            img.hidden = true;
            setMsg('İBB bu kamera için şu an görüntü yayınlamıyor (kaynakta "görüntü yok" yer tutucusu dönüyor).');
            return;
          }
          img.src = URL.createObjectURL(b);
          return;
        } catch { /* fall back to direct img */ }
      }
      img.src = bust(url);
    };
    img.onerror = () => { img.hidden = true; setMsg('Kamera görüntüsü şu an alınamıyor.'); };
    img.onload = () => { if (!img.hidden) setMsg(null); };
    check();
    state.snapTimer = setInterval(() => { if (!dock.hidden) check(); else stopPlayback(); }, 15000);
  }

  function badgeHtml(c) {
    if (c.kind === 'osm') return '<span class="nc-badge osm">OSM KAMERA</span>';
    if (c.kind === 'ibb') return '<span class="nc-badge ibb">İBB KAMERA · RESMİ TRAFİK KAMERASI</span>';
    return '<span class="nc-badge live">CANLI YAYIN · ' + (c.kind === 'hls' ? 'HLS' : 'JPEG 15 sn') + '</span>';
  }

  function showItem(item, ref) {
    const d = ensureDock();
    stopPlayback();
    const c = item.c;
    state.currentId = c.id;
    d.hidden = false;
    d.classList.remove('nolive');
    state.dockOpen = true;
    d.classList.remove('collapsed');
    d.querySelector('.nc-name').textContent = c.name || 'Kamera';
    const dist = haversineKm(ref.lat, ref.lon, c.lat, c.lon);
    const userD = state.user ? haversineKm(state.user.lat, state.user.lon, c.lat, c.lon) : null;
    d.querySelector('.nc-badges').innerHTML = badgeHtml(c)
      + '<span class="nc-badge dist">' + fmtDist(dist) + ' (görüş merkezi)</span>'
      + (userD != null ? '<span class="nc-badge dist">📍 ' + fmtDist(userD) + '</span>' : '');
    d.querySelector('.nc-src').innerHTML = 'Kaynak: ' + (c.sourceUrl
      ? '<a target="_blank" rel="noopener" href="' + escapeHtml(c.sourceUrl) + '">' + escapeHtml(c.source || '') + '</a>'
      : escapeHtml(c.source || ''));
    const n = state.playable.length;
    const i = state.playable.findIndex((x) => x.c.id === c.id);
    d.querySelector('.nc-idx').textContent = i >= 0 ? (i + 1) + ' / ' + n : '— / ' + n;
    d.querySelector('.nc-pin').classList.toggle('on', state.pinned);
    syncAutoUi();

    const note = d.querySelector('.nc-note');
    note.hidden = true;
    if (c.kind === 'hls' && c.stream) {
      playHls(c.stream);
    } else if (c.kind === 'snapshot' && c.image) {
      playSnapshot(c.image);
    } else if (c.kind === 'ibb') {
      // Try official HLS first in the user's own browser (may work from Türkiye even if the server cannot reach it),
      // then the official snapshot handler.
      if (c.stream) {
        playHls(c.stream);
        // If HLS fails, video error handler shows message; also offer snapshot fallback after a delay.
        const startedFor = c.id;
        setTimeout(() => {
          if (state.currentId !== startedFor || !dock || dock.hidden) return;
          const msg = dock.querySelector('.nc-msg');
          if (!msg.hidden && c.image) {
            stopPlayback();
            playSnapshot(c.image, { ibbPlaceholder: true });
          }
        }, 9000);
      } else if (c.image) {
        playSnapshot(c.image, { ibbPlaceholder: true });
      }
      note.hidden = false;
      note.innerHTML = 'İBB trafik kamerası. Canlı HLS sunucusu (hls.ibb.gov.tr) bazı ağlardan erişilemeyebilir; resmi harita: <a target="_blank" rel="noopener" href="https://uym.ibb.gov.tr/yharita6/">uym.ibb.gov.tr</a>';
    } else {
      dock.querySelector('.nc-video').hidden = true;
      dock.querySelector('.nc-img').hidden = true;
      setMsg('OSM kamera konumu · bu nokta için açık video yayını yok.');
    }
    if (state.listMode) renderList();
  }

  function step(dir) {
    if (!state.playable.length) return;
    let i = state.playable.findIndex((x) => x.c.id === state.currentId);
    if (i < 0) i = 0; else i = (i + dir + state.playable.length) % state.playable.length;
    state.idx = i;
    showItem(state.playable[i], state.refPoint || viewCenter());
  }

  function renderList() {
    const d = ensureDock();
    const box = d.querySelector('.nc-list');
    if (!state.listMode) { box.hidden = true; return; }
    const ref = state.refPoint || viewCenter();
    const rows = [];
    for (const x of state.playable) rows.push({ ...x, group: 'live' });
    for (const x of nearestOf(state.ibb, ref.lat, ref.lon, null, 15)) rows.push({ ...x, group: 'ibb' });
    for (const x of nearestOf(state.osm, ref.lat, ref.lon, null, 25)) rows.push({ ...x, group: 'osm' });
    box.innerHTML = rows.length ? '' : '<div class="nc-note">Yakında kamera bulunamadı.</div>';
    for (const x of rows) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nc-li' + (x.c.id === state.currentId ? ' on' : '');
      const tag = x.group === 'osm' ? '<span class="nc-badge osm">OSM</span>' : x.group === 'ibb' ? '<span class="nc-badge ibb">İBB</span>' : '<span class="nc-badge live">CANLI</span>';
      b.innerHTML = tag + '<span class="n"></span><span class="d">' + fmtDist(x.d) + '</span>';
      b.querySelector('.n').textContent = x.c.name || 'Kamera';
      b.onclick = () => {
        if (x.group === 'osm') {
          flyToLocation(x.c.lat, x.c.lon, 1500);
          ctx.selection?.select?.('nearby-osm', x.c.id, false);
        } else {
          showItem(x, ref);
        }
      };
      box.appendChild(b);
    }
    box.hidden = false;
  }

  function showNoLiveDock(ref, alt) {
    const d = ensureDock();
    stopPlayback();
    d.hidden = false;
    d.classList.add('nolive');
    state.dockOpen = true;
    d.querySelector('.nc-video').hidden = true;
    d.querySelector('.nc-img').hidden = true;
    const ibbNear = nearestOf(state.ibb, ref.lat, ref.lon, 25, 100000);
    const osmNear = nearestOf(state.osm, ref.lat, ref.lon, 25, 100000);
    const nearestLive = nearestOf(state.live, ref.lat, ref.lon, null, 1)[0];
    d.querySelector('.nc-name').textContent = 'Bu görünümde canlı yayın kamerası yok';
    d.querySelector('.nc-badges').innerHTML =
      '<span class="nc-badge ibb">İBB ' + ibbNear.length + '</span>' +
      '<span class="nc-badge osm">OSM KAMERA ' + osmNear.length + '</span>' +
      '<span class="nc-badge">irtifa ' + Math.round(alt / 1000) + ' km</span>';
    d.querySelector('.nc-src').textContent = 'Yakındaki açık kaynak kamera konumları aşağıda listelenir.';
    d.querySelector('.nc-idx').textContent = '0 / 0';
    setMsg(ibbNear.length || osmNear.length
      ? 'Yakında ' + ibbNear.length + ' İBB + ' + osmNear.length + ' OSM kamera konumu var.'
      : 'Yakında açık kaynak kamera bulunamadı.');
    const note = d.querySelector('.nc-note');
    note.hidden = false;
    note.innerHTML = '';
    if (ibbNear.length) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nc-panel-btn';
      b.textContent = '▶ En yakın İBB kamerasını dene: ' + ibbNear[0].c.name + ' (' + fmtDist(ibbNear[0].d) + ')';
      b.onclick = () => { state.playable = ibbNear; showItem(ibbNear[0], ref); };
      note.appendChild(b);
    }
    if (nearestLive) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nc-panel-btn';
      b.textContent = '✈ En yakın canlı yayına uç: ' + nearestLive.c.name + ' (' + fmtDist(nearestLive.d) + ')';
      b.onclick = () => { state.manualClosed = false; flyToLocation(nearestLive.c.lat, nearestLive.c.lon, 6000); };
      note.appendChild(b);
    }
    state.playable = [];
    state.currentId = null;
    state.listMode = true;
    // list uses ibb/osm around ref
    const box = d.querySelector('.nc-list');
    box.innerHTML = '';
    for (const x of ibbNear.concat(osmNear).sort((a, b) => a.d - b.d).slice(0, 30)) {
      const isOsm = x.c.kind === 'osm';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nc-li';
      b.innerHTML = (isOsm ? '<span class="nc-badge osm">OSM KAMERA</span>' : '<span class="nc-badge ibb">İBB KAMERA</span>') + '<span class="n"></span><span class="d">' + fmtDist(x.d) + '</span>';
      b.querySelector('.n').textContent = x.c.name || 'Kamera';
      b.onclick = () => {
        if (isOsm) flyToLocation(x.c.lat, x.c.lon, 1500);
        else { state.playable = ibbNear; showItem(x, ref); }
      };
      box.appendChild(b);
    }
    box.hidden = false;
    syncAutoUi();
  }

  // ───────────────────────── zoom evaluation ─────────────────────────
  let evalTimer = null;
  function scheduleEval() {
    clearTimeout(evalTimer);
    evalTimer = setTimeout(() => evaluate(false), 350);
  }

  async function evaluate(force) {
    if (scene.mode === Cesium.SceneMode.MORPHING) { setTimeout(() => evaluate(force), 800); return; }
    const alt = viewAltitude();
    const ref = viewCenter();
    state.refPoint = { lat: ref.lat, lon: ref.lon };

    if (alt > CLOSE_ALT_M) {
      if (state.dockOpen && state.autoOpened && !state.pinned) closeDock();
      return;
    }
    if (alt > OPEN_ALT_M && !force) return; // hysteresis band 15–30 km: keep current state
    if (alt > OPEN_ALT_M) return;
    if (!state.autoOpen) return;
    if (state.manualClosed && !force) return;

    await loadGlobalLive();
    // refresh nearby OSM/İBB when the view moved far from last query centre
    const camLayerOn = !!ctx.registry?.get?.('vision-cameras')?.enabled;
    if (!state.user && !camLayerOn && !state.center) return; // auto-open is armed by location or camera layer
    if (!state.loading && (!state.center || haversineKm(state.center.lat, state.center.lon, ref.lat, ref.lon) > REFETCH_KM)) {
      loadNearby(ref.lat, ref.lon, FETCH_RADIUS_KM).then(() => { if (state.dockOpen && !state.pinned) evaluate(false); }).catch(() => {});
    }

    let near = nearbyLive(ref.lat, ref.lon, VIEW_RADIUS_KM);
    if (!near.length && state.user) {
      const du = haversineKm(ref.lat, ref.lon, state.user.lat, state.user.lon);
      if (du < 30) near = nearbyLive(state.user.lat, state.user.lon, VIEW_RADIUS_KM);
    }
    if (near.length) {
      state.playable = near.slice(0, 12);
      const keep = state.pinned && state.currentId ? state.playable.find((x) => x.c.id === state.currentId) : null;
      const target = keep || state.playable[0];
      if (state.dockOpen && state.currentId === target.c.id && !state.listMode) return;
      state.autoOpened = !state.pinned || state.autoOpened;
      if (!state.pinned) state.listMode = false;
      showItem(target, state.refPoint);
      if (!state.pinned) state.autoOpened = true;
    } else {
      const ibbNear = nearestOf(state.ibb, ref.lat, ref.lon, VIEW_RADIUS_KM, 1);
      const osmNear = nearestOf(state.osm, ref.lat, ref.lon, VIEW_RADIUS_KM, 1);
      if (!ibbNear.length && !osmNear.length && !state.user) return;
      if (state.dockOpen && state.pinned) return;
      if (state.dockOpen && state.currentId && state.currentId.startsWith('ibb-')) return;
      showNoLiveDock(state.refPoint, alt);
      state.autoOpened = true;
    }
  }

  // ───────────────────────── buttons ─────────────────────────
  function setButtonsBusy(b) {
    document.querySelectorAll('.nc-top-btn,.nc-panel-btn').forEach((el) => el.classList.toggle('busy', b));
  }

  function installButtons() {
    const top = document.getElementById('topbar');
    if (top && !top.querySelector('.nc-top-btn')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nc-top-btn';
      b.title = 'Konum izni ver → çevrenizdeki açık kaynak kameralar, yaklaştırınca otomatik açılır';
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
        + '<label class="nc-panel-auto"><input type="checkbox" checked /> Yaklaştırınca otomatik aç (&lt; 15 km)</label>'
        + '<div class="sub"><span><i style="color:#00ffaa">●</i> CANLI YAYIN · <i style="color:#ffb740">●</i> İBB KAMERA · <i style="color:#00e5ff">●</i> OSM KAMERA</span></div>';
      wrap.querySelector('.nc-panel-btn').onclick = requestLocation;
      wrap.querySelector('input').onchange = (e) => setAutoOpen(e.target.checked);
      if (row) row.appendChild(wrap); else host.appendChild(wrap);
    }
  }

  // ───────────────────────── picking OSM / İBB points ─────────────────────────
  function registerPickHandlers() {
    const reg = ctx.registry;
    if (!reg || reg.__nearbyPick) return;
    reg.__nearbyPick = true;
    reg.registerLayer({
      id: 'vision-nearby-cctv',
      name: 'Yakın CCTV (Konumum)',
      category: 'camera',
      defaultOn: true,
      pick(kind, key) {
        if (kind === 'nearby-osm') {
          const n = state.osm.find((x) => x.id === key);
          if (!n) return null;
          return {
            kind: 'OSM KAMERA · OPENSTREETMAP',
            title: n.name,
            sourceBadge: 'OpenStreetMap',
            position: Cesium.Cartesian3.fromDegrees(n.lon, n.lat, 30),
            range: 1200,
            rows: [
              ['Tür', 'Haritalanmış gözetleme kamerası konumu (açık video yayını yok)'],
              ['Gözetleme', escapeHtml(n.surveillance || '—')],
              ['Koordinat', n.lat.toFixed(5) + ', ' + n.lon.toFixed(5)],
              ['Kaynak', '<a target="_blank" rel="noopener" href="' + escapeHtml(n.sourceUrl) + '">OpenStreetMap</a> · ODbL'],
            ],
          };
        }
        if (kind === 'nearby-ibb') {
          const c = state.ibb.find((x) => x.id === key);
          if (!c) return null;
          setTimeout(() => {
            state.manualClosed = false;
            state.playable = nearestOf(state.ibb, c.lat, c.lon, 25, 20);
            showItem({ c, d: 0 }, { lat: c.lat, lon: c.lon });
          }, 0);
          return {
            kind: 'İBB KAMERA · RESMİ TRAFİK KAMERASI',
            title: c.name,
            sourceBadge: 'İBB UYM',
            position: Cesium.Cartesian3.fromDegrees(c.lon, c.lat, 35),
            range: 1500,
            rows: [
              ['Koordinat', c.lat.toFixed(5) + ', ' + c.lon.toFixed(5)],
              ['Kaynak', '<a target="_blank" rel="noopener" href="https://uym.ibb.gov.tr/yharita6/">İBB Ulaşım Yönetim Merkezi</a>'],
            ],
          };
        }
        return null;
      },
    });
  }

  // hide the helper layer row (it exists only for picking)
  function hideHelperRow() {
    const wraps = [...document.querySelectorAll('#panel .reg-layer-wrap')];
    const w = wraps.find((x) => /Yakın CCTV \(Konumum\)/.test(x.textContent || ''));
    if (w) w.style.display = 'none';
  }

  registerPickHandlers();
  installButtons();
  setTimeout(() => { installButtons(); hideHelperRow(); }, 1500);
  ctx.on?.('layer:registered', () => { installButtons(); hideHelperRow(); });

  viewer.camera.moveEnd.addEventListener(scheduleEval);
  let changedTimer = null;
  viewer.camera.changed.addEventListener(() => {
    clearTimeout(changedTimer);
    changedTimer = setTimeout(() => evaluate(false), 700);
  });
  viewer.camera.percentageChanged = Math.min(viewer.camera.percentageChanged || 0.5, 0.1);
  scene.morphComplete?.addEventListener?.(() => { setTimeout(() => evaluate(false), 300); setTimeout(() => evaluate(false), 1500); });

  // camera layer activation arms auto-open
  ctx.on?.('layer:toggle', (e) => {
    const id = e?.id || e;
    if (id === 'vision-cameras' && e?.enabled !== false) scheduleEval();
  });

  return { requestLocation, evaluate, state };
}
