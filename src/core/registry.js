// Central OSINT layer registry: lets specialist modules register layers without editing main.js or index.html.
import { RELIABILITY } from './net.js';

export const LAYER_GROUPS = Object.freeze({
  aviation: { title: 'HAVACILIK', subtitle: 'AVIATION' },
  space:    { title: 'UZAY', subtitle: 'SPACE' },
  maritime: { title: 'DENİZCİLİK', subtitle: 'MARITIME' },
  infra:    { title: 'ALTYAPI', subtitle: 'INFRA' },
  seismic:  { title: 'SİSMİK', subtitle: 'SEISMIC' },
  disaster: { title: 'AFET', subtitle: 'DISASTER' },
  weather:  { title: 'HAVA', subtitle: 'WEATHER' },
  transit:  { title: 'ULAŞIM', subtitle: 'TRANSIT' },
  camera:   { title: 'KAMERA', subtitle: 'CCTV' },
  media:    { title: 'MEDYA', subtitle: 'MEDIA' },
  cyber:    { title: 'SİBER', subtitle: 'CYBER' },
});

function reliabilityClass(label) {
  const s = String(label || '').toUpperCase();
  if (s.includes('CANLI')) return 'b-live';
  if (s.includes('GECİK')) return 'b-delayed';
  if (s.includes('ESKİ')) return 'b-stale';
  if (s.includes('SİM')) return 'b-sim';
  return 'b-open';
}

