// 3D / 2D / 2.5D ViewMode <-> Sensor Filter (NVG / FLIR / CRT / Noir / Anime / Snow) synchronization.
const LENS_META = Object.freeze({
  none:  { key: 'none',  label: 'Normal' },
  nvg:   { key: 'nvg',   label: 'NVG' },
  flir:  { key: 'flir',  label: 'FLIR' },
  crt:   { key: 'crt',   label: 'CRT' },
  anime: { key: 'anime', label: 'Anime' },
  noir:  { key: 'noir',  label: 'Noir' },
  snow:  { key: 'snow',  label: 'Kar' },
});

export function createSensorSync(ctx) {
  let currentLens = 'none';
  const listeners = new Set();

  function readActiveLensFromDom() {
    const activeBtn = document.querySelector('#lens button.on[data-l], button.on[data-l]');
    if (activeBtn?.dataset?.l && LENS_META[activeBtn.dataset.l]) {
      return activeBtn.dataset.l;
    }
    const globe = document.getElementById('globe');
    if (globe) {
      for (const key of Object.keys(LENS_META)) {
        if (key !== 'none' && globe.classList.contains(key)) return key;
      }
    }
    return 'none';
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
