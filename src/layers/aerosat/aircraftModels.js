// AeroSat 3D Aircraft Model Mapper, LOD GLB Manager, Altitude-Colored Catmull-Rom Trails & Nadir Drop Lines.
// Clean-room MIT implementation using ICAO Doc 8643 type designators & RTCA DO-260B ADS-B emitter categories.

export const MODEL_KEYS = Object.freeze([
  'a380',
  'b737',
  'narrowbody',
  'widebody-2eng',
  'widebody-4eng',
  'regional-jet',
  'light-prop',
  'turboprop',
  'helicopter',
  'bizjet',
  'glider',
  'fighter',
  'drone',
  'generic',
]);

// ICAO Doc 8643 aircraft type designator -> 14 silhouette keys
const ICAO_TYPE_MAP = Object.freeze({
  // Super-heavy double-deck
  A388: 'a380', A380: 'a380',

  // Boeing 737 family
  B731: 'b737', B732: 'b737', B733: 'b737', B734: 'b737', B735: 'b737',
  B736: 'b737', B737: 'b737', B738: 'b737', B739: 'b737',
  B37M: 'b737', B38M: 'b737', B39M: 'b737', B3XM: 'b737', P8: 'b737',

  // Single-aisle narrowbodies (A320 / B757 / MD80 / B717)
  A318: 'narrowbody', A319: 'narrowbody', A320: 'narrowbody', A321: 'narrowbody',
  A19N: 'narrowbody', A20N: 'narrowbody', A21N: 'narrowbody',
  B752: 'narrowbody', B753: 'narrowbody', B712: 'narrowbody',
  MD81: 'narrowbody', MD82: 'narrowbody', MD83: 'narrowbody', MD87: 'narrowbody', MD88: 'narrowbody', MD90: 'narrowbody',
  C919: 'narrowbody', T204: 'narrowbody',

  // Twin-engine widebodies (B767 / B777 / B787 / A300 / A310 / A330 / A350)
  A306: 'widebody-2eng', A30B: 'widebody-2eng', A310: 'widebody-2eng',
  A332: 'widebody-2eng', A333: 'widebody-2eng', A337: 'widebody-2eng', A338: 'widebody-2eng', A339: 'widebody-2eng',
  A359: 'widebody-2eng', A35K: 'widebody-2eng',
  B762: 'widebody-2eng', B763: 'widebody-2eng', B764: 'widebody-2eng', KC46: 'widebody-2eng',
  B772: 'widebody-2eng', B773: 'widebody-2eng', B77L: 'widebody-2eng', B77W: 'widebody-2eng', B778: 'widebody-2eng', B779: 'widebody-2eng',
  B788: 'widebody-2eng', B789: 'widebody-2eng', B78X: 'widebody-2eng',

  // Four-engine widebodies & heavy military transports (B747 / A340 / C-17 / C-5 / IL-76 / AN-124 / KC-135)
  B741: 'widebody-4eng', B742: 'widebody-4eng', B743: 'widebody-4eng', B744: 'widebody-4eng', B748: 'widebody-4eng', B74S: 'widebody-4eng',
  A342: 'widebody-4eng', A343: 'widebody-4eng', A345: 'widebody-4eng', A346: 'widebody-4eng',
  C17: 'widebody-4eng', C5M: 'widebody-4eng', C5: 'widebody-4eng',
  IL76: 'widebody-4eng', IL96: 'widebody-4eng', A124: 'widebody-4eng',
  K35R: 'widebody-4eng', K35E: 'widebody-4eng', R135: 'widebody-4eng', E3TF: 'widebody-4eng', E3CF: 'widebody-4eng', E6: 'widebody-4eng',

  // Regional jets (Embraer E-Jet / CRJ / A220 / BAe146 / Fokker / SSJ)
  E135: 'regional-jet', E145: 'regional-jet', E170: 'regional-jet', E175: 'regional-jet',
  E190: 'regional-jet', E195: 'regional-jet', E290: 'regional-jet', E295: 'regional-jet',
  CRJ1: 'regional-jet', CRJ2: 'regional-jet', CRJ7: 'regional-jet', CRJ9: 'regional-jet', CRJX: 'regional-jet',
  BCS1: 'regional-jet', BCS3: 'regional-jet', A221: 'regional-jet', A223: 'regional-jet',
  B461: 'regional-jet', B462: 'regional-jet', B463: 'regional-jet', RJ85: 'regional-jet', RJ1H: 'regional-jet',
  F70: 'regional-jet', F100: 'regional-jet', SU95: 'regional-jet',

  // Business jets (Gulfstream / Bombardier Global & Challenger / Cessna Citation / Falcon / Learjet / Phenom / Pilatus PC-24)
  C25A: 'bizjet', C25B: 'bizjet', C25C: 'bizjet', C500: 'bizjet', C510: 'bizjet', C525: 'bizjet',
  C550: 'bizjet', C560: 'bizjet', C56X: 'bizjet', C650: 'bizjet', C680: 'bizjet', C68A: 'bizjet', C700: 'bizjet', C750: 'bizjet',
  CL30: 'bizjet', CL35: 'bizjet', CL60: 'bizjet', GL5T: 'bizjet', GL7T: 'bizjet', GLEX: 'bizjet',
  GLF4: 'bizjet', GLF5: 'bizjet', GLF6: 'bizjet', G280: 'bizjet', GA5C: 'bizjet', GA6C: 'bizjet', GA7C: 'bizjet',
  FA10: 'bizjet', FA20: 'bizjet', FA50: 'bizjet', FA7X: 'bizjet', FA8X: 'bizjet', F900: 'bizjet', F2TH: 'bizjet',
  LJ35: 'bizjet', LJ40: 'bizjet', LJ45: 'bizjet', LJ60: 'bizjet', LJ75: 'bizjet',
  E50P: 'bizjet', E55P: 'bizjet', E545: 'bizjet', E550: 'bizjet', H25B: 'bizjet', HDJT: 'bizjet', PC24: 'bizjet',

  // Turboprops (ATR / Dash-8 / C-130 / A400M / CN-235 / C-295 / King Air / PC-12 / TBM / Saab)
  AT43: 'turboprop', AT45: 'turboprop', AT72: 'turboprop', AT75: 'turboprop', AT76: 'turboprop',
  DH8A: 'turboprop', DH8B: 'turboprop', DH8C: 'turboprop', DH8D: 'turboprop',
  C130: 'turboprop', C30J: 'turboprop', A400: 'turboprop', CN35: 'turboprop', C295: 'turboprop',
  BE20: 'turboprop', BE30: 'turboprop', B350: 'turboprop', BE9L: 'turboprop',
  PC12: 'turboprop', TBM7: 'turboprop', TBM8: 'turboprop', TBM9: 'turboprop',
  SF34: 'turboprop', SB20: 'turboprop', JS32: 'turboprop', JS41: 'turboprop',
  DHC6: 'turboprop', C208: 'turboprop', P180: 'turboprop', AN26: 'turboprop', AN32: 'turboprop', P3: 'turboprop', E2: 'turboprop',

  // Light piston / single-engine prop
  C150: 'light-prop', C152: 'light-prop', C172: 'light-prop', C182: 'light-prop', C206: 'light-prop', C210: 'light-prop',
  PA28: 'light-prop', P28A: 'light-prop', P28R: 'light-prop', PA32: 'light-prop', PA34: 'light-prop', PA44: 'light-prop', PA46: 'light-prop',
  SR20: 'light-prop', SR22: 'light-prop', DA20: 'light-prop', DA40: 'light-prop', DA42: 'light-prop', DA62: 'light-prop',
  BE36: 'light-prop', BE58: 'light-prop', M20P: 'light-prop', M20T: 'light-prop', DR40: 'light-prop', RV7: 'light-prop', RV10: 'light-prop',

  // Helicopters & tiltrotors
  H60: 'helicopter', UH60: 'helicopter', S70: 'helicopter', S76: 'helicopter', S92: 'helicopter',
  H125: 'helicopter', H135: 'helicopter', H145: 'helicopter', H160: 'helicopter', H175: 'helicopter', H225: 'helicopter',
  AS50: 'helicopter', AS55: 'helicopter', AS65: 'helicopter', AS32: 'helicopter',
  EC20: 'helicopter', EC30: 'helicopter', EC35: 'helicopter', EC45: 'helicopter', EC55: 'helicopter', EC75: 'helicopter',
  AW09: 'helicopter', A109: 'helicopter', A119: 'helicopter', A139: 'helicopter', A169: 'helicopter', A189: 'helicopter',
  B06: 'helicopter', B212: 'helicopter', B407: 'helicopter', B412: 'helicopter', B429: 'helicopter', B505: 'helicopter',
  R22: 'helicopter', R44: 'helicopter', R66: 'helicopter',
  CH47: 'helicopter', H47: 'helicopter', H53: 'helicopter', H64: 'helicopter',
  MI8: 'helicopter', MI17: 'helicopter', MI24: 'helicopter', NH90: 'helicopter', T129: 'helicopter', V22: 'helicopter',

  // Gliders & sailplanes
  GLID: 'glider', ASW2: 'glider', ASK2: 'glider', DG80: 'glider', LS8: 'glider', DISC: 'glider', VENT: 'glider',

  // Military fighters, trainers & tactical jets
  F15: 'fighter', F16: 'fighter', F18: 'fighter', FA18: 'fighter', F18H: 'fighter', F18S: 'fighter',
  F22: 'fighter', F35: 'fighter', F4: 'fighter', F5: 'fighter',
  EUFI: 'fighter', RFAL: 'fighter', GRIF: 'fighter', TORN: 'fighter', MIR2: 'fighter',
  SU24: 'fighter', SU25: 'fighter', SU27: 'fighter', SU30: 'fighter', SU34: 'fighter', SU35: 'fighter', MIG29: 'fighter', MG29: 'fighter',
  T38: 'fighter', T6: 'fighter', T45: 'fighter', HAWK: 'fighter', M346: 'fighter', L39: 'fighter', L159: 'fighter', ALPHA: 'fighter',
  A10: 'fighter', B1: 'fighter', B2: 'fighter', B52: 'fighter', U2: 'fighter',

  // UAVs & drones (including Turkish & NATO MALE/HALE systems)
  TB2: 'drone', BTB2: 'drone', AKNC: 'drone', ANKA: 'drone', AKSG: 'drone',
  MQ1: 'drone', MQ9: 'drone', RQ4: 'drone', RQ7: 'drone', Q4: 'drone', Q9: 'drone',
  HRON: 'drone', HERM: 'drone', UAV: 'drone', RPAS: 'drone',
});

