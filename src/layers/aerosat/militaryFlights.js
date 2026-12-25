// AeroSat Layer 1: Military & Emergency Squawk (7500/7600/7700) Aircraft
// Sprint 2: Observed Live Trails + adsbdb Real Origin→Destination Great-Circle Routes
// Data sources: /api/flights?kind=mil (adsb.lol + adsb.fi), /api/space?kind=sqk, /api/space?kind=route (adsbdb.com)
// Visual upgrade: glowing cyan trails/route arcs, tactical callouts, Canlı Kokpit HUD (cockpitHud.js)

import { enterCockpitMode, exitCockpitHud } from './cockpitHud.js';
import { createAircraft3DManager, drawAltitudeTrail, resolveAircraftModelKey } from './aircraftModels.js';

const EMERGENCY_SQUAWKS = Object.freeze({
  '7500': { label: '7500 · UÇAK KAÇIRMA', short: '7500 HIJACK', color: '#ff2a45' },
  '7600': { label: '7600 · TELSİZ ARIZASI', short: '7600 COMM', color: '#ff5e3a' },
  '7700': { label: '7700 · GENEL ACİL DURUM', short: '7700 EMERG', color: '#ff1e56' },
});

const TRAIL_MAX_POINTS = 20;
const TRAIL_MAX_AGE_MS = 30 * 60 * 1000; // 30 min

function makeMilIcon(isEmergency) {
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 48;
  const g = c.getContext('2d');
  g.translate(24, 24);

  if (isEmergency) {
    g.strokeStyle = 'rgba(255, 30, 86, 0.95)';
    g.lineWidth = 2.6;
    g.beginPath();
    g.arc(0, 0, 20, 0, Math.PI * 2);
    g.stroke();

    g.fillStyle = 'rgba(255, 30, 86, 0.22)';
    g.beginPath();
    g.arc(0, 0, 17, 0, Math.PI * 2);
    g.fill();
  }

  g.fillStyle = isEmergency ? '#ff2a45' : '#ff9f1c';
  g.strokeStyle = isEmergency ? '#ffffff' : '#241400';
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(0, -16);
  g.lineTo(3.2, -5);
  g.lineTo(14, 5);
  g.lineTo(14, 8.5);
  g.lineTo(3.2, 5.5);
  g.lineTo(2.6, 12.5);
  g.lineTo(7, 15);
  g.lineTo(7, 17);
  g.lineTo(0, 15.2);
  g.lineTo(-7, 17);
  g.lineTo(-7, 15);
  g.lineTo(-2.6, 12.5);
  g.lineTo(-3.2, 5.5);
  g.lineTo(-14, 8.5);
  g.lineTo(-14, 5);
  g.lineTo(-3.2, -5);
  g.closePath();
  g.fill();
  g.stroke();

  return c.toDataURL();
}

function normDirectAdsb(acList, sourceTag) {
  const rows = [];
  for (const a of acList || []) {
    if (a.lat == null || a.lon == null || !a.hex) continue;
    const ground = a.alt_baro === 'ground';
    const altFt = ground ? 0 : (a.alt_geom ?? a.alt_baro ?? 0);
    rows.push([
      String(a.hex).toLowerCase(),
      (a.flight || '').trim(),
      '',
      +Number(a.lon).toFixed(4),
      +Number(a.lat).toFixed(4),
      Math.round(altFt * 0.3048),
      ground ? 1 : 0,
      +((a.gs ?? 0) * 0.514444).toFixed(1),
      Math.round(a.track ?? a.true_heading ?? 0),
      +((a.baro_rate ?? 0) * 0.00508).toFixed(1),
      String(a.squawk || ''),
      String(a.t || '').trim().toUpperCase(),
      String(a.r || '').trim().toUpperCase(),
      String(a.category || '').trim().toUpperCase(),
      sourceTag,
    ]);
  }
  return rows;
}

function sanitizeCallsign(raw) {
  const cs = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{2,10}$/.test(cs) ? cs : '';
}

