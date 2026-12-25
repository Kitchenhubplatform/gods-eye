// GeoWatch · Afet & Çevre layers
//  1) gw-quakes : Türkiye & Küresel Birleşik Deprem (AFAD + Kandilli + EMSC, tekilleştirilmiş)
//  2) gw-gdacs  : GDACS Küresel Afet Uyarıları (deprem, sel, siklon, volkan, kuraklık, orman yangını)
//  3) gw-firms  : NASA FIRMS canlı orman yangını / termal sıcak noktalar (VIIRS 375m 24h, MODIS yedek)
//  4) gw-faults : Türkiye & bölgesel aktif fay hatları (GEM Global Active Faults, statik doğrulanmış GeoJSON)
//  5) gw-tsunami: NOAA NTWC/PTWC tsunami bültenleri + aktif volkanlar (Smithsonian GVP haftalık + USGS)
//  6) gw-airquality: Open-Meteo canlı hava kalitesi (Avrupa AQI, PM2.5/PM10, toz, NO₂, O₃)
// Data comes from /api/disasters (Vercel / vite local API). On the static GitHub Pages build (no /api) or if the
// proxy fails, the same pipeline module fetches CORS-enabled upstreams directly (AFAD via its CORS mirror).
import {
  buildQuakes, buildGdacs, buildFirms, buildTsunamiVolcano, buildAirQuality, GDACS_TYPES, toTurkeyTime,
} from './pipeline.js';
import { registerWeather4d } from './weather4d.js';

const SRC_LABEL = { AFAD: 'AFAD', KANDILLI: 'Kandilli', EMSC: 'EMSC' };
const ALERT_COLOR = { Red: '#ff2a45', Orange: '#ff9a1f', Green: '#3ddc84' };
const ALERT_TR = { Red: 'Kırmızı', Orange: 'Turuncu', Green: 'Yeşil' };
const HAZARD_GLYPH = { EQ: '◉', TC: '🌀', FL: '🌊', VO: '🌋', DR: '☀', WF: '🔥', TS: '🌊' };

