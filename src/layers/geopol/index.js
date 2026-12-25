// GeoPol · Jeopolitik, Kriz, Hava Sahası, Geçit Riski, Enerji/Emtia & Bölge İstihbarat Dosyası
import './geopol.css';
import { createConflictsLayer } from './conflicts.js';
import { createAirspaceLayer } from './airspace.js';
import { createGeopolDrawer } from './drawer.js';

export function register(ctx, registry) {
  const store = {
    state: {
      conflicts: { loading: false, data: null, error: null },
      airspace: { loading: false, data: null, error: null },
      maritime: { loading: false, data: null, error: null },
      commodities: { loading: false, data: null, error: null },
    },
    async loadFeed(key, feedName, force = false) {
      const slot = this.state[key];
      if (!force && slot.data) return slot.data;
      if (slot.loading) return slot.data;
      const url = ctx.api(`/api/alerts?mode=geopol&feed=${feedName}`);
      if (!url) {
        slot.error = 'Statik modda /api ucu kullanılamaz';
        return null;
      }
      slot.loading = true;
      slot.error = null;
      try {
        const data = await ctx.fetchJSON(url, { timeoutMs: 22000, retries: 1, source: 'geopol-' + key });
        slot.data = data;
        if (key === 'maritime') {
          ctx.state.geopolMaritime = data;
          ctx.bus.emit('geopol:maritime-security', data);
        }
        return data;
      } catch (err) {
        slot.error = err?.message || String(err);
        return null;
      } finally {
        slot.loading = false;
      }
    },
    loadConflicts(force) { return this.loadFeed('conflicts', 'conflicts', force); },
    loadAirspace(force) { return this.loadFeed('airspace', 'airspace', force); },
    loadMaritime(force) { return this.loadFeed('maritime', 'maritime-security', force); },
    loadCommodities(force) { return this.loadFeed('commodities', 'commodities', force); },
  };

  let drawer = null;

  const conflictsLayer = createConflictsLayer(ctx, (d) => {
    store.state.conflicts.data = d;
    drawer?.render();
  });

  const airspaceLayer = createAirspaceLayer(ctx, (d) => {
    store.state.airspace.data = d;
    drawer?.render();
  });

  registry.registerLayer({
    id: 'geopol-conflicts',
    name: 'Canlı Kriz & Çatışma Akışı',
    category: 'disaster',
    dotClass: 'c-event',
    sourceBadge: 'GDELT 2.0 + ReliefWeb',
    reliabilityLabel: ctx.RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 15 * 60 * 1000,
    ...conflictsLayer,
  });

  registry.registerLayer({
    id: 'geopol-airspace',
    name: 'Hava Sahası Çatışma Bölgeleri (CZIB)',
    category: 'aviation',
    dotClass: 'c-flight',
    sourceBadge: 'EASA CZIB · FAA · FCDO',
    reliabilityLabel: ctx.RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 30 * 60 * 1000,
    ...airspaceLayer,
  });

  drawer = createGeopolDrawer(ctx, store);

  // Preload maritime security correlation in background so existing 10 chokepoint cards get live risk levels
  setTimeout(() => {
    store.loadMaritime(false).catch(() => {});
  }, 2500);
}
