# Sightline — Ultra-Low-Token Gemini, Flagship UI & Pro Features Spec

Synthesized from **Wave 2: 3 parallel Gemini Helium (Medium) subagents** + live web research on Gemini 2.5 free-tier limits, *Halide Process Zero*, *Leica LUX*, *Adobe Project Indigo*, and *iOS 18 `LockedCameraCapture`*. **Research-only — no code modified.**

---

## Part 1 — Ultra-Low-Token Gemini Free API Engineering
### Real Free-Tier Limits (Web Verified)
- **`gemini-2.5-flash`:** ~10 RPM, ~250–500 RPD, 250K TPM
- **`gemini-2.5-flash-lite`:** ~15 RPM, ~1,000 RPD, 250K–1M TPM
- **The Flat `258`-Token Image Rule:** Any single image `≤ 384–768px` costs a **flat `258` visual tokens** (larger images tile into `768×768` blocks, multiplying cost).
- **Hidden Cost Trap:** Always set `thinkingConfig: { thinkingBudget: 0 }` on `gemini-2.5-flash` so hidden reasoning tokens never eat your output quota.

### North Star Result: **Full 36-Shot Photo Walk = 7 API Calls Total (>98% Savings!)**
| Technique | How It Works | Savings |
|---|---|---|
| **Never Call Gemini (10/16 Actions)** | Live framing, horizon, ETTR, WB cast, headroom, blur, clutter gate, `dHash` duplicates, perspective fix, and time/light film-stock match run **100% locally** (`0 / 0` tokens). | **100%** |
| **Composite Sprite-Sheet Trick** | Pack **6 burst shots** into 1 `512×768` (`2×3`) grid or **4 roll frames** (`H1, H2, H3, WORST`) into 1 `512×512` (`2×2`) grid with burnt-in corner indices `0..5`. | **75–83% img tokens & RPD** |
| **Single-Char Enum Schema** | `{"p":0,"a":1,"l":0,"e":-0.3,"t":"...","c":"...","s":"...","h":1,"w":"...","y":"..."}` (~45 tok) vs verbose JSON (~82 tok). Optional pipe-delimited Eco Mode (~28 tok). | **−45% to −66% output tokens** |
| **Pre-Filter Gating** | Block `dHash` duplicates (Hamming `≤ 4`), blurry frames (Laplacian `< τ`), severe tilt (`> 8°`), and blown/black frames before they hit the API. | Eliminates junk calls |
| **1-Call "Full Brief" Batch** | Piggyback Coach + 3 Shot Ideas + Film Look + Caption into one single `512px` call (`~380 in / ~135 out`). | **−68% tokens, −75% RPD** |
| **Static Prefix Hygiene** | Put fixed rubric + enum legends (`Looks: 0=portra..7=hp5`) in `systemInstruction` (~72 static tokens); user message is only `TASK:BRIEF f=24,ev=-0.3...` (~18 dynamic tokens). | Implicit prefix caching |

### Model Router & Local Token Ledger
- **Cascade:** `T0 Local CV` → `T1 gemini-2.5-flash-lite` (triage/captions/burst sprite/Eco) → `T2 gemini-2.5-flash` (3-shot ideation/hero rerank/roll critique) → `T3 gemini-2.0-flash` (failover) → `T4 Local CV` (`4.5s` timeout).
- **Budget Guard Modes:** `NORMAL` (`< 75%` RPD) → `ECO` (`75–97%`, demote all to `flash-lite` + pipe format) → `LOCAL_ONLY` (`≥ 98%` or offline).
- **HUD Dot:** Tiny 6px status pill emphasizing savings (`"31 cached · 19 gated"`).

---

## Part 2 — Flagship Pro Camera & Darkroom UI/UX System
Inspired by **Leica M11 / Halide Mark II / Blackmagic Cam / Darkroom**: pure OLED matte-black (`#000000` / `#080809` / `#121214`), tungsten amber (`#F0A830`), warm silver halide white (`#F5F3EE`), `0.5pt` hairlines, tabular monospace telemetry.

### One-Handed Thumb-Zone Map (`393×852` / `402×874 pt`)
- **Z0 (`59–62 pt`):** Pure `#000000` Dynamic Island bezel blend.
- **Z1 (`40 pt`):** Top telemetry bar (brand dot, exposure/sun badge, `AI` pill, Grid/HUD icon).
- **Z2 (`524–540 pt`):** Full-bleed `3:2` / `4:5` viewfinder with **max 2 floating frosted coach pills** (`Z2b`) docked `12 pt` above Z3.
- **Z3 (`64 pt`):** Engraved lens-barrel **Prime Switcher** (`13 · 24 · 28 · 35 · 50 · 85mm`) + swipeable **Rotary Dial** (`AUTO · EV · S · ISO · F · WB`).
- **Z4 (`131 pt`):** Centered `76 pt` mechanical shutter ring (`SEEKING` → `CLOSE` → `LOCKING 450ms` → `FIRED` dual-stage curtain blink), left Library thumb + `G/C/M` mode flip, right `[Idea]` + `[Look]` pill.
- **Z5 (`34 pt`):** Swipe-up handle to **Pro Drawer** (32 Recipes, Sun Math, Histogram/Zebras/Peaking, Roll Report).

