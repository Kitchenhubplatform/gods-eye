// Vision Sprint 3 · Ülke/Şehir Filtreli Canlı CCTV Rehberi (Global Live Camera Directory)
// OSIRIS-inspired tactical directory drawer: filter by Country, City, Source, Stream Type & Search,
// with one-click Fly-To (+ 3D FOV reticle), Pin to Draggable PiP, and Add to 2×2/3×3 Camera Wall.
// Scoped CSS via <style id="vision-dir-styles"> — zero edits to index.html or style.css.
// Public cameras only — no face recognition, no license plate reading, no person tracking.
import { VERIFIED_HLS_CAMERAS, VERIFIED_AUSTIN_SEED } from './streams.js';

const STYLE_ID = 'vision-dir-styles';
const PAGE_SIZE = 60;

const DIR_CSS = `
#vision-dir-overlay {
  position: fixed;
  inset: 0;
  z-index: 9400;
  background: rgba(4, 8, 15, 0.76);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  color: #e6f2ff;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
#vision-dir-overlay[hidden] { display: none !important; }
.vdir-shell {
  width: min(1080px, 100%);
  height: min(86vh, 780px);
  display: flex;
  flex-direction: column;
  background: rgba(9, 15, 25, 0.96);
  border: 1px solid rgba(0, 240, 255, 0.36);
  border-radius: 12px;
  box-shadow: 0 22px 64px rgba(0, 0, 0, 0.8), 0 0 24px rgba(0, 240, 255, 0.12);
  overflow: hidden;
}
.vdir-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 11px 14px;
  background: linear-gradient(180deg, rgba(15, 26, 44, 0.98), rgba(9, 16, 28, 0.96));
  border-bottom: 1px solid rgba(0, 240, 255, 0.25);
}
.vdir-title-wrap {
  display: flex;
  align-items: center;
  gap: 9px;
}
.vdir-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #00f0ff;
  box-shadow: 0 0 10px #00f0ff;
}
.vdir-title {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #00f0ff;
}
.vdir-count {
  font-size: 11px;
  color: #88a8c8;
}
.vdir-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.vdir-btn {
  background: rgba(16, 30, 48, 0.88);
  color: #cfe6ff;
  border: 1px solid rgba(0, 229, 255, 0.26);
  border-radius: 6px;
  padding: 5px 10px;
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
}
.vdir-btn:hover {
  background: rgba(0, 255, 170, 0.16);
  border-color: rgba(0, 255, 170, 0.55);
  color: #fff;
}
.vdir-btn.active {
  background: rgba(0, 240, 255, 0.22);
  border-color: #00f0ff;
  color: #00f0ff;
  font-weight: 700;
}
.vdir-btn.close {
  background: rgba(255, 58, 92, 0.16);
  border-color: rgba(255, 58, 92, 0.45);
  color: #ff8ea4;
  font-weight: 700;
}
.vdir-btn.close:hover {
  background: rgba(255, 58, 92, 0.36);
  color: #fff;
}
.vdir-filters {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 14px;
  background: rgba(7, 13, 22, 0.92);
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.vdir-filter-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.vdir-search {
  flex: 1 1 220px;
  min-width: 180px;
  background: rgba(4, 10, 18, 0.9);
  color: #e6f2ff;
  border: 1px solid rgba(0, 229, 255, 0.3);
  border-radius: 6px;
  padding: 6px 10px;
  font-size: 12px;
  font-family: inherit;
  outline: none;
}
.vdir-search:focus {
  border-color: #00ffaa;
  box-shadow: 0 0 0 2px rgba(0, 255, 170, 0.15);
}
.vdir-select {
  background: rgba(4, 10, 18, 0.9);
  color: #d6e9ff;
  border: 1px solid rgba(0, 229, 255, 0.26);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 11px;
  font-family: inherit;
  max-width: 210px;
}
.vdir-seg {
  display: inline-flex;
  background: rgba(0, 0, 0, 0.45);
  border: 1px solid rgba(0, 229, 255, 0.26);
  border-radius: 6px;
  overflow: hidden;
}
.vdir-seg .vdir-btn {
  border: none;
  border-radius: 0;
  background: transparent;
}
.vdir-countries {
  display: flex;
  flex-wrap: nowrap;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 2px;
  scrollbar-width: thin;
}
.vdir-pill {
  flex-shrink: 0;
  background: rgba(14, 24, 38, 0.88);
  color: #a9c5e2;
  border: 1px solid rgba(0, 229, 255, 0.2);
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
}
.vdir-pill:hover {
  border-color: rgba(0, 255, 170, 0.5);
  color: #fff;
}
.vdir-pill.active {
  background: rgba(0, 255, 170, 0.18);
  border-color: #00ffaa;
  color: #00ffaa;
  font-weight: 700;
}
.vdir-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px 16px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 10px;
  align-content: start;
}
.vdir-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px;
  background: rgba(13, 22, 36, 0.9);
  border: 1px solid rgba(0, 229, 255, 0.18);
  border-radius: 8px;
  transition: border-color 0.15s, background 0.15s;
}
.vdir-card:hover {
  border-color: rgba(0, 255, 170, 0.45);
  background: rgba(16, 28, 46, 0.96);
}
.vdir-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.vdir-badge {
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid transparent;
}
.vdir-badge.hls {
  color: #00ffaa;
  background: rgba(0, 255, 170, 0.12);
  border-color: rgba(0, 255, 170, 0.36);
}
.vdir-badge.snap {
  color: #38e8ff;
  background: rgba(0, 229, 255, 0.12);
  border-color: rgba(0, 229, 255, 0.32);
}
.vdir-src {
  font-size: 10px;
  color: #88a8c8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vdir-name {
  font-size: 12px;
  font-weight: 700;
  color: #eaf5ff;
  line-height: 1.3;
}
.vdir-sub {
  font-size: 10.5px;
  color: #8fa8c4;
}
.vdir-card-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: auto;
  padding-top: 4px;
}
.vdir-card-actions .vdir-btn {
  flex: 1;
  padding: 4px 6px;
  font-size: 10.5px;
  text-align: center;
}
.vdir-card-actions .vdir-btn.pip {
  border-color: rgba(0, 255, 170, 0.4);
  color: #00ffaa;
}
.vdir-empty {
  grid-column: 1 / -1;
  padding: 36px 16px;
  text-align: center;
  color: #88a8c8;
  font-size: 12px;
}
.vdir-more-wrap {
  grid-column: 1 / -1;
  display: flex;
  justify-content: center;
  padding-top: 6px;
}
.vdir-top-btn {
  background: rgba(12, 24, 38, 0.85);
  color: #00f0ff;
  border: 1px solid rgba(0, 240, 255, 0.38);
  border-radius: 5px;
  padding: 4px 8px;
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
}
.vdir-top-btn:hover {
  background: rgba(0, 240, 255, 0.16);
  color: #fff;
}
.vdir-panel-btn {
  margin-top: 6px;
  width: 100%;
  background: rgba(0, 240, 255, 0.1);
  color: #00f0ff;
  border: 1px solid rgba(0, 240, 255, 0.36);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
  text-align: center;
}
.vdir-panel-btn:hover {
  background: rgba(0, 240, 255, 0.22);
  color: #fff;
}
@media (max-width: 760px) {
  .vdir-top-btn { padding: 3px 6px; }
  .vdir-top-btn .vdir-long { display: none; }
  #vision-dir-overlay { padding: 8px; }
  .vdir-shell { height: 92vh; }
  .vdir-list { grid-template-columns: 1fr; }
}
`;

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = DIR_CSS;
  document.head.appendChild(st);
}