function normalizeDirectRoute(json, callsign) {
  const fr = json?.response?.flightroute;
  if (!fr || !fr.origin || !fr.destination) return { ok: true, found: false, callsign };
  const oLat = Number(fr.origin.latitude);
  const oLon = Number(fr.origin.longitude);
  const dLat = Number(fr.destination.latitude);
  const dLon = Number(fr.destination.longitude);
  if (![oLat, oLon, dLat, dLon].every(Number.isFinite)) {
    return { ok: true, found: false, callsign };
  }
  return {
    ok: true,
    found: true,
    callsign: fr.callsign || callsign,
    callsignIata: fr.callsign_iata || '',
    airline: fr.airline ? {
      name: fr.airline.name || '',
      iata: fr.airline.iata || '',
      icao: fr.airline.icao || '',
      country: fr.airline.country || '',
    } : null,
    origin: {
      icao: fr.origin.icao_code || '',
      iata: fr.origin.iata_code || '',
      name: fr.origin.name || '',
      municipality: fr.origin.municipality || '',
      country: fr.origin.country_name || fr.origin.country_iso_name || '',
      lat: oLat,
      lon: oLon,
    },
    destination: {
      icao: fr.destination.icao_code || '',
      iata: fr.destination.iata_code || '',
      name: fr.destination.name || '',
      municipality: fr.destination.municipality || '',
      country: fr.destination.country_name || fr.destination.country_iso_name || '',
      lat: dLat,
      lon: dLon,
    },
    source: 'adsbdb.com',
  };
}

