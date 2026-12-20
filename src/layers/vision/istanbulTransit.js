// İstanbul Canlı Ulaşım (3D/2D/2.5D) — İBB İETT Metrobüs & Otobüs (CANLI) +
// İBB Raylı Sistemler (Metro, Tramvay, Marmaray) + Şehir Hatları Vapur/İskele (REFERANS).
// Sıfır sahte/simülasyon araç: hareketli tüm araçlar gerçek İBB/İETT canlı SOAP/JSON verisidir.

const ISTANBUL_VIEW = { lat: 41.025, lon: 29.01, alt: 22000 };

// ── Custom SVG data-URI icons (unmistakably distinct per transit mode) ────────
function svgUri(svg) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.trim());
}

const iconCache = new Map();

// 1. Articulated Metrobüs icon (orange/amber)
function getMetrobusIcon(lineCode = 'MB') {
  const key = 'mb:' + lineCode;
  if (iconCache.has(key)) return iconCache.get(key);
  const tag = String(lineCode || '34').slice(0, 4);
  const uri = svgUri(`
    <svg xmlns="http://www.w3.org/2000/svg" width="44" height="30" viewBox="0 0 44 30">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffb703"/>
          <stop offset="100%" stop-color="#fb8500"/>
        </linearGradient>
      </defs>
      <rect x="1.5" y="3" width="41" height="19" rx="4.5" fill="url(#g)" stroke="#1b1205" stroke-width="2"/>
      <!-- Articulation accordion joint -->
      <rect x="19.5" y="4" width="4.5" height="17" fill="#2b1b0a"/>
      <line x1="21" y1="5" x2="21" y2="20" stroke="#ffb703" stroke-width="0.9"/>
      <line x1="22.8" y1="5" x2="22.8" y2="20" stroke="#ffb703" stroke-width="0.9"/>
      <!-- Windows -->
      <rect x="4.5" y="6" width="13.5" height="6" rx="1.5" fill="#18222f"/>
      <rect x="25.5" y="6" width="14" height="6" rx="1.5" fill="#18222f"/>
      <!-- Headlights -->
      <circle cx="40" cy="17.5" r="1.4" fill="#fff7cc"/>
      <!-- Wheels -->
      <circle cx="10" cy="23.5" r="3" fill="#111" stroke="#ffb703" stroke-width="1.3"/>
      <circle cx="22" cy="23.5" r="2.8" fill="#111" stroke="#ffb703" stroke-width="1.3"/>
      <circle cx="34" cy="23.5" r="3" fill="#111" stroke="#ffb703" stroke-width="1.3"/>
      <!-- Line code badge -->
      <text x="11.5" y="11" font-family="sans-serif" font-size="6.2" font-weight="800" fill="#ffdf80" text-anchor="middle">${tag}</text>
    </svg>
  `);
  iconCache.set(key, uri);
  return uri;
}

// 2. İETT City Bus icon (yellow/gold)
function getBusIcon(moving = true) {
  const key = 'bus:' + (moving ? '1' : '0');
  if (iconCache.has(key)) return iconCache.get(key);
  const fillTop = moving ? '#ffe14d' : '#c9a834';
  const fillBot = moving ? '#f5b800' : '#9c7f1f';
  const uri = svgUri(`
    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="28" viewBox="0 0 32 28">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${fillTop}"/>
          <stop offset="100%" stop-color="${fillBot}"/>
        </linearGradient>
      </defs>
      <rect x="2" y="2.5" width="28" height="18.5" rx="4" fill="url(#bg)" stroke="#1a1605" stroke-width="2"/>
      <!-- Windshield & side windows -->
      <rect x="5" y="5.5" width="22" height="7" rx="1.5" fill="#16212e"/>
      <line x1="16" y1="5.5" x2="16" y2="12.5" stroke="#ffe14d" stroke-width="1"/>
      <!-- Headlights -->
      <circle cx="6.5" cy="17.2" r="1.5" fill="#fffbe6"/>
      <circle cx="25.5" cy="17.2" r="1.5" fill="#fffbe6"/>
      <rect x="11" y="16" width="10" height="2.2" rx="1" fill="#1a1605"/>
      <!-- Wheels -->
      <rect x="5" y="21" width="5" height="4" rx="1.5" fill="#111" stroke="#ffd000" stroke-width="1"/>
      <rect x="22" y="21" width="5" height="4" rx="1.5" fill="#111" stroke="#ffd000" stroke-width="1"/>
    </svg>
  `);
  iconCache.set(key, uri);
  return uri;
}

// 3. Metro / Marmaray "M" icon (matching İBB line color)
function getMetroIcon(color = '#00a8e8', letter = 'M') {
  const key = `metro:${color}:${letter}`;
  if (iconCache.has(key)) return iconCache.get(key);
  const uri = svgUri(`
    <svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26">
      <circle cx="13" cy="13" r="11" fill="${color}" stroke="#09111a" stroke-width="2.2"/>
      <circle cx="13" cy="13" r="8.6" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="0.9"/>
      <text x="13" y="17.5" font-family="sans-serif" font-size="13" font-weight="900" fill="#ffffff" text-anchor="middle">${letter}</text>
    </svg>
  `);
  iconCache.set(key, uri);
  return uri;
}

// 4. Tramvay icon with pantograph (blue/red matching line)
function getTramIcon(color = '#0096c7') {
  const key = 'tram:' + color;
  if (iconCache.has(key)) return iconCache.get(key);
  const uri = svgUri(`
    <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
      <!-- Pantograph -->
      <path d="M9 3 L19 3 M14 3 L11 7 L17 7 L14 3" stroke="#e2f1ff" stroke-width="1.5" fill="none" stroke-linecap="round"/>
      <!-- Body -->
      <rect x="4" y="7" width="20" height="15" rx="4" fill="${color}" stroke="#09111a" stroke-width="2"/>
      <rect x="7" y="10" width="14" height="6" rx="1.5" fill="#101c28"/>
      <circle cx="8.5" cy="19" r="1.4" fill="#fff"/>
      <circle cx="19.5" cy="19" r="1.4" fill="#fff"/>
      <!-- Rails -->
      <line x1="7" y1="24.5" x2="21" y2="24.5" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/>
    </svg>
  `);
  iconCache.set(key, uri);
  return uri;
}

