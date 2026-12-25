// AeroSat helper: Canlı Kokpit HUD (1. şahıs / 3. şahıs takip) + Yörünge Sürüşü camera modes.
// Self-contained DOM overlay + Cesium scene.preUpdate camera controller.
// Uses ONLY live telemetry supplied by the calling layer (ADS-B records / SGP4 propagation).
// Nothing is simulated: dead-reckoning only extrapolates the last real ADS-B fix with its real
// ground speed, heading and vertical rate, and is capped in time.

const STYLE_ID = 'aerosat-cockpit-hud-style';
const ROOT_ID = 'aerosat-cockpit-hud';
const MAX_EXTRAP_S = 45; // never extrapolate an ADS-B fix beyond 45 s
const LOST_MS = 90 * 1000; // exit if the tracked object vanished from live data

const CSS = `
#${ROOT_ID}{position:fixed;inset:0;z-index:9000;pointer-events:none;color:#7ff3ff;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.08em;text-shadow:0 0 6px rgba(56,242,255,.55),0 1px 2px rgba(0,0,0,.8);user-select:none}
#${ROOT_ID} .ac-reticle{position:absolute;left:50%;top:50%;width:min(46vmin,420px);height:min(46vmin,420px);transform:translate(-50%,-50%)}
#${ROOT_ID} .ac-reticle svg{width:100%;height:100%;overflow:visible}
#${ROOT_ID} .ac-tl{position:absolute;left:18px;top:64px;font-size:11px;line-height:1.55;max-width:46vw}
#${ROOT_ID} .ac-tl b{display:block;font-size:20px;letter-spacing:.14em;color:#b9fbff}
#${ROOT_ID} .ac-tl .ac-dim{color:rgba(160,235,245,.75)}
#${ROOT_ID} .ac-tr{position:absolute;right:18px;top:64px;text-align:right;font-size:11px;line-height:1.55}
#${ROOT_ID} .ac-tr .ac-clock{font-size:16px;color:#b9fbff}
#${ROOT_ID} .ac-badge{display:inline-block;margin-top:2px;padding:1px 7px;border:1px solid rgba(56,242,255,.55);border-radius:3px;background:rgba(4,22,30,.45);font-size:10px}
#${ROOT_ID} .ac-btns{margin-top:8px;display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap}
#${ROOT_ID} button{pointer-events:auto;cursor:pointer;font:inherit;font-size:10px;letter-spacing:.08em;padding:4px 9px;border-radius:3px;border:1px solid rgba(56,242,255,.6);background:rgba(3,18,26,.62);color:#9ff7ff}
#${ROOT_ID} button:hover{background:rgba(56,242,255,.18)}
#${ROOT_ID} .ac-bottom{position:absolute;left:50%;bottom:74px;transform:translateX(-50%);display:flex;gap:min(6vw,64px);align-items:flex-end;text-align:center}
#${ROOT_ID} .ac-metric{min-width:96px;padding:4px 10px;border:1px solid rgba(56,242,255,.35);background:rgba(3,16,24,.38);border-radius:3px}
#${ROOT_ID} .ac-metric small{display:block;font-size:9px;opacity:.8}
#${ROOT_ID} .ac-metric span{display:block;font-size:24px;color:#c8fcff;font-weight:700;letter-spacing:.06em}
#${ROOT_ID} .ac-tape{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);width:min(72vw,640px);height:44px;overflow:hidden;border-top:1px solid rgba(56,242,255,.45);background:linear-gradient(180deg,rgba(3,16,24,.42),rgba(3,16,24,0))}
#${ROOT_ID} .ac-tape canvas{width:100%;height:100%;display:block}
#${ROOT_ID} .ac-orbit .ac-reticle{opacity:.55}
#${ROOT_ID} .ac-lost{position:absolute;left:50%;top:22%;transform:translateX(-50%);font-size:12px;color:#ffd166}
@media (max-width:760px){
  #${ROOT_ID} .ac-tl{top:56px;left:10px;font-size:10px}
  #${ROOT_ID} .ac-tl b{font-size:15px}
  #${ROOT_ID} .ac-tr{top:56px;right:10px}
  #${ROOT_ID} .ac-bottom{bottom:64px;gap:8px}
  #${ROOT_ID} .ac-metric{min-width:72px;padding:3px 6px}
  #${ROOT_ID} .ac-metric span{font-size:17px}
}
`;

