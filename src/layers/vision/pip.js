// Vision Sprint 3 · Sürüklenebilir PiP Kamera Penceresi (Floating Live Picture-in-Picture)
// OSIRIS-inspired tactical floating live CCTV windows: drag anywhere, resize (S/M/L), minimize,
// fly-to, send to wall, full HLS + 12s live snapshot crossfade, silent broken-feed handling & clean teardown.
// Scoped CSS via <style id="vision-pip-styles"> — zero edits to index.html or style.css.
// Public cameras only — no face recognition, no license plate reading, no person tracking.

const STYLE_ID = 'vision-pip-styles';
const MAX_PIPS = 3;
const SNAP_REFRESH_MS = 12000;
const HLS_TIMEOUT_MS = 6000;
const IBB_PLACEHOLDER_BYTES = 7933;

const SIZES = [
  { id: 'S', w: 280, h: 170 },
  { id: 'M', w: 360, h: 215 },
  { id: 'L', w: 480, h: 285 },
];

const PIP_CSS = `
.vpip-win {
  position: fixed;
  z-index: 9600;
  display: flex;
  flex-direction: column;
  background: rgba(8, 14, 24, 0.94);
  backdrop-filter: blur(14px) saturate(130%);
  -webkit-backdrop-filter: blur(14px) saturate(130%);
  border: 1px solid rgba(0, 240, 255, 0.42);
  border-radius: 10px;
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.72), 0 0 18px rgba(0, 240, 255, 0.14);
  overflow: hidden;
  color: #e6f2ff;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  user-select: none;
  touch-action: none;
}
.vpip-win.vpip-dragging {
  border-color: #00ffaa;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.85), 0 0 24px rgba(0, 255, 170, 0.25);
}
.vpip-win.vpip-minimized .vpip-body,
.vpip-win.vpip-minimized .vpip-foot {
  display: none;
}
.vpip-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  background: linear-gradient(180deg, rgba(16, 28, 46, 0.96), rgba(10, 18, 30, 0.94));
  border-bottom: 1px solid rgba(0, 240, 255, 0.2);
  cursor: grab;
}
.vpip-win.vpip-dragging .vpip-head {
  cursor: grabbing;
}
.vpip-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #00ffaa;
  box-shadow: 0 0 8px #00ffaa;
  flex-shrink: 0;
}
.vpip-dot.err {
  background: #ff4769;
  box-shadow: 0 0 8px #ff4769;
}
.vpip-dot.wait {
  background: #ffb800;
  box-shadow: 0 0 8px #ffb800;
}
.vpip-title {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  font-weight: 700;
  color: #e6f2ff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vpip-actions {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
}
.vpip-btn {
  background: rgba(18, 32, 52, 0.85);
  color: #cfe6ff;
  border: 1px solid rgba(0, 229, 255, 0.24);
  border-radius: 4px;
  padding: 2px 5px;
  font-size: 10px;
  line-height: 1.25;
  font-family: inherit;
  cursor: pointer;
}
.vpip-btn:hover {
  background: rgba(0, 255, 170, 0.18);
  border-color: rgba(0, 255, 170, 0.55);
  color: #fff;
}
.vpip-btn.close {
  background: rgba(255, 58, 92, 0.18);
  border-color: rgba(255, 58, 92, 0.45);
  color: #ff94a8;
}
.vpip-btn.close:hover {
  background: rgba(255, 58, 92, 0.4);
  color: #fff;
}
.vpip-body {
  position: relative;
  background: #03070d;
  overflow: hidden;
}
.vpip-body video,
.vpip-body img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.vpip-body img {
  transition: opacity 0.35s ease;
}
.vpip-hud-top {
  position: absolute;
  top: 6px;
  left: 6px;
  right: 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  pointer-events: none;
  z-index: 3;
}
.vpip-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.08em;
  background: rgba(4, 10, 18, 0.78);
  border: 1px solid rgba(0, 255, 170, 0.4);
  color: #00ffaa;
}
.vpip-src {
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 9px;
  background: rgba(4, 10, 18, 0.78);
  border: 1px solid rgba(0, 229, 255, 0.32);
  color: #8ce9ff;
  max-width: 55%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vpip-overlay-msg {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 12px;
  text-align: center;
  font-size: 11px;
  color: #9bb8d6;
  background: rgba(4, 9, 16, 0.86);
  z-index: 2;
}
.vpip-overlay-msg[hidden] { display: none !important; }
.vpip-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px;
  font-size: 10px;
  color: #8aa8c7;
  background: rgba(7, 13, 22, 0.94);
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
.vpip-loc {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vpip-clock {
  color: #00f0ff;
  flex-shrink: 0;
}
@media (max-width: 760px) {
  .vpip-win {
    max-width: calc(100vw - 16px) !important;
  }
}
`;

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = PIP_CSS;
  document.head.appendChild(st);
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