// 5. Şehir Hatları Vapur / Feribot icon (cyan/navy)
function getFerryIcon(isCarFerry = false) {
  const key = 'ferry:' + (isCarFerry ? 'car' : 'std');
  if (iconCache.has(key)) return iconCache.get(key);
  const accent = isCarFerry ? '#67e8f9' : '#00e5ff';
  const uri = svgUri(`
    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="28" viewBox="0 0 32 28">
      <!-- Funnel -->
      <rect x="14" y="2.5" width="4" height="5" rx="1" fill="#ffb703" stroke="#062238" stroke-width="1.2"/>
      <!-- Cabin -->
      <rect x="7.5" y="7" width="17" height="7" rx="2" fill="#e6f9ff" stroke="#062238" stroke-width="1.6"/>
      <rect x="10" y="9" width="4" height="2.8" rx="0.6" fill="#0a3d62"/>
      <rect x="15.5" y="9" width="4" height="2.8" rx="0.6" fill="#0a3d62"/>
      <!-- Hull -->
      <path d="M3 14.5 L29 14.5 L25.5 21 L6.5 21 Z" fill="#0a3d62" stroke="${accent}" stroke-width="1.8"/>
      <!-- Water wave -->
      <path d="M3 24.5 Q9 22 16 24.5 T29 24.5" fill="none" stroke="${accent}" stroke-width="2" stroke-linecap="round"/>
    </svg>
  `);
  iconCache.set(key, uri);
  return uri;
}

// ── İBB official line colors ──────────────────────────────────────────────────
const LINE_COLORS = {
  M1: '#e51937', M1A: '#e51937', M1B: '#e51937',
  M2: '#009b3a',
  M3: '#00a8e8',
  M4: '#e6007e',
  M5: '#7b2cbf',
  M6: '#a47148',
  M7: '#f72585',
  M8: '#0077b6',
  M9: '#f4a261',
  M11: '#8d99ae',
  MARMARAY: '#ffb800',
  T1: '#0096c7',
  T2: '#d62828',
  T3: '#e63946',
  T4: '#f77f00',
  T5: '#7b2cbf',
  F1: '#9d4edd', F2: '#9d4edd', F3: '#9d4edd', F4: '#9d4edd',
  TF1: '#c77dff', TF2: '#c77dff',
};

function lineCodeFromName(name) {
  const s = String(name || '').toUpperCase();
  if (s.includes('MARMARAY')) return 'MARMARAY';
  const m = s.match(/\b(M1[AB]?|M\d{1,2}|T\d|TF\d|F\d)\b/);
  return m ? m[1] : '';
}

function railColorFor(name, kind) {
  const code = lineCodeFromName(name);
  if (code && LINE_COLORS[code]) return LINE_COLORS[code];
  const k = String(kind || '').toLowerCase();
  if (k.includes('tramvay')) return '#0096c7';
  if (k.includes('banliyö') || k.includes('marmaray')) return '#ffb800';
  if (k.includes('füniküler') || k.includes('teleferik')) return '#c77dff';
  return '#00e5ff';
}

// ── D-100 Metrobüs corridor GPS snapping (keeps vehicles strictly on road) ────
function snapToCorridor(lon, lat, corridor, maxDistM = 350) {
  if (!corridor || corridor.length < 2) {
    return { lon, lat, snapped: false, distM: 0, bearingDeg: 90 };
  }
  const cosL = Math.cos((lat * Math.PI) / 180);
  const mx = 111320 * cosL;
  const my = 110540;
  const px = lon * mx;
  const py = lat * my;

  let bestD2 = Infinity;
  let bestLon = lon;
  let bestLat = lat;
  let bestBearing = 90;

  for (let i = 0; i < corridor.length - 1; i++) {
    const a = corridor[i];
    const b = corridor[i + 1];
    const ax = a[0] * mx, ay = a[1] * my;
    const bx = b[0] * mx, by = b[1] * my;
    const vx = bx - ax, vy = by - ay;
    const l2 = vx * vx + vy * vy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2));
    const sx = ax + t * vx;
    const sy = ay + t * vy;
    const d2 = (px - sx) * (px - sx) + (py - sy) * (py - sy);
    if (d2 < bestD2) {
      bestD2 = d2;
      bestLon = sx / mx;
      bestLat = sy / my;
      // Geographic bearing (0 = North, 90 = East) along corridor segment
      bestBearing = (Math.atan2(vx, vy) * 180) / Math.PI;
    }
  }

  const distM = Math.sqrt(bestD2);
  if (distM <= maxDistM) {
    return { lon: bestLon, lat: bestLat, snapped: true, distM, bearingDeg: (bestBearing + 360) % 360 };
  }
  return { lon, lat, snapped: false, distM, bearingDeg: 90 };
}

function isWestboundYon(yon) {
  const s = String(yon || '').toUpperCase();
  return s.includes('BEYLİK') || s.includes('BEYLIK') || s.includes('B.SONDURAK')
    || s.includes('AVCILAR') || s.includes('CEVİZLİ') || s.includes('CEVIZLI') || s.includes('TOPKAPI');
}

