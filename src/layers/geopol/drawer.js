// GeoPol · Birleşik Jeopolitik İstihbarat Çekmecesi & Tek Tık Bölge Dosyası ("Bölge Dosyası")
// 4 sekme: Kriz & Çatışma | Hava Sahası & Geçitler | Enerji & Emtia | Bölge Dosyası

function fmtTsi(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      timeZone: 'Europe/Istanbul',
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(d) + ' TSİ';
  } catch { return d.toLocaleString('tr-TR'); }
}

function fmtCompactUsd(val) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  if (val >= 1e12) return '$' + (val / 1e12).toFixed(2) + ' Tn';
  if (val >= 1e9) return '$' + (val / 1e9).toFixed(1) + ' Mr';
  if (val >= 1e6) return '$' + (val / 1e6).toFixed(1) + ' Mn';
  return '$' + Math.round(val).toLocaleString('tr-TR');
}

function riskBadgeHtml(level, labelTr) {
  const cls = level === 'CRITICAL' ? 'gp-b-crit'
    : level === 'HIGH' ? 'gp-b-high'
    : level === 'ELEVATED' ? 'gp-b-med' : 'gp-b-ok';
  return `<span class="gp-badge ${cls}">${labelTr || level}</span>`;
}

export function createGeopolDrawer(ctx, store) {
  const { Cesium, viewer, scene, escapeHtml, fmt, toast } = ctx;
  const esc = (s) => escapeHtml(String(s ?? ''));

  let open = false;
  let activeTab = 'conflicts'; // 'conflicts' | 'airspace' | 'commodities' | 'dossier'
  let dossierMode = false;
  let dossierState = { loading: false, data: null, error: null, coords: null };

  // Drawer DOM
  const drawer = document.createElement('aside');
  drawer.id = 'geopol-drawer';
  drawer.hidden = true;
  drawer.innerHTML = `
    <div class="gp-head">
      <div>
        <h3>Jeopolitik &amp; Kriz İstihbaratı</h3>
        <div class="gp-head-sub" id="gp-sub">Doğrulanmış açık OSINT kaynakları</div>
      </div>
      <div class="gp-head-actions">
        <button type="button" class="gp-icon-btn" id="gp-refresh" title="Aktif sekmeyi yenile">↻</button>
        <button type="button" class="gp-icon-btn" id="gp-close" title="Kapat">×</button>
      </div>
    </div>
    <div class="gp-tabs" role="tablist">
      <button type="button" class="gp-tab on" data-tab="conflicts">Kriz &amp; Çatışma</button>
      <button type="button" class="gp-tab" data-tab="airspace">Hava &amp; Geçit</button>
      <button type="button" class="gp-tab" data-tab="commodities">Enerji &amp; Emtia</button>
      <button type="button" class="gp-tab" data-tab="dossier">Bölge Dosyası</button>
    </div>
    <div class="gp-body" id="gp-body"></div>
    <div class="gp-foot">
      <span class="gp-badge gp-b-info" id="gp-rel">CANLI · AÇIK OSINT</span>
      <span id="gp-updated">Güncelleme: —</span>
    </div>
  `;
  document.body.appendChild(drawer);

  // Region Dossier picking mode banner
  const banner = document.createElement('div');
  banner.id = 'geopol-dossier-banner';
  banner.hidden = true;
  banner.innerHTML = `
    <span>📍 Bölge Dosyası modu aktif — haritada herhangi bir noktaya tıklayın</span>
    <button type="button" id="gp-banner-cancel">Kapat</button>
  `;
  document.body.appendChild(banner);

  const bodyEl = drawer.querySelector('#gp-body');
  const subEl = drawer.querySelector('#gp-sub');
  const updatedEl = drawer.querySelector('#gp-updated');
  const relEl = drawer.querySelector('#gp-rel');

  let btnGeopol = null;
  let btnDossier = null;

  function setDossierMode(on) {
    dossierMode = Boolean(on);
    document.body.classList.toggle('geopol-dossier-picking', dossierMode);
    banner.hidden = !dossierMode;
    btnDossier?.classList.toggle('active', dossierMode);
  }

  function setOpen(on, tab) {
    open = Boolean(on);
    drawer.hidden = !open;
    btnGeopol?.classList.toggle('active', open);
    if (tab) setTab(tab);
    else if (open) ensureTabLoaded(activeTab);
  }

  function setTab(tab) {
    activeTab = tab;
    drawer.querySelectorAll('.gp-tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    ensureTabLoaded(tab);
    render();
  }

  async function ensureTabLoaded(tab, force = false) {
    if (tab === 'conflicts') {
      await store.loadConflicts(force);
    } else if (tab === 'airspace') {
      await Promise.all([store.loadAirspace(force), store.loadMaritime(force)]);
    } else if (tab === 'commodities') {
      await store.loadCommodities(force);
    } else if (tab === 'dossier' && !dossierState.data && !dossierState.loading && force && dossierState.coords) {
      await fetchDossierFor(dossierState.coords.lat, dossierState.coords.lon);
    }
    render();
  }

  async function fetchDossierFor(lat, lon) {
    dossierState = { loading: true, data: null, error: null, coords: { lat, lon } };
    setOpen(true, 'dossier');
    render();
    const url = ctx.api(`/api/alerts?mode=geopol&feed=dossier&lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`);
    if (!url) {
      dossierState = { loading: false, data: null, error: 'Statik (GitHub Pages) modunda sunucu /api ucu kullanılamaz.', coords: { lat, lon } };
      render();
      return;
    }
    try {
      const data = await ctx.fetchJSON(url, { timeoutMs: 25000, retries: 1, source: 'geopol-dossier' });
      dossierState = { loading: false, data, error: null, coords: { lat, lon } };
    } catch (err) {
      dossierState = { loading: false, data: null, error: err?.message || String(err), coords: { lat, lon } };
    }
    render();
  }

  function flyTo(lat, lon, alt = 900000) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(lon, lat, alt),
      duration: 1.6,
    });
  }

  function renderConflictsTab() {
    const st = store.state.conflicts;
    if (st.loading && !st.data) return '<div class="gp-muted">GDELT 2.0 ve ReliefWeb akışları yükleniyor…</div>';
    if (st.error && !st.data) return `<div class="gp-card">Veri alınamadı: ${esc(st.error)}</div>`;
    const d = st.data;
    if (!d) return '<div class="gp-muted">Veri bekleniyor…</div>';

    const events = d.events || [];
    const reports = d.reports || [];
    const gdeltSrc = d.sources?.gdelt || {};
    const rwSrc = d.sources?.reliefweb || {};

    return `
      <div class="gp-kpi-grid">
        <div class="gp-kpi">
          <div class="gp-kpi-label">GDELT Çatışma/Kriz (15dk)</div>
          <div class="gp-kpi-val">${fmt(d.counts?.events || 0)}</div>
          <div class="gp-kpi-sub">Maddi çatışma: ${fmt(d.counts?.materialConflict || 0)} · Dilim: ${fmtTsi(gdeltSrc.slotIso)}</div>
        </div>
        <div class="gp-kpi">
          <div class="gp-kpi-label">ReliefWeb Raporları</div>
          <div class="gp-kpi-val">${fmt(d.counts?.reports || 0)}</div>
          <div class="gp-kpi-sub">Kaynak: ${esc(rwSrc.source || 'ReliefWeb')}</div>
        </div>
      </div>

      <div class="gp-section-title">
        <span>GDELT 2.0 Öne Çıkan Olaylar (Tıkla → Uç)</span>
        <span class="gp-badge ${gdeltSrc.ok ? 'gp-b-ok' : 'gp-b-crit'}">${gdeltSrc.ok ? 'CANLI' : 'HATA'}</span>
      </div>
      ${events.slice(0, 12).map((ev) => `
        <div class="gp-card gp-card-click" data-fly-lat="${ev.lat}" data-fly-lon="${ev.lon}">
          <div style="display:flex;justify-content:space-between;gap:6px;align-items:center">
            <strong>${esc(ev.eventTypeTr)} · ${esc(ev.location)}</strong>
            <span class="gp-badge ${ev.severity === 'critical' ? 'gp-b-crit' : ev.severity === 'high' ? 'gp-b-high' : 'gp-b-med'}">${ev.severity === 'critical' ? 'KRİTİK' : ev.severity === 'high' ? 'YÜKSEK' : 'ORTA'}</span>
          </div>
          <div class="gp-muted" style="margin-top:3px">
            Aktörler: ${esc([ev.actor1, ev.actor2].filter(Boolean).join(' → ') || '—')} · Goldstein: ${ev.goldstein ?? '—'} · Anılma: ${fmt(ev.mentions)}
            ${ev.sourceUrl ? ` · <a class="gp-link" href="${esc(ev.sourceUrl)}" target="_blank" rel="noopener">Kaynak ↗</a>` : ''}
          </div>
        </div>
      `).join('') || '<div class="gp-muted">Bu 15 dakikalık dilimde olay yok.</div>'}

      <div class="gp-section-title">
        <span>ReliefWeb İnsani Kriz Güncellemeleri</span>
        <span class="gp-badge ${rwSrc.ok ? 'gp-b-ok' : 'gp-b-crit'}">${rwSrc.ok ? 'CANLI' : 'HATA'}</span>
      </div>
      ${reports.slice(0, 10).map((rep) => `
        <div class="gp-card">
          <a class="gp-link" href="${esc(rep.link)}" target="_blank" rel="noopener" style="font-weight:600">${esc(rep.title)} ↗</a>
          <div class="gp-muted" style="margin-top:2px">${esc(rep.source)} · ${fmtTsi(rep.pubDate)}</div>
        </div>
      `).join('') || '<div class="gp-muted">ReliefWeb raporu alınamadı.</div>'}
    `;
  }

  function renderAirspaceTab() {
    const aSt = store.state.airspace;
    const mSt = store.state.maritime;
    if ((aSt.loading && !aSt.data) && (mSt.loading && !mSt.data)) {
      return '<div class="gp-muted">EASA CZIB, FAA TFR, UKMTO ve MARAD verileri yükleniyor…</div>';
    }
    const a = aSt.data;
    const m = mSt.data;
    const chokes = Object.values(m?.chokepoints || {});
    const czibs = a?.czibs || [];
    const stateAdv = (a?.stateAdvisories || []).filter((s) => s.level === 4);
    const tfrTypes = Object.entries(a?.tfrs?.byType || {}).map(([k, v]) => `${k}: ${v}`).join(' · ');

    return `
      <div class="gp-kpi-grid">
        <div class="gp-kpi">
          <div class="gp-kpi-label">EASA Aktif Çatışma Sahası</div>
          <div class="gp-kpi-val">${fmt(a?.counts?.activeCzibs || 0)}</div>
          <div class="gp-kpi-sub">FAA TFR (ABD): ${fmt(a?.counts?.faaTfrs || 0)}</div>
        </div>
        <div class="gp-kpi">
          <div class="gp-kpi-label">UKMTO (30g) / MARAD</div>
          <div class="gp-kpi-val">${fmt(m?.counts?.incidents30d || 0)} / ${fmt(m?.counts?.maradAdvisories || 0)}</div>
          <div class="gp-kpi-sub">Kritik geçit: ${fmt(m?.counts?.criticalChokepoints || 0)} · Yüksek: ${fmt(m?.counts?.highChokepoints || 0)}</div>
        </div>
      </div>

      <div class="gp-section-title">
        <span>10 Stratejik Geçit · Canlı Risk Korelasyonu (UKMTO + MARAD)</span>
      </div>
      <div class="gp-card">
        ${chokes.map((c) => `
          <div class="gp-row gp-card-click" style="padding:5px 4px;border-radius:4px" data-fly-lat="${c.lat}" data-fly-lon="${c.lon}" data-choke-id="${esc(c.id)}">
            <span class="gp-row-k" style="color:#e2e8f0;font-weight:600">${esc(c.name)}</span>
            <span class="gp-row-v">
              UKMTO 30g: <b>${c.ukmto30dCount}</b> · MARAD: <b>${c.maradCount}</b>
              ${riskBadgeHtml(c.riskLevel, c.riskLabelTr)}
            </span>
          </div>
        `).join('') || '<div class="gp-muted">Geçit korelasyonu yüklenemedi.</div>'}
      </div>

      <div class="gp-section-title">
        <span>EASA CZIB — Aktif Hava Sahası Uyarıları (${czibs.length})</span>
      </div>
      ${czibs.slice(0, 16).map((c) => `
        <div class="gp-card ${c.lat !== null ? 'gp-card-click' : ''}" ${c.lat !== null ? `data-fly-lat="${c.lat}" data-fly-lon="${c.lon}"` : ''}>
          <div style="display:flex;justify-content:space-between;gap:6px">
            <strong>${esc(c.name)}</strong>
            <span class="gp-badge gp-b-crit">AKTİF</span>
          </div>
          <div class="gp-muted" style="margin-top:2px">
            Ülke: ${esc(c.country || '—')} · Geçerlilik: ${esc(c.validUntil || '—')} ·
            <a class="gp-link" href="${esc(c.url)}" target="_blank" rel="noopener">EASA ↗</a>
          </div>
        </div>
      `).join('') || '<div class="gp-muted">EASA CZIB verisi yok.</div>'}

      <div class="gp-section-title">
        <span>FAA TFR (ABD) &amp; ABD Dışişleri Seviye 4 ("Seyahat Etmeyin")</span>
      </div>
      <div class="gp-card">
        <div class="gp-muted">FAA TFR dağılımı: ${esc(tfrTypes || '—')}</div>
        <div class="gp-muted" style="margin-top:4px">
          ABD Seviye 4 (${stateAdv.length} ülke): ${stateAdv.slice(0, 14).map((s) => `<a class="gp-link" href="${esc(s.link)}" target="_blank" rel="noopener">${esc(s.country)}</a>`).join(', ') || '—'}
        </div>
        <div class="gp-muted" style="margin-top:4px">UK FCDO kapsamı: ${fmt(a?.counts?.fcdoCountries || 0)} ülke · <a class="gp-link" href="https://www.gov.uk/foreign-travel-advice" target="_blank" rel="noopener">GOV.UK ↗</a></div>
      </div>
    `;
  }

  function renderCommoditiesTab() {
    const st = store.state.commodities;
    if (st.loading && !st.data) return '<div class="gp-muted">FRED ve World Bank Pink Sheet emtia verileri yükleniyor…</div>';
    if (st.error && !st.data) return `<div class="gp-card">Emtia verisi alınamadı: ${esc(st.error)}</div>`;
    const d = st.data;
    const items = d?.items || [];

    return `
      <div class="gp-card">
        <div class="gp-muted">
          Günlük enerji spot fiyatları <b>FRED (St. Louis Fed)</b>${d?.sources?.eia?.ok ? ' + <b>US EIA v2</b>' : ''}, altın ve Avrupa doğalgaz aylık ortalamaları <b>World Bank Pink Sheet</b> resmî tablolarından çekilir. Simülasyon veya tahmin yoktur.
        </div>
      </div>

      <div class="gp-kpi-grid">
        ${items.map((it) => {
          const dirCls = it.deltaPct > 0 ? 'gp-up' : it.deltaPct < 0 ? 'gp-down' : 'gp-muted';
          const sign = it.deltaPct > 0 ? '+' : '';
          return `
            <div class="gp-kpi">
              <div class="gp-kpi-label">${esc(it.label)}</div>
              <div class="gp-kpi-val">${esc(it.value)} <span style="font-size:11px;font-weight:500;color:#94a3b8">${esc(it.unit)}</span></div>
              <div class="gp-kpi-sub">
                <span class="${dirCls}">${it.deltaPct !== null ? `${sign}${it.deltaPct}% (${sign}${it.delta})` : '—'}</span>
                · ${esc(it.date)}
              </div>
              <div class="gp-kpi-sub">
                ${esc(it.frequency)} · <a class="gp-link" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.source)} ↗</a>
              </div>
            </div>
          `;
        }).join('') || '<div class="gp-muted">Emtia verisi alınamadı.</div>'}
      </div>

      <div class="gp-card">
        <div class="gp-row"><span class="gp-row-k">FRED Durumu</span><span class="gp-row-v">${d?.sources?.fred?.ok ? 'CANLI (' + d.sources.fred.count + ' seri)' : 'HATA'}</span></div>
        <div class="gp-row"><span class="gp-row-k">World Bank Pink Sheet</span><span class="gp-row-v">${d?.sources?.worldBankPinkSheet?.ok ? 'CANLI (' + esc(d.sources.worldBankPinkSheet.latestPeriod) + ')' : 'HATA'}</span></div>
        <div class="gp-row"><span class="gp-row-k">US EIA API v2</span><span class="gp-row-v">${d?.sources?.eia?.ok ? 'CANLI (EIA_API_KEY aktif)' : 'Anahtar yok → FRED yedeği aktif'}</span></div>
      </div>
    `;
  }

  function renderDossierTab() {
    const pickBtnHtml = `
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button type="button" id="gp-dossier-pick-btn" class="gp-icon-btn" style="width:auto;padding:0 10px;font-size:11px;font-weight:600;border-color:rgba(56,189,248,0.5);color:#7dd3fc">
          ${dossierMode ? '● Harita Seçimi Aktif (Kapat)' : '📍 Haritadan Nokta Seç'}
        </button>
        <button type="button" id="gp-dossier-center-btn" class="gp-icon-btn" style="width:auto;padding:0 10px;font-size:11px">
          ◎ Kamera Merkezi
        </button>
      </div>
    `;

    if (dossierState.loading) {
      return `${pickBtnHtml}<div class="gp-card">Bölge İstihbarat Dosyası derleniyor (${dossierState.coords?.lat?.toFixed(3)}, ${dossierState.coords?.lon?.toFixed(3)})…</div>`;
    }
    if (dossierState.error) {
      return `${pickBtnHtml}<div class="gp-card">Dosya alınamadı: ${esc(dossierState.error)}</div>`;
    }
    const d = dossierState.data;
    if (!d) {
      return `
        ${pickBtnHtml}
        <div class="gp-card">
          <strong>Tek Tık Bölge İstihbarat Dosyası</strong>
          <p class="gp-muted" style="margin:6px 0 0">
            "Haritadan Nokta Seç" düğmesine veya alt çubuktaki <b>📍 BÖLGE DOSYASI</b> düğmesine tıklayıp kürede istediğiniz noktayı seçin.
            Bu mod kapalıyken haritaya boş tıklama mevcut hava durumu davranışını korur.
          </p>
        </div>
      `;
    }

    const loc = d.location || {};
    const prof = d.profile;
    const ind = d.indicators;
    const adv = d.advisories || {};
    const gdelt = d.gdelt || {};
    const rw = d.reliefweb || {};
    const nearChokes = d.nearby?.chokepoints || [];
    const nearMar = d.nearby?.maritimeIncidents || [];

    return `
      ${pickBtnHtml}
      <div class="gp-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <div style="font-size:15px;font-weight:700">${esc(prof?.flag || '🌍')} ${esc(loc.countryNameTr || loc.countryNameEn || 'Bilinmeyen Bölge')}</div>
          ${loc.iso2 ? `<span class="gp-badge gp-b-info">${esc(loc.iso2)} / ${esc(loc.iso3 || '—')}</span>` : ''}
        </div>
        <div class="gp-muted" style="margin-top:3px">
          ${esc([loc.city, loc.subdivision].filter(Boolean).join(', ') || 'Koordinat noktası')}
          · ${loc.lat !== null ? `${loc.lat.toFixed(3)}, ${loc.lon.toFixed(3)}` : '—'}
          · Geokod: ${esc(loc.geocodeSource || '—')}
        </div>
      </div>

      ${prof || ind ? `
        <div class="gp-section-title"><span>Ülke Profili &amp; Makro Göstergeler (World Bank)</span></div>
        <div class="gp-card">
          ${prof?.capital ? `<div class="gp-row"><span class="gp-row-k">Başkent / Bölge</span><span class="gp-row-v">${esc(prof.capital)} · ${esc(prof.subregion || prof.region)}</span></div>` : ''}
          ${ind?.population ? `<div class="gp-row"><span class="gp-row-k">Nüfus (${esc(ind.populationYear)})</span><span class="gp-row-v">${fmt(Math.round(ind.population))}</span></div>` : ''}
          ${ind?.gdpUsd ? `<div class="gp-row"><span class="gp-row-k">GSYH (${esc(ind.gdpYear)})</span><span class="gp-row-v">${fmtCompactUsd(ind.gdpUsd)}</span></div>` : ''}
          ${ind?.gdpPerCapitaUsd ? `<div class="gp-row"><span class="gp-row-k">Kişi Başı GSYH</span><span class="gp-row-v">${fmtCompactUsd(ind.gdpPerCapitaUsd)}</span></div>` : ''}
          ${prof?.incomeLevel ? `<div class="gp-row"><span class="gp-row-k">Gelir Grubu</span><span class="gp-row-v">${esc(prof.incomeLevel)}</span></div>` : ''}
          ${prof?.borders?.length ? `<div class="gp-row"><span class="gp-row-k">Sınır Komşuları</span><span class="gp-row-v">${esc(prof.borders.join(', '))}</span></div>` : ''}
        </div>
      ` : ''}

      <div class="gp-section-title"><span>Güvenlik, Hava Sahası &amp; Seyahat Uyarıları</span></div>
      <div class="gp-card">
        <div class="gp-row">
          <span class="gp-row-k">ABD Dışişleri</span>
          <span class="gp-row-v">
            ${adv.usStateDept
              ? `<a class="gp-link" href="${esc(adv.usStateDept.link)}" target="_blank" rel="noopener">Seviye ${adv.usStateDept.level} ↗</a>`
              : 'Kayıt yok'}
          </span>
        </div>
        <div class="gp-row">
          <span class="gp-row-k">UK FCDO</span>
          <span class="gp-row-v">
            ${adv.ukFcdo
              ? `<a class="gp-link" href="${esc(adv.ukFcdo.url)}" target="_blank" rel="noopener">${esc((adv.ukFcdo.alertStatus || []).join(', ') || 'Genel tavsiye')} ↗</a>`
              : 'Kayıt yok'}
          </span>
        </div>
        <div class="gp-row">
          <span class="gp-row-k">EASA CZIB</span>
          <span class="gp-row-v">
            ${adv.easaCzibs?.length
              ? `<span class="gp-badge gp-b-crit">${adv.easaCzibs.length} AKTİF UYARI</span>`
              : '<span class="gp-badge gp-b-ok">YOK</span>'}
          </span>
        </div>
      </div>

      <div class="gp-section-title"><span>Yakın Stratejik Geçitler &amp; Deniz Güvenliği</span></div>
      <div class="gp-card">
        ${nearChokes.map((c) => `
          <div class="gp-row gp-card-click" data-fly-lat="${c.lat}" data-fly-lon="${c.lon}">
            <span class="gp-row-k" style="color:#e2e8f0">${esc(c.name)} (${fmt(c.distanceKm)} km)</span>
            <span class="gp-row-v">UKMTO 30g: ${c.ukmto30dCount} · ${riskBadgeHtml(c.riskLevel, c.riskLabelTr)}</span>
          </div>
        `).join('') || '<div class="gp-muted">1.200 km içinde tanımlı stratejik geçit yok.</div>'}
        ${nearMar.length ? `
          <div class="gp-muted" style="margin-top:6px">650 km içinde ${nearMar.length} UKMTO olayı (en yakın: ${nearMar[0].distanceKm} km · ${esc(nearMar[0].type)} · ${fmtTsi(nearMar[0].date)})</div>
        ` : ''}
      </div>

      <div class="gp-section-title"><span>GDELT Ülke Sinyali (${fmt(gdelt.eventCount || 0)} olay · Ort. Ton: ${gdelt.avgTone ?? '—'})</span></div>
      ${(gdelt.events || []).slice(0, 5).map((ev) => `
        <div class="gp-card gp-card-click" data-fly-lat="${ev.lat}" data-fly-lon="${ev.lon}">
          <strong>${esc(ev.eventTypeTr)}</strong> · ${esc(ev.location)}
          <div class="gp-muted">Goldstein: ${ev.goldstein ?? '—'} · Anılma: ${fmt(ev.mentions)} ${ev.sourceUrl ? `· <a class="gp-link" href="${esc(ev.sourceUrl)}" target="_blank" rel="noopener">Kaynak ↗</a>` : ''}</div>
        </div>
      `).join('') || '<div class="gp-muted">Son 15 dakikalık GDELT diliminde bu ülke için çatışma kaydı yok.</div>'}

      <div class="gp-section-title"><span>ReliefWeb Ülke Raporları (${rw.reports?.length || 0})</span></div>
      ${(rw.reports || []).slice(0, 5).map((rep) => `
        <div class="gp-card">
          <a class="gp-link" href="${esc(rep.link)}" target="_blank" rel="noopener">${esc(rep.title)} ↗</a>
          <div class="gp-muted">${esc(rep.source)} · ${fmtTsi(rep.pubDate)}</div>
        </div>
      `).join('') || '<div class="gp-muted">Bu ülke için ReliefWeb raporu bulunamadı.</div>'}
    `;
  }

  function render() {
    if (!open) return;
    let html = '';
    let updatedIso = null;
    let degraded = false;

    if (activeTab === 'conflicts') {
      html = renderConflictsTab();
      updatedIso = store.state.conflicts.data?.updatedAt;
      degraded = Boolean(store.state.conflicts.data?.degraded);
    } else if (activeTab === 'airspace') {
      html = renderAirspaceTab();
      updatedIso = store.state.airspace.data?.updatedAt || store.state.maritime.data?.updatedAt;
      degraded = Boolean(store.state.airspace.data?.degraded || store.state.maritime.data?.degraded);
    } else if (activeTab === 'commodities') {
      html = renderCommoditiesTab();
      updatedIso = store.state.commodities.data?.updatedAt;
      degraded = Boolean(store.state.commodities.data?.degraded);
    } else {
      html = renderDossierTab();
      updatedIso = dossierState.data?.updatedAt;
      degraded = Boolean(dossierState.data?.degraded);
    }

    bodyEl.innerHTML = html;
    updatedEl.textContent = 'Güncelleme: ' + fmtTsi(updatedIso);
    relEl.textContent = degraded ? 'KISMİ · BAZI KAYNAKLAR YANITSIZ' : 'CANLI · DOĞRULANMIŞ OSINT';
    relEl.className = 'gp-badge ' + (degraded ? 'gp-b-med' : 'gp-b-ok');
    subEl.textContent = activeTab === 'dossier'
      ? 'Tek Tık Bölge İstihbarat Dosyası (BigDataCloud · World Bank · ReliefWeb · GDELT · FCDO)'
      : 'GDELT 2.0 · ReliefWeb · EASA CZIB · UKMTO · MARAD · FRED · World Bank';

    // Bind click-to-fly cards
    bodyEl.querySelectorAll('[data-fly-lat]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        const lat = Number(el.getAttribute('data-fly-lat'));
        const lon = Number(el.getAttribute('data-fly-lon'));
        const chokeId = el.getAttribute('data-choke-id');
        flyTo(lat, lon, chokeId ? 240000 : 850000);
        if (chokeId) ctx.selection?.select?.('m-choke', chokeId);
      });
    });

    bodyEl.querySelector('#gp-dossier-pick-btn')?.addEventListener('click', () => {
      setDossierMode(!dossierMode);
      render();
    });

    bodyEl.querySelector('#gp-dossier-center-btn')?.addEventListener('click', () => {
      const center = ctx.cameraCenter?.();
      if (center && Number.isFinite(center.lat) && Number.isFinite(center.lon)) {
        fetchDossierFor(center.lat, center.lon);
      } else {
        toast?.('Kamera merkezi okunamadı');
      }
    });
  }

  // Wire drawer controls
  drawer.querySelector('#gp-close').addEventListener('click', () => setOpen(false));
  drawer.querySelector('#gp-refresh').addEventListener('click', () => ensureTabLoaded(activeTab, true));
  drawer.querySelectorAll('.gp-tab').forEach((b) => {
    b.addEventListener('click', () => setTab(b.dataset.tab));
  });
  banner.querySelector('#gp-banner-cancel').addEventListener('click', () => setDossierMode(false));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (dossierMode) setDossierMode(false);
      else if (open) setOpen(false);
    }
  });

  // Register empty-map click handler for One-Click Region Dossier mode ONLY when dossierMode is ON
  ctx.selection?.addEmptyClickHandler?.((screenPos) => {
    if (!dossierMode) return false;
    const ray = viewer.camera.getPickRay(screenPos);
    const cart = (ray && scene.globe.pick(ray, scene)) || viewer.camera.pickEllipsoid(screenPos);
    if (!cart) return false;
    const cg = Cesium.Cartographic.fromCartesian(cart);
    const lat = Cesium.Math.toDegrees(cg.latitude);
    const lon = Cesium.Math.toDegrees(cg.longitude);
    setDossierMode(false);
    fetchDossierFor(lat, lon);
    return true;
  });

  // Mount dock buttons into #tac-dock (wait one microtask if CyberOps UI mounts slightly later)
  function mountDockButtons() {
    const dock = document.getElementById('tac-dock');
    if (!dock || document.getElementById('tac-btn-geopol')) return false;

    btnGeopol = document.createElement('button');
    btnGeopol.type = 'button';
    btnGeopol.className = 'tac-btn';
    btnGeopol.id = 'tac-btn-geopol';
    btnGeopol.title = 'Jeopolitik & Kriz İstihbaratı (GDELT, ReliefWeb, EASA CZIB, UKMTO/MARAD, FRED/World Bank)';
    btnGeopol.innerHTML = '<span>🌍 JEOPOL</span>';
    btnGeopol.addEventListener('click', () => setOpen(!open));

    btnDossier = document.createElement('button');
    btnDossier.type = 'button';
    btnDossier.className = 'tac-btn';
    btnDossier.id = 'tac-btn-dossier';
    btnDossier.title = 'Tek Tık Bölge İstihbarat Dosyası — aktifken haritada herhangi bir noktaya tıklayın';
    btnDossier.innerHTML = '<span>📍 BÖLGE DOSYASI</span>';
    btnDossier.addEventListener('click', () => {
      if (dossierMode) {
        setDossierMode(false);
      } else {
        setDossierMode(true);
        toast?.('Bölge Dosyası modu aktif: haritada bir noktaya tıklayın');
      }
    });

    dock.appendChild(btnGeopol);
    dock.appendChild(btnDossier);
    return true;
  }

  if (!mountDockButtons()) {
    setTimeout(mountDockButtons, 400);
    setTimeout(mountDockButtons, 1500);
  }

  return {
    setOpen,
    setTab,
    setDossierMode,
    fetchDossierFor,
    render,
  };
}
