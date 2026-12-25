// Stratejik boğazlar ve kanallar — hızlı odak + izleme katmanı.
// Bu katman SABİT coğrafi referans noktalarıdır (canlı trafik verisi değildir) ve öyle etiketlenir.
// Bağlam bilgileri genel kabul görmüş coğrafi/stratejik bilgilerdir; yaklaşık değerlerdir.

export const CHOKEPOINTS = [
  { id: 'istanbul', name: 'İstanbul Boğazı', en: 'Bosphorus', lat: 41.12, lon: 29.07, height: 60000, heading: 20,
    bounds: [28.95, 40.98, 29.20, 41.25],
    dims: 'Uzunluk ~31 km · en dar yer ~700 m (Anadoluhisarı–Rumelihisarı)',
    role: 'Karadeniz ile Marmara/Ege/Akdeniz arasındaki tek deniz geçidi. Montrö Sözleşmesi (1936) ile geçiş rejimi düzenlenir.',
    cargo: 'Ham petrol ve petrol ürünleri, tahıl (Karadeniz tahıl koridoru), genel kargo.', route: 'Karadeniz ↔ Akdeniz / dünya pazarları' },
  { id: 'canakkale', name: 'Çanakkale Boğazı', en: 'Dardanelles', lat: 40.22, lon: 26.40, height: 90000, heading: 40,
    bounds: [26.10, 40.00, 26.75, 40.45],
    dims: 'Uzunluk ~61 km · en dar yer ~1,2 km (Çanakkale–Kilitbahir)',
    role: 'Türk Boğazları sisteminin Ege giriş kapısı; İstanbul Boğazı ile birlikte Karadeniz\'in dünyaya tek çıkışını oluşturur.',
    cargo: 'Ham petrol, tahıl, konteyner ve dökme yük.', route: 'Ege/Akdeniz ↔ Marmara ↔ İstanbul Boğazı ↔ Karadeniz' },
  { id: 'suez', name: 'Süveyş Kanalı', en: 'Suez Canal', lat: 30.45, lon: 32.35, height: 260000, heading: 0,
    bounds: [32.25, 29.85, 32.60, 31.30],
    dims: 'Uzunluk ~193 km (Akdeniz–Kızıldeniz) · yapay, havuzsuz kanal',
    role: 'Avrupa ile Asya arasındaki en kısa deniz yolu; Ümit Burnu rotasına göre Asya–Avrupa seferini binlerce km kısaltır. Dünya deniz ticaretinin yaklaşık %12\'si.',
    cargo: 'Konteyner, ham petrol ve LNG, dökme yük.', route: 'Avrupa ↔ Asya (Hint Okyanusu)' },
  { id: 'hormuz', name: 'Hürmüz Boğazı', en: 'Strait of Hormuz', lat: 26.57, lon: 56.25, height: 220000, heading: 0,
    bounds: [55.80, 26.20, 56.80, 26.90],
    dims: 'En dar yer ~33–39 km · trafik ayrım şeması (TSS) ile iki yönlü geçiş',
    role: 'Basra Körfezi\'nin açık okyanusa tek çıkışı. Küresel petrol tüketiminin yaklaşık beşte biri ve önemli miktarda LNG (Katar) buradan geçer.',
    cargo: 'Ham petrol, petrol ürünleri, LNG.', route: 'Basra Körfezi ↔ Hint Okyanusu ↔ Asya / Avrupa' },
  { id: 'gibraltar', name: 'Cebelitarık Boğazı', en: 'Strait of Gibraltar', lat: 35.96, lon: -5.60, height: 140000, heading: 0,
    bounds: [-5.95, 35.75, -5.25, 36.15],
    dims: 'En dar yer ~14 km · uzunluk ~60 km',
    role: 'Akdeniz ile Atlas Okyanusu arasındaki tek doğal geçit; Akdeniz limanlarının okyanus ticaretine açıldığı kapı.',
    cargo: 'Konteyner, petrol/LNG, dökme yük, yoğun feribot trafiği.', route: 'Atlas Okyanusu ↔ Akdeniz ↔ Süveyş' },
  { id: 'malacca', name: 'Malakka Boğazı', en: 'Strait of Malacca', lat: 2.80, lon: 101.00, height: 700000, heading: 0,
    bounds: [98.30, 0.90, 104.20, 5.90],
    dims: 'Uzunluk ~800–900 km · en dar yer ~2,8 km (Singapur yakınında Phillips Kanalı)',
    role: 'Hint Okyanusu ile Pasifik arasındaki ana geçit; Doğu Asya\'nın petrol ve ticaret akışının büyük bölümü. Dünyanın en yoğun gemi geçişlerinden biri.',
    cargo: 'Ham petrol (Orta Doğu → Çin/Japonya/Kore), konteyner.', route: 'Hint Okyanusu ↔ Güney Çin Denizi ↔ Doğu Asya' },
  { id: 'panama', name: 'Panama Kanalı', en: 'Panama Canal', lat: 9.12, lon: -79.75, height: 150000, heading: 0,
    bounds: [-80.00, 8.85, -79.50, 9.40],
    dims: 'Uzunluk ~82 km · havuzlu (kilitli) kanal; 2016\'da genişletilmiş Neo-Panamax havuzları',
    role: 'Atlas ve Pasifik okyanuslarını birleştiren yapay su yolu; Güney Amerika\'yı dolaşma zorunluluğunu ortadan kaldırır. Geçişler kuraklık dönemlerinde tatlı su kısıtlarından etkilenebilir.',
    cargo: 'Konteyner, LNG/LPG, dökme yük, araç taşıyıcıları.', route: 'ABD Doğu Kıyısı ↔ Asya; ABD kıyıları arası' },
  { id: 'bab-el-mandeb', name: 'Babülmendep Boğazı', en: 'Bab el-Mandeb', lat: 12.60, lon: 43.33, height: 180000, heading: 0,
    bounds: [43.00, 12.30, 43.65, 12.95],
    dims: 'En dar yer ~26–30 km (Perim Adası ile iki kanal)',
    role: 'Kızıldeniz ile Aden Körfezi/Hint Okyanusu arasındaki güney kapısı; Süveyş rotasını kullanan tüm gemiler buradan geçer.',
    cargo: 'Konteyner, ham petrol, rafine ürünler, LNG.', route: 'Süveyş / Kızıldeniz ↔ Hint Okyanusu' },
  { id: 'dover', name: 'Dover Boğazı', en: 'Strait of Dover', lat: 51.02, lon: 1.48, height: 140000, heading: 0,
    bounds: [1.05, 50.80, 1.90, 51.25],
    dims: 'En dar yer ~33 km · dünyanın en yoğun trafik ayrım şemalarından biri',
    role: 'İngiliz Kanalı ile Kuzey Denizi arasındaki ana deniz yolu; Avrupa kıtası ile Birleşik Krallık liman trafiğinin kalbi.',
    cargo: 'Konteyner, Ro-Ro, petrol ürünleri, feribot.', route: 'Atlas Okyanusu ↔ Kuzey Denizi (Rotterdam / Antwerp / Hamburg)' },
  { id: 'good-hope', name: 'Ümit Burnu', en: 'Cape of Good Hope', lat: -34.36, lon: 18.47, height: 420000, heading: 0,
    bounds: [17.80, -35.00, 19.30, -33.80],
    dims: 'Açık okyanus geçiş koridoru · Süveyş/Kızıldeniz krizlerinde ana alternatif rota',
    role: 'Atlas ve Hint okyanusları arasındaki ana güney rotası; Süveyş veya Babülmendep aksamalarında küresel konteyner ve tanker trafiği buraya yönelir.',
    cargo: 'VLCC ham petrol tankerleri, konteyner, dökme yük.', route: 'Avrupa / Amerika ↔ Asya / Orta Doğu (Süveyş alternatifi)' },
];

