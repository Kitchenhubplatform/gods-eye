// Specialist domain: AeroSat · Hava & Uzay (aerosat)
// Registers Sprint 1 verified live OSINT aviation & space layers via central registry.
import { registerMilitaryFlights } from './militaryFlights.js';
import { registerTurkishSats } from './turkishSats.js';
import { registerSpaceWeatherLaunches } from './spaceWeatherLaunches.js';

export function register(ctx, registry) {
  registerMilitaryFlights(ctx, registry);
  registerTurkishSats(ctx, registry);
  registerSpaceWeatherLaunches(ctx, registry);
}
