/**
 * Offline solar position, sunrise/sunset, golden/blue hour, and light-phase math.
 *
 * Vendored from the standard NOAA / Meeus (Astronomical Algorithms) solar
 * equations — the same formulation used by SunCalc (Vladimir Agafonkin,
 * BSD-2-Clause). Zero runtime dependencies, zero network calls.
 *
 * All functions accept an explicit `Date` so tests can inject fixed timestamps.
 */

export type LightPhaseName = 'night' | 'blueHour' | 'goldenHour' | 'civilTwilight' | 'day';

export interface SunPosition {
  /** Altitude above the horizon in degrees (−90 .. +90). */
  elevationDeg: number;
  /** Compass bearing clockwise from true North in degrees [0, 360). */
  azimuthDeg: number;
}

export interface TimeWindow {
  start: Date;
  end: Date;
}

export interface SunTimes {
  solarNoon: Date;
  sunrise: Date | null;
  sunset: Date | null;
  civilDawn: Date | null;
  civilDusk: Date | null;
  /** Golden hour windows (elevation −1° .. +6°), morning then evening. */
  goldenHours: TimeWindow[];
  /** Blue hour windows (elevation −6° .. −4°), morning then evening. */
  blueHours: TimeWindow[];
  /** True when the sun stays above −0.833° all day. */
  polarDay: boolean;
  /** True when the sun never reaches −0.833° during the day. */
  polarNight: boolean;
}

export interface LightPhase {
  phase: LightPhaseName;
  /** Minutes until the phase changes (capped at 720 for polar stretches). */
  minutesToNextPhase: number;
  /** Next phase name, or null when no transition occurs within 24 hours. */
  nextPhase: LightPhaseName | null;
  sunElevation: number;
  sunAzimuth: number;
  /** 8-point compass bearing of the sun (N/NE/E/SE/S/SW/W/NW). */
  compassHint: string;
}

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const DAY_MS = 86_400_000;
const J1970 = 2440588;
const J2000 = 2451545;
/** Obliquity of the Earth's axis (J2000). */
const OBLIQUITY = 23.4397 * DEG;

function toJulian(date: Date): number {
  return date.getTime() / DAY_MS - 0.5 + J1970;
}

function fromJulian(j: number): Date {
  return new Date((j + 0.5 - J1970) * DAY_MS);
}

function toDays(date: Date): number {
  return toJulian(date) - J2000;
}

function clampLat(lat: number): number {
  if (!Number.isFinite(lat)) return 0;
  return Math.max(-89.9, Math.min(89.9, lat));
}

function normLon(lon: number): number {
  if (!Number.isFinite(lon)) return 0;
  let l = lon % 360;
  if (l > 180) l -= 360;
  if (l < -180) l += 360;
  return l;
}

function rightAscension(l: number, b: number): number {
  return Math.atan2(
    Math.sin(l) * Math.cos(OBLIQUITY) - Math.tan(b) * Math.sin(OBLIQUITY),
    Math.cos(l),
  );
}

function declination(l: number, b: number): number {
  return Math.asin(
    Math.sin(b) * Math.cos(OBLIQUITY) + Math.cos(b) * Math.sin(OBLIQUITY) * Math.sin(l),
  );
}

function siderealTime(d: number, lw: number): number {
  return (280.16 + 360.9856235 * d) * DEG - lw;
}

function solarMeanAnomaly(d: number): number {
  return (357.5291 + 0.98560028 * d) * DEG;
}

function eclipticLongitude(M: number): number {
  const C = (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) * DEG;
  const P = 102.9372 * DEG; // perihelion of Earth
  return M + C + P + Math.PI;
}

function sunCoords(d: number): { dec: number; ra: number } {
  const M = solarMeanAnomaly(d);
  const L = eclipticLongitude(M);
  return { dec: declination(L, 0), ra: rightAscension(L, 0) };
}

/**
 * Solar elevation & compass azimuth (0 = N, 90 = E, 180 = S, 270 = W).
 */
export function sunPosition(date: Date, lat: number, lon: number): SunPosition {
  const safeTime = Number.isFinite(date.getTime()) ? date : new Date(0);
  const safeLat = clampLat(lat);
  const safeLon = normLon(lon);

  const lw = -safeLon * DEG;
  const phi = safeLat * DEG;
  const d = toDays(safeTime);

  const c = sunCoords(d);
  const H = siderealTime(d, lw) - c.ra;

  const sinAlt = Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));

  // Azimuth measured from South clockwise in Meeus, convert to North clockwise.
  const azFromSouth = Math.atan2(
    Math.sin(H),
    Math.cos(H) * Math.sin(phi) - Math.tan(c.dec) * Math.cos(phi),
  );
  const azimuthDeg = (((azFromSouth * RAD) + 180) % 360 + 360) % 360;
  const elevationDeg = alt * RAD;

  return {
    elevationDeg: Number.isFinite(elevationDeg) ? elevationDeg : 0,
    azimuthDeg: Number.isFinite(azimuthDeg) ? azimuthDeg : 0,
  };
}

