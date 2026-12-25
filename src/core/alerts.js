// Unified Live Alert Center + Compact System Health Bar for GOD'S EYE
// Polls /api/alerts (every 60s) & /api/health (every 60s), lets users fly directly to any geo-alert.
import * as Cesium from 'cesium';

const CSS = `
#ge-alert-btn {
  position: fixed; top: 12px; right: 14px; z-index: 940;
  display: inline-flex; align-items: center; gap: 7px;
  padding: 6px 11px; border-radius: 999px;
  background: rgba(10, 16, 26, 0.86); backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.14); color: #e6f0ff;
  font: 600 12px/1 system-ui, -apple-system, sans-serif; cursor: pointer;
  box-shadow: 0 4px 16px rgba(0,0,0,0.35); transition: border-color .2s, transform .15s;
}
#ge-alert-btn:hover { border-color: rgba(56, 189, 248, 0.55); transform: translateY(-1px); }
#ge-alert-btn.has-crit { border-color: rgba(239, 68, 68, 0.75); box-shadow: 0 0 18px rgba(239,68,68,0.32); }
#ge-alert-btn .ge-badge {
  min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px;
  display: inline-flex; align-items: center; justify-content: center;
  background: rgba(56, 189, 248, 0.25); color: #7dd3fc; font-size: 11px;
}
#ge-alert-btn.has-crit .ge-badge { background: #ef4444; color: #fff; }

#ge-alert-drawer {
  position: fixed; top: 50px; right: 14px; width: min(360px, calc(100vw - 28px));
  max-height: min(68vh, 540px); z-index: 945;
  display: none; flex-direction: column;
  background: rgba(9, 14, 23, 0.94); backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 14px;
  color: #e6f0ff; font-family: system-ui, -apple-system, sans-serif;
  box-shadow: 0 18px 42px rgba(0,0,0,0.55); overflow: hidden;
}
#ge-alert-drawer.open { display: flex; }
.ge-ad-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 10px 12px; border-bottom: 1px solid rgba(255,255,255,0.08);
  font-size: 13px; font-weight: 700;
}
.ge-ad-filters {
  display: flex; gap: 5px; padding: 8px 10px; overflow-x: auto;
  border-bottom: 1px solid rgba(255,255,255,0.06);
}
.ge-ad-chip {
  flex: 0 0 auto; padding: 4px 8px; border-radius: 999px;
  background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1);
  color: #cbd5e1; font-size: 11px; cursor: pointer;
}
.ge-ad-chip.active { background: rgba(56,189,248,0.22); border-color: #38bdf8; color: #fff; }
.ge-ad-list { overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.ge-ad-item {
  padding: 8px 10px; border-radius: 10px;
  background: rgba(255,255,255,0.04); border-left: 3px solid #38bdf8;
  cursor: pointer; transition: background .15s;
}
.ge-ad-item:hover { background: rgba(255,255,255,0.09); }
.ge-ad-item.critical { border-left-color: #ef4444; background: rgba(239,68,68,0.09); }
.ge-ad-item.high { border-left-color: #f59e0b; background: rgba(245,158,11,0.08); }
.ge-ad-title { font-size: 12px; font-weight: 600; color: #f8fafc; }
.ge-ad-sub { font-size: 11px; color: #94a3b8; margin-top: 2px; display: flex; justify-content: space-between; gap: 6px; }

#ge-health-bar {
  position: fixed; bottom: 8px; left: 50%; transform: translateX(-50%); z-index: 930;
  display: inline-flex; align-items: center; gap: 8px; flex-wrap: nowrap;
  max-width: calc(100vw - 24px); overflow-x: auto;
  padding: 4px 10px; border-radius: 999px;
  background: rgba(9, 14, 23, 0.78); backdrop-filter: blur(8px);
  border: 1px solid rgba(255,255,255,0.1); color: #cbd5e1;
  font: 500 11px/1 system-ui, -apple-system, sans-serif;
}
.ge-hb-pill { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.ge-hb-dot { width: 7px; height: 7px; border-radius: 50%; background: #64748b; }
.ge-hb-dot.live { background: #22c55e; box-shadow: 0 0 6px #22c55e; }
.ge-hb-dot.warn { background: #f59e0b; }
.ge-hb-dot.err { background: #ef4444; }
@media (max-width: 640px) {
  #ge-alert-btn { top: 54px; right: 10px; }
  #ge-alert-drawer { top: 92px; right: 10px; }
  #ge-health-bar { bottom: 4px; font-size: 10px; }
}
`;

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function relTime(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'şimdi';
  if (m < 60) return `${m} dk`;
  return `${Math.round(m / 60)} sa`;
}

