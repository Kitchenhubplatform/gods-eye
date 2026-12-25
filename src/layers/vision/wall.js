// Vision Sprint 2 · 2×2 / 3×3 Canlı Kamera Duvarı (Kontrol Odası Modu)
// Scoped CSS injected via <style id="vision-wall-styles"> — zero edits to index.html or style.css.
// Public cameras only — no face recognition, no license plate reading, no person tracking.
import { VERIFIED_HLS_CAMERAS, VERIFIED_AUSTIN_SEED } from './streams.js';

const STYLE_ID = 'vision-wall-styles';
const SNAP_REFRESH_MS = 15000;

const WALL_CSS = `
#vision-wall-overlay {
  position: fixed;
  inset: 0;
  z-index: 9500;
  background: rgba(5, 9, 15, 0.92);
  backdrop-filter: blur(10px);
  display: flex;
  flex-direction: column;
  color: #e6f2ff;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
#vision-wall-overlay[hidden] { display: none !important; }
.vw-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 14px;
  background: linear-gradient(180deg, rgba(12, 22, 36, 0.98), rgba(8, 15, 25, 0.96));
  border-bottom: 1px solid rgba(0, 255, 170, 0.28);
}
.vw-title-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
}
.vw-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #00ffaa;
  box-shadow: 0 0 10px #00ffaa;
}
.vw-title {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #00ffaa;
}
.vw-meta {
  font-size: 11px;
  color: #88a8c8;
}
.vw-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.vw-seg {
  display: inline-flex;
  background: rgba(0, 0, 0, 0.45);
  border: 1px solid rgba(0, 229, 255, 0.25);
  border-radius: 6px;
  overflow: hidden;
}
.vw-btn {
  background: rgba(16, 30, 48, 0.85);
  color: #cfe6ff;
  border: 1px solid rgba(0, 229, 255, 0.25);
  border-radius: 6px;
  padding: 5px 10px;
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
  white-space: nowrap;
}
.vw-seg .vw-btn {
  border: none;
  border-radius: 0;
  background: transparent;
}
.vw-btn:hover {
  background: rgba(0, 255, 170, 0.14);
  border-color: rgba(0, 255, 170, 0.55);
  color: #fff;
}
.vw-btn.active {
  background: rgba(0, 255, 170, 0.22);
  color: #00ffaa;
  border-color: #00ffaa;
  font-weight: 700;
}
.vw-btn.health-busy {
  opacity: 0.7;
  cursor: wait;
}
.vw-btn.close-btn {
  background: rgba(255, 65, 95, 0.16);
  border-color: rgba(255, 65, 95, 0.45);
  color: #ff8aa0;
  font-weight: 700;
}
.vw-btn.close-btn:hover {
  background: rgba(255, 65, 95, 0.35);
  color: #fff;
}
.vw-status-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 14px;
  font-size: 11px;
  color: #8fb3d4;
  background: rgba(7, 13, 22, 0.9);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}
.vw-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  gap: 8px;
  padding: 10px 14px 14px;
  overflow-y: auto;
}
.vw-grid.grid-2x2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: minmax(220px, 1fr);
}
.vw-grid.grid-3x3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-auto-rows: minmax(175px, 1fr);
}
.vw-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  background: #060b12;
  border: 1px solid rgba(0, 229, 255, 0.22);
  border-radius: 8px;
  overflow: hidden;
  min-height: 170px;
}
.vw-tile.broken {
  border-color: rgba(255, 85, 110, 0.65);
}
.vw-tile-media {
  position: relative;
  flex: 1;
  min-height: 0;
  background: #020508;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.vw-tile-media video,
.vw-tile-media img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  background: #000;
}
.vw-tile-top {
  position: absolute;
  top: 6px;
  left: 6px;
  right: 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  pointer-events: none;
  z-index: 2;
}
.vw-badge {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(4, 10, 18, 0.82);
  border: 1px solid rgba(0, 255, 170, 0.45);
  color: #00ffaa;
}
.vw-badge.snap {
  border-color: rgba(0, 229, 255, 0.45);
  color: #00e5ff;
}
.vw-badge.ibb {
  border-color: rgba(255, 183, 64, 0.55);
  color: #ffb740;
}
.vw-badge.err {
  border-color: rgba(255, 85, 110, 0.7);
  color: #ff7a90;
}
.vw-slot-num {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(4, 10, 18, 0.75);
  color: #9bb8d6;
}
.vw-tile-err {
  position: absolute;
  inset: 0;
  z-index: 3;
  background: rgba(8, 12, 20, 0.88);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px;
  text-align: center;
  font-size: 11px;
  color: #ffb3c0;
}
.vw-tile-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  background: rgba(10, 18, 30, 0.96);
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}
.vw-tile-info {
  min-width: 0;
  flex: 1;
}
.vw-tile-name {
  font-size: 11px;
  font-weight: 700;
  color: #eaf5ff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vw-tile-sub {
  font-size: 10px;
  color: #7ea0c2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vw-tile-acts {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.vw-icon-btn {
  background: rgba(255, 255, 255, 0.06);
  color: #c8e0f8;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 4px;
  padding: 3px 6px;
  font-size: 11px;
  cursor: pointer;
}
.vw-icon-btn:hover {
  background: rgba(0, 255, 170, 0.18);
  border-color: rgba(0, 255, 170, 0.5);
  color: #fff;
}
.vw-top-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: rgba(0, 255, 170, 0.12);
  color: #00ffaa;
  border: 1px solid rgba(0, 255, 170, 0.4);
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  margin-right: 6px;
  white-space: nowrap;
}
.vw-top-btn:hover {
  background: rgba(0, 255, 170, 0.24);
  color: #fff;
}
.vw-panel-btn {
  margin-top: 6px;
  width: 100%;
  background: rgba(0, 255, 170, 0.12);
  color: #00ffaa;
  border: 1px solid rgba(0, 255, 170, 0.38);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  text-align: center;
}
.vw-panel-btn:hover {
  background: rgba(0, 255, 170, 0.22);
  color: #fff;
}
@media (max-width: 960px) {
  .vw-grid.grid-3x3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .vw-top-btn .vw-long { display: none; }
}
@media (max-width: 620px) {
  .vw-grid.grid-2x2,
  .vw-grid.grid-3x3 { grid-template-columns: minmax(0, 1fr); }
  .vw-header { padding: 8px 10px; }
  .vw-grid { padding: 8px 10px; }
}
`;

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = WALL_CSS;
  document.head.appendChild(style);
}

