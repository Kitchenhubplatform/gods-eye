// Canlı AIS gemi takibi — Digitraffic (Finlandiya). KAPSAM: yalnızca Baltık Denizi / Finlandiya.
// Kaynaklar: /api/maritime (Vercel/dev proxy) → yoksa doğrudan Digitraffic (CORS: access-control-allow-origin *).
// Hiçbir koşulda simüle/sahte gemi üretilmez; akış erişilemezse katman durumu açıkça "erişilemiyor" olur.
import { normalizeDigitraffic, shipTypeInfo, navStatLabel, validHeading, validCog, validSog, fmtTr } from './ais-normalize.js';

export const AIS_LABEL = 'Canlı AIS · Baltık (Digitraffic)';
const DT_LOC = 'https://meri.digitraffic.fi/api/ais/v1/locations';
const DT_VES = 'https://meri.digitraffic.fi/api/ais/v1/vessels';
const DT_HEADERS = { 'Digitraffic-User': 'Kitchenhubplatform/gods-eye' };

export function createAisLayer(ctx) {
  const { Cesium, scene, viewer } = ctx;
  const vessels = new Map(); // mmsi -> record
  let bills = null, vectors = null, labels = null;
  let enabled = false, entry = null, lastVia = '', lastUpdated = null, showLabels = false, lastError = null;
  const iconCache = new Map();
  const ofacByImo = new Map();
  const ofacByCall = new Map();
  let ofacLoaded = false, ofacTotal = 0;

  function shipIcon(color) {
    if (iconCache.has(color)) return iconCache.get(color);
    const c = document.createElement('canvas'); c.width = 36; c.height = 44;
    const g = c.getContext('2d');
    // Tactical directional chevron (God's Eye View maritime style)
    g.shadowColor = color;
    g.shadowBlur = 6;
    g.beginPath();
    g.moveTo(18, 3);
    g.lineTo(31, 38);
    g.lineTo(18, 30);
    g.lineTo(5, 38);
    g.closePath();
    g.fillStyle = color;
    g.fill();
    g.shadowBlur = 0;
    g.lineWidth = 1.8;
    g.strokeStyle = 'rgba(4,10,18,.92)';
    g.stroke();
    const url = c.toDataURL(); iconCache.set(color, url); return url;
  }

  function ensureCollections() {
    if (bills) return;
    vectors = scene.primitives.add(new Cesium.PolylineCollection());
    bills = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
    labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
  }

  function setVisible(on) {
    for (const c of [bills, vectors, labels]) if (c) c.show = on;
    ctx.requestRender();
  }

  async function fetchAis() {
    const errs = [];
    if (!ctx.STATIC) {
      try {
        const d = await ctx.fetchJSON('/api/maritime', { timeoutMs: 20000, retries: 1, source: 'ais' });
        if (d && d.ok && Array.isArray(d.rows)) return { ...d, via: '/api/maritime' };
        throw new Error(d?.error || 'geçersiz yanıt');
      } catch (e) { errs.push('api: ' + (e?.message || e)); }
    }
    try {
      const [loc, ves] = await Promise.all([
        ctx.fetchJSON(DT_LOC, { timeoutMs: 20000, retries: 1, headers: DT_HEADERS, source: 'ais' }),
        ctx.fetchJSON(DT_VES, { timeoutMs: 20000, retries: 0, headers: DT_HEADERS, source: 'ais-meta' }).catch(() => null),
      ]);
      return { ...normalizeDigitraffic(loc, ves), via: 'Digitraffic (doğrudan)' };
    } catch (e) { errs.push('digitraffic: ' + (e?.message || e)); }
    throw new Error(errs.join(' | '));
  }

  function rowToVessel(r, f) {
    const o = {}; f.forEach((k, i) => { o[k] = r[i]; }); return o;
  }

  function vectorEnd(v) {
    // 10 dakikalık gerçek SOG/COG projeksiyonu (rota göstergesi)
    const cog = validCog(v.cog) ? v.cog : (validHeading(v.heading) ? v.heading : null);
    if (cog == null || !validSog(v.sog) || v.sog < 0.5) return null;
    const distM = Math.max(400, v.sog * 1852 * (10 / 60));
    const br = Cesium.Math.toRadians(cog);
    const lat1 = Cesium.Math.toRadians(v.lat), lon1 = Cesium.Math.toRadians(v.lon);
    const d = distM / 6371008.8;
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(br));
    const lon2 = lon1 + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
    return [Cesium.Math.toDegrees(lon2), Cesium.Math.toDegrees(lat2)];
  }

  function redraw(data) {
    ensureCollections();
    bills.removeAll(); vectors.removeAll(); labels.removeAll();
    const seen = new Set();
    const fields = data.fields;
    for (const r of data.rows) {
      const v = rowToVessel(r, fields);
      if (!Number.isFinite(v.lon) || !Number.isFinite(v.lat)) continue;
      seen.add(v.mmsi);
      const ti = shipTypeInfo(v.shipType);
      const pos = Cesium.Cartesian3.fromDegrees(v.lon, v.lat, 0);
      const hdg = validHeading(v.heading) ? v.heading : (validCog(v.cog) ? v.cog : 0);
      const stationary = validSog(v.sog) && v.sog < 0.5;
      const bb = bills.add({
        position: pos, image: shipIcon(ti.color),
        width: stationary ? 9 : 12, height: stationary ? 12 : 17,
        rotation: -Cesium.Math.toRadians(hdg), alignedAxis: Cesium.Cartesian3.UNIT_Z,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        scaleByDistance: new Cesium.NearFarScalar(2e5, 1.3, 6e6, 0.55),
        id: { kind: 'm-vessel', key: v.mmsi },
      });
      let vec = null;
      const end = vectorEnd(v);
      if (end) {
        vec = vectors.add({ positions: Cesium.Cartesian3.fromDegreesArray([v.lon, v.lat, end[0], end[1]]), width: 1.4,
          material: Cesium.Material.fromType('Color', { color: Cesium.Color.fromCssColorString(ti.color).withAlpha(0.75) }),
          id: { kind: 'm-vessel', key: v.mmsi } });
      }
      let lab = null;
      const isMovingNamed = v.name && validSog(v.sog) && v.sog >= 4.0;
      if ((showLabels && v.name) || isMovingNamed) {
        const sogTxt = validSog(v.sog) ? v.sog.toFixed(1) + 'KT' : '—';
        const cogTxt = validCog(v.cog) ? Math.round(v.cog) + '°' : (validHeading(v.heading) ? Math.round(v.heading) + '°' : '—');
        const typeShort = (ti.label || 'GEMİ').toUpperCase().split('/')[0].trim();
        const calloutText = v.name.toUpperCase() + '\n' + typeShort + ' · ' + sogTxt + ' · ' + cogTxt;
        lab = labels.add({
          position: pos,
          text: calloutText,
          font: '600 10px "JetBrains Mono", ui-monospace, monospace',
          fillColor: Cesium.Color.fromCssColorString('#e2f1ff'),
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString('rgba(6, 13, 24, 0.84)'),
          backgroundPadding: new Cesium.Cartesian2(7, 5),
          pixelOffset: new Cesium.Cartesian2(0, -18),
          horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, showLabels ? 6e5 : 2.8e5),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          id: { kind: 'm-vessel', key: v.mmsi },
        });
      }
      vessels.set(v.mmsi, { ...v, pos, bb, vec, lab, color: ti.color });
    }
    for (const k of [...vessels.keys()]) if (!seen.has(k)) vessels.delete(k);
    setVisible(enabled);
  }

  function ageText(ms) {
    if (!ms) return '';
    const m = Math.round((Date.now() - ms) / 60000);
    return m < 1 ? 'az önce' : m < 120 ? m + ' dk önce' : Math.round(m / 60) + ' sa önce';
  }

  async function refresh() {
    if (!enabled) return;
    try {
      const d = await fetchAis();
      redraw(d);
      lastVia = d.via; lastUpdated = d.updated; lastError = null;
      entry?.setCount(vessels.size);
      const metaNote = d.metadataOk === false ? ' · gemi bilgisi alınamadı' : ' · ' + ctx.fmt(d.metadataMatched) + ' gemi bilgisi eşleşti';
      entry?.setStatus('ok', 'AIS BALTIK · ' + ctx.fmt(vessels.size) + ' gemi · ' + (d.updated ? fmtTr(d.updated) : ctx.timeStr(new Date())) + metaNote + ' · ' + d.via,
        { reliabilityLabel: ctx.RELIABILITY.LIVE });
      const sel = ctx.selection?.getSelected?.();
      if (sel?.kind === 'm-vessel') ctx.selection.renderInfo();
    } catch (e) {
      lastError = e?.message || String(e);
      if (!vessels.size) { entry?.setCount(0); }
      entry?.setStatus(vessels.size ? 'warn' : 'err',
        vessels.size ? 'AIS BALTIK · akış erişilemiyor, son gerçek veri gösteriliyor (' + lastError + ')' : 'AIS BALTIK · ERİŞİLEMİYOR: ' + lastError,
        { reliabilityLabel: ctx.RELIABILITY.STALE, error: lastError });
    }
  }


  async function ensureOfac() {
    if (ofacLoaded || ctx.STATIC) return;
    ofacLoaded = true;
    try {
      const d = await ctx.fetchJSON('/api/maritime?mode=sanctions', { timeoutMs: 20000, retries: 0, source: 'ofac-sdn' });
      if (!d || !d.ok || !Array.isArray(d.rows)) return;
      ofacTotal = d.totalSanctionedVessels || d.rows.length;
      for (const r of d.rows) {
        const rec = { entNum: r[0], name: r[1], imo: r[2], callSign: r[3], vesselType: r[4], flag: r[5], program: r[6], owner: r[7] };
        if (rec.imo) ofacByImo.set(Number(rec.imo), rec);
        if (rec.callSign) ofacByCall.set(String(rec.callSign).toUpperCase(), rec);
      }
    } catch {}
  }

  async function enable() {
    enabled = true; ensureCollections(); setVisible(true);
    entry?.setStatus('warn', 'AIS BALTIK · Digitraffic yükleniyor…');
    ensureOfac();
    await refresh();
  }
  function disable() {
    enabled = false; setVisible(false);
    entry?.setStatus('', 'AIS BALTIK · kapalı');
  }

  function init(_ctx, e) {
    entry = e;
    const box = document.getElementById('m-ais-labels');
    if (box) box.addEventListener('change', () => { showLabels = box.checked; if (enabled && lastUpdated !== null) refresh(); });
    const fly = document.getElementById('m-ais-fly');
    if (fly) fly.addEventListener('click', async () => {
      if (!enabled) await ctx.registry.enable(e.id);
      viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(22.5, 59.6, 1.6e6), duration: 1.8 });
    });
  }

  const esc = (s) => ctx.escapeHtml(String(s ?? ''));
  const link = (href, text) => '<a target="_blank" rel="noopener" href="' + href + '">' + esc(text) + ' ↗</a>';

  function pick(kind, key) {
    if (kind !== 'm-vessel') return null;
    const v = vessels.get(Number(key)); if (!v) return null;
    const ti = shipTypeInfo(v.shipType);
    const sog = validSog(v.sog) ? ctx.fmt(v.sog, 1) + ' kn (' + ctx.fmt(v.sog * 1.852, 1) + ' km/sa)' : '—';
    const draught = v.draughtDm ? ctx.fmt(v.draughtDm / 10, 1) + ' m' : '—';
    const stale = lastError ? ' · AKIŞ ERİŞİLEMİYOR (son veri)' : '';
    return {
      kind: 'GEMİ · ' + AIS_LABEL + stale,
      title: v.name || ('MMSI ' + v.mmsi),
      sourceBadge: 'Digitraffic',
      reliabilityLabel: lastError ? ctx.RELIABILITY.STALE : ctx.RELIABILITY.LIVE,
      position: v.pos, range: 2.5e4, trackable: true,
      rows: [
        ['MMSI', esc(v.mmsi)],
        ['Gemi adı', v.name ? esc(v.name) : '<i>bilinmiyor (AIS statik mesajı yok)</i>'],
        ['Gemi tipi', v.shipType != null ? esc(ti.label) + ' <small>(' + esc(v.shipType) + ')</small>' : '—'],
        ['Hız (SOG)', sog],
        ['Rota (COG)', validCog(v.cog) ? ctx.fmt(v.cog, 1) + '°' : '—'],
        ['Pruva (heading)', validHeading(v.heading) ? v.heading + '°' : '—'],
        ['Seyir durumu', esc(navStatLabel(v.navStat))],
        ['Varış (destination)', v.destination ? esc(v.destination) : '—'],
        ['Çağrı işareti', v.callSign ? esc(v.callSign) : '—'],
        ['IMO', v.imo ? esc(v.imo) : '—'],
        ['OFAC SDN Yaptırım', (() => {
          const hit = (v.imo && ofacByImo.get(Number(v.imo))) || (v.callSign && ofacByCall.get(String(v.callSign).toUpperCase()));
          if (hit) return '<span style="color:#ff4d6d;font-weight:700">⚠ EŞLEŞME: ' + esc(hit.name) + '</span> · ' + esc(hit.program || 'OFAC SDN') + (hit.flag ? ' (' + esc(hit.flag) + ')' : '');
          return ofacTotal ? '<span style="color:#69f0ae">Temiz</span> (US Treasury OFAC SDN · ' + ofacTotal.toLocaleString('tr-TR') + ' gemi tarandı)' : 'Kontrol ediliyor…';
        })()],
        ['Su çekimi (draft)', draught],
        ['Konum', v.lat.toFixed(4) + ', ' + v.lon.toFixed(4)],
        ['AIS zamanı', v.tsMs ? fmtTr(v.tsMs) + ' (' + ageText(v.tsMs) + ')' : '—'],
        ['Kapsam', 'Yalnızca Baltık Denizi / Finlandiya'],
        ['Kaynak', link('https://www.digitraffic.fi/en/marine-traffic/', 'Digitraffic AIS') + ' · CC BY 4.0' + (lastVia ? ' · ' + esc(lastVia) : '')],
      ],
    };
  }

  return {
    init, enable, disable, refresh, pick,
    highlight: (key) => { const v = vessels.get(Number(key)); if (v?.bb) { v.bb.scale = 1.6; v.prevColor = v.bb.color; } ctx.requestRender(); },
    unhighlight: (key) => { const v = vessels.get(Number(key)); if (v?.bb) v.bb.scale = 1; ctx.requestRender(); },
    getPosition: (key) => vessels.get(Number(key))?.pos || null,
    count: () => (enabled ? vessels.size : 0),
    search: (q) => {
      const out = []; const ql = q.toLowerCase();
      for (const v of vessels.values()) {
        if ((v.name && v.name.toLowerCase().includes(ql)) || String(v.mmsi).includes(ql) || (v.callSign && v.callSign.toLowerCase() === ql)) {
          out.push({ label: v.name || ('MMSI ' + v.mmsi), hint: '⛴ gemi · ' + AIS_LABEL + ' · MMSI ' + v.mmsi, go: async () => { if (!enabled) await ctx.registry.enable('maritime-ais'); ctx.selection.select('m-vessel', v.mmsi, true); } });
        }
        if (out.length >= 5) break;
      }
      return out;
    },
    subHtml: '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">'
      + '<button type="button" id="m-ais-fly" style="font:inherit;font-size:10px;background:transparent;border:1px solid var(--line);color:var(--cyan);padding:2px 6px;cursor:pointer">⌖ Baltık\'a odaklan</button>'
      + '<label class="chk"><input type="checkbox" id="m-ais-labels" /> Gemi adları</label></div>'
      + '<span>Kapsam: yalnızca Baltık Denizi / Finlandiya kıyıları. Boğazlar, Süveyş ve Hürmüz için canlı AIS içermez.</span>',
  };
}
