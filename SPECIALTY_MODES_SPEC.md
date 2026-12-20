# Sightline — 4 Specialty Pro Shooting Modes Spec (Wave 5)

All pure math/DSP (0 Gemini tokens by default; optional 1-call `Pair Idea` on Double Exposure). **Research-only — no code edited.**

1. **Street Candid "Zone Focus" Mode (0 AI Tokens):**
   - Exact hyperfocal math (`H = f² / (N * c_eff) + f`, `c_eff = c_24 * (24 / f_eq)`) for iPhone 15/16 Pro main sensor (`f = 6.86 mm`, `f/1.78`, `c_24 = 0.00815 mm`):
     - `24mm`: **`H = 3.25 m`** (`1.63 m → ∞`)
     - `28mm`: **`H = 3.79 m`** (`1.90 m → ∞`)
     - `35mm`: **`H = 4.74 m`** (`2.37 m → ∞`)
     - `50mm`: **`H = 6.77 m`** (`3.39 m → ∞`)
   - Diopter `lensPosition` mapping + silent cloth shutter + rapid 5–12 frame burst picker (`LapVar` + `FaceSharpness` + `EAR < 0.20` blink reject + `dHash`).
2. **Astrophotography / Milky Way / Moon Mode (0 AI Tokens):**
   - **NPF rule** (`t_NPF = k*(35N + 30p) / (f * cos δ)`) vs legacy `500-rule`: `14.4s` on 48MP main vs `20.8s` (`-31%`, prevents trailing!).
   - Multi-frame aligned linear stack + **master dark-frame subtraction** (`Median{D_1..D_M}`, hot-pixel `> μ + 5σ` suppression).
   - Pure astronomy **Moon illumination `k`**, **Looney 11** (`t = (1/ISO)*(N/11)²`), and **Milky Way Galactic Center** alt/az window.
   - **Red OLED Night-Vision UI (`#000000` bg, `#991B1B` ink)** preserving scotopic rod vision + tripod gate (`gyroVel < 0.015 rad/s` for `600 ms`).
3. **Macro / Food / Product Studio Mode (0 AI Tokens):**
   - Auto MFD / `MACRO 2 cm · 0.5×` cue (with `500 ms` hysteresis).
   - `CMMotionManager` `-90° ± 1.5°` **flat-lay bullseye lock** (`horizon_lock` haptic).
   - **Softbox window side-light meter** (`ΔEV_LR` across `L/C/R` 75th percentile thirds).
   - **5-level Laplacian Pyramid Focus Stacking** (`K = 2..5` diopter brackets, `γ = 4.0` soft-max energy weights).
4. **Authentic In-Camera Double Exposure:**
   - Real-time 60 FPS live ghost blend of Frame 1 + Frame 2 (`Additive` w/ `AgX`, `Screen`, `Lighten`, `Soft Light`, `Multiply`), opacity dial, auto-EV hint (`-0.7 EV` for Add/Screen).
   - Optional 1-tap Gemini **`Pair Idea`** (`~38` output tokens, `dHash` cached) + instant zero-AI `FastHistogram` fallback.
