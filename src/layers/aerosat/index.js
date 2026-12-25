// Specialist domain: AeroSat · Hava & Uzay (aerosat)
// Registers Sprint 1 + Sprint 2 verified live OSINT aviation & space layers via central registry.
import { registerMilitaryFlights } from './militaryFlights.js';
import { registerAviationWeather } from './aviationWeather.js';
import { registerTurkishSats } from './turkishSats.js';
import { registerSpaceWeatherLaunches } from './spaceWeatherLaunches.js';

export function register(ctx, registry) {
  registerMilitaryFlights(ctx, registry);
  registerAviationWeather(ctx, registry);
  registerTurkishSats(ctx, registry);
  registerSpaceWeatherLaunches(ctx, registry);
}
