# Sightline — Physical Feel, Edge ML & Film Color Science Spec (Wave 3)

Synthesized from **Wave 3: 3 parallel Gemini Helium (Medium) subagents** + live web lookups (`Depth Anything V2` CoreML ANE benchmarks, `Zero-DCE++`, analytical `AgX` / `OKLab`, `CoreHaptics` AHAP repos). **Research-only — no code modified.**

---

## Part 1 — Mechanical Sound Synthesis, CoreHaptics AHAP & Voice Coach
- **Zero-MP3 Procedural Audio (`48 kHz` mono, pooled buffers, `tanh` soft-clip + `-1.0 dBFS` ceiling):**
  - *Leica M cloth focal-plane shutter* (`62 ms`: `165→58 Hz` damped triangle thump + `1.35 kHz` cloth burst + `+34 ms` second curtain catch & rubber stop tick)
  - *SLR mirror slap + brass escapement* (`118 ms` in Manual `M` mode, scales slightly with slow shutter)
  - *35mm film advance ratchet* (`+110 ms` sample-accurate post-shutter: 5 rising clicks `2.95→3.78 kHz` + spring return)
  - *Velocity-scaled rotary dial detent tick* (`16 ms` throttle gate, pitch/gain scaled by angular speed)
  - *Auto-Shutter Lock chime* (pure muted `D5 587.33 Hz` + `A5 880 Hz` glass-bell harmonic)
- **6 Ready-to-Bundle `CoreHaptics` `.ahap` Files** (`detent_minor`, `detent_major`, `horizon_lock`, `auto_shutter_ramp_450ms`, `shutter_fire`, `roll_complete_stamp`) + exact `navigator.vibrate(...)` Web fallbacks.
- **Hands-Free Whisper Voice Coach (Tripod / Self-Portrait Mode):** 2-syllable cues (`"got it"`, `"hold"`, `"level"`, `"left/right"`, `"up/down"`, `"closer/back"`), Schmitt-trigger deadzones (`10%` enter / `6%` clear), `2.4s` same-cue / `1.1s` axis / `0.9s` global cooldowns, immediate `P0` preemption, AirPods vs speaker loudness routing.
- **Master Motion Token Sheet:** Exact `(stiffness, damping, mass)`, SwiftUI `Spring(response, dampingFraction)`, and CSS `cubic-bezier(...)` curves for all 15 transitions (`90+60+90ms` shutter blink, `450ms` ring sweep, `18ms` diagonal roll develop wave, `360ms` 3-shot card flip) + `prefers-reduced-motion` fallbacks.

---

## Part 2 — Tiny Offline Edge ML Bundle (`< 35 MB` Hard Cap)
| Platform | Bundled Core ML (Offline) | Total Size | Optional Lazy Download |
|---|---|---:|---|
| **iOS Native** | Apple Vision (`0 MB`: Face Landmarks/Blink, `VNGenerateForegroundInstanceMaskRequest`, Horizon, Fast Text-Box no-cut guard) + `trainedWeights.json` (`1 KB`) + `NIMA-MobileNetV2-FP16` (`6.4 MB` tie-breaker) + `Zero-DCE++-FP16` (`0.25 MB` low-light curve net) | **`~6.7 MB` ML** (`~10 MB` w/ 12 LUTs) | `Depth Anything V2 Small` palettized (`~25–28 MB`, **`17.4 ms` on iPhone 15 Pro Max ANE!**) |
| **Web / PWA** | `trainedWeights.json` + `YuNet INT8` (`0.10 MB` MIT face/5-pt) + `Zero-DCE++` (`0.25 MB`) + `PP-OCRv4 Mobile Det FP16` (`2.4 MB` text no-cut guard) + `NIMA-FP16` (`6.4 MB`) | **`~9.3 MB` ML** (`~12 MB` w/ ORT WASM) | `MiDaS v2.1 Small INT8` (`16.9 MB`) or `DA-V2 Small` (`25–30 MB`, WebGPU) + `MODNet FP16` (`12.5 MB`) |

- **Explicit Skips:** `FastSAM-s` (45 MB + AGPL-3.0), `RMBG-1.4` (176 MB + non-commercial), `LAION/CLIP` (170 MB encoder bloat).
- **Thermal/RAM Rules:** Keep live 60 FPS viewfinder free of CoreML models (Vision only on 2-slot 320px buffer); lazy-load & unload heavy optional models after `30s` (iOS) / `60s` (Web) idle or memory warning.
- **License Note:** Official `Zero-DCE++` weights are CC BY-NC 4.0 — fine for personal use; retrain on MIT/Apache code if ever shipping commercially.

---

## Part 3 — True Film Color Science & Print Calibration
- **Canonical Linear Pipeline:** `Sensor/P3` → `Linear Working Space` → `Exposure (2^EV)` → **`CAT16` White Balance Adaptation** → **Physical Linear Halation** (pre-LUT) → **`AgX` Inset/Log2/Sigmoid/Outset** (desaturates neon highlights like real film!) → **`33³` `.cube`/`.bin` LUT (sRGB)** → **`OKLab / OKLCH` Perceptual Vibrance & Skin-Tone-Protected 8-Band Mixer** (`h ≈ 40–70°` masked!) → **3-Layer Dye-Cloud Grain** → **DPI-scaled Luminance Output Sharpening** → `sRGB` (social) or `Display P3` (Apple Photos/print) ICC embed.
- **8 Signature Film Stock Physics Tables:** Exact toe lift, shoulder latitude, highlight/shadow tints, grain size/chroma %, halation strength, and ideal lighting for **Portra 400, Gold 200, Ektar 100, CineStill 800T, Tri-X 400, Ilford HP5+ 400, Classic Chrome, Velvia 50**.
- **300 DPI Gallery Print Matrix:** `4×6"` (`1200×1800`), `5×7"` (`1500×2100`), `8×10"` (`2400×3000`), `11×14"` (`3300×4200`), `12×18"` (`3600×5400`), Instagram `4:5` (`2048×2560`), Story `9:16` (`2160×3840`) + **matte cotton dark-print warning** (`p50 < 0.14` linear → suggest `+0.35` to `+0.65 EV` paper lift) + viewing-distance `σ` sharpening formula.
- **Open-Source Shader Refs:** `bWFuanVzYWth/AgX`, `allenwp/AgX-GLSL-Shaders`, `dmnsgn/shaders-tone-map`, `somejohnbforya/whitepoint`.