// RTCA DO-260B ADS-B emitter category fallback
const EMITTER_CATEGORY_MAP = Object.freeze({
  A1: 'light-prop',      // Light (< 15,500 lbs)
  A2: 'regional-jet',    // Small (15,500 to 75,000 lbs)
  A3: 'narrowbody',      // Large (75,000 to 300,000 lbs)
  A4: 'widebody-2eng',   // High vortex large (B757 etc.)
  A5: 'widebody-2eng',   // Heavy (> 300,000 lbs)
  A6: 'fighter',         // High performance (> 5g & > 400 kt)
  A7: 'helicopter',      // Rotorcraft
  B1: 'glider',          // Glider / sailplane
  B2: 'generic',         // Lighter-than-air
  B4: 'light-prop',      // Ultralight / hang-glider
  B6: 'drone',           // Unmanned aerial vehicle (UAV)
});

export function resolveAircraftModelKey(typeCode, category) {
  const t = String(typeCode || '').trim().toUpperCase();
  if (t) {
    if (ICAO_TYPE_MAP[t]) return ICAO_TYPE_MAP[t];
    // Prefix heuristics for variants not explicitly enumerated
    if (/^A38/.test(t)) return 'a380';
    if (/^B73|^B3[789X]M/.test(t)) return 'b737';
    if (/^A3[12]|^A2[01]N|^B75/.test(t)) return 'narrowbody';
    if (/^B74|^A34/.test(t)) return 'widebody-4eng';
    if (/^B7[678]|^A3[35]/.test(t)) return 'widebody-2eng';
    if (/^CRJ|^E1[3479]|^E29|^BCS/.test(t)) return 'regional-jet';
    if (/^AT[47]|^DH8|^C130|^C30/.test(t)) return 'turboprop';
    if (/^H1[2-7]|^EC[2-7]|^AW1|^AS[356]|^UH|^CH4/.test(t)) return 'helicopter';
    if (/^F1[568]|^F22|^F35|^SU[23]|^MG2/.test(t)) return 'fighter';
    if (/^MQ|^RQ|^TB2|^ANKA|^AKNC/.test(t)) return 'drone';
  }
  const cat = String(category || '').trim().toUpperCase();
  if (cat && EMITTER_CATEGORY_MAP[cat]) return EMITTER_CATEGORY_MAP[cat];
  return 'generic';
}

