// AeroSat Layer 3: Space Weather (NOAA SWPC) & Upcoming Rocket Launches (Launch Library 2)
// Data source: /api/space (with direct NOAA SWPC + LL2 fallback in static mode)

function makeLaunchIcon(colorCss) {
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 48;
  const g = c.getContext('2d');
  g.translate(24, 24);

  // Outer pad target ring
  g.strokeStyle = colorCss;
  g.lineWidth = 2;
  g.beginPath();
  g.arc(0, 0, 18, 0, Math.PI * 2);
  g.stroke();

  g.fillStyle = 'rgba(10, 16, 28, 0.85)';
  g.beginPath();
  g.arc(0, 0, 16, 0, Math.PI * 2);
  g.fill();

  // Rocket silhouette
  g.fillStyle = colorCss;
  g.beginPath();
  g.moveTo(0, -12);
  g.quadraticCurveTo(5.5, -5, 4.5, 5);
  g.lineTo(8.5, 9.5);
  g.lineTo(4.2, 8.2);
  g.lineTo(2.4, 11);
  g.lineTo(-2.4, 11);
  g.lineTo(-4.2, 8.2);
  g.lineTo(-8.5, 9.5);
  g.lineTo(-4.5, 5);
  g.quadraticCurveTo(-5.5, -5, 0, -12);
  g.closePath();
  g.fill();

  // Porthole window
  g.fillStyle = '#08101c';
  g.beginPath();
  g.arc(0, -2, 2.2, 0, Math.PI * 2);
  g.fill();

  return c.toDataURL();
}

function statusColor(abbrev) {
  const s = String(abbrev || '').toUpperCase();
  if (s === 'GO' || s === 'IN FLIGHT') return '#5dff9b';
  if (s === 'TBC') return '#ffb340';
  if (s === 'HOLD' || s === 'FAILURE') return '#ff4d5e';
  return '#c38bff';
}

function formatCountdown(isoStr) {
  if (!isoStr) return '—';
  const t = Date.parse(isoStr);
  if (!Number.isFinite(t)) return '—';
  const diffSec = Math.round((t - Date.now()) / 1000);
  const sign = diffSec >= 0 ? 'T-' : 'T+';
  let abs = Math.abs(diffSec);
  const d = Math.floor(abs / 86400);
  abs %= 86400;
  const h = Math.floor(abs / 3600);
  abs %= 3600;
  const m = Math.floor(abs / 60);
  if (d > 0) return `${sign}${d}g ${h}s ${m}d`;
  return `${sign}${h}s ${m}d`;
}

