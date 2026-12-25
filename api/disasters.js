// GeoWatch · unified disaster API: ?type=quakes | gdacs | firms | tsunami | airquality
// Live OSINT only: AFAD + Kandilli + EMSC (deduplicated), GDACS (events4app + RSS + volcano search),
// NASA FIRMS VIIRS 375m C2 24h (MODIS C6.1 fallback), NOAA NTWC/PTWC tsunami Atom + Smithsonian GVP weekly + USGS volcano status,
// Open-Meteo Air Quality (batched cities). The static GitHub Pages build calls the same pipeline directly from the browser.
import { send, query } from './_util.js';
import { buildQuakes, buildGdacs, buildFirms, buildTsunamiVolcano, buildAirQuality } from '../src/layers/geowatch/pipeline.js';

const CACHE = {
  quakes: 'public, s-maxage=60, stale-while-revalidate=300',
  gdacs: 'public, s-maxage=600, stale-while-revalidate=1800',
  firms: 'public, s-maxage=900, stale-while-revalidate=3600',
  tsunami: 'public, s-maxage=600, stale-while-revalidate=1800',
  airquality: 'public, s-maxage=1800, stale-while-revalidate=3600',
};

export default async function handler(req, res) {
  const q = query(req);
  const type = (q.get('type') || 'quakes').toLowerCase();
  try {
    if (type === 'quakes' || type === 'seismic') {
      const data = await buildQuakes({ days: q.get('days') || 3 });
      return send(res, 200, data, { 'cache-control': CACHE.quakes });
    }
    if (type === 'gdacs' || type === 'disaster' || type === 'alerts') {
      const data = await buildGdacs();
      return send(res, 200, data, { 'cache-control': CACHE.gdacs });
    }
    if (type === 'firms' || type === 'fires') {
      const data = await buildFirms({ limit: q.get('limit') || undefined, lowPower: q.get('lite') === '1' });
      return send(res, 200, data, { 'cache-control': CACHE.firms });
    }
    if (type === 'tsunami' || type === 'volcano' || type === 'volcanoes') {
      const data = await buildTsunamiVolcano();
      return send(res, 200, data, { 'cache-control': CACHE.tsunami });
    }
    if (type === 'airquality' || type === 'aqi') {
      const data = await buildAirQuality();
      return send(res, 200, data, { 'cache-control': CACHE.airquality });
    }
    return send(res, 400, { error: 'unknown type', types: ['quakes', 'gdacs', 'firms', 'tsunami', 'airquality'] });
  } catch (e) {
    return send(res, 502, { error: e.message, sources: e.sources || undefined }, { 'cache-control': 'no-store' });
  }
}