let active = null; // current session

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.appendChild(st);
}

function reticleSvg(orbit) {
  const ticks = [];
  for (let a = -60; a <= 60; a += 10) {
    if (a === 0) continue;
    const r1 = 150;
    const r2 = a % 30 === 0 ? 134 : 142;
    const rad = ((a - 90) * Math.PI) / 180;
    ticks.push(`<line x1="${(200 + r1 * Math.cos(rad)).toFixed(1)}" y1="${(200 + r1 * Math.sin(rad)).toFixed(1)}" x2="${(200 + r2 * Math.cos(rad)).toFixed(1)}" y2="${(200 + r2 * Math.sin(rad)).toFixed(1)}"/>`);
  }
  return `<svg viewBox="0 0 400 400" fill="none" stroke="rgba(110,240,255,.78)" stroke-width="1.6">
    <circle cx="200" cy="200" r="150" stroke="rgba(110,240,255,.55)"/>
    <circle cx="200" cy="200" r="168" stroke="rgba(110,240,255,.18)" stroke-dasharray="2 8"/>
    ${orbit ? '' : ticks.join('')}
    <line x1="200" y1="36" x2="200" y2="60"/>
    <path d="M192 40 L200 30 L208 40" />
    <line x1="120" y1="200" x2="170" y2="200"/>
    <line x1="230" y1="200" x2="280" y2="200"/>
    <line x1="170" y1="200" x2="170" y2="210"/>
    <line x1="230" y1="200" x2="230" y2="210"/>
    <circle cx="200" cy="200" r="3" fill="rgba(160,250,255,.9)" stroke="none"/>
    <path d="M150 236 L200 226 L250 236" stroke="rgba(110,240,255,.45)"/>
  </svg>`;
}

function fmtNum(n, d = 0) {
  if (n == null || !Number.isFinite(n)) return '—';
  return n.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function norm360(d) {
  return ((d % 360) + 360) % 360;
}

function lerpAngle(a, b, t) {
  const diff = ((b - a + 540) % 360) - 180;
  return norm360(a + diff * t);
}

function destPoint(lon, lat, bearingDeg, distM) {
  const R = 6371008.8;
  const br = (bearingDeg * Math.PI) / 180;
  const p1 = (lat * Math.PI) / 180;
  const l1 = (lon * Math.PI) / 180;
  const ad = distM / R;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(ad) + Math.cos(p1) * Math.sin(ad) * Math.cos(br));
  const l2 = l1 + Math.atan2(Math.sin(br) * Math.sin(ad) * Math.cos(p1), Math.cos(ad) - Math.sin(p1) * Math.sin(p2));
  return { lon: (((l2 * 180) / Math.PI + 540) % 360) - 180, lat: (p2 * 180) / Math.PI };
}

function drawTape(canvas, heading) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 600;
  const h = canvas.clientHeight || 44;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const pxPerDeg = w / 120; // ±60° visible
  const cx = w / 2;
  const start = Math.floor(heading - 60);
  const end = Math.ceil(heading + 60);
  g.strokeStyle = 'rgba(120,242,255,.8)';
  g.fillStyle = 'rgba(190,250,255,.92)';
  g.font = '10px ui-monospace, monospace';
  g.textAlign = 'center';
  g.lineWidth = 1;
  for (let d = start; d <= end; d++) {
    if (d % 5 !== 0) continue;
    const x = cx + (d - heading) * pxPerDeg;
    const major = d % 10 === 0;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, major ? 12 : 7);
    g.stroke();
    if (major) {
      const hd = Math.round(norm360(d));
      const card = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[hd];
      g.fillText(card || String(hd).padStart(3, '0'), x, 26);
    }
  }
  g.fillStyle = '#7ff3ff';
  g.beginPath();
  g.moveTo(cx - 5, 0);
  g.lineTo(cx + 5, 0);
  g.lineTo(cx, 6);
  g.closePath();
  g.fill();
}