function normalizeCamera(c) {
  const ibbPreferSnap = c.kind === 'ibb' && (c.preferSnapshot === true || c.streamLive === false) && Boolean(c.image);
  const isHls = (c.kind === 'hls' && !!c.stream) || (c.kind === 'ibb' && !!c.stream && !ibbPreferSnap);
  return {
    ...c,
    country: c.country || 'Diğer',
    city: c.city || c.country || 'Bilinmiyor',
    source: c.source || 'Açık Veri CCTV',
    _isHls: isHls,
  };
}

export function initCameraDirectory(ctx, camerasApi) {
  injectStyles();
  const { escapeHtml, toast } = ctx;

  const state = {
    open: false,
    loading: false,
    loadedOnce: false,
    cameras: [],
    country: 'ALL',
    city: 'ALL',
    source: 'ALL',
    type: 'ALL', // ALL | hls | snapshot
    search: '',
    shownCount: PAGE_SIZE,
  };

  let overlay = null;
  let searchInput = null;
  let citySelect = null;
  let sourceSelect = null;
  let countryBar = null;
  let listEl = null;
  let countEl = null;

  async function loadCatalog(force = false) {
    if (state.loading) return;
    if (state.loadedOnce && !force && state.cameras.length > 0) return;
    state.loading = true;
    if (countEl) countEl.textContent = 'Kamera kataloğu yükleniyor…';

    const byId = new Map();
    const pushAll = (arr) => {
      for (const c of arr || []) {
        if (!c || !c.id || !Number.isFinite(Number(c.lat)) || !Number.isFinite(Number(c.lon))) continue;
        if (!byId.has(c.id)) byId.set(c.id, normalizeCamera(c));
      }
    };

    // Seed immediately with cached layer cameras + verified HLS/Austin so Directory never opens blank
    if (camerasApi?.getCameras) pushAll(camerasApi.getCameras());
    if (byId.size === 0) {
      pushAll(VERIFIED_HLS_CAMERAS);
      pushAll(VERIFIED_AUSTIN_SEED);
    }
    state.cameras = [...byId.values()];
    renderAll();

    const fetchWithAbort = (url, ms = 10000) => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), ms);
      return fetch(url, { signal: ctl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => pushAll(d?.cameras))
        .catch(() => {})
        .finally(() => clearTimeout(t));
    };

    const globalUrl = ctx.api('cameras?limit=350');
    const ibbUrl = ctx.api('cameras?source=ibb&limit=250');

    const tasks = [];
    if (globalUrl) tasks.push(fetchWithAbort(globalUrl, 10000));
    if (ibbUrl) tasks.push(fetchWithAbort(ibbUrl, 10000));
    await Promise.all(tasks);

    if (byId.size === 0) {
      pushAll(VERIFIED_HLS_CAMERAS);
      pushAll(VERIFIED_AUSTIN_SEED);
    }

    state.cameras = [...byId.values()];
    state.loadedOnce = true;
    state.loading = false;
    renderAll();
  }

  function filteredCameras() {
    const q = state.search.trim().toLowerCase();
    return state.cameras.filter((c) => {
      if (state.country !== 'ALL' && c.country !== state.country) return false;
      if (state.city !== 'ALL' && c.city !== state.city) return false;
      if (state.source !== 'ALL' && c.source !== state.source) return false;
      if (state.type === 'hls' && !c._isHls) return false;
      if (state.type === 'snapshot' && c._isHls) return false;
      if (q) {
        const hay = `${c.name} ${c.city} ${c.country} ${c.source}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderCountryPills() {
    if (!countryBar) return;
    const counts = new Map();
    for (const c of state.cameras) {
      counts.set(c.country, (counts.get(c.country) || 0) + 1);
    }
    const sorted = [...counts.entries()].sort((a, b) => {
      if (a[0] === 'Türkiye') return -1;
      if (b[0] === 'Türkiye') return 1;
      return b[1] - a[1];
    });

    countryBar.innerHTML = '';
    const mk = (val, label) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'vdir-pill' + (state.country === val ? ' active' : '');
      b.textContent = label;
      b.onclick = () => {
        state.country = val;
        state.city = 'ALL';
        state.shownCount = PAGE_SIZE;
        renderAll();
      };
      countryBar.appendChild(b);
    };
    mk('ALL', `Tümü (${state.cameras.length})`);
    for (const [country, n] of sorted) {
      mk(country, `${country} (${n})`);
    }
  }

  function renderDropdowns() {
    if (citySelect) {
      const pool = state.country === 'ALL'
        ? state.cameras
        : state.cameras.filter((c) => c.country === state.country);
      const cities = [...new Set(pool.map((c) => c.city))].sort((a, b) => a.localeCompare(b, 'tr'));
      const prev = state.city;
      citySelect.innerHTML = '<option value="ALL">Tüm Şehirler</option>' +
        cities.map((ci) => `<option value="${escapeHtml(ci)}">${escapeHtml(ci)}</option>`).join('');
      citySelect.value = cities.includes(prev) ? prev : 'ALL';
      state.city = citySelect.value;
    }
    if (sourceSelect) {
      const sources = [...new Set(state.cameras.map((c) => c.source))].sort((a, b) => a.localeCompare(b, 'tr'));
      const prev = state.source;
      sourceSelect.innerHTML = '<option value="ALL">Tüm Kaynaklar</option>' +
        sources.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
      sourceSelect.value = sources.includes(prev) ? prev : 'ALL';
      state.source = sourceSelect.value;
    }
  }

  function renderList() {
    if (!listEl) return;
    const matches = filteredCameras();
    if (countEl) {
      countEl.textContent = `${matches.length} / ${state.cameras.length} doğrulanmış canlı kamera`;
    }

    listEl.innerHTML = '';
    if (matches.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'vdir-empty';
      empty.textContent = state.loading
        ? 'Doğrulanmış canlı kameralar yükleniyor…'
        : 'Seçili filtrelere uyan canlı kamera bulunamadı.';
      listEl.appendChild(empty);
      return;
    }

    const slice = matches.slice(0, state.shownCount);
    const frag = document.createDocumentFragment();
    for (const cam of slice) {
      const card = document.createElement('div');
      card.className = 'vdir-card';

      const top = document.createElement('div');
      top.className = 'vdir-card-top';
      const badge = document.createElement('span');
      badge.className = 'vdir-badge ' + (cam._isHls ? 'hls' : 'snap');
      badge.textContent = cam._isHls ? '● CANLI HLS' : '📷 ANLIK JPEG';
      const src = document.createElement('span');
      src.className = 'vdir-src';
      src.textContent = cam.source;
      top.append(badge, src);

      const name = document.createElement('div');
      name.className = 'vdir-name';
      name.textContent = cam.name;

      const sub = document.createElement('div');
      sub.className = 'vdir-sub';
      sub.textContent = `${cam.city}, ${cam.country} · ${Number(cam.lat).toFixed(3)}, ${Number(cam.lon).toFixed(3)}`;

      const acts = document.createElement('div');
      acts.className = 'vdir-card-actions';

      const flyBtn = document.createElement('button');
      flyBtn.type = 'button';
      flyBtn.className = 'vdir-btn';
      flyBtn.textContent = '🎯 Odaklan';
      flyBtn.onclick = () => {
        closeDirectory();
        if (camerasApi?.flyToCamera) camerasApi.flyToCamera(cam);
      };

      const pipBtn = document.createElement('button');
      pipBtn.type = 'button';
      pipBtn.className = 'vdir-btn pip';
      pipBtn.textContent = '📌 PiP Aç';
      pipBtn.onclick = () => {
        if (ctx.extras?.visionPip?.openPip) {
          ctx.extras.visionPip.openPip(cam);
        }
      };

      const wallBtn = document.createElement('button');
      wallBtn.type = 'button';
      wallBtn.className = 'vdir-btn';
      wallBtn.textContent = '🧱 Duvar';
      wallBtn.onclick = () => {
        closeDirectory();
        if (ctx.extras?.visionWall?.addCameraToWall) {
          ctx.extras.visionWall.addCameraToWall(cam);
        }
      };

      acts.append(flyBtn, pipBtn, wallBtn);
      card.append(top, name, sub, acts);
      frag.appendChild(card);
    }

    if (matches.length > slice.length) {
      const wrap = document.createElement('div');
      wrap.className = 'vdir-more-wrap';
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'vdir-btn';
      more.textContent = `Daha Fazla Göster (${matches.length - slice.length} kamera daha)`;
      more.onclick = () => {
        state.shownCount += PAGE_SIZE;
        renderList();
      };
      wrap.appendChild(more);
      frag.appendChild(wrap);
    }

    listEl.appendChild(frag);
  }

  function renderAll() {
    renderCountryPills();
    renderDropdowns();
    renderList();
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'vision-dir-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', 'Canlı CCTV Rehberi');

    overlay.innerHTML = `
      <div class="vdir-shell">
        <div class="vdir-head">
          <div class="vdir-title-wrap">
            <span class="vdir-dot"></span>
            <span class="vdir-title">CANLI CCTV REHBERİ · ÜLKE / ŞEHİR</span>
            <span class="vdir-count"></span>
          </div>
          <div class="vdir-head-actions">
            <button type="button" class="vdir-btn vdir-refresh" title="Kataloğu yenile">↻ Yenile</button>
            <button type="button" class="vdir-btn vdir-wall-open" title="2×2 / 3×3 Kamera Duvarı">🧱 Duvar</button>
            <button type="button" class="vdir-btn close vdir-close" title="Kapat (ESC)">✕ Kapat</button>
          </div>
        </div>
        <div class="vdir-filters">
          <div class="vdir-filter-row">
            <input type="search" class="vdir-search" placeholder="Kamera, cadde, şehir, ülke veya kaynak ara…" />
            <select class="vdir-select vdir-city" aria-label="Şehir filtresi"></select>
            <select class="vdir-select vdir-source" aria-label="Kaynak filtresi"></select>
            <div class="vdir-seg" role="group" aria-label="Akış türü">
              <button type="button" class="vdir-btn active" data-type="ALL">Tümü</button>
              <button type="button" class="vdir-btn" data-type="hls">HLS</button>
              <button type="button" class="vdir-btn" data-type="snapshot">JPEG</button>
            </div>
          </div>
          <div class="vdir-countries"></div>
        </div>
        <div class="vdir-list"></div>
      </div>
    `;

    document.body.appendChild(overlay);
    countEl = overlay.querySelector('.vdir-count');
    searchInput = overlay.querySelector('.vdir-search');
    citySelect = overlay.querySelector('.vdir-city');
    sourceSelect = overlay.querySelector('.vdir-source');
    countryBar = overlay.querySelector('.vdir-countries');
    listEl = overlay.querySelector('.vdir-list');

    overlay.querySelector('.vdir-close').onclick = closeDirectory;
    overlay.querySelector('.vdir-refresh').onclick = () => {
      toast('Canlı CCTV rehberi yenileniyor…');
      loadCatalog(true);
    };
    overlay.querySelector('.vdir-wall-open').onclick = () => {
      closeDirectory();
      if (ctx.extras?.visionWall?.openWall) ctx.extras.visionWall.openWall();
    };
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeDirectory();
    });

    searchInput.addEventListener('input', () => {
      state.search = searchInput.value;
      state.shownCount = PAGE_SIZE;
      renderList();
    });
    citySelect.addEventListener('change', () => {
      state.city = citySelect.value;
      state.shownCount = PAGE_SIZE;
      renderList();
    });
    sourceSelect.addEventListener('change', () => {
      state.source = sourceSelect.value;
      state.shownCount = PAGE_SIZE;
      renderList();
    });
    overlay.querySelectorAll('.vdir-seg .vdir-btn').forEach((btn) => {
      btn.onclick = () => {
        state.type = btn.dataset.type || 'ALL';
        state.shownCount = PAGE_SIZE;
        overlay.querySelectorAll('.vdir-seg .vdir-btn').forEach((b) => b.classList.toggle('active', b === btn));
        renderList();
      };
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.open) closeDirectory();
    });

    return overlay;
  }

  async function openDirectory(preset = {}) {
    ensureOverlay();
    if (preset.country) state.country = preset.country;
    if (preset.search != null) {
      state.search = preset.search;
      if (searchInput) searchInput.value = preset.search;
    }
    state.open = true;
    overlay.hidden = false;
    await loadCatalog(false);
    renderAll();
    if (searchInput) searchInput.focus();
  }

  function closeDirectory() {
    state.open = false;
    if (overlay) overlay.hidden = true;
  }

  function installButtons() {
    const top = document.getElementById('topbar');
    if (top && !top.querySelector('.vdir-top-btn')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'vdir-top-btn';
      b.title = 'Ülke/Şehir Filtreli Canlı CCTV Rehberi';
      b.setAttribute('aria-label', 'Ülke ve Şehir Filtreli Canlı CCTV Rehberi');
      b.innerHTML = '🌐<span class="vdir-long"> CCTV Rehberi</span>';
      b.onclick = () => openDirectory();
      const vw = top.querySelector('.vw-top-btn');
      const vm = document.getElementById('viewmode');
      if (vw && vw.nextSibling) top.insertBefore(b, vw.nextSibling);
      else if (vm) top.insertBefore(b, vm);
      else top.appendChild(b);
    }

    const row = document.querySelector('#panel [data-layer="vision-cameras"], #panel .reg-layer-wrap input[id*="vision-cameras"]')?.closest('.reg-layer-wrap')
      || [...document.querySelectorAll('#panel .reg-layer-wrap')].find((w) => /Doğrulanmış Canlı Kameralar/.test(w.textContent || ''));
    const host = row || document.querySelector('#panel [data-group="camera"]');
    if (host && !document.querySelector('.vdir-panel-btn')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'vdir-panel-btn';
      b.textContent = '🌐 CCTV Rehberi (Ülke / Şehir)';
      b.onclick = () => openDirectory();
      host.appendChild(b);
    }
  }

  installButtons();
  setTimeout(installButtons, 850);

  const api = {
    openDirectory,
    closeDirectory,
    isOpen: () => state.open,
  };
  ctx.extras = ctx.extras || {};
  ctx.extras.visionDirectory = api;
  return api;
}