export function createRegistry(ctx) {
  const layers = new Map();
  const timers = new Map();
  let initialized = false;

  function findGroupContainer(category) {
    return document.querySelector(`#panel [data-group="${category}"]`)
      || document.querySelector('#panel [data-group="extra"]')
      || document.querySelector('#panel section');
  }

  function ensureFeedElement(entry) {
    if (entry.existingFeedId) return ctx.$(entry.existingFeedId);
    const id = `feed-${entry.id}`;
    let el = ctx.$(id);
    if (!el) {
      const feedsBox = document.querySelector('#panel .feeds');
      if (!feedsBox) return null;
      el = document.createElement('div');
      el.id = id;
      el.className = 'feed';
      el.textContent = `${entry.name.toUpperCase()} · hazır`;
      feedsBox.appendChild(el);
    }
    return el;
  }

  function renderDynamicRow(entry) {
    const container = findGroupContainer(entry.category);
    if (!container) return;
    container.hidden = false;

    const wrap = document.createElement('div');
    wrap.className = 'reg-layer-wrap';
    wrap.dataset.layerId = entry.id;

    const label = document.createElement('label');
    label.className = 'layer';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = `l-${entry.id}`;
    input.checked = entry.enabled;

    const dot = document.createElement('span');
    dot.className = `dot ${entry.dotClass || ''}`.trim();
    if (!entry.dotClass && entry.color) {
      dot.style.background = entry.color;
      dot.style.boxShadow = `0 0 6px ${entry.color}`;
    }

    const nameSpan = document.createElement('span');
    nameSpan.className = 'layer-name';
    nameSpan.textContent = entry.icon ? `${entry.icon} ${entry.name}` : entry.name;

    const countEl = document.createElement('em');
    countEl.id = `n-${entry.id}`;
    countEl.textContent = entry._count != null ? ctx.fmt(entry._count) : '';

    label.append(input, dot, nameSpan, countEl);
    wrap.appendChild(label);

    if (entry.sourceBadge || entry.reliabilityLabel) {
      const meta = document.createElement('div');
      meta.className = 'layer-meta';
      if (entry.sourceBadge) {
        const sb = document.createElement('span');
        sb.className = 'badge b-src';
        sb.textContent = entry.sourceBadge;
        meta.appendChild(sb);
      }
      if (entry.reliabilityLabel) {
        const rb = document.createElement('span');
        rb.className = `badge ${reliabilityClass(entry.reliabilityLabel)}`;
        rb.dataset.relBadge = entry.id;
        rb.textContent = entry.reliabilityLabel;
        meta.appendChild(rb);
      }
      wrap.appendChild(meta);
    }

    if (entry.subHtml) {
      const sub = document.createElement('div');
      sub.className = 'sub';
      sub.innerHTML = entry.subHtml;
      wrap.appendChild(sub);
    }

    input.addEventListener('change', () => {
      toggle(entry.id, input.checked);
    });

    entry._checkboxEl = input;
    entry._countEl = countEl;
    container.appendChild(wrap);
  }

  function startTimer(entry) {
    stopTimer(entry.id);
    if (!entry.refreshMs || !entry.enabled || typeof entry._refresh !== 'function') return;
    timers.set(entry.id, setInterval(() => {
      if (entry.enabled) refresh(entry.id);
    }, entry.refreshMs));
  }

  function stopTimer(id) {
    const t = timers.get(id);
    if (t) { clearInterval(t); timers.delete(id); }
  }

  function registerLayer(def) {
    if (!def || !def.id) throw new Error('registerLayer requires an id');
    if (layers.has(def.id)) {
      console.warn(`[registry] layer "${def.id}" already registered; replacing`);
      stopTimer(def.id);
    }

    const category = def.category || def.group || 'infra';
    const name = def.name || def.title || def.id;
    const defaultOn = ctx.LOW_POWER ? (def.mobileDefault ?? false) : (def.defaultOn ?? false);

    let checkboxEl = def.existingCheckboxId ? ctx.$(def.existingCheckboxId) : null;
    let countEl = def.existingCountId ? ctx.$(def.existingCountId) : null;
    const initialEnabled = def.enabled != null ? !!def.enabled : (checkboxEl ? !!checkboxEl.checked : !!defaultOn);

    const entry = {
      id: def.id,
      name,
      title: name,
      category,
      group: category,
      icon: def.icon || '',
      color: def.color || '#00e5ff',
      dotClass: def.dotClass || '',
      sourceBadge: def.sourceBadge || '',
      reliabilityLabel: def.reliabilityLabel || RELIABILITY.OPEN_DATA,
      defaultOn: !!def.defaultOn,
      mobileDefault: !!def.mobileDefault,
      refreshMs: def.refreshMs || 0,
      subHtml: def.subHtml || '',
      existingCheckboxId: def.existingCheckboxId || null,
      existingCountId: def.existingCountId || null,
      existingFeedId: def.existingFeedId || null,
      enabled: initialEnabled,
      status: 'idle',
      statusText: '',
      error: null,
      lastUpdated: null,
      _count: typeof def.count === 'number' ? def.count : null,
      _countFn: typeof def.count === 'function' ? def.count : null,
      _init: def.init || null,
      _enable: def.enable || null,
      _disable: def.disable || null,
      _toggle: def.toggle || null,
      _refresh: def.refresh || null,
      pick: def.pick || null,
      search: def.search || null,
      getPosition: def.getPosition || null,
      highlight: def.highlight || null,
      unhighlight: def.unhighlight || null,
      onDeselect: def.onDeselect || null,
      _checkboxEl: checkboxEl,
      _countEl: countEl,
      _inited: false,
      get count() {
        if (typeof this._countFn === 'function') {
          try { return this._countFn(); } catch { return this._count ?? 0; }
        }
        return this._count ?? 0;
      },
      toggle: (force) => toggle(def.id, force),
      refresh: () => refresh(def.id),
      setCount: (n) => setCount(def.id, n),
      setStatus: (state, text, opts) => setStatus(def.id, state, text, opts),
    };

    layers.set(entry.id, entry);

    if (!entry.existingCheckboxId) {
      renderDynamicRow(entry);
    }

    ctx.emit('layer:registered', entry);

    if (initialized) {
      initEntry(entry);
    }
    return entry;
  }

  async function initEntry(entry) {
    if (entry._inited) return;
    entry._inited = true;
    try {
      if (typeof entry._init === 'function') await entry._init(ctx, entry);
      if (entry.enabled) {
        if (!entry.existingCheckboxId && typeof entry._enable === 'function') await entry._enable(ctx);
        startTimer(entry);
      }
    } catch (err) {
      setStatus(entry.id, 'err', `${entry.name.toUpperCase()} · başlatılamadı (${err?.message || err})`, { error: err?.message || String(err) });
      console.error(`[registry:init:${entry.id}]`, err);
    }
  }

  async function initAll() {
    initialized = true;
    for (const entry of layers.values()) {
      await initEntry(entry);
    }
  }

  async function toggle(id, force) {
    const entry = layers.get(id);
    if (!entry) return false;
    const next = force != null ? !!force : !entry.enabled;
    entry.enabled = next;
    if (entry._checkboxEl && entry._checkboxEl.checked !== next) {
      entry._checkboxEl.checked = next;
    }
    try {
      if (typeof entry._toggle === 'function') {
        await entry._toggle(next);
      } else if (next && typeof entry._enable === 'function') {
        await entry._enable();
      } else if (!next && typeof entry._disable === 'function') {
        await entry._disable();
      }
      if (next) startTimer(entry);
      else stopTimer(entry.id);
    } catch (err) {
      entry.error = err?.message || String(err);
      setStatus(id, 'err', `${entry.name.toUpperCase()} · hata: ${entry.error}`, { error: entry.error });
    }
    ctx.emit('layer:toggle', { id, enabled: next, layer: entry });
    ctx.requestRender();
    return next;
  }

  async function refresh(id) {
    const entry = layers.get(id);
    if (!entry || typeof entry._refresh !== 'function') return;
    entry.status = 'loading';
    try {
      await entry._refresh();
      entry.lastUpdated = new Date();
      entry.error = null;
    } catch (err) {
      entry.error = err?.message || String(err);
      setStatus(id, 'err', `${entry.name.toUpperCase()} · ${entry.error}`, { error: entry.error });
    }
    ctx.requestRender();
  }

  async function refreshAll() {
    const tasks = [];
    for (const entry of layers.values()) {
      if (entry.enabled && typeof entry._refresh === 'function') tasks.push(refresh(entry.id));
    }
    await Promise.allSettled(tasks);
  }

  function setCount(id, n) {
    const entry = layers.get(id);
    if (!entry) return;
    entry._count = n;
    if (entry._countEl) entry._countEl.textContent = n == null ? '' : ctx.fmt(n);
    ctx.emit('layer:count', { id, count: n, layer: entry });
  }

  function setStatus(id, state, text, opts = {}) {
    const entry = layers.get(id);
    if (!entry) return;
    entry.status = state;
    entry.statusText = text;
    entry.error = state === 'err' ? (opts.error || text) : null;
    if (state === 'ok') entry.lastUpdated = new Date();
    if (opts.reliabilityLabel) {
      entry.reliabilityLabel = opts.reliabilityLabel;
      const badge = document.querySelector(`[data-rel-badge="${id}"]`);
      if (badge) {
        badge.textContent = opts.reliabilityLabel;
        badge.className = `badge ${reliabilityClass(opts.reliabilityLabel)}`;
      }
    }
    const el = ensureFeedElement(entry);
    if (el) {
      el.className = `feed ${state}`;
      el.textContent = text;
    }
    ctx.emit('layer:status', { id, state, text, layer: entry });
  }

  function searchAll(q) {
    const out = [];
    for (const entry of layers.values()) {
      if (typeof entry.search !== 'function') continue;
      try {
        const hits = entry.search(q);
        if (Array.isArray(hits)) out.push(...hits);
      } catch (e) {
        console.warn(`[registry:search:${entry.id}]`, e);
      }
    }
    return out;
  }

  return {
    registerLayer,
    initAll,
    get: (id) => layers.get(id) || null,
    all: () => [...layers.values()],
    list: (category) => (category ? [...layers.values()].filter((l) => l.category === category) : [...layers.values()]),
    enable: (id) => toggle(id, true),
    disable: (id) => toggle(id, false),
    toggle,
    refresh,
    refreshAll,
    setCount,
    setStatus,
    searchAll,
    groups: LAYER_GROUPS,
  };
}
