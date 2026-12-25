// Tactical Sensor Synchronizer — binds real WebGL PostProcessStage shaders (cinemaShaders)
// with graceful CSS filter fallback, synced across 3D / 2D / 2.5D view morphs, panel, Cmd+K & voice.

const LENS_META = {
  none:  { label: 'Sinematik HD', short: 'HD',   desc: 'WebGL sinematik netlik, filmik kontrast ve bloom' },
  nvg:   { label: 'NVG Gece',     short: 'NVG',  desc: 'WebGL Gen3 yeşil fosfor gece görüşü ve tarama çizgisi' },
  flir:  { label: 'FLIR Termal',  short: 'FLIR', desc: 'WebGL Ironbow kızılötesi termal görüntüleme' },
  crt:   { label: 'CRT Taktik',   short: 'CRT',  desc: 'WebGL kromatik sapma ve taktik tarama çizgisi' },
  toon:  { label: 'TOON Çizgi',    short: 'TOON', desc: 'WebGL cel-shading: kuantize bantlar, mürekkep kontur ve sıcak vinyet' },
  anime: { label: 'Anime',        short: 'ANM',  desc: 'Yüksek doygunluklu stilize çizim' },
  noir:  { label: 'Noir',         short: 'NOIR', desc: 'Yüksek kontrastlı siyah-beyaz sinema' },
  snow:  { label: 'Kar',          short: 'KAR',  desc: 'Soğuk yüksek pozlamalı arktik sensör' },
};

export function createSensorSync(ctx) {
  let currentLens = 'none';
  const listeners = new Set();

  function readActiveLensFromDom() {
    const btn = document.querySelector('button[data-l].on');
    return (btn && btn.dataset.l && LENS_META[btn.dataset.l]) ? btn.dataset.l : 'none';
  }

  function applyLensClass(lensKey) {
    const key = LENS_META[lensKey] ? lensKey : 'none';
    currentLens = key;
    const globe = document.getElementById('globe');
    if (globe) {
      for (const k of Object.keys(LENS_META)) {
        if (k !== 'none') globe.classList.toggle(k, k === key);
      }
    }
    document.documentElement.dataset.sensor = key;

    // Drive real WebGL PostProcessStage shaders when available
    if (ctx.cinemaShaders?.isActive?.()) {
      ctx.cinemaShaders.setMode(key);
    }

    document.querySelectorAll('button[data-l]').forEach((b) => {
      const on = b.dataset.l === key;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    for (const fn of listeners) {
      try { fn(key, LENS_META[key]); } catch { /* ignore */ }
    }
    ctx.requestRender?.();
  }

  function setLens(lensKey, opts = {}) {
    const key = LENS_META[lensKey] ? lensKey : 'none';
    const btn = document.querySelector(`button[data-l="${key}"]`);
    if (btn && !opts.skipButtonClick) {
      btn.click();
    }
    applyLensClass(key);
    if (!opts.silent) {
      ctx.toast?.(`Sensör: ${LENS_META[key].label}`);
    }
    return key;
  }

  // Observe clicks on existing lens buttons so state stays 100% synced
  document.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('button[data-l]');
    if (!btn) return;
    const key = btn.dataset.l;
    if (LENS_META[key]) {
      queueMicrotask(() => applyLensClass(key));
    }
  });

  // Re-assert sensor filter across 3D <-> 2D <-> 2.5D scene morphs
  const reassert = () => {
    const active = currentLens !== 'none' ? currentLens : readActiveLensFromDom();
    applyLensClass(active);
  };

  ctx.on?.('viewmode:change', () => {
    reassert();
    setTimeout(reassert, 120);
  });

  if (ctx.scene?.morphComplete?.addEventListener) {
    ctx.scene.morphComplete.addEventListener(() => {
      reassert();
    });
  }

  // Initialize from current DOM
  applyLensClass(readActiveLensFromDom());

  return {
    setLens,
    getLens: () => currentLens,
    getMeta: () => LENS_META[currentLens],
    lenses: LENS_META,
    subscribe(fn) {
      listeners.add(fn);
      fn(currentLens, LENS_META[currentLens]);
      return () => listeners.delete(fn);
    },
  };
}
