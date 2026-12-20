# Sightline

Free, local-first auto-frame camera + film darkroom (React 19 + Vite 8 + TypeScript).

## Sightline Filmic v2 (0 AI tokens)

- `src/lib/develop.ts` — scene-linear decode → dehaze (dark-channel prior) → linear-light WB →
  luminance-preserving soft-knee filmic tone map → highlight desaturation + gamut fit → OKLCh band
  mixer → film look → clarity → grain; optional linear-light denoise and 1 px output sharpen.
- `src/lib/autoDevelop.ts` — zero-token scene analysis (ETTR exposure, Shades-of-Gray WB, haze,
  noise σ, acutance, chroma) → Auto-Develop plan + look pick + a **Shot Report** (per-axis scores,
  the single biggest fix, strengths, next-shot drill).
- `src/lib/looks.ts` — renders the filmic engine by default; the legacy gamma pipeline is kept as
  `edit.develop.engine === 'classic'` for A/B.
- Editor → **Develop** tab: engine toggle, dehaze / denoise / sharpen / shoulder, grain / halation,
  Shot Report card, export format (JPEG / PNG) and size (2400 / 4096 / Full). Auto-Develop runs
  automatically on every capture and can be re-run from the top bar.
- `scripts/verify_develop.ts` — Node harness: `npx rolldown scripts/verify_develop.ts -f esm -p node -o scripts/_verify/verify.mjs && node scripts/_verify/verify.mjs`

## Decisive Moment — auto-shutter + burst keeper (0 AI tokens)

- `src/lib/decisiveMoment.ts` — pure local math, no DOM:
  - `analyzePixelsQuality` — per-frame median / p95 luma, clip %, crush %, Laplacian acutance, motion.
  - `computeReadiness` — five gates (**FRAME** lock ≥ 0.72 & comp ≥ 55, **LEVEL** |tilt| ≤ 1.8° & horizon ≥ 78,
    **EXPO** clip ≤ 3.5% / crush ≤ 8% / median 0.10–0.82, **FOCUS** acutance ≥ 0.035 at 192 px,
    **STEADY** motion ≤ 0.012) folded into a 0–100 readiness score.
  - `stepMoment` — seek → arm (240 ms hold) → fire → 1.4 s cooldown, with a dHash duplicate guard.
  - `scoreBurst` — scores every frame (62.5% sharpness vs burst max + 35% exposure + 2.5 pt press bias),
    vetoes blurred (< 55% of burst max sharpness) or clipped (> 12%) frames, picks the keeper.
- `src/components/ViewfinderView.tsx` — live camera only:
  - **AUTO** button = auto-shoot (also rescans composition every 850 ms). A 130 ms sampler feeds the
    gates; a 5-chip HUD row under the tip card shows FRAME / LEVEL / EXPO / FOCUS / STEADY live and an
    AUTO-SHOOT status line shows the hold progress or the first failing hint. The shutter ring shows
    readiness (or hold progress while armed); center label `AUTO` / `LOCK` / `SHOT`.
  - Manual shutter → 6-frame burst, auto-fire → 5-frame burst (~62 ms apart). Winner → JPEG 0.94;
    up to 3 clean runner-ups are kept as alternates. `BurstInfo` is stored on `PhotoProject.burst`.
  - Samples and imports stay single-frame (`burst: null`).
- `src/components/EditorView.tsx` → **Frame** tab — "DECISIVE MOMENT · KEPT #k of n" panel with a score
  pill per burst frame (vetoed frames dimmed), trigger + readiness, and an **Alternates · tap to swap in**
  strip. Swapping moves the previous keeper back into the tray, reloads the source, and re-runs
  Auto-Develop + the Shot Report so the darkroom matches the new keeper.
- `scripts/verify_moment.ts` — Node harness: `npx rolldown scripts/verify_moment.ts -f esm -p node -o scripts/_verify/verify_moment.mjs && node scripts/_verify/verify_moment.mjs`

## Live coach HUD + horizon straighten (0 AI tokens)

- `src/lib/straighten.ts` — pure straighten geometry shared by renderer + tests:
  - `STRAIGHTEN_MAX_DEG = 20`; sign convention matches `composition.ts`: `detectedTilt` is positive when the
    horizon descends to the right, `FrameCandidate.tiltDeg = −detectedTilt` is the rotation that levels it,
    and `EditState.straighten` holds that value (positive = clockwise in canvas coordinates).
  - `straightenZoom(deg, cropW, cropH) = cos θ + max(w/h, h/w) · sin θ` — the smallest magnification for which
    a rotated crop still fills the output rectangle, so no blank corners ever show.
  - `computeStraighten(cropW, cropH, imgW, imgH, deg)` → `{ active, deg, rad, zoom, scaleX, scaleY }`;
    |deg| ≤ 0.05 is treated as level (identity, zoom 1).
- `src/lib/looks.ts` — `renderEditedPhoto` now applies straighten for real: translate to output centre →
  rotate → scale by `(imgW/cropW, imgH/cropH) · zoom` → translate to the crop centre → draw the source.
  Skipped when `straighten` is 0/absent or when "Show original" (`bypassEdits`) is on.
- `src/components/ViewfinderView.tsx` — live camera only:
  - **Live histogram** (bottom-left of the stage, 48 bins, sqrt-scaled, red at the shadow/highlight ends,
    amber in the highlight shoulder), redrawn on every 130 ms sampler tick.
  - **Clipping zebra** — diagonal amber/charcoal stripes over pixels with luma ≥ 0.985, shown as soon as
    clipping exceeds half the EXPO gate limit (1.75%) and hidden again when clean.
  - **Horizon coach line** — spans the stage at the active frame's vertical centre, rotated to the
    detector's tilt: solid green `LEVEL` when the LEVEL gate passes, dashed white `TILT ±X.X°` otherwise.
  - Haptic ticks on auto-shoot arming (`8 ms`) and a double-buzz when the duplicate guard blocks re-firing.
- `src/components/EditorView.tsx` → **Frame** tab — new **STRAIGHTEN** panel: `Auto level` applies the active
  frame's suggested tilt (`tiltDeg`), `Reset` returns to 0°, a −20°..+20° slider (0.1° steps) trims it, and the
  value is persisted with the project. Captures auto-apply the selected frame's `tiltDeg`; picking another
  frame suggestion updates it. Legacy projects without `straighten` load as 0°.
- `scripts/verify_straighten.ts` — Node harness: `npx rolldown scripts/verify_straighten.ts -f esm -p node -o scripts/_verify/verify_straighten.mjs && node scripts/_verify/verify_straighten.mjs`
  (zoom monotonicity, clamping, exact inverse-map corner coverage across aspects and ±20°, synthetic
  tilted-horizon round-trip proving the sign convention levels +6°/−8°/±12.5°/±20° with zero blank pixels).

---

# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
