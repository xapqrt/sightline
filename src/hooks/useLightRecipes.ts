import { useEffect, useState } from 'react';
import {
  fallbackLightPhase,
  formatLightPill,
  lightPhase,
  type LightPhase,
} from '../lib/sun';
import { pickRecipes, type ShotRecipe } from '../lib/recipes';

const GEO_STORAGE_KEY = 'sightline.geo.v1';
const DISMISS_STORAGE_KEY = 'sightline.recipes.dismissed.v1';

interface CachedGeo {
  lat: number;
  lon: number;
  ts: number;
}

function readCachedGeo(): CachedGeo | null {
  try {
    const raw = localStorage.getItem(GEO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedGeo>;
    if (
      typeof parsed.lat === 'number' &&
      Number.isFinite(parsed.lat) &&
      typeof parsed.lon === 'number' &&
      Number.isFinite(parsed.lon) &&
      typeof parsed.ts === 'number'
    ) {
      return { lat: parsed.lat, lon: parsed.lon, ts: parsed.ts };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedGeo(geo: CachedGeo): void {
  try {
    localStorage.setItem(GEO_STORAGE_KEY, JSON.stringify(geo));
  } catch {
    // ignore quota/private mode errors
  }
}

function writeDismissed(dismissed: boolean): void {
  try {
    localStorage.setItem(DISMISS_STORAGE_KEY, dismissed ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export interface UseLightRecipesResult {
  info: LightPhase;
  pillText: string;
  isApprox: boolean;
  recipes: ShotRecipe[];
  open: boolean;
  openSheet: () => void;
  closeSheet: () => void;
  shuffle: () => void;
}

export function useLightRecipes(): UseLightRecipesResult {
  const [geo, setGeo] = useState<CachedGeo | null>(() => readCachedGeo());
  const [geoRequested, setGeoRequested] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());
  const [seed, setSeed] = useState(0);
  const [open, setOpen] = useState(false);

  // Refresh the light phase every 60s while mounted.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const requestGeo = () => {
    if (geoRequested || typeof navigator === 'undefined' || !navigator.geolocation) return;
    setGeoRequested(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next: CachedGeo = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          ts: Date.now(),
        };
        writeCachedGeo(next);
        setGeo(next);
        setNow(new Date());
      },
      () => {
        // Denied or unavailable — stay on clock-time fallback quietly.
      },
      { enableHighAccuracy: false, timeout: 5000, maximumAge: 600_000 },
    );
  };

  const openSheet = () => {
    writeDismissed(false);
    setOpen(true);
    requestGeo();
  };

  const closeSheet = () => {
    writeDismissed(true);
    setOpen(false);
  };

  const isApprox = geo === null;
  const info = geo ? lightPhase(now, geo.lat, geo.lon) : fallbackLightPhase(now);
  const pillText = formatLightPill(info);
  const recipes = pickRecipes({ phase: info.phase, sunElevation: info.sunElevation }, seed);

  return {
    info,
    pillText,
    isApprox,
    recipes,
    open,
    openSheet,
    closeSheet,
    shuffle: () => setSeed((s) => s + 1),
  };
}