export function registerMilitaryFlights(ctx, registry) {
  const { Cesium, scene, fmt, timeStr, escapeHtml, RELIABILITY } = ctx;
  const LAYER_ID = 'aerosat-mil';
  const PICK_KIND = 'aerosat-mil';

  const milIcon = makeMilIcon(false);
  const emergIcon = makeMilIcon(true);

  const billboards = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
  const labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
  const trailLines = scene.primitives.add(new Cesium.PolylineCollection());
  const routeLines = scene.primitives.add(new Cesium.PolylineCollection());
  const routePoints = scene.primitives.add(new Cesium.PointPrimitiveCollection());
  const routeLabels = scene.primitives.add(new Cesium.LabelCollection({ scene }));

  const records = new Map();       // icao -> { ...fields, bb, lbl }
  const trailHistory = new Map();  // icao -> [{ lon, lat, alt, ts }]
  const routeCache = new Map();    // callsign -> route result
  const routeInflight = new Map(); // callsign -> Promise

  let filterMode = 'all'; // 'all' | 'mil' | 'sqk'
  let showAllTrails = false;
  let show3DModels = true;
  let selectedIcao = null;
  let activeRouteIcao = null;
  let layerEnabled = false;
  let lastSource = 'adsb.lol+adsb.fi';

  const mil3D = createAircraft3DManager({
    Cesium,
    scene,
    viewer: ctx.viewer,
    LOW_POWER: ctx.LOW_POWER,
    pickKind: PICK_KIND,
    getSelectedKey: () => selectedIcao,
    tintColorFn: (rec, isSel) => (
      isSel
        ? Cesium.Color.WHITE
        : Cesium.Color.fromCssColorString(rec.isEmergency ? '#ff3b5c' : '#ffb340')
    ),
  });
  let milCamTimer = null;
  const onMilCamMoveEnd = () => {
    if (!layerEnabled) return;
    clearTimeout(milCamTimer);
    milCamTimer = setTimeout(() => {
      if (!layerEnabled) return;
      mil3D.sync(records.values(), { enabled: layerEnabled, show3D: show3DModels, showNadir: show3DModels });
      ctx.requestRender();
    }, 180);
  };

  // Sleek dark compact tactical callout: "CALLSIGN · 420KT · 285°"
  function calloutText(d) {
    const cs = (d.callsign || '').trim() || d.icao.toUpperCase();
    const kt = Math.round((d.vel || 0) * 1.94384);
    const hdg = String(Math.round(((d.track || 0) % 360 + 360) % 360)).padStart(3, '0');
    const core = `${cs} · ${d.ground ? 'YERDE' : kt + 'KT'} · ${hdg}°`;
    return d.isEmergency && EMERGENCY_SQUAWKS[d.squawk] ? `⚠ ${EMERGENCY_SQUAWKS[d.squawk].short} · ${core}` : core;
  }

  function makeCallout(d, pos) {
    const emerg = d.isEmergency;
    return labels.add({
      position: pos,
      text: calloutText(d),
      font: '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace',
      fillColor: Cesium.Color.fromCssColorString(emerg ? '#ffd6de' : '#c9fbff'),
      outlineColor: Cesium.Color.BLACK,
      outlineWidth: 2,
      style: Cesium.LabelStyle.FILL_AND_OUTLINE,
      showBackground: true,
      backgroundColor: Cesium.Color.fromCssColorString(emerg ? '#2a0610' : '#04121a').withAlpha(0.78),
      backgroundPadding: new Cesium.Cartesian2(6, 3),
      pixelOffset: new Cesium.Cartesian2(14, -16),
      horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
      verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
      // Hide at globe scale to avoid clutter; emergencies stay visible farther out.
      distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, emerg ? 9e6 : 2.6e6),
      scaleByDistance: new Cesium.NearFarScalar(2e5, 1.0, 3e6, 0.82),
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
      id: { kind: PICK_KIND, key: d.icao },
      show: false,
    });
  }

  function isVisible(rec) {
    if (!layerEnabled) return false;
    if (filterMode === 'sqk') return rec.isEmergency;
    if (filterMode === 'mil') return rec.isMilitary;
    return true;
  }

  function recordTrailPoint(icao, data, nowMs) {
    let pts = trailHistory.get(icao);
    if (!pts) {
      pts = [];
      trailHistory.set(icao, pts);
    }
    const cutoff = nowMs - TRAIL_MAX_AGE_MS;
    while (pts.length && pts[0].ts < cutoff) pts.shift();

    const last = pts[pts.length - 1];
    const moved = !last
      || Math.abs(data.lon - last.lon) > 0.0004
      || Math.abs(data.lat - last.lat) > 0.0004
      || Math.abs(data.alt - last.alt) > 50;

    if (!last || moved) {
      pts.push({ lon: data.lon, lat: data.lat, alt: Math.max(300, data.alt || 0), ts: nowMs });
      if (pts.length > TRAIL_MAX_POINTS) pts.shift();
    } else {
      last.ts = nowMs;
    }
  }

  function pruneStaleTrails(nowMs) {
    const cutoff = nowMs - TRAIL_MAX_AGE_MS;
    for (const [icao, pts] of trailHistory.entries()) {
      while (pts.length && pts[0].ts < cutoff) pts.shift();
      if (!pts.length) trailHistory.delete(icao);
    }
  }

  function rebuildTrails() {
    trailLines.removeAll();
    if (!layerEnabled) return;

    const drawn = new Set();
    const drawFor = (icao, isSelected) => {
      if (drawn.has(icao)) return;
      const rec = records.get(icao);
      if (!rec || !isVisible(rec)) return;
      const pts = trailHistory.get(icao);
      if (!pts || pts.length < 2) return;
      drawn.add(icao);

      drawAltitudeTrail(Cesium, trailLines, pts, {
        isSelected,
        isEmergency: rec.isEmergency,
      });
    };

    if (selectedIcao) drawFor(selectedIcao, true);
    if (showAllTrails) {
      for (const icao of records.keys()) {
        drawFor(icao, icao === selectedIcao);
      }
    }
  }

  function clearRouteGraphics() {
    routeLines.removeAll();
    routePoints.removeAll();
    routeLabels.removeAll();
    activeRouteIcao = null;
  }

  function drawRouteGraphics(icao, route) {
    clearRouteGraphics();
    if (!layerEnabled || !route?.found || !route.origin || !route.destination) return;
    activeRouteIcao = icao;

    const o = route.origin;
    const d = route.destination;
    const oPos = Cesium.Cartesian3.fromDegrees(o.lon, o.lat, 500);
    const dPos = Cesium.Cartesian3.fromDegrees(d.lon, d.lat, 500);

    routeLines.add({
      positions: [oPos, dPos],
      width: 7,
      arcType: Cesium.ArcType.GEODESIC,
      material: Cesium.Material.fromType('PolylineGlow', {
        color: Cesium.Color.fromCssColorString('#38f2ff').withAlpha(0.9),
        glowPower: 0.22,
        taperPower: 1.0,
      }),
    });

    const addAirportPin = (ap, colorCss, tag) => {
      const pos = Cesium.Cartesian3.fromDegrees(ap.lon, ap.lat, 500);
      const code = ap.iata || ap.icao || tag;
      routePoints.add({
        position: pos,
        pixelSize: 8,
        color: Cesium.Color.fromCssColorString(colorCss),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
      });
      routeLabels.add({
        position: pos,
        text: `${tag} ${code}${ap.municipality ? ' · ' + ap.municipality : ''}`,
        font: 'bold 11px ui-monospace, monospace',
        fillColor: Cesium.Color.fromCssColorString(colorCss),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(10, -10),
      });
    };

    addAirportPin(o, '#5dff9b', 'DEP');
    addAirportPin(d, '#38f2ff', 'ARR');
    ctx.requestRender();
  }

  async function fetchRouteForCallsign(rawCallsign) {
    const cs = sanitizeCallsign(rawCallsign);
    if (!cs) return { ok: true, found: false, callsign: '' };
    if (routeCache.has(cs)) return routeCache.get(cs);
    if (routeInflight.has(cs)) return routeInflight.get(cs);

    const job = (async () => {
      let result = null;
      if (!ctx.STATIC) {
        const res = await ctx.fetchJSON(`/api/space?kind=route&callsign=${encodeURIComponent(cs)}`, {
          timeoutMs: 8000,
          retries: 0,
          source: 'aerosat-route',
        });
        if (res.ok && res.data && res.data.ok) {
          result = res.data;
        }
      }
      if (!result) {
        const direct = await ctx.fetchJSON(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`, {
          timeoutMs: 8000,
          retries: 0,
        });
        if (direct.ok && direct.data) {
          result = normalizeDirectRoute(direct.data, cs);
        } else {
          result = { ok: true, found: false, callsign: cs };
        }
      }
      routeCache.set(cs, result);
      routeInflight.delete(cs);
      return result;
    })();

    routeInflight.set(cs, job);
    return job;
  }

  async function loadRouteForSelected(icao) {
    const rec = records.get(icao);
    if (!rec) return;
    const cs = sanitizeCallsign(rec.callsign);
    if (!cs) {
      clearRouteGraphics();
      return;
    }
    const route = await fetchRouteForCallsign(cs);
    if (selectedIcao !== icao || !layerEnabled) return;
    if (route?.found) {
      drawRouteGraphics(icao, route);
    } else {
      clearRouteGraphics();
    }
    const sel = ctx.selection?.getSelected();
    if (sel?.kind === PICK_KIND && sel.key === icao) {
      ctx.selection?.renderInfo();
    }
  }

  function applyVisibility() {
    let visibleCount = 0;
    let emergCount = 0;
    for (const rec of records.values()) {
      if (rec.isEmergency) emergCount++;
      const show = isVisible(rec);
      rec._hiddenBy3D = false;
      rec.bb.show = show;
      if (rec.lbl) rec.lbl.show = show;
      if (show) visibleCount++;
    }
    mil3D.sync(records.values(), { enabled: layerEnabled, show3D: show3DModels, showNadir: show3DModels });
    rebuildTrails();
    registry.setCount(LAYER_ID, visibleCount);
    const badgeEl = document.getElementById('aerosat-mil-sqk-stat');
    if (badgeEl) {
      badgeEl.textContent = emergCount > 0
        ? `⚠ ${emergCount} aktif acil squawk (7500/7600/7700)`
        : 'Aktif acil squawk (7500/7600/7700): 0';
      badgeEl.style.color = emergCount > 0 ? '#ff4d5e' : '';
    }
    ctx.requestRender();
  }

  async function fetchMilAndSqk() {
    let milRows = [];
    let sqkRows = [];
    const usedSources = new Set();

    if (!ctx.STATIC) {
      const [milRes, sqkRes] = await Promise.allSettled([
        ctx.fetchJSON('/api/flights?kind=mil', { timeoutMs: 12000, retries: 1, source: 'aerosat-mil' }),
        ctx.fetchJSON('/api/space?kind=sqk', { timeoutMs: 10000, retries: 0, source: 'aerosat-sqk' }),
      ]);
      if (milRes.status === 'fulfilled' && milRes.value.ok && Array.isArray(milRes.value.data?.rows)) {
        milRows = milRes.value.data.rows;
        if (milRes.value.data.source) usedSources.add(milRes.value.data.source);
      }
      if (sqkRes.status === 'fulfilled' && sqkRes.value.ok && Array.isArray(sqkRes.value.data?.rows)) {
        sqkRows = sqkRes.value.data.rows;
        if (sqkRes.value.data.source) usedSources.add('sqk');
      }
    }

    if (!milRows.length) {
      const direct = await Promise.allSettled([
        ctx.fetchJSON('https://api.adsb.lol/v2/mil', { timeoutMs: 8000, retries: 0 }),
        ctx.fetchJSON('https://opendata.adsb.fi/api/v2/mil', { timeoutMs: 8000, retries: 0 }),
      ]);
      const seenDirect = new Set();
      for (const [idx, item] of direct.entries()) {
        if (item.status === 'fulfilled' && item.value.ok) {
          const tag = idx === 0 ? 'adsb.lol/mil' : 'adsb.fi/mil';
          usedSources.add(tag);
          for (const row of normDirectAdsb(item.value.data?.ac, tag)) {
            if (!seenDirect.has(row[0])) {
              seenDirect.add(row[0]);
              milRows.push(row);
            }
          }
        }
      }
    }

    if (!milRows.length && !sqkRows.length) {
      throw new Error('Askeri/acil ADS-B verisi alınamadı');
    }

    const merged = new Map();
    for (const r of milRows) {
      const icao = String(r[0]).toLowerCase();
      const sqk = String(r[10] || '');
      merged.set(icao, {
        icao,
        callsign: r[1] || '',
        country: r[2] || '',
        lon: Number(r[3]),
        lat: Number(r[4]),
        alt: Math.max(0, Number(r[5]) || 0),
        ground: !!r[6],
        vel: Number(r[7]) || 0,
        track: Number(r[8]) || 0,
        vrate: Number(r[9]) || 0,
        squawk: sqk,
        type: r[11] || '',
        reg: r[12] || '',
        category: r[13] || '',
        source: r[14] || [...usedSources].join('+') || 'adsb.lol+adsb.fi',
        isMilitary: true,
        isEmergency: !!EMERGENCY_SQUAWKS[sqk],
      });
    }

    for (const r of sqkRows) {
      const icao = String(r[0]).toLowerCase();
      const sqk = String(r[10] || '');
      if (!EMERGENCY_SQUAWKS[sqk]) continue;
      const prev = merged.get(icao);
      if (prev) {
        prev.isEmergency = true;
        prev.squawk = sqk;
      } else {
        merged.set(icao, {
          icao,
          callsign: r[1] || '',
          country: r[2] || '',
          lon: Number(r[3]),
          lat: Number(r[4]),
          alt: Math.max(0, Number(r[5]) || 0),
          ground: !!r[6],
          vel: Number(r[7]) || 0,
          track: Number(r[8]) || 0,
          vrate: Number(r[9]) || 0,
          squawk: sqk,
          type: r[11] || '',
          reg: r[12] || '',
          category: r[13] || '',
          source: r[14] || 'adsb.lol/sqk',
          isMilitary: false,
          isEmergency: true,
        });
      }
    }

    lastSource = [...usedSources].join('+') || 'adsb.lol+adsb.fi';
    return merged;
  }

  async function refresh() {
    if (!layerEnabled) return;
    const merged = await fetchMilAndSqk();
    const sel = ctx.selection?.getSelected();
    const seen = new Set();
    const nowMs = Date.now();

    for (const [icao, data] of merged.entries()) {
      if (!Number.isFinite(data.lat) || !Number.isFinite(data.lon)) continue;
      seen.add(icao);
      recordTrailPoint(icao, data, nowMs);

      const pos = Cesium.Cartesian3.fromDegrees(data.lon, data.lat, Math.max(300, data.alt));
      let rec = records.get(icao);
      const isSel = sel?.kind === PICK_KIND && sel.key === icao;

      if (!rec) {
        const bb = billboards.add({
          position: pos,
          image: data.isEmergency ? emergIcon : milIcon,
          scale: data.isEmergency ? 0.78 : 0.56,
          rotation: -Cesium.Math.toRadians(data.track || 0),
          alignedAxis: Cesium.Cartesian3.UNIT_Z,
          scaleByDistance: new Cesium.NearFarScalar(1e5, 1.15, 2.5e7, 0.48),
          id: { kind: PICK_KIND, key: icao },
          show: false,
        });
        const lbl = makeCallout(data, pos);
        rec = { ...data, bb, lbl, seenAt: nowMs };
        records.set(icao, rec);
      } else {
        const wasEmerg = rec.isEmergency;
        Object.assign(rec, data);
        rec.seenAt = nowMs;
        rec.bb.position = pos;
        rec.bb.rotation = -Cesium.Math.toRadians(data.track || 0);
        if (wasEmerg !== data.isEmergency) {
          rec.bb.image = data.isEmergency ? emergIcon : milIcon;
          rec.bb.scale = isSel ? 0.95 : (data.isEmergency ? 0.78 : 0.56);
        }
        if (!rec.lbl) {
          rec.lbl = makeCallout(data, pos);
        } else {
          rec.lbl.position = pos;
          rec.lbl.text = calloutText(data);
          if (wasEmerg !== data.isEmergency) {
            rec.lbl.fillColor = Cesium.Color.fromCssColorString(data.isEmergency ? '#ffd6de' : '#c9fbff');
            rec.lbl.backgroundColor = Cesium.Color.fromCssColorString(data.isEmergency ? '#2a0610' : '#04121a').withAlpha(0.78);
            rec.lbl.distanceDisplayCondition = new Cesium.DistanceDisplayCondition(0, data.isEmergency ? 9e6 : 2.6e6);
          }
        }
      }
    }

    for (const [icao, rec] of records.entries()) {
      if (!seen.has(icao)) {
        billboards.remove(rec.bb);
        if (rec.lbl) labels.remove(rec.lbl);
        records.delete(icao);
        if (activeRouteIcao === icao) clearRouteGraphics();
      }
    }

    pruneStaleTrails(nowMs);

    let emergCount = 0;
    for (const rec of records.values()) if (rec.isEmergency) emergCount++;

    applyVisibility();
    registry.setStatus(
      LAYER_ID,
      'ok',
      `ASKERİ/ÖZEL · ${lastSource} · ${fmt(records.size)} uçak${emergCount ? ` (⚠ ${emergCount} acil)` : ''} · ${timeStr(new Date())}`,
      { reliabilityLabel: RELIABILITY.LIVE }
    );
    if (sel?.kind === PICK_KIND) ctx.selection?.renderInfo();
  }

  // ── Canlı Kokpit HUD / 3. Şahıs Takip ──
  function flightTelemetry(icao) {
    const f = records.get(icao);
    if (!f || !layerEnabled) return null;
    const cs = sanitizeCallsign(f.callsign);
    const rt = cs ? routeCache.get(cs) : null;
    const routeText = rt?.found
      ? `${rt.origin.iata || rt.origin.icao} → ${rt.destination.iata || rt.destination.icao}`
      : '';
    return {
      key: f.icao,
      callsign: (f.callsign || '').trim(),
      type: f.type,
      reg: f.reg,
      squawk: f.squawk,
      lon: f.lon,
      lat: f.lat,
      alt: f.alt,
      vel: f.vel,
      track: f.track,
      vrate: f.vrate,
      ground: f.ground,
      seenAt: f.seenAt || Date.now(),
      routeText,
    };
  }

  function startCockpit(icao, view) {
    if (!icao || !records.has(icao) || !layerEnabled) {
      ctx.toast?.('Önce haritadan bir askeri/acil uçuş seçin');
      return;
    }
    enterCockpitMode(ctx.viewer, () => flightTelemetry(icao), { Cesium, view });
  }

  const ACT_BTN_STYLE = 'font-size:10px;padding:3px 8px;border-radius:4px;border:1px solid rgba(56,242,255,.55);background:rgba(56,242,255,.12);color:#b9fbff;cursor:pointer;margin:2px 4px 2px 0';

  function wireControls() {
    const selEl = document.getElementById('aerosat-mil-filter');
    if (selEl && !selEl.dataset.bound) {
      selEl.dataset.bound = '1';
      selEl.addEventListener('change', () => {
        filterMode = selEl.value;
        applyVisibility();
      });
    }
    const trailEl = document.getElementById('aerosat-mil-trails');
    if (trailEl && !trailEl.dataset.bound) {
      trailEl.dataset.bound = '1';
      trailEl.checked = showAllTrails;
      trailEl.addEventListener('change', () => {
        showAllTrails = trailEl.checked;
        rebuildTrails();
        ctx.requestRender();
      });
    }
    const m3dEl = document.getElementById('aerosat-mil-3d');
    if (m3dEl && !m3dEl.dataset.bound) {
      m3dEl.dataset.bound = '1';
      m3dEl.checked = show3DModels;
      m3dEl.addEventListener('change', () => {
        show3DModels = m3dEl.checked;
        applyVisibility();
      });
    }
    for (const [id, view] of [['aerosat-mil-cockpit', 'first'], ['aerosat-mil-chase', 'third']]) {
      const b = document.getElementById(id);
      if (b && !b.dataset.bound) {
        b.dataset.bound = '1';
        b.addEventListener('click', () => {
          const sel = ctx.selection?.getSelected();
          startCockpit(sel?.kind === PICK_KIND ? sel.key : selectedIcao, view);
        });
      }
    }
  }

  registry.registerLayer({
    id: LAYER_ID,
    name: 'Askeri & Özel Uçuşlar',
    category: 'aviation',
    icon: '✦',
    color: '#ff9f1c',
    sourceBadge: 'adsb.lol + adsb.fi + adsbdb',
    reliabilityLabel: RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 25000,
    subHtml: `
      <select id="aerosat-mil-filter" aria-label="Askeri uçuş filtresi">
        <option value="all">Tümü (Askeri + Acil Squawk)</option>
        <option value="mil">Yalnızca Askeri (MIL)</option>
        <option value="sqk">Yalnızca Acil Squawk (7500/7600/7700)</option>
      </select>
      <label style="display:flex;align-items:center;gap:6px;margin-top:4px;cursor:pointer;font-size:10.5px">
        <input type="checkbox" id="aerosat-mil-trails">
        <span>Gözlemlenen uçuş izleri (irtifa renkli)</span>
      </label>
      <label style="display:flex;align-items:center;gap:6px;margin-top:3px;cursor:pointer;font-size:10.5px">
        <input type="checkbox" id="aerosat-mil-3d" checked>
        <span>3D .glb uçak modelleri + yer izdüşümü</span>
      </label>
      <span id="aerosat-mil-sqk-stat">Aktif acil squawk: bekleniyor…</span>
      <div style="display:flex;flex-wrap:wrap;margin-top:4px">
        <button type="button" id="aerosat-mil-cockpit" style="${ACT_BTN_STYLE}">🛩️ Kokpit HUD</button>
        <button type="button" id="aerosat-mil-chase" style="${ACT_BTN_STYLE}">🎥 3. Şahıs Takip</button>
      </div>
    `,
    init() {
      wireControls();
    },
    async enable() {
      layerEnabled = true;
      wireControls();
      ctx.viewer?.camera?.moveEnd?.addEventListener(onMilCamMoveEnd);
      applyVisibility();
      await refresh();
    },
    disable() {
      layerEnabled = false;
      clearTimeout(milCamTimer);
      ctx.viewer?.camera?.moveEnd?.removeEventListener(onMilCamMoveEnd);
      exitCockpitHud();
      selectedIcao = null;
      clearRouteGraphics();
      trailLines.removeAll();
      mil3D.clear();
      applyVisibility();
      if (ctx.selection?.getSelected()?.kind === PICK_KIND) ctx.selection.deselect();
    },
    refresh,
    getPosition(key) {
      return records.get(key)?.bb?.position || null;
    },
    highlight(key) {
      const rec = records.get(key);
      if (!rec) return;
      selectedIcao = key;
      rec.bb.scale = 0.98;
      rec.bb.color = Cesium.Color.WHITE;
      rebuildTrails();
      loadRouteForSelected(key);
      ctx.requestRender();
    },
    unhighlight(key) {
      const rec = records.get(key);
      if (rec) {
        rec.bb.scale = rec.isEmergency ? 0.78 : 0.56;
        rec.bb.color = Cesium.Color.WHITE;
      }
      if (selectedIcao === key) {
        selectedIcao = null;
        clearRouteGraphics();
        rebuildTrails();
        ctx.requestRender();
      }
    },
    onDeselect() {
      selectedIcao = null;
      clearRouteGraphics();
      rebuildTrails();
      ctx.requestRender();
    },
    pick(kind, key) {
      if (kind !== PICK_KIND) return null;
      const f = records.get(key);
      if (!f) return null;
      const sqkInfo = EMERGENCY_SQUAWKS[f.squawk];
      const catLabel = f.isEmergency && f.isMilitary
        ? `ASKERİ + ${sqkInfo.label}`
        : f.isEmergency
          ? sqkInfo.label
          : 'ASKERİ (MIL)';

      const cs = sanitizeCallsign(f.callsign);
      const cachedRoute = cs ? routeCache.get(cs) : null;
      const isLoadingRoute = cs && routeInflight.has(cs);
      const trailPts = trailHistory.get(f.icao) || [];

      const rows = [
        ['Kategori', `<strong style="color:${f.isEmergency ? '#ff4d5e' : '#ff9f1c'}">${escapeHtml(catLabel)}</strong>`],
      ];

      if (cachedRoute?.found) {
        const oCode = cachedRoute.origin.iata || cachedRoute.origin.icao;
        const dCode = cachedRoute.destination.iata || cachedRoute.destination.icao;
        const routeSub = [cachedRoute.origin.municipality || cachedRoute.origin.name, cachedRoute.destination.municipality || cachedRoute.destination.name].filter(Boolean).join(' → ');
        rows.push([
          'Rota (adsbdb)',
          `<strong style="color:#38f2ff">${escapeHtml(oCode)} → ${escapeHtml(dCode)}</strong>${routeSub ? ` <span style="opacity:.8">(${escapeHtml(routeSub)})</span>` : ''}`,
        ]);
        if (cachedRoute.airline?.name) {
          const alCodes = [cachedRoute.airline.iata, cachedRoute.airline.icao].filter(Boolean).join('/');
          rows.push(['Havayolu', escapeHtml(cachedRoute.airline.name + (alCodes ? ` (${alCodes})` : ''))]);
        }
      } else if (isLoadingRoute) {
        rows.push(['Rota (adsbdb)', '<span style="opacity:.75">sorgulanıyor…</span>']);
      }

      rows.push(
        ['ICAO24', f.icao.toUpperCase()],
        ['Tip / Tescil', escapeHtml([f.type, f.reg].filter(Boolean).join(' · ') || '—')],
        ['İrtifa', f.ground ? 'Yerde' : `${fmt(f.alt * 3.28084)} ft (${fmt(f.alt)} m)`],
        ['Yer Hızı', `${fmt(f.vel * 1.94384)} kt (${fmt(f.vel * 3.6)} km/s)`],
        ['Rota', `${fmt(f.track)}°`],
        ['Dikey Hız', `${fmt(f.vrate * 196.85)} ft/dk`],
        ['Squawk', f.squawk ? `<strong>${escapeHtml(f.squawk)}</strong>${sqkInfo ? ' · ' + escapeHtml(sqkInfo.short) : ''}` : '—'],
        ['Gözlemlenen İz', trailPts.length > 1 ? `${trailPts.length} canlı nokta` : '1 nokta (birikiyor…)'],
        ['3D Model', escapeHtml(resolveAircraftModelKey(f.type, f.category) + (f.category ? ` (${f.category})` : ''))],
        ['Konum', `${f.lat.toFixed(4)}, ${f.lon.toFixed(4)}`],
        ['Kaynak', escapeHtml(f.source + (cachedRoute?.found ? ' + adsbdb' : ''))],
        ['Harici Takip', `<a target="_blank" rel="noopener" href="https://globe.adsb.lol/?icao=${encodeURIComponent(f.icao)}">adsb.lol ↗</a> · <a target="_blank" rel="noopener" href="https://globe.adsb.fi/?icao=${encodeURIComponent(f.icao)}">adsb.fi ↗</a>`],
      );

      return {
        kind: f.isEmergency ? '⚠ ACİL SQUAWK · EMERGENCY' : '✦ ASKERİ UÇUŞ · MILITARY',
        title: f.callsign || f.icao.toUpperCase(),
        sourceBadge: f.source,
        reliabilityLabel: RELIABILITY.LIVE,
        position: f.bb.position,
        trackable: true,
        range: 1.8e5,
        trackRange: 9e4,
        rows,
        html: `<div style="display:flex;flex-wrap:wrap;margin-top:6px">
          <button type="button" data-aerosat-cockpit="first" style="${ACT_BTN_STYLE}">🛩️ Kokpit HUD</button>
          <button type="button" data-aerosat-cockpit="third" style="${ACT_BTN_STYLE}">🎥 3. Şahıs Takip</button>
        </div>`,
        after() {
          document.querySelectorAll('#info-extra [data-aerosat-cockpit]').forEach((b) => {
            b.onclick = () => startCockpit(f.icao, b.dataset.aerosatCockpit);
          });
        },
      };
    },
    search(q) {
      if (!layerEnabled || !records.size) return [];
      const out = [];
      for (const f of records.values()) {
        const hay = `${f.callsign} ${f.icao} ${f.reg} ${f.type} ${f.squawk}`.toLowerCase();
        if (hay.includes(q)) {
          out.push({
            label: f.callsign || f.icao.toUpperCase(),
            hint: f.isEmergency ? `⚠ ${f.squawk} acil` : `✦ askeri · ${f.type || 'MIL'}`,
            go: () => ctx.selection?.select(PICK_KIND, f.icao, true),
          });
          if (out.length >= 6) break;
        }
      }
      return out;
    },
  });
}
