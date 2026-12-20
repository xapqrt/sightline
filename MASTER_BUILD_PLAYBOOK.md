# Sightline — Master Build Playbook (Single Source of Truth)

Synthesized from all research docs (`OPEN_SOURCE_STACK.md`, `ARCHITECTURE_BLUEPRINT.md`, `COACH_IDEAS_AND_REPORTING_SPEC.md`, `PRO_UI_TOKENS_AND_FEATURES_SPEC.md`, `SOUND_HAPTICS_COLOR_AND_EDGE_ML_SPEC.md`, `HARDENING_DATASETS_AND_EXPORT_SPEC.md`, `SPECIALTY_MODES_SPEC.md`, `QA_AND_PROFILING_SPEC.md`). **Research-only — no code edited yet.**

---

## 1. Cross-Doc Canonical Decisions (Conflicts Resolved)
| Topic | Canonical Resolution |
|---|---|
| **Gemini image size** | Single call: **`512px` JPEG (q=0.72)**. Burst/crop rerank: **1× `512×768` (`2×3`) sprite**. Roll critique: **1× `512×512` (`2×2`) sprite**. Never exceed `768px` (flat `258` visual tokens). |
| **Gemini wire schema & tokens** | **Single-char enum JSON** (`p,a,l,e,t,c,s,h,w,y,x`) + static `systemInstruction` legend. Eco mode (`75–97%` RPD) uses pipe format. Always set **`thinkingConfig: { thinkingBudget: 0 }`**. `maxOutputTokens`: `96` Coach, `192` Full Brief, `144` Roll, `128` 3-Shot. |
| **8 Canonical `33³` `.bin` LUTs** | Enum `0..7`: `0:portra`, `1:gold`, `2:ektar`, `3:cinestill`, `4:trix`, `5:hp5`, `6:chrome`, `7:velvia` (`"SLUT"` v1 Float16, ~287 KB each). Alias `noir` → `trix` (+ contrast preset). |
| **IndexedDB `sightline-db` v2** | Stores: `photos` (binary **Blob** + `dHash` + `rollId` + `SightlineSidecarV1`), `rolls` (`RollReportV1`), `recipes` (`RecipeMask`), `aiCache` (`dHash` 24h TTL + ledger). `.bin` LUTs live in **Cache Storage**. Surface `QuotaExceededError`. |
| **API key security & transport** | **`x-goog-api-key` header** + `URLSession(.ephemeral)` / `cache: 'no-store'`. iOS: **Keychain** (`AfterFirstUnlockThisDeviceOnly`). Web: **`sessionStorage`** (optional PBKDF2 310k + AES-GCM-256). |
| **Canonical color pipeline** | `Sensor/P3 → Linear → 2^EV → CAT16 WB → Linear Halation → AgX → 33³ LUT (sRGB) → OKLab/OKLCH (skin-protected) → 3-Layer Grain → DPI Luminance Sharpen → sRGB/P3 ICC`. |
| **iOS architecture & packages** | Keep **only** `EXIFKit`, `Harbeth`, `Mantis`, `FastHistogram` (skip `MetalPetal`). Thin `ContentView` + `@MainActor @Observable SightlineViewModel` + `actor CaptureService` (`[Int64: CheckedContinuation]` keyed by `settings.uniqueID`) + `actor VisionAnalyzer` (2-slot 320px ring buffer) + persistent `CIContext(mtlDevice:)`. |
| **Quartz date stamp token** | **`--quartz-stamp: #FF6B2B`** everywhere. |

---