export function register(ctx, registry) {
  if (!ctx || !registry) return;
  const { Cesium, scene } = ctx;
  const esc = ctx.escapeHtml || ((s) => String(s));
  const fmt = ctx.fmt || ((n) => String(n));
  const REL = ctx.RELIABILITY || { LIVE: 'CANLI', DELAYED: 'GECİKMİŞ', STALE: 'ESKİ', OPEN_DATA: 'AÇIK VERİ' };
  const link = (url, text) => url ? `<a target="_blank" rel="noopener" href="${esc(url)}">${esc(text)} ↗</a>` : '—';
  const pos = (lat, lon, h = 0) => Cesium.Cartesian3.fromDegrees(lon, lat, h);
  const css = (c, a = 1) => Cesium.Color.fromCssColorString(c).withAlpha(a);

  // ───────── data access with fallback ─────────
  async function getData(type, direct, extra = '') {
    const path = ctx.api ? ctx.api(`disasters?type=${type}${extra}`) : null;
    if (path) {
      try {
        const r = await ctx.fetchWithRetry(path, { timeoutMs: 30000, retries: 0, parse: 'json', source: `geowatch-${type}` });
        if (r?.data && !r.data.error) return { data: r.data, via: 'proxy' };
      } catch (e) { /* fall through to direct */ }
    }
    return { data: await direct(), via: ctx.STATIC ? 'doğrudan' : 'doğrudan (proxy hatası)' };
  }

  function sourceHealth(sources) {
    if (!sources) return '';
    return Object.entries(sources).map(([k, v]) => `${k.toUpperCase()} ${v.ok ? fmt(v.count) : '✗'}`).join(' · ');
  }
  function healthReliability(sources, base = REL.LIVE) {
    const vals = Object.values(sources || {});
    if (!vals.length) return base;
    return vals.every((v) => v.ok) ? base : (vals.some((v) => v.ok) ? REL.DELAYED : REL.STALE);
  }

  // ═════════════════════════ 1) Unified earthquakes ═════════════════════════
  const quakeState = { points: null, halo: null, recs: new Map(), enabled: false, entry: null, last: null };

  function magColor(m, ageH) {
    const c = m >= 6 ? '#ff1744' : m >= 5 ? '#ff2a45' : m >= 4 ? '#ff6a3d' : m >= 3 ? '#ffa040' : m >= 2 ? '#ffd166' : '#ffe9a8';
    return css(c, Math.max(0.35, 0.95 - ageH / 72));
  }
  const magSize = (m) => Math.min(34, 4 + Math.max(0, m) ** 2 * 1.1);

  function quakeInfo(key) {
    const r = quakeState.recs.get(key); if (!r) return null;
    const e = r.e;
    const reports = (e.reports || []).map((x) => `${esc(SRC_LABEL[x.src] || x.src)} M${x.mag ?? '—'}${x.depth != null ? ' · ' + fmt(x.depth, 1) + ' km' : ''}`).join('<br>');
    return {
      kind: 'DEPREM · BİRLEŞİK',
      title: `M${e.mag != null ? Number(e.mag).toFixed(1) : '—'} · ${e.place || ''}`,
      sourceBadge: (e.sources || [e.source]).map((s) => SRC_LABEL[s] || s).join(' + '),
      reliabilityLabel: e.reliability || REL.LIVE,
      trackable: false,
      range: e.turkey ? 4e5 : 9e5,
      position: r.pt.position,
      rows: [
        ['Büyüklük', `${e.mag != null ? Number(e.mag).toFixed(1) : '—'} ${e.magType ? String(e.magType).toLowerCase() : ''}`],
        ['Derinlik', e.depth != null ? `${fmt(e.depth, 1)} km` : '—'],
        ['Zaman (TSİ)', esc(e.timeTR || toTurkeyTime(e.timeMs) || '—')],
        ['Zaman (UTC)', esc(new Date(e.timeMs).toISOString().replace('T', ' ').slice(0, 19))],
        ['Konum', `${e.lat.toFixed(3)}, ${e.lon.toFixed(3)}`],
        ['Birincil kaynak', esc(SRC_LABEL[e.source] || e.source) + (e.turkey ? ' (Türkiye önceliği: AFAD/Kandilli)' : '')],
        ['Eşleşen kaynaklar', esc((e.sources || []).map((s) => SRC_LABEL[s] || s).join(', '))],
        ['Kaynak raporları', reports || '—'],
        ['Güvenilirlik', esc(e.reliability || '—')],
        ['Bağlantı', link(e.url, SRC_LABEL[e.source] || e.source)],
      ],
    };
  }

  async function refreshQuakes() {
    const { data, via } = await getData('quakes', () => buildQuakes({ days: 3, afadMirror: !!ctx.STATIC }));
    const st = quakeState;
    st.points.removeAll(); st.halo.removeAll(); st.recs.clear();
    const now = Date.now();
    for (const e of data.events || []) {
      if (e.lat == null || e.lon == null) continue;
      const m = Math.max(0, e.mag || 0);
      const ageH = (now - e.timeMs) / 3.6e6;
      const p = pos(e.lat, e.lon);
      const pt = st.points.add({
        position: p, pixelSize: magSize(m), color: magColor(m, ageH),
        scaleByDistance: new Cesium.NearFarScalar(8.0e5, 1.0, 2.0e7, 0.34),
        outlineColor: e.turkey ? css('#00e5ff', 0.95) : css('#ffffff', 0.35), outlineWidth: e.turkey ? 1.5 : (m >= 4.5 ? 1.5 : 0),
        id: { kind: 'gw-quake', key: e.id }, show: st.enabled, disableDepthTestDistance: 0,
      });
      let halo = null;
      if (m >= 4) {
        halo = st.halo.add({
          position: p, pixelSize: magSize(m) + 12, color: css(m >= 5 ? '#ff2a45' : '#ff6a3d', 0.18),
          scaleByDistance: new Cesium.NearFarScalar(8.0e5, 1.0, 2.0e7, 0.28),
          outlineColor: css('#ff2a45', 0.7), outlineWidth: 1.5, id: { kind: 'gw-quake', key: e.id }, show: st.enabled,
        });
      }
      st.recs.set(e.id, { e, pt, halo });
    }
    st.last = data;
    const n = st.recs.size;
    st.entry?.setCount(st.enabled ? n : 0);
    const c = data.counts || {};
    st.entry?.setStatus('ok', `DEPREM TR/KÜRESEL · ${sourceHealth(data.sources)} · ${fmt(n)} olay (TR ${fmt(c.turkey ?? 0)}) · tekilleştirilen ${fmt(data.dedup?.merged ?? 0)} · ${ctx.timeStr(new Date())} (${via})`,
      { reliabilityLabel: healthReliability(data.sources) });
    if (ctx.selection?.getSelected?.()?.kind === 'gw-quake') ctx.selection.renderInfo();
  }

  registry.registerLayer({
    id: 'gw-quakes',
    name: 'Deprem TR & Küresel (Birleşik)',
    category: 'seismic',
    icon: '◎',
    color: '#ff6a3d',
    sourceBadge: 'AFAD · Kandilli · EMSC',
    reliabilityLabel: REL.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 60_000,
    init: () => {
      quakeState.halo = scene.primitives.add(new Cesium.PointPrimitiveCollection());
      quakeState.points = scene.primitives.add(new Cesium.PointPrimitiveCollection());
      quakeState.entry = registry.get('gw-quakes');
    },
    enable: async () => {
      quakeState.enabled = true;
      quakeState.points.show = true; quakeState.halo.show = true;
      if (!quakeState.recs.size) await refreshQuakes();
      else quakeState.entry?.setCount(quakeState.recs.size);
    },
    disable: () => {
      quakeState.enabled = false;
      quakeState.points.show = false; quakeState.halo.show = false;
      quakeState.entry?.setCount(0);
    },
    refresh: () => refreshQuakes(),
    count: () => (quakeState.enabled ? quakeState.recs.size : 0),
    pick: (kind, key) => (kind === 'gw-quake' ? quakeInfo(key) : null),
    getPosition: (key) => quakeState.recs.get(key)?.pt.position || null,
    highlight: (key) => { const r = quakeState.recs.get(key); if (r) { r.prev = [r.pt.outlineWidth, r.pt.outlineColor]; r.pt.outlineWidth = 3; r.pt.outlineColor = Cesium.Color.WHITE; } },
    unhighlight: (key) => { const r = quakeState.recs.get(key); if (r?.prev) { r.pt.outlineWidth = r.prev[0]; r.pt.outlineColor = r.prev[1]; } },
    search: (q) => {
      if (!quakeState.enabled || !q) return [];
      const s = q.toLocaleLowerCase('tr-TR'); const out = [];
      for (const [id, r] of quakeState.recs) {
        if ((r.e.place || '').toLocaleLowerCase('tr-TR').includes(s)) {
          out.push({ label: `M${r.e.mag ?? '—'} ${r.e.place}`, hint: `◎ deprem · ${(r.e.sources || []).join('+')}`, go: () => ctx.selection?.select('gw-quake', id, true) });
          if (out.length >= 4) break;
        }
      }
      return out;
    },
  });

  // ═════════════════════════ 2) GDACS alerts ═════════════════════════
  const gdacsState = { points: null, labels: null, recs: new Map(), enabled: false, entry: null };

  function gdacsInfo(key) {
    const r = gdacsState.recs.get(key); if (!r) return null;
    const e = r.e;
    return {
      kind: `AFET UYARISI · GDACS ${HAZARD_GLYPH[e.eventType] || ''}`.trim(),
      title: e.title || e.name || e.eventTypeTR,
      sourceBadge: 'GDACS',
      reliabilityLabel: REL.LIVE,
      range: 1.5e6,
      position: r.pt.position,
      rows: [
        ['Tür', esc(e.eventTypeTR || GDACS_TYPES[e.eventType] || e.eventType)],
        ['Uyarı seviyesi', `<b style="color:${ALERT_COLOR[e.alertLevel] || '#fff'}">${esc(ALERT_TR[e.alertLevel] || e.alertLevel)}</b>`],
        ['Ülke', esc(e.country || '—')],
        ['Şiddet', esc(e.severity || '—')],
        ['Başlangıç (TSİ)', esc(e.timeTR || '—')],
        ['Bitiş (UTC)', esc(e.toDate ? e.toDate.replace('T', ' ').slice(0, 16) : '—')],
        ['Durum', e.isCurrent ? 'güncel' : (e.recentVolcano ? 'yakın tarihli volkan aktivitesi' : 'güncel değil')],
        ['Açıklama', esc((e.description || '').slice(0, 320))],
        ['Konum', `${e.lat.toFixed(3)}, ${e.lon.toFixed(3)}`],
        ['Kaynak akışları', esc((e.feeds || []).join(', '))],
        ['Bağlantı', link(e.url, 'GDACS raporu')],
      ],
    };
  }

  async function refreshGdacs() {
    const { data, via } = await getData('gdacs', () => buildGdacs({ corsProxy: ctx.STATIC ? (ctx.CORS_PROXY || '') : '' }));
    const st = gdacsState;
    st.points.removeAll(); st.labels.removeAll(); st.recs.clear();
    for (const e of data.events || []) {
      if (e.lat == null || e.lon == null) continue;
      const col = ALERT_COLOR[e.alertLevel] || ALERT_COLOR.Green;
      const strong = e.alertLevel === 'Red' || e.alertLevel === 'Orange';
      const p = pos(e.lat, e.lon);
      const pt = st.points.add({
        position: p, pixelSize: e.alertLevel === 'Red' ? 18 : strong ? 14 : 8,
        scaleByDistance: new Cesium.NearFarScalar(8.0e5, 1.0, 2.0e7, 0.36),
        color: css(col, strong ? 0.85 : 0.55), outlineColor: css('#0b1118', 0.9), outlineWidth: 1.5,
        id: { kind: 'gw-gdacs', key: e.id }, show: st.enabled,
      });
      if (strong || e.eventType === 'VO' || e.eventType === 'TC') {
        st.labels.add({
          position: p, text: `${HAZARD_GLYPH[e.eventType] || ''} ${e.eventTypeTR || e.eventType}${e.name ? ' ' + e.name : ''}`,
          font: '11px sans-serif', fillColor: css(col), outlineColor: Cesium.Color.BLACK, outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new Cesium.Cartesian2(0, -16),
          show: st.enabled, id: { kind: 'gw-gdacs', key: e.id },
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, strong ? 2.5e7 : 8e6),
        });
      }
      st.recs.set(e.id, { e, pt });
    }
    const a = data.byAlert || {};
    st.entry?.setCount(st.enabled ? st.recs.size : 0);
    st.entry?.setStatus('ok', `GDACS · ${fmt(st.recs.size)} uyarı · K${a.Red || 0} T${a.Orange || 0} Y${a.Green || 0} · ${sourceHealth(data.sources)} · ${ctx.timeStr(new Date())} (${via})`,
      { reliabilityLabel: healthReliability(data.sources) });
    if (ctx.selection?.getSelected?.()?.kind === 'gw-gdacs') ctx.selection.renderInfo();
  }

  registry.registerLayer({
    id: 'gw-gdacs',
    name: 'Küresel Afet Uyarıları',
    category: 'disaster',
    icon: '⚠',
    color: '#ff9a1f',
    sourceBadge: 'GDACS (JRC/UN)',
    reliabilityLabel: REL.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 10 * 60_000,
    init: () => {
      gdacsState.points = scene.primitives.add(new Cesium.PointPrimitiveCollection());
      gdacsState.labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
      gdacsState.entry = registry.get('gw-gdacs');
    },
    enable: async () => {
      gdacsState.enabled = true; gdacsState.points.show = true; gdacsState.labels.show = true;
      if (!gdacsState.recs.size) await refreshGdacs(); else gdacsState.entry?.setCount(gdacsState.recs.size);
    },
    disable: () => {
      gdacsState.enabled = false; gdacsState.points.show = false; gdacsState.labels.show = false;
      gdacsState.entry?.setCount(0);
    },
    refresh: () => refreshGdacs(),
    count: () => (gdacsState.enabled ? gdacsState.recs.size : 0),
    pick: (kind, key) => (kind === 'gw-gdacs' ? gdacsInfo(key) : null),
    getPosition: (key) => gdacsState.recs.get(key)?.pt.position || null,
    highlight: (key) => { const r = gdacsState.recs.get(key); if (r) { r.prev = r.pt.outlineColor; r.pt.outlineColor = Cesium.Color.WHITE; r.pt.outlineWidth = 3; } },
    unhighlight: (key) => { const r = gdacsState.recs.get(key); if (r) { r.pt.outlineColor = r.prev || css('#0b1118', 0.9); r.pt.outlineWidth = 1.5; } },
    search: (q) => {
      if (!gdacsState.enabled || !q) return [];
      const s = q.toLocaleLowerCase('tr-TR'); const out = [];
      for (const [id, r] of gdacsState.recs) {
        const hay = `${r.e.title || ''} ${r.e.country || ''} ${r.e.name || ''} ${r.e.eventTypeTR || ''}`.toLocaleLowerCase('tr-TR');
        if (hay.includes(s)) { out.push({ label: r.e.title, hint: `⚠ GDACS · ${ALERT_TR[r.e.alertLevel] || ''}`, go: () => ctx.selection?.select('gw-gdacs', id, true) }); if (out.length >= 4) break; }
      }
      return out;
    },
  });

  // ═════════════════════════ 3) NASA FIRMS hotspots ═════════════════════════
  const firmsState = { points: null, recs: new Map(), enabled: false, entry: null, stats: null, source: null, sensor: null, sensorLabel: null };

  function frpColor(frp, conf) {
    const c = frp >= 100 ? '#ff1744' : frp >= 30 ? '#ff5722' : frp >= 10 ? '#ff9800' : '#ffd54f';
    return css(c, Math.max(0.45, Math.min(0.95, (conf ?? 60) / 100 + 0.2)));
  }
  const frpSize = (frp) => Math.max(3, Math.min(14, 3 + Math.sqrt(Math.max(0, frp)) * 0.9));

  function firmsInfo(key) {
    const r = firmsState.recs.get(key); if (!r) return null;
    const p = r.p;
    const t = p.acq ? p.acq * 1000 : null;
    return {
      kind: 'TERMAL SICAK NOKTA · NASA FIRMS',
      title: `FRP ${p.frp ?? '—'} MW · ${p.region ? 'Türkiye ve çevresi' : 'Küresel'}`,
      sourceBadge: firmsState.source || 'NASA FIRMS',
      reliabilityLabel: REL.DELAYED,
      range: 2.5e5,
      position: r.pt.position,
      rows: [
        ['FRP (yangın ışınım gücü)', p.frp != null ? `${fmt(p.frp, 1)} MW` : '—'],
        ['Güvenilirlik (confidence)', p.confidence != null ? (firmsState.sensor === 'VIIRS' ? `${({ 20: 'düşük (low)', 60: 'nominal', 90: 'yüksek (high)' })[p.confidence] || p.confidence}` : `${p.confidence}/100`) : '—'],
        ['Parlaklık', p.brightness != null ? `${fmt(p.brightness, 1)} K` : '—'],
        ['Gözlem (TSİ)', esc(t ? toTurkeyTime(t) : '—')],
        ['Gözlem (UTC)', esc(t ? new Date(t).toISOString().replace('T', ' ').slice(0, 16) : '—')],
        ['Gündüz/Gece', p.daynight === 'D' ? 'Gündüz' : p.daynight === 'N' ? 'Gece' : '—'],
        ['Konum', `${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`],
        ['Sensör', esc(firmsState.sensorLabel || firmsState.source || '—')],
        ['Bağlantı', link(`https://firms.modaps.eosdis.nasa.gov/map/#d:24hrs;@${p.lon.toFixed(2)},${p.lat.toFixed(2)},9z`, 'FIRMS haritası')],
      ],
    };
  }

  async function firmsDirect() {
    // Static build: FIRMS sends no CORS header → use the app's public CORS proxy (same as adsb.lol in main.js).
    return buildFirms({ corsProxy: ctx.CORS_PROXY || '', lowPower: !!ctx.LOW_POWER });
  }

  async function refreshFirms() {
    const { data, via } = await getData('firms', firmsDirect, ctx.LOW_POWER ? '&lite=1' : '');
    const st = firmsState;
    st.points.removeAll(); st.recs.clear();
    (data.points || []).forEach((row, i) => {
      const [lat, lon, frp, conf, brightness, acq, daynight, region] = row;
      const pt = st.points.add({
        position: pos(lat, lon), pixelSize: frpSize(frp) + (region ? 1.5 : 0), color: frpColor(frp, conf),
        outlineColor: region ? css('#ffffff', 0.9) : css('#3a0d00', 0.6), outlineWidth: region ? 1.5 : 0.5,
        id: { kind: 'gw-firms', key: i }, show: st.enabled,
      });
      st.recs.set(i, { p: { lat, lon, frp, confidence: conf, brightness, acq, daynight, region: !!region }, pt });
    });
    st.stats = data.stats || {};
    st.source = data.source || st.source;
    st.sensor = data.sensor || st.sensor;
    st.sensorLabel = data.source || st.sensorLabel;
    const badgeEl = document.querySelector('[data-layer-id="gw-firms"] .badge.b-src');
    if (badgeEl && data.source) badgeEl.textContent = data.source.replace(/ Global 24h.*$/, '');
    st.entry?.setCount(st.enabled ? st.recs.size : 0);
    st.entry?.setStatus('ok', `${(data.source || 'FIRMS').replace(/ Global 24h.*$/, '')} · ${fmt(st.recs.size)} / ${fmt(st.stats.totalGlobal ?? 0)} sıcak nokta · bölge ${fmt(st.stats.region ?? 0)} · son gözlem ${st.stats.latestAcquisitionTR || '—'} · ${ctx.timeStr(new Date())} (${via})`,
      { reliabilityLabel: REL.DELAYED });
    if (ctx.selection?.getSelected?.()?.kind === 'gw-firms') ctx.selection.renderInfo();
  }

  registry.registerLayer({
    id: 'gw-firms',
    name: 'Orman Yangını & Termal Noktalar (24s)',
    category: 'disaster',
    icon: '🔥',
    color: '#ff5722',
    sourceBadge: 'NASA FIRMS · VIIRS 375m',
    reliabilityLabel: REL.DELAYED,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 30 * 60_000,
    init: () => {
      firmsState.points = scene.primitives.add(new Cesium.PointPrimitiveCollection());
      firmsState.entry = registry.get('gw-firms');
    },
    enable: async () => {
      firmsState.enabled = true; firmsState.points.show = true;
      if (!firmsState.recs.size) await refreshFirms(); else firmsState.entry?.setCount(firmsState.recs.size);
    },
    disable: () => {
      firmsState.enabled = false; firmsState.points.show = false;
      firmsState.entry?.setCount(0);
    },
    refresh: () => refreshFirms(),
    count: () => (firmsState.enabled ? firmsState.recs.size : 0),
    pick: (kind, key) => (kind === 'gw-firms' ? firmsInfo(key) : null),
    getPosition: (key) => firmsState.recs.get(Number(key))?.pt.position || firmsState.recs.get(key)?.pt.position || null,
    highlight: (key) => { const r = firmsState.recs.get(key); if (r) { r.prev = r.pt.outlineColor; r.pt.outlineColor = Cesium.Color.WHITE; r.pt.outlineWidth = 3; } },
    unhighlight: (key) => { const r = firmsState.recs.get(key); if (r) { r.pt.outlineColor = r.prev || css('#3a0d00', 0.6); r.pt.outlineWidth = 0.5; } },
  });

  // ═════════════════════════ 4) GEM active fault lines (Türkiye & region) ═════════════════════════
  const faultState = { lines: null, recs: new Map(), enabled: false, entry: null, loaded: false, meta: null };
  const SLIP_COLOR = { 'strike-slip': '#ffd166', normal: '#4fc3f7', reverse: '#ff6a3d', unknown: '#b0bec5' };
  const SLIP_TR = { 'strike-slip': 'Doğrultu atımlı', normal: 'Normal (açılma)', reverse: 'Ters / bindirme', unknown: 'Bilinmiyor' };

  function faultMidpoint(rec) {
    const parts = rec.parts;
    const longest = parts.reduce((a, b) => (b.length > a.length ? b : a), parts[0]);
    return longest[Math.floor(longest.length / 2)];
  }

  function faultInfo(key) {
    const rec = faultState.recs.get(key); if (!rec) return null;
    const p = rec.p;
    const [lon, lat] = faultMidpoint(rec);
    const cls = p.slip_class || 'unknown';
    return {
      kind: 'AKTİF FAY · GEM',
      title: p.name || `Fay segmenti ${p.catalog_id || p.id}`,
      sourceBadge: 'GEM Global Active Faults',
      reliabilityLabel: REL.OPEN_DATA,
      range: 6e5,
      position: pos(lat, lon),
      rows: [
        ['Fay adı', p.name ? esc(p.name) : `GEM kaynağında ad yok · katalog kimliği ${esc(p.catalog_id || p.id)}`],
        ['Kayma tipi', `${esc(p.slip_type || '—')} · <b style="color:${SLIP_COLOR[cls]}">${esc(SLIP_TR[cls] || cls)}</b>`],
        ['Net kayma hızı', esc(p.net_slip_rate || '—')],
        ['Katalog', esc(p.catalog_name || '—')],
        ['Katalog kimliği', esc(p.catalog_id || '—')],
        ...(p.last_movement ? [['Son hareket', esc(p.last_movement)]] : []),
        ['Orta nokta', `${lat.toFixed(3)}, ${lon.toFixed(3)}`],
        ['Kaynak', link(faultState.meta?.sourceUrl || 'https://github.com/GEMScienceTools/gem-global-active-faults', 'GEM Global Active Faults Database')],
        ['Atıf', esc(faultState.meta?.citation || 'Styron & Pagani (2020), GEM Foundation')],
      ],
    };
  }

  async function loadFaults() {
    const st = faultState;
    if (st.loaded) return;
    const gj = await ctx.fetchJSON(ctx.data('geowatch-faults.geojson'), { timeoutMs: 30000 });
    st.meta = gj.metadata || null;
    st.lines.removeAll(); st.recs.clear();
    (gj.features || []).forEach((f, i) => {
      const g = f.geometry; if (!g) return;
      const parts = (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []).filter((c) => c.length > 1);
      if (!parts.length) return;
      const p = f.properties || {};
      const key = String(p.id || i);
      const col = css(SLIP_COLOR[p.slip_class] || SLIP_COLOR.unknown, 0.9);
      const lines = parts.map((c) => st.lines.add({
        positions: Cesium.Cartesian3.fromDegreesArray(c.flatMap(([lon, lat]) => [lon, lat])),
        width: p.slip_class === 'strike-slip' ? 2.6 : 2.2,
        material: Cesium.Material.fromType('Color', { color: col }),
        id: { kind: 'gw-fault', key }, show: st.enabled,
      }));
      st.recs.set(key, { p, parts, lines, color: col });
    });
    st.loaded = true;
  }

  registry.registerLayer({
    id: 'gw-faults',
    name: 'Türkiye & Bölgesel Aktif Fay Hatları',
    category: 'seismic',
    icon: '〰',
    color: '#ffd166',
    sourceBadge: 'GEM Global Active Faults',
    reliabilityLabel: REL.OPEN_DATA,
    defaultOn: false,
    mobileDefault: false,
    init: () => {
      faultState.lines = scene.primitives.add(new Cesium.PolylineCollection());
      faultState.lines.show = false;
      faultState.entry = registry.get('gw-faults');
    },
    enable: async () => {
      faultState.enabled = true; faultState.lines.show = true;
      try {
        await loadFaults();
        faultState.entry?.setCount(faultState.recs.size);
        const c = faultState.meta?.bySlipClass || {};
        faultState.entry?.setStatus('ok', `FAY · GEM ${fmt(faultState.recs.size)} segment · doğrultu atımlı ${fmt(c['strike-slip'] || 0)} · normal ${fmt(c.normal || 0)} · ters ${fmt(c.reverse || 0)} · statik açık veri`,
          { reliabilityLabel: REL.OPEN_DATA });
      } catch (e) {
        faultState.entry?.setStatus('err', `FAY · veri yüklenemedi: ${e.message}`, { error: e.message });
      }
    },
    disable: () => {
      faultState.enabled = false; faultState.lines.show = false;
      faultState.entry?.setCount(0);
    },
    count: () => (faultState.enabled ? faultState.recs.size : 0),
    pick: (kind, key) => (kind === 'gw-fault' ? faultInfo(key) : null),
    getPosition: (key) => { const rec = faultState.recs.get(key); if (!rec) return null; const [lon, lat] = faultMidpoint(rec); return pos(lat, lon); },
    highlight: (key) => { const rec = faultState.recs.get(key); if (rec) for (const l of rec.lines) { l.width = 5; l.material.uniforms.color = Cesium.Color.WHITE; } },
    unhighlight: (key) => { const rec = faultState.recs.get(key); if (rec) for (const l of rec.lines) { l.width = rec.p.slip_class === 'strike-slip' ? 2.6 : 2.2; l.material.uniforms.color = rec.color; } },
    search: (q) => {
      if (!faultState.enabled || !q) return [];
      const s = q.toLocaleLowerCase('tr-TR'); const out = [];
      for (const [key, rec] of faultState.recs) {
        const hay = `${rec.p.name || ''} ${rec.p.catalog_id || ''} ${rec.p.slip_type || ''} ${rec.p.catalog_name || ''}`.toLocaleLowerCase('tr-TR');
        if (hay.includes(s)) { out.push({ label: rec.p.name || `Fay ${rec.p.catalog_id}`, hint: `〰 fay · ${rec.p.slip_type || ''}`, go: () => ctx.selection?.select('gw-fault', key, true) }); if (out.length >= 4) break; }
      }
      return out;
    },
  });

  // ═════════════════════════ 5) NOAA tsunami bulletins + active volcanoes ═════════════════════════
  const tvState = { points: null, labels: null, recs: new Map(), enabled: false, entry: null };
  const TSUNAMI_COLOR = { Warning: '#ff1744', Advisory: '#ff6a3d', Watch: '#ffb300', Information: '#29b6f6', Cancellation: '#90a4ae' };
  const VOLCANO_COLOR = { RED: '#ff1744', ORANGE: '#ff6d00', YELLOW: '#ffd600' };

  function tvInfo(key) {
    const r = tvState.recs.get(key); if (!r) return null;
    const e = r.e;
    if (e.kind === 'tsunami') {
      return {
        kind: 'TSUNAMİ BÜLTENİ · NOAA',
        title: `${e.categoryTR || e.category} · ${e.title}`,
        sourceBadge: e.centerName || `NOAA ${e.center}`,
        reliabilityLabel: REL.LIVE,
        range: 2.5e6,
        position: r.pt.position,
        rows: [
          ['Kategori', `<b style="color:${TSUNAMI_COLOR[e.category] || '#29b6f6'}">${esc(e.categoryTR || e.category)}</b>${e.active ? ' · AKTİF' : ''}`],
          ['Bülten', esc(e.feedTitle || '—')],
          ['Ön büyüklük', esc(e.magnitude || '—')],
          ['Yayın (TSİ)', esc(e.timeTR || '—')],
          ['Yayın (UTC)', esc(e.time ? e.time.replace('T', ' ').slice(0, 19) : '—')],
          ['Not', esc(e.note || '—')],
          ['Merkez', esc(e.centerName || e.center)],
          ['Konum', `${e.lat.toFixed(3)}, ${e.lon.toFixed(3)}`],
          ['Bağlantı', link(e.url, 'NOAA bülteni')],
        ],
      };
    }
    return {
      kind: 'AKTİF VOLKAN',
      title: `🌋 ${e.name}${e.country ? ' · ' + e.country : ''}`,
      sourceBadge: (e.sources || []).map((s) => (s === 'GVP' ? 'Smithsonian GVP' : 'USGS')).join(' + '),
      reliabilityLabel: REL.LIVE,
      range: 8e5,
      position: r.pt.position,
      rows: [
        ['Aktivite', esc(e.activity || '—')],
        ['Rapor dönemi', esc(e.period || '—')],
        ['USGS alarm seviyesi', e.alertLevel ? `${esc(e.alertLevelTR || e.alertLevel)} / ${esc(e.colorCode || '—')}` : '—'],
        ['USGS özeti', esc((e.synopsis || '—').slice(0, 300))],
        ['GVP haftalık rapor', esc((e.gvpWeekly ? e.description || '—' : '—').slice(0, 420))],
        ['Rapor zamanı (TSİ)', esc(e.timeTR || '—')],
        ['Tehdit sınıfı (NVEWS)', esc(e.threat || '—')],
        ['Konum', `${e.lat.toFixed(3)}, ${e.lon.toFixed(3)}`],
        ['Bağlantı', link(e.url, 'Volkan sayfası')],
        ...(e.usgsUrl && e.usgsUrl !== e.url ? [['USGS', link(e.usgsUrl, 'USGS volkan sayfası')]] : []),
      ],
    };
  }

  async function refreshTsunami() {
    const { data, via } = await getData('tsunami', () => buildTsunamiVolcano({ corsProxy: ctx.STATIC ? (ctx.CORS_PROXY || '') : '' }));
    const st = tvState;
    st.points.removeAll(); st.labels.removeAll(); st.recs.clear();
    for (const e of data.events || []) {
      if (e.lat == null || e.lon == null) continue;
      const isT = e.kind === 'tsunami';
      const col = isT ? (TSUNAMI_COLOR[e.category] || TSUNAMI_COLOR.Information) : (VOLCANO_COLOR[e.colorCode] || '#ff8a65');
      const p = pos(e.lat, e.lon);
      const pt = st.points.add({
        position: p, pixelSize: isT ? (e.active ? 18 : 11) : (e.elevated ? 14 : 10),
        color: css(col, isT ? 0.85 : 0.8), outlineColor: isT ? css('#ffffff', 0.9) : css('#2b0a00', 0.9), outlineWidth: isT ? 2 : 1.5,
        id: { kind: 'gw-tsunami', key: e.id }, show: st.enabled,
      });
      st.labels.add({
        position: p, text: isT ? `🌊 ${e.center} ${e.categoryTR || e.category}` : `🌋 ${e.name}`,
        font: '11px sans-serif', fillColor: css(col), outlineColor: Cesium.Color.BLACK, outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new Cesium.Cartesian2(0, -15),
        show: st.enabled, id: { kind: 'gw-tsunami', key: e.id },
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, isT || e.elevated ? 2.5e7 : 9e6),
      });
      st.recs.set(e.id, { e, pt });
    }
    const c = data.counts || {};
    st.entry?.setCount(st.enabled ? st.recs.size : 0);
    st.entry?.setStatus('ok', `TSUNAMİ/VOLKAN · ${fmt(c.tsunamiBulletins ?? 0)} tsunami bülteni (aktif uyarı ${fmt(c.activeTsunamiWarnings ?? 0)}) · ${fmt(c.volcanoes ?? 0)} aktif volkan · ${sourceHealth(data.sources)} · ${ctx.timeStr(new Date())} (${via})`,
      { reliabilityLabel: healthReliability(data.sources) });
    if (ctx.selection?.getSelected?.()?.kind === 'gw-tsunami') ctx.selection.renderInfo();
  }

  registry.registerLayer({
    id: 'gw-tsunami',
    name: 'NOAA Tsunami Uyarıları & Aktif Volkanlar',
    category: 'disaster',
    icon: '🌊',
    color: '#29b6f6',
    sourceBadge: 'NOAA · GVP · USGS',
    reliabilityLabel: REL.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 15 * 60_000,
    init: () => {
      tvState.points = scene.primitives.add(new Cesium.PointPrimitiveCollection());
      tvState.labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
      tvState.entry = registry.get('gw-tsunami');
    },
    enable: async () => {
      tvState.enabled = true; tvState.points.show = true; tvState.labels.show = true;
      if (!tvState.recs.size) await refreshTsunami(); else tvState.entry?.setCount(tvState.recs.size);
    },
    disable: () => {
      tvState.enabled = false; tvState.points.show = false; tvState.labels.show = false;
      tvState.entry?.setCount(0);
    },
    refresh: () => refreshTsunami(),
    count: () => (tvState.enabled ? tvState.recs.size : 0),
    pick: (kind, key) => (kind === 'gw-tsunami' ? tvInfo(key) : null),
    getPosition: (key) => tvState.recs.get(key)?.pt.position || null,
    highlight: (key) => { const r = tvState.recs.get(key); if (r) { r.prev = r.pt.outlineColor; r.pt.outlineColor = Cesium.Color.WHITE; r.pt.outlineWidth = 3; } },
    unhighlight: (key) => { const r = tvState.recs.get(key); if (r) { const isT = r.e.kind === 'tsunami'; r.pt.outlineColor = r.prev || css(isT ? '#ffffff' : '#2b0a00', 0.9); r.pt.outlineWidth = isT ? 2 : 1.5; } },
    search: (q) => {
      if (!tvState.enabled || !q) return [];
      const s = q.toLocaleLowerCase('tr-TR'); const out = [];
      for (const [id, r] of tvState.recs) {
        const e = r.e;
        const hay = `${e.title || ''} ${e.name || ''} ${e.country || ''} ${e.center || ''} ${e.categoryTR || ''} ${e.kind === 'tsunami' ? 'tsunami' : 'volkan volcano'}`.toLocaleLowerCase('tr-TR');
        if (hay.includes(s)) { out.push({ label: e.kind === 'tsunami' ? `${e.categoryTR}: ${e.title}` : `🌋 ${e.name}`, hint: e.kind === 'tsunami' ? `🌊 NOAA ${e.center}` : `🌋 ${(e.sources || []).join('+')}`, go: () => ctx.selection?.select('gw-tsunami', id, true) }); if (out.length >= 5) break; }
      }
      return out;
    },
  });

  // ═════════════════════════ 6) Open-Meteo air quality ═════════════════════════
  const aqState = { points: null, labels: null, recs: new Map(), enabled: false, entry: null };

  function aqInfo(key) {
    const r = aqState.recs.get(key); if (!r) return null;
    const c = r.c;
    const v = (x, u = 'µg/m³') => (x != null ? `${fmt(x, 1)} ${u}` : '—');
    return {
      kind: 'HAVA KALİTESİ · OPEN-METEO',
      title: `${c.name} · Avrupa AQI ${c.europeanAqi ?? '—'} (${c.bandTR})`,
      sourceBadge: 'Open-Meteo AQI',
      reliabilityLabel: REL.LIVE,
      range: 4e5,
      position: r.pt.position,
      rows: [
        ['Avrupa AQI', `<b style="color:${c.color}">${c.europeanAqi ?? '—'} · ${esc(c.bandTR)}</b>`],
        ['ABD AQI', c.usAqi != null ? String(c.usAqi) : '—'],
        ['PM2.5', v(c.pm25)],
        ['PM10', v(c.pm10)],
        ['Toz (Sahra/çöl taşınımı)', v(c.dust)],
        ['NO₂', v(c.no2)],
        ['O₃', v(c.o3)],
        ['Ölçüm saati (TSİ)', esc(c.timeTR || '—')],
        ['Model ızgara noktası', c.gridLat != null ? `${c.gridLat.toFixed(2)}, ${c.gridLon.toFixed(2)}` : '—'],
        ['Kaynak', link('https://open-meteo.com/en/docs/air-quality-api', 'Open-Meteo Air Quality (CAMS)')],
      ],
    };
  }

  async function refreshAirQuality() {
    const { data, via } = await getData('airquality', () => buildAirQuality());
    const st = aqState;
    st.points.removeAll(); st.labels.removeAll(); st.recs.clear();
    for (const c of data.cities || []) {
      if (c.lat == null || c.lon == null) continue;
      const p = pos(c.lat, c.lon);
      const pt = st.points.add({
        position: p, pixelSize: c.turkey ? 15 : 12, color: css(c.color || '#9e9e9e', 0.85),
        outlineColor: c.turkey ? css('#00e5ff', 0.95) : css('#0b1118', 0.9), outlineWidth: c.turkey ? 2 : 1.2,
        id: { kind: 'gw-airquality', key: c.id }, show: st.enabled,
      });
      st.labels.add({
        position: p, text: `${c.name} ${c.europeanAqi ?? '—'}`, font: '11px sans-serif',
        fillColor: css('#ffffff'), outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(0, -15), show: st.enabled, id: { kind: 'gw-airquality', key: c.id },
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, c.turkey ? 6e6 : 1.2e7),
      });
      st.recs.set(c.id, { c, pt });
    }
    const worstTr = (data.cities || []).filter((c) => c.turkey && c.europeanAqi != null).sort((a, b) => b.europeanAqi - a.europeanAqi)[0];
    st.entry?.setCount(st.enabled ? st.recs.size : 0);
    st.entry?.setStatus('ok', `HAVA KALİTESİ · Open-Meteo ${fmt(st.recs.size)} şehir${worstTr ? ` · TR en yüksek ${worstTr.name} EAQI ${worstTr.europeanAqi} (${worstTr.bandTR})` : ''} · ${ctx.timeStr(new Date())} (${via})`,
      { reliabilityLabel: REL.LIVE });
    if (ctx.selection?.getSelected?.()?.kind === 'gw-airquality') ctx.selection.renderInfo();
  }

  registry.registerLayer({
    id: 'gw-airquality',
    name: 'Hava Kalitesi: AQI, PM2.5 & Toz',
    category: 'weather',
    icon: '🌫',
    color: '#50ccaa',
    sourceBadge: 'Open-Meteo AQI',
    reliabilityLabel: REL.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 30 * 60_000,
    init: () => {
      aqState.points = scene.primitives.add(new Cesium.PointPrimitiveCollection());
      aqState.labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
      aqState.entry = registry.get('gw-airquality');
    },
    enable: async () => {
      aqState.enabled = true; aqState.points.show = true; aqState.labels.show = true;
      if (!aqState.recs.size) await refreshAirQuality(); else aqState.entry?.setCount(aqState.recs.size);
    },
    disable: () => {
      aqState.enabled = false; aqState.points.show = false; aqState.labels.show = false;
      aqState.entry?.setCount(0);
    },
    refresh: () => refreshAirQuality(),
    count: () => (aqState.enabled ? aqState.recs.size : 0),
    pick: (kind, key) => (kind === 'gw-airquality' ? aqInfo(key) : null),
    getPosition: (key) => aqState.recs.get(key)?.pt.position || null,
    highlight: (key) => { const r = aqState.recs.get(key); if (r) { r.prev = r.pt.outlineColor; r.pt.outlineColor = Cesium.Color.WHITE; r.pt.outlineWidth = 3; } },
    unhighlight: (key) => { const r = aqState.recs.get(key); if (r) { r.pt.outlineColor = r.prev || css('#0b1118', 0.9); r.pt.outlineWidth = r.c.turkey ? 2 : 1.2; } },
    search: (q) => {
      if (!aqState.enabled || !q) return [];
      const s = q.toLocaleLowerCase('tr-TR'); const out = [];
      for (const [id, r] of aqState.recs) {
        if (`${r.c.name} hava kalitesi aqi`.toLocaleLowerCase('tr-TR').includes(s)) { out.push({ label: `${r.c.name} · EAQI ${r.c.europeanAqi ?? '—'}`, hint: `🌫 hava kalitesi · ${r.c.bandTR}`, go: () => ctx.selection?.select('gw-airquality', id, true) }); if (out.length >= 4) break; }
      }
      return out;
    },
  });

  registerWeather4d(ctx, registry);

}