function formatNetIstanbul(isoStr) {
  if (!isoStr) return '—';
  try {
    const d = new Date(isoStr);
    const tr = new Intl.DateTimeFormat('tr-TR', {
      timeZone: 'Europe/Istanbul',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
    return `${tr} TSİ`;
  } catch {
    return isoStr;
  }
}

function kpColor(kp) {
  if (!Number.isFinite(kp)) return '#9bb6c3';
  if (kp >= 5) return '#ff4d5e';
  if (kp >= 4) return '#ffb340';
  return '#5dff9b';
}

export function registerSpaceWeatherLaunches(ctx, registry) {
  const { Cesium, scene, fmt, timeStr, escapeHtml, RELIABILITY } = ctx;
  const LAYER_ID = 'aerosat-space';
  const PICK_KIND = 'aerosat-launch';

  const icons = {
    '#5dff9b': makeLaunchIcon('#5dff9b'),
    '#ffb340': makeLaunchIcon('#ffb340'),
    '#ff4d5e': makeLaunchIcon('#ff4d5e'),
    '#c38bff': makeLaunchIcon('#c38bff'),
  };

  const billboards = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
  const labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));

  const launchMap = new Map(); // id -> { item, bb, lbl, color }
  let latestWeather = null;
  let layerEnabled = false;

  function renderWeatherSummary() {
    const el = document.getElementById('aerosat-swpc-box');
    if (!el) return;
    const sw = latestWeather;
    if (!sw) {
      el.innerHTML = '<span>NOAA SWPC verisi yükleniyor…</span>';
      return;
    }
    const kpVal = Number.isFinite(sw.kp) ? sw.kp.toFixed(2) : '—';
    const col = kpColor(sw.kp);
    const g = sw.scales?.G?.scale ?? 0;
    const s = sw.scales?.S?.scale ?? 0;
    const r = sw.scales?.R?.scale ?? 0;
    const xray = sw.xray?.flareClass || '—';
    const topAlert = sw.alerts?.[0]?.headline || '';

    el.innerHTML = `
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:10px;line-height:1.45">
        <span>Kp: <strong style="color:${col}">${escapeHtml(kpVal)} (${escapeHtml(sw.gLevel || 'G0')})</strong></span>
        <span>G${g} · S${s} · R${r}</span>
        <span>GOES: <strong>${escapeHtml(xray)}</strong></span>
      </div>
      ${topAlert ? `<div style="font-size:9.5px;opacity:.85;margin-top:3px;word-break:break-word">⚠ ${escapeHtml(topAlert.slice(0, 110))}</div>` : ''}
    `;
  }

  async function fetchSpaceData() {
    if (!ctx.STATIC) {
      const res = await ctx.fetchJSON('/api/space?kind=all', {
        timeoutMs: 18000,
        retries: 1,
        source: 'aerosat-space',
      });
      if (res.ok && res.data?.ok) {
        return {
          spaceWeather: res.data.spaceWeather || null,
          launches: res.data.launches?.items || [],
          launchSource: res.data.launches?.source || 'Launch Library 2',
        };
      }
    }

    // Direct fallback (static GitHub Pages build)
    const [kpRes, llRes] = await Promise.allSettled([
      ctx.fetchJSON('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json', { timeoutMs: 10000 }),
      ctx.fetchJSON('https://lldev.thespacedevs.com/2.3.0/launches/upcoming/?limit=15', { timeoutMs: 12000 }),
    ]);

    let spaceWeather = null;
    if (kpRes.status === 'fulfilled' && kpRes.value.ok && Array.isArray(kpRes.value.data)) {
      const last = kpRes.value.data[kpRes.value.data.length - 1];
      const kp = Array.isArray(last) ? parseFloat(last[1]) : parseFloat(last?.Kp);
      if (Number.isFinite(kp)) {
        spaceWeather = {
          source: 'NOAA SWPC',
          kp,
          gLevel: kp >= 5 ? `G${Math.min(5, Math.floor(kp - 4))}` : 'G0',
          scales: null,
          xray: null,
          alerts: [],
        };
      }
    }

    const launches = [];
    if (llRes.status === 'fulfilled' && llRes.value.ok && Array.isArray(llRes.value.data?.results)) {
      for (const l of llRes.value.data.results) {
        const lat = parseFloat(l.pad?.latitude);
        const lon = parseFloat(l.pad?.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        launches.push({
          id: String(l.id),
          name: l.name || 'Unnamed Launch',
          net: l.net || null,
          status: { abbrev: l.status?.abbrev || 'TBD', name: l.status?.name || 'Unknown' },
          provider: l.launch_service_provider?.name || '—',
          rocket: l.rocket?.configuration?.full_name || l.rocket?.configuration?.name || '—',
          mission: {
            name: l.mission?.name || l.name || '—',
            type: l.mission?.type || '—',
            orbit: l.mission?.orbit?.abbrev || '—',
            description: l.mission?.description ? String(l.mission.description).slice(0, 320) : '',
          },
          pad: {
            name: l.pad?.name || '—',
            lat,
            lon,
            location: l.pad?.location?.name || '—',
            country: l.pad?.country?.alpha_2_code || '',
          },
          url: l.slug ? `https://thespacedevs.com/launch/${l.slug}` : 'https://thespacedevs.com/',
        });
      }
    }

    if (!spaceWeather && !launches.length) {
      throw new Error('NOAA SWPC / Launch Library 2 verisi alınamadı');
    }
    return { spaceWeather, launches, launchSource: 'Launch Library 2 (doğrudan)' };
  }

  function setVisible(show) {
    for (const rec of launchMap.values()) {
      rec.bb.show = show;
      rec.lbl.show = show;
    }
    ctx.requestRender();
  }

  async function refresh() {
    if (!layerEnabled) return;
    const { spaceWeather, launches, launchSource } = await fetchSpaceData();
    latestWeather = spaceWeather;
    renderWeatherSummary();

    billboards.removeAll();
    labels.removeAll();
    launchMap.clear();

    // Slightly fan out launches sharing the exact same pad coordinates so every launch is selectable
    const padCounts = new Map();
    for (const item of launches) {
      const padKey = `${item.pad.lat.toFixed(3)},${item.pad.lon.toFixed(3)}`;
      const idx = padCounts.get(padKey) || 0;
      padCounts.set(padKey, idx + 1);
      const angle = idx * 1.15;
      const offsetDeg = idx === 0 ? 0 : 0.14 * Math.ceil(idx / 2);
      const lat = item.pad.lat + Math.sin(angle) * offsetDeg;
      const lon = item.pad.lon + Math.cos(angle) * offsetDeg;
      const pos = Cesium.Cartesian3.fromDegrees(lon, lat, 400);

      const col = statusColor(item.status?.abbrev);
      const bb = billboards.add({
        position: pos,
        image: icons[col] || icons['#c38bff'],
        scale: 0.68,
        scaleByDistance: new Cesium.NearFarScalar(2e5, 1.1, 3.5e7, 0.55),
        id: { kind: PICK_KIND, key: item.id },
        show: layerEnabled,
      });

      const shortRocket = (item.rocket || item.name).split('|')[0].trim().slice(0, 18);
      const lbl = labels.add({
        position: pos,
        text: `🚀 ${shortRocket} · ${formatCountdown(item.net)}`,
        font: 'bold 10.5px ui-monospace, monospace',
        fillColor: Cesium.Color.fromCssColorString(col),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(14, -6),
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 2.2e7),
        id: { kind: PICK_KIND, key: item.id },
        show: layerEnabled,
      });

      launchMap.set(item.id, { item, bb, lbl, color: col });
    }

    registry.setCount(LAYER_ID, launchMap.size);
    const kpStr = Number.isFinite(spaceWeather?.kp) ? `Kp ${spaceWeather.kp.toFixed(1)}` : 'Kp —';
    registry.setStatus(
      LAYER_ID,
      'ok',
      `UZAY HAVASI & FIRLATMA · ${kpStr} · ${fmt(launchMap.size)} fırlatma (${launchSource}) · ${timeStr(new Date())}`,
      { reliabilityLabel: RELIABILITY.LIVE }
    );
    ctx.requestRender();
  }

  registry.registerLayer({
    id: LAYER_ID,
    name: 'Uzay Havası & Fırlatmalar',
    category: 'space',
    icon: '🚀',
    color: '#c38bff',
    sourceBadge: 'NOAA SWPC · LL2',
    reliabilityLabel: RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 5 * 60 * 1000, // 5 min
    subHtml: `<div id="aerosat-swpc-box"><span>Katmanı açarak canlı NOAA SWPC Kp/fırtına ve yaklaşan fırlatmaları yükleyin.</span></div>`,
    async enable() {
      layerEnabled = true;
      setVisible(true);
      await refresh();
    },
    disable() {
      layerEnabled = false;
      setVisible(false);
      if (ctx.selection?.getSelected()?.kind === PICK_KIND) ctx.selection.deselect();
    },
    refresh,
    getPosition(key) {
      return launchMap.get(key)?.bb?.position || null;
    },
    highlight(key) {
      const rec = launchMap.get(key);
      if (rec) rec.bb.scale = 0.95;
    },
    unhighlight(key) {
      const rec = launchMap.get(key);
      if (rec) rec.bb.scale = 0.68;
    },
    pick(kind, key) {
      if (kind !== PICK_KIND) return null;
      const rec = launchMap.get(key);
      if (!rec) return null;
      const l = rec.item;
      const sw = latestWeather;
      const swText = sw && Number.isFinite(sw.kp)
        ? `Kp ${sw.kp.toFixed(2)} (${sw.gLevel || 'G0'}) · G${sw.scales?.G?.scale ?? 0}/S${sw.scales?.S?.scale ?? 0}/R${sw.scales?.R?.scale ?? 0}${sw.xray?.flareClass ? ' · GOES ' + sw.xray.flareClass : ''}`
        : '—';

      return {
        kind: '🚀 ROKET FIRLATMASI · LAUNCH',
        title: l.name,
        sourceBadge: 'Launch Library 2 · NOAA SWPC',
        reliabilityLabel: RELIABILITY.LIVE,
        position: rec.bb.position,
        trackable: false,
        range: 6e5,
        rows: [
          ['Geri Sayım', `<strong style="color:${rec.color}">${escapeHtml(formatCountdown(l.net))}</strong>`],
          ['Planlanan (NET)', escapeHtml(formatNetIstanbul(l.net))],
          ['Durum', `<strong style="color:${rec.color}">${escapeHtml(l.status?.abbrev || '—')}</strong> · ${escapeHtml(l.status?.name || '')}`],
          ['Roket', escapeHtml(l.rocket)],
          ['Ajans / Sağlayıcı', escapeHtml(l.provider)],
          ['Görev / Yörünge', escapeHtml(`${l.mission?.name || '—'} (${l.mission?.orbit || '—'})`)],
          ['Fırlatma Rampası', escapeHtml(l.pad?.name || '—')],
          ['Konum', escapeHtml(`${l.pad?.location || '—'}${l.pad?.country ? ' (' + l.pad.country + ')' : ''}`)],
          ['Koordinat', `${l.pad.lat.toFixed(4)}, ${l.pad.lon.toFixed(4)}`],
          ['NOAA Uzay Havası', escapeHtml(swText)],
          ['Detay', `<a target="_blank" rel="noopener" href="${escapeHtml(l.url)}">Launch Library 2 ↗</a> · <a target="_blank" rel="noopener" href="https://www.swpc.noaa.gov/">NOAA SWPC ↗</a>`],
        ],
        html: l.mission?.description
          ? `<p style="font-size:11px;line-height:1.45;color:var(--dim);margin:8px 0 0">${escapeHtml(l.mission.description)}</p>`
          : '',
      };
    },
    search(q) {
      if (!layerEnabled || !launchMap.size) return [];
      const out = [];
      for (const { item } of launchMap.values()) {
        const hay = `${item.name} ${item.rocket} ${item.provider} ${item.pad?.name} ${item.pad?.location}`.toLowerCase();
        if (hay.includes(q)) {
          out.push({
            label: item.name,
            hint: `🚀 ${formatCountdown(item.net)} · ${item.pad?.location || ''}`,
            go: () => ctx.selection?.select(PICK_KIND, item.id, true),
          });
          if (out.length >= 6) break;
        }
      }
      return out;
    },
  });
}
