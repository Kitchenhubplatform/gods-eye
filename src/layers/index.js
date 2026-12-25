// Auto-registration hook for the 5 specialist OSINT domains + platform core alert/health bar.
// Each specialist adds/registers layers inside their own src/layers/<domain>/ folder without editing main.js or index.html.
import { register as registerAeroSat } from './aerosat/index.js';
import { register as registerMaritime } from './maritime/index.js';
import { register as registerGeoWatch } from './geowatch/index.js';
import { register as registerVision } from './vision/index.js';
import { register as registerCyberOps } from './cyberops/index.js';
import { register as registerRadioSat } from './radiosat/index.js';
import { register as registerGeoPol } from './geopol/index.js';
import { initAlertCenterAndHealthBar } from '../core/alerts.js';

const SPECIALISTS = [
  ['aerosat', registerAeroSat],
  ['maritime', registerMaritime],
  ['geowatch', registerGeoWatch],
  ['vision', registerVision],
  ['cyberops', registerCyberOps],
  ['radiosat', registerRadioSat],
  ['geopol', registerGeoPol],
];

export function registerSpecialistLayers(ctx, registry) {
  try {
    initAlertCenterAndHealthBar(ctx);
  } catch (err) {
    console.error('[core:alerts] init failed', err);
  }
  for (const [name, fn] of SPECIALISTS) {
    try {
      if (typeof fn === 'function') fn(ctx, registry);
    } catch (err) {
      console.error(`[layers:${name}] registration failed`, err);
    }
  }
}