export function getAircraftModelUrl(key) {
  const safeKey = MODEL_KEYS.includes(key) ? key : 'generic';
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  return `${base.endsWith('/') ? base : base + '/'}models/aircraft/${safeKey}.glb`;
}

// ── Altitude Color Ramp: Low (<3000m) Cyan -> Mid (3000-9000m) Emerald -> High (>9000m) Gold ──
const RAMP_LOW = [56, 242, 255];   // #38f2ff cyan
const RAMP_MID = [34, 197, 94];    // #22c55e emerald
const RAMP_HIGH = [250, 204, 21];  // #facc15 gold

function lerpRgb(a, b, t) {
  const u = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * u),
    Math.round(a[1] + (b[1] - a[1]) * u),
    Math.round(a[2] + (b[2] - a[2]) * u),
  ];
}

export function altitudeRgb(altMeters) {
  const alt = Math.max(0, Number(altMeters) || 0);
  if (alt <= 3000) return lerpRgb(RAMP_LOW, RAMP_MID, (alt / 3000) * 0.5);
  if (alt <= 9000) return lerpRgb(RAMP_LOW, RAMP_MID, 0.5 + ((alt - 3000) / 6000) * 0.5);
  return lerpRgb(RAMP_MID, RAMP_HIGH, Math.min(1, (alt - 9000) / 4500));
}

