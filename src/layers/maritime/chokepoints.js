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
];

export function createChokepointsLayer(ctx) {
  const { Cesium, scene, viewer } = ctx;
  let points = null, rings = null, labels = null, corridors = null;
  let enabled = false, entry = null, highlightRing = null;
  const byId = new Map(CHOKEPOINTS.map((c) => [c.id, c]));

  function build() {
    if (points) return;
    points = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
    corridors = scene.primitives.add(new Cesium.PolylineCollection());
    rings = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    for (const c of CHOKEPOINTS) {
      const pos = Cesium.Cartesian3.fromDegrees(c.lon, c.lat);
      const id = { kind: 'm-choke', key: c.id };
      points.add({ position: pos, pixelSize: 9, color: Cesium.Color.fromCssColorString('#ffb300'), outlineColor: Cesium.Color.BLACK, outlineWidth: 1.5,
        disableDepthTestDistance: Number.POSITIVE_INFINITY, id });
      rings.add({ position: pos, pixelSize: 22, color: Cesium.Color.fromCssColorString('#ffb300').withAlpha(0.0),
        outlineColor: Cesium.Color.fromCssColorString('#ffb300').withAlpha(0.8), outlineWidth: 1.5, disableDepthTestDistance: Number.POSITIVE_INFINITY, id });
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
    return {
      kind: 'STRATEJİK GEÇİT · BOĞAZ/KANAL',
      title: c.name + ' (' + c.en + ')',
      sourceBadge: 'Coğrafi referans',
      reliabilityLabel: ctx.RELIABILITY.OPEN_DATA,
      position: Cesium.Cartesian3.fromDegrees(c.lon, c.lat), range: c.height,
      rows: [
        ['Boyut', esc(c.dims)],
        ['Stratejik önem', esc(c.role)],
        ['Ana yükler', esc(c.cargo)],
        ['Ana rota', esc(c.route)],
        ['Merkez', c.lat.toFixed(3) + ', ' + c.lon.toFixed(3)],
        ['Canlı AIS', 'Bu geçitte canlı gemi verisi yok — mevcut canlı AIS yalnızca Baltık\'ı kapsar (Digitraffic)'],
        ['Not', 'Bağlam bilgileri yaklaşık, genel kabul görmüş değerlerdir; canlı trafik sayımı değildir.'],
      ],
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