## 2. Exact 8-Step Build Sequence
1. **Security, Crash-Safety & Core Bugfixes:** Keychain/`sessionStorage`, `x-goog-api-key` header, `sightline-db` v2 Blobs, `dHash` cache + `429` backoff + 60s circuit breaker, `CGImagePropertyOrientation` fix for Vision, `uniqueID` capture map, atomic `tmp→fsync→rename`, privacy-safe metadata strip.
2. **Shared `33³` `.bin` LUTs & Linear Color Pipeline:** `scripts/pack_luts.py`, `src/lib/lut.ts`, `colorPipeline.ts`, `curvesAndWheels.ts`, `DarkroomEngine.swift` (persistent `CIContext`, `2048px`/`1600px` proxies, tiled 48MP export).
3. **Ultra-Low-Token Gemini Router & Full Brief:** `T0→T4` model cascade, `thinkingBudget: 0`, enum/pipe parsers, sprite-sheet packer, budget guard (`NORMAL`/`ECO`/`LOCAL_ONLY`), HUD savings dot, alt-text piggyback.
4. **60 FPS Camera Actor Topology + Live Telemetry:** `CaptureService` (physical lenses + Process Zero Bayer DNG + ProRAW), `MotionService` 60 Hz, `MetalRenderQueue` + `FastHistogram` 15–20 Hz, `VisionAnalyzer` 5–8 Hz, complementary horizon filter, `k(θ)` auto-straighten, `<300ms` cold launch.
5. **Flagship OLED UI, Tactile Controls & Ghost Auto-Shutter:** `#000000` Z0–Z5 thumb zone, engraved prime switcher (`13·24·28·35·50·85mm`), rotary dial (`14px`/1/3-stop), shutter lock ring (`450ms` sweep), max 2 floating coach pills, 3-tier `Guided`/`Coached`/`Manual` modes.
6. **Procedural Sound, 6 AHAP Haptics & Whisper Voice:** 48 kHz Leica M shutter, SLR mirror slap, `+110ms` film advance ratchet, velocity-scaled detent ticks, D5+A5 lock chime, 6 `.ahap` files + `navigator.vibrate`, Schmitt-trigger Whisper coach, `prefers-reduced-motion`.
7. **Sun Math, 32 Offline Recipes, Darkroom Borders & Specialty Modes:** `sunMath.ts`/`SunMath.swift`, `shotRecipes.json`, Scan-3-Shots card-flip, split-drag wipe, `Mantis` bridge, `RecipeMask` batch sync, 4 print borders + `#FF6B2B` quartz stamp, 300 DPI print matrix + matte dark-print warning.
8. **Auto-Reporting, Taste Learning, Social/Zine Export & QA:** `ShotReport`, `RollReportV1`, 8 habit detectors, 5-min drills, `13×13` Sherman-Morrison online taste learning (`β_max=0.65`), `2048×2560` contact sheet, IG carousel (STORE ZIP), OKLab diptych/triptych, `9:16` process reel, A5 saddle-stitch zine, `vitest` + `Swift Testing` + golden-image tests.

---

## 3. Top 10 Integration Traps to Avoid
1. Omitting `thinkingConfig: { thinkingBudget: 0 }` on `gemini-2.5-flash` (silently burns quota & truncates JSON).
2. Feeding linear values into sRGB/Rec.709 `.cube` LUTs or applying `AgX` twice.
3. Hardcoded `VNImageRequestHandler(..., options: [:])` without `CGImagePropertyOrientation`.
4. Retaining full-res `CMSampleBuffer` inside Vision / SwiftUI (starves `AVCaptureSession` pool).
5. Single `captureCompletion` closure (race on burst / auto-shutter + manual tap).
6. Silent `QuotaExceededError` / base64 Blobs / unclosed `ImageBitmap` on 48MP mobile Safari.
7. Adding `MetalPetal` alongside `Harbeth` (duplicate GPU texture caches).
8. Un-gated indoor horizon detection (`conf < 0.35` or `|θ_vis - θ_imu| > 12°`) or missing `k(θ)` crop.
9. Flatlay gimbal lock (gate by pitch `-90° ± 1.5°`, not roll).
10. Non-atomic writes & `?key=` / `@AppStorage` API key leaks.
