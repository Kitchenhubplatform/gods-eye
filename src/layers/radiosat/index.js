// RadioSat · Radyo, Sinyal & Uydu Görüntüsü specialist module barrel.
// World wires this with a single import in src/layers/index.js:
//   import { register as registerRadioSat } from './radiosat/index.js';
import { registerRadioBrowser } from './radioBrowser.js';
import { registerKiwiSdr } from './kiwisdr.js';
import { registerSentinel2 } from './sentinel2.js';
import { registerClouds4d } from './clouds4d.js';
import { registerRemoteSensing } from './remoteSensing.js';

export function register(ctx, registry) {
  if (!ctx || !registry) return;
  const fns = [
    ['radiosat-radio', registerRadioBrowser],
    ['radiosat-kiwisdr', registerKiwiSdr],
    ['radiosat-sentinel2', registerSentinel2],
    ['radiosat-clouds4d', registerClouds4d],
    ['radiosat-sensing', registerRemoteSensing],
  ];
  for (const [name, fn] of fns) {
    try {
      fn(ctx, registry);
    } catch (err) {
      console.error(`[radiosat:${name}] registration failed`, err);
    }
  }
}

export default register;