// ── Fallback Şehir Hatları key piers (if live KML fetch is unavailable) ───────
const FALLBACK_PIERS = [
  { id: 'fp-0', name: 'EMİNÖNÜ-1', lat: 41.016983, lon: 28.976217, kind: 'Şehir Hatları Vapuru', region: 'Marmara / Merkez' },
  { id: 'fp-1', name: 'KARAKÖY', lat: 41.021466, lon: 28.976779, kind: 'Şehir Hatları Vapuru', region: 'Marmara / Merkez' },
  { id: 'fp-2', name: 'KABATAŞ', lat: 41.032813, lon: 28.994322, kind: 'Şehir Hatları Vapuru', region: 'Marmara / Merkez' },
  { id: 'fp-3', name: 'BEŞİKTAŞ-1', lat: 41.041022, lon: 29.007342, kind: 'Şehir Hatları Vapuru', region: 'Marmara / Merkez' },
  { id: 'fp-4', name: 'ÜSKÜDAR', lat: 41.027602, lon: 29.015185, kind: 'Şehir Hatları Vapuru', region: 'Marmara / Merkez' },
  { id: 'fp-5', name: 'KADIKÖY-1', lat: 40.991635, lon: 29.021659, kind: 'Şehir Hatları Vapuru', region: 'Marmara / Merkez' },
  { id: 'fp-6', name: 'BOSTANCI', lat: 40.951583, lon: 29.094011, kind: 'Şehir Hatları Vapuru', region: 'Marmara / Merkez' },
  { id: 'fp-7', name: 'BÜYÜKADA', lat: 40.874929, lon: 29.128295, kind: 'Şehir Hatları Vapuru', region: 'Adalar' },
  { id: 'fp-8', name: 'HEYBELİADA', lat: 40.876792, lon: 29.101551, kind: 'Şehir Hatları Vapuru', region: 'Adalar' },
  { id: 'fp-9', name: 'İSTİNYE ARABALI', lat: 41.113376, lon: 29.05679, kind: 'Arabalı Vapur', region: 'Boğaz' },
  { id: 'fp-10', name: 'ÇUBUKLU ARABALI', lat: 41.108588, lon: 29.083121, kind: 'Arabalı Vapur', region: 'Boğaz' },
];

