// RadioSat · KiwiSDR Açık Kısa Dalga (0–30 MHz) Alıcıları
// Consumes World's allow-listed /api/news?type=kiwisdr JSON proxy (0 new Vercel functions).
import { mountSection, unmountSection, formatTSI } from './hud.js';

const LAYER_ID = 'radiosat-kiwisdr';

function formatBands(raw) {
  if (!raw) return '0–30 MHz';
  const m = String(raw).match(/(\d+)\s*-\s*(\d+)/);
  if (!m) return String(raw);
  const lo = Number(m[1]) / 1e6;
  const hi = Number(m[2]) / 1e6;
  return `${lo < 0.01 ? '0' : lo.toFixed(2)}–${hi.toFixed(1)} MHz`;
}

function parseRawKiwiJs(raw) {
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start === -1 || end <= start) return [];
  const cleaned = raw.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1');
  const arr = JSON.parse(cleaned);
  const out = [];
  for (const item of arr) {
    if (!item || item.offline === 'yes' || (item.status && item.status !== 'active')) continue;
    const gm = String(item.gps || '').match(/\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/);
    if (!gm) continue;
    const lat = parseFloat(gm[1]);
    const lon = parseFloat(gm[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    out.push({
      id: item.id || '',
      name: item.name || item.loc || 'KiwiSDR',
      url: item.url || '',
      lat,
      lon,
      loc: item.loc || '',
      grid: item.grid || '',
      bands: item.bands || '',
      users: Number(item.users) || 0,
      users_max: Number(item.users_max) || 0,
      snr: item.snr || '',
      antenna: item.antenna || '',
      asl: Number(item.asl) || 0,
      sw_version: item.sw_version || '',
      updated: item.updated || '',
    });
  }
  return out;
}

export function registerKiwiSdr(ctx, registry) {
  const { Cesium, scene, requestRender } = ctx;
  const esc = ctx.escapeHtml || ((s) => String(s ?? ''));
  const fmt = ctx.fmt || ((n) => String(n));
  const REL = ctx.RELIABILITY || { LIVE: 'CANLI', DELAYED: 'GECİKMİŞ', STALE: 'ESKİ' };

  const state = {
    enabled: false,
    pts: null,
    allReceivers: [],
    plotted: new Map(), // id -> { rx, pt }
    onlyFree: false,
    query: '',
    fetchedAt: null,
    sec: null,
    fetchSeq: 0,
  };

  const pos = (lat, lon) => Cesium.Cartesian3.fromDegrees(lon, lat, 150);
  const css = (c, a = 1) => Cesium.Color.fromCssColorString(c).withAlpha(a);

  function slotColor(rx) {
    const free = (rx.users_max || 0) - (rx.users || 0);
    if (rx.users_max > 0 && free <= 0) return css('#ff5c72', 0.85);
    if (free === 1) return css('#ffb74d', 0.92);
    return css('#3ddc84', 0.95);
  }

  function filteredReceivers() {
    const q = state.query.trim().toLocaleLowerCase('tr-TR');
    return state.allReceivers.filter((rx) => {
      if (state.onlyFree && rx.users_max > 0 && rx.users >= rx.users_max) return false;
      if (q) {
        const hay = `${rx.name} ${rx.loc} ${rx.grid} ${rx.antenna} ${rx.bands}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderReceivers() {
    if (!state.pts) return;
    state.pts.removeAll();
    state.plotted.clear();
    const list = filteredReceivers();
    const outline = css('#061018', 0.9);

    for (let i = 0; i < list.length; i++) {
      const rx = list[i];
      const key = rx.id || `kiwi-${i}`;
      const pt = state.pts.add({
        position: pos(rx.lat, rx.lon),
        pixelSize: 6.5,
        color: slotColor(rx),
        outlineColor: outline,
        outlineWidth: 1.2,
        id: { kind: LAYER_ID, key },
      });
      state.plotted.set(key, { rx, pt });
    }

    const freeCount = list.filter((r) => r.users_max > 0 && r.users < r.users_max).length;
    registry.get(LAYER_ID)?.setCount(list.length);
    state.sec?.setMeta(`${fmt(list.length)} alıcı · ${fmt(freeCount)} boş`);
    renderList(list);
    requestRender?.();
  }

  function renderList(list) {
    if (!state.sec) return;
    const listEl = state.sec.content.querySelector('[data-kw-list]');
    if (!listEl) return;
    if (!list.length) {
      listEl.innerHTML = '<div class="rs-muted">Filtreye uyan KiwiSDR alıcısı yok.</div>';
      return;
    }
    listEl.innerHTML = list.slice(0, 20).map((rx, idx) => {
      const key = rx.id || `kiwi-${idx}`;
      const free = Math.max(0, (rx.users_max || 0) - (rx.users || 0));
      const dot = free > 0 ? '🟢' : '🔴';
      return `<button type="button" class="rs-item" data-kw-key="${esc(key)}">
        <span class="rs-item-main">${dot} ${esc(rx.name)}</span>
        <span class="rs-muted">${rx.users}/${rx.users_max}</span>
      </button>`;
    }).join('');
  }

  async function loadReceivers() {
    if (!state.enabled) return;
    const seq = ++state.fetchSeq;
    const entry = registry.get(LAYER_ID);
    const statusEl = state.sec?.content.querySelector('[data-kw-status]');
    const endpoint = window.__GODSEYE_KIWISDR_URL || (ctx.api ? ctx.api('news?type=kiwisdr') : null);

    if (!endpoint) {
      const msg = 'KiwiSDR proxy World entegrasyonu bekleniyor (statik sürümde /api/news?type=kiwisdr gerekir)';
      if (statusEl) { statusEl.className = 'rs-badge warn'; statusEl.textContent = 'Statik mod — proxy gerekli'; statusEl.hidden = false; }
      state.sec?.setMeta('Proxy bekleniyor');
      entry?.setStatus('err', 'KIWISDR · ' + msg, { reliabilityLabel: REL.STALE });
      return;
    }

    state.sec?.setMeta('Yükleniyor...');
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 16000);
      const r = await fetch(endpoint, { signal: ctrl.signal });
      clearTimeout(t);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      let receivers = [];
      let fetchedAt = null;
      if (ct.includes('json')) {
        const data = await r.json();
        if (!data || !Array.isArray(data.receivers)) {
          throw new Error(data?.error || 'KiwiSDR JSON şeması alınamadı');
        }
        receivers = data.receivers;
        fetchedAt = data.fetchedAt || null;
      } else {
        const raw = await r.text();
        receivers = parseRawKiwiJs(raw);
      }
      if (seq !== state.fetchSeq || !state.enabled) return;
      state.allReceivers = receivers;
      state.fetchedAt = fetchedAt;
      if (statusEl) {
        statusEl.className = 'rs-badge ok';
        statusEl.textContent = fetchedAt ? 'Güncelleme: ' + formatTSI(fetchedAt) : 'CANLI';
        statusEl.hidden = false;
      }
      renderReceivers();
      entry?.setStatus('ok', `KIWISDR · ${fmt(receivers.length)} aktif kısa dalga alıcısı (rx.linkfanel.net)`, { reliabilityLabel: REL.LIVE });
    } catch (err) {
      if (seq !== state.fetchSeq) return;
      state.allReceivers = [];
      renderReceivers();
      if (statusEl) {
        statusEl.className = 'rs-badge warn';
        statusEl.textContent = 'Proxy erişilemedi (' + err.message + ')';
        statusEl.hidden = false;
      }
      state.sec?.setMeta('Hata');
      entry?.setStatus('err', 'KIWISDR · /api/news?type=kiwisdr alınamadı (' + err.message + ')', { reliabilityLabel: REL.STALE });
    }
  }

  function mountHud() {
    const sec = mountSection(LAYER_ID, '📡 KIWISDR KISA DALGA');
    sec.content.innerHTML = `
      <div class="rs-row">
        <input type="text" data-kw-search placeholder="Alıcı, şehir, grid (ör. JN04)..." />
        <label class="rs-chk"><input type="checkbox" data-kw-free /> Yalnız boş kanal</label>
      </div>
      <div class="rs-row" style="justify-content:space-between">
        <span class="rs-muted">🟢 Boş · 🟠 Son 1 · 🔴 Dolu (HTTP yeni sekme)</span>
        <span class="rs-badge ok" data-kw-status hidden></span>
      </div>
      <div class="rs-list" data-kw-list></div>
    `;
    state.sec = sec;

    const searchIn = sec.content.querySelector('[data-kw-search]');
    const freeChk = sec.content.querySelector('[data-kw-free]');
    searchIn.value = state.query;
    freeChk.checked = state.onlyFree;

    searchIn.addEventListener('input', () => { state.query = searchIn.value; renderReceivers(); });
    freeChk.addEventListener('change', () => { state.onlyFree = freeChk.checked; renderReceivers(); });
    sec.content.querySelector('[data-kw-list]').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-kw-key]');
      if (!btn) return;
      ctx.selection?.select(LAYER_ID, btn.dataset.kwKey, true);
    });
  }

  function buildInfo(key) {
    const rec = state.plotted.get(key);
    if (!rec) return null;
    const rx = rec.rx;
    const free = Math.max(0, (rx.users_max || 0) - (rx.users || 0));
    const safeUrl = /^https?:\/\//i.test(rx.url) ? rx.url : '';
    const rows = [
      ['Konum', rx.loc || `${rx.lat.toFixed(3)}, ${rx.lon.toFixed(3)}`],
      ['Grid / Rakım', `${rx.grid || '—'}${rx.asl ? ' · ' + rx.asl + ' m' : ''}`],
      ['Frekans Bandı', formatBands(rx.bands)],
      ['Kullanıcı', `${rx.users} / ${rx.users_max} (${free > 0 ? free + ' boş' : 'dolu'})`],
      ['SNR', rx.snr ? rx.snr + ' dB' : '—'],
      ['Anten', rx.antenna || '—'],
      ['Yazılım', rx.sw_version || '—'],
      ['Alıcı Bağlantısı', safeUrl ? `<a target="_blank" rel="noopener noreferrer" href="${esc(safeUrl)}">Yeni Sekmede Aç (HTTP) ↗</a>` : '—'],
    ];
    return {
      kind: 'KIWISDR · KISA DALGA ALICI',
      title: rx.name,
      position: pos(rx.lat, rx.lon),
      range: 2.2e5,
      rows,
    };
  }

  registry.registerLayer({
    id: LAYER_ID,
    name: 'KiwiSDR Açık Kısa Dalga Alıcıları',
    category: 'media',
    icon: '📡',
    color: '#3ddc84',
    sourceBadge: 'KiwiSDR · HF',
    reliabilityLabel: REL.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 10 * 60_000,
    init: () => {
      state.pts = scene.primitives.add(new Cesium.PointPrimitiveCollection());
      state.pts.show = false;
    },
    enable: async () => {
      state.enabled = true;
      state.pts.show = true;
      mountHud();
      await loadReceivers();
    },
    disable: () => {
      state.enabled = false;
      state.fetchSeq++;
      if (state.pts) { state.pts.removeAll(); state.pts.show = false; }
      state.plotted.clear();
      unmountSection(LAYER_ID);
      state.sec = null;
      registry.get(LAYER_ID)?.setCount(0);
      requestRender?.();
    },
    refresh: () => loadReceivers(),
    count: () => (state.enabled ? state.plotted.size : 0),
    pick: (kind, key) => (kind === LAYER_ID ? buildInfo(key) : null),
    getPosition: (key) => state.plotted.get(key)?.pt.position || null,
    highlight: (key) => {
      const r = state.plotted.get(key);
      if (r?.pt) { r.pt.pixelSize = 11; r.pt.outlineColor = Cesium.Color.WHITE; r.pt.outlineWidth = 2.5; }
    },
    unhighlight: (key) => {
      const r = state.plotted.get(key);
      if (r?.pt) { r.pt.pixelSize = 6.5; r.pt.outlineColor = css('#061018', 0.9); r.pt.outlineWidth = 1.2; }
    },
    search: (q) => {
      if (!state.enabled || !q) return [];
      const s = q.toLocaleLowerCase('tr-TR');
      const out = [];
      for (const [id, r] of state.plotted) {
        if (`${r.rx.name} ${r.rx.loc} ${r.rx.grid}`.toLocaleLowerCase('tr-TR').includes(s)) {
          out.push({
            label: `${r.rx.name} (${r.rx.users}/${r.rx.users_max})`,
            hint: '📡 KiwiSDR HF',
            go: () => ctx.selection?.select(LAYER_ID, id, true),
          });
          if (out.length >= 6) break;
        }
      }
      return out;
    },
  });
}
