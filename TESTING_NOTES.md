# Sightline — Testing Notes (Real Device / VM Verification)

Use this checklist when testing on a real phone, full GPU machine, or cloud VM.

## 1. Local dev server (desktop & phone on same Wi-Fi)
```bash
npm run dev -- --host
```
Open the printed LAN URL on your phone. Note: mobile camera (`getUserMedia`) and geolocation require HTTPS (`localhost` is exempt on desktop; use a tunnel or deployed PWA for phone camera/GPS).

## 2. Real-camera decisive-moment burst & auto-fire timing
- Open **Live** camera mode and wait for all 5 HUD chips (`FRAME`, `LEVEL`, `EXPO`, `FOCUS`, `STEADY`) to appear.
- Hold steady with a clean horizon and verify the horizon line flips from dashed `TILT ±X.X°` to solid green `LEVEL`.
- Aim at a bright light / window to verify amber/charcoal clipping zebra overlays appear and disappear when you lower exposure / recompose.
- Press manual shutter → confirm 6-frame burst overlay → editor Frame tab shows `DECISIVE MOMENT · KEPT #k OF 6` and alternates tray.
- Swap an alternate → confirm keeper updates, Auto-Develop re-runs, and reload persists the swap in IndexedDB.
- Turn on **AUTO** → hold steady for ~240 ms → confirm automatic fire and 5-frame burst.

## 3. Geolocation grant/deny & recipe pill across times of day
- Tap the light pill in the viewfinder top bar (`Golden hour`, `Blue hour`, `Daylight`, or `Night`).
- **Denied flow:** deny geolocation permission → confirm bottom sheet says `approximate — enable location for precision` and shows 3 recipes.
- **Granted flow:** grant location → verify `sightline.geo.v1` is saved in `localStorage` and sheet header shows exact `sun X.X° · <compass>`.
- Tap `NEW 3` to verify deterministic shuffling.

## 4. Library Roll Report, culling, duplicates & taste training
- Open **LIB** with ≥ 5 captured/saved projects.
- Verify `TODAY'S BEST` section (when projects exist from today), filter chips (`All`, `Hero`, `Keep`, `Review`, `Today`), and tier badges.
- Save two very similar shots of the same scene → confirm `DUPLICATES · 2` advisory badge appears (nothing deleted).
- Open **Roll Report** → confirm avg score, trend, weakness histogram, longest streak ≥ 60, drill, and mini bar chart.
- Open **Train your taste** → complete 5 pairs (mouse or Left/Right arrow keys) → verify `sightline.taste.v1` persists in `localStorage` and Library ranking updates immediately. Test **Reset taste**.

## 5. Worker rendering smoke test & full-res export
- Open any photo in the editor → **Develop** tab → set size to **Full** and format to **JPEG** or **PNG**.
- Export while dragging a slider or clicking a tab — UI should remain responsive while `renderWorker` processes Filmic v2 off the main thread.
- Run parity harness:
  ```bash
  npx rolldown scripts/verify_worker_parity.ts -f esm -p node -o scripts/_verify/verify_worker_parity.mjs && node scripts/_verify/verify_worker_parity.mjs
  ```

## 6. WebGPU spike on real GPU hardware
- Open `http://localhost:5173/?gpu=bench` (or deployed URL + `?gpu=bench`) in Chrome/Edge/Safari on hardware with a real GPU.
- Record:
  - Adapter name
  - JS reference ms vs WGSL compute ms at `1024×682`
  - Max channel error (target `≤ 1 / 255`)
- Update `docs/WEBGPU_SPIKE.md` with the measured numbers.

## 7. Automated harnesses (zero browser required)
```bash
npx rolldown scripts/verify_develop.ts -f esm -p node -o scripts/_verify/verify.mjs && node scripts/_verify/verify.mjs
npx rolldown scripts/verify_moment.ts -f esm -p node -o scripts/_verify/verify_moment.mjs && node scripts/_verify/verify_moment.mjs
npx rolldown scripts/verify_straighten.ts -f esm -p node -o scripts/_verify/verify_straighten.mjs && node scripts/_verify/verify_straighten.mjs
npx rolldown scripts/verify_roll.ts -f esm -p node -o scripts/_verify/verify_roll.mjs && node scripts/_verify/verify_roll.mjs
npx rolldown scripts/verify_sun.ts -f esm -p node -o scripts/_verify/verify_sun.mjs && node scripts/_verify/verify_sun.mjs
npx rolldown scripts/verify_worker_parity.ts -f esm -p node -o scripts/_verify/verify_worker_parity.mjs && node scripts/_verify/verify_worker_parity.mjs
npm run lint
npm run build
```
