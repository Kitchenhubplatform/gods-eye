// AeroSat Layer 2: Turkish Satellites (TÜRKSAT, GÖKTÜRK, İMECE, RASAT, Plan-S/Connecta, Fergani, etc.) & ISS
// Data source: CelesTrak TLE (/api/tle proxy + direct CelesTrak fallback, 2h cache compliant) + SGP4 via satellite.js

import {
  twoline2satrec,
  propagate,
  gstime,
  eciToEcf,
  eciToGeodetic,
  degreesLat,
  degreesLong,
} from 'satellite.js';
import { enterOrbitRideMode, exitCockpitHud } from './cockpitHud.js';

// Verified NORAD IDs for ISS + key Turkish satellites (supplemented by strict live TLE name matching)
const KNOWN_NORAD = new Map([
  ['25544', { role: 'Uzay İstasyonu (ISS)', prominent: true }],
  ['33056', { role: 'Haberleşme (TÜRKSAT 3A · GEO 42°E)', prominent: true }],
  ['39522', { role: 'Haberleşme (TÜRKSAT 4A · GEO 42°E)', prominent: true }],
  ['40984', { role: 'Haberleşme (TÜRKSAT 4B · GEO 50°E)', prominent: true }],
  ['47306', { role: 'Haberleşme (TÜRKSAT 5A · GEO 31°E)', prominent: true }],
  ['50212', { role: 'Haberleşme (TÜRKSAT 5B · GEO 42°E)', prominent: true }],
  ['60233', { role: 'Yerli Haberleşme (TÜRKSAT 6A · GEO 42°E)', prominent: true }],
  ['37791', { role: 'Yer Gözlem (RASAT · LEO)', prominent: false }],
  ['39030', { role: 'Keşif & Gözlem (GÖKTÜRK-2 · LEO)', prominent: true }],
  ['41875', { role: 'Yüksek Çöz. Gözlem (GÖKTÜRK-1A · LEO)', prominent: true }],
  ['56178', { role: 'Yerli Sub-Metre Gözlem (İMECE · LEO)', prominent: true }],
  ['35935', { role: 'Küp Uydu (İTÜpSAT1)', prominent: false }],
  ['51069', { role: 'Küp Uydu (Grizu-263A)', prominent: false }],
]);

const TR_NAME_RX = /^(TURKSAT|TÜRKSAT|GOKTURK|GÖKTÜRK|IMECE|İMECE|RASAT|BILSAT|ITUPSAT|GRIZU|CONNECTA|FGN-|FERGANI|KILICSAT|ASELSAT|LAGARI|HAVELSAT|TAUSAT|PLAN-S)/i;

function classifyMission(id, name) {
  if (KNOWN_NORAD.has(id)) return KNOWN_NORAD.get(id).role;
  const u = name.toUpperCase();
  if (u.includes('TURKSAT')) return 'Haberleşme (TÜRKSAT)';
  if (u.includes('GOKTURK') || u.includes('IMECE') || u.includes('RASAT')) return 'Yer Gözlem (LEO)';
  if (u.includes('CONNECTA') || u.includes('PLAN-S')) return 'IoT Takımyıldızı (Plan-S)';
  if (u.includes('FGN') || u.includes('FERGANI')) return 'Yörünge / Konumlama (Fergani)';
  return 'Türk Uydusu';
}

function classifyCategory(id, name, isIss) {
  if (isIss || id === '25544') return 'station';
  const u = name.toUpperCase();
  if (u.includes('TURKSAT') || u.includes('TÜRKSAT')) return 'comms';
  if (u.includes('GOKTURK') || u.includes('GÖKTÜRK') || u.includes('IMECE') || u.includes('İMECE') || u.includes('RASAT') || u.includes('BILSAT')) return 'eo';
  return 'iot';
}