export function altitudeColorCss(altMeters) {
  const [r, g, b] = altitudeRgb(altMeters);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function altitudeCesiumColor(Cesium, altMeters, alpha = 1.0) {
  const [r, g, b] = altitudeRgb(altMeters);
  return new Cesium.Color(r / 255, g / 255, b / 255, alpha);
}

// ── Centripetal Catmull-Rom 3D Spline Smoothing for Observed Flight Trails ──
export function catmullRom3D(points, samplesPerSegment = 5) {
  if (!points || points.length < 3) return points ? points.slice() : [];
  const out = [];
  const n = points.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(n - 1, i + 2)];
    for (let s = 0; s < samplesPerSegment; s++) {
      const t = s / samplesPerSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      const interp = (a, b, c, d) =>
        0.5 * (
          (2 * b) +
          (-a + c) * t +
          (2 * a - 5 * b + 4 * c - d) * t2 +
          (-a + 3 * b - 3 * c + d) * t3
        );
      out.push({
        lon: interp(p0.lon, p1.lon, p2.lon, p3.lon),
        lat: interp(p0.lat, p1.lat, p2.lat, p3.lat),
        alt: Math.max(0, interp(p0.alt, p1.alt, p2.alt, p3.alt)),
      });
    }
  }
  out.push(points[n - 1]);
  return out;
}

