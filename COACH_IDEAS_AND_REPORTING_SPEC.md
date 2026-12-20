# Sightline — Beginner-to-Pro AI Coach, Auto-Reporting & Shot Ideas Spec

Synthesized from **3 parallel Gemini Helium (Medium) research subagents** + live App Store / `SunCalc` web research. **Research-only — no code edited yet.** Ready to build alongside [ARCHITECTURE_BLUEPRINT.md](ARCHITECTURE_BLUEPRINT.md) and [OPEN_SOURCE_STACK.md](OPEN_SOURCE_STACK.md).

---

## Why Paid iOS Apps Fail Beginners (Verified App Store Gaps)
- **Framed:** Great live framing + film looks, but users report aggressive upgrade walls restricting overlays, exports, and pro tools.
- **Unscripted:** Huge pose library, but notoriously restrictive paywall locking core categories behind steep subscriptions; static Pinterest-style cards ignore what's *actually* in front of your lens.
- **Pose AI:** Portrait-only + expensive weekly/credit burn ("token anxiety") on failed generations.
- **Halide / Moment / Pro Apps:** Raw histograms and manual dials with zero plain-English translation for beginners.
- **PhotoPills:** Powerful solar planner, but dense maps/AR tables overwhelm beginners with no framing or film-look link.

**Sightline's Edge:** One uninterrupted, free, local-first loop:
```text
[1. Idea] → [2. Guided View + Ghost Auto-Shutter] → [3. 33³ .cube Film Look] → [4. EXIF Specs Border] → [5. Roll Auto-Report]
```

---

## Part 1 — Real-Time AI Camera Coach & "Ghost Match" Auto-Shutter
### Zero-AI Live HUD Cues (0 Tokens, 5–8 Hz Vision + 15–20 Hz Histogram + 60 Hz IMU)
Show **at most 2 active pills** at once (priority: `Horizon > Clutter > Headroom > Weight Arrow > ETTR`):
1. **Horizon Level Snap:** `CoreMotion` + `VNDetectHorizonRequest` complementary filter; center hairline snaps **amber → white** + haptic tick at `|θ| < 0.45°`.
2. **Visual-Weight Arrow:** Saliency centroid vs. nearest rule-of-thirds point → `← STEP LEFT` / `→ STEP RIGHT` / `↑ TILT UP` / `↓ TILT DOWN` (deadzone `0.06`).
3. **ETTR Highlight Warning:** `FastHistogram` `clipPct > 1.8%` → flashing amber tap-to-fix pill `−0.7 EV (protect sky)`.
4. **Prime Focal Badge:** Snaps to `24 / 28 / 35 / 50 / 85mm` with role tag (`WIDE` / `DOC` / `STD` / `PORT`).
5. **Headroom Bar (Portrait):** `VNDetectFaceRectanglesRequest` → green/white when headroom `hr ∈ [0.06, 0.16]` and `eyeY ≈ 0.333`; amber `↑ MORE ROOM` or `↓ LESS SKY` otherwise.
6. **Background Clutter Gate:** 12% border-band edge density vs. interior → `WAIT — BUSY EDGE` when `borderClutter > 0.62`.

### 3-Tier Shot Mode Progression
1. **Guided (Default for beginners):** Ghost target frame + alignment `%` ring + 3-step physical coach card (`STAND` / `HEIGHT` / `WAIT`) + **Auto-Shutter** when locked.
2. **Coached:** Subtle amber direction pills (max 2) + live `0–100` score + prime badge + horizon tick (manual shutter). Auto-nudge after 10 shots scoring `≥ 82` with `< 2.5°` tilt.
3. **Manual / Pure:** Minimal rangefinder HUD, ISO/shutter/EV/WB wheel, focus peaking & zebras.