function saveCamera(viewer) {
  const c = viewer.camera;
  const C3 = c.position.constructor;
  return {
    position: C3.clone(c.positionWC),
    direction: C3.clone(c.directionWC),
    up: C3.clone(c.upWC),
  };
}

function restoreCamera(viewer, Cesium, saved) {
  const cam = viewer.camera;
  cam.lookAtTransform(Cesium.Matrix4.IDENTITY);
  if (saved) {
    cam.setView({ destination: saved.position, orientation: { direction: saved.direction, up: saved.up } });
  }
}

function beginSession(viewer, Cesium, kind, onExit) {
  exitCockpitHud();
  ensureStyle();
  const scene = viewer.scene;
  const root = document.createElement('div');
  root.id = ROOT_ID;
  if (kind === 'orbit') root.classList.add('ac-orbit');
  document.body.appendChild(root);

  const prevRRM = scene.requestRenderMode;
  scene.requestRenderMode = false; // continuous frames for smooth camera while HUD is active
  if (scene.mode !== Cesium.SceneMode.SCENE3D) {
    try { scene.morphTo3D(0); } catch { /* ignore */ }
  }
  viewer.camera.cancelFlight?.();
  viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);

  const session = {
    kind,
    root,
    viewer,
    Cesium,
    saved: saveCamera(viewer),
    prevRRM,
    removePre: null,
    onKey: null,
    onExit,
    clockTimer: null,
  };
  session.onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      exitCockpitHud();
    }
  };
  window.addEventListener('keydown', session.onKey, true);
  active = session;
  return session;
}

export function isCockpitHudActive() {
  return !!active;
}

export function exitCockpitHud() {
  const s = active;
  if (!s) return;
  active = null;
  try { s.removePre?.(); } catch { /* ignore */ }
  if (s.onKey) window.removeEventListener('keydown', s.onKey, true);
  if (s.clockTimer) clearInterval(s.clockTimer);
  s.root?.remove();
  document.getElementById(STYLE_ID)?.remove();
  const scene = s.viewer.scene;
  restoreCamera(s.viewer, s.Cesium, s.saved);
  scene.requestRenderMode = s.prevRRM;
  scene.requestRender();
  try { s.onExit?.(); } catch { /* ignore */ }
}

function utcClock() {
  return new Date().toISOString().slice(11, 19) + ' UTC';
}

/**
 * Mode A — Canlı Kokpit HUD.
 * getFlightTelemetry() must return the latest LIVE record:
 *   { key, callsign, type, reg, squawk, lon, lat, alt (m), vel (m/s), track (deg), vrate (m/s), ground, seenAt (ms), routeText?, phase? }
 * or null if the aircraft is no longer in the live feed.
 */
