// "Yakın Temaslar (250 km)" — Haversine proximity scanner across all active Cesium layers.

const EARTH_R_KM = 6371;
const DEFAULT_RADIUS_KM = 250;

export function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

const KIND_META = {
  flight: { label: 'Uçuş', color: '#00f0ff', badge: 'CANLI' },
  sat: { label: 'Uydu', color: '#a855f7', badge: 'YÖRÜNGE' },
  quake: { label: 'Deprem', color: '#ff6a3d', badge: 'USGS' },
  event: { label: 'Doğal Olay', color: '#ffb800', badge: 'NASA' },
  dc: { label: 'Veri Merkezi', color: '#38bdf8', badge: 'AÇIK VERİ' },
  cctv: { label: 'Kamera', color: '#34d399', badge: 'KAMU' },
  'cyber-outage': { label: 'BGP Kesintisi', color: '#ff2a4d', badge: 'IODA' },
  'cyber-threat': { label: 'Siber Tehdit', color: '#ffb800', badge: 'TEHDİT' },
  vessel: { label: 'Gemi', color: '#22d3ee', badge: 'AIS' },
  fire: { label: 'Yangın', color: '#f97316', badge: 'FIRMS' },
};

function labelForKind(kind) {
  if (!kind) return { label: 'Varlık', color: '#00f0ff', badge: 'AÇIK VERİ' };
  const k = String(kind).toLowerCase();
  if (KIND_META[k]) return KIND_META[k];
  for (const [key, val] of Object.entries(KIND_META)) {
    if (k.includes(key)) return val;
  }
  return { label: kind.toUpperCase(), color: '#00f0ff', badge: 'KATMAN' };
}

function formatTsi(date) {
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      timeZone: 'Europe/Istanbul',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date) + ' TSİ';
  } catch {
    return date.toLocaleTimeString('tr-TR', { hour12: false });
  }
}