/** Convert compass azimuth degrees to an 8-point cardinal direction. */
export function azimuthToCompass(azimuthDeg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  if (!Number.isFinite(azimuthDeg)) return 'N';
  const idx = Math.round((((azimuthDeg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

/**
 * Find the Julian date when the sun crosses `hDeg` elevation near solar noon,
 * or null if it never reaches that altitude on this day (polar day/night).
 */
function crossingJulian(
  hDeg: number,
  lw: number,
  phi: number,
  dec: number,
  n: number,
  M: number,
  L: number,
): { rise: number; set: number } | null {
  const J0 = 0.0009;
  const Jtransit = J2000 + J0 + lw / (2 * Math.PI) + n + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  const h0 = hDeg * DEG;
  const denom = Math.cos(phi) * Math.cos(dec);
  if (Math.abs(denom) < 1e-12) return null;
  const cosW = (Math.sin(h0) - Math.sin(phi) * Math.sin(dec)) / denom;
  if (cosW < -1 || cosW > 1) return null;
  const w = Math.acos(cosW);
  const Jset = J2000 + J0 + (w + lw) / (2 * Math.PI) + n + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  const Jrise = Jtransit - (Jset - Jtransit);
  return { rise: Jrise, set: Jset };
}

/**
 * Compute sunrise, sunset, solar noon, civil dawn/dusk, golden hours, and
 * blue hours for the UTC calendar day containing `date`.
 */
export function sunTimes(date: Date, lat: number, lon: number): SunTimes {
  const safeTime = Number.isFinite(date.getTime()) ? date : new Date(0);
  const safeLat = clampLat(lat);
  const safeLon = normLon(lon);

  const lw = -safeLon * DEG;
  const phi = safeLat * DEG;
  const J0 = 0.0009;

  // Center the Julian cycle on UTC noon of the input's calendar day so callers
  // passing midnight UTC still get that day's solar noon across longitudes.
  const utcNoon = new Date(Date.UTC(
    safeTime.getUTCFullYear(),
    safeTime.getUTCMonth(),
    safeTime.getUTCDate(),
    12, 0, 0,
  ));
  const d = toDays(utcNoon);
  const n = Math.round(d - J0 - lw / (2 * Math.PI));
  const ds = J0 + lw / (2 * Math.PI) + n;
  const M = solarMeanAnomaly(ds);
  const L = eclipticLongitude(M);
  const dec = declination(L, 0);

  const Jnoon = J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  const solarNoon = fromJulian(Jnoon);

  const sunEvent = crossingJulian(-0.833, lw, phi, dec, n, M, L);
  const civilEvent = crossingJulian(-6, lw, phi, dec, n, M, L);
  const blueTopEvent = crossingJulian(-4, lw, phi, dec, n, M, L);
  const goldenLowEvent = crossingJulian(-1, lw, phi, dec, n, M, L);
  const goldenHighEvent = crossingJulian(6, lw, phi, dec, n, M, L);

  const noonElev = sunPosition(solarNoon, safeLat, safeLon).elevationDeg;
  const polarDay = sunEvent === null && noonElev > -0.833;
  const polarNight = sunEvent === null && noonElev <= -0.833;

  const goldenHours: TimeWindow[] = [];
  if (goldenLowEvent && goldenHighEvent) {
    goldenHours.push({ start: fromJulian(goldenLowEvent.rise), end: fromJulian(goldenHighEvent.rise) });
    goldenHours.push({ start: fromJulian(goldenHighEvent.set), end: fromJulian(goldenLowEvent.set) });
  } else if (goldenLowEvent && !goldenHighEvent) {
    // Low arctic sun stays in golden hour band through noon
    goldenHours.push({ start: fromJulian(goldenLowEvent.rise), end: fromJulian(goldenLowEvent.set) });
  }

  const blueHours: TimeWindow[] = [];
  if (civilEvent && blueTopEvent) {
    blueHours.push({ start: fromJulian(civilEvent.rise), end: fromJulian(blueTopEvent.rise) });
    blueHours.push({ start: fromJulian(blueTopEvent.set), end: fromJulian(civilEvent.set) });
  } else if (civilEvent && !blueTopEvent) {
    blueHours.push({ start: fromJulian(civilEvent.rise), end: fromJulian(civilEvent.set) });
  }

  return {
    solarNoon,
    sunrise: sunEvent ? fromJulian(sunEvent.rise) : null,
    sunset: sunEvent ? fromJulian(sunEvent.set) : null,
    civilDawn: civilEvent ? fromJulian(civilEvent.rise) : null,
    civilDusk: civilEvent ? fromJulian(civilEvent.set) : null,
    goldenHours,
    blueHours,
    polarDay,
    polarNight,
  };
}

/** Map solar elevation in degrees directly to a light phase. */
export function phaseFromElevation(elevationDeg: number): LightPhaseName {
  if (!Number.isFinite(elevationDeg)) return 'day';
  if (elevationDeg >= 6) return 'day';
  if (elevationDeg >= -1) return 'goldenHour';
  if (elevationDeg >= -4) return 'civilTwilight';
  if (elevationDeg >= -6) return 'blueHour';
  return 'night';
}

/**
 * Determine the current light phase and approximate minutes until the next
 * phase transition by stepping forward along the next 24 hours.
 */
export function lightPhase(now: Date, lat: number, lon: number): LightPhase {
  const safeTime = Number.isFinite(now.getTime()) ? now : new Date(0);
  const pos = sunPosition(safeTime, lat, lon);
  const phase = phaseFromElevation(pos.elevationDeg);

  // Coarse 5-minute scan up to 24h, then refine to 1-minute resolution.
  const baseMs = safeTime.getTime();
  const maxMin = 24 * 60;
  let nextPhase: LightPhaseName | null = null;
  let minutesToNextPhase = 720;

  for (let m = 5; m <= maxMin; m += 5) {
    const p = phaseFromElevation(sunPosition(new Date(baseMs + m * 60_000), lat, lon).elevationDeg);
    if (p !== phase) {
      let fine = m;
      for (let fm = m - 4; fm < m; fm++) {
        const fp = phaseFromElevation(sunPosition(new Date(baseMs + fm * 60_000), lat, lon).elevationDeg);
        if (fp !== phase) {
          fine = fm;
          break;
        }
      }
      nextPhase = p;
      minutesToNextPhase = fine;
      break;
    }
  }

  return {
    phase,
    minutesToNextPhase,
    nextPhase,
    sunElevation: pos.elevationDeg,
    sunAzimuth: pos.azimuthDeg,
    compassHint: azimuthToCompass(pos.azimuthDeg),
  };
}

/** Clock-time fallback when geolocation is unavailable or denied. */
export function fallbackLightPhase(now: Date): LightPhase {
  const safeTime = Number.isFinite(now.getTime()) ? now : new Date(0);
  const hour = safeTime.getHours() + safeTime.getMinutes() / 60;

  let phase: LightPhaseName;
  let nextPhase: LightPhaseName;
  let nextHour: number;
  let approxElev: number;

  if (hour >= 5.5 && hour < 6) {
    phase = 'blueHour'; nextPhase = 'goldenHour'; nextHour = 6; approxElev = -5;
  } else if (hour >= 6 && hour < 7.5) {
    phase = 'goldenHour'; nextPhase = 'day'; nextHour = 7.5; approxElev = 3;
  } else if (hour >= 7.5 && hour < 17) {
    phase = 'day'; nextPhase = 'goldenHour'; nextHour = 17; approxElev = 35;
  } else if (hour >= 17 && hour < 18.5) {
    phase = 'goldenHour'; nextPhase = 'civilTwilight'; nextHour = 18.5; approxElev = 3;
  } else if (hour >= 18.5 && hour < 19) {
    phase = 'civilTwilight'; nextPhase = 'blueHour'; nextHour = 19; approxElev = -2.5;
  } else if (hour >= 19 && hour < 19.5) {
    phase = 'blueHour'; nextPhase = 'night'; nextHour = 19.5; approxElev = -5;
  } else {
    phase = 'night'; nextPhase = 'blueHour';
    nextHour = hour >= 19.5 ? 29.5 : 5.5;
    approxElev = -20;
  }

  return {
    phase,
    minutesToNextPhase: Math.max(1, Math.round((nextHour - hour) * 60)),
    nextPhase,
    sunElevation: approxElev,
    sunAzimuth: hour < 12 ? 90 : 270,
    compassHint: hour < 12 ? 'E' : 'W',
  };
}

export const PHASE_LABELS: Record<LightPhaseName, string> = {
  goldenHour: 'Golden hour',
  blueHour: 'Blue hour',
  civilTwilight: 'Twilight',
  day: 'Daylight',
  night: 'Night',
};

/** Short copy for the viewfinder light pill. */
export function formatLightPill(info: LightPhase): string {
  const label = PHASE_LABELS[info.phase];
  const mins = info.minutesToNextPhase;
  const fmt = (m: number) => (m >= 90 ? `${Math.round(m / 60)}h ${m % 60}m` : `${m} min`);
  if (info.phase === 'goldenHour' || info.phase === 'blueHour') {
    return `${label} · ${fmt(mins)} left`;
  }
  if (info.nextPhase === 'goldenHour' || info.nextPhase === 'blueHour') {
    return `${PHASE_LABELS[info.nextPhase]} in ${fmt(mins)}`;
  }
  return `${label} · ${info.compassHint}`;
}
