# Sightline Spec-vs-Code Gap Audit

Audited all 17 root `.md` specs plus `docs/ML_REALITY.md` and `docs/WEBGPU_SPIKE.md` against `src/`, `scripts/`, and `ios/`.

---

## 1. Already Built & Verified in `src/`

- **Core Filmic v2 & Zero-Token Auto-Develop:** `src/lib/develop.ts`, `src/lib/autoDevelop.ts`, `src/lib/looks.ts`, plus `src/lib/renderCore.ts`, `renderWorker.ts`, and `renderClient.ts` (off-main-thread Worker wrapper with sync fallback and byte-identical parity).
- **Composition, Auto-Straighten & Decisive Moment:** `src/lib/composition.ts` + `trainedWeights.json`, `src/lib/straighten.ts` (exact inscribed zoom, zero blank corners), `src/lib/decisiveMoment.ts` (5 gates, 240 ms hold FSM, dHash dup guard, blur/clip-vetoed burst scorer), wired in `ViewfinderView.tsx` (histogram, zebra, horizon line, haptics) and `EditorView.tsx` (straighten panel, burst alternate swap).
- **Culling, Taste Learning, Roll Reports & Sun/Recipes:** `src/lib/culling.ts`, `src/lib/rollReport.ts`, `src/lib/taste.ts` (`sightline.taste.v1`), `RollReportOverlay.tsx`, `TasteTrainerOverlay.tsx`, `src/lib/sun.ts` (NOAA/Meeus math + polar/NaN handling), `src/lib/recipes.ts`, `src/hooks/useLightRecipes.ts`, `RecipesSheet.tsx`.
- **Isolated Prototypes:** `?gpu=bench` WebGPU spike (`src/lib/gpu/filmicLutShader.ts`, `webgpuBench.ts`, `GpuBenchView.tsx`) and flag-guarded ML bench stub (`scripts/bench_ml.ts`, `docs/ML_REALITY.md`).
- **iOS Scaffold:** `ios/Sightline/` (5 Swift files + `project.yml`) — not buildable without Xcode / macOS CI runner.

---

## 2. Top 10 Highest-Leverage Unbuilt Features / Algorithms (Still Docs-Only)

1. **Security & Crash-Safety Hardening (P0):**
   - `src/lib/gemini.ts`: Move key out of plaintext `localStorage` → `sessionStorage` (optional AES-GCM); switch `?key=` → `x-goog-api-key` header + `cache: 'no-store'`.
   - `src/lib/storage.ts`: Upgrade `sightline-db` v1 → v2 (`photos` binary `Blob`s, `rolls`, `recipes`, `aiCache`); surface `QuotaExceededError`.
   - `ios/`: Move Gemini key to Keychain; pass `CGImagePropertyOrientation` to `Vision` in `CompositionEngine.swift`; key capture continuations by `uniqueID` in `CameraEngine.swift`; reuse persistent `CIContext(mtlDevice:)` in `DarkroomEngine.swift`.