### Ghost Match Auto-Shutter Math (`0–100%`)
- `S_pos = clamp(1 - hypot(c_l - c_t) / 0.28, 0, 1)`
- `S_scale = clamp(1 - (max(w_l/w_t, w_t/w_l) - 1) / 0.45, 0, 1)`
- `S_roll = clamp(1 - |θ_l - θ_t| / 6.0, 0, 1)`
- `S_clean = clamp(1 - max(0, clutter_l - 0.35) / 0.45, 0, 1)`
- `A_raw = 100 * (0.42*S_pos + 0.20*S_scale + 0.23*S_roll + 0.15*S_clean)` (EMA `0.78*prev + 0.22*raw`)
- **State Machine:** `SEEKING` → `LOCKING` when `A ≥ 92 && |θ_l| ≤ 1.2° && gyroVel < 0.06 rad/s && clutter_l < 0.62` → hold **450 ms** → **auto-capture!**

### Minimal Gemini Live Coach JSON (~65–88 Output Tokens)
```json
{
  "pick": 0, "alt": 1, "look": "portra",
  "title": "Amber Archway", "caption": "Late sun through stone",
  "stand": "2 steps left", "height": "Waist level, tilt up",
  "wait": "Clear left walker", "why": "Cleaner arch framing, no edge clutter",
  "ev": -0.3
}
```

---

## Part 2 — Auto-Reporting & Personal Photography Mentor
### Per-Shot Auto-Report Card (`0` AI Tokens, `<25 ms`)
Tracks `score`, `composition`, `lighting`, `sharpness`, `color`, `horizonTiltDeg`, `visualBalance`, `leadingLines`, `headroomScore`, `headCutFlag`, `chinCutFlag`, `highlightClipPct`, `shadowClipPct`, `focalMm`, `recommendedFocalMm`, `timeOfDay`, `cropDelta = 1 - IoU(raw, best)`, `dHash`, and `keptVsDeleted`.
- **"Your Frame vs. Best Frame" overlay** + delta strip (`Raw 64 → Best Crop 86 (+22) · Δ 0.38 · Level -2.4° · 24mm → 45mm`).
- **Single Biggest Fix** picked by strict priority (`head/chin cut → tilt ≥ 1.5° → highlight clip ≥ 15% → cropDelta ≥ 0.35 → soft sharpness → imbalance → dead-center horizon`).

### 36-Frame Roll Report (Triggered on Manual Close / 90m Gap / 36 Shots)
- **Hero 3 Strip:** Top 3 highest-scoring shots filtered by `dHash` Hamming distance `> 8` (no burst duplicates).
- **Habit Detectors (eligible at `n ≥ 10` shots):**
  - `tilt_bias_right/left`: same-sign `|tilt| > 1.5°` on **≥ 55%** of shots (`n_valid ≥ 6`).
  - `highlight_clipping`: `highlightClipPct > 5%` on **> 30%** of outdoor shots (`n_outdoor ≥ 5`).
  - `shadow_crush`: `shadowClipPct > 12%` on **> 35%** of non-night shots.
  - `too_wide_crop`: median `focalMm ≤ 28` AND median `cropDelta ≥ 0.30` AND median `recommendedFocalMm ≥ 40`.
  - `portrait_head_chin_cut`: `headCutFlag || chinCutFlag` on **≥ 30%** of portraits (or median `headroomScore < 45`).
  - `dead_center_horizon`: `horizonYNorm ∈ [0.44, 0.56]` on **≥ 50%** of horizon shots.
  - `motion_blur_soft`: `sharpness < 45` on **≥ 30%** of frames.
  - `spray_and_pray`: `dHash` Hamming `≤ 6` pairs ≥ **40%** of frames while kept rate `< 45%`.
- **Strongest Discovery:** Cross-tab `(genreHint × focalBucket × timeOfDay)` ranked by `meanScore - 5/sqrt(n)`.
- **1 Personalized 5-Minute Drill** mapped directly to the #1 habit (e.g., *"5-Minute Level Lock"*, *"5-Minute 50mm Feet-Only Drill"*, *"5-Minute Shadow-Safe Metering"*).

