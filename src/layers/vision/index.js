// Vision specialist domain: verified public live cameras (ALLEYSONME, Caltrans HLS, TfL London, Finland Digitraffic, Austin)
// + 2x2 / 3x3 Live Camera Wall (Kontrol Odası Modu)
// + verified global & Turkish live news TV/radio streams with automated HLS health checks.
// + Konumum · Yakın CCTV (geolocation) and zoom-in auto-open live CCTV dock.
// + İstanbul Canlı Ulaşım (Metrobüs, İETT, Metro/Tramvay & Şehir Hatları Vapur).
import { registerCamerasLayer } from './cameras.js';
import { registerMediaLayer } from './media.js';
import { initNearbyCctv } from './nearbyCctv.js';
import { registerIstanbulTransit } from './istanbulTransit.js';
import { initCameraWall } from './wall.js';

export function register(ctx, registry) {
  const camerasApi = registerCamerasLayer(ctx, registry);
  registerMediaLayer(ctx, registry);
  try {
    initCameraWall(ctx, camerasApi);
  } catch (err) {
    console.warn('[vision:wall] init failed:', err);
  }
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