function clampPosition(left, top, width, height) {
  const pad = 8;
  const minTop = 56; // stay cleanly below #topbar
  const maxLeft = Math.max(pad, window.innerWidth - width - pad);
  const maxTop = Math.max(minTop, window.innerHeight - Math.min(height, 90) - 56);
  return {
    left: Math.min(Math.max(pad, left), maxLeft),
    top: Math.min(Math.max(minTop, top), maxTop),
  };
}

let HlsModPromise = null;
let pipIstanbulList = null;

  function loadHls() {
  if (!HlsModPromise) {
    HlsModPromise = import('hls.js').then((m) => m.default || m).catch(() => null);
  }
  return HlsModPromise;
}

export function initCameraPip(ctx, camerasApi) {
  injectStyles();
  const { toast } = ctx;
  const openMap = new Map(); // cam.id -> instance
  let zTop = 9600;
  let clockTimer = null;

  function ensureClock() {
    if (clockTimer) return;
    const tick = () => {
      const t = formatTsiClock();
      for (const inst of openMap.values()) {
        if (inst.clockEl) inst.clockEl.textContent = t;
      }
    };
    tick();
    clockTimer = setInterval(tick, 1000);
  }

  function stopClockIfIdle() {
    if (openMap.size === 0 && clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
  }

  function cleanupMedia(inst) {
    if (inst.startupTimer) {
      clearTimeout(inst.startupTimer);
      inst.startupTimer = null;
    }
    if (inst.snapTimer) {
      clearInterval(inst.snapTimer);
      inst.snapTimer = null;
    }
    if (inst.abortCtrl) {
      try { inst.abortCtrl.abort(); } catch { /* ignore */ }
      inst.abortCtrl = null;
    }
    if (inst.hls) {
      try { inst.hls.destroy(); } catch { /* ignore */ }
      inst.hls = null;
    }
    if (inst.video) {
      try {
        inst.video.pause();
        inst.video.removeAttribute('src');
        inst.video.load();
      } catch { /* ignore */ }
    }
    for (const u of inst.objUrls) {
      try { URL.revokeObjectURL(u); } catch { /* ignore */ }
    }
    inst.objUrls = [];
  }

  function setStatus(inst, state, text) {
    if (inst.dotEl) {
      inst.dotEl.className = 'vpip-dot' + (state === 'err' ? ' err' : state === 'wait' ? ' wait' : '');
    }
    if (inst.pillEl) {
      inst.pillEl.textContent = state === 'live' ? '● CANLI' : state === 'wait' ? '◌ BAĞLANIYOR' : '✕ ÇEVRİMDIŞI';
    }
    if (inst.msgEl) {
      if (text) {
        inst.msgEl.textContent = text;
        inst.msgEl.hidden = false;
      } else {
        inst.msgEl.hidden = true;
      }
    }
  }

  async function mountHls(inst, url, onFail) {
    if (inst.destroyed) return;
    setStatus(inst, 'wait', 'Canlı HLS akışı bağlanıyor…');
    inst.video.hidden = false;
    inst.imgA.hidden = true;
    inst.imgB.hidden = true;

    let started = false;
    const failOnce = () => {
      if (started || inst.destroyed) return;
      started = true;
      if (inst.startupTimer) { clearTimeout(inst.startupTimer); inst.startupTimer = null; }
      if (inst.hls) { try { inst.hls.destroy(); } catch { /* ignore */ } inst.hls = null; }
      onFail();
    };
    const markLive = () => {
      if (started || inst.destroyed) return;
      started = true;
      if (inst.startupTimer) { clearTimeout(inst.startupTimer); inst.startupTimer = null; }
      setStatus(inst, 'live', '');
    };

    inst.startupTimer = setTimeout(failOnce, HLS_TIMEOUT_MS);
    inst.video.onplaying = markLive;
    inst.video.onloadeddata = markLive;

    const Hls = await loadHls();
    if (inst.destroyed) return;

    if (Hls?.isSupported()) {
      const hls = new Hls({ lowLatencyMode: true, maxBufferLength: 16, enableWorker: true });
      inst.hls = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        inst.video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_, d) => {
        if (d.fatal) failOnce();
      });
      hls.loadSource(url);
      hls.attachMedia(inst.video);
    } else if (inst.video.canPlayType('application/vnd.apple.mpegurl')) {
      inst.video.src = url;
      inst.video.play().catch(() => {});
    } else {
      failOnce();
    }
  }

  function mountSnapshot(inst, imageUrl, opts = {}, onFail) {
    if (inst.destroyed) return;
    setStatus(inst, 'wait', 'Canlı kare alınıyor…');
    inst.video.hidden = true;
    inst.imgA.hidden = false;
    inst.imgB.hidden = false;
    inst.imgA.style.opacity = '0';
    inst.imgB.style.opacity = '0';
    let frontA = true;
    let firstLoaded = false;

    const bust = () => imageUrl + (imageUrl.includes('?') ? '&' : '?') + 't=' + Date.now();

    const showSrc = (srcUrl) => {
      const target = frontA ? inst.imgA : inst.imgB;
      const other = frontA ? inst.imgB : inst.imgA;
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled && !inst.destroyed && !firstLoaded) {
          settled = true;
          onFail();
        }
      }, 9000);
      target.onload = () => {
        clearTimeout(timer);
        if (settled || inst.destroyed) return;
        settled = true;
        const isIbbPh = Boolean(opts.ibbPlaceholder) && target.naturalWidth === 340 && target.naturalHeight === 213;
        if (target.naturalWidth < 60 || target.naturalHeight < 40 || isIbbPh) {
          if (!firstLoaded) onFail();
          return;
        }
        target.style.opacity = '1';
        other.style.opacity = '0';
        frontA = !frontA;
        if (!firstLoaded) {
          firstLoaded = true;
          setStatus(inst, 'live', '');
        }
      };
      target.onerror = () => {
        clearTimeout(timer);
        if (settled || inst.destroyed) return;
        settled = true;
        if (!firstLoaded) onFail();
      };
      target.src = srcUrl;
    };

    const loadFrame = async () => {
      if (inst.destroyed) return;
      if (opts.ibbPlaceholder) {
        try {
          if (inst.abortCtrl) inst.abortCtrl.abort();
          inst.abortCtrl = new AbortController();
          const r = await fetch(bust(), { signal: inst.abortCtrl.signal });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const blob = await r.blob();
          if (blob.size === IBB_PLACEHOLDER_BYTES || blob.size < 1200) {
            if (!firstLoaded) onFail();
            return;
          }
          const obj = URL.createObjectURL(blob);
          inst.objUrls.push(obj);
          if (inst.objUrls.length > 3) {
            try { URL.revokeObjectURL(inst.objUrls.shift()); } catch { /* ignore */ }
          }
          showSrc(obj);
          return;
        } catch {
          if (!firstLoaded) onFail();
          return;
        }
      }
      showSrc(bust());
    };

    loadFrame();
    inst.snapTimer = setInterval(loadFrame, SNAP_REFRESH_MS);
  }

  function startPlayback(inst) {
    const cam = inst.cam;
    const isIbb = cam.kind === 'ibb' || String(cam.id || '').startsWith('ibb-');
    const ibbPreferSnap = isIbb && cam.preferSnapshot === true && Boolean(cam.image);
    const hasHls = Boolean(cam.stream && (cam.kind === 'hls' || (isIbb && !ibbPreferSnap)));
    const hasImg = Boolean(cam.image);

    const markOffline = () => {
      if (inst.destroyed) return;
      setStatus(inst, 'err', 'Akış şu an yanıt vermiyor (geçici kesinti olabilir).');
    };

    // İstanbul HLS: if this camera does not start within 6 s, auto-skip to the next İstanbul camera (max 4 tries).
    const isIstanbulCam = isIbb || /streamlock\.net|kamerayayin\.ibb\.istanbul/i.test(cam.stream || '');
    const failIstanbul = async () => {
      if (inst.destroyed) return;
      inst.istSkips = (inst.istSkips || 0) + 1;
      if (inst.istSkips > 4) return markOffline();
      try {
        if (!pipIstanbulList) {
          const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
          const r = await fetch(base + 'data/istanbul-hls.json', { cache: 'no-cache' });
          const j = r.ok ? await r.json() : null;
          pipIstanbulList = Array.isArray(j?.cameras) ? j.cameras : [];
        }
      } catch { pipIstanbulList = pipIstanbulList || []; }
      if (inst.destroyed) return;
      inst.istTried = inst.istTried || new Set([cam.id]);
      const next = pipIstanbulList.find((c) => c && c.stream && !inst.istTried.has(c.id) && !/hls\.ibb\.gov\.tr/i.test(c.stream));
      if (!next) return markOffline();
      inst.istTried.add(next.id);
      cleanupMedia(inst);
      inst.cam = { ...next, kind: 'ibb', streamLive: true };
      if (inst.titleEl) inst.titleEl.textContent = next.name || 'İstanbul Kamera';
      setStatus(inst, 'wait', 'Sonraki İstanbul kamerasına geçiliyor…');
      startPlayback(inst);
    };

    if (hasHls) {
      mountHls(inst, cam.stream, () => {
        if (inst.destroyed) return;
        if (isIstanbulCam) { failIstanbul(); return; }
        if (hasImg) mountSnapshot(inst, cam.image, { ibbPlaceholder: isIbb }, markOffline);
        else markOffline();
      });
    } else if (hasImg) {
      mountSnapshot(inst, cam.image, { ibbPlaceholder: isIbb }, markOffline);
    } else {
      markOffline();
    }
  }

  function closePip(camId) {
    const inst = openMap.get(camId);
    if (!inst) return;
    inst.destroyed = true;
    cleanupMedia(inst);
    if (inst.el && inst.el.parentNode) inst.el.parentNode.removeChild(inst.el);
    openMap.delete(camId);
    stopClockIfIdle();
  }

  function closeAll() {
    for (const id of [...openMap.keys()]) closePip(id);
  }

  function applySize(inst) {
    const isMobile = window.innerWidth <= 760;
    const sz = SIZES[inst.sizeIdx] || SIZES[1];
    const w = isMobile ? Math.min(sz.w, window.innerWidth - 20) : sz.w;
    const h = Math.round((w / sz.w) * sz.h);
    inst.el.style.width = w + 'px';
    inst.bodyEl.style.height = h + 'px';
    inst.sizeBtn.textContent = sz.id;
    const rect = inst.el.getBoundingClientRect();
    const clamped = clampPosition(rect.left || inst.left, rect.top || inst.top, w, h + 64);
    inst.left = clamped.left;
    inst.top = clamped.top;
    inst.el.style.left = clamped.left + 'px';
    inst.el.style.top = clamped.top + 'px';
  }

  function openPip(cam) {
    if (!cam || !cam.id) return;
    if (openMap.has(cam.id)) {
      const existing = openMap.get(cam.id);
      existing.el.style.zIndex = String(++zTop);
      if (existing.el.classList.contains('vpip-minimized')) {
        existing.el.classList.remove('vpip-minimized');
      }
      toast(`"${cam.name}" zaten PiP penceresinde açık.`);
      return existing;
    }

    // Evict oldest PiP if at max capacity
    if (openMap.size >= MAX_PIPS) {
      const oldestKey = openMap.keys().next().value;
      closePip(oldestKey);
    }

    const isMobile = window.innerWidth <= 760;
    const sizeIdx = isMobile ? 0 : 1;
    const sz = SIZES[sizeIdx];
    const idx = openMap.size;
    const startLeft = window.innerWidth - sz.w - 18 - idx * 24;
    const startTop = 64 + idx * 34;
    const pos = clampPosition(startLeft, startTop, sz.w, sz.h + 64);

    const el = document.createElement('div');
    el.className = 'vpip-win';
    el.style.left = pos.left + 'px';
    el.style.top = pos.top + 'px';
    el.style.width = sz.w + 'px';
    el.style.zIndex = String(++zTop);

    const head = document.createElement('div');
    head.className = 'vpip-head';
    head.title = 'Taşımak için sürükleyin';

    const dotEl = document.createElement('span');
    dotEl.className = 'vpip-dot wait';

    const titleEl = document.createElement('span');
    titleEl.className = 'vpip-title';
    titleEl.textContent = cam.name || 'Canlı Kamera';

    const actions = document.createElement('div');
    actions.className = 'vpip-actions';

    const flyBtn = document.createElement('button');
    flyBtn.type = 'button';
    flyBtn.className = 'vpip-btn';
    flyBtn.title = 'Haritada bu kameraya odaklan';
    flyBtn.textContent = '🎯';

    const wallBtn = document.createElement('button');
    wallBtn.type = 'button';
    wallBtn.className = 'vpip-btn';
    wallBtn.title = 'Kamera Duvarına ekle';
    wallBtn.textContent = '🧱';

    const sizeBtn = document.createElement('button');
    sizeBtn.type = 'button';
    sizeBtn.className = 'vpip-btn';
    sizeBtn.title = 'Pencere boyutunu değiştir (S / M / L)';
    sizeBtn.textContent = sz.id;

    const minBtn = document.createElement('button');
    minBtn.type = 'button';
    minBtn.className = 'vpip-btn';
    minBtn.title = 'Küçült / Genişlet';
    minBtn.textContent = '—';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'vpip-btn close';
    closeBtn.title = 'Kapat';
    closeBtn.textContent = '✕';

    actions.append(flyBtn, wallBtn, sizeBtn, minBtn, closeBtn);
    head.append(dotEl, titleEl, actions);

    const bodyEl = document.createElement('div');
    bodyEl.className = 'vpip-body';
    bodyEl.style.height = sz.h + 'px';

    const video = document.createElement('video');
    video.playsInline = true;
    video.muted = true;
    video.autoplay = true;
    video.controls = true;
    video.hidden = true;

    const imgA = document.createElement('img');
    imgA.alt = cam.name || 'Canlı kamera';
    imgA.referrerPolicy = 'no-referrer';
    imgA.hidden = true;

    const imgB = document.createElement('img');
    imgB.alt = '';
    imgB.referrerPolicy = 'no-referrer';
    imgB.hidden = true;

    const hudTop = document.createElement('div');
    hudTop.className = 'vpip-hud-top';
    const pillEl = document.createElement('span');
    pillEl.className = 'vpip-pill';
    pillEl.textContent = '◌ BAĞLANIYOR';
    const srcEl = document.createElement('span');
    srcEl.className = 'vpip-src';
    srcEl.textContent = cam.source || 'CANLI CCTV';
    hudTop.append(pillEl, srcEl);

    const msgEl = document.createElement('div');
    msgEl.className = 'vpip-overlay-msg';
    msgEl.textContent = 'Bağlanıyor…';

    bodyEl.append(video, imgA, imgB, hudTop, msgEl);

    const footEl = document.createElement('div');
    footEl.className = 'vpip-foot';
    const locEl = document.createElement('span');
    locEl.className = 'vpip-loc';
    locEl.textContent = [cam.city, cam.country].filter(Boolean).join(', ') || `${Number(cam.lat || 0).toFixed(3)}, ${Number(cam.lon || 0).toFixed(3)}`;
    const clockEl = document.createElement('span');
    clockEl.className = 'vpip-clock';
    clockEl.textContent = formatTsiClock();
    footEl.append(locEl, clockEl);

    el.append(head, bodyEl, footEl);
    document.body.appendChild(el);

    const inst = {
      id: cam.id,
      cam,
      el,
      bodyEl,
      dotEl,
      titleEl,
      pillEl,
      msgEl,
      clockEl,
      sizeBtn,
      video,
      imgA,
      imgB,
      sizeIdx,
      left: pos.left,
      top: pos.top,
      hls: null,
      snapTimer: null,
      startupTimer: null,
      abortCtrl: null,
      objUrls: [],
      destroyed: false,
    };

    // Bring to front on pointerdown
    el.addEventListener('pointerdown', () => {
      el.style.zIndex = String(++zTop);
    });

    // Smooth pointer dragging on header
    let drag = null;
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      head.setPointerCapture(e.pointerId);
      const rect = el.getBoundingClientRect();
      drag = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
      el.classList.add('vpip-dragging');
    });
    head.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const rect = el.getBoundingClientRect();
      const c = clampPosition(e.clientX - drag.dx, e.clientY - drag.dy, rect.width, rect.height);
      inst.left = c.left;
      inst.top = c.top;
      el.style.left = c.left + 'px';
      el.style.top = c.top + 'px';
    });
    const endDrag = () => {
      if (!drag) return;
      drag = null;
      el.classList.remove('vpip-dragging');
    };
    head.addEventListener('pointerup', endDrag);
    head.addEventListener('pointercancel', endDrag);

    // Controls
    flyBtn.onclick = () => {
      if (camerasApi?.flyToCamera) camerasApi.flyToCamera(cam);
    };
    wallBtn.onclick = () => {
      if (ctx.extras?.visionWall?.addCameraToWall) {
        ctx.extras.visionWall.addCameraToWall(cam);
      }
    };
    sizeBtn.onclick = () => {
      inst.sizeIdx = (inst.sizeIdx + 1) % SIZES.length;
      applySize(inst);
    };
    minBtn.onclick = () => {
      const collapsed = el.classList.toggle('vpip-minimized');
      minBtn.textContent = collapsed ? '▢' : '—';
    };
    closeBtn.onclick = () => closePip(cam.id);

    openMap.set(cam.id, inst);
    ensureClock();
    startPlayback(inst);
    return inst;
  }

  window.addEventListener('resize', () => {
    for (const inst of openMap.values()) {
      const rect = inst.el.getBoundingClientRect();
      const c = clampPosition(rect.left, rect.top, rect.width, rect.height);
      inst.left = c.left;
      inst.top = c.top;
      inst.el.style.left = c.left + 'px';
      inst.el.style.top = c.top + 'px';
    }
  });

  const api = {
    openPip,
    closePip,
    closeAll,
    isOpen: (id) => openMap.has(id),
    listOpen: () => [...openMap.keys()],
  };
  ctx.extras = ctx.extras || {};
  ctx.extras.visionPip = api;
  return api;
}
