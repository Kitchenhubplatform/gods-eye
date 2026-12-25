// CyberOps Tactical Command UI — mounts OSIRIS/NADIR glassmorphism dock, Cmd+K Command Palette,
// 3D/2D Sensor Sync, Cyber Intel Drawer & 250 km Nearby Scanner.
import './tactical.css';
import { createCyberDrawer } from './cyberDrawer.js';
import { createNearbyScanner } from './nearby.js';
import { createSensorSync } from './sensorSync.js';
import { createCommandPalette } from './commandPalette.js';
import { createSceneControls } from './sceneShare.js';
import { createVoiceCommands } from './voiceCmd.js';

let mounted = false;

export function initTacticalUI(ctx, registry, cyberStore) {
  if (mounted) return;
  mounted = true;

  let cyberDrawer = null;
  let nearbyScanner = null;
  let commandPalette = null;

  const sensorSync = createSensorSync(ctx);

  const dock = document.createElement('div');
  dock.id = 'tac-dock';
  dock.innerHTML = `
    <button type="button" class="tac-btn" id="tac-btn-cmdk" title="Hızlı Komut Paleti ve Canlı IP/ASN/Katman Araması (Cmd+K / Ctrl+K)">
      <span>⌘ ARA</span>
      <span class="tac-pill ok">⌘K</span>
    </button>
    <button type="button" class="tac-btn" id="tac-btn-nearby" title="Seçili nokta veya kamera merkezi çevresinde 250 km tarama">
      <span>◎ YAKIN TEMAS</span>
      <span class="tac-pill ok">250 KM</span>
    </button>
    <button type="button" class="tac-btn" id="tac-btn-cyber" title="Canlı Siber İstihbarat Özet Çekmecesi (IODA, CISA KEV, RIPEstat BGP, Spamhaus, Feodo, Tor)">
      <span>⚡ SİBER</span>
      <span class="tac-pill" id="tac-cyber-count">0</span>
    </button>
    <button type="button" class="tac-btn" id="tac-btn-share" title="Mevcut 3D kamera açısını ve sensör modunu tek bağlantıyla paylaş">
      <span>🔗 SAHNE</span>
    </button>
    <button type="button" class="tac-btn" id="tac-btn-voice" title="Türkçe Sesli Küre Komutu (İstanbul'a uç, Termal, Odak modu, Siber aç)">
      <span>🎙 SES</span>
    </button>
    <button type="button" class="tac-btn" id="tac-btn-zen" title="Harita Odaklı Temiz Görünüm (H tuşu)">
      <span>▣ ODAK</span>
    </button>
    <span class="tac-sensor-pill" id="tac-sensor-pill" title="Aktif sensör filtresi (NVG / Termal / CRT)" aria-label="Aktif sensör filtresi" hidden></span>
  `;
  document.body.appendChild(dock);

  const btnCmdk = dock.querySelector('#tac-btn-cmdk');
  const btnCyber = dock.querySelector('#tac-btn-cyber');
  const btnNearby = dock.querySelector('#tac-btn-nearby');
  const countPill = dock.querySelector('#tac-cyber-count');
  const sensorPill = dock.querySelector('#tac-sensor-pill');
  const btnShare = dock.querySelector('#tac-btn-share');
  const btnZen = dock.querySelector('#tac-btn-zen');

  const sceneCtrls = createSceneControls(ctx, {
    sensorSync,
    onZenChange: (isZen) => btnZen?.classList.toggle('active', isZen),
  });
  btnShare?.addEventListener('click', () => sceneCtrls.shareScene());
  btnZen?.addEventListener('click', () => sceneCtrls.toggleZen());
  const btnVoice = dock.querySelector('#tac-btn-voice');
  const voiceCmd = createVoiceCommands(ctx, {
    registry,
    sensorSync,
    sceneCtrls,
    onOpenCyber: () => cyberDrawer?.setOpen(true),
    onOpenNearby: () => nearbyScanner?.setOpen(true),
    onOpenSearch: () => commandPalette?.setOpen?.(true),
    onState: (on) => btnVoice?.classList.toggle('active', on),
  });
  btnVoice?.addEventListener('click', () => voiceCmd.toggle());

  cyberDrawer = createCyberDrawer(ctx, cyberStore, {
    onToggle: (isOpen) => {
      btnCyber.classList.toggle('active', isOpen);
      if (isOpen && nearbyScanner?.isOpen()) nearbyScanner.setOpen(false);
    },
  });

  nearbyScanner = createNearbyScanner(ctx, {
    radiusKm: 250,
    onToggle: (isOpen) => {
      btnNearby.classList.toggle('active', isOpen);
      if (isOpen && cyberDrawer?.isOpen()) cyberDrawer.setOpen(false);
    },
  });

  commandPalette = createCommandPalette(ctx, registry, {
    sensorSync,
    onOpenCyber: () => cyberDrawer.setOpen(true),
    onOpenNearby: () => nearbyScanner.setOpen(true),
    onToggle: (isOpen) => btnCmdk.classList.toggle('active', isOpen),
  });

  btnCmdk.addEventListener('click', () => commandPalette.toggle());
  btnCyber.addEventListener('click', () => cyberDrawer.toggle());
  btnNearby.addEventListener('click', () => nearbyScanner.toggle());

  // Sync sensor HUD badge when NVG/FLIR/CRT/etc. is active
  sensorSync.subscribe((key, meta) => {
    if (key === 'none') {
      sensorPill.hidden = true;
    } else {
      sensorPill.hidden = false;
      sensorPill.textContent = `SENSÖR: ${meta.label.toUpperCase()}`;
    }
  });

  // Close drawers cleanly on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (commandPalette.isOpen()) return; // palette handles its own Esc
      if (cyberDrawer.isOpen()) cyberDrawer.setOpen(false);
      if (nearbyScanner.isOpen()) nearbyScanner.setOpen(false);
    }
  });

  // Update dock badge count from live cyber store
  cyberStore.subscribe((data) => {
    if (!data) return;
    const crit = data.ioda?.criticalCount || 0;
    const totalOutages = data.ioda?.outages?.length || 0;
    countPill.textContent = crit > 0 ? `${crit} KRİTİK` : String(totalOutages);
    countPill.classList.toggle('ok', crit === 0);
  });

  return { cyberDrawer, nearbyScanner, commandPalette, sensorSync };
}
