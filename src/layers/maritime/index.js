// Specialist domain: Maritime · Deniz & Altyapı (maritime)
// Registers maritime & global infrastructure layers into the central registry (group: 'maritime').

import { createAisLayer, AIS_LABEL } from './ais.js';
import { createChokepointsLayer } from './chokepoints.js';
import { createCablesLayer } from './cables.js';
import { createIxpLayer } from './ixp.js';
import { createPortsLayer } from './ports.js';
import { createEnergyLayer } from './energy.js';
import { createNuclearLayer } from './nuclear.js';

export function register(ctx, registry) {
  const ais = createAisLayer(ctx);
  registry.registerLayer({
    id: 'maritime-ais',
    group: 'maritime',
    name: AIS_LABEL,
    icon: '⛴',
    color: '#69f0ae',
    sourceBadge: 'Digitraffic',
    reliabilityLabel: ctx.RELIABILITY.LIVE,
    defaultOn: false,
    mobileDefault: false,
    refreshMs: 30000,
    subHtml: ais.subHtml,
    init: ais.init,
    enable: ais.enable,
    disable: ais.disable,
    refresh: ais.refresh,
    pick: ais.pick,
    highlight: ais.highlight,
    unhighlight: ais.unhighlight,
    getPosition: ais.getPosition,
    search: ais.search,
    count: ais.count,
  });

  const chokes = createChokepointsLayer(ctx);
  registry.registerLayer({
    id: 'maritime-chokepoints',
    group: 'maritime',
    name: 'Stratejik boğazlar ve kanallar',
    icon: '⚓',
    color: '#ffb300',
    sourceBadge: 'Coğrafi referans',
    reliabilityLabel: ctx.RELIABILITY.OPEN_DATA,
    defaultOn: false,
    mobileDefault: false,
    subHtml: chokes.subHtml,
    init: chokes.init,
    enable: chokes.enable,
    disable: chokes.disable,
    pick: chokes.pick,
    getPosition: chokes.getPosition,
    search: chokes.search,
    count: chokes.count,
  });

  const cables = createCablesLayer(ctx);
  registry.registerLayer({
    id: 'maritime-cables',
    group: 'maritime',
    name: 'Denizaltı kabloları + iniş noktaları',
    icon: '〰',
    color: '#00e5ff',
    sourceBadge: 'TeleGeography',
    reliabilityLabel: ctx.RELIABILITY.OPEN_DATA,
    defaultOn: false,
    mobileDefault: false,
    subHtml: cables.subHtml,
    init: cables.init,
    enable: cables.enable,
    disable: cables.disable,
    pick: cables.pick,
    highlight: cables.highlight,
    unhighlight: cables.unhighlight,
    onDeselect: cables.onDeselect,
    getPosition: cables.getPosition,
    search: cables.search,
    count: cables.count,
  });

  const ixp = createIxpLayer(ctx);
  registry.registerLayer({
    id: 'maritime-ixp',
    group: 'maritime',
    name: 'İnternet Değişim Noktaları (IXP)',
    icon: '⇄',
    color: '#c77dff',
    sourceBadge: 'PeeringDB',
    reliabilityLabel: ctx.RELIABILITY.OPEN_DATA,
    defaultOn: false,
    mobileDefault: false,
    subHtml: ixp.subHtml,
    init: ixp.init,
    enable: ixp.enable,
    disable: ixp.disable,
    pick: ixp.pick,
    getPosition: ixp.getPosition,
    search: ixp.search,
    count: ixp.count,
  });

  const ports = createPortsLayer(ctx);
  registry.registerLayer({
    id: 'maritime-ports',
    group: 'maritime',
    name: 'Küresel büyük limanlar',
    icon: '🚢',
    color: '#38bdf8',
    sourceBadge: 'Natural Earth',
    reliabilityLabel: ctx.RELIABILITY.OPEN_DATA,
    defaultOn: false,
    mobileDefault: false,
    subHtml: ports.subHtml,
    init: ports.init,
    enable: ports.enable,
    disable: ports.disable,
    pick: ports.pick,
    getPosition: ports.getPosition,
    search: ports.search,
    count: ports.count,
  });

  const energy = createEnergyLayer(ctx);
  registry.registerLayer({
    id: 'maritime-energy',
    group: 'maritime',
    name: 'Stratejik enerji santralleri',
    icon: '⚡',
    color: '#ff4d6d',
    sourceBadge: 'WRI GPPD',
    reliabilityLabel: ctx.RELIABILITY.OPEN_DATA,
    defaultOn: false,
    mobileDefault: false,
    subHtml: energy.subHtml,
    init: energy.init,
    enable: energy.enable,
    disable: energy.disable,
    pick: energy.pick,
    getPosition: energy.getPosition,
    search: energy.search,
    count: energy.count,
  });

  const nuclear = createNuclearLayer(ctx);
  registry.registerLayer({
    id: 'maritime-nuclear',
    group: 'maritime',
    name: 'Küresel nükleer tesisler',
    icon: '☢',
    color: '#ffbe0b',
    sourceBadge: 'WRI + IAEA',
    reliabilityLabel: ctx.RELIABILITY.OPEN_DATA,
    defaultOn: false,
    mobileDefault: false,
    subHtml: nuclear.subHtml,
    init: nuclear.init,
    enable: nuclear.enable,
    disable: nuclear.disable,
    pick: nuclear.pick,
    getPosition: nuclear.getPosition,
    search: nuclear.search,
    count: nuclear.count,
  });
}
