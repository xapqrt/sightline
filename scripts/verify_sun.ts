/**
 * Verification harness for Wave 5: offline solar math (sun.ts) and shot recipes (recipes.ts).
 * Run with:
 *   npx rolldown scripts/verify_sun.ts -f esm -p node -o scripts/_verify/verify_sun.mjs && node scripts/_verify/verify_sun.mjs
 */

import {
  azimuthToCompass,
  fallbackLightPhase,
  formatLightPill,
  lightPhase,
  phaseFromElevation,
  sunPosition,
  sunTimes,
} from '../src/lib/sun';
import { pickRecipes, SHOT_RECIPES } from '../src/lib/recipes';

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: string): void {
  if (ok) {
    passed++;
    console.log(`PASS  ${name}${detail ? `  [${detail}]` : ''}`);
  } else {
    failed++;
    console.error(`FAIL  ${name}${detail ? `  [${detail}]` : ''}`);
  }
}

// 1. Equator on March equinox → day length 12h ± 15 min
{
  const eq = sunTimes(new Date('2026-03-20T12:00:00Z'), 0, 0);
  check('equator equinox has sunrise & sunset', eq.sunrise !== null && eq.sunset !== null);
  if (eq.sunrise && eq.sunset) {
    const dayHours = (eq.sunset.getTime() - eq.sunrise.getTime()) / 3_600_000;
    check(
      'equator equinox day length ≈ 12h ± 15 min',
      Math.abs(dayHours - 12) <= 0.25,
      `${dayHours.toFixed(2)} h`,
    );
  }
}

// 2. Solar noon sanity at lon 0 on equinox (approx 12:07 UTC due to equation of time)
{
  const t = sunTimes(new Date('2026-03-20T00:00:00Z'), 51.5, 0);
  const utcHours = t.solarNoon.getUTCHours() + t.solarNoon.getUTCMinutes() / 60;
  check(
    'London equinox solar noon ≈ 12:07 UTC ± 15 min',
    Math.abs(utcHours - 12.12) <= 0.25,
    `${t.solarNoon.toISOString().slice(11, 16)} UTC`,
  );
  // Shift 15° east → solar noon ~1h earlier
  const east = sunTimes(new Date('2026-03-20T00:00:00Z'), 51.5, 15);
  const deltaMin = (t.solarNoon.getTime() - east.solarNoon.getTime()) / 60_000;
  check(
    '15° east shifts solar noon ≈ 60 min earlier',
    Math.abs(deltaMin - 60) <= 5,
    `${deltaMin.toFixed(1)} min`,
  );
}

// 3. London June sunset later than December sunset (UTC time of day)
{
  const june = sunTimes(new Date('2026-06-21T12:00:00Z'), 51.5074, -0.1278);
  const dec = sunTimes(new Date('2026-12-21T12:00:00Z'), 51.5074, -0.1278);
  const juneHour = june.sunset ? june.sunset.getUTCHours() + june.sunset.getUTCMinutes() / 60 : -1;
  const decHour = dec.sunset ? dec.sunset.getUTCHours() + dec.sunset.getUTCMinutes() / 60 : -1;
  check(
    'London June sunset significantly later than December sunset',
    juneHour > decHour + 4,
    `June=${juneHour.toFixed(2)} UTC Dec=${decHour.toFixed(2)} UTC`,
  );
  check(
    'London June has golden & blue hour windows',
    june.goldenHours.length === 2 && june.blueHours.length === 2,
    `gold=${june.goldenHours.length} blue=${june.blueHours.length}`,
  );
}

// 4. Polar latitudes: Tromsø (69.65°N, 18.96°E)
{
  const julyDay = Array.from({ length: 24 }, (_, h) =>
    lightPhase(new Date(`2026-07-01T${String(h).padStart(2, '0')}:00:00Z`), 69.65, 18.96).phase,
  );
  check(
    'Tromsø July has NO night phase (midnight sun)',
    !julyDay.includes('night'),
    `phases=${[...new Set(julyDay)].join(',')}`,
  );
  const julyTimes = sunTimes(new Date('2026-07-01T12:00:00Z'), 69.65, 18.96);
  check('Tromsø July flags polarDay', julyTimes.polarDay && julyTimes.sunrise === null);

  const janDay = Array.from({ length: 24 }, (_, h) =>
    lightPhase(new Date(`2026-01-10T${String(h).padStart(2, '0')}:00:00Z`), 69.65, 18.96).phase,
  );
  check(
    'Tromsø January has NO day phase (polar night)',
    !janDay.includes('day'),
    `phases=${[...new Set(janDay)].join(',')}`,
  );
  const janTimes = sunTimes(new Date('2026-01-10T12:00:00Z'), 69.65, 18.96);
  check('Tromsø January flags polarNight', janTimes.polarNight && janTimes.sunrise === null);
}