export function createNearbyScanner(ctx, opts = {}) {
  const { Cesium, viewer, scene, escapeHtml } = ctx;
  const radiusKm = opts.radiusKm || DEFAULT_RADIUS_KM;

  let open = false;
  let lastCenter = null; // { lat, lon, label }
  let ringEntity = null;

  const drawer = document.createElement('aside');
  drawer.id = 'tac-nearby-drawer';
  drawer.className = 'tac-drawer';
  drawer.hidden = true;
  drawer.innerHTML = `
    <div class="tac-head">
      <div class="tac-head-title">
        <h3>Yakın Temaslar (${radiusKm} km)</h3>
        <div class="tac-head-sub" id="tac-nearby-sub">Haritada nokta seçin veya kamera merkezini tarayın</div>
      </div>
      <div class="tac-head-actions">
        <button type="button" class="tac-icon-btn" id="tac-nearby-cam" title="Kamera merkezini tara">⌖ MERKEZ</button>
        <button type="button" class="tac-icon-btn" id="tac-nearby-close" title="Kapat">×</button>
      </div>
    </div>
    <div class="tac-body" id="tac-nearby-body"></div>
    <div class="tac-foot">
      <span class="tac-badge tac-badge-live">CANLI · HAVERSINE</span>
      <span id="tac-nearby-time">--:--:-- TSİ</span>
    </div>
  `;
  document.body.appendChild(drawer);

  const bodyEl = drawer.querySelector('#tac-nearby-body');
  const subEl = drawer.querySelector('#tac-nearby-sub');
  const timeEl = drawer.querySelector('#tac-nearby-time');

  function clearRing() {
    if (ringEntity) {
      try { viewer.entities.remove(ringEntity); } catch {}
      ringEntity = null;
      ctx.requestRender();
    }
  }

  function drawRing(lat, lon) {
    clearRing();
    try {
      ringEntity = viewer.entities.add({
        id: '__cyberops_nearby_ring__',
        position: Cesium.Cartesian3.fromDegrees(lon, lat),
        ellipse: {
          semiMinorAxis: radiusKm * 1000,
          semiMajorAxis: radiusKm * 1000,
          material: Cesium.Color.fromCssColorString('#00f0ff').withAlpha(0.06),
          outline: true,
          outlineColor: Cesium.Color.fromCssColorString('#00f0ff').withAlpha(0.65),
          outlineWidth: 2,
          height: 0,
        },
      });
      ctx.requestRender();
    } catch { /* ignore in unsupported modes */ }
  }

  function collectActiveContacts(centerLat, centerLon) {
    const found = [];
    const seen = new Set();

    function pushIfNear(lat, lon, item) {
      if (typeof lat !== 'number' || typeof lon !== 'number' || Number.isNaN(lat) || Number.isNaN(lon)) return;
      const dist = haversineKm(centerLat, centerLon, lat, lon);
      if (dist > radiusKm) return;
      const dedupKey = `${item.kind || 'x'}:${item.key || item.title}:${lat.toFixed(3)},${lon.toFixed(3)}`;
      if (seen.has(dedupKey)) return;
      seen.add(dedupKey);
      found.push({ ...item, lat, lon, distKm: dist });
    }

    // 1. Scan all Cesium PointPrimitiveCollections & BillboardCollections in scene.primitives
    const prims = scene.primitives;
    for (let i = 0; i < prims.length; i++) {
      const col = prims.get(i);
      if (!col || col.show === false || typeof col.length !== 'number' || typeof col.get !== 'function') continue;
      const len = Math.min(col.length, 25000);
      for (let j = 0; j < len; j++) {
        const p = col.get(j);
        if (!p || p.show === false || !p.position) continue;
        const id = p.id;
        if (!id || !id.kind) continue;
        const carto = Cesium.Cartographic.fromCartesian(p.position);
        if (!carto) continue;
        const lat = Cesium.Math.toDegrees(carto.latitude);
        const lon = Cesium.Math.toDegrees(carto.longitude);
        const altM = carto.height || 0;
        const title = id.title || id.label || String(id.key || id.kind);
        pushIfNear(lat, lon, {
          kind: id.kind,
          key: id.key,
          title,
          subtitle: altM > 1500 ? `İrtifa: ${Math.round(altM / 1000)} km` : '',
          selectable: true,
        });
      }
    }

    // 2. Scan viewer.entities and all loaded DataSources (e.g. GeoJSON stations/events)
    const now = Cesium.JulianDate.now();
    const scanEntities = (entities, fallbackKind) => {
      if (!entities || !entities.values) return;
      for (const ent of entities.values) {
        if (!ent || ent.show === false || ent.id === '__cyberops_nearby_ring__') continue;
        const pos = ent.position?.getValue?.(now);
        if (!pos) continue;
        const carto = Cesium.Cartographic.fromCartesian(pos);
        if (!carto) continue;
        const lat = Cesium.Math.toDegrees(carto.latitude);
        const lon = Cesium.Math.toDegrees(carto.longitude);
        const idObj = typeof ent.id === 'object' ? ent.id : null;
        pushIfNear(lat, lon, {
          kind: idObj?.kind || fallbackKind || 'entity',
          key: idObj?.key ?? ent.id,
          title: ent.name || idObj?.title || String(ent.id),
          subtitle: '',
          selectable: !!idObj?.kind,
        });
      }
    };

    scanEntities(viewer.entities, 'entity');
    const dsCol = viewer.dataSources;
    for (let i = 0; i < dsCol.length; i++) {
      const ds = dsCol.get(i);
      if (!ds || ds.show === false) continue;
      scanEntities(ds.entities, ds.name || 'layer');
    }

    found.sort((a, b) => a.distKm - b.distKm);
    return found;
  }

  function scanAt(lat, lon, label = 'Harita Noktası') {
    lastCenter = { lat, lon, label };
    if (open) drawRing(lat, lon);
    const contacts = collectActiveContacts(lat, lon);
    subEl.textContent = `${label} · ${contacts.length} aktif temas bulundu`;
    timeEl.textContent = formatTsi(new Date());

    // Group counts by kind
    const byKind = new Map();
    for (const c of contacts) {
      byKind.set(c.kind, (byKind.get(c.kind) || 0) + 1);
    }

    const summaryPills = [...byKind.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([k, n]) => {
        const m = labelForKind(k);
        return `<span class="tac-badge tac-badge-open" style="border-color:${m.color}55;color:${m.color}">${escapeHtml(m.label)}: ${n}</span>`;
      })
      .join('');

    const cards = contacts.slice(0, 60).map((c, idx) => {
      const m = labelForKind(c.kind);
      return `
        <div class="tac-card clickable" data-nearby-idx="${idx}">
          <div class="tac-card-top">
            <span class="tac-card-title">${escapeHtml(c.title)}</span>
            <span class="tac-badge tac-badge-open" style="border-color:${m.color}55;color:${m.color}">${c.distKm.toFixed(1)} km</span>
          </div>
          <div class="tac-card-meta">
            <span>${escapeHtml(m.label)}</span>
            <span>· ${escapeHtml(m.badge)}</span>
            ${c.subtitle ? `<span>· ${escapeHtml(c.subtitle)}</span>` : ''}
            <span>· ${c.lat.toFixed(2)}°, ${c.lon.toFixed(2)}°</span>
          </div>
        </div>
      `;
    }).join('');

    bodyEl.innerHTML = `
      <div class="tac-nearby-bar">
        <span>Merkez: <code>${lat.toFixed(3)}°, ${lon.toFixed(3)}°</code></span>
        <span class="tac-badge tac-badge-open">YARIÇAP ${radiusKm} KM</span>
      </div>
      ${summaryPills ? `<div style="display:flex;flex-wrap:wrap;gap:5px">${summaryPills}</div>` : ''}
      ${cards || '<div class="tac-empty">Bu 250 km yarıçap içinde aktif katman teması bulunamadı. Farklı bir bölgeye tıklayın veya katman açın.</div>'}
    `;

    bodyEl.querySelectorAll('[data-nearby-idx]').forEach((el) => {
      el.addEventListener('click', () => {
        const c = contacts[Number(el.dataset.nearbyIdx)];
        if (!c) return;
        if (c.selectable && ctx.selection) {
          ctx.selection.select(c.kind, c.key, true);
        } else {
          ctx.flyTo(c.lat, c.lon, 1.8e5);
        }
      });
    });

    return contacts.length;
  }

  function scanCameraCenter() {
    const cam = ctx.cameraCenter?.();
    if (cam && typeof cam.lat === 'number' && typeof cam.lon === 'number') {
      return scanAt(cam.lat, cam.lon, 'Kamera Merkezi');
    }
    return scanAt(41.01, 28.97, 'İstanbul');
  }

  function setOpen(next) {
    open = !!next;
    drawer.hidden = !open;
    if (open) {
      if (lastCenter) scanAt(lastCenter.lat, lastCenter.lon, lastCenter.label);
      else scanCameraCenter();
    } else {
      clearRing();
    }
    opts.onToggle?.(open);
  }

  drawer.querySelector('#tac-nearby-close').addEventListener('click', () => setOpen(false));
  drawer.querySelector('#tac-nearby-cam').addEventListener('click', () => scanCameraCenter());

  // Automatically update scan center when user clicks an empty spot on the globe while scanner is open
  if (ctx.selection?.addEmptyClickHandler) {
    ctx.selection.addEmptyClickHandler((screenPos) => {
      if (!open) return;
      const ray = viewer.camera.getPickRay(screenPos);
      const hit = ray ? scene.globe.pick(ray, scene) : null;
      if (!hit) return;
      const carto = Cesium.Cartographic.fromCartesian(hit);
      if (!carto) return;
      scanAt(Cesium.Math.toDegrees(carto.latitude), Cesium.Math.toDegrees(carto.longitude), 'Seçilen Nokta');
    });
  }

  // Also follow entity selection when scanner is open
  ctx.on('selection:change', (sel) => {
    if (!open || !sel || !ctx.selection) return;
    const pos = ctx.selection.selectedPosition?.();
    if (!pos) return;
    const carto = Cesium.Cartographic.fromCartesian(pos);
    if (!carto) return;
    scanAt(Cesium.Math.toDegrees(carto.latitude), Cesium.Math.toDegrees(carto.longitude), 'Seçili Hedef');
  });

  return {
    isOpen: () => open,
    setOpen,
    toggle: () => setOpen(!open),
    scanAt,
    scanCameraCenter,
  };
}
