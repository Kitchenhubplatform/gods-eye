// Universal Tactical Command Palette (Cmd+K / Ctrl+K)
// Searches all registered OSINT layers, runs live RIPEstat IP/ASN/Country lookups, and triggers quick tactical actions.

const IP_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const ASN_RE = /^AS\d{1,10}$/i;
const CC_RE = /^[A-Z]{2}$/i;

export function createCommandPalette(ctx, registry, opts = {}) {
  const { escapeHtml, flyTo, toast } = ctx;
  const { sensorSync, onOpenCyber, onOpenNearby, onLookupResult } = opts;

  let open = false;
  let items = [];
  let selectedIdx = 0;
  let lookupState = null; // { query, loading, data, error }

  const backdrop = document.createElement('div');
  backdrop.id = 'tac-cmdk-backdrop';
  backdrop.className = 'tac-cmdk-backdrop';
  backdrop.hidden = true;
  backdrop.innerHTML = `
    <div class="tac-cmdk" role="dialog" aria-modal="true" aria-label="Taktik Komut Paleti">
      <div class="tac-cmdk-input-row">
        <span class="tac-cmdk-icon">⌘</span>
        <input type="text" id="tac-cmdk-input" autocomplete="off" spellcheck="false"
          placeholder="IP, ASN (AS9121), CVE, uçuş, gemi, deprem, kamera veya komut ara…" />
        <kbd class="tac-kbd">ESC</kbd>
      </div>
      <div class="tac-cmdk-body" id="tac-cmdk-body"></div>
      <div class="tac-cmdk-foot">
        <span><kbd class="tac-kbd">↑↓</kbd> gezin · <kbd class="tac-kbd">↵</kbd> odaklan</span>
        <span>Canlı OSINT + RIPEstat BGP</span>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const inputEl = backdrop.querySelector('#tac-cmdk-input');
  const bodyEl = backdrop.querySelector('#tac-cmdk-body');

  function quickActions() {
    return [
      { id: 'act-3d', category: 'GÖRÜNÜM', label: '3D Küre Modu', hint: 'SceneMode 3D', keywords: '3d kure globe', run: () => ctx.viewMode?.setMode('3d') },
      { id: 'act-2d', category: 'GÖRÜNÜM', label: '2D Taktik Harita', hint: 'SceneMode 2D', keywords: '2d harita map', run: () => ctx.viewMode?.setMode('2d') },
      { id: 'act-25d', category: 'GÖRÜNÜM', label: '2.5D Columbus Görünümü', hint: 'SceneMode 2.5D', keywords: '2.5d columbus', run: () => ctx.viewMode?.setMode('25d') },
      { id: 'act-nvg', category: 'SENSÖR', label: 'NVG Gece Görüşü', hint: 'Sensör filtresi', keywords: 'nvg gece gorusu night vision', run: () => sensorSync?.setLens('nvg') },
      { id: 'act-flir', category: 'SENSÖR', label: 'FLIR Termal Görüş', hint: 'Termal filtre', keywords: 'flir termal thermal', run: () => sensorSync?.setLens('flir') },
      { id: 'act-crt', category: 'SENSÖR', label: 'CRT Taktik Ekran', hint: 'CRT filtre', keywords: 'crt ekran', run: () => sensorSync?.setLens('crt') },
      { id: 'act-none', category: 'SENSÖR', label: 'Normal Görünüm (Filtresiz)', hint: 'Sensörü sıfırla', keywords: 'normal sifirla filtre none', run: () => sensorSync?.setLens('none') },
      { id: 'act-nearby', category: 'ARAÇ', label: 'Yakın Temaslar (250 km) Tara', hint: 'Radar tarayıcı', keywords: 'yakin temas 250 km radar', run: () => onOpenNearby?.() },
      { id: 'act-cyber', category: 'ARAÇ', label: 'Siber İstihbarat Çekmecesi', hint: 'IODA · KEV · BGP', keywords: 'siber cyber ioda kev bgp', run: () => onOpenCyber?.() },
      { id: 'act-ist', category: 'KONUM', label: 'İstanbul’a Odaklan', hint: '41.01°K, 28.98°D', keywords: 'istanbul bogaz turkiye', run: () => flyTo?.(41.015, 28.98, 45_000) },
      { id: 'act-tr', category: 'KONUM', label: 'Türkiye Geneli', hint: '39.0°K, 35.2°D', keywords: 'turkiye ankara anadolu', run: () => flyTo?.(39.0, 35.2, 1_800_000) },
    ];
  }

  async function runLiveRipeLookup(query) {
    lookupState = { query, loading: true, data: null, error: null };
    render();
    try {
      const r = await fetch(`/api/cyber?lookup=${encodeURIComponent(query)}`);
      const d = await r.json();
      if (!r.ok || !d.ok) {
        lookupState = { query, loading: false, data: null, error: d.error || `HTTP ${r.status}` };
      } else {
        lookupState = { query, loading: false, data: d, error: null };
        onLookupResult?.(d);
      }
    } catch (e) {
      lookupState = { query, loading: false, data: null, error: e?.message || 'Bağlantı hatası' };
    }
    render();
  }

  function buildResults(rawQ) {
    const q = rawQ.trim();
    const qLow = q.toLowerCase();
    const out = [];

    // 1. Live RIPEstat BGP / IP / ASN lookup trigger
    if (IP_RE.test(q) || ASN_RE.test(q) || (CC_RE.test(q) && q.length === 2)) {
      const label = IP_RE.test(q)
        ? `RIPEstat Canlı IP & BGP Sorgula: ${q}`
        : ASN_RE.test(q)
          ? `RIPEstat Canlı ASN Sorgula: ${q.toUpperCase()}`
          : `RIPEstat Ülke BGP İstatistiği: ${q.toUpperCase()}`;
      out.push({
        id: `ripe-${q}`,
        category: 'CANLI BGP',
        label,
        hint: 'RIPE NCC canlı sorgu',
        keepOpen: true,
        run: () => runLiveRipeLookup(q),
      });
    }

    // 2. Search across all registered OSINT layers
    if (q.length >= 2 && registry?.searchAll) {
      const hits = registry.searchAll(q) || [];
      for (let i = 0; i < Math.min(hits.length, 14); i++) {
        const h = hits[i];
        out.push({
          id: `hit-${i}-${h.label || ''}`,
          category: 'CANLI KATMAN',
          label: h.label || 'Varlık',
          hint: h.hint || '',
          run: () => {
            if (typeof h.go === 'function') h.go();
            else if (h.lat != null && h.lon != null) flyTo?.(h.lat, h.lon, h.alt || 120_000);
          },
        });
      }
    }

    // 3. Quick tactical commands
    const actions = quickActions();
    const filteredActions = q
      ? actions.filter((a) => `${a.label} ${a.hint} ${a.keywords} ${a.category}`.toLowerCase().includes(qLow))
      : actions;
    for (const a of filteredActions) out.push(a);

    return out;
  }

  function renderLookupCard() {
    if (!lookupState) return '';
    if (lookupState.loading) {
      return `<div class="tac-lookup-box">RIPEstat canlı sorgulanıyor: <b>${escapeHtml(lookupState.query)}</b>…</div>`;
    }
    if (lookupState.error) {
      return `<div class="tac-lookup-box err">Sorgu başarısız (${escapeHtml(lookupState.query)}): ${escapeHtml(lookupState.error)}</div>`;
    }
    const d = lookupState.data;
    if (!d) return '';
    if (d.kind === 'ip') {
      const geoLine = d.geo ? `${d.geo.city ? d.geo.city + ', ' : ''}${d.geo.country || d.geo.countryCode}` : 'Konum yok';
      const flyBtn = d.geo && d.geo.lat != null
        ? `<button type="button" class="tac-mini-btn" id="tac-cmdk-fly-geo">⌖ Haritada Odaklan</button>`
        : '';
      return `
        <div class="tac-lookup-box ok">
          <div class="tac-lookup-head">
            <span><b>${escapeHtml(d.query)}</b> · ${escapeHtml(d.primaryAsn || 'ASN yok')}</span>
            <span class="tac-badge tac-badge-live">RIPEstat CANLI</span>
          </div>
          <div class="tac-lookup-meta">
            Önek: <code>${escapeHtml(d.prefix || '—')}</code> · Kurum: ${escapeHtml(d.holder || d.geo?.isp || '—')}<br/>
            Konum: ${escapeHtml(geoLine)} ${flyBtn}
          </div>
        </div>`;
    }
    if (d.kind === 'asn') {
      const samples = (d.samplePrefixes || []).slice(0, 6).map((p) => `<code>${escapeHtml(p)}</code>`).join(' ');
      return `
        <div class="tac-lookup-box ok">
          <div class="tac-lookup-head">
            <span><b>${escapeHtml(d.asn)}</b> · ${escapeHtml(d.holder)}</span>
            <span class="tac-badge tac-badge-live">RIPEstat CANLI</span>
          </div>
          <div class="tac-lookup-meta">
            Durum: <b>${d.announced ? 'Anons Ediliyor' : 'Pasif'}</b> · IPv4 Önek: <b>${d.v4PrefixCount}</b> · IPv6 Önek: <b>${d.v6PrefixCount}</b>
            ${samples ? `<div class="tac-prefix-row">${samples}</div>` : ''}
          </div>
        </div>`;
    }
    if (d.kind === 'country') {
      const flyBtn = d.geo ? `<button type="button" class="tac-mini-btn" id="tac-cmdk-fly-geo">⌖ Ülkeye Odaklan</button>` : '';
      return `
        <div class="tac-lookup-box ok">
          <div class="tac-lookup-head">
            <span><b>${escapeHtml(d.countryName)} (${escapeHtml(d.query)})</b> BGP Yönlendirme</span>
            <span class="tac-badge tac-badge-live">RIPEstat CANLI</span>
          </div>
          <div class="tac-lookup-meta">
            Yönlendirilen ASN: <b>${d.asnsRouted ?? '—'}</b> · IPv4 Önek: <b>${d.v4Prefixes ?? '—'}</b> · IPv6 Önek: <b>${d.v6Prefixes ?? '—'}</b> ${flyBtn}
          </div>
        </div>`;
    }
    return '';
  }

  function render() {
    items = buildResults(inputEl.value);
    if (selectedIdx >= items.length) selectedIdx = Math.max(0, items.length - 1);

    const lookupHtml = renderLookupCard();
    const rowsHtml = items.length
      ? items.map((it, idx) => `
          <button type="button" class="tac-cmdk-item${idx === selectedIdx ? ' sel' : ''}" data-idx="${idx}">
            <span class="tac-cmdk-cat">${escapeHtml(it.category)}</span>
            <span class="tac-cmdk-label">${escapeHtml(it.label)}</span>
            <span class="tac-cmdk-hint">${escapeHtml(it.hint || '')}</span>
          </button>`).join('')
      : `<div class="tac-empty">Eşleşen katman varlığı veya komut bulunamadı.</div>`;

    bodyEl.innerHTML = lookupHtml + rowsHtml;

    const flyGeoBtn = bodyEl.querySelector('#tac-cmdk-fly-geo');
    if (flyGeoBtn && lookupState?.data?.geo) {
      flyGeoBtn.addEventListener('click', () => {
        const g = lookupState.data.geo;
        flyTo?.(g.lat, g.lon, lookupState.data.kind === 'country' ? 1_800_000 : 120_000);
        toast?.(`Odaklanıldı: ${lookupState.data.query}`);
        setOpen(false);
      });
    }

    bodyEl.querySelectorAll('.tac-cmdk-item').forEach((btn) => {
      btn.addEventListener('click', () => executeIndex(Number(btn.dataset.idx)));
      btn.addEventListener('mouseenter', () => {
        selectedIdx = Number(btn.dataset.idx);
        bodyEl.querySelectorAll('.tac-cmdk-item').forEach((b, i) => b.classList.toggle('sel', i === selectedIdx));
      });
    });
  }

  function executeIndex(idx) {
    const it = items[idx];
    if (!it) return;
    try { it.run?.(); } catch (e) { console.warn('[cmdk]', e); }
    if (!it.keepOpen) setOpen(false);
  }

  function setOpen(next) {
    open = !!next;
    backdrop.hidden = !open;
    if (open) {
      lookupState = null;
      selectedIdx = 0;
      render();
      requestAnimationFrame(() => {
        inputEl.focus();
        inputEl.select();
      });
    }
    opts.onToggle?.(open);
  }

  inputEl.addEventListener('input', () => {
    selectedIdx = 0;
    lookupState = null;
    render();
  });

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length) { selectedIdx = (selectedIdx + 1) % items.length; render(); }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length) { selectedIdx = (selectedIdx - 1 + items.length) % items.length; render(); }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeIndex(selectedIdx);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  });

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) setOpen(false);
  });

  // Global Cmd+K / Ctrl+K shortcut
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      setOpen(!open);
    }
  });

  return {
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!open),
    isOpen: () => open,
  };
}