### Signature Tactile Controls
- **Rotary Dial:** `14 px` per 1/3-stop detent, exponential flick inertia (`e^(-t/0.14s)`), double-tap reset to `AUTO`, `CoreHaptics` transient ticks (`0.28` minor, `0.55` major).
- **Shutter Ring States:** 360° amber→green `450 ms` sweep + rising continuous haptic + matte black curtain blink (`240 ms`) + thumbnail arc into library + film-advance ratchet click (`110 ms` after click).
- **Darkroom Split-Drag Wipe:** Full-height `1 pt` divider with `32×32 pt` handle, haptic tick at `50%`, corner labels auto-fade after `1.2s`; press-and-hold anywhere else previews `100% ORIGINAL`.
- **4 Pro Print Border Templates** (all support `#FF6B2B` glowing **Quartz Date Stamp** `'26 12 20`):
  1. *Leica Minimal* (matte `#0A0A0B` or `#FAFAF8`)
  2. *Archival Gallery* (warm cotton rag `#F4F1EA` + italic serif title + blind-deboss `№ 04 / 36`)
  3. *35mm Film Rebate* (emulsion black + procedural sprockets + amber edge print)
  4. *Editorial Magazine* (masthead top + `0.5pt` divider rules + GPS coords + mono specs)
- **Delight Moments:** Diagonal contact-sheet develop wave (`18 ms` stagger per frame) when a 36-frame roll completes; 3D card-flip deal (`rotateY 90°→0°`) for **3-Shot Ideas**; full Dynamic Type & high-contrast accessibility.

---

## Part 3 — Pro Features Gap & Math/API Implementation Spec

| Priority | Feature | Core Implementation (Local / Free) |
|---|---|---|
| **P0** | **Process Zero (12MP Bayer DNG) + ProRAW Toggle** | Single-frame un-fused Bayer DNG on physical lenses via `CIRAWFilter` (`noiseReduction=0`, `sharpness=0`, `localToneMap=0`, `boost=0`) for organic Leica/film texture; ProRAW 12/48MP toggle for extreme DR. *(Ref: `scodes73/rawPipeline`, `JKleissJL/iCamera-Pro`)* |
| **P0** | **Tone Curves + 3-Way Color Wheels** | Monotone **Fritsch-Carlson cubic spline** (256-entry 1D LUT, zero overshoot) for Master/R/G/B + **ASC CDL** Lift/Gamma/Gain wheels (`pow(max(0, c*slope + offset), power)`). Full iOS & WebGL2 parity. |
| **P0** | **Batch Edit Sync & Recipe Copy/Paste** | `RecipeMask` (`lut`, `curves`, `colorWheels`, `hsl`, `analog`, `border`) merges selectively across a 36-frame roll via `SightlineSidecar v1` JSON (`IndexedDB` / `Documents/Recipes/`). |
| **P1** | **Perspective / Keystone Correction** | Sobel + Hough/RANSAC vertical vanishing point + 3×3 **DLT homography** (`Accelerate` / WebGL2 `u_invH`) + `CIPerspectiveCorrection` + `Mantis` handles + inscribed safe crop. |
| **P1** | **Depth-Map Portrait Bokeh & Local Masking** | `AVDepthData` (`f/1.4–f/16` CoC math) + `VNGenerateForegroundInstanceMaskRequest` / `VNGeneratePersonSegmentationRequest` + custom Metal disc-kernel specular bokeh. |
| **P1** | **Best-Shot Picker + Light-Trail Averaging** | Variance of Laplacian + Eye Aspect Ratio (`EAR < 0.20` blink reject); Spectre-style `Mean`/`Max`/`Median` aligned running accumulator via `VNTranslationalImageRegistrationRequest` (works on WebGL2 too!). |
| **P1** | **Analog Imperfections** | `#FF5A1F` quartz date stamp, single-pass Metal/WebGL2 vintage lens shader (Brown-Conrady barrel `k1`, lateral CA R/B shift, `cos⁴θ` micro-vignette), gate borders, optional `01/36` locked **Mystery Roll** counter. |
| **P2** | **Handheld Night Stack** | 4–8 locked linear Bayer burst frames, 32×32 pyramid tile alignment + robust rejection weight (`+1.5 stops` cleaner shadows, zero neural sharpening). |
| **P2** | **iOS 18+ System Integration** | `LockedCameraCapture` Lock Screen / Control Center extension (ref: `JuniperPhoton/LockedCameraCaptureExtensionDemo`, `yimajo/AVCamBuildingACameraApp`), `onCameraCaptureEvent` Camera Control button, `AppIntents` Action Button/Siri, NOAA Solar `WidgetKit` widget, `WatchConnectivity` remote shutter + framing dot. |

---

## Your Complete 4-Doc Blueprint (Ready to Build!)
1. [OPEN_SOURCE_STACK.md](OPEN_SOURCE_STACK.md) — Mature GitHub repos, 10,000+ free `.cube` LUTs, SPM packages
2. [ARCHITECTURE_BLUEPRINT.md](ARCHITECTURE_BLUEPRINT.md) — 60 FPS iOS actor topology, `33³` `.bin` LUT spec, `SightlineSidecar v1`, bug fixes
3. [COACH_IDEAS_AND_REPORTING_SPEC.md](COACH_IDEAS_AND_REPORTING_SPEC.md) — Beginner-to-pro AI Coach, Ghost Auto-Shutter, 36-Frame Roll Mentor, Sun Math & 32 Shot Recipes
4. [PRO_UI_TOKENS_AND_FEATURES_SPEC.md](PRO_UI_TOKENS_AND_FEATURES_SPEC.md) — >98% Gemini token savings, Leica/Halide OLED UI system, and P0–P2 Pro Features
