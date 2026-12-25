// Vision specialist domain: verified public live cameras (ALLEYSONME, Caltrans HLS, NYC DOT, TfL London, Finland Digitraffic, Singapore LTA, Austin, İBB TR bridge)
// + 2x2 / 3x3 Live Camera Wall (Kontrol Odası Modu)
// + OSIRIS-adapted Country/City-filterable Global CCTV Directory (Rehber) & Draggable Floating PiP Camera Windows
// + verified global & Turkish live news TV/radio streams with automated HLS health checks.
// + Hyper-realistic zoom-in auto-open live CCTV HUD (no geolocation required) + optional Konumum fly-in.
import { registerCamerasLayer } from './cameras.js';
import { registerMediaLayer } from './media.js';
import { initNearbyCctv } from './nearbyCctv.js';
import { initCameraWall } from './wall.js';
import { initCameraPip } from './pip.js';
import { initCameraDirectory } from './directory.js';

export function register(ctx, registry) {
  const camerasApi = registerCamerasLayer(ctx, registry);
  registerMediaLayer(ctx, registry);
  try {
    initCameraPip(ctx, camerasApi);
  } catch (err) {
    console.warn('[vision:pip] init failed:', err);
  }
  try {
    initCameraWall(ctx, camerasApi);
  } catch (err) {
    console.warn('[vision:wall] init failed:', err);
  }
  try {
    initCameraDirectory(ctx, camerasApi);
  } catch (err) {
    console.warn('[vision:directory] init failed:', err);
  }
  try {
    initNearbyCctv(ctx);
  } catch (err) {
    console.warn('[vision:nearby] init failed:', err);
  }
}
