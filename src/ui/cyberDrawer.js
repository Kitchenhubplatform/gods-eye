// "Siber İstihbarat Özet Çekmecesi" — IODA Outages, CISA KEV, Spamhaus/Feodo/ET/Tor + Source Reliability Badges

function formatTsi(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      timeZone: 'Europe/Istanbul',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d) + ' TSİ';
  } catch {
    return d.toLocaleString('tr-TR');
  }
}

export function createCyberDrawer(ctx, store, opts = {}) {
  const { escapeHtml, fmt } = ctx;
  let open = false;
  let activeTab = 'outages'; // 'outages' | 'kev' | 'threats' | 'bgp' | 'sources'
  let bgpQuery = '';
  let bgpState = null; // { loading, data, error }
  let reconQuery = '';
  let reconState = null; // { loading, data, error }

  const drawer = document.createElement('aside');
  drawer.id = 'tac-cyber-drawer';
  drawer.className = 'tac-drawer';
  drawer.hidden = true;
  drawer.innerHTML = `
    <div class="tac-head">
      <div class="tac-head-title">
        <h3>Siber İstihbarat Özeti</h3>
        <div class="tac-head-sub" id="tac-cyber-sub">Canlı kamu OSINT akışları yükleniyor…</div>
      </div>
      <div class="tac-head-actions">
        <button type="button" class="tac-icon-btn" id="tac-cyber-refresh" title="Yenile">↻</button>
        <button type="button" class="tac-icon-btn" id="tac-cyber-close" title="Kapat">×</button>
      </div>
    </div>
    <div class="tac-tabs" role="tablist">
      <button type="button" class="tac-tab on" data-tab="outages">Kesintiler</button>
      <button type="button" class="tac-tab" data-tab="kev">CISA KEV</button>
      <button type="button" class="tac-tab" data-tab="threats">Tehditler</button>
      <button type="button" class="tac-tab" data-tab="recon">OSINT Keşif</button>
      <button type="button" class="tac-tab" data-tab="bgp">BGP / ASN</button>
      <button type="button" class="tac-tab" data-tab="sources">Kaynaklar</button>
    </div>
    <div class="tac-body" id="tac-cyber-body"></div>
    <div class="tac-foot">
      <span class="tac-badge tac-badge-live" id="tac-cyber-rel">CANLI · KAMU API</span>
      <span id="tac-cyber-updated">Güncelleme: —</span>
    </div>
  `;
  document.body.appendChild(drawer);

  const bodyEl = drawer.querySelector('#tac-cyber-body');
  const subEl = drawer.querySelector('#tac-cyber-sub');
  const updatedEl = drawer.querySelector('#tac-cyber-updated');
  const relEl = drawer.querySelector('#tac-cyber-rel');

  function render() {
    const data = store.getData();
    if (!data) {
      bodyEl.innerHTML = '<div class="tac-empty">Canlı siber tehdit ve kesinti verileri alınıyor…</div>';
      return;
    }

    const outages = data.ioda?.outages || [];
    const asnAlerts = data.ioda?.asnAlerts || [];
    const kev = data.kev || { totalCount: 0, ransomwareCount: 0, latest: [] };
    const th = data.threats || {};
    const markers = th.markers || [];
    const sources = data.sources || {};

    const okSources = Object.values(sources).filter((s) => s?.ok).length;
    subEl.textContent = `${okSources} canlı kaynak · ${outages.length} ülke kesintisi · ${fmt(kev.totalCount || 0)} KEV`;
    updatedEl.textContent = `Son: ${formatTsi(data.fetchedAt)}`;
    relEl.className = data.stale ? 'tac-badge tac-badge-warn' : 'tac-badge tac-badge-live';
    relEl.textContent = data.stale ? 'GECİKMELİ · ÖNBELLEK' : 'CANLI · KAMU API';

    if (activeTab === 'outages') {
      const kpi = `
        <div class="tac-kpi-grid">
          <div class="tac-kpi"><span>Ülke Kesinti</span><strong class="crit">${outages.length}</strong></div>
          <div class="tac-kpi"><span>Kritik Seviye</span><strong class="crit">${data.ioda?.criticalCount || 0}</strong></div>
          <div class="tac-kpi"><span>ASN / BGP</span><strong class="warn">${asnAlerts.length}</strong></div>
        </div>
      `;

      const countryCards = outages.map((o) => `
        <div class="tac-card clickable" data-outage-id="${escapeHtml(o.id)}">
          <div class="tac-card-top">
            <span class="tac-card-title">${escapeHtml(o.countryName)} (${escapeHtml(o.countryCode)})</span>
            <span class="tac-badge ${o.level === 'critical' ? 'tac-badge-crit' : 'tac-badge-warn'}">${o.level === 'critical' ? 'KRİTİK' : 'UYARI'}${o.dropPct != null ? ` -${o.dropPct}%` : ''}</span>
          </div>
          <div class="tac-card-meta">
            <span>Veri: ${escapeHtml(o.datasource)}</span>
            <span>· ${o.alertCount || 1} uyarı</span>
            <span>· ${formatTsi(o.time)}</span>
          </div>
        </div>
      `).join('');

      const asnRows = asnAlerts.slice(0, 10).map((a) => `
        <div class="tac-card">
          <div class="tac-card-top">
            <span class="tac-card-title">${escapeHtml(a.name)}</span>
            <span class="tac-badge ${a.level === 'critical' ? 'tac-badge-crit' : 'tac-badge-warn'}">${escapeHtml(a.datasource)}${a.dropPct != null ? ` -${a.dropPct}%` : ''}</span>
          </div>
          <div class="tac-card-meta">
            <span>ASN ${escapeHtml(String(a.asn))}</span>
            <span>· Değer: ${a.value} / ${a.historyValue}</span>
            <span>· ${formatTsi(a.time)}</span>
          </div>
        </div>
      `).join('');

      bodyEl.innerHTML = `
        ${kpi}
        <div class="tac-section-title">Ülke Bazlı IODA Kesintileri (Haritada Odaklan)</div>
        ${countryCards || '<div class="tac-empty">Son 24 saatte ülke bazlı IODA kesinti uyarısı yok.</div>'}
        ${asnRows ? `<div class="tac-section-title">Son BGP / ASN Kesinti Uyarıları</div>${asnRows}` : ''}
      `;

      bodyEl.querySelectorAll('[data-outage-id]').forEach((el) => {
        el.addEventListener('click', () => {
          const id = el.dataset.outageId;
          const o = outages.find((x) => x.id === id);
          if (!o) return;
          if (ctx.registry) ctx.registry.toggle('cyber-outages', true);
          if (ctx.selection) ctx.selection.select('cyber-outage', o.id, true);
          else ctx.flyTo(o.lat, o.lon, 2.2e6);
        });
      });
    } else if (activeTab === 'kev') {
      const kpi = `
        <div class="tac-kpi-grid">
          <div class="tac-kpi"><span>Toplam KEV</span><strong class="cyan">${fmt(kev.totalCount || 0)}</strong></div>
          <div class="tac-kpi"><span>Fidye Yazılımı</span><strong class="crit">${fmt(kev.ransomwareCount || 0)}</strong></div>
          <div class="tac-kpi"><span>Katalog</span><strong style="font-size:12px">${escapeHtml(kev.catalogVersion || '—')}</strong></div>
        </div>
      `;
      const cards = (kev.latest || []).map((v) => `
        <div class="tac-card">
          <div class="tac-card-top">
            <span class="tac-card-title">${escapeHtml(v.cveID)} · ${escapeHtml(v.vendor)}</span>
            <span class="tac-badge ${v.ransomware === 'Known' ? 'tac-badge-crit' : 'tac-badge-open'}">${v.ransomware === 'Known' ? 'RANSOMWARE' : escapeHtml(v.dateAdded)}</span>
          </div>
          <div class="tac-card-meta">
            <span>${escapeHtml(v.product)}</span>
            <span>· Ekleme: ${escapeHtml(v.dateAdded)}</span>
            ${v.dueDate ? `<span>· Son: ${escapeHtml(v.dueDate)}</span>` : ''}
          </div>
          <div class="tac-card-desc">${escapeHtml(v.name || v.description)}</div>
        </div>
      `).join('');

      bodyEl.innerHTML = `
        ${kpi}
        <div class="tac-section-title">CISA KEV — En Yeni İstismar Edilen Zafiyetler</div>
        ${cards || '<div class="tac-empty">CISA KEV verisi alınamadı.</div>'}
      `;
    } else if (activeTab === 'threats') {
      const kpi = `
        <div class="tac-kpi-grid">
          <div class="tac-kpi"><span>Spamhaus DROP</span><strong class="crit">${fmt(th.spamhaus?.totalCount || 0)}</strong></div>
          <div class="tac-kpi"><span>ET Ele Geçirilmiş</span><strong class="warn">${fmt(th.emergingThreats?.totalCount || 0)}</strong></div>
          <div class="tac-kpi"><span>Tor Çıkış</span><strong class="cyan">${fmt(th.tor?.totalCount || 0)}</strong></div>
        </div>
      `;

      const feodoSummary = `
        <div class="tac-card">
          <div class="tac-card-top">
            <span class="tac-card-title">Feodo Tracker Botnet C2</span>
            <span class="tac-badge tac-badge-crit">${th.feodo?.onlineCount || 0} AKTİF / ${th.feodo?.totalCount || 0} TOPLAM</span>
          </div>
          <div class="tac-card-meta">
            <span>Kaynak: Abuse.ch Feodo Tracker</span>
            <span>· Haritada konumlandırılmış: ${markers.length} düğüm</span>
          </div>
        </div>
      `;

      const markerCards = markers.slice(0, 35).map((m) => {
        const badgeCls = m.kind === 'c2' ? 'tac-badge-crit' : m.kind === 'tor' ? 'tac-badge-violet' : 'tac-badge-warn';
        const kindTxt = m.kind === 'c2' ? (m.malware || 'C2') : m.kind === 'tor' ? 'TOR EXIT' : 'ET IP';
        return `
          <div class="tac-card clickable" data-marker-id="${escapeHtml(m.id)}">
            <div class="tac-card-top">
              <span class="tac-card-title">${escapeHtml(m.ip)}${m.port ? ':' + m.port : ''}</span>
              <span class="tac-badge ${badgeCls}">${escapeHtml(kindTxt)}</span>
            </div>
            <div class="tac-card-meta">
              <span>${escapeHtml([m.city, m.country].filter(Boolean).join(', ') || m.countryCode || '—')}</span>
              ${m.asn ? `<span>· ${escapeHtml(m.asn)}</span>` : ''}
            </div>
          </div>
        `;
      }).join('');

      const abuseExtra = [];
      if (th.urlhaus?.items?.length) {
        abuseExtra.push(`<div class="tac-section-title">URLhaus Canlı Zararlı URL’ler (${fmt(th.urlhaus.count)})</div>` +
          th.urlhaus.items.slice(0, 6).map((u) => `<div class="tac-card"><div class="tac-card-top"><span class="tac-card-title">${escapeHtml(u.host || u.url)}</span><span class="tac-badge tac-badge-crit">${escapeHtml(u.threat)}</span></div><div class="tac-card-meta"><span>${escapeHtml(u.status)}</span>${u.dateAdded ? `<span>· ${escapeHtml(u.dateAdded)}</span>` : ''}</div></div>`).join(''));
      }
      if (th.threatfox?.items?.length) {
        abuseExtra.push(`<div class="tac-section-title">ThreatFox Canlı IOC’ler (${fmt(th.threatfox.count)})</div>` +
          th.threatfox.items.slice(0, 6).map((x) => `<div class="tac-card"><div class="tac-card-top"><span class="tac-card-title">${escapeHtml(x.ioc)}</span><span class="tac-badge tac-badge-warn">${escapeHtml(x.malware)}</span></div><div class="tac-card-meta"><span>${escapeHtml(x.iocType || '')}</span>${x.confidence != null ? `<span>· Güven %${x.confidence}</span>` : ''}</div></div>`).join(''));
      }
      bodyEl.innerHTML = `
        ${kpi}
        ${feodoSummary}
        ${abuseExtra.join('')}
        <div class="tac-section-title">Konumlandırılmış Canlı Tehdit & Tor Düğümleri (Tıkla → Odaklan)</div>
        ${markerCards || '<div class="tac-empty">Haritalanmış tehdit düğümü bulunamadı.</div>'}
      `;

      bodyEl.querySelectorAll('[data-marker-id]').forEach((el) => {
        el.addEventListener('click', () => {
          const id = el.dataset.markerId;
          const m = markers.find((x) => x.id === id);
          if (!m) return;
          if (ctx.registry) ctx.registry.toggle('cyber-threats', true);
          if (ctx.selection) ctx.selection.select('cyber-threat', m.id, true);
          else ctx.flyTo(m.lat, m.lon, 6e5);
        });
      });
    } else if (activeTab === "recon") {
      let reconHtml = "";
      if (reconState?.loading) {
        reconHtml = `<div class="tac-lookup-box">Canlı OSINT keşfi yürütülüyor (DNS · TLS · HTTP · RDAP · BGP): <b>${escapeHtml(reconQuery)}</b>…</div>`;
      } else if (reconState?.error) {
        reconHtml = `<div class="tac-lookup-box err">${escapeHtml(reconState.error)}</div>`;
      } else if (reconState?.data) {
        const r = reconState.data;
        const geoTxt = r.geo ? [r.geo.city, r.geo.country || r.geo.countryCode].filter(Boolean).join(", ") : "Konum yok";
        const dnsRows = Object.entries(r.dns || {})
          .filter(([, arr]) => Array.isArray(arr) && arr.length)
          .map(([k, arr]) => `<div class="tac-recon-row"><span class="tac-recon-key">${escapeHtml(k)}</span><div class="tac-recon-vals">${arr.map((v) => `<code>${escapeHtml(v)}</code>`).join("")}</div></div>`)
          .join("");
        const tlsCard = r.tls
          ? `<div class="tac-card">
              <div class="tac-card-top"><span class="tac-card-title">SSL / TLS Sertifikası</span><span class="tac-badge ${(r.tls.daysLeft ?? 99) < 20 ? "tac-badge-crit" : "tac-badge-live"}">${escapeHtml(r.tls.protocol || "TLS")} · ${r.tls.daysLeft != null ? r.tls.daysLeft + " gün" : "Aktif"}</span></div>
              <div class="tac-card-meta"><span>İhraççı: <b>${escapeHtml(r.tls.issuer)}</b></span><span>CN: <code>${escapeHtml(r.tls.subject)}</code></span></div>
              ${r.tls.sans?.length ? `<div class="tac-prefix-row">${r.tls.sans.slice(0, 8).map((s) => `<code>${escapeHtml(s)}</code>`).join("")}</div>` : ""}
            </div>`
          : "";
        const httpCard = r.http
          ? `<div class="tac-card">
              <div class="tac-card-top"><span class="tac-card-title">HTTP Güvenlik Başlıkları</span><span class="tac-badge ${r.http.score >= 80 ? "tac-badge-live" : r.http.score >= 60 ? "tac-badge-warn" : "tac-badge-crit"}">HTTP ${r.http.status} · NOT ${escapeHtml(r.http.grade)}</span></div>
              <div class="tac-card-meta"><span>Sunucu: <b>${escapeHtml(r.http.server)}</b></span></div>
              <div class="tac-prefix-row">
                <code class="${r.http.checks.hsts ? "tac-ok" : "tac-miss"}">HSTS ${r.http.checks.hsts ? "✓" : "✗"}</code>
                <code class="${r.http.checks.csp ? "tac-ok" : "tac-miss"}">CSP ${r.http.checks.csp ? "✓" : "✗"}</code>
                <code class="${r.http.checks.xFrame ? "tac-ok" : "tac-miss"}">X-Frame ${r.http.checks.xFrame ? "✓" : "✗"}</code>
                <code class="${r.http.checks.xContentType ? "tac-ok" : "tac-miss"}">NoSniff ${r.http.checks.xContentType ? "✓" : "✗"}</code>
                <code class="${r.http.checks.referrer ? "tac-ok" : "tac-miss"}">Referrer ${r.http.checks.referrer ? "✓" : "✗"}</code>
              </div>
            </div>`
          : "";
        const rdapCard = r.rdap
          ? `<div class="tac-card">
              <div class="tac-card-top"><span class="tac-card-title">WHOIS / RDAP Kaydı</span><span class="tac-badge tac-badge-open">${escapeHtml(r.rdap.country || "RDAP")}</span></div>
              <div class="tac-card-meta"><span>Kayıt: <b>${escapeHtml(r.rdap.registrar || r.rdap.handle || "—")}</b></span>${r.rdap.created ? `<span>Açılış: ${escapeHtml(String(r.rdap.created).slice(0, 10))}</span>` : ""}${r.rdap.expires ? `<span>Bitiş: ${escapeHtml(String(r.rdap.expires).slice(0, 10))}</span>` : ""}</div>
            </div>`
          : "";

        reconHtml = `
          <div class="tac-lookup-box ok">
            <div class="tac-lookup-head">
              <span><b>${escapeHtml(r.target)}</b> ${r.primaryIp ? `· <code>${escapeHtml(r.primaryIp)}</code>` : ""}</span>
              <span class="tac-badge tac-badge-live">${r.latencyMs || 0} ms</span>
            </div>
            <div class="tac-lookup-meta">
              ASN: <b>${escapeHtml(r.bgp?.primaryAsn || "—")}</b> · ${escapeHtml(r.bgp?.holder || r.geo?.isp || "—")}<br/>
              Konum: ${escapeHtml(geoTxt)} ${r.geo ? '<button type="button" class="tac-mini-btn" id="tac-recon-fly">⌖ 3D Odaklan</button>' : ""}
            </div>
          </div>
          ${tlsCard}
          ${httpCard}
          ${dnsRows ? `<div class="tac-card"><div class="tac-card-top"><span class="tac-card-title">DNS Kayıtları (Cloudflare DoH)</span><span class="tac-badge tac-badge-live">CANLI</span></div>${dnsRows}</div>` : ""}
          ${rdapCard}
        `;
      }

      bodyEl.innerHTML = `
        <div class="tac-section-title">Canlı Siber OSINT Keşif Araç Kutusu</div>
        <form class="tac-bgp-form" id="tac-recon-form">
          <input type="text" id="tac-recon-input" value="${escapeHtml(reconQuery)}" placeholder="turkiye.gov.tr, cloudflare.com veya 1.1.1.1…" autocomplete="off" spellcheck="false" />
          <button type="submit" class="tac-mini-btn primary">Tara</button>
        </form>
        <div class="tac-quick-chips">
          <button type="button" class="tac-chip" data-rq="turkiye.gov.tr">turkiye.gov.tr</button>
          <button type="button" class="tac-chip" data-rq="cloudflare.com">cloudflare.com</button>
          <button type="button" class="tac-chip" data-rq="github.com">github.com</button>
          <button type="button" class="tac-chip" data-rq="1.1.1.1">1.1.1.1</button>
        </div>
        ${reconHtml || '<div class="tac-empty">Herhangi bir alan adı veya genel IPv4 girin: DNS (DoH), canlı SSL/TLS sertifika analizi, HTTP güvenlik başlıkları, RDAP/WHOIS ve 3D konum/BGP anında sorgulanır.</div>'}
      `;

      const runRecon = async (val) => {
        const q = String(val || "").trim();
        if (!q) return;
        reconQuery = q;
        reconState = { loading: true, data: null, error: null };
        render();
        try {
          const res = await fetch(`/api/cyber?recon=${encodeURIComponent(q)}`);
          const json = await res.json();
          reconState = res.ok && json.ok
            ? { loading: false, data: json, error: null }
            : { loading: false, data: null, error: json.error || `HTTP ${res.status}` };
        } catch (err) {
          reconState = { loading: false, data: null, error: err?.message || "Ağ hatası" };
        }
        render();
      };

      const form = bodyEl.querySelector("#tac-recon-form");
      const inp = bodyEl.querySelector("#tac-recon-input");
      form?.addEventListener("submit", (e) => { e.preventDefault(); runRecon(inp?.value); });
      bodyEl.querySelectorAll("[data-rq]").forEach((ch) => {
        ch.addEventListener("click", () => runRecon(ch.dataset.rq));
      });
      bodyEl.querySelector("#tac-recon-fly")?.addEventListener("click", () => {
        const g = reconState?.data?.geo;
        if (g && g.lat != null) ctx.flyTo(g.lat, g.lon, 65_000);
      });
    } else if (activeTab === 'bgp') {
      const tr = data.ripestat?.latest;
      const trCard = tr ? `
        <div class="tac-kpi-grid">
          <div class="tac-kpi"><span class="tac-kpi-val">${fmt(tr.asnsRouted || 0)}</span><span class="tac-kpi-lbl">TR Aktif ASN</span></div>
          <div class="tac-kpi"><span class="tac-kpi-val">${fmt(tr.v4Prefixes || 0)}</span><span class="tac-kpi-lbl">TR IPv4 Önek</span></div>
          <div class="tac-kpi"><span class="tac-kpi-val">${fmt(tr.v6Prefixes || 0)}</span><span class="tac-kpi-lbl">TR IPv6 Önek</span></div>
        </div>
      ` : '<div class="tac-card"><div class="tac-card-desc">RIPEstat TR yönlendirme özeti şu an alınamadı.</div></div>';

      let resultHtml = '';
      if (bgpState?.loading) {
        resultHtml = `<div class="tac-lookup-box">RIPEstat canlı sorgulanıyor: <b>${escapeHtml(bgpQuery)}</b>…</div>`;
      } else if (bgpState?.error) {
        resultHtml = `<div class="tac-lookup-box err">${escapeHtml(bgpState.error)}</div>`;
      } else if (bgpState?.data) {
        const r = bgpState.data;
        if (r.kind === 'ip') {
          const geoTxt = r.geo ? [r.geo.city, r.geo.country || r.geo.countryCode].filter(Boolean).join(', ') : 'Konum yok';
          resultHtml = `
            <div class="tac-lookup-box ok">
              <div class="tac-lookup-head"><span><b>${escapeHtml(r.query)}</b> · ${escapeHtml(r.primaryAsn || 'ASN yok')}</span><span class="tac-badge tac-badge-live">RIPEstat CANLI</span></div>
              <div class="tac-lookup-meta">Önek: <code>${escapeHtml(r.prefix || '—')}</code> · Kurum: ${escapeHtml(r.holder || r.geo?.isp || '—')}<br/>Konum: ${escapeHtml(geoTxt)} ${r.geo ? '<button type="button" class="tac-mini-btn" id="tac-bgp-fly">⌖ Odaklan</button>' : ''}</div>
            </div>`;
        } else if (r.kind === 'asn') {
          const prefs = (r.samplePrefixes || []).slice(0, 8).map((p) => `<code>${escapeHtml(p)}</code>`).join(' ');
          resultHtml = `
            <div class="tac-lookup-box ok">
              <div class="tac-lookup-head"><span><b>${escapeHtml(r.asn)}</b> · ${escapeHtml(r.holder)}</span><span class="tac-badge tac-badge-live">RIPEstat CANLI</span></div>
              <div class="tac-lookup-meta">Durum: <b>${r.announced ? 'Anons Ediliyor' : 'Pasif'}</b> · IPv4: <b>${fmt(r.v4PrefixCount || 0)}</b> · IPv6: <b>${fmt(r.v6PrefixCount || 0)}</b>${prefs ? `<div class="tac-prefix-row">${prefs}</div>` : ''}</div>
            </div>`;
        } else if (r.kind === 'country') {
          resultHtml = `
            <div class="tac-lookup-box ok">
              <div class="tac-lookup-head"><span><b>${escapeHtml(r.countryName)} (${escapeHtml(r.query)})</b></span><span class="tac-badge tac-badge-live">RIPEstat CANLI</span></div>
              <div class="tac-lookup-meta">ASN: <b>${fmt(r.asnsRouted || 0)}</b> · IPv4: <b>${fmt(r.v4Prefixes || 0)}</b> · IPv6: <b>${fmt(r.v6Prefixes || 0)}</b> ${r.geo ? '<button type="button" class="tac-mini-btn" id="tac-bgp-fly">⌖ Odaklan</button>' : ''}</div>
            </div>`;
        }
      }

      bodyEl.innerHTML = `
        <div class="tac-section-title">Türkiye BGP Yönlendirme Sağlığı (RIPEstat)</div>
        ${trCard}
        <div class="tac-section-title">Canlı IP / ASN / Ülke BGP Sorgula</div>
        <form class="tac-bgp-form" id="tac-bgp-form">
          <input type="text" id="tac-bgp-input" value="${escapeHtml(bgpQuery)}" placeholder="AS9121, 1.1.1.1 veya TR…" autocomplete="off" spellcheck="false" />
          <button type="submit" class="tac-mini-btn primary">Sorgula</button>
        </form>
        <div class="tac-quick-chips">
          <button type="button" class="tac-chip" data-q="AS9121">AS9121 (TTNet)</button>
          <button type="button" class="tac-chip" data-q="AS34984">AS34984 (Superonline)</button>
          <button type="button" class="tac-chip" data-q="AS13335">AS13335 (Cloudflare)</button>
          <button type="button" class="tac-chip" data-q="1.1.1.1">1.1.1.1</button>
        </div>
        ${resultHtml}
      `;

      const runBgp = async (val) => {
        const q = String(val || '').trim();
        if (!q) return;
        bgpQuery = q;
        bgpState = { loading: true, data: null, error: null };
        render();
        try {
          const res = await fetch(`/api/cyber?lookup=${encodeURIComponent(q)}`);
          const json = await res.json();
          bgpState = res.ok && json.ok
            ? { loading: false, data: json, error: null }
            : { loading: false, data: null, error: json.error || `HTTP ${res.status}` };
        } catch (err) {
          bgpState = { loading: false, data: null, error: err?.message || 'Ağ hatası' };
        }
        render();
      };

      const form = bodyEl.querySelector('#tac-bgp-form');
      const inp = bodyEl.querySelector('#tac-bgp-input');
      form?.addEventListener('submit', (e) => { e.preventDefault(); runBgp(inp?.value); });
      bodyEl.querySelectorAll('.tac-chip').forEach((ch) => {
        ch.addEventListener('click', () => runBgp(ch.dataset.q));
      });
      bodyEl.querySelector('#tac-bgp-fly')?.addEventListener('click', () => {
        const g = bgpState?.data?.geo;
        if (g && g.lat != null) ctx.flyTo(g.lat, g.lon, bgpState.data.kind === 'country' ? 1_800_000 : 120_000);
      });
    } else {
      const rows = Object.entries(sources).map(([, s]) => {
        const badge = s.ok
          ? '<span class="tac-badge tac-badge-live">CANLI · KAMU API</span>'
          : s.mode === 'optional-no-key'
            ? '<span class="tac-badge tac-badge-open">İSTEĞE BAĞLI</span>'
            : '<span class="tac-badge tac-badge-crit">HATA</span>';
        const detail = s.ok
          ? `${fmt(s.count || 0)} kayıt · ${s.latencyMs || 0} ms`
          : escapeHtml(s.error || 'Anahtar tanımlı değil');
        return `
          <div class="tac-source-row">
            <div>
              <div style="font-weight:700;color:var(--tac-text)">${escapeHtml(s.label || '')}</div>
              <div style="font-size:10px;color:var(--tac-muted)">${detail}</div>
            </div>
            ${badge}
          </div>
        `;
      }).join('');

      bodyEl.innerHTML = `
        <div class="tac-section-title">Kaynak Güvenilirlik Doğrulaması</div>
        ${rows}
        <div class="tac-card">
          <div class="tac-card-desc">Tüm veriler doğrudan doğrulanmış kamu OSINT uç noktalarından alınır. Sahte siber saldırı animasyonu veya sentetik veri kullanılmaz.</div>
        </div>
      `;
    }
  }

  drawer.querySelectorAll('.tac-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab;
      drawer.querySelectorAll('.tac-tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === activeTab));
      render();
    });
  });

  drawer.querySelector('#tac-cyber-close').addEventListener('click', () => setOpen(false));
  drawer.querySelector('#tac-cyber-refresh').addEventListener('click', () => {
    subEl.textContent = 'Canlı veriler yenileniyor…';
    store.refresh(true);
  });

  function setOpen(next) {
    open = !!next;
    drawer.hidden = !open;
    if (open) render();
    opts.onToggle?.(open);
  }

  store.subscribe(() => {
    if (open) render();
  });

  return {
    isOpen: () => open,
    setOpen,
    toggle: () => setOpen(!open),
    render,
  };
}