export function registerIstanbulTransit(ctx, registry) {
  const { Cesium, viewer, scene, escapeHtml, RELIABILITY, fetchJSON } = ctx;

  // Shared live payload cache (so turning on Metrobüs + İETT together reuses 1 API request)
  let sharedTransitCache = { ts: 0, promise: null, data: null };
  let corridorCoords = null;
  let corridorPromise = null;

  async function loadCorridor() {
    if (corridorCoords) return corridorCoords;
    if (!corridorPromise) {
      corridorPromise = fetchJSON(ctx.data('istanbul-metrobus-corridor.json'), { timeoutMs: 8000 })
        .then((d) => {
          corridorCoords = Array.isArray(d?.coordinates) ? d.coordinates : [];
          return corridorCoords;
        })
        .catch(() => []);
    }
    return corridorPromise;
  }

  async function fetchLiveTransit(force = false) {
    const url = ctx.api('istanbul-transit?type=all&limit=650');
    if (!url) return null; // static mode
    const now = Date.now();
    if (!force && sharedTransitCache.data && now - sharedTransitCache.ts < 12000) {
      return sharedTransitCache.data;
    }
    if (!force && sharedTransitCache.promise) return sharedTransitCache.promise;
    sharedTransitCache.promise = fetchJSON(url, { timeoutMs: 18000 })
      .then((d) => {
        sharedTransitCache.data = d;
        sharedTransitCache.ts = Date.now();
        sharedTransitCache.promise = null;
        return d;
      })
      .catch((e) => {
        sharedTransitCache.promise = null;
        throw e;
      });
    return sharedTransitCache.promise;
  }

  function groundPos(lon, lat) {
    return Cesium.Cartesian3.fromDegrees(lon, lat, 0);
  }

  function buildGroundLinePrimitive(instances) {
    if (!instances.length) return null;
    return scene.primitives.add(new Cesium.GroundPolylinePrimitive({
      geometryInstances: instances,
      appearance: new Cesium.PolylineColorAppearance({ flat: true }),
      allowPicking: true,
    }));
  }

  // ── 1-Click "İstanbul Ulaşım" Quick-Focus Preset ────────────────────────────
  async function focusIstanbulTransit() {
    const targets = ['ist-metrobus', 'ist-iett', 'ist-rail-ferry'];
    for (const id of targets) {
      if (registry.has(id) && !registry.isEnabled(id)) {
        registry.enable(id);
      }
    }
    const is2D = ctx.state.viewMode === '2d';
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(
        ISTANBUL_VIEW.lon,
        is2D ? ISTANBUL_VIEW.lat : ISTANBUL_VIEW.lat - 0.11,
        ISTANBUL_VIEW.alt
      ),
      orientation: is2D
        ? { heading: 0, pitch: Cesium.Math.toRadians(-90), roll: 0 }
        : { heading: Cesium.Math.toRadians(12), pitch: Cesium.Math.toRadians(-48), roll: 0 },
      duration: 2.0,
    });
    ctx.toast?.('İstanbul Canlı Ulaşım: Metrobüs, İETT, Metro, Tramvay & Vapur');
  }

  // Add a compact 1-click "İstanbul Ulaşım" preset button in the topbar next to viewmode
  function mountTopbarPreset() {
    if (document.getElementById('btn-istanbul-transit')) return;
    const anchor = document.getElementById('viewmode') || document.querySelector('#topbar .controls, header');
    if (!anchor || !anchor.parentElement) return;
    const btn = document.createElement('button');
    btn.id = 'btn-istanbul-transit';
    btn.type = 'button';
    btn.className = 'ist-focus-btn';
    btn.title = 'İstanbul Canlı Ulaşım (Metrobüs · İETT · Metro · Tramvay · Vapur)';
    btn.textContent = '🚇 İstanbul Ulaşım';
    btn.style.cssText =
      'margin-left:6px;padding:4px 9px;font-size:11px;font-weight:700;letter-spacing:.03em;' +
      'border:1px solid rgba(255,176,32,.55);border-radius:6px;cursor:pointer;' +
      'background:linear-gradient(135deg,rgba(255,140,0,.24),rgba(0,229,255,.18));' +
      'color:#ffe599;backdrop-filter:blur(6px);transition:all .15s ease;';
    btn.addEventListener('mouseenter', () => {
      btn.style.borderColor = '#ffb703';
      btn.style.background = 'linear-gradient(135deg,rgba(255,140,0,.42),rgba(0,229,255,.28))';
    });
    btn.addEventListener('mouseleave', () => {
      btn.style.borderColor = 'rgba(255,176,32,.55)';
      btn.style.background = 'linear-gradient(135deg,rgba(255,140,0,.24),rgba(0,229,255,.18))';
    });
    btn.addEventListener('click', () => focusIstanbulTransit());
    anchor.insertAdjacentElement('afterend', btn);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // LAYER 1: LIVE METROBÜS (D-100 corridor snapped, articulated orange icon)
  // ═══════════════════════════════════════════════════════════════════════════
  let mbBoards = null, mbLabels = null, mbCorridorPrim = null;
  const mbById = new Map();
  let mbEntry = null;

  function ensureMbPrimitives() {
    if (!mbBoards) mbBoards = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
    if (!mbLabels) mbLabels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
  }

  async function ensureMbCorridor() {
    if (mbCorridorPrim) return;
    const coords = await loadCorridor();
    if (!coords.length) return;
    const flat = [];
    for (const c of coords) flat.push(c[0], c[1]);
    const inst = new Cesium.GeometryInstance({
      geometry: new Cesium.GroundPolylineGeometry({
        positions: Cesium.Cartesian3.fromDegreesArray(flat),
        width: 4.5,
      }),
      attributes: {
        color: Cesium.ColorGeometryInstanceAttribute.fromColor(
          Cesium.Color.fromCssColorString('#ff8c00').withAlpha(0.88)
        ),
      },
      id: { kind: 'ist-mb-corridor', key: 'd100' },
    });
    mbCorridorPrim = buildGroundLinePrimitive([inst]);
  }

  async function refreshMetrobus(force = false) {
    ensureMbPrimitives();
    await ensureMbCorridor();
    if (mbCorridorPrim) mbCorridorPrim.show = true;

    if (ctx.STATIC) {
      mbEntry?.setStatus('ok', 'METROBÜS · D-100 koridoru (canlı araçlar için Vercel API gerekir)', {
        reliabilityLabel: RELIABILITY.OPEN_DATA,
      });
      ctx.requestRender();
      return;
    }

    mbEntry?.setStatus('loading', 'METROBÜS · İETT canlı veri çekiliyor…');
    try {
      const data = await fetchLiveTransit(force);
      const list = Array.isArray(data?.metrobus) ? data.metrobus : [];
      const coords = await loadCorridor();

      mbBoards.removeAll();
      mbLabels.removeAll();
      mbById.clear();

      let snappedCount = 0;
      for (const v of list) {
        const snap = snapToCorridor(v.lon, v.lat, coords, 350);
        if (snap.snapped) snappedCount++;
        const heading = isWestboundYon(v.yon) ? (snap.bearingDeg + 180) % 360 : snap.bearingDeg;
        const rec = {
          ...v,
          rawLat: v.lat,
          rawLon: v.lon,
          lat: snap.lat,
          lon: snap.lon,
          snapped: snap.snapped,
          snapDistM: Math.round(snap.distM),
          headingDeg: Math.round(heading),
        };
        mbById.set(v.kapino, rec);

        const pos = groundPos(rec.lon, rec.lat);
        const id = { kind: 'ist-mb', key: v.kapino };

        mbBoards.add({
          position: pos,
          image: getMetrobusIcon(v.hatkodu),
          width: 34,
          height: 23,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
          eyeOffset: new Cesium.Cartesian3(0, 0, -32),
          disableDepthTestDistance: 1800,
          scaleByDistance: new Cesium.NearFarScalar(1500, 1.15, 95000, 0.55),
          id,
        });

        mbLabels.add({
          position: pos,
          text: v.hatkodu + (v.hiz != null && v.hiz > 0 ? ` · ${v.hiz}` : ''),
          font: 'bold 10px sans-serif',
          fillColor: Cesium.Color.fromCssColorString('#ffd166'),
          outlineColor: Cesium.Color.fromCssColorString('#1c1000'),
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
          pixelOffset: new Cesium.Cartesian2(0, -25),
          eyeOffset: new Cesium.Cartesian3(0, 0, -34),
          disableDepthTestDistance: 1800,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 26000),
          id,
        });
      }

      mbBoards.show = true;
      mbLabels.show = true;
      mbEntry?.setCount(list.length);
      mbEntry?.setStatus(
        'ok',
        `METROBÜS · ${list.length} canlı araç (D-100 hizalı: ${snappedCount})`,
        { reliabilityLabel: RELIABILITY.LIVE }
      );
    } catch (e) {
      mbEntry?.setStatus('err', 'METROBÜS · İETT bağlantı hatası');
      console.warn('[ist-metrobus]', e);
    }
    ctx.requestRender();
  }

  registry.registerLayer({
    id: 'ist-metrobus',
    name: 'İstanbul Metrobüs (D-100)',
    category: 'transit',
    color: '#ff8c00',
    sourceBadge: 'İBB İETT',
    reliabilityLabel: RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 25000,
    subHtml: `
      <div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin-top:4px">
        <button type="button" data-ist-focus="1" style="padding:3px 8px;font-size:10px;font-weight:700;border-radius:4px;border:1px solid rgba(255,176,32,.6);background:rgba(255,140,0,.22);color:#ffe599;cursor:pointer">
          🚇 İstanbul Ulaşım Odağı
        </button>
        <span style="font-size:10px;color:#ffb703">● Metrobüs</span>
        <span style="font-size:10px;color:#ffe14d">● İETT</span>
        <span style="font-size:10px;color:#00a8e8">● Metro</span>
        <span style="font-size:10px;color:#e63946">● Tram</span>
        <span style="font-size:10px;color:#00e5ff">● Vapur</span>
      </div>
    `,
    init(_ctx, entry) {
      mbEntry = entry;
      mountTopbarPreset();
      const wrap = document.querySelector('[data-layer-id="ist-metrobus"]');
      wrap?.querySelector('[data-ist-focus]')?.addEventListener('click', (ev) => {
        ev.preventDefault();
        focusIstanbulTransit();
      });
    },
    async enable() { await refreshMetrobus(false); },
    disable() {
      if (mbBoards) mbBoards.show = false;
      if (mbLabels) mbLabels.show = false;
      if (mbCorridorPrim) mbCorridorPrim.show = false;
      mbEntry?.setStatus('', 'METROBÜS · kapalı');
      ctx.requestRender();
    },
    async refresh() { await refreshMetrobus(true); },
    count() { return mbById.size; },
    getPosition(key) {
      const v = mbById.get(key);
      return v ? groundPos(v.lon, v.lat) : null;
    },
    search(q) {
      const needle = q.toLowerCase();
      const hits = [];
      for (const v of mbById.values()) {
        const hay = `${v.hatkodu} ${v.kapino} ${v.plaka} ${v.yon} ${v.hatad} metrobus`.toLowerCase();
        if (hay.includes(needle)) {
          hits.push({
            kind: 'ist-mb',
            key: v.kapino,
            label: `Metrobüs ${v.hatkodu} · ${v.kapino}`,
            sub: `${v.yon || v.hatad} · ${v.hiz ?? '—'} km/sa`,
            position: groundPos(v.lon, v.lat),
          });
          if (hits.length >= 10) break;
        }
      }
      return hits;
    },
    pick(kind, key) {
      if (kind === 'ist-mb-corridor') {
        return {
          kind: 'İSTANBUL METROBÜS KORİDORU · D-100',
          title: 'Beylikdüzü Sondurak – Söğütlüçeşme (D-100 / O-1)',
          sourceBadge: 'İBB İETT · D-100',
          reliabilityLabel: RELIABILITY.OPEN_DATA,
          position: groundPos(ISTANBUL_VIEW.lon, ISTANBUL_VIEW.lat),
          range: 35000,
          rows: [
            ['Güzergah', 'Beylikdüzü – Avcılar – Yenibosna – Cevizlibağ – Zincirlikuyu – 15 Temmuz Köprüsü – Söğütlüçeşme'],
            ['Canlı Araç', String(mbById.size)],
            ['Hizalama', 'Canlı GPS noktaları D-100 koridor çizgisine otomatik hizalanır (bina çakışması yok)'],
          ],
        };
      }
      if (kind !== 'ist-mb') return null;
      const v = mbById.get(key);
      if (!v) return null;
      return {
        kind: 'CANLI METROBÜS · İBB İETT',
        title: `${v.hatkodu} · ${v.kapino}`,
        sourceBadge: 'İBB İETT',
        reliabilityLabel: RELIABILITY.LIVE,
        position: groundPos(v.lon, v.lat),
        range: 2500,
        trackRange: 1800,
        trackable: true,
        rows: [
          ['Hat Kodu', escapeHtml(v.hatkodu)],
          ['Güzergah', escapeHtml(v.hatad || '—')],
          ['Yön', escapeHtml(v.yon || '—')],
          ['Kapı No', escapeHtml(v.kapino)],
          ['Plaka', escapeHtml(v.plaka || '—')],
          ['Hız', v.hiz != null ? `${v.hiz} km/sa` : '—'],
          ['Koridor Hizalama', v.snapped ? `D-100 üzerinde (GPS sapması ${v.snapDistM} m)` : `Ham GPS (${v.snapDistM} m)`],
          ['Yakın Durak Kodu', escapeHtml(v.yakinDurak || '—')],
          ['Son Güncelleme (TSİ)', escapeHtml(v.saat || '—')],
          ['Konum', `${v.lat.toFixed(5)}, ${v.lon.toFixed(5)}`],
        ],
      };
    },
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // LAYER 2: LIVE İETT BUSES (yellow/gold city bus icons)
  // ═══════════════════════════════════════════════════════════════════════════
  let busBoards = null, busLabels = null;
  const busById = new Map();
  let busEntry = null;
  let busMovingOnly = false;

  function ensureBusPrimitives() {
    if (!busBoards) busBoards = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
    if (!busLabels) busLabels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
  }

  async function refreshBuses(force = false) {
    ensureBusPrimitives();
    if (ctx.STATIC) {
      busEntry?.setStatus('ok', 'İETT · Canlı filo verisi Vercel API üzerinde çalışır', {
        reliabilityLabel: RELIABILITY.OPEN_DATA,
      });
      return;
    }

    busEntry?.setStatus('loading', 'İETT · Canlı otobüs filosu çekiliyor…');
    try {
      const data = await fetchLiveTransit(force);
      const raw = Array.isArray(data?.buses) ? data.buses : [];
      const list = busMovingOnly ? raw.filter((b) => b.hiz > 0) : raw;

      busBoards.removeAll();
      busLabels.removeAll();
      busById.clear();

      for (const b of list) {
        const key = b.kapino + ':' + b.lat;
        busById.set(key, b);
        const pos = groundPos(b.lon, b.lat);
        const id = { kind: 'ist-bus', key };
        const moving = b.hiz > 0;

        busBoards.add({
          position: pos,
          image: getBusIcon(moving),
          width: moving ? 22 : 18,
          height: moving ? 19 : 16,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
          eyeOffset: new Cesium.Cartesian3(0, 0, -24),
          disableDepthTestDistance: 1200,
          scaleByDistance: new Cesium.NearFarScalar(1200, 1.15, 70000, 0.45),
          id,
        });

        busLabels.add({
          position: pos,
          text: b.kapino + (moving ? ` · ${b.hiz}` : ''),
          font: 'bold 9.5px sans-serif',
          fillColor: Cesium.Color.fromCssColorString('#ffe566'),
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2.5,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
          pixelOffset: new Cesium.Cartesian2(0, -21),
          eyeOffset: new Cesium.Cartesian3(0, 0, -26),
          disableDepthTestDistance: 1200,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 9500),
          id,
        });
      }

      busBoards.show = true;
      busLabels.show = true;
      busEntry?.setCount(list.length);
      const totalStr = data?.busTotalFleet ? ` / ${data.busTotalFleet.toLocaleString('tr-TR')} filo` : '';
      busEntry?.setStatus(
        'ok',
        `İETT · ${list.length} canlı otobüs (${data?.busMovingCount ?? 0} hareketli${totalStr})`,
        { reliabilityLabel: RELIABILITY.LIVE }
      );
    } catch (e) {
      busEntry?.setStatus('err', 'İETT · Filo bağlantı hatası');
      console.warn('[ist-iett]', e);
    }
    ctx.requestRender();
  }

  registry.registerLayer({
    id: 'ist-iett',
    name: 'İstanbul İETT Otobüsleri',
    category: 'transit',
    color: '#ffd000',
    sourceBadge: 'İBB İETT',
    reliabilityLabel: RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 30000,
    subHtml: `
      <label style="display:flex;align-items:center;gap:5px;font-size:10px;color:#cbd5e1;margin-top:3px;cursor:pointer">
        <input type="checkbox" data-bus-moving="1" /> Yalnızca hareketli otobüsler (Hız &gt; 0)
      </label>
    `,
    init(_ctx, entry) {
      busEntry = entry;
      const wrap = document.querySelector('[data-layer-id="ist-iett"]');
      const cb = wrap?.querySelector('[data-bus-moving]');
      cb?.addEventListener('change', () => {
        busMovingOnly = !!cb.checked;
        if (entry.enabled) refreshBuses(false);
      });
    },
    async enable() { await refreshBuses(false); },
    disable() {
      if (busBoards) busBoards.show = false;
      if (busLabels) busLabels.show = false;
      busEntry?.setStatus('', 'İETT · kapalı');
      ctx.requestRender();
    },
    async refresh() { await refreshBuses(true); },
    count() { return busById.size; },
    getPosition(key) {
      const b = busById.get(key);
      return b ? groundPos(b.lon, b.lat) : null;
    },
    search(q) {
      const needle = q.toLowerCase();
      const hits = [];
      for (const [key, b] of busById.entries()) {
        const hay = `${b.kapino} ${b.plaka} ${b.operator} ${b.garaj} iett otobus`.toLowerCase();
        if (hay.includes(needle)) {
          hits.push({
            kind: 'ist-bus',
            key,
            label: `İETT ${b.kapino}`,
            sub: `${b.plaka || b.operator} · ${b.hiz} km/sa`,
            position: groundPos(b.lon, b.lat),
          });
          if (hits.length >= 10) break;
        }
      }
      return hits;
    },
    pick(kind, key) {
      if (kind !== 'ist-bus') return null;
      const b = busById.get(key);
      if (!b) return null;
      return {
        kind: 'CANLI İETT OTOBÜSÜ · İBB',
        title: `İETT · ${b.kapino}`,
        sourceBadge: 'İBB İETT',
        reliabilityLabel: RELIABILITY.LIVE,
        position: groundPos(b.lon, b.lat),
        range: 2200,
        trackRange: 1500,
        trackable: true,
        rows: [
          ['Kapı No', escapeHtml(b.kapino)],
          ['Operatör', escapeHtml(b.operator || 'İETT')],
          ['Plaka', escapeHtml(b.plaka || '—')],
          ['Garaj', escapeHtml(b.garaj || '—')],
          ['Hız', `${b.hiz} km/sa`],
          ['Son Güncelleme (TSİ)', escapeHtml(b.saat || '—')],
          ['Konum', `${b.lat.toFixed(5)}, ${b.lon.toFixed(5)}`],
        ],
      };
    },
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // LAYER 3: İBB METRO, TRAMVAY, MARMARAY & ŞEHİR HATLARI VAPUR / İSKELE
  // ═══════════════════════════════════════════════════════════════════════════
  let railLinePrim = null, ferryLinePrim = null, stationBoards = null, stationLabels = null;
  let railLoaded = false;
  const railById = new Map();
  const stationById = new Map();
  const pierById = new Map();
  const ferryRouteById = new Map();
  const metroLiveStatus = new Map();
  let rfEntry = null;

  function setRailFerryVisible(on) {
    if (railLinePrim) railLinePrim.show = on;
    if (ferryLinePrim) ferryLinePrim.show = on;
    if (stationBoards) stationBoards.show = on;
    if (stationLabels) stationLabels.show = on;
    ctx.requestRender();
  }

  // Prevent double-drawing with legacy #l-rail layer in extras.js
  function disableLegacyRailIfActive() {
    const legacy = document.getElementById('l-rail');
    if (legacy && legacy.checked) {
      legacy.checked = false;
      legacy.dispatchEvent(new Event('change'));
    }
  }

  async function loadRailAndFerry() {
    if (railLoaded) {
      disableLegacyRailIfActive();
      setRailFerryVisible(true);
      rfEntry?.setStatus(
        'ok',
        `RAYLI & VAPUR · ${railById.size} hat, ${stationById.size} istasyon, ${pierById.size} iskele (Referans)`,
        { reliabilityLabel: RELIABILITY.OPEN_DATA }
      );
      return;
    }

    disableLegacyRailIfActive();
    rfEntry?.setStatus('loading', 'RAYLI & VAPUR · İBB açık veri yükleniyor…');

    try {
      const infraUrl = ctx.api('istanbul-transit?type=infra');
      const [linesGeo, stationsGeo, infra] = await Promise.all([
        fetchJSON(ctx.data('ibb-rayli-hatlar.geojson'), { timeoutMs: 12000 }),
        fetchJSON(ctx.data('ibb-rayli-istasyonlar.geojson'), { timeoutMs: 12000 }),
        infraUrl ? fetchJSON(infraUrl, { timeoutMs: 12000 }).catch(() => null) : Promise.resolve(null),
      ]);

      if (Array.isArray(infra?.metroLines)) {
        for (const ml of infra.metroLines) {
          if (ml.code) metroLiveStatus.set(ml.code.toUpperCase(), ml);
        }
      }

      // 1. Ground-clamped İBB Rail Polylines (Metro, Tramvay, Marmaray, Füniküler)
      const railInstances = [];
      (linesGeo?.features || []).forEach((f, idx) => {
        const p = f.properties || {};
        const name = p.PROJE_AD_KISA || p.HAT_ADI || p.PROJE_ADI || `Hat ${idx + 1}`;
        const kind = p.PROJE_TURU || 'Metro';
        const built = p.PROJE_ASAMA !== 'İnşaat Aşamasında';
        const hex = railColorFor(name, kind);
        const col = Cesium.Color.fromCssColorString(hex).withAlpha(built ? 0.92 : 0.42);
        const key = 'r-' + idx;
        railById.set(key, { name, kind, phase: p.PROJE_ASAMA || 'Mevcut', lengthKm: p.UZUNLUK, color: hex, code: lineCodeFromName(name) });

        const parts = f.geometry?.type === 'LineString'
          ? [f.geometry.coordinates]
          : (f.geometry?.coordinates || []);
        for (const part of parts) {
          if (!Array.isArray(part) || part.length < 2) continue;
          const flat = [];
          for (const pt of part) {
            if (Array.isArray(pt) && pt.length >= 2) flat.push(pt[0], pt[1]);
          }
          if (flat.length < 4) continue;
          railInstances.push(new Cesium.GeometryInstance({
            geometry: new Cesium.GroundPolylineGeometry({
              positions: Cesium.Cartesian3.fromDegreesArray(flat),
              width: built ? 3.5 : 2.0,
            }),
            attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(col) },
            id: { kind: 'ist-rail', key },
          }));
        }
      });
      railLinePrim = buildGroundLinePrimitive(railInstances);

      // 2. Ground-clamped Sea-Corridor Şehir Hatları Ferry Routes
      const FALLBACK_FERRY_ROUTES = [
        { id: 'sh-kadikoy-eminonu', name: 'Kadıköy – Karaköy – Eminönü', kind: 'Vapur Hattı', color: '#00e5ff', coords: [[29.0217,40.9916],[29.013,40.9975],[29.001,41.0065],[28.99,41.014],[28.981,41.0195],[28.9768,41.0215],[28.9762,41.017]] },
        { id: 'sh-kadikoy-besiktas', name: 'Kadıköy – Beşiktaş', kind: 'Vapur Hattı', color: '#00d2ff', coords: [[29.0217,40.9916],[29.014,41.001],[29.0075,41.0145],[29.0055,41.029],[29.0073,41.041]] },
        { id: 'sh-uskudar-besiktas', name: 'Üsküdar – Beşiktaş', kind: 'Vapur Hattı', color: '#38bdf8', coords: [[29.0152,41.0276],[29.011,41.0335],[29.0073,41.041]] },
        { id: 'sh-uskudar-kabatas', name: 'Üsküdar – Kabataş', kind: 'Vapur Hattı', color: '#38bdf8', coords: [[29.0152,41.0276],[29.005,41.0305],[28.9943,41.0328]] },
        { id: 'sh-uskudar-eminonu', name: 'Üsküdar – Eminönü', kind: 'Vapur Hattı', color: '#22d3ee', coords: [[29.0152,41.0276],[29.002,41.023],[28.989,41.0195],[28.9762,41.017]] },
        { id: 'sh-adalar', name: 'Kabataş – Kadıköy – Adalar', kind: 'Adalar Hattı', color: '#00f0ff', coords: [[28.9943,41.0328],[29.005,41.012],[29.0217,40.9916],[29.018,40.97],[29.035,40.935],[29.0555,40.9106],[29.0704,40.8811],[29.1016,40.8768],[29.1283,40.8749]] },
      ];
      const ferryRoutes = Array.isArray(infra?.ferryRoutes) && infra.ferryRoutes.length ? infra.ferryRoutes : FALLBACK_FERRY_ROUTES;
      const ferryInstances = [];
      for (const fr of ferryRoutes) {
        ferryRouteById.set(fr.id, fr);
        const flat = [];
        for (const c of fr.coords || []) flat.push(c[0], c[1]);
        if (flat.length < 4) continue;
        ferryInstances.push(new Cesium.GeometryInstance({
          geometry: new Cesium.GroundPolylineGeometry({
            positions: Cesium.Cartesian3.fromDegreesArray(flat),
            width: 3.0,
          }),
          attributes: {
            color: Cesium.ColorGeometryInstanceAttribute.fromColor(
              Cesium.Color.fromCssColorString(fr.color || '#00e5ff').withAlpha(0.82)
            ),
          },
          id: { kind: 'ist-ferry-route', key: fr.id },
        }));
      }
      ferryLinePrim = buildGroundLinePrimitive(ferryInstances);

      // 3. Distinct Icons for Stations (Metro "M" / Tramvay pantograph) & Şehir Hatları Piers (Vapur boat)
      stationBoards = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
      stationLabels = scene.primitives.add(new Cesium.LabelCollection({ scene }));

      (stationsGeo?.features || []).forEach((f, idx) => {
        const coords = f.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) return;
        const [lon, lat] = coords;
        const p = f.properties || {};
        const name = p.ISTASYON || p.ADI || `İstasyon ${idx + 1}`;
        const line = p.PROJE_ADI || '';
        const kind = p.HAT_TURU || 'Metro';
        const phase = p.PROJE_ASAMA || 'Mevcut';
        const hex = railColorFor(line, kind);
        const isTram = /tramvay/i.test(kind) || /\bT\d\b/i.test(line);
        const isMarmaray = /marmaray|banliyö/i.test(kind + ' ' + line);
        const letter = isMarmaray ? 'B' : (/füniküler|teleferik/i.test(kind) ? 'F' : 'M');
        const key = 'st-' + idx;
        stationById.set(key, { name, line, kind, phase, lat, lon, color: hex });

        const pos = groundPos(lon, lat);
        const id = { kind: 'ist-station', key };

        stationBoards.add({
          position: pos,
          image: isTram ? getTramIcon(hex) : getMetroIcon(hex, letter),
          width: isTram ? 18 : 16,
          height: isTram ? 18 : 16,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
          eyeOffset: new Cesium.Cartesian3(0, 0, -18),
          disableDepthTestDistance: 900,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 32000),
          scaleByDistance: new Cesium.NearFarScalar(1500, 1.2, 30000, 0.55),
          id,
        });

        stationLabels.add({
          position: pos,
          text: name,
          font: 'bold 9.5px sans-serif',
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2.5,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
          pixelOffset: new Cesium.Cartesian2(0, -19),
          eyeOffset: new Cesium.Cartesian3(0, 0, -20),
          disableDepthTestDistance: 900,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 8000),
          id,
        });
      });

      const piers = Array.isArray(infra?.piers) && infra.piers.length ? infra.piers : FALLBACK_PIERS;
      for (const pr of piers) {
        pierById.set(pr.id, pr);
        const pos = groundPos(pr.lon, pr.lat);
        const id = { kind: 'ist-pier', key: pr.id };
        const isCar = /arabalı/i.test(pr.kind || pr.name);

        stationBoards.add({
          position: pos,
          image: getFerryIcon(isCar),
          width: 24,
          height: 21,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
          eyeOffset: new Cesium.Cartesian3(0, 0, -22),
          disableDepthTestDistance: 1200,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 65000),
          scaleByDistance: new Cesium.NearFarScalar(1500, 1.15, 55000, 0.55),
          id,
        });

        stationLabels.add({
          position: pos,
          text: pr.name,
          font: 'bold 10px sans-serif',
          fillColor: Cesium.Color.fromCssColorString('#7df9ff'),
          outlineColor: Cesium.Color.fromCssColorString('#031826'),
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
          pixelOffset: new Cesium.Cartesian2(0, -22),
          eyeOffset: new Cesium.Cartesian3(0, 0, -24),
          disableDepthTestDistance: 1200,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 16000),
          id,
        });
      }

      railLoaded = true;
      rfEntry?.setCount(railById.size + pierById.size);
      rfEntry?.setStatus(
        'ok',
        `RAYLI & VAPUR · ${railById.size} hat, ${stationById.size} istasyon, ${pierById.size} iskele (İBB Referans)`,
        { reliabilityLabel: RELIABILITY.OPEN_DATA }
      );
    } catch (e) {
      rfEntry?.setStatus('err', 'RAYLI & VAPUR · İBB veri yükleme hatası');
      console.warn('[ist-rail-ferry]', e);
    }
    ctx.requestRender();
  }

  registry.registerLayer({
    id: 'ist-rail-ferry',
    name: 'İstanbul Metro, Tramvay & Vapur',
    category: 'transit',
    color: '#00e5ff',
    sourceBadge: 'İBB Açık Veri · Şehir Hatları',
    reliabilityLabel: RELIABILITY.OPEN_DATA,
    defaultOn: false,
    mobileDefault: false,
    init(_ctx, entry) {
      rfEntry = entry;
      // Keep layers cleanly rendered across 3D / 2D / 2.5D mode transitions
      ctx.on('viewmode:change', () => ctx.requestRender());
    },
    async enable() { await loadRailAndFerry(); },
    disable() {
      setRailFerryVisible(false);
      rfEntry?.setStatus('', 'RAYLI & VAPUR · kapalı');
    },
    count() { return railById.size + pierById.size; },
    getPosition(key) {
      const s = stationById.get(key) || pierById.get(key);
      return s ? groundPos(s.lon, s.lat) : null;
    },
    search(q) {
      const needle = q.toLowerCase();
      const hits = [];
      for (const [key, pr] of pierById.entries()) {
        if (`${pr.name} ${pr.region} vapur iskele feribot`.toLowerCase().includes(needle)) {
          hits.push({
            kind: 'ist-pier',
            key,
            label: `Vapur İskelesi · ${pr.name}`,
            sub: `${pr.kind} · ${pr.region}`,
            position: groundPos(pr.lon, pr.lat),
          });
          if (hits.length >= 6) break;
        }
      }
      for (const [key, st] of stationById.entries()) {
        if (`${st.name} ${st.line} ${st.kind} metro tramvay marmaray`.toLowerCase().includes(needle)) {
          hits.push({
            kind: 'ist-station',
            key,
            label: `${st.kind} · ${st.name}`,
            sub: st.line,
            position: groundPos(st.lon, st.lat),
          });
          if (hits.length >= 12) break;
        }
      }
      return hits;
    },
    pick(kind, key) {
      if (kind === 'ist-rail') {
        const r = railById.get(key);
        if (!r) return null;
        const live = r.code ? metroLiveStatus.get(r.code) : null;
        return {
          kind: `İBB RAYLI SİSTEM · ${r.kind.toUpperCase()}`,
          title: r.name,
          sourceBadge: 'İBB Açık Veri · Referans',
          reliabilityLabel: RELIABILITY.OPEN_DATA,
          rows: [
            ['Tür', escapeHtml(r.kind)],
            ['Hat Kodu', escapeHtml(r.code || '—')],
            ['Durum', live ? (live.active ? 'Aktif Seferde (Metro İstanbul)' : 'Kapalı') : escapeHtml(r.phase)],
            ['Sefer Saatleri', live && live.firstTime ? `${escapeHtml(live.firstTime)} – ${escapeHtml(live.lastTime)}` : '—'],
            ['Uzunluk', r.lengthKm ? `${r.lengthKm} km` : '—'],
            ['Veri Notu', 'Resmi İBB raylı hat geometrisi (statik referans)'],
          ],
        };
      }
      if (kind === 'ist-station') {
        const s = stationById.get(key);
        if (!s) return null;
        return {
          kind: `İBB İSTASYON · ${s.kind.toUpperCase()}`,
          title: s.name,
          sourceBadge: 'İBB Açık Veri · Referans',
          reliabilityLabel: RELIABILITY.OPEN_DATA,
          position: groundPos(s.lon, s.lat),
          range: 2500,
          rows: [
            ['Hat', escapeHtml(s.line || '—')],
            ['Tür', escapeHtml(s.kind)],
            ['Aşama', escapeHtml(s.phase)],
            ['Konum', `${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}`],
          ],
        };
      }
      if (kind === 'ist-pier') {
        const p = pierById.get(key);
        if (!p) return null;
        return {
          kind: 'ŞEHİR HATLARI · VAPUR İSKELESİ',
          title: p.name,
          sourceBadge: 'İBB Şehir Hatları · Referans',
          reliabilityLabel: RELIABILITY.OPEN_DATA,
          position: groundPos(p.lon, p.lat),
          range: 3000,
          rows: [
            ['Hizmet Türü', escapeHtml(p.kind)],
            ['Bölge', escapeHtml(p.region)],
            ['Konum', `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`],
            ['Veri Notu', 'İBB Açık Veri resmi iskele konumu (referans)'],
          ],
        };
      }
      if (kind === 'ist-ferry-route') {
        const fr = ferryRouteById.get(key);
        if (!fr) return null;
        const mid = fr.coords[Math.floor(fr.coords.length / 2)] || [ISTANBUL_VIEW.lon, ISTANBUL_VIEW.lat];
        return {
          kind: 'ŞEHİR HATLARI · DENİZ HATTI',
          title: fr.name,
          sourceBadge: 'İBB Şehir Hatları · Referans',
          reliabilityLabel: RELIABILITY.OPEN_DATA,
          position: groundPos(mid[0], mid[1]),
          range: 12000,
          rows: [
            ['Hat Türü', escapeHtml(fr.kind)],
            ['Deniz Koridoru', 'Boğaz / Haliç / Marmara açık su rotası (kara/bina kesişimi yok)'],
            ['Veri Notu', 'Referans deniz güzergahı'],
          ],
        };
      }
      return null;
    },
  });
}
