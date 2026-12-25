// Specialist domain: AeroSat · Hava & Uzay (aerosat)
// Registers verified live OSINT aviation & space layers via central registry.
import { registerMilitaryFlights } from './militaryFlights.js';
import { registerAviationWeather } from './aviationWeather.js';
import { registerGpsJamming } from './gpsJamming.js';
import { registerTurkishSats } from './turkishSats.js';
import { registerSpaceWeatherLaunches } from './spaceWeatherLaunches.js';

export function register(ctx, registry) {
  registerMilitaryFlights(ctx, registry);
  registerAviationWeather(ctx, registry);
  registerGpsJamming(ctx, registry);
  registerTurkishSats(ctx, registry);
  registerSpaceWeatherLaunches(ctx, registry);
}