export function createChokepointsLayer(ctx) {
  const { Cesium, scene, viewer } = ctx;
  let points = null, rings = null, labels = null, corridors = null;
  let enabled = false, entry = null, highlightRing = null;
  let liveRiskById = {};
  const byId = new Map(CHOKEPOINTS.map((c) => [c.id, c]));
  const pointById = new Map();
  const ringById = new Map();

  function applyLiveRiskColors() {
    for (const c of CHOKEPOINTS) {
      const r = liveRiskById[c.id];
      const css = r?.riskLevel === 'CRITICAL' ? '#ff3b5c' : r?.riskLevel === 'HIGH' ? '#ff8c00' : '#ffb300';
      const col = Cesium.Color.fromCssColorString(css);
      const pt = pointById.get(c.id);
      const rg = ringById.get(c.id);
      if (pt) pt.color = col;
      if (rg) rg.outlineColor = col.withAlpha(0.85);
    }
    ctx.requestRender();
  }

  function ingestMaritimeRisk(data) {
    if (!data?.chokepoints) return;
    liveRiskById = data.chokepoints;
    applyLiveRiskColors();
  }

  if (ctx.state?.geopolMaritime) ingestMaritimeRisk(ctx.state.geopolMaritime);
  ctx.bus?.on?.('geopol:maritime-security', ingestMaritimeRisk);

  function build() {
    if (points) return;
    points = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
    corridors = scene.primitives.add(new Cesium.PolylineCollection());
    rings = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    for (const c of CHOKEPOINTS) {
      const pos = Cesium.Cartesian3.fromDegrees(c.lon, c.lat);
      const id = { kind: 'm-choke', key: c.id };
      const pt = points.add({ position: pos, pixelSize: 9, color: Cesium.Color.fromCssColorString('#ffb300'), outlineColor: Cesium.Color.BLACK, outlineWidth: 1.5,
        disableDepthTestDistance: Number.POSITIVE_INFINITY, id });
      const rg = rings.add({ position: pos, pixelSize: 22, color: Cesium.Color.fromCssColorString('#ffb300').withAlpha(0.0),
        outlineColor: Cesium.Color.fromCssColorString('#ffb300').withAlpha(0.8), outlineWidth: 1.5, disableDepthTestDistance: Number.POSITIVE_INFINITY, id });
      pointById.set(c.id, pt);
      ringById.set(c.id, rg);
      const isCanakkale = c.id === 'canakkale';
      const isIstanbul = c.id === 'istanbul';
      labels.add({ position: pos, text: c.name.toLocaleUpperCase('tr-TR'), font: 'bold 11px sans-serif', fillColor: Cesium.Color.fromCssColorString('#ffd166'),
        outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: isCanakkale ? new Cesium.Cartesian2(-14, 12) : (isIstanbul ? new Cesium.Cartesian2(14, -10) : new Cesium.Cartesian2(14, 0)),
        horizontalOrigin: isCanakkale ? Cesium.HorizontalOrigin.RIGHT : Cesium.HorizontalOrigin.LEFT,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 4.5e6), id });
      const [w, s, e, n] = c.bounds;
      corridors.add({ positions: Cesium.Cartesian3.fromDegreesArray([w, s, e, s, e, n, w, n, w, s]), width: 1.2,
        material: Cesium.Material.fromType('PolylineDash', { color: Cesium.Color.fromCssColorString('#ffb300').withAlpha(0.7), dashLength: 12 }), id });
    }
    highlightRing = rings;
    applyLiveRiskColors();
  }

  function setVisible(on) { for (const c of [points, rings, labels, corridors]) if (c) c.show = on; ctx.requestRender(); }

  function flyToChoke(id) {
    const c = byId.get(id); if (!c) return;
    viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(c.lon, c.lat - (c.height / 111000) * 0.55, c.height),
      orientation: { heading: Cesium.Math.toRadians(c.heading || 0), pitch: Cesium.Math.toRadians(-55), roll: 0 }, duration: 2.0 });
  }

  function enable() { enabled = true; build(); setVisible(true); entry?.setCount(CHOKEPOINTS.length); entry?.setStatus('ok', 'BOĞAZLAR · ' + CHOKEPOINTS.length + ' stratejik geçit (sabit referans)', { reliabilityLabel: ctx.RELIABILITY.OPEN_DATA }); }
  function disable() { enabled = false; setVisible(false); entry?.setStatus('', 'BOĞAZLAR · kapalı'); }

  function init(_ctx, e) {
    entry = e;
    const wrap = document.querySelector('[data-layer-id="' + e.id + '"]');
    wrap?.querySelectorAll('[data-choke]').forEach((b) => b.addEventListener('click', async (ev) => {
      ev.preventDefault();
      if (!enabled) await ctx.registry.enable(e.id);
      const id = b.getAttribute('data-choke');
      flyToChoke(id);
      ctx.selection.select('m-choke', id);
    }));
  }

  const esc = (s) => ctx.escapeHtml(String(s ?? ''));
  function pick(kind, key) {
    if (kind !== 'm-choke') return null;
    const c = byId.get(key); if (!c) return null;
    const risk = liveRiskById[c.id] || ctx.state?.geopolMaritime?.chokepoints?.[c.id] || null;
    const rows = [
      ['Boyut', esc(c.dims)],
      ['Stratejik önem', esc(c.role)],
      ['Ana yükler', esc(c.cargo)],
      ['Ana rota', esc(c.route)],
      ['Merkez', c.lat.toFixed(3) + ', ' + c.lon.toFixed(3)],
    ];
    if (risk) {
      rows.push(['Canlı Risk Seviyesi', '<strong style="color:' + esc(risk.riskColor || '#ffd166') + '">' + esc(risk.riskLabelTr || risk.riskLevel) + '</strong> (UKMTO + US MARAD)']);
      rows.push(['UKMTO Olayları', 'Son 30 gün: <b>' + risk.ukmto30dCount + '</b> · Son 7 gün: <b>' + risk.ukmto7dCount + '</b>']);
      if (risk.latestIncident) {
        rows.push(['Son UKMTO Uyarısı', esc(risk.latestIncident.type + ' · ' + (risk.latestIncident.details || '').slice(0, 140))]);
      }
      if (risk.matchedAdvisories?.length) {
        rows.push(['Aktif MARAD Uyarıları', risk.matchedAdvisories.map((a) => '<a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + esc(a.code || a.title.slice(0, 42)) + ' ↗</a>').join(' · ')]);
      } else {
        rows.push(['Aktif MARAD Uyarıları', 'Eşleşen aktif uyarı yok']);
      }
    } else {
      rows.push(['Canlı Risk', 'UKMTO/MARAD korelasyonu yükleniyor…']);
    }
    rows.push(['Canlı AIS', 'Mevcut canlı AIS yalnızca Baltık\'ı kapsar (Digitraffic)']);
    rows.push(['Not', 'Coğrafi bağlam sabit referanstır; risk göstergeleri canlı UKMTO ve US MARAD verilerinden türetilir.']);
    return {
      kind: 'STRATEJİK GEÇİT · BOĞAZ/KANAL',
      title: c.name + ' (' + c.en + ')',
      sourceBadge: risk ? 'Referans + UKMTO/MARAD' : 'Coğrafi referans',
      reliabilityLabel: risk ? ctx.RELIABILITY.LIVE : ctx.RELIABILITY.OPEN_DATA,
      position: Cesium.Cartesian3.fromDegrees(c.lon, c.lat), range: c.height,
      rows,
    };
  }

  const btn = 'font:inherit;font-size:10px;background:transparent;border:1px solid var(--line);color:#ffd166;padding:2px 6px;cursor:pointer';
  return {
    init, enable, disable, pick,
    count: () => (enabled ? CHOKEPOINTS.length : 0),
    getPosition: (key) => { const c = byId.get(key); return c ? Cesium.Cartesian3.fromDegrees(c.lon, c.lat) : null; },
    search: (q) => {
      const ql = q.toLocaleLowerCase('tr-TR');
      return CHOKEPOINTS.filter((c) => c.name.toLocaleLowerCase('tr-TR').includes(ql) || c.en.toLowerCase().includes(ql))
        .map((c) => ({ label: c.name, hint: '⚓ stratejik geçit · ' + c.en, go: async () => { if (!enabled) await ctx.registry.enable('maritime-chokepoints'); flyToChoke(c.id); ctx.selection.select('m-choke', c.id); } }));
    },
    subHtml: '<div style="display:flex;flex-wrap:wrap;gap:4px">' + CHOKEPOINTS.map((c) => '<button type="button" data-choke="' + c.id + '" style="' + btn + '">' + c.name + '</button>').join('') + '</div>'
      + '<span>Sabit coğrafi referans + hızlı odak. Canlı gemi trafiği değildir.</span>',
  };
}
