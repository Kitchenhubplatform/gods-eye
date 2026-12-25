// Vision · 2×2 / 3×3 / 4×4 / OPTICAL (5×4) Canlı Kamera Duvarı — Optical Network Mega-Wall
// Scoped CSS injected via <style id="vision-wall-styles"> — zero edits to index.html or style.css.
// Public cameras only — no face recognition, no license plate reading, no person tracking.
import { VERIFIED_HLS_CAMERAS, VERIFIED_AUSTIN_SEED } from './streams.js';

const STYLE_ID = 'vision-wall-styles';
const SNAP_REFRESH_MS = 15000;
const DENSE_SNAP_REFRESH_MS = 20000;
const MAX_DENSE_HLS_DECODERS = 4; // 4×4 / OPTICAL: cap concurrent hls.js decoders for smooth rendering
const DENSE_GRIDS = new Set([16, 20]);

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
/* ── Optical Network Mega-Wall (4×4 / OPTICAL 5×4) ── */
#vision-wall-overlay { position: fixed; }
.vw-stage { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.vw-stage .vw-grid { flex: 1; }
.vw-grid.grid-4x4 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-template-rows: repeat(4, minmax(0, 1fr));
  grid-auto-rows: minmax(0, 1fr);
}
.vw-grid.grid-optical {
  grid-template-columns: repeat(5, minmax(0, 1fr));
  grid-template-rows: repeat(4, minmax(0, 1fr));
  grid-auto-rows: minmax(0, 1fr);
}
.vw-grid.vw-dense {
  gap: 2px;
  padding: 2px;
  background: #010305;
  overflow: hidden;
}
.vw-dense .vw-tile {
  border: 1px solid rgba(14, 165, 233, 0.10);
  border-radius: 0;
  min-height: 0;
  background: #020508;
  cursor: pointer;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.vw-dense .vw-tile:hover {
  border-color: rgba(14, 165, 233, 0.95);
  box-shadow: inset 0 0 0 1px rgba(56, 189, 248, 0.55), 0 0 10px rgba(14, 165, 233, 0.35);
  z-index: 4;
}
.vw-dense .vw-tile-foot { display: none; }
.vw-dense .vw-tile-top { top: 3px; left: 4px; right: 4px; }
.vw-dense .vw-badge,
.vw-dense .vw-slot-num {
  font-size: 8px;
  padding: 1px 4px;
  letter-spacing: 0.08em;
  border-radius: 2px;
  background: rgba(2, 6, 12, 0.62);
}
.vw-dense .vw-badge { color: #f87171; border-color: rgba(248, 113, 113, 0.35); }
.vw-dense .vw-badge.snap { color: #38bdf8; border-color: rgba(56, 189, 248, 0.35); }
.vw-dense .vw-badge.ibb { color: #fbbf24; }
.vw-dense .vw-badge.err { color: #ff7a90; }
.vw-corner {
  position: absolute;
  left: 4px;
  right: 4px;
  bottom: 3px;
  display: none;
  justify-content: space-between;
  gap: 4px;
  pointer-events: none;
  z-index: 2;
  font-size: 8px;
  letter-spacing: 0.06em;
  color: #bae6fd;
  text-shadow: 0 1px 2px #000, 0 0 4px #000;
}
.vw-dense .vw-corner { display: flex; }
.vw-corner span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 60%;
  background: rgba(2, 6, 12, 0.5);
  padding: 0 3px;
}
.vw-dense .vw-tile-err { font-size: 9px; gap: 4px; padding: 4px; }
/* display:flex on .vw-tile-err overrode the [hidden] attribute, so healthy tiles showed the error overlay */
.vw-tile-err[hidden] { display: none !important; }
.vw-tile-menu {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 6;
  display: flex;
  gap: 4px;
  padding: 4px;
  background: rgba(2, 8, 16, 0.92);
  border: 1px solid rgba(14, 165, 233, 0.7);
  box-shadow: 0 0 14px rgba(14, 165, 233, 0.35);
}
.vw-tile-menu[hidden] { display: none !important; }
.vw-tile-menu button {
  background: rgba(14, 165, 233, 0.12);
  color: #e0f2fe;
  border: 1px solid rgba(14, 165, 233, 0.4);
  font: inherit;
  font-size: 10px;
  padding: 3px 6px;
  cursor: pointer;
  white-space: nowrap;
}
.vw-tile-menu button:hover { background: rgba(14, 165, 233, 0.35); color: #fff; }

/* OPTICAL: edge-to-edge, chrome floats over the mosaic */
#vision-wall-overlay.vw-optical-mode .vw-header,
#vision-wall-overlay.vw-optical-mode .vw-status-bar {
  position: absolute;
  left: 0;
  right: 0;
  z-index: 8;
  background: rgba(2, 6, 12, 0.55);
  border-color: rgba(14, 165, 233, 0.18);
  transition: opacity 0.2s, transform 0.2s;
}
#vision-wall-overlay.vw-optical-mode .vw-header { top: 0; padding: 5px 10px; }
#vision-wall-overlay.vw-optical-mode .vw-status-bar { display: none; }
#vision-wall-overlay.vw-optical-mode .vw-stage { padding-bottom: 34px; }
#vision-wall-overlay.vw-optical-mode.vw-chrome-hidden .vw-header { opacity: 0; transform: translateY(-100%); pointer-events: none; }
.vw-chrome-toggle {
  position: absolute;
  top: 4px;
  right: 6px;
  z-index: 9;
  display: none;
  background: rgba(2, 8, 16, 0.7);
  color: #7dd3fc;
  border: 1px solid rgba(14, 165, 233, 0.45);
  font: inherit;
  font-size: 10px;
  padding: 2px 7px;
  cursor: pointer;
}
#vision-wall-overlay.vw-optical-mode .vw-chrome-toggle { display: block; }

/* Center HUD */
.vw-optical-hud {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 7;
  min-width: min(440px, 80vw);
  padding: 14px 26px 12px;
  text-align: center;
  background: rgba(0, 0, 0, 0.82);
  border: 1px solid rgba(14, 165, 233, 0.35);
  box-shadow: 0 0 40px rgba(0, 0, 0, 0.8), inset 0 0 24px rgba(14, 165, 233, 0.08);
  pointer-events: auto;
}
.vw-optical-hud[hidden] { display: none !important; }
.vw-optical-hud::before, .vw-optical-hud::after {
  content: '';
  position: absolute;
  width: 14px;
  height: 14px;
  border: 1px solid #0ea5e9;
}
.vw-optical-hud::before { left: -1px; top: -1px; border-right: none; border-bottom: none; }
.vw-optical-hud::after { right: -1px; bottom: -1px; border-left: none; border-top: none; }
.vw-hud-kicker {
  font-size: 11px;
  letter-spacing: 0.42em;
  color: #22d3ee;
  text-shadow: 0 0 8px rgba(34, 211, 238, 0.7);
}
.vw-hud-total {
  font-size: clamp(30px, 5vw, 52px);
  font-weight: 300;
  letter-spacing: 0.08em;
  color: #f0f9ff;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
}
.vw-hud-stats {
  display: flex;
  justify-content: center;
  gap: 18px;
  flex-wrap: wrap;
  font-size: 9px;
  letter-spacing: 0.18em;
  color: #7dd3fc;
  text-transform: uppercase;
}
.vw-hud-stats b { display: block; font-size: 14px; letter-spacing: 0.06em; color: #e0f2fe; font-weight: 600; }
.vw-hud-sub { margin-top: 6px; font-size: 9px; color: #5b8db0; letter-spacing: 0.08em; }
.vw-hud-min {
  position: absolute;
  top: 4px;
  right: 6px;
  background: transparent;
  border: none;
  color: #7dd3fc;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  padding: 0 2px;
}
.vw-hud-restore {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 7;
  display: none;
  background: rgba(0, 0, 0, 0.6);
  color: #22d3ee;
  border: 1px solid rgba(14, 165, 233, 0.45);
  font: inherit;
  font-size: 10px;
  letter-spacing: 0.25em;
  padding: 4px 10px;
  cursor: pointer;
}
.vw-hud-restore.show { display: block; }

/* Bottom health waveform */
.vw-wave {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 34px;
  z-index: 7;
  display: none;
  align-items: center;
  background: linear-gradient(180deg, rgba(1, 3, 5, 0.2), rgba(1, 3, 5, 0.92));
  border-top: 1px solid rgba(14, 165, 233, 0.18);
  pointer-events: none;
}
.vw-dense-stage .vw-wave { display: flex; }
#vision-wall-overlay.vw-optical-mode .vw-wave { display: flex; }
.vw-wave canvas { flex: 1; height: 100%; display: block; min-width: 0; }
.vw-wave-label {
  flex-shrink: 0;
  padding: 0 10px;
  font-size: 9px;
  letter-spacing: 0.14em;
  color: #38bdf8;
  white-space: nowrap;
}
@media (max-width: 960px) {
  .vw-grid.grid-4x4, .vw-grid.grid-optical { grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-rows: none; grid-auto-rows: minmax(120px, 1fr); overflow-y: auto; }
  .vw-optical-hud { min-width: min(360px, 88vw); padding: 10px 16px; }
}
@media (max-width: 620px) {
  .vw-grid.grid-4x4, .vw-grid.grid-optical { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .vw-hud-stats { gap: 10px; }
  .vw-tile-menu { flex-direction: column; }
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
    grid: 4, // 4 (2x2), 9 (3x3), 16 (4x4) or 20 (OPTICAL 5x4)
    meta: null, // aggregate catalogue metadata from /api/cameras (meta.totalCatalog / agencies / countries)
    hudMinimized: false,
    chromeHidden: false,
    tileStats: new Map(), // slotIdx -> { ok, loaded, latencyMs, kind }
    decoders: new Set(), // slotIdx holding an active HLS decoder
    waveRaf: 0,
    waveHistory: [],
    hudAnim: 0,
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
    snapTimers: new Map(),
    hlsTimers: new Map(), // slotIdx -> interval id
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
    state.decoders.delete(idx);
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
    state.decoders.clear();
    state.tileStats.clear();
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
            if (j.meta && Number.isFinite(j.meta.totalCatalog)) state.meta = j.meta;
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
    const nyc = all.filter((c) => c.id.startsWith('nyc-'));
    const singapore = all.filter((c) => c.id.startsWith('sg-'));
    const hongkong = all.filter((c) => c.id.startsWith('hk-'));
    const nzta = all.filter((c) => c.id.startsWith('nz-'));
    const ibb = state.pools.ibb.filter((c) => !state.brokenIds.has(c.id));

    if (preset === 'istanbul') {
      return ibb.length ? [...ibb, ...euroHls, ...london] : [...euroHls, ...london, ...calHls];
    }
    if (preset === 'global') {
      return interleave([euroHls, london, finland, calHls, hongkong, singapore, nyc, nzta]);
    }
    if (preset === 'traffic') {
      return interleave([calHls, austin, london, finland, hongkong, singapore, nyc, nzta]);
    }
    // 'mixed' (Otomatik Canlı): balanced mix of verified HLS + London + Finland + Austin + Istanbul
    return interleave([euroHls, calHls, london, finland, austin, ibb, hongkong, singapore, nyc, nzta]);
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

  const isDense = () => DENSE_GRIDS.has(state.grid);
  const isHlsCam = (c) => !!c && !!c.stream && (c.kind === 'hls' || c.kind === 'ibb');

  function fillSlotsForPreset(preset, preservePinned = false) {
    let pool = getPresetPool(preset);
    if (isDense()) {
      // Smart performance: at most MAX_DENSE_HLS_DECODERS live HLS tiles; the rest are refreshing JPEG snapshots.
      const hls = pool.filter((c) => isHlsCam(c));
      const snaps = pool.filter((c) => !isHlsCam(c) && c.image);
      pool = [...hls.slice(0, MAX_DENSE_HLS_DECODERS), ...snaps, ...hls.slice(MAX_DENSE_HLS_DECODERS).filter((c) => c.image)];
    }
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

  function openInPip(cam) {
    if (!cam) return;
    if (ctx.extras?.visionPip?.openPip) {
      // Keep the wall open: PiP windows float above it (z-index 9600 > 9500).
      ctx.extras.visionPip.openPip(cam);
    } else if (cam.stream && ctx.extras?.play) {
      ctx.extras.play(cam.stream, cam.name);
    } else if (cam.image) {
      window.open(cam.image, '_blank', 'noopener');
    }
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
      gridEl.classList.toggle('grid-4x4', state.grid === 16);
      gridEl.classList.toggle('grid-optical', state.grid === 20);
      gridEl.classList.toggle('vw-dense', isDense());
    }
    overlay.classList.toggle('vw-optical-mode', state.grid === 20);
    overlay.classList.toggle('vw-chrome-hidden', state.grid === 20 && state.chromeHidden);
    const stage = overlay.querySelector('.vw-stage');
    if (stage) stage.classList.toggle('vw-dense-stage', isDense());
    syncOpticalHud();
  }

  async function mountTile(tileEl, cam, slotIdx) {
    cleanupSlot(slotIdx);
    const mediaEl = tileEl.querySelector('.vw-tile-media');
    const badgeEl = tileEl.querySelector('.vw-badge');
    const errEl = tileEl.querySelector('.vw-tile-err');
    tileEl.classList.remove('broken');
    if (errEl) errEl.hidden = true;
    const stat = { ok: false, loaded: false, latencyMs: null, kind: 'none', startedAt: performance.now() };
    state.tileStats.set(slotIdx, stat);

    const markBroken = (reason) => {
      stat.ok = false;
      stat.loaded = true;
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

    const ibbPreferSnap = cam.kind === 'ibb' && cam.preferSnapshot === true && Boolean(cam.image);
    const isHls = !!cam.stream && (cam.kind === 'hls' || (cam.kind === 'ibb' && !ibbPreferSnap));
    // Dense modes: cap concurrent HLS decoders; overflow HLS tiles fall back to their JPEG snapshot when available.
    if (isHls && isDense() && state.decoders.size >= MAX_DENSE_HLS_DECODERS) {
      if (cam.image) {
        mountSnapshotInTile(mediaEl, badgeEl, cam, slotIdx, () => markBroken('Kamera görüntüsü şu an alınamıyor.'));
      } else {
        stat.loaded = true;
        mediaEl.innerHTML = '<div style="color:#5b8db0;font-size:9px;text-align:center;padding:6px">HLS · çözücü sınırı (4)<br>📌 PiP ile canlı izle</div>';
        if (badgeEl) {
          badgeEl.className = 'vw-badge snap';
          badgeEl.textContent = '◌ HLS BEKLEMEDE';
        }
      }
      return;
    }
    if (isHls) {
      state.decoders.add(slotIdx);
      stat.kind = 'hls';
      const video = document.createElement('video');
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.controls = false;
      mediaEl.innerHTML = '';
      mediaEl.appendChild(video);

      if (badgeEl) {
        badgeEl.className = cam.kind === 'ibb' ? 'vw-badge ibb' : 'vw-badge';
        badgeEl.textContent = isDense() ? (cam.kind === 'ibb' ? '● REC · İBB' : '● REC · HLS') : (cam.kind === 'ibb' ? '● İBB HLS' : '● CANLI HLS');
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
        const onHlsFail = (reason) => {
          cleanupSlot(slotIdx);
          // İstanbul HLS: auto-skip to the next working camera instead of hanging on BAĞLANIYOR.
          if (cam.kind === 'ibb' && !cam.image) {
            state.brokenIds.add(cam.id);
            const next = nextUnusedCamera(cam.id);
            if (next && state.open && state.slots[slotIdx] === cam) {
              state.slots[slotIdx] = next;
              mountTile(tileEl, next, slotIdx);
              const nm = tileEl.querySelector('.vw-tile-name');
              if (nm) nm.textContent = next.name;
              const sb = tileEl.querySelector('.vw-tile-sub');
              if (sb) sb.textContent = [next.city, next.country].filter(Boolean).join(', ') || next.source || '';
              return;
            }
          }
          if (cam.kind === 'ibb' && cam.image) {
            mountSnapshotInTile(mediaEl, badgeEl, cam, slotIdx, () => {
              markBroken('İBB canlı HLS akışı yalnızca Türkiye IP üzerinden çalışır.');
            });
            return;
          }
          markBroken(reason);
        };
        const startTimeoutMs = cam.kind === 'ibb' ? 6000 : 7500;
        const hlsTimer = setTimeout(() => {
          if (!stat.ok && state.open) onHlsFail('HLS bağlantı zaman aşımı.');
        }, startTimeoutMs);
        state.hlsTimers.set(slotIdx, hlsTimer);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          video.play().catch(() => {});
        });
        video.addEventListener('playing', () => {
          clearTimeout(hlsTimer);
          state.hlsTimers.delete(slotIdx);
          if (!stat.loaded) stat.latencyMs = Math.round(performance.now() - stat.startedAt);
          stat.loaded = true;
          stat.ok = true;
        }, { once: true });
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (!data?.fatal) return;
          onHlsFail(`HLS hata (${data.details || data.type || 'erişim yok'})`);
        });
        hls.loadSource(cam.stream);
        hls.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = cam.stream;
        const nativeFail = () => {
          if (stat.ok) return;
          if (cam.kind === 'ibb' && !cam.image) {
            state.brokenIds.add(cam.id);
            const next = nextUnusedCamera(cam.id);
            if (next && state.open && state.slots[slotIdx] === cam) {
              state.slots[slotIdx] = next;
              mountTile(tileEl, next, slotIdx);
              return;
            }
          }
          markBroken('Yerel HLS oynatma hatası.');
        };
        video.onerror = nativeFail;
        const nativeTimer = setTimeout(() => { if (!stat.ok && state.open) nativeFail(); }, 6000);
        video.addEventListener('playing', () => { clearTimeout(nativeTimer); stat.loaded = true; stat.ok = true; }, { once: true });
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
      badgeEl.textContent = isDense() ? '◉ SNAP' : (cam.kind === 'ibb' ? '● İBB ANLIK' : '● ANLIK 15sn');
    }

    const stat = state.tileStats.get(slotIdx) || { ok: false, loaded: false, latencyMs: null };
    stat.kind = 'snapshot';
    state.tileStats.set(slotIdx, stat);
    let loadStart = performance.now();
    let imgSettled = false;
    const imgTimeout = setTimeout(() => {
      if (!imgSettled && state.open) {
        imgSettled = true;
        stat.loaded = true;
        stat.ok = false;
        cleanupSlot(slotIdx);
        onFail();
      }
    }, 9000);
    state.hlsTimers.set(slotIdx, imgTimeout);
    img.onload = () => {
      clearTimeout(imgTimeout);
      state.hlsTimers.delete(slotIdx);
      imgSettled = true;
      const isIbbPlaceholder = cam.kind === 'ibb' && img.naturalWidth === 340 && img.naturalHeight === 213;
      if (img.naturalWidth < 60 || img.naturalHeight < 40 || isIbbPlaceholder) {
        stat.loaded = true;
        stat.ok = false;
        cleanupSlot(slotIdx);
        onFail();
        return;
      }
      if (!stat.loaded) stat.latencyMs = Math.round(performance.now() - loadStart);
      stat.loaded = true;
      stat.ok = true;
    };
    let errCount = 0;
    img.onerror = () => {
      clearTimeout(imgTimeout);
      state.hlsTimers.delete(slotIdx);
      imgSettled = true;
      stat.loaded = true;
      stat.ok = false;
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
      loadStart = performance.now();
      img.src = bust(cam.image);
    }, isDense() ? DENSE_SNAP_REFRESH_MS : SNAP_REFRESH_MS);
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
        <div class="vw-corner"><span title="${escapeHtml(cam.name)}">${escapeHtml(cam.source || cam.name || '')}</span><span>${escapeHtml(cam.city || cam.country || '')}</span></div>
        <div class="vw-tile-menu" hidden>
          <button type="button" data-menu="fly" title="3D kürede odaklan">🎯 Odaklan</button>
          <button type="button" data-menu="pip" title="Sürüklenebilir PiP penceresinde aç">📌 PiP</button>
          <button type="button" data-menu="swap" title="Başka kamerayla değiştir">↻ Değiştir</button>
        </div>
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
      tile.querySelector('.vw-act-pip').onclick = () => openInPip(cam);

      // Click-through: clicking the tile media toggles the quick action strip (🎯 Odaklan / 📌 PiP / ↻ Değiştir)
      const menu = tile.querySelector('.vw-tile-menu');
      tile.querySelector('.vw-tile-media').onclick = (e) => {
        e.stopPropagation();
        overlay.querySelectorAll('.vw-tile-menu').forEach((m) => { if (m !== menu) m.hidden = true; });
        menu.hidden = !menu.hidden;
      };
      menu.querySelector('[data-menu="fly"]').onclick = (e) => { e.stopPropagation(); flyToCamera(state.slots[i] || cam); };
      menu.querySelector('[data-menu="pip"]').onclick = (e) => { e.stopPropagation(); menu.hidden = true; openInPip(state.slots[i] || cam); };
      menu.querySelector('[data-menu="swap"]').onclick = (e) => { e.stopPropagation(); swapSlot(); };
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


  // ───────────── Optical Network HUD + bottom stream-health waveform ─────────────
  function catalogFallbackCounts() {
    const all = [...state.pools.all, ...state.pools.ibb];
    const ids = new Set();
    const agencies = new Set();
    const countries = new Set();
    for (const c of all) {
      if (!c || ids.has(c.id)) continue;
      ids.add(c.id);
      if (c.source) agencies.add(c.source);
      if (c.country) countries.add(c.country);
    }
    return { total: ids.size, agencies: agencies.size, countries: countries.size, partial: true };
  }

  function liveTileCount() {
    let n = 0;
    for (const st of state.tileStats.values()) if (st.ok) n++;
    return n;
  }

  function syncOpticalHud() {
    if (!overlay) return;
    const hud = overlay.querySelector('.vw-optical-hud');
    const restore = overlay.querySelector('.vw-hud-restore');
    if (!hud) return;
    const show = isDense();
    hud.hidden = !show || state.hudMinimized;
    restore.classList.toggle('show', show && state.hudMinimized);
    if (!show) return;
    const m = state.meta;
    const fb = m ? null : catalogFallbackCounts();
    const total = m ? m.totalCatalog : fb.total;
    const agencies = m ? m.agencies : fb.agencies;
    const countries = m ? m.countries : fb.countries;
    hud.querySelector('.vw-hud-agencies').textContent = Number.isFinite(agencies) ? String(agencies) : '—';
    hud.querySelector('.vw-hud-countries').textContent = Number.isFinite(countries) ? String(countries) : '—';
    hud.querySelector('.vw-hud-live').textContent = `${liveTileCount()} / ${state.grid}`;
    const sub = hud.querySelector('.vw-hud-sub');
    if (sub) {
      sub.textContent = m
        ? `/api/cameras · ${m.returned ?? state.pools.all.length} kamera bu yanıtta · doğrulanmış açık kaynaklar · yüz/plaka tanıma yok`
        : 'Yüklenen kamera havuzu (katalog meta verisi yok) · yüz/plaka tanıma yok';
    }
    const totalEl = hud.querySelector('.vw-hud-total');
    const target = Number(total) || 0;
    const from = Number(String(totalEl.dataset.value || '0')) || 0;
    if (from === target) {
      totalEl.textContent = target ? target.toLocaleString('tr-TR') : '—';
      return;
    }
    cancelAnimationFrame(state.hudAnim);
    const t0 = performance.now();
    const dur = 900;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const eased = 1 - Math.pow(1 - k, 3);
      const v = Math.round(from + (target - from) * eased);
      totalEl.textContent = v.toLocaleString('tr-TR');
      if (k < 1 && state.open) state.hudAnim = requestAnimationFrame(step);
      else totalEl.dataset.value = String(target);
    };
    state.hudAnim = requestAnimationFrame(step);
  }

  function drawWaveform(ts) {
    state.waveRaf = 0;
    if (!state.open || !overlay) return;
    const canvas = overlay.querySelector('.vw-wave-canvas');
    if (canvas && isDense()) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w > 0 && h > 0) {
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
        }
        const g = canvas.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);

        let ok = 0;
        let broken = 0;
        let latSum = 0;
        let latN = 0;
        for (const st of state.tileStats.values()) {
          if (st.ok) ok++;
          else if (st.loaded) broken++;
          if (st.ok && Number.isFinite(st.latencyMs)) { latSum += st.latencyMs; latN++; }
        }
        const health = state.grid ? ok / state.grid : 0;
        const avgLat = latN ? Math.round(latSum / latN) : null;
        // Sample health ~8 times per second for the scrolling history
        const last = state.waveHistory[state.waveHistory.length - 1];
        if (!last || ts - last.t > 125) {
          state.waveHistory.push({ t: ts, v: health });
          if (state.waveHistory.length > 160) state.waveHistory.shift();
        }

        const mid = h / 2;
        const amp = (h / 2 - 3) * (0.25 + 0.75 * health);
        g.lineWidth = 1.2;
        g.strokeStyle = broken ? 'rgba(56, 189, 248, 0.95)' : '#22d3ee';
        g.shadowColor = 'rgba(34, 211, 238, 0.8)';
        g.shadowBlur = 6;
        g.beginPath();
        const phase = ts / 1000;
        for (let x = 0; x <= w; x += 2) {
          const idx = state.waveHistory.length - 1 - Math.floor((w - x) / 6);
          const hv = idx >= 0 ? state.waveHistory[idx].v : health;
          const env = 0.35 + 0.65 * hv;
          const y = mid
            + Math.sin(x * 0.045 + phase * 3.1) * amp * 0.55 * env
            + Math.sin(x * 0.11 - phase * 4.7) * amp * 0.28 * env
            + Math.sin(x * 0.23 + phase * 1.9) * amp * 0.12;
          if (x === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
        g.shadowBlur = 0;

        const left = overlay.querySelector('.vw-wave-left');
        const right = overlay.querySelector('.vw-wave-right');
        if (left) left.textContent = `STREAM HEALTH ${Math.round(health * 100)}%`;
        if (right) right.textContent = `AKTİF ${ok}/${state.grid} · HLS ÇÖZÜCÜ ${state.decoders.size}${isDense() ? '/' + MAX_DENSE_HLS_DECODERS : ''}${avgLat !== null ? ` · ORT. ${avgLat} ms` : ''}${broken ? ` · ${broken} KAPALI` : ''}`;
        const liveEl = overlay.querySelector('.vw-hud-live');
        if (liveEl) liveEl.textContent = `${ok} / ${state.grid}`;
      }
    }
    state.waveRaf = requestAnimationFrame(drawWaveform);
  }

  function startWaveform() {
    if (state.waveRaf) return;
    state.waveRaf = requestAnimationFrame(drawWaveform);
  }

  function stopWaveform() {
    if (state.waveRaf) cancelAnimationFrame(state.waveRaf);
    state.waveRaf = 0;
    if (state.hudAnim) cancelAnimationFrame(state.hudAnim);
    state.hudAnim = 0;
    state.waveHistory = [];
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
            <button type="button" class="vw-btn" data-grid="16">4×4 (16)</button>
            <button type="button" class="vw-btn" data-grid="20" title="OPTICAL NETWORK · 5×4 kenardan kenara taktik mozaik">◉ OPTICAL (20)</button>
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
      <div class="vw-stage">
        <div class="vw-grid grid-2x2"></div>
        <div class="vw-optical-hud" hidden aria-live="polite">
          <button type="button" class="vw-hud-min" title="HUD'u küçült (orta karoları görmek için)">—</button>
          <div class="vw-hud-kicker">OPTICAL NETWORK</div>
          <div class="vw-hud-total">—</div>
          <div class="vw-hud-stats">
            <span>KURUM<b class="vw-hud-agencies">—</b></span>
            <span>ÜLKE<b class="vw-hud-countries">—</b></span>
            <span>CANLI KARO<b class="vw-hud-live">—</b></span>
          </div>
          <div class="vw-hud-sub">/api/cameras · doğrulanmış açık trafik &amp; şehir kameraları · yüz/plaka tanıma yok</div>
        </div>
        <button type="button" class="vw-hud-restore" title="OPTICAL NETWORK HUD'unu göster">◉ OPTICAL NETWORK</button>
        <div class="vw-wave" aria-hidden="true">
          <span class="vw-wave-label vw-wave-left">STREAM HEALTH</span>
          <canvas class="vw-wave-canvas"></canvas>
          <span class="vw-wave-label vw-wave-right"></span>
        </div>
        <button type="button" class="vw-chrome-toggle" title="Üst araç çubuğunu gizle/göster">⌃ Araçlar</button>
      </div>
    `;

    overlay.querySelector('.close-btn').onclick = closeWall;
    overlay.querySelector('.vw-hud-min').onclick = (e) => {
      e.stopPropagation();
      state.hudMinimized = true;
      syncOpticalHud();
    };
    overlay.querySelector('.vw-hud-restore').onclick = (e) => {
      e.stopPropagation();
      state.hudMinimized = false;
      syncOpticalHud();
    };
    overlay.querySelector('.vw-chrome-toggle').onclick = (e) => {
      e.stopPropagation();
      state.chromeHidden = !state.chromeHidden;
      overlay.classList.toggle('vw-chrome-hidden', state.chromeHidden);
      e.currentTarget.textContent = state.chromeHidden ? '⌄ Araçlar' : '⌃ Araçlar';
    };
    overlay.addEventListener('click', (e) => {
      if (!e.target.closest('.vw-tile-media') && !e.target.closest('.vw-tile-menu')) {
        overlay.querySelectorAll('.vw-tile-menu').forEach((m) => { m.hidden = true; });
      }
    });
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
    startWaveform();
  }

  function closeWall() {
    if (!state.open) return;
    state.open = false;
    cleanupAllTiles();
    stopWaveform();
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