// 5. Extreme latitudes ±89.9 — zero NaNs, deterministic
{
  const d = new Date('2026-09-22T15:30:00Z');
  for (const lat of [-89.9, 89.9, Number.NaN]) {
    const p1 = sunPosition(d, lat, 45);
    const p2 = sunPosition(d, lat, 45);
    const lp = lightPhase(d, lat, 45);
    check(
      `no NaN & deterministic at lat=${String(lat)}`,
      Number.isFinite(p1.elevationDeg) &&
        Number.isFinite(p1.azimuthDeg) &&
        p1.elevationDeg === p2.elevationDeg &&
        Number.isFinite(lp.minutesToNextPhase),
    );
  }
}

// 6. Control case: southern vs northern hemisphere solstice flip
{
  const sydney = sunPosition(new Date('2026-12-21T01:00:00Z'), -33.8688, 151.2093);
  const london = sunPosition(new Date('2026-12-21T12:00:00Z'), 51.5074, -0.1278);
  check(
    'control: December noon sun is much higher in Sydney than London',
    sydney.elevationDeg > london.elevationDeg + 50,
    `Sydney=${sydney.elevationDeg.toFixed(1)}° London=${london.elevationDeg.toFixed(1)}°`,
  );
}

// 7. Compass, elevation mapping, fallback, pill copy
{
  check('compass 0° → N, 90° → E, 180° → S, 270° → W',
    azimuthToCompass(0) === 'N' &&
      azimuthToCompass(90) === 'E' &&
      azimuthToCompass(180) === 'S' &&
      azimuthToCompass(270) === 'W',
  );
  check('phaseFromElevation thresholds',
    phaseFromElevation(20) === 'day' &&
      phaseFromElevation(2) === 'goldenHour' &&
      phaseFromElevation(-2.5) === 'civilTwilight' &&
      phaseFromElevation(-5) === 'blueHour' &&
      phaseFromElevation(-12) === 'night',
  );
  const fb = fallbackLightPhase(new Date(2026, 5, 1, 17, 30, 0));
  check('fallbackLightPhase 17:30 local → goldenHour', fb.phase === 'goldenHour');
  check('formatLightPill golden hour copy', formatLightPill(fb).includes('left'), formatLightPill(fb));
}

// 8. Recipes catalog & deterministic pickRecipes
{
  check('SHOT_RECIPES has 32 entries', SHOT_RECIPES.length === 32, `${SHOT_RECIPES.length}`);
  const uniqueIds = new Set(SHOT_RECIPES.map((r) => r.id));
  check('all recipe ids are unique', uniqueIds.size === 32);
  for (const r of SHOT_RECIPES) {
    if (r.steps.length < 3 || r.steps.length > 5) {
      check(`recipe ${r.id} has 3–5 steps`, false, `${r.steps.length}`);
    }
  }
  const r1 = pickRecipes({ phase: 'goldenHour', sunElevation: 2.5 }, 42);
  const r2 = pickRecipes({ phase: 'goldenHour', sunElevation: 2.5 }, 42);
  check('pickRecipes returns 3 deterministic recipes',
    r1.length === 3 && r1.map((r) => r.id).join(',') === r2.map((r) => r.id).join(','),
    r1.map((r) => r.id).join(', '),
  );
  const nightPicks = pickRecipes({ phase: 'night', sunElevation: -18 }, 7);
  check('night pickRecipes only selects recipes matching night',
    nightPicks.length === 3 && nightPicks.every((r) => r.phases.includes('night')),
    nightPicks.map((r) => r.id).join(', '),
  );
}

console.log(`\n${failed === 0 ? 'ALL CHECKS PASSED' : `${failed} CHECKS FAILED`} (${passed} passed)`);
process.exit(failed === 0 ? 0 : 1);
