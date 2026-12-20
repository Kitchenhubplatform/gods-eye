// CyberOps Tactical Command UI — mounts OSIRIS/NADIR glassmorphism dock, Cyber Intel Drawer & 250 km Nearby Scanner.
import './tactical.css';
import { createCyberDrawer } from './cyberDrawer.js';
import { createNearbyScanner } from './nearby.js';

let mounted = false;

export function initTacticalUI(ctx, registry, cyberStore) {
  if (mounted) return;
  mounted = true;

  let cyberDrawer = null;
  let nearbyScanner = null;

  const dock = document.createElement('div');
  dock.id = 'tac-dock';
  dock.innerHTML = `
    <button type="button" class="tac-btn" id="tac-btn-nearby" title="Seçili nokta veya kamera merkezi çevresinde 250 km tarama">
      <span>◎ YAKIN TEMAS</span>
      <span class="tac-pill ok">250 KM</span>
    </button>
    <button type="button" class="tac-btn" id="tac-btn-cyber" title="Canlı Siber İstihbarat Özet Çekmecesi (IODA, CISA KEV, Spamhaus, Feodo, Tor)">
      <span>⚡ SİBER İSTİHBARAT</span>
      <span class="tac-pill" id="tac-cyber-count">0</span>
    </button>
  `;
  document.body.appendChild(dock);

  const btnCyber = dock.querySelector('#tac-btn-cyber');
  const btnNearby = dock.querySelector('#tac-btn-nearby');
  const countPill = dock.querySelector('#tac-cyber-count');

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

  btnCyber.addEventListener('click', () => cyberDrawer.toggle());
  btnNearby.addEventListener('click', () => nearbyScanner.toggle());

  // Close drawers cleanly on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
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

  return { cyberDrawer, nearbyScanner };
}
