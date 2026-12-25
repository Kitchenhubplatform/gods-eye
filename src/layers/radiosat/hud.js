// Shared dark-glass HUD dock, TSİ (UTC+3) time helpers & single-audio coordination for RadioSat.

const STYLE_ID = 'rs-hud-style';
const DOCK_ID = 'rs-hud-dock';
const AUDIO_EVENT = 'godseye:audio-play';

export function formatTSI(dateInput, withDate = false) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (!Number.isFinite(d.getTime())) return '—';
  const opts = withDate
    ? { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }
    : { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hour12: false };
  try {
    return new Intl.DateTimeFormat('tr-TR', opts).format(d) + ' TSİ';
  } catch {
    const utc3 = new Date(d.getTime() + 3 * 3600_000);
    const pad = (n) => String(n).padStart(2, '0');
    const hm = pad(utc3.getUTCHours()) + ':' + pad(utc3.getUTCMinutes());
    return (withDate ? pad(utc3.getUTCDate()) + '.' + pad(utc3.getUTCMonth() + 1) + '.' + utc3.getUTCFullYear() + ' ' : '') + hm + ' TSİ';
  }
}

export function utcDateStr(daysAgo = 1) {
  const d = new Date(Date.now() - daysAgo * 86400_000);
  const pad = (n) => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}

export function notifyAudioPlay(sourceId, activeEl = null) {
  try {
    document.querySelectorAll('audio, video').forEach((el) => {
      if (el !== activeEl && !el.paused) {
        try { el.pause(); } catch { /* ignore */ }
      }
    });
  } catch { /* ignore */ }
  try {
    window.dispatchEvent(new CustomEvent(AUDIO_EVENT, { detail: { source: sourceId } }));
  } catch { /* ignore */ }
}

export function onOtherAudioPlay(sourceId, handler) {
  const listener = (ev) => {
    if (ev?.detail?.source && ev.detail.source !== sourceId) handler(ev.detail);
  };
  window.addEventListener(AUDIO_EVENT, listener);
  return () => window.removeEventListener(AUDIO_EVENT, listener);
}

function injectStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = `
#${DOCK_ID}{
  position:fixed;right:14px;bottom:122px;z-index:37;display:none;flex-direction:column;gap:8px;
  width:min(360px,calc(100vw - 28px));max-height:min(54vh,460px);overflow-y:auto;
  padding:9px 11px;border-radius:14px;
  background:rgba(6,12,20,.82);border:1px solid rgba(56,224,192,.32);
  box-shadow:0 12px 30px rgba(0,0,0,.5);
  backdrop-filter:blur(14px) saturate(130%);-webkit-backdrop-filter:blur(14px) saturate(130%);
  color:#d7f6ff;font:11px/1.35 "JetBrains Mono",ui-monospace,monospace;pointer-events:auto;
}
#${DOCK_ID}.on{display:flex}
#${DOCK_ID}.collapsed .rs-sec-body{display:none}
#${DOCK_ID} .rs-dock-head{
  display:flex;align-items:center;justify-content:space-between;gap:8px;
  padding-bottom:5px;border-bottom:1px solid rgba(56,224,192,.2);
}
#${DOCK_ID} .rs-dock-title{font-size:10px;letter-spacing:.16em;color:#38e0c0;font-weight:600}
#${DOCK_ID} .rs-sec{
  display:flex;flex-direction:column;gap:6px;padding-top:6px;
  border-top:1px solid rgba(255,255,255,.08);
}
#${DOCK_ID} .rs-sec:first-of-type{border-top:0;padding-top:0}
#${DOCK_ID} .rs-sec-title{
  display:flex;align-items:center;justify-content:space-between;gap:6px;
  font-size:10px;letter-spacing:.12em;color:#7ce7ff;text-transform:uppercase;
}
#${DOCK_ID} .rs-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
#${DOCK_ID} input[type="text"],#${DOCK_ID} input[type="date"],#${DOCK_ID} select{
  flex:1 1 90px;min-width:0;padding:4px 7px;border-radius:7px;
  border:1px solid rgba(0,229,255,.28);background:rgba(4,10,18,.88);color:#e8fbff;font:inherit;
}
#${DOCK_ID} input[type="range"]{flex:1 1 90px;min-width:70px;accent-color:#38e0c0}
#${DOCK_ID} button{
  appearance:none;border:1px solid rgba(56,224,192,.36);background:rgba(56,224,192,.1);
  color:#e8fbff;border-radius:7px;padding:3px 8px;cursor:pointer;font:inherit;white-space:nowrap;
}
#${DOCK_ID} button:hover{background:rgba(56,224,192,.22)}
#${DOCK_ID} button.on{background:rgba(56,224,192,.3);border-color:#38e0c0;color:#fff}
#${DOCK_ID} button:disabled{opacity:.38;cursor:default}
#${DOCK_ID} .rs-muted{color:#8fb4c4;font-size:10px}
#${DOCK_ID} .rs-badge{
  font-size:9px;letter-spacing:.08em;padding:1px 6px;border-radius:999px;
  border:1px solid currentColor;white-space:nowrap;
}
#${DOCK_ID} .rs-badge.ok{color:#3ddc84}
#${DOCK_ID} .rs-badge.warn{color:#ffd166}
#${DOCK_ID} .rs-badge.err{color:#ff6b7a}
#${DOCK_ID} .rs-list{
  display:flex;flex-direction:column;gap:4px;max-height:132px;overflow-y:auto;
  padding-right:2px;
}
#${DOCK_ID} .rs-item{
  display:flex;align-items:center;justify-content:space-between;gap:6px;
  padding:4px 6px;border-radius:7px;background:rgba(255,255,255,.04);
  border:1px solid rgba(255,255,255,.06);cursor:pointer;text-align:left;
}
#${DOCK_ID} .rs-item:hover{border-color:rgba(56,224,192,.45);background:rgba(56,224,192,.09)}
#${DOCK_ID} .rs-item.active{border-color:#38e0c0;background:rgba(56,224,192,.18)}
#${DOCK_ID} .rs-item-main{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#${DOCK_ID} audio{width:100%;height:30px;filter:invert(0.9) hue-rotate(180deg);border-radius:6px}
#${DOCK_ID} .rs-preview{
  width:100%;max-height:150px;object-fit:contain;border-radius:8px;
  border:1px solid rgba(0,229,255,.28);background:#000;display:block;
}
#${DOCK_ID} label.rs-chk{display:inline-flex;align-items:center;gap:4px;cursor:pointer;color:#b8dbe8;font-size:10px}
@media (max-width:768px){
  #${DOCK_ID}{
    left:8px;right:8px;width:auto;bottom:calc(124px + env(safe-area-inset-bottom,0px));
    max-height:42vh;
  }
}
`;
  document.head.appendChild(s);
}

