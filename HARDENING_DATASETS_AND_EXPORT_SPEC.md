# Sightline — Datasets, Security Hardening & Social/Zine Export Spec (Wave 4)

Synthesized from **Wave 4: 3 parallel Gemini Helium (Medium) subagents**. **Research-only — no code modified.**

---

## Part 1 — Real Public Datasets & On-Device Personal Taste Learning
- **Datasets to replace synthetic `TRUE_WEIGHTS`:**
  - `GAICD` (`1,236` imgs, ~86 crops/img, MOS 1–5) + `FCDB` (`3,413` imgs, pairwise comparisons) — primary **pairwise ranking** ground truth (`bo-zhang-cs/GAIC-Pytorch`, `yiling-chen/flickr-cropping-dataset`).
  - `FLMS` (`500` imgs × 10 annotators) — `IoU@1` & boundary displacement benchmark.
  - `CADB` (`9,497` imgs, ~2 GB) — expert composition MOS calibrating balance/lines/horizon/portrait.
  - `AVA` (`>255k` imgs) — `NIMA-MobileNetV2-FP16` tie-breaker head.
  - `MIT-Adobe FiveK` (`5,000` DNGs) — calibrates `autoFix.ts` / `DarkroomEngine` curves.
  - `LOL` (v1/v2) & `SID` — calibrates low-light thresholds, `Zero-DCE++`, and extreme-dark SNR warnings.
- **Online On-Device Taste Personalization (Zero Cloud, `2.2 KB` JSON!):**
  - **Sherman-Morrison Online Ridge Regression** (`13×13` inverse precision matrix `P`, ~`0.005 ms` update) anchored to `w_prior` (`λ = 2.0`, optional forgetting `γ ∈ [0.992, 0.997]`).
  - **Pairwise gold signal:** Switching `Frame A → Frame B` updates `z = x_B - x_A` (cancels scene confounds!).
  - **Cold-start ramp:** `w_user = (1 - β)*w_prior + β*w_personal`, `β_max = 0.65`, `n0 = 15`, `n1 = 150`, `p = 1.3`.
  - **Regression Harness (`scripts/eval_composition.py`):** `SRCC`, `PLCC`, `Acc_1/5`, `Acc_3/10`, `IoU@1`, `Disp` + TS↔Swift parity gate (`≤ 2 pts`).

---

## Part 2 — Security, Crash-Safe Storage & 48MP Performance Hardening
- **Must-Fix Audit Findings Caught:**
  1. `ios/Sightline/Views/ContentView.swift:6` — move Gemini key out of `@AppStorage` → **`Keychain`** (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, `kSecAttrSynchronizable: false`).
  2. `src/lib/gemini.ts` — move key out of plaintext `localStorage` → **`sessionStorage`** (optional `PBKDF2 310k + AES-GCM-256` remember-me).
  3. Both clients — switch `?key=` query string → **`x-goog-api-key` header**, `URLSession(.ephemeral)` / `cache: 'no-store'`.
  4. `src/lib/storage.ts` — stop swallowing `QuotaExceededError`; migrate to `sightline-db` v2 storing binary `Blob`s (saves 33% RAM/storage) + `navigator.storage.estimate()` / `persist()` quota guard.
  5. `ios/Sightline/Services/CameraEngine.swift` — replace single `captureCompletion` with `[Int64: ...]` map keyed by `settings.uniqueID`.
- **Privacy-Safe Export:** One-tap **Strip Private Metadata** (removes `{GPS}`, serial numbers, `{MakerApple}`, timestamps; keeps rendered pixels + ICC).
- **Crash-Safe Atomic Commits:** Write-ahead `.tmp/*.part` → `fsync` → atomic `rename(2)` for DNG/HEIC, `.sidecar.json` (with `.bak`), and `roll.json`. Optional iCloud Drive sidecar sync (`updatedAt` LWW + keep-both conflict fallback).
- **48MP ProRAW Memory Caps:** Proxy editing at `2048px` (iOS, `<250 MB` cap via `CIRAWFilter` `scaleFactor` / `CGImageSourceCreateThumbnailAtIndex`) and `1600px` (Web, `<128 MB` cap via `createImageBitmap` + explicit `.close()`). Tiled `2048×2048` final export inside `autoreleasepool`.
- **Cold-Launch `< 300ms` Timeline:** `0–40ms` dark shell → `40–120ms` `AVCaptureSession.startRunning()` on dedicated queue → `120–250ms` live frame visible → `250–300ms` labels/chrome ready; defer Keychain, crash recovery, JSON, & `CIContext`.

---

## Part 3 — Social Export, Carousels, Diptychs, Reels & 36-Frame Photo Zine
1. **Seamless Instagram Carousels (`3–10` Slides, `1080×1350` / `2048×2560`):**
   - Virtual master-strip integer slicing rendered one slide at a time (`< 22 MB` peak RAM).
   - **Half-bleed bridge photos** straddling seam with automatic face-safe rule-of-thirds shift (`0.62 / 0.38`) + auto-rhythm (`wide → detail → portrait → negative-space`).
   - Zero-dependency uncompressed **STORE ZIP** download on Web (`01.jpg..0N.jpg` + `alt-text.txt`).
2. **Storytelling Diptychs & Triptychs (`2–3` Frames):**
   - Local CV auto-pairing via **OKLab dominant color k-means**, **complementary warm/cool**, or **leading-line flow across gutter** (`cosSim` + edge orientation alignment).
   - Equal-height row math + `#0A0A0B` / `#F4F1EA` / `#FFFFFF` mat + unified single-line Specs footer.
3. **Before/After `9:16` Process Reel (`1080×1920`, `3–5s`, Zero Watermark):**
   - 4-phase timeline: `RAW hold → Wipe to Film Look → Settle into Specs Border → Hero hold` (optional procedural Leica shutter click at border snap).
   - Web `MediaRecorder`/`WebCodecs` + iOS `AVAssetWriter` (`~1.1–1.6s` encode on iPhone 15 Pro).
4. **One-Tap 36-Frame Saddle-Stitch Photo Zine (`A5` / `Half-Letter`):**
   - Exact imposition formula (`P` multiple of 4, `flip on short edge`), Front Cover, Intro stats, Spread pairs (left detail / right wide), Contact Sheet index, Back Colophon.
   - Zero-dep `@media print` HTML archive on Web + `UIGraphicsPDFRenderer` on iOS.
5. **Accessibility Alt-Text Piggyback:** `+15` output tokens in existing Gemini Full Brief (`≤ 125` chars, zero extra requests) + deterministic offline fallback.
