# 2026 Deep Computational Photography, WebGPU, Ultra HDR & Film Emulation Research

Compiled directly from live web research and repository audits to serve as an actionable handoff for implementing the next generation of **Sightline** (Web + native iOS).

---

## 1. HDR+ Burst Alignment, Multi-Frame Denoising & Super-Resolution

Free, peer-reviewed and open-source implementations to replace single-frame noise/dynamic-range limits:

| Repo | Stack | Why it matters for Sightline |
| --- | --- | --- |
| [`amonod/hdrplus-python`](https://github.com/amonod/hdrplus-python) | Python (IPOL peer-reviewed) | Clean reference implementation of Google's 2016 HDR+ tile-based burst alignment, reference frame selection, and temporal merge for `.dng` bursts. |
| [`martin-marek/hdr-plus-swift`](https://github.com/martin-marek/hdr-plus-swift) | Swift + SwiftUI + Metal | Direct blueprint for Sightline's native iOS Burst Photo merge: motion-robust spatial & frequency-domain merging of RAW bursts on Apple Silicon. |
| [`martin-marek/hdr-plus-pytorch`](https://github.com/martin-marek/hdr-plus-pytorch) | PyTorch | Fast vectorized GPU tile-alignment prototype for testing merge thresholds offline. |
| [`Jamy-L/Handheld-Multi-Frame-Super-Resolution`](https://github.com/Jamy-L/Handheld-Multi-Frame-Super-Resolution) | Python + Halide + Slang | Open implementation of Wronski et al. (Pixel Super-Res): simultaneous burst super-resolution, demosaicing, and denoising. |

**Key takeaway for Claude:** Do NOT try to run full multi-frame RAW alignment inside a single JS thread. Keep the web app's zero-token **best-frame burst keeper** (`src/lib/decisiveMoment.ts`) as-is, and reserve multi-frame HDR+ merging for the **native Swift/Metal iOS app** (modeled directly on `martin-marek/hdr-plus-swift`).

---

## 2. Ultra HDR JPEG (ISO 21496-1 Gain Maps) in Pure JS/TS

Users expect modern photos to pop on OLED HDR displays (iPhone ProMotion, MacBook XDR, Pixel) while staying 100% compatible with standard SDR viewers.

| Repo | Stack | Capabilities |
| --- | --- | --- |
| [`bhouston/hdrify`](https://github.com/bhouston/hdrify) | Pure TypeScript / JS (no native bindings) | Reads/writes HDR, EXR, and Ultra HDR JPEGs (JPEG-R / XMP gain maps) in browsers & Web Workers; includes ACES, AgX, and Khronos Neutral tone mapping. |
| [`MONOGRID/gainmap-js`](https://github.com/MONOGRID/gainmap-js) | TypeScript / JS (Three.js friendly) | Adobe Gain Map Technology encoder/decoder for SDR + logarithmic gain map pairs. |

**Actionable path:** Add an optional **"Ultra HDR (Gain Map)"** export toggle in `EditorView.tsx` using a Web Worker pipeline: keep the Filmic v2 SDR render as the base image, encode highlight headroom above the soft knee into the gain map, and pack via `hdrify` or `gainmap-js`.

---

## 3. Safari / iOS WebGPU Reality & Performance Rules

WebGPU compute shaders run natively over Metal on modern iOS Safari, but mobile Apple Silicon imposes hard constraints discovered in 2025–2026 field benchmarks:

1. **The "10-Second Wall" (Thermal Throttling):** Continuous 100% compute loops trigger iOS thermal/power throttling after ~10 seconds (2×–3× slowdown). *Rule:* run photo processing on-demand / in short bursts with idle gaps, never continuous full-res compute loops on idle preview.
2. **Avoid `buffer.mapAsync()` Readbacks:** CPU-GPU roundtrips stall the Metal pipeline. *Rule:* for live previews, render directly to a WebGPU canvas texture; only read back once on final export.
3. **Prefer `f16` Over `f32`:** Apple Silicon execution units excel at half-precision floats and cut memory bandwidth roughly in half.
4. **Threadgroup / Subgroup Sizing:** Apple GPUs natively favor multiples of 32 threads rather than desktop 64/128-wide assumptions. Tune `@workgroup_size` on real iPhone hardware via `?gpu=bench`.
5. **Strict Tab Memory Limits:** Large WebGPU buffers risk sudden iOS Safari tab reloads. Always keep `src/lib/renderWorker.ts` (`processFilmicBuffer`) as the permanent zero-crash fallback.

---

## 4. Analytical Tone Mapping (AgX / ACES 2.0) & Spectral Film Emulation

Replace approximate ad-hoc look curves with industry-standard, datasheet-accurate open science:

### Tone-mapping shaders (GLSL & WGSL)
- [`dmnsgn/shaders-tone-map`](https://github.com/dmnsgn/shaders-tone-map) — 1:1 ports in both **GLSL** and **WGSL** for **AgX** (Punchy, Golden, Needle, HDR), **ACES** (Narkowicz & Hill), **GT7**, and **Khronos PBR Neutral**.
- [`bWFuanVzYWth/AgX`](https://github.com/bWFuanVzYWth/AgX) — LUT-free analytical polynomial AgX shader.
- [`aces-aswf/aces-core`](https://github.com/aces-aswf/aces-core) — Official Academy Software Foundation ACES 2.0 reference CTL transforms (tonescale + gamut compression).

### Datasheet-accurate film emulation (`.cube` 3D LUTs)
- [`andreavolpato/spektrafilm`](https://github.com/andreavolpato/spektrafilm) — Spectral simulation from digitized Kodak/Fuji manufacturer datasheets (characteristic curves, spectral sensitivities, dye absorption).
- [`JanLohse/spectral_film_lut`](https://github.com/JanLohse/spectral_film_lut) — Python package + GUI generating custom 3D `.cube` LUTs for negative, print, and slide film.
- [`Norton0924/OpenSourceLuts`](https://huggingface.co/Norton0924/OpenSourceLuts) — 154+ pre-compiled MIT / CC-BY-SA 4.0 film emulation `.cube` LUTs derived from open spectral projects.
- [`lakravana/Kodak2383_Emulation`](https://github.com/lakravana/Kodak2383_Emulation) — Algorithmic subtractive-saturation Kodak 2383 emulation reference (avoids LUT clipping).

---

## 5. Aesthetic Cropping & Composition Datasets (Upgrading `trainedWeights.json`)

Sightline's current composition engine (`src/lib/composition.ts` + `trainedWeights.json`) uses a tiny 12-feature linear scorer (0.5 KB, 0 tokens, instant). To make it meaningfully smarter *without* shipping a 50 MB neural net:

| Resource | What it gives us |
| --- | --- |
| [`bcmi/Image-Composition-Assessment-Dataset-CADB`](https://github.com/bcmi/Image-Composition-Assessment-Dataset-CADB) | ~9,500 images scored 1–5 by fine-art specialists on **pure composition quality**, with scene & composition class annotations. |
| [`bo-zhang-cs/GAIC-Pytorch`](https://github.com/bo-zhang-cs/GAIC-Pytorch) | GAICD grid-anchor cropping benchmark — ideal for training/evaluating our multi-crop ranking weights in `scripts/train_composition_model.py`. |
| [`bcmi/Human-Centric-Image-Cropping`](https://github.com/bcmi/Human-Centric-Image-Cropping) | Partition-aware human-subject cropping heuristics (fixing headroom/joint-cut issues). |
| [`bcmi/Awesome-Aesthetic-Evaluation-and-Cropping`](https://github.com/bcmi/Awesome-Aesthetic-Evaluation-and-Cropping) | Central index of datasets (CPC, FCDB, CADB, GAICD) and recent architectures (*AesCrop*, *ProCrop*). |

**Best free upgrade:** Re-train Sightline's lightweight linear/MLP feature scorer offline in Python using **CADB + GAICD**, export a `< 5 KB` JSON weights file, and let `src/lib/taste.ts` keep adapting those weights personally on-device from user pairwise clicks.

---

## 6. Native iOS SwiftUI + Metal Camera Foundations

When building the native iOS companion (`ios/`) on a machine or cloud macOS runner with Xcode:

- [`YahiaAngelo/Film-Camera-IOS`](https://github.com/YahiaAngelo/Film-Camera-IOS) — Closest full open-source SwiftUI + Metal film camera (real-time LUTs, grain, halation, bloom, matching preview & export).
- [`yangKJ/Harbeth`](https://github.com/yangKJ/Harbeth) — Texture-first Metal engine for live camera `CMSampleBuffer` / `CVPixelBuffer` pipelines (already in `ios/project.yml`).
- [`jsharp83/MetalCamera`](https://github.com/jsharp83/MetalCamera) — SwiftUI `VideoPreview` + CoreML + Metal filter pipeline reference.
- [`k-arindam/SwiftUICamera`](https://github.com/k-arindam/SwiftUICamera) / [`Mijick/Camera`](https://github.com/Mijick/Camera) — Clean SwiftUI camera session wrappers with manual controls.
- **ProRAW note:** Must verify `AVCapturePhotoOutput.isAppleProRAWSupported` and configure the active `AVCaptureDeviceFormat` up front before requesting ProRAW/DNG outputs.

---

## 7. Prioritized Next Build Roadmap (For Claude)

1. **WebGPU Filmic v2 + AgX Upgrade** — Port `dmnsgn/shaders-tone-map` AgX (`agxPunchy` / `agxGolden`) into `src/lib/develop.ts` (CPU) and `src/lib/gpu/filmicLutShader.ts` (WGSL) as an optional tone curve next to Filmic v2.
2. **Real 3D `.cube` / `.bin` LUT Loader** — Load 8–12 open-license LUTs from `Norton0924/OpenSourceLuts` / `spectral_film_lut` packed as compact Float16 `.bin` files (`~287 KB` each at `33³`) using tetrahedral interpolation in both `renderCore.ts` and `filmicLutShader.ts`.
3. **Ultra HDR (Gain Map) Export Toggle** — Integrate `bhouston/hdrify` or `MONOGRID/gainmap-js` inside `renderWorker.ts` for optional JPEG-R HDR export.
4. **Re-trained Composition Weights** — Expand `scripts/train_composition_model.py` against CADB + GAICD features (headroom, edge clipping, human-centric rules).
5. **Stay-Live Auto-Shoot Mode** — Keep the viewfinder open after auto-fire so the duplicate-guard (`dHash`) fires only when the user actually recomposes.
6. **Native iOS Build via GitHub Actions (`macos-15`) + SideStore** — Add the `.github/workflows/ios-unsigned.yml` workflow (`xcodegen` + SPM cache → unsigned `.ipa`) so the native SwiftUI/Metal app builds for `$0` without needing local Xcode.
