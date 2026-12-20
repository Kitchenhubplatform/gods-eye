// Vision · Enriched Global & Turkish Live News TV / Radio streams + automated HLS health-check filter.
import { VERIFIED_BROADCAST_STREAMS, FILTERED_BROKEN_STREAMS, checkBroadcastHealth } from './streams.js';

const NEAR = 2.5e5;

export function registerMediaLayer(ctx, registry) {
  const { Cesium, scene, $, escapeHtml, toast, requestRender, RELIABILITY } = ctx;

  let activeStreams = [...VERIFIED_BROADCAST_STREAMS];
  let brokenStreams = [...FILTERED_BROKEN_STREAMS];
  let pts = null;
  let inlineHls = null;
  let healthRunning = false;

  function pos(lat, lon, alt = 60) {
    return Cesium.Cartesian3.fromDegrees(lon, lat, alt);
  }

  function link(url, label) {
    return `<a target="_blank" rel="noopener" href="${escapeHtml(url)}">${escapeHtml(label)}</a>`;
  }

  function cleanupInline() {
    if (inlineHls) {
      try { inlineHls.destroy(); } catch { /* ignore */ }
      inlineHls = null;
    }
  }

  function populateMediaSelect(streams) {
    const sel = $('media-select');
    if (!sel) return;
    const prev = sel.value;
    const groups = new Map();
    for (const s of streams) {
      const g = s.group || (s.kind === 'radio' ? 'Canlı Radyo' : 'Canlı TV');
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(s);
    }
    sel.innerHTML = [...groups.entries()]
      .map(([label, list]) => `<optgroup label="${escapeHtml(label)}">${list.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${escapeHtml(s.lang)})</option>`).join('')}</optgroup>`)
      .join('');
    if (prev && streams.some((s) => s.id === prev)) {
      sel.value = prev;
    }
  }

  function wireMediaControls() {
    const sel = $('media-select');
    const openBtn = $('media-open');
    const mediaBox = $('media');
    if (!sel || !openBtn) return;

    populateMediaSelect(activeStreams);

    const findSelected = () => activeStreams.find((s) => s.id === sel.value) || activeStreams[0];

    sel.onchange = () => {
      const s = findSelected();
      if (s && ctx.extras?.play) ctx.extras.play(s.url, `${s.name} · ${s.source}`);
    };

    openBtn.onclick = () => {
      if (mediaBox && !mediaBox.hidden) {
        const closeBtn = $('media-close');
        if (closeBtn) closeBtn.click();
        return;
      }
      const s = findSelected();
      if (s && ctx.extras?.play) ctx.extras.play(s.url, `${s.name} · ${s.source}`);
    };
  }

  function renderHubPoints(streams) {
    if (!pts) {
      pts = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    } else {
      pts.removeAll();
    }
    const tvCol = Cesium.Color.fromCssColorString('#ffb340');
    const radioCol = Cesium.Color.fromCssColorString('#38e0c0');
    const black = Cesium.Color.BLACK;

    for (const s of streams) {
      if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
      pts.add({
        position: pos(s.lat, s.lon, 60),
        pixelSize: s.kind === 'tv' ? 7 : 6,
        color: s.kind === 'tv' ? tvCol : radioCol,
        outlineColor: black,
        outlineWidth: 1,
        id: { kind: 'vision-media', key: s.id },
        disableDepthTestDistance: NEAR,
      });
    }
    requestRender();
  }

  async function mountInlineStream(videoEl, statusEl, stream) {
    cleanupInline();
    if (!videoEl) return;
    let Hls = null;
    try { ({ default: Hls } = await import('hls.js')); } catch { /* ignore */ }
    if (Hls?.isSupported()) {
      const hls = new Hls({ lowLatencyMode: true, maxBufferLength: 18 });
      inlineHls = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (statusEl) statusEl.textContent = `● CANLI ${stream.kind === 'radio' ? 'RADYO' : 'TV'} AKIŞI`;
        videoEl.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_, d) => {
        if (d.fatal) {
          if (statusEl) statusEl.textContent = 'Yayın şu an açılamadı.';
          try { hls.destroy(); } catch { /* ignore */ }
          if (inlineHls === hls) inlineHls = null;
        }
      });
      hls.loadSource(stream.url);
      hls.attachMedia(videoEl);
    } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = stream.url;
      videoEl.play().catch(() => {});
    }
  }

  async function runHealthCheck(entry, silent = false) {
    if (healthRunning) return;
    healthRunning = true;
    const statusEl = $('vision-media-health-status');
    if (statusEl) statusEl.textContent = 'Sağlık kontrolü çalışıyor (manifest + segment)…';
    entry.setStatus('idle', 'YAYINLAR · sağlık kontrolü…');

    try {
      const { live, broken } = await checkBroadcastHealth(VERIFIED_BROADCAST_STREAMS, 5500);
      if (live.length > 0) {
        activeStreams = live;
        brokenStreams = [...FILTERED_BROKEN_STREAMS, ...broken];
        populateMediaSelect(activeStreams);
        if (pts) {
          renderHubPoints(activeStreams);
          pts.show = entry.enabled;
        }
      }
      entry.setCount(activeStreams.length);
      const summary = `${activeStreams.length}/${VERIFIED_BROADCAST_STREAMS.length} canlı · ${brokenStreams.length} kırık ayıklandı`;
      if (statusEl) statusEl.textContent = summary;
      entry.setStatus('ok', `YAYINLAR · ${summary}`, { reliability: RELIABILITY.LIVE });
      if (!silent) toast(`Canlı yayın sağlık kontrolü: ${summary}`);
    } catch (err) {
      if (statusEl) statusEl.textContent = `Kontrol hatası: ${err.message}`;
      entry.setStatus('warn', `YAYINLAR · doğrulama hatası`, { reliability: RELIABILITY.OPEN_DATA });
    } finally {
      healthRunning = false;
    }
  }

  const entry = registry.registerLayer({
    id: 'vision-media',
    name: 'Canlı Küresel & Türkçe Yayınlar',
    category: 'media',
    color: '#ffb340',
    sourceBadge: 'TRT · DW · Al Jazeera · Halk TV',
    reliabilityLabel: RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    count: activeStreams.length,
    subHtml: `<div style="display:flex;flex-direction:column;gap:4px">
      <span id="vision-media-health-status">${activeStreams.length} doğrulanmış canlı TV/Radyo · ${brokenStreams.length} kırık ayıklandı</span>
      <button id="vision-media-check" type="button" style="align-self:flex-start;background:transparent;border:1px solid var(--cyan);color:var(--cyan);font:inherit;font-size:10px;padding:2px 6px;cursor:pointer">⟳ YAYIN SAĞLIK KONTROLÜ</button>
    </div>`,

    init() {
      // Upgrade #media-select immediately so TRT Radyo Haber (dead/ENDLIST) is replaced with 14 verified live streams.
      wireMediaControls();
      const btn = $('vision-media-check');
      if (btn) btn.onclick = () => runHealthCheck(entry, false);
      entry.setCount(activeStreams.length);
      entry.setStatus('ok', `YAYINLAR · ${activeStreams.length} doğrulanmış canlı HLS`, { reliability: RELIABILITY.LIVE });
    },

    enable() {
      renderHubPoints(activeStreams);
      if (pts) pts.show = true;
      requestRender();
    },

    disable() {
      if (pts) {
        pts.show = false;
        requestRender();
      }
      cleanupInline();
    },

    async refresh() {
      await runHealthCheck(entry, true);
    },

    count() {
      return activeStreams.length;
    },

    getPosition(key) {
      const s = activeStreams.find((x) => x.id === key);
      return s ? pos(s.lat, s.lon, 60) : null;
    },

    search(q) {
      const needle = q.toLowerCase();
      return activeStreams
        .filter((s) => `${s.name} ${s.source} ${s.city} ${s.country} ${s.lang}`.toLowerCase().includes(needle))
        .slice(0, 10)
        .map((s) => ({
          kind: 'vision-media',
          key: s.id,
          label: s.name,
          sub: `${s.group} · ${s.city}`,
          position: pos(s.lat, s.lon, 60),
        }));
    },

    pick(kind, key) {
      if (kind !== 'vision-media') return null;
      const s = activeStreams.find((x) => x.id === key);
      if (!s) return null;

      const html = `<div style="margin:0 0 8px">
        <video id="vision-media-video" class="cam-img" controls playsinline autoplay style="min-height:${s.kind === 'radio' ? '54px' : '150px'};max-height:200px;background:#000"></video>
        <div id="vision-media-status" style="font-size:10px;color:#ffb340;margin:-4px 0 6px;letter-spacing:.08em">HLS yayını bağlanıyor…</div>
        <button id="vision-media-popout" class="cam-live">▶ SABİT OYNATICIDA AÇ</button>
      </div>`;

      return {
        kind: s.kind === 'radio' ? 'CANLI RADYO · HLS' : 'CANLI HABER TV · HLS',
        title: s.name,
        sourceBadge: s.source,
        reliabilityLabel: RELIABILITY.LIVE,
        position: pos(s.lat, s.lon, 60),
        range: 8e4,
        rows: [
          ['Kategori', s.group],
          ['Dil', s.lang],
          ['Merkez', `${s.city}, ${s.country}`],
          ['Kaynak', link(s.sourceUrl, s.source)],
        ],
        html,
        after() {
          mountInlineStream($('vision-media-video'), $('vision-media-status'), s);
          const btn = $('vision-media-popout');
          if (btn) btn.onclick = () => ctx.extras?.play?.(s.url, `${s.name} · ${s.source}`);
        },
      };
    },

    onDeselect() {
      cleanupInline();
    },
  });

  return entry;
}
