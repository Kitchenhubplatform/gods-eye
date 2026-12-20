// Vision specialist domain: verified public live cameras (Austin Open Data + ALLEYSONME + Caltrans HLS)
// and verified global & Turkish live news TV/radio streams with automated HLS health checks.
import { registerCamerasLayer } from './cameras.js';
import { registerMediaLayer } from './media.js';
import { registerIstanbulTransit } from './istanbulTransit.js';

export function register(ctx, registry) {
  registerCamerasLayer(ctx, registry);
  registerMediaLayer(ctx, registry);
  registerIstanbulTransit(ctx, registry);
}
