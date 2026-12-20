// Vision specialist domain: verified public live cameras (Austin Open Data + ALLEYSONME + Caltrans HLS)
// and verified global & Turkish live news TV/radio streams with automated HLS health checks.
// + Konumum · Yakın CCTV (geolocation) and zoom-in auto-open live CCTV dock.
// + İstanbul Canlı Ulaşım (Metrobüs, İETT, Metro/Tramvay & Şehir Hatları Vapur).
import { registerCamerasLayer } from './cameras.js';
import { registerMediaLayer } from './media.js';
import { initNearbyCctv } from './nearbyCctv.js';
import { registerIstanbulTransit } from './istanbulTransit.js';

export function register(ctx, registry) {
  registerCamerasLayer(ctx, registry);
  registerMediaLayer(ctx, registry);
  try {
    initNearbyCctv(ctx);
  } catch (err) {
    console.warn('[vision:nearby] init failed:', err);
  }
  try {
    registerIstanbulTransit(ctx, registry);
  } catch (err) {
    console.warn('[vision:istanbul-transit] register failed:', err);
  }
}