### Minimal Gemini Roll Critique (~90–110 Output Tokens / Roll)
Send **only** the compact roll summary JSON + optionally 3 tiny `256px` thumbnails (hero #1, hero #2, worst frame) → returns `{ headline, praise, brutalFix, nextWalk, editorScoreNote }`. Offline/429 fallback synthesizes the exact same 5-field object locally.

### 4–8 Week Progress Tracking & Contact Sheet Export
- Stores `ShotReport` & `RollReportV1` in IndexedDB (`sightline-db` v2) and iOS `Documents/Sightline/Rolls/roll-XXX.report.json`.
- Tracks 3-roll rolling trends: `medianAbsTiltDeg → < 1.0°`, `medianScore` slope (`pts/week`), `medianCropDelta → ≤ 0.20`, and **habit extinction** (3 clean rolls = `resolved`).
- Auto-exports a **2048 × 2560 px** (4:5) analog contact sheet JPEG (6×6 grid, gold hero dots, bottom summary footer).

---

## Part 3 — "What to Depict" Scene Ideation & Offline Shot Recipes
### "Scan the Room / Street" 3-Shot Mode (Minimal Gemini)
1 tap grabs a wide `24mm` `512px` JPEG (gated by `dHash` Hamming `≤ 4` cache) → Gemini returns **3 radically different shots hiding in that exact scene** (~100–120 output tokens):
- `hero`: wide story + environment
- `detail`: tight texture, shadow, reflection, or color pop
- `cinema`: foreground layer, framing-through, silhouette, or leading line

Tapping any card auto-configures the live viewfinder: **prime zoom (`24/35/50/85mm`)**, **physical height pill (`ground`/`waist`/`eye`/`overhead`)**, **ghost overlay**, and **matching `.cube` film look**.

### Zero-AI Sun, Light & Compass Math (`mourner/suncalc` / NOAA Formulas — 0 Tokens)
- Pure JS/Swift math computes solar **elevation `α`**, **azimuth `A_north`**, and **shadow length ratio (`1 / tan(α)`)**:
  - Blue Hour: `-6° ≤ α < -4°` → `cinestill`
  - Golden Hour: `-4° ≤ α ≤ +6°` → `gold` / `portra`
  - Hard Noon: `α > +45°` → hunt geometric shadows → `trix` / `noir`
  - Overcast / Rain Night / Indoor Window → auto-matched recipes & EV hints
- Compass delta `Δψ = ((A_north - phoneHeading + 540) mod 360) - 180` classifies **Backlight (`0–30°`)**, **Rim (`30–65°`)**, **Side-light (`65–115°`)**, **3/4 Front (`115–150°`)**, and **Front-light (`150–180°`)**.

### Curated Offline Shot Recipe Library (`32` Recipes, ~20 KB JSON)
8 categories × 4 recipes (`street`, `golden_portrait`, `minimal_cafe`, `architecture`, `rain_night`, `travel_landscape`, `everyday_objects`, `product_flatlay`), instantly filterable offline by the live solar lighting condition, difficulty, and focal length.
Each card specifies: `id`, `title`, `category`, `difficulty`, `lightingCondition`, `idealFocalMm`, `cameraHeight`, `compositionRule`, `recommendedLook`, `whatToLookFor`, `commonMistake`, `ghostOverlayType` (including `flatlay_grid` locked to `CMMotionManager` pitch `-90° ± 1.5°`).

---

## Ready-to-Build Order (When You're Ready to Code)
1. **Foundation & Bugs** (from `ARCHITECTURE_BLUEPRINT.md`): `Vision` orientation fix, persistent Metal `CIContext`, `dHash` cache + `429` backoff, auto-straighten `k(θ)`.
2. **Shared `33³` `.cube`/`.bin` LUTs** (`src/lib/lut.ts` + `Harbeth`).
3. **0-Token Beginner HUD + Ghost Match Auto-Shutter** (horizon snap, weight arrow, clutter gate, headroom bar, ETTR pill, 3-tier mode switcher).
4. **Sun Math + 32 Offline Shot Recipes + "Scan 3 Shots" Gemini Mode** (`src/lib/sunMath.ts`, `shotRecipes.json`, `SunMath.swift`).
5. **Auto-Reporting & 36-Frame Roll Mentor** (`ShotReport`, `RollReportV1`, habit detectors, 5-minute drills, 2048×2560 contact sheet export).
