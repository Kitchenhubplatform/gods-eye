// God's Eye View-Inspired Turkish & English Voice Globe Commands (Browser Web Speech API, zero API key).
const QUICK_PLACES = [
  { keys: ['istanbul', 'boğaz', 'bogaz'], lat: 41.0082, lon: 28.9784, alt: 14000, label: 'İstanbul' },
  { keys: ['ankara', 'başkent', 'baskent'], lat: 39.9334, lon: 32.8597, alt: 18000, label: 'Ankara' },
  { keys: ['izmir'], lat: 38.4237, lon: 27.1428, alt: 18000, label: 'İzmir' },
  { keys: ['antalya'], lat: 36.8969, lon: 30.7133, alt: 20000, label: 'Antalya' },
  { keys: ['akkuyu', 'mersin'], lat: 36.1444, lon: 33.5411, alt: 15000, label: 'Akkuyu NGS' },
  { keys: ['hürmüz', 'hurmuz', 'hormuz'], lat: 26.5667, lon: 56.25, alt: 180000, label: 'Hürmüz Boğazı' },
  { keys: ['süveyş', 'suveys', 'suez'], lat: 30.45, lon: 32.35, alt: 160000, label: 'Süveyş Kanalı' },
  { keys: ['karadeniz', 'black sea'], lat: 43.3, lon: 34.0, alt: 1200000, label: 'Karadeniz' },
  { keys: ['türkiye', 'turkiye', 'turkey'], lat: 39.0, lon: 35.2, alt: 1600000, label: 'Türkiye' },
  { keys: ['londra', 'london'], lat: 51.5074, lon: -0.1278, alt: 16000, label: 'Londra' },
  { keys: ['new york', 'manhattan'], lat: 40.7128, lon: -74.006, alt: 14000, label: 'New York' },
  { keys: ['tokyo'], lat: 35.6762, lon: 139.6503, alt: 18000, label: 'Tokyo' },
  { keys: ['dünya', 'dunya', 'global', 'küre', 'kure'], lat: 38.0, lon: 32.0, alt: 14000000, label: 'Küresel Görünüm' },
];

export function createVoiceCommands(ctx, deps = {}) {
  const { viewer, toast } = ctx;
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let rec = null;
  let listening = false;

  function runTranscript(raw) {
    const t = String(raw || '').trim().toLowerCase();
    if (!t) return;
    toast?.(`🎙 "${raw}"`);

    // 1. Sensor modes
    if (/(gece görüş|gece gorus|nvg|night vision)/.test(t)) { deps.sensorSync?.apply?.('nvg'); return; }
    if (/(termal|flir|ısı|isi)/.test(t)) { deps.sensorSync?.apply?.('flir'); return; }
    if (/(crt|retro)/.test(t)) { deps.sensorSync?.apply?.('crt'); return; }
    if (/(normal|filtreyi kapat|filtre kapat|sensör kapat|sensor kapat)/.test(t)) { deps.sensorSync?.apply?.('none'); return; }

    // 2. View & HUD modes
    if (/(odak|zen|hud gizle|temiz ekran)/.test(t)) { deps.sceneCtrls?.toggleZen?.(); return; }
    if (/(paylaş|paylas|sahne link|link kopyala)/.test(t)) { deps.sceneCtrls?.shareScene?.(); return; }
    if (/\b2d\b|iki boyut/.test(t)) { viewer.scene.morphTo2D(1.0); return; }
    if (/\b3d\b|üç boyut|uc boyut/.test(t)) { viewer.scene.morphTo3D(1.0); return; }
    if (/(siber|keşif|kesif|osint)/.test(t)) { deps.onOpenCyber?.(); return; }
    if (/(yakın temas|yakin temas|etraf|çevre tara|cevre tara)/.test(t)) { deps.onOpenNearby?.(); return; }

    // 3. Quick places
    for (const p of QUICK_PLACES) {
      if (p.keys.some((k) => t.includes(k))) {
        ctx.flyTo(p.lat, p.lon, p.alt);
        toast?.(`✈ ${p.label} konumuna uçuluyor`);
        return;
      }
    }

    // 4. Fallback: search registered OSINT layers (flights, satellites, quakes, cameras, cyber)
    const cleaned = t.replace(/(uç|uc|git|odaklan|takip et|aç|ac|göster|goster|bul)/g, '').trim();
    if (cleaned && deps.registry) {
      for (const layer of deps.registry.list?.() || []) {
        const hits = layer.search?.(cleaned);
        if (Array.isArray(hits) && hits.length) {
          const hit = hits[0];
          if (hit.lat != null && hit.lon != null) {
            ctx.flyTo(hit.lat, hit.lon, hit.alt || 80000);
            toast?.(`🎯 Bulundu: ${hit.label || cleaned}`);
            return;
          }
        }
      }
    }

    // 5. Fallback: open Command Palette pre-filled so user sees live matches
    deps.onOpenSearch?.(cleaned || raw);
  }

  function start() {
    if (!SpeechRec) {
      toast?.('Bu tarayıcı sesli komutu (Web Speech API) desteklemiyor — Chrome/Edge kullanın');
      return;
    }
    if (listening) { stop(); return; }
    try {
      rec = new SpeechRec();
      rec.lang = 'tr-TR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      listening = true;
      deps.onState?.(true);
      toast?.('🎙 Dinliyorum… ("İstanbul\'a uç", "Termal", "Odak modu", "Siber aç")');
      rec.onresult = (ev) => {
        const txt = ev.results?.[0]?.[0]?.transcript || '';
        if (txt) runTranscript(txt);
      };
      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed') toast?.('Mikrofon izni verilmedi');
        else if (ev.error !== 'no-speech') toast?.(`Sesli komut hatası: ${ev.error}`);
      };
      rec.onend = () => {
        listening = false;
        deps.onState?.(false);
      };
      rec.start();
    } catch {
      listening = false;
      deps.onState?.(false);
    }
  }

  function stop() {
    try { rec?.stop(); } catch {}
    listening = false;
    deps.onState?.(false);
  }

  return {
    supported: !!SpeechRec,
    isListening: () => listening,
    toggle: () => (listening ? stop() : start()),
    runTranscript,
  };
}
