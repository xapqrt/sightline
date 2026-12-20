# Sightline — QA, Automated Testing, Color Regression & Profiling Spec (Wave 5)

**Research-only — no code edited.** Covers `vitest` + Playwright (Web) and `Swift Testing` + `XCTest` + `Instruments` (iOS) sharing `tests/vectors/*.json` for exact TS↔Swift parity.

## 1. Deterministic Unit & Math Test Matrix
- **`sRGB ↔ Linear`**: 1,000-step ramp, round-trip `< 1e-6`.
- **`Linear sRGB ↔ Display P3` (D65)**: white `(1,1,1)` `< 1e-6`, round-trip `< 1e-4` (no premature clamp inside linear space).
- **`CAT16` WB**: identity `D65→D65` `< 1e-6`, round-trip `< 1e-5`, finite across `2000K..12000K`.
- **`OKLab / OKLCH`**: round-trip `< 1e-4`, zero `NaN` via `cbrt`.
- **`AgX` Tone Curve**: strictly monotonic neutral ramp, neon `(10, 0, 0.5)` chroma strictly decreases (desaturation rolloff), bounded `[0, 1]`.
- **`33³` `.cube` / `.bin` LUT**: identity LUT preserves every pixel `< 1/255` (mean `< 0.2/255`); `.cube` vs `.bin` parity `< 1e-6` (F32) / `< 1/65535` (F16); malformed headers return typed errors.
- **`k(θ)` Inscribed Auto-Straighten**: `1:1 @ 45° → 0.707107`, `3:2 @ 45° → 0.565685`; **0 black corners** across `θ ∈ [0°, 45°]`.
- **`dHash` 64-bit Hamming**: identical `0`, slight crop `≤ 4`, distinct scene `> 16`.
- **`ETTR` & `Sherman-Morrison`**: degenerate all-0/all-255 finite; `10,000` updates NaN/Inf-free, matches closed-form ridge `< 1e-4` over 500 non-forgetting steps.
- **`SunCalc`/NOAA**: equinox `2026-03-20T12:07Z @ (0,0)` `90° ± 0.5°`, summer/winter solstices `±0.5°`, polar day/night returns `null`.
- **`SightlineSidecar v1` Fuzz**: 1,000 fuzzed mutations, 0 crashes, unknown fields preserved.
- **Saddle-Stitch Zine Imposition (`P=4,8,40`)**: every pair sums to `P+1`, exact permutation `{1..P}`.
- **TS ↔ Swift Score Parity**: `|TS - Swift| ≤ 2 pts` across 50 fixture frames.

## 2. Golden-Image Visual Regression (Synthetic Procedural Charts)
- **Skin-Tone Protection (`128×128`)**: `Δh° ≤ 2°`, `ΔC ≤ 0.015`, `SSIM ≥ 0.995`.
- **Highlight Rolloff Ramp (`256×64`)**: `ΔE2000 ≤ 1.2`, monotonic, `SSIM ≥ 0.993`.
- **Halation Ring (`128×128`)**: radial red-orange `R > G > B`, asymmetry `< 2%`, `SSIM ≥ 0.990`.
- **35mm Sprocket Alignment (`240×160`)**: mask IoU `≥ 0.99`, `0` overwritten inner pixels.
- **Quartz Date Stamp (`160×120`)**: bbox drift `≤ 1px`, `SSIM ≥ 0.985`.
- Cross-platform WebGL2 ↔ Metal parity: `ΔE2000 ≤ 2.0`, `SSIM ≥ 0.985`.

## 3. Hard Performance & Battery Budgets
- **Cold launch → live frame:** `< 300 ms` (iPhone 15 Pro), `< 450 ms` (12/13), `< 900 ms` TTI (Web).
- **Viewfinder 60 FPS:** `≤ 16.6 ms` p95 (`≤ 12 ms` p50), Vision `≤ 8.0 ms` p95 on 320px ring buffer.
- **Peak RAM:** Live `< 140 MB` iOS / `< 96 MB` Web; 48MP Edit Proxy **`< 250 MB` iOS / `< 128 MB` Web**; Carousel export `< 22 MB` extra.
- **Battery (36-shot walk, 15–20 min):** `≤ 180–220 mAh` (~5–6%).
- **9:16 Reel encode (`1080×1920`, 3–5s):** `~1.1–1.6 s` iOS / `< 5.0 s` Web.
