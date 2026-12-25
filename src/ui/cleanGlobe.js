// Clean Globe + Nadir-inspired UX: cloud cover, "Temiz Küre" button, Turkish natural-language
// map command bar, minimal telemetry (LAT/LON · İRT · Kp · FPS) and GOD MODE tactical frame.
import './cleanGlobe.css';

const CLOUD_ALPHA = 0.42;

// ───────────────────────── helpers ─────────────────────────
function fold(s) {
  return String(s || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/[’'`´]/g, '')
    .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const PLACES = [
  ['istanbul', 'İstanbul', 41.0082, 28.9784, 60000],
  ['ankara', 'Ankara', 39.9334, 32.8597, 60000],
  ['izmir', 'İzmir', 38.4237, 27.1428, 60000],
  ['antalya', 'Antalya', 36.8969, 30.7133, 60000],
  ['bursa', 'Bursa', 40.1885, 29.061, 60000],
  ['londra', 'Londra', 51.5074, -0.1278, 60000], ['london', 'Londra', 51.5074, -0.1278, 60000],
  ['tokyo', 'Tokyo', 35.6762, 139.6503, 60000],
  ['new york', 'New York', 40.7128, -74.006, 60000], ['newyork', 'New York', 40.7128, -74.006, 60000],
  ['paris', 'Paris', 48.8566, 2.3522, 50000],
  ['dubai', 'Dubai', 25.2048, 55.2708, 60000],
  ['singapur', 'Singapur', 1.3521, 103.8198, 60000], ['singapore', 'Singapur', 1.3521, 103.8198, 60000],
  ['moskova', 'Moskova', 55.7558, 37.6173, 60000], ['moscow', 'Moskova', 55.7558, 37.6173, 60000],
  ['kiev', 'Kiev', 50.4501, 30.5234, 60000], ['kyiv', 'Kiev', 50.4501, 30.5234, 60000],
  ['tel aviv', 'Tel Aviv', 32.0853, 34.7818, 50000], ['telaviv', 'Tel Aviv', 32.0853, 34.7818, 50000],
  ['tahran', 'Tahran', 35.6892, 51.389, 60000], ['tehran', 'Tahran', 35.6892, 51.389, 60000],
  ['suveys', 'Süveyş Kanalı', 30.45, 32.35, 180000], ['suez', 'Süveyş Kanalı', 30.45, 32.35, 180000],
  ['hurmuz', 'Hürmüz Boğazı', 26.5667, 56.25, 220000], ['hormuz', 'Hürmüz Boğazı', 26.5667, 56.25, 220000],
  ['austin', 'Austin', 30.2672, -97.7431, 40000],
  ['los angeles', 'Los Angeles', 34.0522, -118.2437, 80000],
  ['pekin', 'Pekin', 39.9042, 116.4074, 60000], ['beijing', 'Pekin', 39.9042, 116.4074, 60000],
  ['seul', 'Seul', 37.5665, 126.978, 50000], ['seoul', 'Seul', 37.5665, 126.978, 50000],
  ['roma', 'Roma', 41.9028, 12.4964, 50000], ['rome', 'Roma', 41.9028, 12.4964, 50000],
  ['berlin', 'Berlin', 52.52, 13.405, 50000],
  ['atina', 'Atina', 37.9838, 23.7275, 50000], ['athens', 'Atina', 37.9838, 23.7275, 50000],
  ['kahire', 'Kahire', 30.0444, 31.2357, 60000], ['cairo', 'Kahire', 30.0444, 31.2357, 60000],
  ['madrid', 'Madrid', 40.4168, -3.7038, 50000],
  ['washington', 'Washington', 38.9072, -77.0369, 50000],
  ['pekin', 'Pekin', 39.9042, 116.4074, 60000],
  ['sidney', 'Sidney', -33.8688, 151.2093, 60000], ['sydney', 'Sidney', -33.8688, 151.2093, 60000],
  ['bab el mendeb', 'Babülmendep', 12.58, 43.33, 220000], ['babulmendep', 'Babülmendep', 12.58, 43.33, 220000],
  ['cebelitarik', 'Cebelitarık', 35.96, -5.5, 150000],
  ['malakka', 'Malakka Boğazı', 2.5, 101.3, 300000],
  ['panama', 'Panama Kanalı', 9.08, -79.68, 150000],
  ['canakkale', 'Çanakkale Boğazı', 40.15, 26.4, 40000],
  ['kapadokya', 'Kapadokya', 38.643, 34.83, 30000],
  ['turkiye', 'Türkiye', 39.0, 35.2, 1600000], ['turkey', 'Türkiye', 39.0, 35.2, 1600000],
  ['dunya', 'Küresel görünüm', 30.0, 32.0, 16000000], ['kure', 'Küresel görünüm', 30.0, 32.0, 16000000],
].map(([key, label, lat, lon, alt]) => ({ key, label, lat, lon, alt }));

// Layer keyword → registry ids (folded keywords). Order matters: more specific first.
const LAYER_WORDS = [
  { keys: ['bulut ortusu', 'bulut'], ids: ['cloud-cover'], label: 'Bulut Örtüsü' },
  { keys: ['askeri'], ids: ['aerosat-mil'], label: 'Askeri uçuşlar' },
  { keys: ['hava durumu', 'hava kalitesi'], ids: null },
  { keys: ['ucus', 'ucak', 'hava trafigi', 'flight', 'aircraft', 'ucusu', 'ucuslar'], ids: ['flights'], label: 'Uçuşlar' },
  { keys: ['uydu', 'iss', 'satellite', 'turksat'], ids: ['sats', 'aerosat-trsats'], label: 'Uydular', primaryOnly: true },
  { keys: ['deprem', 'sarsinti', 'quake', 'earthquake', 'sismik'], ids: ['quakes', 'gw-quakes'], label: 'Depremler' },
  { keys: ['yangin', 'fire', 'termal nokta'], ids: ['gw-firms'], label: 'Yangınlar' },
  { keys: ['afet', 'dogal olay', 'firtina', 'disaster', 'gdacs'], ids: ['events', 'gw-gdacs'], label: 'Afetler' },
  { keys: ['gemi', 'deniz trafigi', 'ais', 'ship', 'gemiler'], ids: ['maritime-ais'], label: 'Gemiler' },
  { keys: ['kablo', 'cable'], ids: ['maritime-cables', 'cables'], label: 'Denizaltı kabloları', primaryOnly: true },
  { keys: ['bogaz', 'kanal', 'chokepoint', 'gecit'], ids: ['maritime-chokepoints'], label: 'Boğazlar' },
  { keys: ['nukleer', 'nuclear', 'akkuyu santral'], ids: ['maritime-nuclear'], label: 'Nükleer tesisler' },
  { keys: ['liman', 'port'], ids: ['maritime-ports'], label: 'Limanlar' },
  { keys: ['kamera', 'cctv', 'camera'], ids: ['vision-cameras', 'cctv'], label: 'Kameralar', primaryOnly: true },
  { keys: ['siber', 'cyber', 'kesinti'], ids: ['cyber-threats', 'cyber-outages'], label: 'Siber' },
  { keys: ['jeopolitik', 'kriz', 'catisma', 'geopol', 'conflict'], ids: ['geopol-conflicts', 'geopol-airspace'], label: 'Jeopolitik' },
  { keys: ['radyo', 'radio'], ids: ['radiosat-radio'], label: 'Radyo' },
  { keys: ['yagis', 'radar'], ids: ['radar'], label: 'Yağış radarı' },
  { keys: ['fay'], ids: ['gw-faults'], label: 'Fay hatları' },
  { keys: ['haber'], ids: ['news'], label: 'Haber bandı' },
  { keys: ['gps'], ids: ['aerosat-gpsjam'], label: 'GPS jamming' },
];

const OFF_RE = /\b(kapat|kapa|gizle|kaldir|sil|kapatin|off|hide|disable)\b/;
const ON_RE = /\b(ac|acsana|goster|getir|ekle|aktif|on|show|enable|acik)\b/;

export function initCleanGlobe(ctx, registry) {
  if (window.__cleanGlobeInit) return window.__cleanGlobeInit;
  const { Cesium, viewer, $, BASE } = ctx;

  // ───────────── Cloud cover (Bulut Örtüsü) ─────────────
  let cloudLayer = null;
  let cloudWanted = true;
  async function loadClouds() {
    const url = `${BASE || '/'}textures/earth-clouds.webp`;
    try {
      let provider;
      if (typeof Cesium.SingleTileImageryProvider.fromUrl === 'function') {
        provider = await Cesium.SingleTileImageryProvider.fromUrl(url, { credit: 'Bulut dokusu: NASA Blue Marble / three.js (MIT)' });
      } else {
        provider = new Cesium.SingleTileImageryProvider({ url, credit: 'Bulut dokusu: NASA Blue Marble' });
      }
      cloudLayer = viewer.imageryLayers.addImageryProvider(provider);
      cloudLayer.alpha = CLOUD_ALPHA;
      cloudLayer.brightness = 1.05;
      cloudLayer.show = cloudWanted;
      // Keep reference labels (if any) above the clouds
      const n = viewer.imageryLayers.length;
      for (let i = 0; i < n; i++) {
        const l = viewer.imageryLayers.get(i);
        const credit = String(l.imageryProvider?.credit?.html || l.imageryProvider?.credit || '');
        if (l !== cloudLayer && /Reference|Labels|Boundaries/i.test(credit)) viewer.imageryLayers.raiseToTop(l);
      }
      ctx.requestRender?.();
    } catch (err) {
      console.warn('[cleanGlobe] cloud cover unavailable:', err?.message || err);
    }
  }
  function setClouds(on) {
    cloudWanted = !!on;
    if (cloudLayer) cloudLayer.show = cloudWanted;
    const cb = $('l-clouds');
    if (cb && cb.checked !== cloudWanted) cb.checked = cloudWanted;
    ctx.requestRender?.();
  }

  // Panel row for clouds
  const weatherGroup = document.querySelector('#panel [data-group="weather"]') || document.querySelector('#panel section');
  if (weatherGroup && !$('l-clouds')) {
    const lab = document.createElement('label');
    lab.className = 'layer';
    lab.innerHTML = '<input type="checkbox" id="l-clouds" checked /><span class="dot c-cloud"></span>Bulut Örtüsü <em>NASA</em>';
    weatherGroup.insertBefore(lab, weatherGroup.firstChild);
    lab.querySelector('input').addEventListener('change', (e) => setClouds(e.target.checked));
  }
  loadClouds();
  // Fade the cloud veil as the camera descends so city-level views stay crisp
  function updateCloudAlpha() {
    if (!cloudLayer) return;
    const h = viewer.camera.positionCartographic?.height ?? 1e7;
    const t = Math.max(0, Math.min(1, (h - 1.5e5) / (2.5e6 - 1.5e5)));
    const a = 0.16 + (CLOUD_ALPHA - 0.16) * t;
    if (Math.abs(cloudLayer.alpha - a) > 0.005) { cloudLayer.alpha = a; ctx.requestRender?.(); }
  }
  viewer.camera.changed.addEventListener(updateCloudAlpha);
  viewer.camera.moveEnd.addEventListener(updateCloudAlpha);
  setInterval(updateCloudAlpha, 1500);

  // ───────────── Temiz Küre button ─────────────
  const DATA_EXCLUDE = new Set(['cloud-cover', 'vision-nearby-cctv']);
  function dataLayers() {
    return registry.all().filter((l) => !DATA_EXCLUDE.has(l.id));
  }
  async function clearAllLayers() {
    for (const l of dataLayers()) {
      if (l.enabled) await registry.disable(l.id);
    }
    // extras layers whose checkbox drives visibility
    for (const id of ['l-flights', 'l-sats', 'l-quakes', 'l-events', 'l-cables', 'l-dc', 'l-cctv', 'l-radar', 'l-wx', 'l-rail', 'l-news']) {
      const el = $(id);
      if (el && el.checked) { el.checked = false; el.dispatchEvent(new Event('change')); el.onchange?.(); }
    }
    ctx.requestRender?.();
  }
  const panel = $('panel');
  if (panel && !$('clean-globe-btn')) {
    const first = panel.querySelector('section');
    const bar = document.createElement('div');
    bar.className = 'clean-globe-bar';
    bar.innerHTML = '<button type="button" id="clean-globe-btn" title="Tüm veri katmanlarını kapat, tertemiz küre">◉ Temiz Küre (Tümünü Kapat)</button>'
      + '<button type="button" id="god-mode-btn" title="GOD MODE: taktik hedef çerçevesi">⌖ GOD MODE</button>';
    panel.insertBefore(bar, first);
    bar.querySelector('#clean-globe-btn').addEventListener('click', async () => {
      await clearAllLayers();
      showCmdToast('◉ Temiz küre · tüm veri katmanları kapatıldı');
    });
    bar.querySelector('#god-mode-btn').addEventListener('click', () => setGodMode());
  }

  // ───────────── Command toast (2.5 s) ─────────────
  let cmdToastEl = document.getElementById('cmd-toast');
  if (!cmdToastEl) {
    cmdToastEl = document.createElement('div');
    cmdToastEl.id = 'cmd-toast';
    cmdToastEl.hidden = true;
    document.body.appendChild(cmdToastEl);
  }
  let cmdToastTimer;
  function showCmdToast(msg) {
    cmdToastEl.textContent = msg;
    cmdToastEl.hidden = false;
    clearTimeout(cmdToastTimer);
    cmdToastTimer = setTimeout(() => { cmdToastEl.hidden = true; }, 2500);
  }

  // ───────────── Command bar ─────────────
  let form = document.getElementById('cmd-bar');
  if (!form) {
    form = document.createElement('form');
    form.id = 'cmd-bar';
    form.autocomplete = 'off';
    form.setAttribute('aria-label', 'Harita komutu');
    form.innerHTML = '<span class="cmd-ico" aria-hidden="true">⌘</span><input id="cmd-input" type="text" placeholder="Komut: İstanbul\'a git ve uçuşları aç" aria-label="Harita komutu" enterkeyhint="go" /><button type="submit" aria-label="Çalıştır">↵</button>';
    document.body.appendChild(form);
  }
  const input = form.querySelector('#cmd-input');

  function setSensor(mode) {
    const btn = document.querySelector(`#look button[data-l="${mode}"]`);
    if (btn) btn.click();
  }

  async function setLayers(ids, on, primaryOnly) {
    const done = [];
    for (const id of ids) {
      const entry = registry.get(id);
      if (!entry) continue;
      await registry.toggle(id, on);
      done.push(entry.name);
      if (primaryOnly) break;
    }
    return done;
  }

  function findPlace(text) {
    let best = null;
    for (const p of PLACES) {
      const re = new RegExp(`(^|[^a-z])${p.key.replace(/ /g, '\\s+')}([a-z]{0,6})(?![a-z])`);
      const m = re.exec(text);
      if (m && (!best || p.key.length > best.key.length)) best = p;
    }
    return best;
  }

  async function geocodeFallback(q) {
    if (!q || q.length < 2) return null;
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=tr,en&q=${encodeURIComponent(q)}`);
      if (!r.ok) return null;
      const j = await r.json();
      if (j?.[0]) return { label: String(j[0].display_name).split(',').slice(0, 2).join(','), lat: +j[0].lat, lon: +j[0].lon, alt: 60000 };
    } catch { /* offline */ }
    return null;
  }

  async function runCommand(raw) {
    const text = String(raw || '').trim();
    if (!text) return [];
    const foldedAll = fold(text);
    const results = [];

    if (/^(tum katmanlari kapat|tumunu kapat|temiz kure|temizle|hepsini kapat|katmanlari temizle|clear all)$/.test(foldedAll)) {
      await clearAllLayers();
      results.push('Temiz küre · tüm katmanlar kapatıldı');
      showCmdToast('◉ ' + results[0]);
      return results;
    }

    const clauses = text.split(/\s*(?:,|;|\bve\b|\bsonra\b|\bardindan\b|\bthen\b|\band\b)\s*/i).filter((c) => c.trim());
    for (const clause of clauses) {
      const f = fold(clause);
      if (!f) continue;
      let handled = false;

      // clear
      if (/(tum katmanlari kapat|tumunu kapat|temiz kure|katmanlari temizle|hepsini kapat)/.test(f)) {
        await clearAllLayers();
        results.push('Temiz küre');
        continue;
      }

      // GOD MODE
      if (/god ?mode|tanri modu/.test(f)) {
        const off = OFF_RE.test(f);
        setGodMode(!off);
        results.push(`GOD MODE ${off ? 'kapatıldı' : 'açıldı'}`);
        handled = true;
      }

      // Sensor modes
      let sensor = null;
      if (/\btoon\b|cizgi film|cizgi/.test(f)) sensor = 'toon';
      else if (/\bnvg\b|gece gorus/.test(f)) sensor = 'nvg';
      else if (/\bflir\b|termal/.test(f) && !/yangin|termal nokta/.test(f)) sensor = 'flir';
      else if (/\bcrt\b/.test(f)) sensor = 'crt';
      else if (/\b(norm|normal|sinematik)\b/.test(f)) sensor = 'none';
      if (sensor) {
        setSensor(OFF_RE.test(f) && sensor !== 'none' ? 'none' : sensor);
        results.push(`Sensör: ${sensor === 'none' ? 'NORM' : sensor.toUpperCase()}`);
        handled = true;
      }

      // Layers
      let rest = f;
      if (!sensor || !/^(nvg|flir|crt|toon|norm|normal)/.test(f)) {
        const matchedIds = new Set();
        for (const lw of LAYER_WORDS) {
          if (!lw.ids) {
            if (lw.keys.some((k) => f.includes(k))) { rest = rest.replace(/hava durumu|hava kalitesi/g, ' '); }
            continue;
          }
          const hit = lw.keys.find((k) => new RegExp(`(^|[^a-z])${k}`).test(f));
          if (!hit) continue;
          if (lw.ids.some((id) => matchedIds.has(id))) continue;
          // "uydu" inside "uydu goruntusu"? keep simple
          const on = !OFF_RE.test(f);
          if (lw.ids[0] === 'cloud-cover') {
            setClouds(on);
            results.push(`Bulut Örtüsü ${on ? 'açıldı' : 'kapatıldı'}`);
            handled = true;
            continue;
          }
          const names = await setLayers(lw.ids, on, lw.primaryOnly);
          lw.ids.forEach((id) => matchedIds.add(id));
          if (names.length) results.push(`${lw.label} ${on ? 'açıldı' : 'kapatıldı'}`);
          else results.push(`${lw.label} bulunamadı`);
          for (const k of lw.keys) rest = rest.replace(new RegExp(k + '[a-z]*', 'g'), ' ');
          handled = true;
        }
        if (/hava durumu/.test(f)) {
          const on = !OFF_RE.test(f);
          await registry.toggle('wx', on);
          results.push(`Hava durumu ${on ? 'açıldı' : 'kapatıldı'}`);
          handled = true;
        }
      }

      // Coordinates
      const cm = clause.match(/(-?\d{1,2}(?:\.\d+)?)\s*[,;]\s*(-?\d{1,3}(?:\.\d+)?)/) || f.match(/(-?\d{1,2}(?:\.\d+)?)\s+(-?\d{1,3}(?:\.\d+)?)/);
      if (cm && Math.abs(+cm[1]) <= 90 && Math.abs(+cm[2]) <= 180) {
        ctx.flyTo(+cm[1], +cm[2], 300000);
        results.push(`${(+cm[1]).toFixed(2)}, ${(+cm[2]).toFixed(2)}`);
        continue;
      }

      // Place
      const place = findPlace(f);
      if (place) {
        ctx.flyTo(place.lat, place.lon, place.alt);
        results.push(`✈ ${place.label}`);
        continue;
      }

      if (!handled) {
        const q = rest
          .replace(/\b(git|gidin|uc|ucur|gotur|odaklan|yaklas|goster|konumuna|sehrine|lutfen|bana|fly|go|to)\b/g, ' ')
          .replace(/\b(ac|kapat|gizle|goster)\b/g, ' ')
          .replace(/\b\w+(ya|ye|a|e|na|ne|da|de|ta|te)\b/g, (m) => m)
          .replace(/[^a-z0-9 ]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (q.length >= 2) {
          const g = await geocodeFallback(q.replace(/(ya|ye|a|e|na|ne)$/, '') ) || await geocodeFallback(q);
          if (g) {
            ctx.flyTo(g.lat, g.lon, g.alt);
            results.push(`✈ ${g.label}`);
          } else {
            results.push(`"${clause.trim()}" anlaşılamadı`);
          }
        }
      }
    }
    showCmdToast(results.length ? results.join(' · ') : 'Komut anlaşılamadı');
    return results;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = input.value;
    input.blur();
    await runCommand(v);
  });

  // ───────────── Telemetry: Kp + FPS ─────────────
  const hudCam = $('h-cam');
  let kpText = 'Kp --';
  let fps = 0;
  let frames = 0;
  let lastT = performance.now();
  function tickFps(t) {
    frames++;
    const dt = t - lastT;
    if (dt >= 500) {
      const inst = (frames * 1000) / dt;
      fps = fps ? fps * 0.7 + inst * 0.3 : inst;
      frames = 0;
      lastT = t;
      renderTelemetry();
    }
    requestAnimationFrame(tickFps);
  }
  requestAnimationFrame(tickFps);

  let baseText = '';
  function renderTelemetry() {
    if (!hudCam) return;
    const cur = hudCam.textContent || '';
    // main hud() rewrites the element every second; strip our suffix if present
    const base = cur.replace(/\s*·\s*Kp[^·]*·\s*FPS\s*\d+\s*$/, '');
    baseText = base;
    const ll = base.replace(/\s*·\s*MGRS\s*(?:KUTUP BÖLGESİ|[0-9]{1,2}[A-Z]\s+[A-Z]{2}\s+\d+\s+\d+)/, '').replace(/\s+/g, ' ').trim();
    const next = `${ll} · ${kpText} · FPS ${Math.round(fps)}`;
    if (hudCam.textContent !== next) hudCam.textContent = next;
  }
  setInterval(renderTelemetry, 1000);
  if (hudCam) new MutationObserver(() => {
    if (!/FPS/.test(hudCam.textContent || '')) renderTelemetry();
  }).observe(hudCam, { childList: true, characterData: true, subtree: true });

  async function loadKp() {
    try {
      let kp = null;
      if (!ctx.STATIC) {
        const r = await fetch('/api/space?kind=all');
        if (r.ok) { const j = await r.json(); kp = j?.spaceWeather?.kp; }
      }
      if (kp == null) {
        const r = await fetch('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json');
        if (r.ok) {
          const rows = await r.json();
          const last = Array.isArray(rows) ? rows[rows.length - 1] : null;
          kp = last ? parseFloat(last.Kp ?? last.kp ?? last[1]) : null;
        }
      }
      kpText = Number.isFinite(+kp) && kp != null ? `Kp ${(+kp).toFixed(1)}` : 'Kp --';
    } catch { kpText = 'Kp --'; }
    renderTelemetry();
  }
  loadKp();
  setInterval(loadKp, 15 * 60000);

  // ───────────── GOD MODE ─────────────
  let godOn = false;
  const frame = document.createElement('div');
  frame.id = 'god-frame';
  frame.hidden = true;
  frame.innerHTML = '<i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i><span class="god-label">GOD MODE · HEDEF KİLİT</span><div class="god-targets"></div>';
  document.body.appendChild(frame);
  const targetsEl = frame.querySelector('.god-targets');

  function collectPoints() {
    const out = [];
    const prims = viewer.scene.primitives;
    const visit = (col) => {
      if (!col || col.show === false) return;
      if (col instanceof Cesium.PrimitiveCollection) {
        for (let i = 0; i < col.length; i++) visit(col.get(i));
        return;
      }
      const isPts = col instanceof Cesium.PointPrimitiveCollection;
      const isBb = col instanceof Cesium.BillboardCollection;
      if (!isPts && !isBb) return;
      const n = Math.min(col.length, 6000);
      for (let i = 0; i < n; i++) {
        const p = col.get(i);
        if (p.show === false || !p.position) continue;
        out.push(p.position);
      }
    };
    try { visit(prims); } catch { /* ignore */ }
    for (let i = 0; i < viewer.entities.values.length; i++) {
      const e = viewer.entities.values[i];
      if (e.show === false) continue;
      const pos = e.position?.getValue?.(viewer.clock.currentTime);
      if (pos) out.push(pos);
    }
    return out;
  }

  function updateGodTargets() {
    if (!godOn) return;
    const scene = viewer.scene;
    const canvas = scene.canvas;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const cx = w / 2, cy = h / 2;
    const camPos = viewer.camera.positionWC;
    const pts = collectPoints();
    const vis = [];
    for (const p of pts) {
      // skip points on the far side of the globe
      const occluder = new Cesium.EllipsoidalOccluder(Cesium.Ellipsoid.WGS84, camPos);
      if (!occluder.isPointVisible(p)) continue;
      const win = Cesium.SceneTransforms.worldToWindowCoordinates(scene, p);
      if (!win || win.x < 0 || win.y < 0 || win.x > w || win.y > h) continue;
      vis.push({ x: win.x, y: win.y, d: Math.hypot(win.x - cx, win.y - cy) });
    }
    vis.sort((a, b) => a.d - b.d);
    const top = vis.slice(0, 5);
    targetsEl.innerHTML = top.map((t, i) => `<span class="god-target" style="left:${t.x.toFixed(0)}px;top:${t.y.toFixed(0)}px"><b>T${i + 1}</b></span>`).join('')
      + `<span class="god-count">${vis.length} AKTİF HEDEF</span>`;
  }
  setInterval(updateGodTargets, 700);

  function setGodMode(force) {
    godOn = force != null ? !!force : !godOn;
    frame.hidden = !godOn;
    document.documentElement.classList.toggle('god-mode', godOn);
    $('god-mode-btn')?.classList.toggle('on', godOn);
    if (godOn) updateGodTargets();
    ctx.requestRender?.();
    return godOn;
  }

  const api = { runCommand, clearAllLayers, setClouds, setGodMode, isGodMode: () => godOn, cloudLayer: () => cloudLayer };
  window.__cleanGlobeInit = api;
  window.godsEyeClean = api;
  return api;
}