export function enterCockpitMode(viewer, getFlightTelemetry, opts = {}) {
  const C = opts.Cesium;
  if (!viewer || !C || typeof getFlightTelemetry !== 'function') return false;
  const first = getFlightTelemetry();
  if (!first || !Number.isFinite(first.lon) || !Number.isFinite(first.lat)) return false;

  const s = beginSession(viewer, C, 'cockpit', opts.onExit);
  let view = opts.view === 'third' ? 'third' : 'first';
  let pitchOffset = 0;

  s.root.innerHTML = `
    <div class="ac-reticle">${reticleSvg(false)}</div>
    <div class="ac-tl"><b class="ac-cs"></b><span class="ac-sub"></span><br><span class="ac-dim ac-route"></span><br><span class="ac-phase"></span></div>
    <div class="ac-tr">
      <div class="ac-clock"></div>
      <div class="ac-badge ac-mode"></div>
      <div class="ac-btns">
        <button type="button" class="ac-pitch-up" title="Bakışı yukarı al">▲</button>
        <button type="button" class="ac-pitch-down" title="Bakışı aşağı al">▼</button>
        <button type="button" class="ac-toggle"></button>
        <button type="button" class="ac-exit" title="Çıkış (ESC)">✕ ÇIKIŞ · ESC</button>
      </div>
    </div>
    <div class="ac-bottom">
      <div class="ac-metric"><small>YER HIZI (KTS)</small><span class="ac-gs">—</span></div>
      <div class="ac-metric"><small>PUSULA</small><span class="ac-hdg">—</span></div>
      <div class="ac-metric"><small>İRTİFA (FT)</small><span class="ac-alt">—</span></div>
    </div>
    <div class="ac-tape"><canvas></canvas></div>`;

  const q = (sel) => s.root.querySelector(sel);
  const toggleBtn = q('.ac-toggle');
  const syncToggle = () => {
    toggleBtn.textContent = view === 'first' ? '🎥 3. ŞAHIS TAKİP' : '🛩️ 1. ŞAHIS KOKPİT';
    q('.ac-mode').textContent = view === 'first' ? 'CANLI KOKPİT HUD · 1. ŞAHIS' : 'CANLI TAKİP · 3. ŞAHIS';
  };
  syncToggle();
  toggleBtn.onclick = () => { view = view === 'first' ? 'third' : 'first'; syncToggle(); };
  q('.ac-exit').onclick = () => exitCockpitHud();
  q('.ac-pitch-up').onclick = () => { pitchOffset = Math.min(30, pitchOffset + 4); };
  q('.ac-pitch-down').onclick = () => { pitchOffset = Math.max(-40, pitchOffset - 4); };

  const disp = { lon: first.lon, lat: first.lat, alt: first.alt || 0, track: first.track || 0 };
  let lastT = performance.now();
  let lastSeenOk = Date.now();
  const scratch = { cam: new C.Cartesian3(), target: new C.Cartesian3(), dir: new C.Cartesian3(), up: new C.Cartesian3() };

  const update = () => {
    if (active !== s) return;
    const now = performance.now();
    const dt = Math.min(0.25, Math.max(0, (now - lastT) / 1000));
    lastT = now;
    const t = getFlightTelemetry();
    if (!t || !Number.isFinite(t.lon) || !Number.isFinite(t.lat)) {
      if (Date.now() - lastSeenOk > LOST_MS) exitCockpitHud();
      return;
    }
    lastSeenOk = Date.now();

    // Dead-reckon from the last real ADS-B fix using its real speed/heading/vertical rate.
    const ageS = Math.min(MAX_EXTRAP_S, Math.max(0, (Date.now() - (t.seenAt || Date.now())) / 1000));
    const gs = t.ground ? 0 : Math.max(0, t.vel || 0);
    const trk = Number.isFinite(t.track) ? t.track : disp.track;
    const dr = gs > 0.5 ? destPoint(t.lon, t.lat, trk, gs * ageS) : { lon: t.lon, lat: t.lat };
    const drAlt = Math.max(0, (t.alt || 0) + (t.ground ? 0 : (t.vrate || 0) * ageS));

    // Smooth convergence toward the dead-reckoned live target (no jumps between polls).
    const k = 1 - Math.exp(-dt / 0.35);
    let dLon = dr.lon - disp.lon;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    if (Math.abs(dLon) > 3 || Math.abs(dr.lat - disp.lat) > 3) {
      disp.lon = dr.lon; disp.lat = dr.lat; disp.alt = drAlt;
    } else {
      disp.lon = (((disp.lon + dLon * k) + 540) % 360) - 180;
      disp.lat += (dr.lat - disp.lat) * k;
      disp.alt += (drAlt - disp.alt) * k;
    }
    disp.track = lerpAngle(disp.track, trk, 1 - Math.exp(-dt / 0.6));

    const cam = viewer.camera;
    const hdgRad = C.Math.toRadians(disp.track);
    if (view === 'first') {
      cam.setView({
        destination: C.Cartesian3.fromDegrees(disp.lon, disp.lat, disp.alt + 35),
        orientation: { heading: hdgRad, pitch: C.Math.toRadians(-8 + pitchOffset), roll: 0 },
      });
    } else {
      const back = Math.max(900, disp.alt * 0.08 + 900);
      const above = Math.max(260, back * 0.28);
      const behind = destPoint(disp.lon, disp.lat, disp.track + 180, back);
      const camPos = C.Cartesian3.fromDegrees(behind.lon, behind.lat, disp.alt + above, undefined, scratch.cam);
      const ahead = destPoint(disp.lon, disp.lat, disp.track, back * 1.5);
      const tgt = C.Cartesian3.fromDegrees(ahead.lon, ahead.lat, disp.alt, undefined, scratch.target);
      const dir = C.Cartesian3.normalize(C.Cartesian3.subtract(tgt, camPos, scratch.dir), scratch.dir);
      const up = C.Cartesian3.normalize(C.Cartesian3.clone(camPos, scratch.up), scratch.up);
      // pitch offset for third person: rotate direction slightly around camera right
      if (pitchOffset) {
        const right = C.Cartesian3.normalize(C.Cartesian3.cross(dir, up, new C.Cartesian3()), new C.Cartesian3());
        const rot = C.Matrix3.fromQuaternion(C.Quaternion.fromAxisAngle(right, C.Math.toRadians(pitchOffset)));
        C.Matrix3.multiplyByVector(rot, dir, dir);
      }
      cam.setView({ destination: camPos, orientation: { direction: dir, up } });
    }

    const kt = (t.vel || 0) * 1.943844;
    q('.ac-gs').textContent = fmtNum(kt);
    q('.ac-hdg').textContent = `${String(Math.round(norm360(disp.track))).padStart(3, '0')}°`;
    q('.ac-alt').textContent = t.ground ? 'YERDE' : fmtNum(disp.alt * 3.28084);
    q('.ac-cs').textContent = t.callsign || String(t.key || '').toUpperCase();
    q('.ac-sub').textContent = [t.type, t.reg, t.squawk ? `SQK ${t.squawk}` : ''].filter(Boolean).join(' · ');
    q('.ac-route').textContent = t.routeText || '';
    let phase = t.phase;
    if (!phase) {
      if (t.ground) phase = 'YERDE';
      else if ((t.vrate || 0) > 2.5) phase = 'TIRMANIŞ';
      else if ((t.vrate || 0) < -2.5) phase = 'ALÇALIŞ';
      else phase = 'SEYİR';
    }
    q('.ac-phase').textContent = `FAZ · ${phase} · ADS-B CANLI`;
    q('.ac-clock').textContent = utcClock();
    drawTape(q('.ac-tape canvas'), disp.track);
  };

  s.removePre = viewer.scene.preUpdate.addEventListener(update);
  update();
  viewer.scene.requestRender();
  return true;
}

