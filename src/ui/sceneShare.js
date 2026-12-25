// God's Eye View & OSIRIS-Inspired Map-First Zen Mode, Shareable 3D Scene Links & Target Camera Lock.
import * as Cesium from 'cesium';

export function createSceneControls(ctx, opts = {}) {
  const { viewer, toast } = ctx;
  const { sensorSync } = opts;
  let zen = false;
  let lockPill = null;

  function setZen(next) {
    zen = !!next;
    document.documentElement.classList.toggle('tac-zen', zen);
    opts.onZenChange?.(zen);
    if (zen) toast?.('Odak (Zen) Modu açık — çıkmak için H veya ODAK butonuna basın');
  }

  function encodeSceneHash() {
    const cam = viewer.camera;
    const carto = cam.positionCartographic;
    if (!carto) return location.href;
    const params = new URLSearchParams();
    params.set('lat', Cesium.Math.toDegrees(carto.latitude).toFixed(5));
    params.set('lon', Cesium.Math.toDegrees(carto.longitude).toFixed(5));
    params.set('alt', Math.round(carto.height));
    params.set('hdg', Cesium.Math.toDegrees(cam.heading).toFixed(1));
    params.set('pitch', Cesium.Math.toDegrees(cam.pitch).toFixed(1));
    const m = viewer.scene.mode === Cesium.SceneMode.SCENE2D ? '2d'
      : viewer.scene.mode === Cesium.SceneMode.COLUMBUS_VIEW ? '25d' : '3d';
    params.set('m', m);
    const curSensor = sensorSync?.getCurrent?.();
    if (curSensor && curSensor !== 'none') params.set('fx', curSensor);
    const hash = `#scene=${params.toString()}`;
    history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
    return `${location.origin}${location.pathname}${location.search}${hash}`;
  }

  async function shareScene() {
    const url = encodeSceneHash();
    try {
      await navigator.clipboard.writeText(url);
      toast?.('3D sahne bağlantısı kopyalandı — açan kişi aynı kamera açısını görecek');
    } catch {
      toast?.('Sahne bağlantısı adres çubuğuna yazıldı');
    }
    return url;
  }

  function restoreSceneFromHash() {
    const h = location.hash || '';
    if (!h.startsWith('#scene=')) return;
    try {
      const p = new URLSearchParams(h.slice('#scene='.length));
      const lat = parseFloat(p.get('lat'));
      const lon = parseFloat(p.get('lon'));
      const alt = parseFloat(p.get('alt'));
      const hdg = parseFloat(p.get('hdg') || '0');
      const pitch = parseFloat(p.get('pitch') || '-90');
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(alt)) return;
      const m = p.get('m');
      if (m === '2d') viewer.scene.morphTo2D(0);
      else if (m === '25d') viewer.scene.morphToColumbusView(0);
      viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(lon, lat, Math.max(200, alt)),
        orientation: {
          heading: Cesium.Math.toRadians(Number.isFinite(hdg) ? hdg : 0),
          pitch: Cesium.Math.toRadians(Number.isFinite(pitch) ? pitch : -90),
          roll: 0,
        },
        duration: 1.8,
      });
      const fx = p.get('fx');
      if (fx && sensorSync?.apply) setTimeout(() => sensorSync.apply(fx), 450);
    } catch { /* ignore malformed hash */ }
  }

  // Target Lock pill (appears when an entity is selected or tracked)
  lockPill = document.createElement('button');
  lockPill.type = 'button';
  lockPill.id = 'tac-lock-pill';
  lockPill.className = 'tac-lock-pill';
  lockPill.hidden = true;
  document.body.appendChild(lockPill);

  function updateLockPill() {
    const tracked = viewer.trackedEntity;
    const selected = viewer.selectedEntity;
    if (tracked) {
      lockPill.hidden = false;
      lockPill.classList.add('locked');
      lockPill.textContent = `🎯 KİLİTLİ: ${(tracked.name || 'Hedef').slice(0, 22)} · Bırak`;
    } else if (selected && selected.position) {
      lockPill.hidden = false;
      lockPill.classList.remove('locked');
      lockPill.textContent = `🎯 Hedefe Kilitlen`;
    } else {
      lockPill.hidden = true;
      lockPill.classList.remove('locked');
    }
  }

  lockPill.addEventListener('click', () => {
    if (viewer.trackedEntity) {
      viewer.trackedEntity = undefined;
      toast?.('Hedef kilidi bırakıldı');
    } else if (viewer.selectedEntity && viewer.selectedEntity.position) {
      viewer.trackedEntity = viewer.selectedEntity;
      toast?.(`Kamera kilitlendi: ${viewer.selectedEntity.name || 'Hedef'}`);
    }
    updateLockPill();
  });

  viewer.selectedEntityChanged.addEventListener(updateLockPill);
  viewer.trackedEntityChanged.addEventListener(updateLockPill);

  // Keyboard shortcuts: H = Zen/Map-First Mode, Esc = release lock
  document.addEventListener('keydown', (e) => {
    const tag = (e.target?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return;
    if (e.key === 'h' || e.key === 'H') {
      if (!e.metaKey && !e.ctrlKey && !e.altKey) setZen(!zen);
    } else if (e.key === 'Escape' && viewer.trackedEntity) {
      viewer.trackedEntity = undefined;
      updateLockPill();
    }
  });


  // Live spy-satellite TSİ / UTC clock + subtle Zen reticle (godseyeview.ai aesthetic)
  const satClock = document.createElement("div");
  satClock.id = "tac-sat-clock";
  satClock.innerHTML = '<span class="dot"></span><span id="tac-sat-time">TSİ --:--:-- · UTC --:--:--</span>';
  document.body.appendChild(satClock);

  const reticle = document.createElement("div");
  reticle.id = "tac-zen-reticle";
  document.body.appendChild(reticle);

  const satTimeEl = satClock.querySelector("#tac-sat-time");
  function tickClock() {
    const now = new Date();
    const utc = now.toISOString().slice(11, 19);
    let tsi = utc;
    try {
      tsi = new Intl.DateTimeFormat("tr-TR", {
        timeZone: "Europe/Istanbul",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
      }).format(now);
    } catch {}
    if (satTimeEl) satTimeEl.textContent = `TSİ ${tsi} · UTC ${utc}`;
  }
  tickClock();
  setInterval(tickClock, 1000);

  setTimeout(restoreSceneFromHash, 700);

  return {
    isZen: () => zen,
    setZen,
    toggleZen: () => setZen(!zen),
    shareScene,
  };
}
