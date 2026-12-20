# GOD'S EYE — Platform Master Plan (Birleşik 3D/2D Küresel OSINT İzleme Platformu)

*Denetim tarihi: 20 Aralık 2026, ~06:25 (TSİ, UTC+3). Hedef repo: \`Kitchenhubplatform/gods-eye\` (yerel: \`/workspace/gods-eye\`, \`main\` = \`origin/main\` = \`2a26600\`).*
*Bu belge yalnızca plandır: hiçbir dal oluşturulmadı, push veya dağıtım yapılmadı.*

---

## 0. Yönetici özeti

- **GOD'S EYE** (\`/workspace/gods-eye\`): Vanilla JS + Vite 8 + **CesiumJS 1.140.0** ile yazılmış, Türkçe 3D küre. \`npm run build\` bugün sorunsuz geçti (1,5 sn). Canlı: **https://gods-eye-sand-two.vercel.app** ve **https://kitchenhubplatform.github.io/gods-eye/** (ikisi de HTTP 200). Katmanlar: uçuşlar, uydular, USGS depremleri, NASA EONET, Open-Meteo hava, RainViewer radar, İBB raylı sistem, Caltrans/Austin kameraları, denizaltı kabloları, PeeringDB veri merkezleri, TRT TV/radyo, haber bandı. **Yok:** denizcilik/AIS, AFAD/Kandilli, siber tehdit, 2D/3D geçişi, katman kayıt defteri (her katman \`index.html\` + \`main.js\`/\`extras.js\` içine elle bağlanmış).
- **Canlı bulgu:** Vercel \`/api/flights\` şu an **OpenSky'a ulaşamıyor** ("opensky: This operation was aborted") ve adsb.lol yedeğine düşüyor (9,4 sn, yalnızca İstanbul çevresinde 250 nm, 102 uçak). Aynı anda kutudan yapılan doğrudan OpenSky isteği 200 döndü (6.810 uçak) → sorun Vercel çıkış IP'sine özgü görünüyor.
- **OSIRIS C4ISR** (\`/workspace/osiris/app\`): React 18 + MapLibre GL 5.24 + Tailwind. \`harita\` ekranı MapLibre **globe** projeksiyonu kullanır; yalnızca USGS, EONET ve İBB raylı sistem canlıdır; CCTV, termal, hava ve deniz trafiği **simülasyondur** (\`demoData.ts\`). 26 Stitch tasarım ekranı (komuta merkezi, savaş odası, AIS, FIRMS, CCTV duvarı, siber/EW vb.) görsel olarak zengin ama **tamamı maket/demo veridir**; değerli olan kısım HUD tasarım dili, cam paneller, mobil alt sayfalar ve rozet sistemidir (CANLI / SİMÜLASYON / AÇIK VERİ).
- **Grok prototipleri** (\`/workspace/osiris/inspect\`):
  - **Shadow Cliff = "ALLEYSONME — Dünyayı gör. Ne olduğunu anla."**: Cesium tabanlı, Türkçe "MULTI-INT komuta merkezi". \`/api/live?kind=\` ile flights, quakes, sats, iss, radio, tkm (İBB kameraları), fires, osint, weather, news, events, finance, health, newspins, tvpins, eventpins, wxworld verisi çekiyor. Çok büyük bir kamera kataloğu var (114 host; skylinewebcams, YouTube canlı yayınları, canliseyir, İBB HLS, belediye kameraları), iptv-org açık yayınları, İETT SOAP filosu, boğaz/kanal "kilit" ön ayarları (Süveyş, Hürmüz, Cebelitarık…), sesli komut, Türk uyduları (TÜRKSAT 5A/5B/6A, GÖKTÜRK-1/2, İMECE) ve veri güvenilirlik etiketleri (DOĞRULANDI / GECİKMİŞ / TAHMİN / SİMÜLASYON / ESKİ).
  - **Tulip Terra = "NADIR · LIVE EARTH"**: Three.js / react-three-fiber ile gündüz/gece/bulut dokulu küre. Katmanlar: SATELLITES, AIRCRAFT (askeri olanlar "MIL AIRCRAFT"), QUAKES, ALERTS, LAUNCHES, CCTV. Kaynaklar USGS · GDACS · Launch Library · adsb.lol. Ayrıca sensör filtreleri (NORM/NVG/FLIR/CRT/TOON), "GOD MODE", LOCATE kutusu ("Austin, ISS, quake…"), şehir ön ayarları ve "CONTACTS 250 KM" yakınlık listesi var.
- **Doğrulanan uç noktalar:** 30'dan fazla ücretsiz kaynak bugün test edildi. Çalışanlar: adsb.lol (mil/ladd/point), adsb.fi mil, OpenSky (kutudan), CelesTrak, NOAA SWPC, Digitraffic AIS (yalnızca Baltık), TeleGeography, USGS, Kandilli+AFAD (orhanaydogdu aynası ve AFAD apiv2), EMSC, EONET, GDACS (events4app / RSS), Launch Library 2, FIRMS açık CSV, NASA EONET, Austin kameraları, TRT HLS, CISA KEV, Feodo, DShield, Spamhaus DROP, blocklist.de, Emerging Threats, CINS, IODA (from/until zorunlu). **Çalışmayanlar / dikkat:** airplanes.live (403, anahtar istiyor), URLhaus ve ThreatFox dosya dışa aktarımları (410, 21 Ekim 2026'dan beri Auth-Key gerekiyor), Cloudflare Radar (kimlik doğrulama istiyor), IODA \`/v2/alerts\` (404), GDACS \`geteventlist/MAP\` (eventtype parametresi olmadan 400), Caltrans ve İBB HLS (**bu kutudan TLS bağlantısı kurulamadı**; tarayıcıdan erişim ayrıca doğrulanmalı).

---

## 1. Mevcut durum denetimi

### 1.1 GOD'S EYE (\`/workspace/gods-eye\`)

| Öğe | Durum |
|---|---|
| Yığın | Vanilla JS (ESM), Vite ^8.3.5, \`vite-plugin-static-copy\` ^3.4.0, **cesium ^1.140.0** (kurulu 1.140.0), satellite.js ^5.0.0, hls.js ^1.7.3 (tembel yüklenir). Node >= 20.19 (kutuda v24.24.0). React/TS yok. |
| Betikler | \`dev\`, \`build\` (= \`vite build\` → \`dist/\`), \`preview\`, \`build:pages\` (\`VITE_STATIC=1 BASE_PATH=/gods-eye/\` → \`dist-pages/\`). **Test betiği yok.** |
| \`vercel.json\` | framework vite, buildCommand \`npm run build\`, output \`dist\`; \`/cesiumStatic/*\` için 1 yıl immutable önbellek. \`api/*.js\` Vercel Node fonksiyonları olarak otomatik yayınlanır. |
| \`vite.config.js\` | Cesium varlıklarını \`cesiumStatic\` altına kopyalar, \`CESIUM_BASE_URL\` tanımlar; \`localApi()\` eklentisi \`/api/<ad>\` isteklerini \`vite dev/preview\` içinde \`api/<ad>.js\` işleyicisine yönlendirir. |
| Git | \`main\` → \`origin/main\` (2a26600). Uzakta ayrıca \`gh-pages\`. \`gh\` → \`Kitchenhubplatform\` olarak girişli. Çalışma ağacı temiz. |

**Dosyalar**
- \`index.html\` (160 satır): yükleyici + WebGL/hata koruması; üst çubuk (marka, arama, UTC saati); sol panel bölümleri **KATMANLAR** (uçuş, uydu, deprem), **İSTİHBARAT** (EONET, hava, radar, raylı, kablolar, veri merkezleri, CCTV, haber bandı, TRT medya), **GÖRÜNÜM** (Gerçekçi/Taktik, 3D, gece ışıkları, sahne ön ayarları), **HARİTA** (altlık), **FİLTRE** (NVG/FLIR/CRT/Anime/Noir/Kar), **AKIŞ DURUMU**; bilgi paneli \`#info\`, HUD, medya oynatıcı, haber bandı.
- \`src/main.js\` (560): Viewer kurulumu (widget'lar kapalı, elipsoid arazi, LOW_POWER mobil modu, requestRenderMode), URL hash kamerası, seçim/bilgi paneli/takip, **uçuşlar** (\`/api/flights\`, statikte \`proxy.cors.dev\` üzerinden adsb.lol; ölü hesap ile akıcı hareket), **uydular** (proxy → doğrudan → \`public/tle/\` yedeği; SGP4; yörünge çizimi), **depremler** (USGS), arama/geokod (Nominatim → Photon), sahneler (OSIRIS'ten taşınmış), 1 sn'lik döngü. \`extras\` nesnesine \`info\`, \`onEmptyClick\`, \`onDeselect\` ile bağlanır.
- \`src/extras.js\` (364): EONET, RainViewer, Open-Meteo (şehirler + tıklanan nokta), İBB raylı sistem, CCTV (\`public/data/cctv.json\`), kablolar + iniş noktaları, veri merkezleri, TRT HLS oynatıcı, RSS haber bandı. \`recs\` sözlüğü tür → kayıt eşlemesi tutar.
- \`src/realism.js\` (212): altlıklar (Esri karanlık/uydu, OSM, ion varsa Bing), NASA Black Marble gece ışıkları, isteğe bağlı ion/Google 3D Tiles ve arazi, gerçek zamanlı güneş.
- \`src/mgrs.js\` (35): MGRS/DMS dönüşümü. \`src/style.css\` (120 satır blok; HUD stilleri).
- \`api/_util.js\`: \`send\`, \`query\`, \`fetchWithTimeout\`. \`api/flights.js\`: OpenSky → adsb.lol \`/v2/point/{lat}/{lon}/250\` yedeği; satırlar \`[icao24, callsign, ülke, lon, lat, altM, yerde, velMs, rota, dikeyMs, squawk, tip, tescil]\`; s-maxage 10. \`api/tle.js\`: CelesTrak grup izin listesi, 2 saat CDN önbelleği. \`api/quakes.js\`: USGS akış izin listesi. \`api/news.js\`: BBC Türkçe / TRT Haber RSS. \`api/health.js\`.
- \`scripts/fetch-static-data.mjs\`: Caltrans + Austin → \`cctv.json\` (4.253 kamera: 3.430 Caltrans, 823 Austin), TeleGeography kablolar/iniş noktaları, PeeringDB.
- \`public/\`: \`data/*\`, \`tle/{visual,active}.txt\`, PWA manifest + \`sw.js\` (v2; \`/api\` ve dış kaynaklar önbelleğe alınmaz).
- \`deploy-args.json\`: eski bir Vercel dağıtım isteği gövdesi (çalışma zamanıyla ilgisi yok).

**Mimari sonucu:** Katmanlar merkezi bir kayıt defteri olmadan doğrudan DOM kimliklerine (\`l-*\`, \`feed-*\`, \`n-*\`) bağlı. Tıklama \`picked.id.kind\` ile dağıtılıyor. Beş uzmanın paralel çalışabilmesi için **önce küçük bir çekirdek (katman kayıt defteri + ortak bağlam)** eklenmeli; aksi halde herkes \`index.html\`, \`main.js\` ve \`extras.js\` üzerinde çakışır.

### 1.2 OSIRIS (\`/workspace/osiris\`)

- \`app/\`: Vite 5 + React 18 + TS + Tailwind; maplibre-gl ^5.24, three ^0.160, hls.js; fontlar Orbitron / Rajdhani / Chakra Petch / JetBrains Mono / Share Tech Mono; Material Symbols. Hash yönlendirici (\`lib/router.ts\`), ekran kayıt defteri (\`lib/registry.ts\`, \`generated/registry.json\`), tasarım ekranlarını sandbox içinde gösteren \`DesignScreen\`.
- Kabuk: \`Sidebar\`, \`TopBar\`, \`StatusBar\`, \`MobileChrome\` (mobil alt gezinme + grup alt menüsü). Testler: \`tests/verify.mjs\`, \`pwa-mobile.test.mjs\` (çıktı: tüm kontroller PASS).
- \`src/gods-eye/GodsEye.tsx\` (MapLibre, \`projection: globe\`): katmanlar cctv, thermal, air, sea (**sim**), quakes (USGS 2.5_day, **canlı**), eonet (**canlı**), rail (İBB, **açık veri**); paneller tv, radio, transport, weather, intel (**sim**); altlıklar Esri uydu, uydu+etiket, CARTO karanlık, OSM; ön ayarlar NORMAL/CRT/NVG/FLIR/ANİME/NOIR/KAR; pin seyreltme (declutter), cam çekmeceler, mobil FAB + alt sayfa.
- \`Panels.tsx\`: Badge (sim/live/open/ext), FloatPanel, TvPanel, RadioPanel, TransportPanel, WeatherPanel, IntelPanel, CamPopup.
- 26 Stitch ekranı (\`src/generated/screens\`, \`src-designs/\`): genel komuta, savaş odası, yörünge füzyonu, kriz merkezi, AIS deniz, FIRMS termal, CCTV harita/duvar/radar/PTZ, YOLO/ANPR/alarm, siber EW/SIGINT, radyo-haber, 3D arazi vb. **Hepsi maket**; içerdikleri anahtarlar "DEMO-" yer tutucudur, gerçek veri yoktur.
- **Taşınmaya değer:** cam panel (glass) görünümü, katman/panel seçici çekmecesi, mobil alt sayfa ve FAB, kaynak rozetleri, sahne ön ayarları, HUD tipografisi, medya duvarı ızgarası fikri, "İstihbarat akışı" paneli (gerçek olaylarla beslenmek şartıyla).
- **Taşınmaması gereken:** simüle uçak/gemi/CCTV/termal verileri, ANPR/plaka, yüz/kişi analitiği, sahte "API anahtarı" gösterimleri, saldırı/harekât senaryoları.

### 1.3 Grok prototipleri (\`/workspace/osiris/inspect\`)

| Prototip | Teknoloji | Özellikler / fikirler |
|---|---|---|
| **ALLEYSONME** (shadow-cliff-terra-plaza.grok.me) | Cesium (yerel \`/cesium/\`), kendi \`/api/live\`, \`/api/hls\`, \`/api/tiles/{osm,sat,labels,g}\`, \`/api/skyline\`, \`/api/tts\` sunucu uçları | Başlangıç kartları: İstanbul Boğazı, İstanbul MOBESE, Dünya TV, Canlı uçuşlar; Dünya nabzı, Global webcam, Dünya kameraman, Canlı kontroller. Katmanlar: uçuş, gemi, İETT otobüs, deprem, yangın, hava, haber pinleri, TV pinleri, radyo, ISS, Türk uyduları. Boğaz/kanal kilitleri. Sesli komut / doğal dil ("…e nasıl giderim"). Veri durumu etiketleri. Kamera analitiği (OpenCV hareket/kişi; "yüz ID yok, plaka OCR yok" ilkesi). |
| **NADIR · LIVE EARTH** (tulip-terra-cosmic-lilac.grok.me) | Three.js r186 + R3F, TanStack Start sunucu fonksiyonu | Minimal HUD: VISION filtreleri, LAYERS sayaçları (uydu 100, uçak 440, deprem 35, uyarı 48, fırlatma 8, CCTV 8), LOCATE, GOD MODE, "CONTACTS 250 KM", şehir kısayolları (AUS/IST/LON…). Austin kamera görüntüleri. |

**Taşınmaya değer:** güvenilirlik etiketleri, boğaz/kanal ön ayarları, Türk uydu vurgusu, fırlatma katmanı (Launch Library), askeri uçak vurgusu, 250 km yakınlık listesi, LOCATE komut kutusu, minimal NADIR HUD estetiği.

---

## 2. Doğrulanmış canlı OSINT uç noktaları

Yöntem: kutudan \`curl -sS -L --compressed -m 8\` (bazıları 20–25 sn ile tekrarlandı), 20.12.2026 ~06:24–06:27 TSİ. "CORS" = tarayıcıdan doğrudan çağrılabilir mi (\`Origin: https://gods-eye-sand-two.vercel.app\`).

### 2.1 Havacılık ve uzay
| Kaynak | URL | Sonuç | CORS | Not |
|---|---|---|---|---|
| adsb.lol askeri | https://api.adsb.lol/v2/mil | **200**, 58 uçak | Hayır | Proxy gerekir |
| adsb.lol LADD | https://api.adsb.lol/v2/ladd | **200**, 161 uçak | Hayır | |
| adsb.lol nokta | https://api.adsb.lol/v2/point/41.0/29.0/250 | **200**, 99 uçak | Hayır | Mevcut yedek |
| adsb.fi askeri | https://opendata.adsb.fi/api/v2/mil | **200**, 51 uçak | – | Ek yedek |
| airplanes.live askeri | https://api.airplanes.live/v2/mil | **403** "Missing or invalid API key" | – | Kullanma |
| OpenSky | https://opensky-network.org/api/states/all | **200**, 6.810 durum (kutudan) | Yalnız kendi kaynağı | **Vercel'den zaman aşımı** → canlı sitede adsb.lol'a düşüyor |
| CelesTrak | https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=tle | **200** | Evet (*) | 2 saatten sık indirme 403; önbellek şart |
| NOAA SWPC Kp | https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json | **200** | Evet (*) | Ek: \`/json/planetary_k_index_1m.json\` 200, \`/products/alerts.json\` 200 |
| Launch Library 2 | https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=10&mode=list | **200**, 474 yaklaşan | Evet (*) | Ücretsiz katmanda saatlik istek sınırı var → önbellekle |

### 2.2 Denizcilik ve altyapı
| Kaynak | URL | Sonuç | CORS | Not |
|---|---|---|---|---|
| Digitraffic AIS konumları | https://meri.digitraffic.fi/api/ais/v1/locations (\`Accept-Encoding: gzip\`) | **200**, 852 gemi (GeoJSON) | Evet (*) | **Yalnızca Baltık/Finlandiya** (lon 15,7–32,5; lat 57,6–65,8). \`Digitraffic-User\` başlığı önerilir |
| Digitraffic AIS gemi bilgisi | https://meri.digitraffic.fi/api/ais/v1/vessels | **200**, 809 kayıt | Evet | Ad, tip, hedef, draft |
| TeleGeography kablolar | https://www.submarinecablemap.com/api/v3/cable/cable-geo.json | **200**, 735 | – | Zaten paketli |
| TeleGeography iniş noktaları | https://www.submarinecablemap.com/api/v3/landing-point/landing-point-geo.json | **200**, 1.930 | – | Zaten paketli |
| PeeringDB | https://www.peeringdb.com/api/fac | **200** | – | Zaten paketli |

Küresel, anahtarsız ve ücretsiz canlı AIS bulunamadı (aisstream.io WebSocket anahtar ister). Türkiye/Boğaz için canlı gemi verisi ancak kullanıcı bir anahtar sağlarsa mümkün; aksi halde katman "Baltık canlı AIS" olarak açıkça etiketlenmeli.

### 2.3 Deprem, afet, yangın, hava
| Kaynak | URL | Sonuç | CORS | Not |
|---|---|---|---|---|
| USGS | https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson | **200**, 47 | Evet (*) | |
| Kandilli (ayna) | https://api.orhanaydogdu.com.tr/deprem/kandilli/live | **200**, 50 | Evet (*) | Üçüncü taraf ayna; \`result[].geojson.coordinates\`, \`mag\`, \`depth\`, \`date_time\` |
| AFAD (ayna) | https://api.orhanaydogdu.com.tr/deprem/afad/live | **200**, 50 | Evet | Aynı biçim |
| AFAD resmi | https://deprem.afad.gov.tr/apiv2/event/filter?start=…&end=…&minmag=2 | **200**, 73 | **Hayır** | Proxy gerekir; parametresiz istek 302 |
| Kandilli resmi liste | http://www.koeri.boun.edu.tr/scripts/lst0.asp | **200** HTML | Hayır | Sabit genişlikli metin; ayrıştırma gerekir |
| EMSC | https://www.seismicportal.eu/fdsnws/event/1/query?limit=50&format=json | **200**, 50 | Evet (*) | |
| NASA EONET | https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=50 | **200**, 50 | Evet (*) | content-type rss+xml dese de gövde JSON |
| GDACS events4app | https://www.gdacs.org/gdacsapi/api/events/geteventlist/events4app | **200**, 100 (83 yangın, 16 deprem, 1 sel) | Evet (*) | Önerilen GDACS yolu |
| GDACS RSS | https://www.gdacs.org/xml/rss.xml | **200** | – | 885 KB |
| GDACS MAP | https://www.gdacs.org/gdacsapi/api/events/geteventlist/MAP | **400** "Eventtype is required" | – | \`?eventtype=EQ\` ile 200; tek tür |
| FIRMS MODIS 24s | https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/csv/MODIS_C6_1_Global_24h.csv | **200**, 10.799 satır, 822 KB | Hayır | Anahtarsız açık CSV; proxy + inceltme |
| FIRMS VIIRS NOAA-20 / NOAA-21 | …/noaa-20-viirs-c2/csv/J1_VIIRS_C2_Global_24h.csv · …/noaa-21-viirs-c2/csv/J2_VIIRS_C2_Global_24h.csv | **200**, ~8–9 MB | Hayır | Büyük; sunucuda süzülmeli |
| FIRMS VIIRS SNPP | …/suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_Global_24h.csv | 200 ama **boş** (yalnız başlık) | – | Kullanma |
| RainViewer | https://api.rainviewer.com/public/weather-maps.json | **200** | Evet (*) | |
| Open-Meteo | https://api.open-meteo.com/v1/forecast?… | **200** | Evet (*) | |
| NWS uyarıları (ABD) | https://api.weather.gov/alerts/active?status=actual&message_type=alert | **200** GeoJSON | – | |
| MeteoAlarm TR | https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-turkey | **404** | – | Kullanma |
| GDELT geo | https://api.gdeltproject.org/api/v2/geo/geo?… | zaman aşımı / 404 | – | Güvenilmez |

### 2.4 Kameralar ve medya
| Kaynak | URL | Sonuç | Not |
|---|---|---|---|
| Austin Open Data | https://data.austintexas.gov/resource/b4k4-adkb.json?$limit=5 | **200** | CORS * |
| Austin görüntü | https://cctv.austinmobility.io/image/674.jpg | **200** image/jpeg | |
| Caltrans CWWP2 | https://cwwp2.dot.ca.gov/data/d4/cctv/cctvStatusD04.json | **Bağlantı hatası** (TLS beklenmedik EOF; 8 sn) | Görüntü URL'leri de aynı. Kutudan erişilemiyor; tarayıcıdan test edilmeli, proxy'ye alınmalı |
| İBB HLS | https://hls.ibb.gov.tr/tkm1/hls/269.stream/playlist.m3u8 | **Bağlantı hatası** (TLS EOF) | Shadow Cliff kataloğunda 47 İBB HLS bağlantısı var; erişim ayrıca doğrulanmalı |
| TRT Haber HLS | https://tv-trthaber.medya.trt.com.tr/master.m3u8 | **200** | CORS * |

### 2.5 Siber tehdit ve internet kesintileri
| Kaynak | URL | Sonuç | CORS | Not |
|---|---|---|---|---|
| CISA KEV | https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json | **200**, 1.861 CVE (katalog 2026.12.18) | Hayır | Konumsuz; panel/zaman çizelgesi için |
| Feodo Tracker | https://feodotracker.abuse.ch/downloads/ipblocklist_recommended.json | **200**, yalnız 1 kayıt | Hayır | \`ipblocklist.json\` 200, birkaç kayıt; zayıf ama çalışıyor |
| URLhaus | https://urlhaus.abuse.ch/downloads/csv_recent/ | **410** | – | 21.10.2026'dan beri Auth-Key gerekiyor |
| ThreatFox | https://threatfox.abuse.ch/export/csv/recent/ | **410** | – | Aynı; Auth-Key gerekiyor |
| IODA | https://api.ioda.inetintel.cc.gatech.edu/v2/alerts | **404** | – | Yanlış yol |
| IODA (doğru) | https://api.ioda.inetintel.cc.gatech.edu/v2/outages/alerts?from=<unix>&until=<unix>&limit=500 | **200**, 500 uyarı (asn/geoasn/region/country) | Evet (origin yansıtılır) | \`from\`/\`until\` zorunlu |
| Cloudflare Radar | https://api.cloudflare.com/client/v4/radar/annotations/outages | **400** kimlik doğrulama eksik | – | Anahtar gerekir |
| DShield | https://isc.sans.edu/api/topips/records/10?json | **200** | Evet (*) | |
| Spamhaus DROP | https://www.spamhaus.org/drop/drop_v4.json | **200**, 1.764 satır | Hayır | |
| blocklist.de | https://lists.blocklist.de/lists/all.txt | **200**, 27.362 IP | – | |
| Emerging Threats | https://rules.emergingthreats.net/blockrules/compromised-ips.txt | **200**, 1.821 | – | |
| CINS Army | https://cinsscore.com/list/ci-badguys.txt | **200**, 15.000 | – | |
| Tor çıkışları | https://check.torproject.org/torbulkexitlist | **200**, 1.351 | – | |
| SSLBL | https://sslbl.abuse.ch/blacklist/sslipblacklist.json | **404** | – | |

Konumlandırma: IP listeleri haritaya ancak IP→ülke/ASN eşlemesiyle konabilir; Faz 1'de ülke bazlı toplama IODA uyarılarıyla (ülke/ASN kodu içerir) yapılmalı, IP listeleri panelde sayı/özet olarak gösterilmeli.

Ham yanıt örnekleri: \`/workspace/gods-eye-audit/probe/*.body\`.

---

## 3. Birleşik mimari (Cesium 3D + 2D)

**Karar:** Tek motor **CesiumJS**. 2D için Cesium \`scene.morphTo2D()\` / \`morphToColumbusView()\` kullanılır. Böylece tüm mevcut primitive'ler (Billboard/Point/Polyline koleksiyonları) iki modda da çalışır ve ikinci bir harita motorunun paket boyutu (~1 MB MapLibre) ve çift katman bakımı önlenir. MapLibre, OSIRIS'teki 2D vektör deneyimi istenirse Faz 3'te ayrı, tembel yüklenen bir görünüm olarak değerlendirilebilir.

### 3.1 Çekirdek (World tarafından Faz 0'da eklenir)
\`\`\`
src/core/context.js    // createContext(): { Cesium, viewer, scene, LOW_POWER, STATIC, BASE, $, fmt, escapeHtml,
                       //   toast, requestRender, api(path) → STATIC ise null, fetchJSON, fetchText }
src/core/registry.js   // registerLayer({ id, group, title, icon, defaultOn, mobileDefault, refreshMs,
                       //   init(ctx), enable(), disable(), pick(kind,key) → info, search(q) → [] , count() })
                       // panel bölümlerini (group: 'aviation'|'space'|'maritime'|'infra'|'seismic'|'disaster'|
                       // 'weather'|'camera'|'media'|'cyber') ve AKIŞ DURUMU satırlarını kendisi üretir
src/core/selection.js  // tek tıklama dağıtıcısı: scene.pick → id.kind → ilgili katmanın pick()'i → #info
src/core/viewmode.js   // 3D / 2D / Columbus geçişi, kamera konumunu korur, URL hash'e &m=2d yazar
src/core/net.js        // zaman aşımı, tekrar deneme, "son iyi veri" önbelleği, güvenilirlik etiketi
src/ui/hud.css         // OSIRIS cam panelleri, rozetler (CANLI / GECİKMİŞ / ESKİ / AÇIK VERİ / SİMÜLASYON)
src/layers/<ad>/…      // her uzman kendi klasörü
api/_lib/              // ortak proxy yardımcıları (izin listesi, önbellek başlıkları, gzip)
\`\`\`
- Mevcut katmanlar (uçuş, uydu, deprem → \`main.js\`; diğerleri → \`extras.js\`) Faz 0'da davranış değiştirilmeden kayıt defterine bağlanır; sahipleri sonraki fazlarda kendi klasörlerine taşır.
- \`index.html\` içine her grup için boş \`<section data-group="…">\` konur; katman satırları kayıt defterinden üretilir. Uzmanlar \`index.html\`'e dokunmaz.
- Statik (GitHub Pages) sürüm için her katman ya CORS açık kaynağı doğrudan çağırır ya da paketli veriye düşer; CORS olmayan kaynaklar yalnızca Vercel \`/api\` üzerinden gelir.

### 3.2 Sunucu tarafı kuralı
- Yeni proxy'ler **izin listeli** olur (açık proxy yok): \`api/<alan>.js\` yalnızca kendi kaynaklarını bilir.
- Önbellek: canlı izler 10–30 sn, deprem 60 sn, afet/yangın 10–30 dk, TLE/fırlatma 2 saat, KEV 6 saat.
- Büyük CSV'ler (FIRMS) sunucuda süzülür/inceltir ve GeoJSON'a çevrilir.
- OpenSky sorunu: \`api/flights.js\` küresel görünümde adsb.lol yerine birden çok adsb.lol/adsb.fi bölge sorgusunu birleştirebilir veya \`/api/flights?scope=global\` ekleyebilir (AeroSat).

### 3.3 Arayüz hedefi
- Üst çubukta **3D | 2D** anahtarı; sol panel gruplu katmanlar; sağda bilgi paneli + "250 km yakın temaslar"; altta olay zaman çizelgesi/akış (deprem, afet, kesinti, haber); mobil için OSIRIS tarzı alt sayfa.
- Her katmanda kaynak adı + son güncelleme + güvenilirlik rozeti. Simüle veri hiçbir yerde gerçek gibi gösterilmez.

---

## 4. Ekip, dosya sahipliği ve Faz 1 görevleri

**World (lider):** \`src/core/*\`, \`src/main.js\`, \`index.html\`, \`src/style.css\`, \`vite.config.js\`, \`vercel.json\`, \`package.json\`, \`public/sw.js\`, \`api/_util.js\`, birleştirme ve dağıtım.

| Ajan | Sahip olduğu dosyalar | Devraldığı mevcut kod |
|---|---|---|
| **AeroSat** | \`src/layers/aviation/**\`, \`src/layers/space/**\`, \`api/flights.js\`, \`api/tle.js\`, \`api/space.js\`, \`public/tle/*\` | \`main.js\` uçuş + uydu bölümleri |
| **Maritime** | \`src/layers/maritime/**\`, \`src/layers/infra/**\`, \`api/ais.js\`, \`public/data/{cables.geojson,landing-points.json,datacenters.json,ports.json}\` | \`extras.js\` kablo + veri merkezi bölümleri |
| **GeoWatch** | \`src/layers/seismic/**\`, \`src/layers/disaster/**\`, \`src/layers/weather/**\`, \`api/quakes.js\`, \`api/seismic.js\`, \`api/disaster.js\`, \`api/firms.js\` | \`main.js\` deprem; \`extras.js\` EONET, hava, radar |
| **Vision** | \`src/layers/camera/**\`, \`src/layers/transit/**\`, \`src/layers/media/**\`, \`api/cams.js\`, \`api/news.js\`, \`api/hls.js\`, \`public/data/{cctv.json,cams-tr.json,ibb-*.geojson}\`, \`scripts/fetch-static-data.mjs\` | \`extras.js\` CCTV, raylı, TRT, haber bandı |
| **CyberOps** | \`src/layers/cyber/**\`, \`src/ui/**\` (hud.css, paneller, zaman çizelgesi, 3D/2D düğmesi görünümü), \`api/cyber.js\`, \`api/outages.js\` | Görünüm/filtre bölümü, OSIRIS HUD tasarımı |

Ortak dosyaya değişiklik gerekiyorsa uzman bunu World'e istek olarak iletir, kendisi düzenlemez.

### Faz 0 — World (uzmanlar başlamadan)
1. \`src/core/{context,registry,selection,net}.js\` ekle; mevcut katmanları kayıt defterine bağla (görsel değişiklik yok).
2. \`index.html\`'e grup bölümleri ve 3D/2D düğmesi yuvası ekle.
3. \`npm run build\` + \`npm run build:pages\` yeşil; \`main\`'e al.

### Faz 1 — AeroSat (Havacılık ve Uzay) · \`feat/aerosat\`
1. Uçuş katmanını \`src/layers/aviation/\` altına taşı; küresel kapsam için OpenSky zaman aşımını 4 sn'ye indir, başarısızsa adsb.lol \`/v2/point\` sorgularını birkaç merkez için birleştir (ör. Avrupa, Orta Doğu, Kuzey Amerika, Doğu Asya) — istek sayısını ve önbelleği makul tut.
2. **Askeri uçak** alt katmanı: \`/api/flights?kind=mil\` → adsb.lol \`/v2/mil\` (yedek adsb.fi); farklı simge/renk, bilgi panelinde tip ve tescil.
3. **LADD** alt katmanı (isteğe bağlı): \`/v2/ladd\`.
4. Uçak izi (seçili uçağın geçmiş konumları, istemci tarafında biriktirilir).
5. Uzay: uydu katmanını \`src/layers/space/\` altına taşı; **Türk uyduları** hızlı filtresi (TÜRKSAT 5A/5B/6A, GÖKTÜRK-1/2, İMECE) — \`active\` grubunda ada göre süz.
6. \`api/space.js\`: NOAA SWPC Kp + uyarılar (uzay havası göstergesi) ve Launch Library 2 yaklaşan fırlatmalar (2 saat önbellek) → fırlatma sahası işaretleri (NADIR fikri).
7. Kabul: askeri katman aç/kapa, küresel uçuş sayısı mevcut canlı değerden belirgin yüksek, mobil LOW_POWER'da ağır gruplar kapalı.

### Faz 1 — Maritime (Denizcilik ve Altyapı) · \`feat/maritime\`
1. \`api/ais.js\`: Digitraffic \`locations\` + \`vessels\` birleşimi (MMSI ile), gzip, \`Digitraffic-User\` başlığı, 30 sn önbellek; sadeleştirilmiş satırlar \`[mmsi, lon, lat, sog, cog, heading, navStat, ad, tip]\`.
2. \`src/layers/maritime/\`: yön gösteren gemi simgeleri, gemi tipine göre renk, bilgi paneli (ad, MMSI, hız, rota, hedef, draft). Etiket: **"Canlı AIS — Baltık/Finlandiya (Digitraffic)"**; küresel kapsama izlenimi verilmez.
3. İsteğe bağlı küresel AIS: yalnızca ortam değişkeni ile anahtar verilirse (aisstream) — anahtar yoksa özellik gizli.
4. Altyapı: kablo + iniş noktası + veri merkezi katmanlarını \`src/layers/infra/\` altına taşı; kablo arama; boğaz/kanal ön ayarları (İstanbul, Çanakkale, Süveyş, Hürmüz, Cebelitarık, Malakka) sahne listesine eklenmesi için World'e öner.
5. Limanlar için açık veri seti araştır (ör. World Port Index) — lisans uygunsa \`ports.json\`.

### Faz 1 — GeoWatch (Deprem TR/Küresel, Afet, Hava) · \`feat/geowatch\`
1. \`api/seismic.js\`: Kandilli + AFAD (orhanaydogdu aynası, CORS açık) + AFAD apiv2 (proxy) + EMSC + USGS → ortak biçim \`{id, src, mag, depth, lat, lon, time, place}\`; kaynak seçici: **Türkiye (Kandilli/AFAD)** / Küresel (USGS/EMSC). Ayna düşerse resmi kaynaklara geç.
2. Deprem katmanı: kaynak rozeti, büyüklüğe göre boyut, M≥4 için nabız halkası, son depremler listesi (zaman sıralı).
3. \`api/disaster.js\`: GDACS \`events4app\` (uyarı seviyesi yeşil/turuncu/kırmızı) + EONET; afet katmanı simgeleri türe göre.
4. \`api/firms.js\`: FIRMS MODIS 24s CSV → Türkiye + çevresi kutusu veya küresel inceltme → GeoJSON; termal nokta katmanı (OSIRIS FIRMS maketinin gerçek verili karşılığı).
5. Hava: mevcut Open-Meteo/RainViewer'ı \`src/layers/weather/\` altına taşı; NOAA SWPC Kp göstergesini AeroSat'tan gelen veriyle HUD'a bağlamak için arayüz tanımla.
6. Alt zaman çizelgesi için olay listesi üret (CyberOps'un \`src/ui/timeline\` bileşenine veri sağlar).

### Faz 1 — Vision (CCTV, Trafik, Ulaşım, Canlı Medya) · \`feat/vision\`
1. Kamera katmanını \`src/layers/camera/\` altına taşı; \`api/cams.js\` görüntü proxy'si (yalnız izin listeli hostlar: cwwp2.dot.ca.gov, cctv.austinmobility.io) — Caltrans'ın bu kutudan/Vercel'den erişilebilirliğini önce doğrula; erişilemiyorsa bilgi panelinde "kaynağa git" bağlantısı göster.
2. Türkiye kameraları: Shadow Cliff kataloğundaki **resmî/kamuya açık** kaynakları (İBB HLS \`hls.ibb.gov.tr\`, belediye kameraları) ayıkla; yalnızca resmî yayıncı kaynaklarını \`public/data/cams-tr.json\` içine al, üçüncü taraf toplayıcı siteleri (canliseyir vb.) alma. HLS erişimini test et; canlı HLS hls.js ile mevcut medya oynatıcıda açılır.
3. "Yakındaki kameralar" / radar yakınlık listesi (OSIRIS radar-cctv fikri, gerçek veriyle).
4. Medya duvarı: seçili kameraların 2×2 / 3×3 ızgarası (anlık görüntü, 30–60 sn yenileme).
5. Ulaşım: İBB raylı sistemi \`src/layers/transit/\` altına taşı.
6. Medya: TRT oynatıcı + haber bandını \`src/layers/media/\` altına taşı; RSS kaynaklarına izin listesiyle AA/NTV gibi açık RSS eklemeyi değerlendir.
7. İlkeler: yüz tanıma, plaka okuma, kişi takibi yok (ALLEYSONME'nin kendi ilkesi de buydu).

### Faz 1 — CyberOps (Siber, Kesintiler, Birleşik Arayüz) · \`feat/cyberops\`
1. \`api/outages.js\`: IODA \`/v2/outages/alerts?from&until\` (son 24 saat), ülke/ASN bazında toplama; ülke merkez koordinatlarıyla harita işaretleri (ülke ağırlık merkezi tablosu \`src/layers/cyber/countries.json\`).
2. \`api/cyber.js\`: CISA KEV (son eklenenler, üretici/ürün), Feodo, DShield en çok raporlanan IP'ler, Spamhaus DROP sayısı → özet panel.
3. \`src/layers/cyber/\`: internet kesintisi katmanı + "Siber Durum" paneli (KEV son 10, botnet C2 sayısı, en çok saldıran IP'ler). IP'leri haritada tek tek gösterme (konum doğruluğu düşük).
4. \`src/ui/\`: OSIRIS cam panel stili, kaynak rozetleri, güvenilirlik etiketleri, mobil alt sayfa; 3D/2D düğmesinin görünümü (mantık \`src/core/viewmode.js\`, World).
5. Olay zaman çizelgesi / birleşik akış bileşeni (deprem + afet + kesinti + haber), "250 km yakın temaslar" paneli.

---

## 5. Git / entegrasyon protokolü

1. Her uzman kendi dalında çalışır: \`feat/aerosat\`, \`feat/maritime\`, \`feat/geowatch\`, \`feat/vision\`, \`feat/cyberops\`. Dallar Faz 0 tamamlandıktan sonra \`main\`'den açılır.
2. Uzman yalnızca kendi dosyalarına yazar (Bölüm 4). \`src/layers/<ad>/index.js\` katmanı \`registerLayer\` ile kaydeder; World bu giriş dosyasını \`src/layers/index.js\` içinde içe aktarır (tek satır, yalnızca World).
3. Her uzman teslimden önce kendi dalında \`npm run build\` ve \`npm run build:pages\` çalıştırır, \`npm run preview\` ile katmanını açıp kapatır, tarayıcı konsolunda hata olmadığını kontrol eder.
4. World sırayla birleştirir: \`git checkout main && git merge --no-ff feat/<ad>\`; çakışma olursa ilgili uzmana geri gönderir.
5. Birleşim sonrası: \`npm install && npm run build\`; \`npm run preview\` üzerinde tüm katmanlar, 3D/2D geçişi ve mobil görünüm kontrol edilir; \`/api/*\` uçları yerelde denenir.
6. \`git push origin main\` (gh ile girişli \`Kitchenhubplatform\`). Vercel \`main\`'e push ile otomatik dağıtır; GitHub Pages için \`gh-pages\` güncellemesi mevcut akışa göre yapılır.
7. Canlı doğrulama: \`https://gods-eye-sand-two.vercel.app/\` ve yeni \`/api/*\` uçları için HTTP 200 + beklenen veri; \`/api/health\`.
8. Commit mesajları İngilizce veya Türkçe olabilir ama katman adını içermeli; hiçbir anahtar/token repoya yazılmaz (\`.env.local\` gitignore'da).

---

## 6. Riskler ve açık noktalar
- OpenSky Vercel'den erişilemiyor → küresel uçuş kapsamı için adsb.lol birleştirme gerekli.
- Caltrans ve İBB HLS bu kutudan TLS hatası veriyor; gerçek kullanıcı tarayıcılarında çalışıp çalışmadığı doğrulanmalı.
- Kandilli/AFAD için kullanılan orhanaydogdu API'si üçüncü taraf aynadır; resmi kaynaklar yedek olmalı.
- Canlı AIS yalnızca Baltık'ı kapsıyor; küresel/Türkiye AIS anahtar gerektirir.
- URLhaus/ThreatFox artık anahtar istiyor; abuse.ch Auth-Key sağlanırsa eklenebilir.
- TeleGeography verisi CC BY-NC-SA 3.0 (ticari olmayan); atıf korunmalı.
- Ana paket ~4,9 MB (gzip 1,36 MB); yeni katmanlar tembel yüklenmeli (\`import()\`).
- Grok.com sohbet geçmişi bu denetimde açılamadı; yalnızca kutudaki kaydedilmiş prototip kopyaları incelendi.