/**
 * Mode B — Yörünge Sürüşü.
 * getSatTelemetry() returns live SGP4 state:
 *   { key, name, norad, altKm, speedKmS, inclDeg, position: Cartesian3 (current frame coords),
 *     ahead: Cartesian3 (position a few seconds later, same frame) } or null.
 */
export function enterOrbitRideMode(viewer, getSatTelemetry, opts = {}) {
  const C = opts.Cesium;
  if (!viewer || !C || typeof getSatTelemetry !== 'function') return false;
  const first = getSatTelemetry();
  if (!first?.position) return false;

  const s = beginSession(viewer, C, 'orbit', opts.onExit);
  s.root.innerHTML = `
    <div class="ac-reticle">${reticleSvg(true)}</div>
    <div class="ac-tl"><b class="ac-cs"></b><span class="ac-sub"></span><br><span class="ac-dim">YÖRÜNGE SÜRÜŞÜ · SGP4 · CelesTrak TLE</span></div>
    <div class="ac-tr">
      <div class="ac-clock"></div>
      <div class="ac-badge">YÖRÜNGE SÜRÜŞÜ · ORBITAL RIDE-ALONG</div>
      <div class="ac-btns"><button type="button" class="ac-exit" title="Çıkış (ESC)">✕ ÇIKIŞ · ESC</button></div>
    </div>
    <div class="ac-bottom">
      <div class="ac-metric"><small>İRTİFA (KM)</small><span class="ac-alt">—</span></div>
      <div class="ac-metric"><small>HIZ (KM/S)</small><span class="ac-gs">—</span></div>
      <div class="ac-metric"><small>EĞİM</small><span class="ac-hdg">—</span></div>
    </div>`;
  const q = (sel) => s.root.querySelector(sel);
  q('.ac-exit').onclick = () => exitCockpitHud();

  let lastSeenOk = Date.now();
  const smoothVel = new C.Cartesian3();
  let haveVel = false;

  const update = () => {
    if (active !== s) return;
    const t = getSatTelemetry();
    if (!t?.position) {
      if (Date.now() - lastSeenOk > LOST_MS) exitCockpitHud();
      return;
    }
    lastSeenOk = Date.now();
    const P = t.position;
    const radial = C.Cartesian3.normalize(P, new C.Cartesian3());
    let fwd = t.ahead ? C.Cartesian3.subtract(t.ahead, P, new C.Cartesian3()) : new C.Cartesian3();
    // remove radial component
    const radComp = C.Cartesian3.multiplyByScalar(radial, C.Cartesian3.dot(fwd, radial), new C.Cartesian3());
    fwd = C.Cartesian3.subtract(fwd, radComp, fwd);
    if (C.Cartesian3.magnitude(fwd) < 1) {
      // Geostationary in Earth-fixed frame: look along local east
      fwd = C.Cartesian3.cross(C.Cartesian3.UNIT_Z, radial, fwd);
      if (C.Cartesian3.magnitude(fwd) < 1e-6) fwd = C.Cartesian3.cross(C.Cartesian3.UNIT_X, radial, fwd);
    }
    fwd = C.Cartesian3.normalize(fwd, fwd);
    if (haveVel) {
      C.Cartesian3.lerp(smoothVel, fwd, 0.08, smoothVel);
      if (C.Cartesian3.magnitude(smoothVel) > 1e-6) fwd = C.Cartesian3.normalize(smoothVel, fwd);
    } else {
      C.Cartesian3.clone(fwd, smoothVel);
      haveVel = true;
    }

    const altM = Math.max(200000, (t.altKm || 400) * 1000);
    const back = Math.min(900000, Math.max(60000, altM * 0.22));
    const above = back * 0.35;
    const camPos = C.Cartesian3.clone(P, new C.Cartesian3());
    C.Cartesian3.add(camPos, C.Cartesian3.multiplyByScalar(fwd, -back, new C.Cartesian3()), camPos);
    C.Cartesian3.add(camPos, C.Cartesian3.multiplyByScalar(radial, above, new C.Cartesian3()), camPos);

    // Look past the satellite, down toward Earth ahead of it (limb view).
    const lookAhead = C.Cartesian3.add(P, C.Cartesian3.multiplyByScalar(fwd, back * 2.2, new C.Cartesian3()), new C.Cartesian3());
    const target = C.Cartesian3.subtract(lookAhead, C.Cartesian3.multiplyByScalar(radial, altM * 0.55, new C.Cartesian3()), new C.Cartesian3());
    const dir = C.Cartesian3.normalize(C.Cartesian3.subtract(target, camPos, new C.Cartesian3()), new C.Cartesian3());
    const up = C.Cartesian3.normalize(camPos, new C.Cartesian3());
    viewer.camera.setView({ destination: camPos, orientation: { direction: dir, up } });

    q('.ac-cs').textContent = t.name || '';
    q('.ac-sub').textContent = `NORAD ${t.norad || t.key || '—'}`;
    q('.ac-alt').textContent = fmtNum(t.altKm, 1);
    q('.ac-gs').textContent = fmtNum(t.speedKmS, 2);
    q('.ac-hdg').textContent = t.inclDeg != null ? `${fmtNum(t.inclDeg, 2)}°` : '—';
    q('.ac-clock').textContent = utcClock();
  };

  s.removePre = viewer.scene.preUpdate.addEventListener(update);
  update();
  viewer.scene.requestRender();
  return true;
}
