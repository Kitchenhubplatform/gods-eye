// 3D Küre / 2D Harita / 2.5D Columbus mode switcher using Cesium native SceneMode.

export const VIEW_MODES = Object.freeze({
  '3d':  { key: '3d',  label: '3D',   title: '3D Küre' },
  '2d':  { key: '2d',  label: '2D',   title: '2D Harita' },
  '25d': { key: '25d', label: '2.5D', title: '2.5D Columbus' },
});

export function parseModeFromHash(hash = location.hash) {
  const m = String(hash || '').match(/[&?]m=(3d|2d|25d)\b/i);
  return m ? m[1].toLowerCase() : '3d';
}

export function createViewMode(ctx) {
  const { Cesium, viewer, scene, realism } = ctx;
  let current = '3d';
  let pendingCenter = null;

  function updateButtons() {
    document.querySelectorAll('#viewmode button').forEach((btn) => {
      const on = btn.dataset.vm === current;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    document.documentElement.dataset.viewmode = current;
  }

  function hashSuffix() {
    return current === '3d' ? '' : `&m=${current}`;
  }

  function syncHash() {
    const c = ctx.cameraCenter();
    const base = `#${c.lat.toFixed(4)},${c.lon.toFixed(4)},${Math.round(c.alt)}`;
    history.replaceState(null, '', base + hashSuffix());
  }

  scene.morphComplete.addEventListener(() => {
    if (pendingCenter) {
      const { lat, lon, alt } = pendingCenter;
      pendingCenter = null;
      const safeAlt = Math.max(500, Math.min(alt || 1.4e7, 2.5e7));
      viewer.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(lon, lat, safeAlt),
        orientation: current === '25d'
          ? { heading: 0, pitch: Cesium.Math.toRadians(-55), roll: 0 }
          : { heading: 0, pitch: Cesium.Math.toRadians(-90), roll: 0 },
      });
    }
    if (current !== '3d') {
      scene.globe.show = true;
    } else if (realism) {
      realism.setTiles(realism.state.tiles3d);
    }
    syncHash();
    ctx.requestRender();
  });

  function setMode(mode, opts = {}) {
    const target = VIEW_MODES[mode] ? mode : '3d';
    const duration = opts.duration ?? 0.8;
    const silent = !!opts.silent;

    if (target === current && !opts.force) {
      updateButtons();
      return current;
    }

    // Preserve camera center before morphing
    try {
      pendingCenter = ctx.cameraCenter();
    } catch {
      pendingCenter = null;
    }

    // Release any locked tracking transform before scene morph
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);

    // Ensure globe is visible in 2D / 2.5D (Google 3D tiles only operate in 3D globe mode)
    if (target !== '3d') {
      scene.globe.show = true;
    }

    current = target;
    ctx.state.viewMode = current;
    updateButtons();

    if (target === '3d') {
      scene.morphTo3D(duration);
    } else if (target === '2d') {
      scene.morphTo2D(duration);
    } else {
      scene.morphToColumbusView(duration);
    }

    if (duration === 0) {
      syncHash();
    }
    if (!silent) {
      ctx.toast(`Görünüm: ${VIEW_MODES[target].title}`);
    }
    ctx.emit('viewmode:change', { mode: current, meta: VIEW_MODES[current] });
    ctx.requestRender();
    return current;
  }

  // Wire topbar buttons
  document.querySelectorAll('#viewmode button').forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.vm));
  });

  // Restore initial mode from URL hash if present
  const initial = parseModeFromHash(location.hash);
  if (initial !== '3d') {
    setMode(initial, { duration: 0, silent: true, force: true });
  } else {
    updateButtons();
  }

  return {
    setMode,
    getMode: () => current,
    hashSuffix,
    modes: VIEW_MODES,
  };
}