2. **Ultra-Low-Token Gemini Router (`>98%` savings):** `thinkingConfig: { thinkingBudget: 0 }`, `dHash` 24h cache, 429/503 exponential backoff + 60s circuit breaker, single-char enum/pipe schema, `2×3`/`2×2` sprite-sheet packer, `T0→T4` cascade/Eco budget guard.
3. **Shared `33³` `.cube`/`.bin` `"SLUT"` v1 LUT Engine + ACES 2.0 / AgX DRT:** `scripts/pack_luts.py`, `src/lib/lut.ts`, tetrahedral LUT sampling, and datasheet-accurate open-license LUTs.
4. **ISO 21496-1 Gain-Map HDR Export & Privacy-Safe Metadata Strip:** Ultra HDR JPEG-R export (`bhouston/hdrify` / `MONOGRID/gainmap-js`), EXIF/GPS stripping toggle, optional C2PA/AI-edit badge.
5. **Upgraded Auto-Grading Pipeline:** OKLab `L`-only CLAHE, Fast Guided Filter / 3D bilateral grid clarity, `Shades-of-Gray p=6` + `Grey-Edge` AWB, `Reinhard OKLab` / `MKL` movie-still color transfer, k-means++ split-toning (`C ≤ 0.035`).
6. **Tone Curves + 3-Way ASC CDL Color Wheels + Batch `RecipeMask` Sync.**
7. **Sherman-Morrison Online Ridge Taste Model + Real Datasets (`GAICD`, `FCDB`, `CADB`).**
8. **36-Frame Roll Report Expansion + Exports:** 8 behavioral habit detectors, `2048×2560` contact-sheet JPEG export, IG carousel STORE ZIP, OKLab diptychs, `9:16` process reel, A5 zine.
9. **Procedural Web Audio / AHAP Sound & Accessibility Layer:** 48 kHz Leica M shutter/ratchet/lock chime, Whisper voice coach, `.ahap` haptics, full `aria-label` / VoiceOver announcements, `prefers-reduced-motion`.
10. **Native Pro Capture / Cine / Rescue / Scout Modules (iOS):** LiDAR dark AF & distance badge, Apple Log 2 decode curve, HDR+ burst night stack (`martin-marek/hdr-plus-swift`), timelapse/hyperlapse, Vision panorama, LaMa CoreML cleanup, OKLab frequency separation, Camera-Roll Rescue (`VNGenerateImageFeaturePrintRequest` LSH), `MultipeerConnectivity` sync, `Open-Meteo` scouting, `PrivacyInfo.xcprivacy`.

---

## 3. Contradictions & Stale Notes Found Across Docs

1. **"Research-only — zero code edited" banners** in older docs predate Waves 1–7 now implemented in `src/`.
2. **LUT names vs Trademark Rule:** `CAMERA_ENGINEERING_AND_COMPLIANCE_SPEC.md` warns against shipping trademarked stock names (`Portra 400`, `CineStill`, etc.) in public releases and recommends descriptive names (`Warm Portrait 400`, `Cool Tungsten 800`, etc.) with provenance.
3. **8 Canonical LUT Enum mismatch:** `MASTER_BUILD_PLAYBOOK.md` lists `portra, gold, ektar, cinestill, trix, hp5, chrome, velvia` while `src/lib/looks.ts` has `natural, portra, gold, cinestill, trix, velvia, matte, noir`.
4. **Model licensing (`Zero-DCE++`):** Recommended for personal use in Wave 3, flagged "do not ship commercially without permissive fork" in `CAMERA_ENGINEERING_AND_COMPLIANCE_SPEC.md`.
5. **`MetalPetal` dependency:** Listed in `OPEN_SOURCE_STACK.md`, explicitly **dropped** in `ARCHITECTURE_BLUEPRINT.md` and `MASTER_BUILD_PLAYBOOK.md` to avoid duplicate texture caches alongside `Harbeth`.
6. **Quartz date stamp color:** Standardize on `--quartz-stamp: #FF6B2B`.
7. **Taste model scope:** Docs reference `13×13` Sherman-Morrison ridge regression; `src/lib/taste.ts` currently ships a clean 7-axis logistic SGD (`sightline.taste.v1`).
8. **Recipe count:** Note that `src/lib/recipes.ts` contains a concise catalog of offline recipes; verify header comments match `SHOT_RECIPES.length`.

---

## 4. Recommended Build Order for Next Sessions (Claude Handoff)

- **Batch A (Security, Quota & Bugfixes):** Harden `gemini.ts` + `storage.ts`; fix the 4 iOS scaffold bugs + add `PrivacyInfo.xcprivacy`.
- **Batch B (Color & Export Ceiling):** `33³` `.bin` LUT loader + non-trademarked descriptive stock labels, `CAT16` / `Grey-Edge` AWB, Guided-Filter clarity, AgX/ACES 2.0 tone curve option, tone curves & color wheels, Ultra HDR gain-map export, contact-sheet & metadata-strip export.
- **Batch C (Feel, Mentor & Accessibility):** Web Audio shutter/chimes, accessibility/VoiceOver pass, 8 behavioral habit detectors in `rollReport.ts`, CADB+GAICD re-trained composition weights.
- **Batch D (Native iOS via Cloud CI):** `.github/workflows/ios-build.yml` (`macos-15` + `xcodegen` → unsigned `.ipa` for SideStore), `CaptureService` actor, `HDR+` burst merge, LiDAR & Apple Log 2, real-device `?gpu=bench`.