// Tactical corner-bracket [ ] reticle billboard (satellites.webp style), cached per color.
const reticleCache = new Map();
function reticleIcon(colorCss, small = false) {
  const key = `${colorCss}|${small ? 1 : 0}`;
  if (reticleCache.has(key)) return reticleCache.get(key);
  const sw = small ? 2.2 : 2.6;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">`
    + `<g fill="none" stroke="${colorCss}" stroke-width="${sw}" stroke-linecap="square">`
    + `<path d="M6 16 V6 H16"/><path d="M32 6 H42 V16"/><path d="M42 32 V42 H32"/><path d="M16 42 H6 V32"/>`
    + `</g>`
    + `<circle cx="24" cy="24" r="${small ? 2.2 : 3}" fill="${colorCss}"/>`
    + `<circle cx="24" cy="24" r="7" fill="none" stroke="${colorCss}" stroke-opacity="0.45" stroke-width="1"/>`
    + `</svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  reticleCache.set(key, url);
  return url;
}

const GEO_BELT_MAX = 120;

// Parse ALL objects from the CelesTrak GEO group (real TLEs), keep geostationary-period orbits.
function parseGeoBeltTLE(text, outMap, skipIds) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  for (let i = 0; i + 2 < lines.length; i += 3) {
    const name = lines[i].trim();
    const l1 = lines[i + 1];
    const l2 = lines[i + 2];
    if (!l1?.startsWith('1 ') || !l2?.startsWith('2 ')) continue;
    const id = l1.slice(2, 7).trim();
    if (outMap.has(id) || skipIds?.has(id)) continue;
    try {
      const rec = twoline2satrec(l1, l2);
      const periodMin = (2 * Math.PI) / rec.no;
      if (!(periodMin > 1380 && periodMin < 1500)) continue; // geosynchronous belt only
      outMap.set(id, {
        id,
        name,
        rec,
        isIss: false,
        isGeoBelt: true,
        role: 'GEO Kuşağı (CelesTrak GEO)',
        cat: 'geo',
        prominent: false,
        epoch: parseTleEpoch(l1),
        inclinationDeg: rec.inclo * (180 / Math.PI),
        periodMin,
      });
    } catch {
      // skip malformed
    }
  }
}

function orbitClass(altKm) {
  if (altKm == null) return '—';
  if (altKm < 2000) return 'LEO';
  if (altKm < 30000) return 'MEO';
  if (altKm < 40000) return 'GEO';
  return 'HEO';
}

function parseTleEpoch(line1) {
  try {
    const yr2 = parseInt(line1.slice(18, 20), 10);
    const dayOfYear = parseFloat(line1.slice(20, 32));
    if (!Number.isFinite(yr2) || !Number.isFinite(dayOfYear)) return '—';
    const year = yr2 < 57 ? 2000 + yr2 : 1900 + yr2;
    const d = new Date(Date.UTC(year, 0, 1) + (dayOfYear - 1) * 86400000);
    return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  } catch {
    return '—';
  }
}

function parseFilteredTLE(text, outMap) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  for (let i = 0; i + 2 < lines.length; i += 3) {
    const name = lines[i].trim();
    const l1 = lines[i + 1];
    const l2 = lines[i + 2];
    if (!l1?.startsWith('1 ') || !l2?.startsWith('2 ')) continue;
    const id = l1.slice(2, 7).trim();
    const isIss = id === '25544' || /^ISS \(ZARYA\)$/i.test(name);
    const isTr = KNOWN_NORAD.has(id) || TR_NAME_RX.test(name);
    if (!isIss && !isTr) continue;
    if (outMap.has(id)) continue;
    try {
      const rec = twoline2satrec(l1, l2);
      outMap.set(id, {
        id,
        name,
        l1,
        l2,
        rec,
        isIss,
        role: classifyMission(id, name),
        cat: classifyCategory(id, name, isIss),
        prominent: isIss || (KNOWN_NORAD.get(id)?.prominent ?? false),
        epoch: parseTleEpoch(l1),
        inclinationDeg: rec.inclo * (180 / Math.PI),
        periodMin: (2 * Math.PI) / rec.no,
      });
    } catch {
      // skip malformed TLE record
    }
  }
}

export function registerTurkishSats(ctx, registry) {
  const { Cesium, scene, fmt, timeStr, escapeHtml, RELIABILITY } = ctx;
  const LAYER_ID = 'aerosat-trsats';
  const PICK_KIND = 'aerosat-trsat';

  const points = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
  const geoPoints = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
  const labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
  const orbitLines = scene.primitives.add(new Cesium.PolylineCollection());

  const satMap = new Map(); // noradId -> record
  let layerEnabled = false;
  let showOrbits = true;
  let categoryFilter = 'all'; // 'all' | 'comms' | 'eo' | 'iot' | 'station'
  let propTimer = null;
  let lastVia = 'proxy';
  let showGeoBelt = false;
  let geoText = null;
  const geoBelt = new Map(); // noradId -> GEO belt record

  const ISS_COLOR = Cesium.Color.fromCssColorString('#00e5ff');
  const TR_LEO_COLOR = Cesium.Color.fromCssColorString('#ff4d5e');
  const TR_GEO_COLOR = Cesium.Color.fromCssColorString('#ffd166');
  // Mission category colors: cyan ISS/stations, gold TÜRKSAT GEO, emerald EO, violet IoT
  const CAT_CSS = Object.freeze({ station: '#00e5ff', comms: '#ffd166', eo: '#3dff9a', iot: '#b98cff', geo: '#8fd3ff' });

  async function fetchGroupTLE(group) {
    const valid = (t) => t && /\n1 \d/.test(t);
    const attempts = [
      ...(ctx.STATIC ? [] : [['proxy', `/api/tle?group=${group}`]]),
      ['direct', `https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=tle`],
      ['snapshot', `${ctx.BASE}tle/${group}.txt`],
    ];
    for (const [via, url] of attempts) {
      let res;
      try {
        res = await ctx.fetchText(url, {
        timeoutMs: 22000,
        retries: 0,
        cacheKey: `aerosat-tle:${group}`,
        cacheTtlMs: 2 * 60 * 60 * 1000, // Respect CelesTrak 2h policy
        source: `celestrak-${group}`,
      });
      } catch {
        continue; // fetchText throws on HTTP errors (e.g. proxy 502 / CelesTrak 403) → try next source
      }
      if (res.ok && valid(res.data)) return { text: res.data, via };
    }
    return null;
  }

  function satCss(s) {
    if (s.isGeoBelt) return CAT_CSS.geo;
    if (s.isIss || s.cat === 'station') return CAT_CSS.station;
    return CAT_CSS[s.cat] || '#ff4d5e';
  }

  function satColor(s) {
    return Cesium.Color.fromCssColorString(satCss(s));
  }

  function baseScale(s) {
    if (s.isGeoBelt) return 0.42;
    if (s.isIss) return 0.78;
    return s.prominent ? 0.66 : 0.52;
  }

  function findSat(key) {
    return satMap.get(key) || geoBelt.get(key) || null;
  }

  function buildOrbitSegments(sat, now) {
    const is2D = ctx.state.viewMode !== '3d';
    const gmst = gstime(now);
    const periodMin = Math.min(sat.periodMin || 95, 1440);
    const steps = sat.cls === 'GEO' ? 96 : 180;
    const segments = [[]];
    let prevLon = null;

    for (let i = 0; i <= steps; i++) {
      const t = new Date(now.getTime() + (i / steps) * periodMin * 60000);
      const pv = propagate(sat.rec, t);
      if (!pv?.position || typeof pv.position === 'boolean') continue;

      if (is2D) {
        const geo = eciToGeodetic(pv.position, gstime(t));
        const lon = degreesLong(geo.longitude);
        const lat = degreesLat(geo.latitude);
        const altM = Math.max(0, geo.height * 1000);
        if (prevLon != null && Math.abs(lon - prevLon) > 180) {
          segments.push([]);
        }
        segments[segments.length - 1].push(Cesium.Cartesian3.fromDegrees(lon, lat, altM));
        prevLon = lon;
      } else {
        const e = eciToEcf(pv.position, gmst);
        segments[0].push(new Cesium.Cartesian3(e.x * 1000, e.y * 1000, e.z * 1000));
      }
    }
    return segments.filter((seg) => seg.length >= 2);
  }

  function redrawOrbits() {
    orbitLines.removeAll();
    if (!layerEnabled || !showOrbits) return;
    const now = new Date();
    const sel = ctx.selection?.getSelected();
    const selId = sel?.kind === PICK_KIND ? sel.key : null;

    for (const s of satMap.values()) {
      if (s.dead) continue;
      const isSelected = s.id === selId;
      // Draw orbits for ISS, selected satellite, and prominent Turkish LEO satellites;
      // for GEO satellites (TÜRKSAT), draw nadir beam to Earth surface (plus full orbit only if selected).
      if (s.cls === 'GEO') {
        if (Number.isFinite(s.lon) && Number.isFinite(s.lat) && Number.isFinite(s.alt)) {
          const ground = Cesium.Cartesian3.fromDegrees(s.lon, s.lat, 0);
          const satPos = Cesium.Cartesian3.fromDegrees(s.lon, s.lat, s.alt * 1000);
          orbitLines.add({
            positions: [ground, satPos],
            width: isSelected ? 2.0 : 1.1,
            material: Cesium.Material.fromType('Color', {
              color: TR_GEO_COLOR.withAlpha(isSelected ? 0.9 : 0.45),
            }),
          });
        }
        if (!isSelected) continue;
      } else if (!s.isIss && !isSelected && !s.prominent) {
        continue;
      }

      const col = satColor(s).withAlpha(isSelected ? 0.95 : s.isIss ? 0.72 : 0.48);
      const width = isSelected ? 2.4 : s.isIss ? 1.8 : 1.2;
      for (const seg of buildOrbitSegments(s, now)) {
        orbitLines.add({
          positions: seg,
          width,
          material: Cesium.Material.fromType('Color', { color: col }),
        });
      }
    }
    ctx.requestRender();
  }

  function stepPositions() {
    if (!layerEnabled || !satMap.size) return;
    const now = new Date();
    const gmst = gstime(now);
    const is2D = ctx.state.viewMode !== '3d';
    const sel = ctx.selection?.getSelected();

    const allSats = showGeoBelt ? [...satMap.values(), ...geoBelt.values()] : [...satMap.values()];
    for (const s of allSats) {
      const pv = propagate(s.rec, now);
      if (!pv || !pv.position || typeof pv.position === 'boolean') {
        s.dead = true;
        if (s.pt) s.pt.show = false;
        if (s.lbl) s.lbl.show = false;
        continue;
      }
      const geo = eciToGeodetic(pv.position, gmst);
      s.alt = geo.height;
      s.lat = degreesLat(geo.latitude);
      s.lon = degreesLong(geo.longitude);
      s.cls = orbitClass(s.alt);
      const v = pv.velocity;
      s.speed = v ? Math.hypot(v.x, v.y, v.z) : null;
      s.dead = false;

      let pos;
      if (is2D) {
        pos = Cesium.Cartesian3.fromDegrees(s.lon, s.lat, Math.max(0, s.alt * 1000));
      } else {
        const ecf = eciToEcf(pv.position, gmst);
        pos = new Cesium.Cartesian3(ecf.x * 1000, ecf.y * 1000, ecf.z * 1000);
      }

      const isSel = sel?.kind === PICK_KIND && sel.key === s.id;
      s.pt.position = pos;
      s.pt.color = Cesium.Color.WHITE;
      const matchCat = s.isGeoBelt
        ? showGeoBelt && (categoryFilter === 'all' || categoryFilter === 'comms')
        : (categoryFilter === 'all' || s.cat === categoryFilter);
      s.pt.show = matchCat;
      if (s.lbl) {
        s.lbl.position = pos;
        s.lbl.show = matchCat;
      }
    }

    let vis = 0;
    for (const s of allSats) {
      if (s.pt?.show) vis++;
    }
    registry.setCount(LAYER_ID, vis);
    if (sel?.kind === PICK_KIND) ctx.selection?.renderInfo();
    ctx.requestRender();
  }

  function startPropLoop() {
    stopPropLoop();
    propTimer = setInterval(stepPositions, ctx.LOW_POWER ? 4000 : 2000);
  }

  function stopPropLoop() {
    if (propTimer) {
      clearInterval(propTimer);
      propTimer = null;
    }
  }

  async function refresh() {
    if (!layerEnabled) return;
    const [stationsRes, geoRes, activeRes] = await Promise.all([
      fetchGroupTLE('stations'),
      fetchGroupTLE('geo'),
      fetchGroupTLE('active'),
    ]);

    if (geoRes?.text) geoText = geoRes.text;
    const parsed = new Map();
    const vias = [];
    // Prefer live stations & geo first, then merge active for LEO observation/IoT/Fergani satellites
    for (const res of [stationsRes, geoRes, activeRes]) {
      if (res) {
        parseFilteredTLE(res.text, parsed);
        vias.push(res.via);
      }
    }
    lastVia = vias.includes('proxy') ? 'proxy' : vias.includes('direct') ? 'direct' : 'snapshot';

    if (!parsed.size) {
      throw new Error('CelesTrak TLE verisi alınamadı');
    }

    points.removeAll();
    labels.removeAll();
    satMap.clear();

    for (const [id, s] of parsed.entries()) {
      s.pt = points.add({
        position: Cesium.Cartesian3.ZERO,
        image: reticleIcon(satCss(s)),
        scale: baseScale(s),
        scaleByDistance: new Cesium.NearFarScalar(1e6, 1.35, 5e7, 0.75),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        id: { kind: PICK_KIND, key: id },
        show: false,
      });

      if (s.isIss || s.prominent) {
        s.lbl = labels.add({
          position: Cesium.Cartesian3.ZERO,
          text: s.isIss ? 'ISS (ZARYA)' : s.name,
          font: 'bold 11px ui-monospace, monospace',
          fillColor: Cesium.Color.fromCssColorString(satCss(s)),
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString('#04121a').withAlpha(0.7),
          backgroundPadding: new Cesium.Cartesian2(5, 2),
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(10, -6),
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 6e7),
          id: { kind: PICK_KIND, key: id },
          show: false,
        });
      }
      satMap.set(id, s);
    }

    if (showGeoBelt) buildGeoBelt();
    stepPositions();
    redrawOrbits();
    registry.setCount(LAYER_ID, satMap.size);
    const trCount = [...satMap.values()].filter((x) => !x.isIss).length;
    registry.setStatus(
      LAYER_ID,
      'ok',
      `TÜRK UYDULARI & ISS · CelesTrak · ${trCount} TR + ISS · ${timeStr(new Date())}${lastVia === 'snapshot' ? ' (yerel önbellek)' : ''}`,
      { reliabilityLabel: lastVia === 'snapshot' ? RELIABILITY.STALE : RELIABILITY.LIVE }
    );
  }

  function buildGeoBelt() {
    geoPoints.removeAll();
    geoBelt.clear();
    if (!geoText) return 0;
    const all = new Map();
    parseGeoBeltTLE(geoText, all, new Set(satMap.keys()));
    // Thin to ~GEO_BELT_MAX by even sampling in NORAD order (all remain real CelesTrak objects).
    const ids = [...all.keys()];
    const stride = Math.max(1, Math.ceil(ids.length / GEO_BELT_MAX));
    let n = 0;
    for (let i = 0; i < ids.length && n < GEO_BELT_MAX; i += stride) {
      const s = all.get(ids[i]);
      s.pt = geoPoints.add({
        position: Cesium.Cartesian3.ZERO,
        image: reticleIcon(CAT_CSS.geo, true),
        scale: baseScale(s),
        scaleByDistance: new Cesium.NearFarScalar(1e6, 1.2, 8e7, 0.7),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        id: { kind: PICK_KIND, key: s.id },
        show: false,
      });
      geoBelt.set(s.id, s);
      n++;
    }
    return n;
  }

  function updateGeoBeltStat() {
    const el = document.getElementById('aerosat-trsat-geo-stat');
    if (!el) return;
    el.textContent = showGeoBelt
      ? (geoBelt.size ? `GEO Kuşağı: ${geoBelt.size} canlı CelesTrak GEO uydusu` : 'GEO Kuşağı: veri bekleniyor…')
      : '';
  }

  async function setGeoBelt(on) {
    showGeoBelt = !!on;
    if (showGeoBelt && layerEnabled) {
      if (!geoText) {
        const res = await fetchGroupTLE('geo'); // same cached source (2h CelesTrak policy)
        if (res?.text) geoText = res.text;
      }
      if (!geoBelt.size) buildGeoBelt();
      stepPositions();
    } else {
      for (const s of geoBelt.values()) if (s.pt) s.pt.show = false;
    }
    updateGeoBeltStat();
    ctx.requestRender();
  }

  // ── Yörünge Sürüşü ──
  function satTelemetry(key) {
    const s = findSat(key);
    if (!s || !layerEnabled || s.dead) return null;
    const now = new Date();
    const is2D = ctx.state.viewMode !== '3d';
    const at = (d) => {
      const pv = propagate(s.rec, d);
      if (!pv?.position || typeof pv.position === 'boolean') return null;
      if (is2D) {
        const geo = eciToGeodetic(pv.position, gstime(d));
        return Cesium.Cartesian3.fromDegrees(degreesLong(geo.longitude), degreesLat(geo.latitude), Math.max(0, geo.height * 1000));
      }
      const e = eciToEcf(pv.position, gstime(d));
      return new Cesium.Cartesian3(e.x * 1000, e.y * 1000, e.z * 1000);
    };
    const position = at(now);
    if (!position) return null;
    return {
      key: s.id,
      name: s.name,
      norad: s.id,
      altKm: s.alt,
      speedKmS: s.speed,
      inclDeg: s.inclinationDeg,
      position,
      ahead: at(new Date(now.getTime() + 10000)),
    };
  }

  function startRide(key) {
    if (!key || !findSat(key) || !layerEnabled) {
      ctx.toast?.('Önce bir uydu seçin');
      return;
    }
    enterOrbitRideMode(ctx.viewer, () => satTelemetry(key), { Cesium });
  }

  const RIDE_BTN_STYLE = 'font-size:10px;padding:3px 8px;border-radius:4px;border:1px solid rgba(56,242,255,.55);background:rgba(56,242,255,.12);color:#b9fbff;cursor:pointer;margin-top:4px';

  function wireControls() {
    const geoChk = document.getElementById('aerosat-trsat-geo');
    if (geoChk && !geoChk.dataset.bound) {
      geoChk.dataset.bound = '1';
      geoChk.checked = showGeoBelt;
      geoChk.addEventListener('change', () => setGeoBelt(geoChk.checked));
    }
    const rideBtn = document.getElementById('aerosat-trsat-ride');
    if (rideBtn && !rideBtn.dataset.bound) {
      rideBtn.dataset.bound = '1';
      rideBtn.addEventListener('click', () => {
        const sel = ctx.selection?.getSelected();
        startRide(sel?.kind === PICK_KIND ? sel.key : null);
      });
    }
    const catSel = document.getElementById('aerosat-trsat-cat');
    if (catSel && !catSel.dataset.bound) {
      catSel.dataset.bound = '1';
      catSel.value = categoryFilter;
      catSel.addEventListener('change', () => {
        categoryFilter = catSel.value;
        stepPositions();
        redrawOrbits();
      });
    }
    const chk = document.getElementById('aerosat-trsat-orbits');
    if (chk && !chk.dataset.bound) {
      chk.dataset.bound = '1';
      chk.checked = showOrbits;
      chk.addEventListener('change', () => {
        showOrbits = chk.checked;
        redrawOrbits();
      });
    }
  }

  ctx.on('viewmode:change', () => {
    if (layerEnabled) {
      stepPositions();
      redrawOrbits();
    }
  });

  registry.registerLayer({
    id: LAYER_ID,
    name: 'Türk Uyduları & ISS',
    category: 'space',
    icon: '🛰',
    color: '#ff4d5e',
    sourceBadge: 'CelesTrak TLE',
    reliabilityLabel: RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 2 * 60 * 60 * 1000, // 2h CelesTrak policy
    subHtml: `
      <select id="aerosat-trsat-cat" aria-label="Uydu görev kategorisi">
        <option value="all">Tümü (Tüm Görev Sınıfları)</option>
        <option value="comms">Haberleşme (TÜRKSAT GEO)</option>
        <option value="eo">Keşif &amp; Gözlem (GÖKTÜRK/İMECE/RASAT)</option>
        <option value="iot">IoT &amp; Küp Uydu (Plan-S / Fergani)</option>
        <option value="station">Uzay İstasyonu (ISS)</option>
      </select>
      <label><input type="checkbox" id="aerosat-trsat-orbits" checked /><span>Yörünge çizgileri (SGP4) &amp; GEO izi</span></label>
      <label><input type="checkbox" id="aerosat-trsat-geo" /><span>GEO Kuşağı (Canlı CelesTrak GEO)</span></label>
      <span id="aerosat-trsat-geo-stat"></span>
      <div><button type="button" id="aerosat-trsat-ride" style="${RIDE_BTN_STYLE}">🛰️ Yörünge Sürüşü (seçili uydu)</button></div>
    `,
    init() {
      wireControls();
    },
    async enable() {
      layerEnabled = true;
      wireControls();
      if (!satMap.size) {
        await refresh();
      } else {
        stepPositions();
        redrawOrbits();
      }
      startPropLoop();
    },
    disable() {
      layerEnabled = false;
      exitCockpitHud();
      stopPropLoop();
      for (const s of geoBelt.values()) if (s.pt) s.pt.show = false;
      for (const s of satMap.values()) {
        if (s.pt) s.pt.show = false;
        if (s.lbl) s.lbl.show = false;
      }
      orbitLines.removeAll();
      if (ctx.selection?.getSelected()?.kind === PICK_KIND) ctx.selection.deselect();
      ctx.requestRender();
    },
    refresh,
    getPosition(key) {
      return findSat(key)?.pt?.position || null;
    },
    highlight(key) {
      const s = findSat(key);
      if (!s) return;
      s.pt.scale = baseScale(s) * 1.45;
      s.pt.color = Cesium.Color.WHITE;
      redrawOrbits();
    },
    unhighlight(key) {
      const s = findSat(key);
      if (!s) return;
      s.pt.scale = baseScale(s);
      s.pt.color = Cesium.Color.WHITE;
      redrawOrbits();
    },
    onDeselect() {
      if (layerEnabled) redrawOrbits();
    },
    pick(kind, key) {
      if (kind !== PICK_KIND) return null;
      const s = findSat(key);
      if (!s) return null;
      return {
        kind: s.isIss ? '🛰 UZAY İSTASYONU · ISS' : s.isGeoBelt ? '🛰 GEO KUŞAĞI · GEO BELT' : '🛰 TÜRK UYDUSU · TR SAT',
        title: s.name,
        sourceBadge: 'CelesTrak SGP4',
        reliabilityLabel: lastVia === 'snapshot' ? RELIABILITY.STALE : RELIABILITY.LIVE,
        position: s.pt?.position || null,
        trackable: true,
        range: s.cls === 'GEO' ? 8e6 : 2.2e6,
        trackRange: s.cls === 'GEO' ? 5e6 : 1.5e6,
        rows: [
          ['NORAD ID', s.id],
          ['Görev / Sınıf', escapeHtml(s.role)],
          ['Yörünge Tipi', s.cls || '—'],
          ['İrtifa', s.alt != null ? `${fmt(s.alt, 1)} km` : '—'],
          ['Hız', s.speed != null ? `${fmt(s.speed, 2)} km/s (${fmt(s.speed * 3600)} km/sa)` : '—'],
          ['Periyot', `${fmt(s.periodMin, 1)} dk`],
          ['Eğim', `${fmt(s.inclinationDeg, 2)}°`],
          ['Alt Nokta (Konum)', s.lat != null ? `${s.lat.toFixed(3)}, ${s.lon.toFixed(3)}` : '—'],
          ['TLE Epoch', escapeHtml(s.epoch)],
          ['Kaynaklar', `<a target="_blank" rel="noopener" href="https://www.n2yo.com/satellite/?s=${s.id}">n2yo ↗</a> · <a target="_blank" rel="noopener" href="https://celestrak.org/satcat/table-satcat.php?CATNR=${s.id}">CelesTrak ↗</a>`],
        ],
        html: `<div><button type="button" data-aerosat-ride="1" style="${RIDE_BTN_STYLE}">🛰️ Yörünge Sürüşü</button></div>`,
        after() {
          const b = document.querySelector('#info-extra [data-aerosat-ride]');
          if (b) b.onclick = () => startRide(s.id);
        },
      };
    },
    search(q) {
      if (!layerEnabled || !satMap.size) return [];
      const out = [];
      for (const s of [...satMap.values(), ...(showGeoBelt ? geoBelt.values() : [])]) {
        if (s.name.toLowerCase().includes(q) || s.id.includes(q) || s.role.toLowerCase().includes(q)) {
          out.push({
            label: s.name,
            hint: `🛰 ${s.isIss ? 'ISS' : 'TR uydu'} · ${s.id}`,
            go: () => ctx.selection?.select(PICK_KIND, s.id, true),
          });
          if (out.length >= 6) break;
        }
      }
      return out;
    },
  });
}