// Draw smoothed altitude-colored 3D flight trail into a Cesium.PolylineCollection
export function drawAltitudeTrail(Cesium, polylineCollection, rawPoints, opts = {}) {
  if (!rawPoints || rawPoints.length < 2) return;
  const { isSelected = false, isEmergency = false, samplesPerSegment = 5 } = opts;
  const pts = rawPoints.length >= 3 ? catmullRom3D(rawPoints, samplesPerSegment) : rawPoints;
  const width = isSelected ? 7.5 : 4.5;
  const alpha = isSelected ? 0.96 : 0.78;
  const glowPower = isSelected ? 0.26 : 0.16;

  // Emergency squawk keeps unmistakable red glow for safety
  if (isEmergency) {
    polylineCollection.add({
      positions: pts.map((p) => Cesium.Cartesian3.fromDegrees(p.lon, p.lat, p.alt)),
      width: isSelected ? 9 : 6,
      arcType: Cesium.ArcType.NONE,
      material: Cesium.Material.fromType('PolylineGlow', {
        color: Cesium.Color.fromCssColorString('#ff3b5c').withAlpha(alpha),
        glowPower,
        taperPower: 0.65,
      }),
    });
    return;
  }

  // Group consecutive points by altitude color band so climbs/descents visibly shift Cyan -> Emerald -> Gold
  const bandOf = (alt) => (alt < 3000 ? 0 : alt < 9000 ? 1 : 2);
  let segStart = 0;
  while (segStart < pts.length - 1) {
    const band = bandOf(pts[segStart].alt);
    let segEnd = segStart + 1;
    while (segEnd < pts.length - 1 && bandOf(pts[segEnd].alt) === band) segEnd++;
    const slice = pts.slice(segStart, segEnd + 1);
    const midAlt = slice[Math.floor(slice.length / 2)].alt;
    polylineCollection.add({
      positions: slice.map((p) => Cesium.Cartesian3.fromDegrees(p.lon, p.lat, p.alt)),
      width,
      arcType: Cesium.ArcType.NONE,
      material: Cesium.Material.fromType('PolylineGlow', {
        color: altitudeCesiumColor(Cesium, midAlt, alpha),
        glowPower,
        taperPower: 0.85,
      }),
    });
    segStart = segEnd;
  }
}