const activeSections = new Map();

function ensureDock() {
  injectStyle();
  let dock = document.getElementById(DOCK_ID);
  if (!dock) {
    dock = document.createElement('div');
    dock.id = DOCK_ID;
    dock.setAttribute('role', 'region');
    dock.setAttribute('aria-label', 'RadioSat Kontrol Paneli');
    dock.innerHTML = `
      <div class="rs-dock-head">
        <span class="rs-dock-title">RADIOSAT · SİNYAL &amp; UYDU</span>
        <button type="button" data-rs-toggle title="Daralt / Genişlet">▾</button>
      </div>
      <div class="rs-sec-body" data-rs-body></div>
    `;
    dock.querySelector('[data-rs-toggle]').addEventListener('click', () => {
      const collapsed = dock.classList.toggle('collapsed');
      dock.querySelector('[data-rs-toggle]').textContent = collapsed ? '▸' : '▾';
    });
    document.body.appendChild(dock);
  }
  return dock;
}

function syncDockVisibility() {
  const dock = document.getElementById(DOCK_ID);
  if (!dock) return;
  dock.classList.toggle('on', activeSections.size > 0);
}

export function mountSection(id, titleHtml) {
  const dock = ensureDock();
  const body = dock.querySelector('[data-rs-body]');
  let sec = activeSections.get(id);
  if (!sec) {
    sec = document.createElement('div');
    sec.className = 'rs-sec';
    sec.dataset.rsSec = id;
    sec.innerHTML = `<div class="rs-sec-title"><span>${titleHtml}</span><span class="rs-muted" data-rs-meta></span></div><div data-rs-content></div>`;
    body.appendChild(sec);
    activeSections.set(id, sec);
  }
  syncDockVisibility();
  return {
    root: sec,
    content: sec.querySelector('[data-rs-content]'),
    setMeta: (text) => {
      const m = sec.querySelector('[data-rs-meta]');
      if (m) m.textContent = text || '';
    },
  };
}

export function unmountSection(id) {
  const sec = activeSections.get(id);
  if (sec) {
    sec.remove();
    activeSections.delete(id);
  }
  syncDockVisibility();
}
