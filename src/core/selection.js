// Unified entity selection & detail drawer/panel dispatcher.

export function createSelection(ctx) {
  const { Cesium, viewer, scene, $ } = ctx;
  const pickers = new Map(); // kind -> handler
  const emptyClickHandlers = [];
  const deselectHooks = [];

  let selected = null; // { kind, key }
  let tracking = false;
  let lastTrackPos = null;

  function registerPicker(kind, handler) {
    pickers.set(kind, handler);
  }

  function addEmptyClickHandler(fn) {
    emptyClickHandlers.push(fn);
  }

  function addDeselectHook(fn) {
    deselectHooks.push(fn);
  }

  function resolvePicker(kind, key) {
    if (pickers.has(kind)) return pickers.get(kind);
    if (ctx.registry) {
      for (const layer of ctx.registry.all()) {
        if (typeof layer.pick === 'function') {
          const res = layer.pick(kind, key);
          if (res) {
            return {
              info: () => layer.pick(kind, key),
              highlight: layer.highlight ? (k) => layer.highlight(k) : null,
              unhighlight: layer.unhighlight ? (k) => layer.unhighlight(k) : null,
              getPosition: layer.getPosition ? (k) => layer.getPosition(k) : () => res.position || null,
              onDeselect: layer.onDeselect ? () => layer.onDeselect() : null,
            };
          }
        }
      }
    }
    return null;
  }

  function selectedPosition() {
    if (!selected) return null;
    const handler = resolvePicker(selected.kind, selected.key);
    if (handler?.getPosition) return handler.getPosition(selected.key);
    const info = handler?.info?.(selected.key);
    return info?.position || null;
  }

  function flyToSelected() {
    if (!selected) return;
    const p = selectedPosition();
    if (!p) return;
    const handler = resolvePicker(selected.kind, selected.key);
    const info = handler?.info?.(selected.key);
    const range = info?.range || 6e5;
    viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(p, 1), {
      offset: new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-45), range),
      duration: 1.6,
    });
  }

  function followSelected() {
    if (!tracking || !selected) return;
    const p = selectedPosition();
    if (!p) return;
    const cam = viewer.camera;
    const handler = resolvePicker(selected.kind, selected.key);
    const info = handler?.info?.(selected.key);
    const fallbackRange = info?.trackRange || info?.range || 9e4;
    const range = lastTrackPos ? Cesium.Cartesian3.distance(cam.positionWC, lastTrackPos) : fallbackRange;
    cam.lookAt(p, new Cesium.HeadingPitchRange(cam.heading, cam.pitch, range));
    lastTrackPos = Cesium.Cartesian3.clone(p);
  }

  function renderInfo() {
    if (!selected) return;
    const handler = resolvePicker(selected.kind, selected.key);
    const r = handler?.info?.(selected.key);
    if (!r) return;

    const badgeSuffix = [r.sourceBadge, r.reliabilityLabel].filter(Boolean).join(' · ');
    $('info-kind').textContent = badgeSuffix ? `${r.kind} · ${badgeSuffix}` : r.kind;
    $('info-title').textContent = r.title;
    $('info-body').innerHTML = (r.rows || []).map(([k, v]) => `<dt>${k}</dt><dd>${v ?? '—'}</dd>`).join('');
    $('info-extra').innerHTML = r.html || '';
    r.after?.();

    const canTrack = r.trackable ?? false;
    $('info-track').hidden = !canTrack;
    $('info-fly').hidden = !(r.position || selectedPosition());
  }

  function select(kind, key, fly = false) {
    if (selected) {
      const prev = resolvePicker(selected.kind, selected.key);
      prev?.unhighlight?.(selected.key);
    }
    selected = { kind, key };
    ctx.state.selected = selected;
    tracking = false;
    ctx.state.tracking = false;
    lastTrackPos = null;
    $('info-track').classList.remove('on');
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);

    const next = resolvePicker(kind, key);
    next?.highlight?.(key);
    next?.onSelect?.(key);
    renderInfo();
    $('info').hidden = false;
    if (fly) flyToSelected();
    ctx.emit('selection:change', selected);
    ctx.requestRender();
  }

  function deselect() {
    if (selected) {
      const prev = resolvePicker(selected.kind, selected.key);
      prev?.unhighlight?.(selected.key);
      prev?.onDeselect?.(selected.key);
    }
    selected = null;
    ctx.state.selected = null;
    tracking = false;
    ctx.state.tracking = false;
    lastTrackPos = null;
    for (const fn of deselectHooks) {
      try { fn(); } catch (e) { console.warn('[selection:deselect]', e); }
    }
    $('info-extra').innerHTML = '';
    $('info-track').classList.remove('on');
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
    $('info').hidden = true;
    ctx.emit('selection:change', null);
    ctx.requestRender();
  }

  // Wire panel buttons
  $('info-close').onclick = deselect;
  $('info-fly').onclick = () => flyToSelected();
  $('info-track').onclick = () => {
    tracking = !tracking;
    ctx.state.tracking = tracking;
    $('info-track').classList.toggle('on', tracking);
    if (!tracking) {
      lastTrackPos = null;
      viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
    } else {
      flyToSelected();
    }
  };

  // Wire Cesium canvas picking
  const pickHandler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
  pickHandler.setInputAction((e) => {
    const picked = scene.pick(e.position);
    const id = picked?.id ?? picked?.primitive?.id;
    if (window.innerWidth < 760) $('panel').classList.add('closed');
    if (id && id.kind) {
      select(id.kind, id.key);
    } else {
      deselect();
      for (const fn of emptyClickHandlers) {
        try { fn(e.position, select); } catch (err) { console.warn('[selection:emptyClick]', err); }
      }
    }
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

  pickHandler.setInputAction((e) => {
    const picked = scene.pick(e.endPosition);
    scene.canvas.style.cursor = picked?.id?.kind || picked?.primitive?.id?.kind ? 'pointer' : '';
  }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

  return {
    registerPicker,
    addEmptyClickHandler,
    addDeselectHook,
    select,
    deselect,
    renderInfo,
    flyToSelected,
    followSelected,
    selectedPosition,
    getSelected: () => selected,
    isTracking: () => tracking,
  };
}