// ── Cesium 3D LOD .glb Aircraft Manager + Nadir Drop Lines ──
function shortestAngleDeltaDeg(fromDeg, toDeg) {
  let d = ((toDeg - fromDeg + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

export function createAircraft3DManager({
  Cesium,
  scene,
  viewer,
  LOW_POWER = false,
  pickKind = 'flight',
  getSelectedKey = () => null,
  tintColorFn = null,
}) {
  const modelCollection = scene.primitives.add(new Cesium.PrimitiveCollection());
  const nadirLines = scene.primitives.add(new Cesium.PolylineCollection());
  const shadowDots = scene.primitives.add(new Cesium.PointPrimitiveCollection());

  const maxModels = LOW_POWER ? 20 : 60;
  const lodHeightM = LOW_POWER ? 250_000 : 650_000;
  const nadirHeightM = LOW_POWER ? 180_000 : 350_000;

  // icao -> { key, modelKey, model, loading, ready, lastTrack, bankRad, destroyed }
  const active = new Map();
  let destroyed = false;

  function computeModelMatrix(lon, lat, alt, trackDeg, vrateMs, velMs, bankRad) {
    const pos = Cesium.Cartesian3.fromDegrees(lon, lat, Math.max(0, alt || 0));
    // glTF 2.0 +Z nose maps to Cesium local +X; heading = track - 90 deg aligns +X with true track clockwise from North
    const heading = Cesium.Math.toRadians((trackDeg || 0) - 90);
    const pitch = Math.max(-0.3, Math.min(0.3, Math.atan2(vrateMs || 0, Math.max(velMs || 0, 42))));
    const hpr = new Cesium.HeadingPitchRoll(heading, pitch, bankRad || 0);
    return Cesium.Transforms.headingPitchRollToFixedFrame(pos, hpr);
  }

  function removeOne(icao) {
    const entry = active.get(icao);
    if (!entry) return;
    entry.destroyed = true;
    if (entry.model && !entry.model.isDestroyed?.()) {
      modelCollection.remove(entry.model);
    }
    active.delete(icao);
  }

  function clear() {
    for (const icao of [...active.keys()]) removeOne(icao);
    nadirLines.removeAll();
    shadowDots.removeAll();
  }

  function sync(recordsIterable, { enabled = true, show3D = true, showNadir = true } = {}) {
    if (destroyed) return;
    nadirLines.removeAll();
    shadowDots.removeAll();

    const camCarto = viewer?.camera?.positionCartographic;
    const camHeight = camCarto ? camCarto.height : Infinity;
    const camPos = viewer?.camera?.positionWC;

    if (!enabled || !show3D || !camPos || camHeight > lodHeightM) {
      // Zoomed out or disabled: remove 3D models cleanly and keep billboards visible
      if (active.size) {
        for (const icao of [...active.keys()]) removeOne(icao);
      }
      return;
    }

    const selKey = getSelectedKey();
    const maxDist = Math.max(camHeight * 2.8, 350_000);
    const candidates = [];

    for (const rec of recordsIterable) {
      if (!rec || !rec.bb) continue;
      // Respect layer visibility (if billboard was hidden only because we replaced it with a 3D model, rec._wasHiddenBy3D marks it)
      const logicallyVisible = rec.bb.show || rec._hiddenBy3D;
      if (!logicallyVisible) continue;
      const lon = rec.cur?.lon ?? rec.lon;
      const lat = rec.cur?.lat ?? rec.lat;
      const alt = Math.max(0, rec.alt || 0);
      const pos = Cesium.Cartesian3.fromDegrees(lon, lat, alt);
      const dist = Cesium.Cartesian3.distance(camPos, pos);
      const isSel = selKey === rec.icao;
      if (!isSel && dist > maxDist) continue;
      candidates.push({ rec, lon, lat, alt, pos, dist, isSel });
    }

    candidates.sort((a, b) => (a.isSel === b.isSel ? a.dist - b.dist : a.isSel ? -1 : 1));
    const chosen = candidates.slice(0, maxModels);
    const chosenSet = new Set(chosen.map((c) => c.rec.icao));

    // Remove models no longer in LOD set & restore their billboards
    for (const icao of [...active.keys()]) {
      if (!chosenSet.has(icao)) removeOne(icao);
    }
    for (const rec of recordsIterable) {
      if (rec._hiddenBy3D && !chosenSet.has(rec.icao)) {
        rec._hiddenBy3D = false;
        rec.bb.show = true;
      }
    }

    const drawNadir = showNadir && camHeight < nadirHeightM;

    for (const { rec, lon, lat, alt, pos, isSel } of chosen) {
      const modelKey = resolveAircraftModelKey(rec.type, rec.category);
      const prev = active.get(rec.icao);

      // Compute smooth bank/roll angle from heading change
      let bankRad = prev?.bankRad || 0;
      if (prev && Number.isFinite(rec.track) && Number.isFinite(prev.lastTrack)) {
        const dTrack = shortestAngleDeltaDeg(prev.lastTrack, rec.track);
        const targetBank = Math.max(-0.34, Math.min(0.34, -dTrack * 0.025));
        bankRad = bankRad * 0.72 + targetBank * 0.28;
      }

      const matrix = computeModelMatrix(lon, lat, alt, rec.track, rec.vrate, rec.vel, bankRad);
      const tint = tintColorFn
        ? tintColorFn(rec, isSel)
        : (isSel ? Cesium.Color.WHITE : altitudeCesiumColor(Cesium, alt, 1.0));

      if (!prev || prev.modelKey !== modelKey) {
        if (prev) removeOne(rec.icao);
        const entry = {
          key: rec.icao,
          modelKey,
          model: null,
          loading: true,
          ready: false,
          lastTrack: rec.track || 0,
          bankRad,
          destroyed: false,
        };
        active.set(rec.icao, entry);

        Cesium.Model.fromGltfAsync({
          url: getAircraftModelUrl(modelKey),
          modelMatrix: matrix,
          id: { kind: pickKind, key: rec.icao },
          minimumPixelSize: LOW_POWER ? 26 : 32,
          maximumScale: 1800,
          color: tint,
          colorBlendMode: Cesium.ColorBlendMode.MIX,
          colorBlendAmount: isSel ? 0.22 : 0.42,
        }).then((model) => {
          if (destroyed || entry.destroyed || active.get(rec.icao) !== entry) {
            if (!model.isDestroyed?.()) model.destroy?.();
            return;
          }
          modelCollection.add(model);
          entry.model = model;
          entry.loading = false;
          entry.ready = true;
          if (rec.bb) {
            rec.bb.show = false;
            rec._hiddenBy3D = true;
          }
        }).catch(() => {
          entry.loading = false;
          if (rec.bb && rec._hiddenBy3D) {
            rec._hiddenBy3D = false;
            rec.bb.show = true;
          }
        });
      } else {
        prev.lastTrack = rec.track || prev.lastTrack;
        prev.bankRad = bankRad;
        if (prev.ready && prev.model && !prev.model.isDestroyed?.()) {
          prev.model.modelMatrix = matrix;
          prev.model.color = tint;
          if (rec.bb && rec.bb.show) {
            rec.bb.show = false;
            rec._hiddenBy3D = true;
          }
        }
      }

      // Subtle vertical ground-projection (nadir drop line) + faint shadow dot
      if ((drawNadir || isSel) && alt > 120) {
        const groundPos = Cesium.Cartesian3.fromDegrees(lon, lat, 12);
        const lineCol = isSel
          ? Cesium.Color.fromCssColorString('#7ff6ff').withAlpha(0.55)
          : altitudeCesiumColor(Cesium, alt, 0.26);
        nadirLines.add({
          positions: [pos, groundPos],
          width: isSel ? 1.8 : 1.1,
          arcType: Cesium.ArcType.NONE,
          material: Cesium.Material.fromType('Color', { color: lineCol }),
        });
        shadowDots.add({
          position: groundPos,
          pixelSize: isSel ? 5 : 3,
          color: Cesium.Color.BLACK.withAlpha(0.45),
          outlineColor: lineCol,
          outlineWidth: 1,
        });
      }
    }
  }

  function step(recordsMap) {
    if (destroyed || !active.size) return;
    for (const [icao, entry] of active.entries()) {
      if (!entry.ready || !entry.model || entry.model.isDestroyed?.()) continue;
      const rec = recordsMap.get(icao);
      if (!rec) continue;
      const lon = rec.cur?.lon ?? rec.lon;
      const lat = rec.cur?.lat ?? rec.lat;
      entry.model.modelMatrix = computeModelMatrix(lon, lat, rec.alt, rec.track, rec.vrate, rec.vel, entry.bankRad);
    }
  }

  function destroy() {
    destroyed = true;
    clear();
    scene.primitives.remove(modelCollection);
    scene.primitives.remove(nadirLines);
    scene.primitives.remove(shadowDots);
  }

  return {
    sync,
    step,
    clear,
    destroy,
    get activeCount() { return active.size; },
    lodHeightM,
    maxModels,
  };
}