export function initCameraWall(ctx, camerasApi) {
  const { Cesium, viewer, escapeHtml, toast } = ctx;
  injectStyles();

  const state = {
    open: false,
    grid: 4, // 4 (2x2) or 9 (3x3)
    preset: 'mixed', // 'istanbul' | 'global' | 'traffic' | 'mixed'
    slots: [], // array of camera objects (length up to 9)
    pinnedIds: new Set(),
    brokenIds: new Set(),
    pools: {
      all: [...VERIFIED_HLS_CAMERAS, ...VERIFIED_AUSTIN_SEED],
      ibb: [],
    },
    ibbLoaded: false,
    allLoaded: false,
    hlsInstances: new Map(), // slotIdx -> Hls instance
    snapTimers: new Map(), // slotIdx -> interval id
    healthBusy: false,
    lastHealthText: 'Otomatik kırık akış koruması aktif',
  };

  let overlay = null;
  let HlsCtor = null;

  async function ensureHls() {
    if (HlsCtor) return HlsCtor;
    try {
      ({ default: HlsCtor } = await import('hls.js'));
    } catch {
      HlsCtor = null;
    }
    return HlsCtor;
  }

  function bust(url) {
    return url + (url.includes('?') ? '&' : '?') + 't=' + Math.floor(Date.now() / SNAP_REFRESH_MS);
  }

  function cleanupSlot(idx) {
    const hls = state.hlsInstances.get(idx);
    if (hls) {
      try { hls.destroy(); } catch { /* ignore */ }
      state.hlsInstances.delete(idx);
    }
    const timer = state.snapTimers.get(idx);
    if (timer) {
      clearInterval(timer);
      state.snapTimers.delete(idx);
    }
  }

  function cleanupAllTiles() {
    for (const idx of [...state.hlsInstances.keys()]) cleanupSlot(idx);
    for (const idx of [...state.snapTimers.keys()]) cleanupSlot(idx);
    if (overlay) {
      overlay.querySelectorAll('video').forEach((v) => {
        try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* ignore */ }
      });
    }
  }

  async function ensureAllPool(healthCheck = false) {
    if (state.allLoaded && !healthCheck) {
      const fromLayer = camerasApi?.getCameras?.() || [];
      if (fromLayer.length > state.pools.all.length) state.pools.all = fromLayer;
      return state.pools.all;
    }
    const apiUrl = ctx.api(healthCheck ? 'cameras?limit=240&health=1' : 'cameras?limit=240');
    if (apiUrl) {
      try {
        const r = await fetch(apiUrl);
        if (r.ok) {
          const j = await r.json();
          if (Array.isArray(j?.cameras) && j.cameras.length) {
            state.pools.all = j.cameras;
            state.allLoaded = true;
            if (j.healthSummary) {
              const hs = j.healthSummary;
              state.lastHealthText = `Sağlık taraması: ${hs.healthy}/${hs.totalChecked} HLS canlı · ${hs.filteredBroken} kırık ayıklandı`;
              for (const b of hs.broken || []) state.brokenIds.add(b.id);
            }
            return state.pools.all;
          }
        }
      } catch { /* keep fallback pool */ }
    }
    const fromLayer = camerasApi?.getCameras?.() || [];
    if (fromLayer.length) state.pools.all = fromLayer;
    return state.pools.all;
  }

  async function ensureIbbPool() {
    if (state.ibbLoaded && state.pools.ibb.length) return state.pools.ibb;
    const apiUrl = ctx.api('cameras?source=ibb&limit=120');
    if (apiUrl) {
      try {
        const r = await fetch(apiUrl);
        if (r.ok) {
          const j = await r.json();
          if (Array.isArray(j?.cameras) && j.cameras.length) {
            state.pools.ibb = j.cameras;
            state.ibbLoaded = true;
            return state.pools.ibb;
          }
        }
      } catch { /* ignore */ }
    }
    return state.pools.ibb;
  }

  function getPresetPool(preset) {
    const all = state.pools.all.filter((c) => !state.brokenIds.has(c.id));
    const hls = all.filter((c) => c.kind === 'hls' && c.stream);
    const euroHls = hls.filter((c) => c.id.startsWith('al-'));
    const calHls = hls.filter((c) => c.id.startsWith('cal-'));
    const london = all.filter((c) => c.id.startsWith('tfl-'));
    const finland = all.filter((c) => c.id.startsWith('fi-'));
    const austin = all.filter((c) => c.id.startsWith('austin-'));
    const ibb = state.pools.ibb.filter((c) => !state.brokenIds.has(c.id));

    if (preset === 'istanbul') {
      return ibb.length ? [...ibb, ...euroHls, ...london] : [...euroHls, ...london, ...calHls];
    }
    if (preset === 'global') {
      return interleave([euroHls, london, finland, calHls]);
    }
    if (preset === 'traffic') {
      return interleave([calHls, austin, london, finland]);
    }
    // 'mixed' (Otomatik Canlı): balanced mix of verified HLS + London + Finland + Austin + Istanbul
    return interleave([euroHls, calHls, london, finland, austin, ibb]);
  }

  function interleave(lists) {
    const out = [];
    const seen = new Set();
    const maxLen = Math.max(0, ...lists.map((l) => l.length));
    for (let i = 0; i < maxLen; i++) {
      for (const list of lists) {
        const item = list[i];
        if (item && !seen.has(item.id)) {
          seen.add(item.id);
          out.push(item);
        }
      }
    }
    return out;
  }

  function fillSlotsForPreset(preset, preservePinned = false) {
    const pool = getPresetPool(preset);
    const next = [];
    const used = new Set();
    if (preservePinned) {
      for (const c of state.slots) {
        if (c && state.pinnedIds.has(c.id) && !state.brokenIds.has(c.id) && !used.has(c.id)) {
          next.push(c);
          used.add(c.id);
        }
      }
    }
    for (const c of pool) {
      if (next.length >= state.grid) break;
      if (!used.has(c.id)) {
        next.push(c);
        used.add(c.id);
      }
    }
    state.slots = next;
  }

  function nextUnusedCamera(excludeId) {
    const pool = getPresetPool(state.preset);
    const used = new Set(state.slots.filter(Boolean).map((c) => c.id));
    if (excludeId) used.add(excludeId);
    const candidate = pool.find((c) => !used.has(c.id) && !state.brokenIds.has(c.id));
    if (candidate) return candidate;
    const anyAll = state.pools.all.find((c) => !used.has(c.id) && !state.brokenIds.has(c.id));
    return anyAll || null;
  }

  function flyToCamera(cam) {
    if (!cam || !Number.isFinite(cam.lat) || !Number.isFinite(cam.lon)) return;
    closeWall();
    try {
      viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(cam.lon, cam.lat, 2800),
        duration: 1.4,
      });
    } catch { /* ignore */ }
  }

  function updateStatusBar() {
    if (!overlay) return;
    const bar = overlay.querySelector('.vw-status-text');
    const counts = overlay.querySelector('.vw-status-counts');
    if (bar) bar.textContent = state.lastHealthText;
    if (counts) {
      const hlsN = state.pools.all.filter((c) => c.kind === 'hls').length;
      const ibbN = state.pools.ibb.length;
      const totalN = state.pools.all.length + ibbN;
      counts.textContent = `Aktif Havuz: ${totalN} kamera (${hlsN} canlı HLS${ibbN ? ` · ${ibbN} İBB` : ''})`;
    }
  }

  function syncToolbarState() {
    if (!overlay) return;
    overlay.querySelectorAll('[data-grid]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.grid) === state.grid);
    });
    overlay.querySelectorAll('[data-preset]').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === state.preset);
    });
    const gridEl = overlay.querySelector('.vw-grid');
    if (gridEl) {
      gridEl.classList.toggle('grid-2x2', state.grid === 4);
      gridEl.classList.toggle('grid-3x3', state.grid === 9);
    }
  }

  async function mountTile(tileEl, cam, slotIdx) {
    cleanupSlot(slotIdx);
    const mediaEl = tileEl.querySelector('.vw-tile-media');
    const badgeEl = tileEl.querySelector('.vw-badge');
    const errEl = tileEl.querySelector('.vw-tile-err');
    tileEl.classList.remove('broken');
    if (errEl) errEl.hidden = true;

    const markBroken = (reason) => {
      tileEl.classList.add('broken');
      state.brokenIds.add(cam.id);
      if (badgeEl) {
        badgeEl.className = 'vw-badge err';
        badgeEl.textContent = '⚠ AKIS KAPALI';
      }
      if (errEl) {
        const msg = errEl.querySelector('.vw-err-msg');
        if (msg) msg.textContent = reason || 'Akış şu an yanıt vermiyor.';
        errEl.hidden = false;
      }
    };

    const ibbPreferSnap = cam.kind === 'ibb' && (cam.preferSnapshot === true || cam.streamLive === false) && Boolean(cam.image);
    const isHls = !!cam.stream && (cam.kind === 'hls' || (cam.kind === 'ibb' && !ibbPreferSnap));
    if (isHls) {
      const video = document.createElement('video');
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.controls = false;
      mediaEl.innerHTML = '';
      mediaEl.appendChild(video);

      if (badgeEl) {
        badgeEl.className = cam.kind === 'ibb' ? 'vw-badge ibb' : 'vw-badge';
        badgeEl.textContent = cam.kind === 'ibb' ? '● İBB HLS' : '● CANLI HLS';
      }

      const Hls = await ensureHls();
      if (!state.open) return;

      if (Hls?.isSupported()) {
        const hls = new Hls({
          lowLatencyMode: true,
          maxBufferLength: 10,
          maxMaxBufferLength: 16,
          enableWorker: true,
          manifestLoadingTimeOut: 7000,
          levelLoadingTimeOut: 7000,
          fragLoadingTimeOut: 8000,
        });
        state.hlsInstances.set(slotIdx, hls);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          video.play().catch(() => {});
        });
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (!data?.fatal) return;
          cleanupSlot(slotIdx);
          // For İBB cameras, if HLS is geo-blocked or fails, try snapshot fallback before marking broken
          if (cam.kind === 'ibb' && cam.image) {
            mountSnapshotInTile(mediaEl, badgeEl, cam, slotIdx, () => {
              markBroken('İBB akışı yalnızca TR IP üzerinden veya geçici olarak kapalı.');
            });
            return;
          }
          markBroken(`HLS hata (${data.details || data.type || 'erişim yok'})`);
        });
        hls.loadSource(cam.stream);
        hls.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = cam.stream;
        video.onerror = () => markBroken('Yerel HLS oynatma hatası.');
        video.play().catch(() => {});
      } else if (cam.image) {
        mountSnapshotInTile(mediaEl, badgeEl, cam, slotIdx, () => markBroken('Görüntü alınamıyor.'));
      } else {
        markBroken('Tarayıcı HLS desteklemiyor.');
      }
      return;
    }

    if (cam.image) {
      mountSnapshotInTile(mediaEl, badgeEl, cam, slotIdx, () => markBroken('Kamera görüntüsü şu an alınamıyor (404/kesinti).'));
    } else {
      markBroken('Bu kamera için canlı yayın veya anlık görüntü yok.');
    }
  }

  function mountSnapshotInTile(mediaEl, badgeEl, cam, slotIdx, onFail) {
    const img = document.createElement('img');
    img.alt = cam.name || 'Canlı kamera';
    img.referrerPolicy = 'no-referrer';
    img.loading = 'eager';
    img.src = bust(cam.image);
    mediaEl.innerHTML = '';
    mediaEl.appendChild(img);

    if (badgeEl) {
      badgeEl.className = cam.kind === 'ibb' ? 'vw-badge ibb' : 'vw-badge snap';
      badgeEl.textContent = cam.kind === 'ibb' ? '● İBB ANLIK' : '● ANLIK 15sn';
    }

    let errCount = 0;
    img.onerror = () => {
      errCount++;
      if (errCount >= 1) {
        cleanupSlot(slotIdx);
        onFail();
      }
    };
    const timer = setInterval(() => {
      if (!state.open || !img.isConnected) {
        cleanupSlot(slotIdx);
        return;
      }
      img.src = bust(cam.image);
    }, SNAP_REFRESH_MS);
    state.snapTimers.set(slotIdx, timer);
  }

  function renderGrid() {
    if (!overlay) return;
    cleanupAllTiles();
    syncToolbarState();
    updateStatusBar();

    const gridEl = overlay.querySelector('.vw-grid');
    gridEl.innerHTML = '';

    for (let i = 0; i < state.grid; i++) {
      const cam = state.slots[i];
      const tile = document.createElement('div');
      tile.className = 'vw-tile';
      tile.dataset.slot = String(i);

      if (!cam) {
        tile.innerHTML = `
          <div class="vw-tile-media" style="color:#6c8aa8;font-size:11px;flex-direction:column;gap:8px">
            <span>Boş Slot #${i + 1}</span>
            <button type="button" class="vw-btn vw-fill-slot">+ Canlı Kamera Ekle</button>
          </div>`;
        tile.querySelector('.vw-fill-slot').onclick = () => {
          const next = nextUnusedCamera();
          if (next) {
            state.slots[i] = next;
            renderGrid();
          } else {
            toast('Havuzda eklenebilecek başka kamera kalmadı.');
          }
        };
        gridEl.appendChild(tile);
        continue;
      }

      const loc = [cam.city, cam.country].filter(Boolean).join(', ');
      const pinStar = state.pinnedIds.has(cam.id) ? '📌 ' : '';
      tile.innerHTML = `
        <div class="vw-tile-top">
          <span class="vw-badge">● BAĞLANIYOR</span>
          <span class="vw-slot-num">CAM #${i + 1}</span>
        </div>
        <div class="vw-tile-media"></div>
        <div class="vw-tile-err" hidden>
          <div class="vw-err-msg">Akış şu an kapalı.</div>
          <button type="button" class="vw-btn vw-swap-broken">↻ Sonraki Canlıya Geç</button>
        </div>
        <div class="vw-tile-foot">
          <div class="vw-tile-info">
            <div class="vw-tile-name" title="${escapeHtml(cam.name)}">${pinStar}${escapeHtml(cam.name)}</div>
            <div class="vw-tile-sub">${escapeHtml(loc || cam.source || 'Açık Kaynak')}</div>
          </div>
          <div class="vw-tile-acts">
            <button type="button" class="vw-icon-btn vw-act-fly" title="Haritada odaklan">🎯</button>
            <button type="button" class="vw-icon-btn vw-act-pip" title="Sürüklenebilir PiP Aç">📌</button>
            <button type="button" class="vw-icon-btn vw-act-swap" title="Başka kamerayla değiştir">↻</button>
            <button type="button" class="vw-icon-btn vw-act-pop" title="Büyük oynatıcıda aç">⤢</button>
            <button type="button" class="vw-icon-btn vw-act-rm" title="Slottan kaldır">✕</button>
          </div>
        </div>`;

      const swapSlot = () => {
        const next = nextUnusedCamera(cam.id);
        if (!next) {
          toast('Değiştirmek için başka kamera bulunamadı.');
          return;
        }
        state.pinnedIds.delete(cam.id);
        state.slots[i] = next;
        mountTile(tile, next, i);
        tile.querySelector('.vw-tile-name').textContent = next.name;
        tile.querySelector('.vw-tile-sub').textContent = [next.city, next.country].filter(Boolean).join(', ') || next.source || '';
        // Re-render cleanly so handlers point to the new camera
        renderGrid();
      };

      tile.querySelector('.vw-swap-broken').onclick = swapSlot;
      tile.querySelector('.vw-act-swap').onclick = swapSlot;
      tile.querySelector('.vw-act-fly').onclick = () => flyToCamera(cam);
      tile.querySelector('.vw-act-pip').onclick = () => {
        closeWall();
        if (ctx.extras?.visionPip?.openPip) ctx.extras.visionPip.openPip(cam);
      };
      tile.querySelector('.vw-act-pop').onclick = () => {
        if (cam.stream && ctx.extras?.play) {
          ctx.extras.play(cam.stream, cam.name);
        } else if (cam.image) {
          window.open(cam.image, '_blank', 'noopener');
        }
      };
      tile.querySelector('.vw-act-rm').onclick = () => {
        cleanupSlot(i);
        state.pinnedIds.delete(cam.id);
        state.slots[i] = null;
        renderGrid();
      };

      gridEl.appendChild(tile);
      mountTile(tile, cam, i);
    }
  }

  async function runHealthCleanup() {
    if (state.healthBusy) return;
    state.healthBusy = true;
    const btn = overlay?.querySelector('.vw-health-btn');
    if (btn) {
      btn.classList.add('health-busy');
      btn.textContent = '⏳ Taranıyor…';
    }
    state.lastHealthText = 'Derin segment sağlık taraması çalışıyor (#EXTM3U → segment 200)…';
    updateStatusBar();
    try {
      await ensureAllPool(true);
      // Replace any broken slots automatically
      let replaced = 0;
      for (let i = 0; i < state.grid; i++) {
        const c = state.slots[i];
        if (c && state.brokenIds.has(c.id)) {
          const next = nextUnusedCamera(c.id);
          if (next) {
            state.slots[i] = next;
            replaced++;
          }
        }
      }
      if (replaced > 0) renderGrid();
      else updateStatusBar();
      toast(`Sağlık taraması tamamlandı (${replaced} kırık slot yenilendi).`);
    } finally {
      state.healthBusy = false;
      if (btn) {
        btn.classList.remove('health-busy');
        btn.textContent = '🩺 Sağlık Taraması';
      }
    }
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'vision-wall-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', 'Canlı Kamera Duvarı · Kontrol Odası Modu');
    overlay.innerHTML = `
      <div class="vw-header">
        <div class="vw-title-wrap">
          <span class="vw-dot"></span>
          <div>
            <div class="vw-title">CANLI KAMERA DUVARI · KONTROL ODASI</div>
            <div class="vw-meta">Yalnızca doğrulanmış açık kameralar · Yüz/plaka tanıma yok</div>
          </div>
        </div>
        <div class="vw-controls">
          <div class="vw-seg" role="group" aria-label="Izgara düzeni">
            <button type="button" class="vw-btn active" data-grid="4">2×2 (4)</button>
            <button type="button" class="vw-btn" data-grid="9">3×3 (9)</button>
          </div>
          <div class="vw-seg" role="group" aria-label="Kamera ön ayarları">
            <button type="button" class="vw-btn" data-preset="istanbul">🇹🇷 İstanbul / TR</button>
            <button type="button" class="vw-btn" data-preset="global">🌍 Küresel Canlı</button>
            <button type="button" class="vw-btn" data-preset="traffic">🚦 Trafik</button>
            <button type="button" class="vw-btn active" data-preset="mixed">⚡ Karışık</button>
          </div>
          <button type="button" class="vw-btn vw-health-btn" title="Derin HLS segment sağlık kontrolü yap ve kırıkları ayıkla">🩺 Sağlık Taraması</button>
          <button type="button" class="vw-btn vw-open-dir" title="Ülke/Şehir Filtreli CCTV Rehberi">🌐 Rehber</button>
          <button type="button" class="vw-btn close-btn" title="Kapat (ESC)">✕ Kapat</button>
        </div>
      </div>
      <div class="vw-status-bar">
        <span class="vw-status-text">Otomatik kırık akış koruması aktif</span>
        <span class="vw-status-counts"></span>
      </div>
      <div class="vw-grid grid-2x2"></div>
    `;

    overlay.querySelector('.close-btn').onclick = closeWall;
    const dirBtn = overlay.querySelector('.vw-open-dir');
    if (dirBtn) {
      dirBtn.onclick = () => {
        closeWall();
        if (ctx.extras?.visionDirectory?.openDirectory) ctx.extras.visionDirectory.openDirectory();
      };
    }
    overlay.querySelector('.vw-health-btn').onclick = runHealthCleanup;
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeWall();
    });

    overlay.querySelectorAll('[data-grid]').forEach((b) => {
      b.onclick = () => {
        const nextGrid = Number(b.dataset.grid);
        if (nextGrid === state.grid) return;
        state.grid = nextGrid;
        fillSlotsForPreset(state.preset, true);
        renderGrid();
      };
    });

    overlay.querySelectorAll('[data-preset]').forEach((b) => {
      b.onclick = async () => {
        const nextPreset = b.dataset.preset;
        state.preset = nextPreset;
        if (nextPreset === 'istanbul' && !state.ibbLoaded) {
          state.lastHealthText = 'İBB İstanbul kameraları TR-IP Supabase köprüsünden yükleniyor…';
          updateStatusBar();
          await ensureIbbPool();
          state.lastHealthText = state.pools.ibb.length
            ? `İBB köprüsü aktif: ${state.pools.ibb.length} resmi İstanbul trafik kamerası yüklendi`
            : 'İBB köprüsüne şu an ulaşılamadı; küresel canlı kameralar gösteriliyor.';
        }
        fillSlotsForPreset(nextPreset, false);
        renderGrid();
      };
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.open) closeWall();
    });

    document.body.appendChild(overlay);
    return overlay;
  }

  async function openWall(preset) {
    ensureOverlay();
    state.open = true;
    overlay.hidden = false;
    if (preset) state.preset = preset;
    await ensureAllPool(false);
    if (state.preset === 'istanbul') await ensureIbbPool();
    if (!state.slots.length) {
      fillSlotsForPreset(state.preset, true);
    } else if (state.slots.length < state.grid) {
      fillSlotsForPreset(state.preset, true);
    }
    renderGrid();
  }

  function closeWall() {
    if (!state.open) return;
    state.open = false;
    cleanupAllTiles();
    if (overlay) overlay.hidden = true;
  }

  async function addCameraToWall(cam) {
    if (!cam) return;
    state.brokenIds.delete(cam.id);
    state.pinnedIds.add(cam.id);
    const existingIdx = state.slots.findIndex((c) => c && c.id === cam.id);
    if (existingIdx === -1) {
      const emptyIdx = state.slots.findIndex((c) => !c);
      if (emptyIdx >= 0 && emptyIdx < state.grid) {
        state.slots[emptyIdx] = cam;
      } else {
        state.slots.unshift(cam);
        state.slots = state.slots.slice(0, state.grid);
      }
    }
    toast(`"${cam.name}" Kamera Duvarına eklendi.`);
    await openWall();
  }

  function installButtons() {
    const top = document.getElementById('topbar');
    if (top && !top.querySelector('.vw-top-btn')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'vw-top-btn';
      b.title = '2×2 / 3×3 Canlı Kamera Duvarı (Kontrol Odası Modu)';
      b.setAttribute('aria-label', 'Canlı Kamera Duvarı (2×2 / 3×3)');
      b.innerHTML = '🧱<span class="vw-long"> Kamera Duvarı</span>';
      b.onclick = () => openWall();
      const vm = document.getElementById('viewmode');
      const nc = top.querySelector('.nc-top-btn');
      if (nc && nc.nextSibling) top.insertBefore(b, nc.nextSibling);
      else if (vm) top.insertBefore(b, vm);
      else top.appendChild(b);
    }

    const row = document.querySelector('#panel [data-layer="vision-cameras"], #panel .reg-layer-wrap input[id*="vision-cameras"]')?.closest('.reg-layer-wrap')
      || [...document.querySelectorAll('#panel .reg-layer-wrap')].find((w) => /Doğrulanmış Canlı Kameralar/.test(w.textContent || ''));
    const host = row || document.querySelector('#panel [data-group="camera"]');
    if (host && !document.querySelector('.vw-panel-btn')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'vw-panel-btn';
      b.textContent = '🧱 2×2 / 3×3 Canlı Kamera Duvarı';
      b.onclick = () => openWall();
      host.appendChild(b);
    }
  }

  installButtons();
  // Retry once after DOM/registry panels finish rendering
  setTimeout(installButtons, 800);

  const api = { openWall, closeWall, addCameraToWall, runHealthCleanup };
  ctx.extras = ctx.extras || {};
  ctx.extras.visionWall = api;
  return api;
}
