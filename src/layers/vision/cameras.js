// Vision · Verified Public Live Cameras layer (Austin Open Data + verified ALLEYSONME & Caltrans .m3u8).
// Public cameras only — no face recognition, no license plate reading, no person tracking.
import { VERIFIED_HLS_CAMERAS, VERIFIED_AUSTIN_SEED } from './streams.js';

const AUSTIN_DIRECT_API = 'https://data.austintexas.gov/resource/b4k4-adkb.json?$limit=200&camera_status=TURNED_ON';
const NEAR = 2.5e5;

export function registerCamerasLayer(ctx, registry) {
  const { Cesium, scene, $, fmt, escapeHtml, toast, requestRender, RELIABILITY } = ctx;

  const camsById = new Map();
  let pts = null;
  let activeHls = null;
  let snapTimer = null;
  let lastMeta = { hls: 0, austin: 0, alleysonme: 0, caltrans: 0 };

  function pos(lat, lon, alt = 45) {
    return Cesium.Cartesian3.fromDegrees(lon, lat, alt);
  }

  function link(url, label) {
    return `<a target="_blank" rel="noopener" href="${escapeHtml(url)}">${escapeHtml(label)}</a>`;
  }

  function cleanupPlayer() {
    if (activeHls) {
      try { activeHls.destroy(); } catch { /* ignore */ }
      activeHls = null;
    }
    if (snapTimer) {
      clearInterval(snapTimer);
      snapTimer = null;
    }
  }

  async function mountInlineHls(videoEl, statusEl, url, title) {
    cleanupPlayer();
    if (!videoEl) return;
    let Hls = null;
    try { ({ default: Hls } = await import('hls.js')); } catch { /* offline chunk */ }
    if (Hls?.isSupported()) {
      const hls = new Hls({ lowLatencyMode: true, maxBufferLength: 18, enableWorker: true });
      activeHls = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (statusEl) statusEl.textContent = '● CANLI HLS AKIŞI';
        videoEl.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_, d) => {
        if (d.fatal) {
          if (statusEl) statusEl.textContent = 'Akış geçici olarak kapalı veya erişilemiyor.';
          try { hls.destroy(); } catch { /* ignore */ }
          if (activeHls === hls) activeHls = null;
        }
      });
      hls.loadSource(url);
      hls.attachMedia(videoEl);
    } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = url;
      videoEl.play().catch(() => {});
      if (statusEl) statusEl.textContent = '● CANLI HLS (Yerel Oynatıcı)';
    } else if (statusEl) {
      statusEl.textContent = 'Bu tarayıcı HLS video oynatmayı desteklemiyor.';
    }
  }

  async function fetchCamerasData() {
    const apiUrl = ctx.api('cameras?limit=200');
    if (apiUrl) {
      try {
        const res = await ctx.fetchWithRetry(apiUrl, {
          timeoutMs: 12000,
          retries: 1,
          cacheKey: 'vision-cameras-api',
          cacheTtlMs: 4 * 60 * 1000,
          source: 'vision-cameras',
          reliability: RELIABILITY.LIVE,
        });
        if (res.data?.cameras?.length) {
          return res.data;
        }
      } catch (err) {
        console.warn('[vision:cameras] /api/cameras fallback to direct open data:', err.message);
      }
    }

    // Direct open-data fallback (also used in VITE_STATIC mode)
    let austinCams = VERIFIED_AUSTIN_SEED;
    let austinLive = false;
    try {
      const rows = await ctx.fetchJSON(AUSTIN_DIRECT_API, {
        timeoutMs: 10000,
        retries: 1,
        cacheKey: 'vision-austin-direct',
        cacheTtlMs: 5 * 60 * 1000,
        source: 'austin-open-data',
        reliability: RELIABILITY.LIVE,
      });
      const parsed = [];
      for (const row of rows || []) {
        const coords = row?.location?.coordinates;
        const img = row?.screenshot_address;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        if (typeof img !== 'string' || !img.startsWith('https://cctv.austinmobility.io/')) continue;
        const lon = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        parsed.push({
          id: `austin-${row.camera_id || parsed.length}`,
          name: String(row.location_name || `Austin Camera #${row.camera_id || parsed.length}`).trim(),
          city: 'Austin, TX',
          country: 'ABD',
          lat,
          lon,
          image: img,
          kind: 'snapshot',
          source: 'City of Austin Open Data',
          sourceUrl: 'https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb',
        });
      }
      if (parsed.length) {
        austinCams = parsed;
        austinLive = true;
      }
    } catch { /* keep verified seed */ }

    const cameras = [...VERIFIED_HLS_CAMERAS, ...austinCams];
    return {
      ok: true,
      austinLive,
      counts: {
        total: cameras.length,
        hls: VERIFIED_HLS_CAMERAS.length,
        alleysonme: VERIFIED_HLS_CAMERAS.filter((c) => c.id.startsWith('al-')).length,
        caltrans: VERIFIED_HLS_CAMERAS.filter((c) => c.id.startsWith('cal-')).length,
        austin: austinCams.length,
      },
      cameras,
    };
  }

  function renderPoints(cameras) {
    if (!pts) {
      pts = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    } else {
      pts.removeAll();
    }
    camsById.clear();

    const hlsCol = Cesium.Color.fromCssColorString('#00ffaa');
    const snapCol = Cesium.Color.fromCssColorString('#ff4de6');
    const white = Cesium.Color.WHITE;
    const black = Cesium.Color.BLACK;

    for (const c of cameras) {
      if (!Number.isFinite(c.lat) || !Number.isFinite(c.lon)) continue;
      const isHls = c.kind === 'hls' && !!c.stream;
      pts.add({
        position: pos(c.lat, c.lon, 45),
        pixelSize: isHls ? 8 : 6,
        color: isHls ? hlsCol : snapCol,
        outlineColor: isHls ? white : black,
        outlineWidth: isHls ? 2 : 1,
        id: { kind: 'vision-cam', key: c.id },
        disableDepthTestDistance: NEAR,
      });
      camsById.set(c.id, c);
    }
    requestRender();
  }

  async function loadAndRender(entry) {
    entry.setStatus('idle', 'CANLI KAMERALAR · yükleniyor…');
    try {
      const payload = await fetchCamerasData();
      renderPoints(payload.cameras || []);
      lastMeta = payload.counts || {
        hls: (payload.cameras || []).filter((c) => c.kind === 'hls').length,
        austin: (payload.cameras || []).filter((c) => c.kind === 'snapshot').length,
      };
      entry.setCount(camsById.size);
      entry.setStatus(
        'ok',
        `KAMERA · ${fmt(lastMeta.hls)} canlı HLS + ${fmt(lastMeta.austin)} Austin açık veri`,
        { reliability: payload.austinLive === false ? RELIABILITY.OPEN_DATA : RELIABILITY.LIVE },
      );
      if (pts) pts.show = entry.enabled;
      requestRender();
    } catch (err) {
      entry.setStatus('err', `KAMERA · hata: ${err.message}`, { reliability: RELIABILITY.STALE });
      toast('Canlı kameralar yüklenemedi: ' + err.message);
    }
  }

  const entry = registry.registerLayer({
    id: 'vision-cameras',
    name: 'Doğrulanmış Canlı Kameralar',
    category: 'camera',
    color: '#00ffaa',
    sourceBadge: 'Austin · ALLEYSONME · Caltrans',
    reliabilityLabel: RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 10 * 60 * 1000,
    subHtml: '<span>Yeşil: canlı .m3u8 HLS · Pembe: Austin anlık kamera · Yüz/plaka tanıma yok</span>',

    async enable() {
      if (!pts) {
        await loadAndRender(entry);
      } else {
        pts.show = true;
        requestRender();
      }
    },

    disable() {
      if (pts) {
        pts.show = false;
        requestRender();
      }
      cleanupPlayer();
    },

    async refresh() {
      if (!entry.enabled) return;
      await loadAndRender(entry);
    },

    count() {
      return camsById.size;
    },

    getPosition(key) {
      const c = camsById.get(key);
      return c ? pos(c.lat, c.lon, 45) : null;
    },

    search(q) {
      const needle = q.toLowerCase();
      const hits = [];
      for (const c of camsById.values()) {
        const hay = `${c.name} ${c.city || ''} ${c.country || ''} ${c.source || ''}`.toLowerCase();
        if (hay.includes(needle)) {
          hits.push({
            kind: 'vision-cam',
            key: c.id,
            label: c.name,
            sub: `${c.city || c.country || ''} · ${c.kind === 'hls' ? 'CANLI HLS' : 'ANLIK'}`,
            position: pos(c.lat, c.lon, 45),
          });
          if (hits.length >= 12) break;
        }
      }
      return hits;
    },

    pick(kind, key) {
      if (kind !== 'vision-cam') return null;
      const c = camsById.get(key);
      if (!c) return null;

      const isHls = c.kind === 'hls' && !!c.stream;
      const bust = (u) => u + (u.includes('?') ? '&' : '?') + 't=' + Math.floor(Date.now() / 15000);

      const html = isHls
        ? `<div style="margin:0 0 8px">
            <video id="vision-cam-video" class="cam-img" controls playsinline autoplay muted style="min-height:150px;max-height:210px;background:#000"></video>
            <div id="vision-cam-status" style="font-size:10px;color:#00ffaa;margin:-4px 0 6px;letter-spacing:.08em">HLS akışı bağlanıyor…</div>
            <button id="vision-cam-popout" class="cam-live">▶ BÜYÜK OYNATICIDA AÇ</button>
          </div>`
        : `<img id="vision-cam-img" class="cam-img" alt="Canlı trafik kamerası" referrerpolicy="no-referrer" src="${escapeHtml(bust(c.image))}" />`;

      const rows = [
        ['Tür', isHls ? 'Canlı HLS (.m3u8)' : 'Anlık JPEG (15 sn)'],
        ['Konum', `${c.city ? `${escapeHtml(c.city)}, ` : ''}${escapeHtml(c.country || '')}`.trim() || '—'],
        ['Koordinat', `${c.lat.toFixed(4)}, ${c.lon.toFixed(4)}`],
        ['Kaynak', c.sourceUrl ? link(c.sourceUrl, c.source) : escapeHtml(c.source)],
        ['Gizlilik', 'Yalnızca halka açık kamera · Biyometrik/plaka analizi yok'],
      ];

      return {
        kind: isHls ? 'CANLI ŞEHİR/TRAFİK KAMERASI · HLS' : 'AÇIK VERİ TRAFİK KAMERASI · CCTV',
        title: c.name,
        sourceBadge: c.source,
        reliabilityLabel: RELIABILITY.LIVE,
        position: pos(c.lat, c.lon, 45),
        range: 2500,
        rows,
        html,
        after() {
          if (isHls) {
            const vid = $('vision-cam-video');
            const st = $('vision-cam-status');
            mountInlineHls(vid, st, c.stream, c.name);
            const pop = $('vision-cam-popout');
            if (pop) {
              pop.onclick = () => {
                if (ctx.extras?.play) ctx.extras.play(c.stream, c.name);
              };
            }
          } else if (c.image) {
            cleanupPlayer();
            const imgEl = $('vision-cam-img');
            snapTimer = setInterval(() => {
              const el = $('vision-cam-img');
              if (el) el.src = bust(c.image);
              else cleanupPlayer();
            }, 15000);
            if (imgEl) {
              imgEl.onerror = () => {
                imgEl.replaceWith(Object.assign(document.createElement('p'), {
                  className: 'cam-off',
                  textContent: 'Kamera görüntüsü şu an alınamıyor (geçici kesinti olabilir).',
                }));
              };
            }
          }
        },
      };
    },

    onDeselect() {
      cleanupPlayer();
    },
  });

  return entry;
}
