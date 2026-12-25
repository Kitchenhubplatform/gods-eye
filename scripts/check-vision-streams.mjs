#!/usr/bin/env node
// Vision standalone deep stream health checker:
// Verifies #EXTM3U -> variant -> no #EXT-X-ENDLIST -> media segment HTTP 200 for all Vision HLS cameras & broadcasts.
import { VERIFIED_HLS_CAMERAS, VERIFIED_BROADCAST_STREAMS, checkCameraHealth, checkBroadcastHealth } from '../src/layers/vision/streams.js';

const [cams, media] = await Promise.all([
  checkCameraHealth(VERIFIED_HLS_CAMERAS, { timeoutMs: 6500, concurrency: 6 }),
  checkBroadcastHealth(VERIFIED_BROADCAST_STREAMS, 6500),
]);

console.log(`[Vision Health] HLS Cameras: ${cams.live.length}/${VERIFIED_HLS_CAMERAS.length} live`);
for (const b of cams.broken) console.log(`  BROKEN CAM: ${b.id} (${b.name}) -> ${b.reason}`);

console.log(`[Vision Health] Broadcasts: ${media.live.length}/${VERIFIED_BROADCAST_STREAMS.length} live`);
for (const b of media.broken) console.log(`  BROKEN MEDIA: ${b.id} (${b.name}) -> ${b.reason}`);
