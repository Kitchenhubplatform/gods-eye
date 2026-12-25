// RadioSat · Küresel Canlı Radyo Tarayıcısı (Radio Browser API, HTTPS-only, automatic mirror failover)
import { mountSection, unmountSection, notifyAudioPlay, onOtherAudioPlay } from './hud.js';

const MIRRORS = [
  'https://de1.api.radio-browser.info',
  'https://fi1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
];

const LAYER_ID = 'radiosat-radio';
const MAX_PINS = 550;

export function registerRadioBrowser(ctx, registry) {
  const { Cesium, scene, requestRender } = ctx;
  const esc = ctx.escapeHtml || ((s) => String(s ?? ''));
  const fmt = ctx.fmt || ((n) => String(n));
  const REL = ctx.RELIABILITY || { LIVE: 'CANLI', DELAYED: 'GECİKMİŞ', STALE: 'ESKİ' };

  const state = {
    enabled: false,
    pts: null,
    labels: null,
    stations: new Map(), // stationuuid -> { st, pt, lbl }
    brokenIds: new Set(),
    mirrorIdx: 0,
    country: 'ALL',
    tag: '',
    query: '',
    playingId: null,
    audioEl: null,
    hls: null,
    sec: null,
    unsubAudio: null,
    fetchSeq: 0,
  };

  const pos = (lat, lon) => Cesium.Cartesian3.fromDegrees(lon, lat, 120);
  const css = (c, a = 1) => Cesium.Color.fromCssColorString(c).withAlpha(a);

  async function fetchMirror(path) {
    let lastErr = null;
    for (let i = 0; i < MIRRORS.length; i++) {
      const idx = (state.mirrorIdx + i) % MIRRORS.length;
      const url = MIRRORS[idx] + path;
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 14000);
        const r = await fetch(url, { mode: 'cors', signal: ctrl.signal });
        clearTimeout(t);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const json = await r.json();
        if (!Array.isArray(json)) throw new Error('Geçersiz yanıt');
        state.mirrorIdx = idx;
        return json;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('Radio Browser aynalarına ulaşılamadı');
  }

  function isValidHttpsStation(s) {
    if (!s || !s.stationuuid) return false;
    if (state.brokenIds.has(s.stationuuid)) return false;
    const u = String(s.url_resolved || s.url || '').trim();
    if (!u.startsWith('https://')) return false;
    if (Number(s.ssl_error) > 0) return false;
    const lat = Number(s.geo_lat);
    const lon = Number(s.geo_long);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return false;
    return true;
  }

  function destroyHls() {
    if (state.hls) {
      try { state.hls.destroy(); } catch { /* ignore */ }
      state.hls = null;
    }
  }

  function stopAudio() {
    destroyHls();
    if (state.audioEl) {
      try {
        state.audioEl.pause();
        state.audioEl.removeAttribute('src');
        state.audioEl.load();
      } catch { /* ignore */ }
    }
    state.playingId = null;
    renderPlayerStatus();
  }

  function markBroken(uuid, reason) {
    if (!uuid) return;
    state.brokenIds.add(uuid);
    const rec = state.stations.get(uuid);
    if (rec) {
      if (rec.pt && state.pts) state.pts.remove(rec.pt);
      if (rec.lbl && state.labels) state.labels.remove(rec.lbl);
      state.stations.delete(uuid);
      registry.get(LAYER_ID)?.setCount(state.stations.size);
      requestRender?.();
    }
    stopAudio();
    const statusEl = state.sec?.content.querySelector('[data-rb-status]');
    if (statusEl) {
      statusEl.className = 'rs-badge err';
      statusEl.textContent = reason || 'Yayın açılamadı, gizlendi';
    }
    renderStationList();
  }

  async function playStation(st) {
    if (!st || !state.audioEl) return;
    destroyHls();
    const url = String(st.url_resolved || st.url || '').trim();
    if (!url.startsWith('https://')) {
      markBroken(st.stationuuid, 'HTTPS olmayan akış');
      return;
    }

    state.playingId = st.stationuuid;
    notifyAudioPlay(LAYER_ID, state.audioEl);
    renderPlayerStatus('Bağlanıyor...', 'warn');
    renderStationList();

    const isHls = Number(st.hls) === 1 || /\.m3u8(\?|$)/i.test(url);
    const audio = state.audioEl;

    const onFail = () => {
      if (state.playingId === st.stationuuid) {
        markBroken(st.stationuuid, 'Akış hatası — istasyon gizlendi');
      }
    };

    audio.onerror = onFail;
    audio.onplaying = () => {
      if (state.playingId === st.stationuuid) renderPlayerStatus('CANLI', 'ok');
    };

    try {
      if (isHls) {
        const mod = await import('hls.js');
        const Hls = mod.default || mod;
        if (Hls && Hls.isSupported()) {
          const hls = new Hls({ enableWorker: true, lowLatencyMode: true });
          state.hls = hls;
          hls.on(Hls.Events.ERROR, (_ev, data) => {
            if (data?.fatal) onFail();
          });
          hls.loadSource(url);
          hls.attachMedia(audio);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            audio.play().catch(onFail);
          });
          return;
        }
      }
      audio.src = url;
      await audio.play();
    } catch {
      onFail();
    }
  }

  function renderPlayerStatus(badgeText = '', badgeCls = 'ok') {
    if (!state.sec) return;
    const nowEl = state.sec.content.querySelector('[data-rb-now]');
    const badgeEl = state.sec.content.querySelector('[data-rb-status]');
    const stopBtn = state.sec.content.querySelector('[data-rb-stop]');
    const rec = state.playingId ? state.stations.get(state.playingId) : null;
    if (nowEl) {
      if (rec) {
        const st = rec.st;
        const meta = [st.countrycode, st.codec || 'AUDIO', st.bitrate ? st.bitrate + ' kbps' : ''].filter(Boolean).join(' · ');
        nowEl.textContent = st.name + (meta ? ' (' + meta + ')' : '');
      } else {
        nowEl.textContent = 'İstasyon seçin (haritadan veya listeden)';
      }
    }
    if (badgeEl) {
      if (badgeText) {
        badgeEl.className = 'rs-badge ' + badgeCls;
        badgeEl.textContent = badgeText;
        badgeEl.hidden = false;
      } else {
        badgeEl.hidden = true;
      }
    }
    if (stopBtn) stopBtn.disabled = !state.playingId;
  }

  function renderStationList() {
    if (!state.sec) return;
    const listEl = state.sec.content.querySelector('[data-rb-list]');
    if (!listEl) return;
    const q = state.query.trim().toLocaleLowerCase('tr-TR');
    const items = [];
    for (const { st } of state.stations.values()) {
      if (q) {
        const hay = `${st.name} ${st.country} ${st.countrycode} ${st.tags} ${st.language}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(q)) continue;
      }
      items.push(st);
      if (items.length >= 25) break;
    }
    if (!items.length) {
      listEl.innerHTML = '<div class="rs-muted">Eşleşen HTTPS radyo bulunamadı.</div>';
      return;
    }
    listEl.innerHTML = items.map((st) => {
      const active = st.stationuuid === state.playingId ? ' active' : '';
      const meta = [st.countrycode, st.codec, st.bitrate ? st.bitrate + 'k' : ''].filter(Boolean).join(' ');
      return `<button type="button" class="rs-item${active}" data-rb-play="${esc(st.stationuuid)}">
        <span class="rs-item-main">📻 ${esc(st.name)}</span>
        <span class="rs-muted">${esc(meta)}</span>
      </button>`;
    }).join('');
  }

  function plotStations(list) {
    if (!state.pts || !state.labels) return;
    state.pts.removeAll();
    state.labels.removeAll();
    state.stations.clear();

    const trCol = css('#38e0c0', 0.96);
    const glCol = css('#7cc7ff', 0.88);
    const outline = css('#061018', 0.9);
    const nearDist = new Cesium.DistanceDisplayCondition(0, 1.4e6);

    let count = 0;
    for (const st of list) {
      if (!isValidHttpsStation(st)) continue;
      if (state.stations.has(st.stationuuid)) continue;
      if (count >= MAX_PINS) break;
      const lat = Number(st.geo_lat);
      const lon = Number(st.geo_long);
      const isTR = String(st.countrycode || '').toUpperCase() === 'TR';
      const p = pos(lat, lon);
      const pt = state.pts.add({
        position: p,
        pixelSize: isTR ? 7.5 : 5.5,
        color: isTR ? trCol : glCol,
        outlineColor: outline,
        outlineWidth: isTR ? 1.6 : 1,
        id: { kind: LAYER_ID, key: st.stationuuid },
      });
      const lbl = state.labels.add({
        position: p,
        text: st.name.slice(0, 26),
        font: '10px "JetBrains Mono", monospace',
        fillColor: isTR ? css('#b9fff0', 0.95) : css('#d4ecff', 0.85),
        outlineColor: css('#040a12', 0.9),
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(8, -4),
        distanceDisplayCondition: nearDist,
        id: { kind: LAYER_ID, key: st.stationuuid },
      });
      state.stations.set(st.stationuuid, { st, pt, lbl });
      count++;
    }

    const entry = registry.get(LAYER_ID);
    entry?.setCount(count);
    state.sec?.setMeta(fmt(count) + ' HTTPS istasyon');
    renderStationList();
    requestRender?.();
  }

  async function loadStations() {
    if (!state.enabled) return;
    const seq = ++state.fetchSeq;
    const entry = registry.get(LAYER_ID);
    state.sec?.setMeta('Yükleniyor...');
    try {
      const base = 'has_geo_info=true&lastcheckok=1&hidebroken=true&order=clickcount&reverse=true';
      const tagParam = state.tag ? '&tag=' + encodeURIComponent(state.tag) : '';
      let merged = [];
      if (state.country === 'ALL') {
        const [trList, globalList] = await Promise.all([
          fetchMirror(`/json/stations/search?${base}&countrycode=TR${tagParam}&limit=220`).catch(() => []),
          fetchMirror(`/json/stations/search?${base}${tagParam}&limit=420`),
        ]);
        merged = [...trList, ...globalList];
      } else {
        merged = await fetchMirror(`/json/stations/search?${base}&countrycode=${encodeURIComponent(state.country)}${tagParam}&limit=400`);
      }
      if (seq !== state.fetchSeq || !state.enabled) return;
      plotStations(merged);
      const host = MIRRORS[state.mirrorIdx].replace('https://', '');
      entry?.setStatus('ok', `RADYO · ${fmt(state.stations.size)} canlı HTTPS istasyon (${host})`, { reliabilityLabel: REL.LIVE });
    } catch (err) {
      if (seq !== state.fetchSeq) return;
      state.sec?.setMeta('Hata');
      entry?.setStatus('err', 'RADYO · Radio Browser alınamadı (' + err.message + ')', { reliabilityLabel: REL.STALE });
    }
  }

  function mountHud() {
    const sec = mountSection(LAYER_ID, '📻 KÜRESEL CANLI RADYO');
    sec.content.innerHTML = `
      <div class="rs-row">
        <select data-rb-country aria-label="Ülke filtresi">
          <option value="ALL">Türkiye + Küresel Top</option>
          <option value="TR">🇹🇷 Yalnızca Türkiye</option>
          <option value="US">🇺🇸 ABD</option>
          <option value="GB">🇬🇧 Birleşik Krallık</option>
          <option value="DE">🇩🇪 Almanya</option>
          <option value="FR">🇫🇷 Fransa</option>
          <option value="JP">🇯🇵 Japonya</option>
          <option value="UA">🇺🇦 Ukrayna</option>
          <option value="RU">🇷🇺 Rusya</option>
        </select>
        <select data-rb-tag aria-label="Etiket filtresi">
          <option value="">Tüm Türler</option>
          <option value="news">Haber (news)</option>
          <option value="talk">Konuşma (talk)</option>
          <option value="jazz">Jazz</option>
          <option value="classical">Klasik</option>
          <option value="pop">Pop</option>
          <option value="electronic">Elektronik</option>
        </select>
      </div>
      <div class="rs-row">
        <input type="text" data-rb-search placeholder="İstasyon, şehir veya dil ara..." />
        <button type="button" data-rb-tr title="Türkiye istasyonları">🇹🇷 TR</button>
      </div>
      <div class="rs-row" style="justify-content:space-between">
        <span class="rs-muted" data-rb-now style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">İstasyon seçin</span>
        <span class="rs-badge ok" data-rb-status hidden></span>
        <button type="button" data-rb-stop disabled title="Durdur">■</button>
      </div>
      <audio data-rb-audio controls preload="none"></audio>
      <div class="rs-list" data-rb-list></div>
    `;
    state.sec = sec;
    state.audioEl = sec.content.querySelector('[data-rb-audio]');

    const countrySel = sec.content.querySelector('[data-rb-country]');
    const tagSel = sec.content.querySelector('[data-rb-tag]');
    const searchIn = sec.content.querySelector('[data-rb-search]');
    countrySel.value = state.country;
    tagSel.value = state.tag;
    searchIn.value = state.query;

    countrySel.addEventListener('change', () => { state.country = countrySel.value; loadStations(); });
    tagSel.addEventListener('change', () => { state.tag = tagSel.value; loadStations(); });
    searchIn.addEventListener('input', () => { state.query = searchIn.value; renderStationList(); });
    sec.content.querySelector('[data-rb-tr]').addEventListener('click', () => {
      state.country = 'TR';
      countrySel.value = 'TR';
      loadStations();
    });
    sec.content.querySelector('[data-rb-stop]').addEventListener('click', () => stopAudio());
    sec.content.querySelector('[data-rb-list]').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-rb-play]');
      if (!btn) return;
      const rec = state.stations.get(btn.dataset.rbPlay);
      if (rec) {
        playStation(rec.st);
        ctx.selection?.select(LAYER_ID, rec.st.stationuuid, true);
      }
    });
  }

  function buildInfo(key) {
    const rec = state.stations.get(key);
    if (!rec) return null;
    const st = rec.st;
    playStation(st);
    const rows = [
      ['Ülke', `${st.country || '—'} (${st.countrycode || '—'})`],
      ['Dil', st.language || '—'],
      ['Kodek / Bitrate', `${st.codec || '—'}${st.bitrate ? ' · ' + st.bitrate + ' kbps' : ''}`],
      ['Etiketler', st.tags ? st.tags.split(',').slice(0, 5).join(', ') : '—'],
      ['Konum', `${Number(st.geo_lat).toFixed(3)}, ${Number(st.geo_long).toFixed(3)}`],
      ['Kaynak', '<a target="_blank" rel="noopener noreferrer" href="https://www.radio-browser.info/">Radio Browser ↗</a>'],
    ];
    if (st.homepage && /^https?:\/\//i.test(st.homepage)) {
      rows.push(['Web', `<a target="_blank" rel="noopener noreferrer" href="${esc(st.homepage)}">İstasyon Sitesi ↗</a>`]);
    }
    return {
      kind: 'CANLI RADYO · HTTPS',
      title: st.name,
      position: pos(Number(st.geo_lat), Number(st.geo_long)),
      range: 1.8e5,
      rows,
    };
  }

  registry.registerLayer({
    id: LAYER_ID,
    name: 'Küresel Canlı Radyo Tarayıcısı',
    category: 'media',
    icon: '📻',
    color: '#38e0c0',
    sourceBadge: 'Radio Browser',
    reliabilityLabel: REL.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 15 * 60_000,
    init: () => {
      state.pts = scene.primitives.add(new Cesium.PointPrimitiveCollection());
      state.labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
      state.pts.show = false;
      state.labels.show = false;
    },
    enable: async () => {
      state.enabled = true;
      state.pts.show = true;
      state.labels.show = true;
      mountHud();
      if (!state.unsubAudio) {
        state.unsubAudio = onOtherAudioPlay(LAYER_ID, () => stopAudio());
      }
      await loadStations();
    },
    disable: () => {
      state.enabled = false;
      state.fetchSeq++;
      stopAudio();
      if (state.unsubAudio) { state.unsubAudio(); state.unsubAudio = null; }
      if (state.pts) { state.pts.removeAll(); state.pts.show = false; }
      if (state.labels) { state.labels.removeAll(); state.labels.show = false; }
      state.stations.clear();
      unmountSection(LAYER_ID);
      state.sec = null;
      state.audioEl = null;
      registry.get(LAYER_ID)?.setCount(0);
      requestRender?.();
    },
    refresh: () => loadStations(),
    count: () => (state.enabled ? state.stations.size : 0),
    pick: (kind, key) => (kind === LAYER_ID ? buildInfo(key) : null),
    getPosition: (key) => state.stations.get(key)?.pt.position || null,
    highlight: (key) => {
      const r = state.stations.get(key);
      if (r?.pt) { r.prevSize = r.pt.pixelSize; r.pt.pixelSize = 11; r.pt.outlineColor = Cesium.Color.WHITE; r.pt.outlineWidth = 2.5; }
    },
    unhighlight: (key) => {
      const r = state.stations.get(key);
      if (r?.pt) { r.pt.pixelSize = r.prevSize || 6; r.pt.outlineColor = css('#061018', 0.9); r.pt.outlineWidth = 1.2; }
    },
    search: (q) => {
      if (!state.enabled || !q) return [];
      const s = q.toLocaleLowerCase('tr-TR');
      const out = [];
      for (const [id, r] of state.stations) {
        if (`${r.st.name} ${r.st.country} ${r.st.tags}`.toLocaleLowerCase('tr-TR').includes(s)) {
          out.push({
            label: `${r.st.name} · ${r.st.countrycode || ''}`,
            hint: '📻 canlı radyo',
            go: () => ctx.selection?.select(LAYER_ID, id, true),
          });
          if (out.length >= 6) break;
        }
      }
      return out;
    },
  });
}