export function initAlertCenterAndHealthBar(ctx) {
  if (typeof document === 'undefined' || document.getElementById('ge-alert-btn')) return;

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.id = 'ge-alert-btn';
  btn.type = 'button';
  btn.title = 'Birleşik Canlı Alarm Merkezi';
  btn.innerHTML = `<span>🚨 Alarmlar</span><span class="ge-badge" id="ge-alert-count">…</span>`;
  document.body.appendChild(btn);

  const drawer = document.createElement('aside');
  drawer.id = 'ge-alert-drawer';
  drawer.innerHTML = `
    <div class="ge-ad-head">
      <span>🚨 Birleşik Canlı Alarm Merkezi</span>
      <button type="button" id="ge-ad-close" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:15px">✕</button>
    </div>
    <div class="ge-ad-filters" id="ge-ad-filters">
      <button class="ge-ad-chip active" data-cat="all">Tümü</button>
      <button class="ge-ad-chip" data-cat="quake">Deprem M4+</button>
      <button class="ge-ad-chip" data-cat="squawk">Acil Squawk</button>
      <button class="ge-ad-chip" data-cat="disaster">Afet (GDACS)</button>
      <button class="ge-ad-chip" data-cat="cyber">Siber/BGP</button>
    </div>
    <div class="ge-ad-list" id="ge-ad-list"><div style="padding:12px;color:#94a3b8;font-size:12px">Canlı alarmlar yükleniyor…</div></div>
  `;
  document.body.appendChild(drawer);

  const hbar = document.createElement('div');
  hbar.id = 'ge-health-bar';
  hbar.innerHTML = `
    <span class="ge-hb-pill" id="ge-hb-bridge"><span class="ge-hb-dot"></span>TR Köprü</span>
    <span class="ge-hb-pill" id="ge-hb-quakes"><span class="ge-hb-dot"></span>Deprem</span>
    <span class="ge-hb-pill" id="ge-hb-squawks"><span class="ge-hb-dot"></span>Hava</span>
    <span class="ge-hb-pill" id="ge-hb-gdacs"><span class="ge-hb-dot"></span>Afet</span>
    <span class="ge-hb-pill" id="ge-hb-ioda"><span class="ge-hb-dot"></span>BGP</span>
  `;
  document.body.appendChild(hbar);

  let activeCat = 'all';
  let currentAlerts = [];

  function setPill(id, state, label) {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = `<span class="ge-hb-dot ${state}"></span>${esc(label)}`;
  }

  function renderList() {
    const listEl = document.getElementById('ge-ad-list');
    if (!listEl) return;
    const rows = activeCat === 'all' ? currentAlerts : currentAlerts.filter((a) => a.category === activeCat);
    if (!rows.length) {
      listEl.innerHTML = `<div style="padding:14px;color:#94a3b8;font-size:12px">Bu kategoride aktif kritik alarm yok.</div>`;
      return;
    }
    listEl.innerHTML = rows.map((a, i) => `
      <div class="ge-ad-item ${esc(a.severity)}" data-idx="${i}">
        <div class="ge-ad-title">${esc(a.title)}</div>
        <div class="ge-ad-sub"><span>${esc(a.subtitle)}</span><span>${esc(a.source)} · ${relTime(a.time)}</span></div>
      </div>
    `).join('');
    listEl.querySelectorAll('.ge-ad-item').forEach((node) => {
      node.addEventListener('click', () => {
        const a = rows[Number(node.dataset.idx)];
        if (!a || a.lat == null || a.lon == null) return;
        const viewer = ctx?.viewer;
        if (viewer && viewer.camera) {
          const height = a.category === 'squawk' ? 180000 : a.category === 'quake' ? 350000 : 800000;
          viewer.camera.flyTo({
            destination: Cesium.Cartesian3.fromDegrees(a.lon, a.lat, height),
            duration: 1.4,
          });
        }
      });
    });
  }

  btn.addEventListener('click', () => drawer.classList.toggle('open'));
  drawer.querySelector('#ge-ad-close')?.addEventListener('click', () => drawer.classList.remove('open'));
  drawer.querySelectorAll('.ge-ad-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      drawer.querySelectorAll('.ge-ad-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      activeCat = chip.dataset.cat || 'all';
      renderList();
    });
  });

  async function refreshAlerts() {
    try {
      const r = await fetch('/api/alerts');
      if (!r.ok) return;
      const d = await r.json();
      currentAlerts = Array.isArray(d.alerts) ? d.alerts : [];
      const countEl = document.getElementById('ge-alert-count');
      if (countEl) countEl.textContent = String(d.counts?.total ?? currentAlerts.length);
      btn.classList.toggle('has-crit', (d.counts?.critical ?? 0) > 0);
      const src = d.sources || {};
      setPill('ge-hb-quakes', src.quakes ? 'live' : 'err', `Deprem (${d.counts?.quake ?? 0})`);
      setPill('ge-hb-squawks', src.squawks ? 'live' : 'err', `Squawk (${d.counts?.squawk ?? 0})`);
      setPill('ge-hb-gdacs', src.gdacs ? 'live' : 'err', `GDACS (${d.counts?.disaster ?? 0})`);
      setPill('ge-hb-ioda', src.ioda ? 'live' : 'err', `BGP (${d.counts?.cyber ?? 0})`);
      renderList();
    } catch { /* silent */ }
  }

  async function refreshHealth() {
    try {
      const r = await fetch('/api/health');
      if (!r.ok) return;
      const d = await r.json();
      const br = d.checks?.supabaseBridge;
      if (br?.status === 'live') {
        setPill('ge-hb-bridge', 'live', `TR Köprü ${br.ageSec}s`);
      } else if (br?.status === 'warn') {
        setPill('ge-hb-bridge', 'warn', `TR Köprü ${Math.round(br.ageSec / 60)}dk`);
      } else {
        setPill('ge-hb-bridge', 'err', 'TR Köprü Hata');
      }
    } catch {
      setPill('ge-hb-bridge', 'err', 'TR Köprü');
    }
  }

  refreshAlerts();
  refreshHealth();
  setInterval(refreshAlerts, 60000);
  setInterval(refreshHealth, 60000);
}
