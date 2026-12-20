# Sightline — Complete Open-Source Integration Blueprint

A deeply researched catalog of mature, battle-tested open-source repositories covering **every layer** of a Framed-class camera & film darkroom app — so for personal use you can assemble and customize proven code instead of writing everything from scratch.

---

## 1. Complete Open-Source iOS Film & Pro Camera Apps
| Repo | Stack | What to Grab |
|---|---|---|
| **[YahiaAngelo/Film-Camera-IOS](https://github.com/YahiaAngelo/Film-Camera-IOS)** | SwiftUI, Metal/CoreImage, AVFoundation | **Closest match to Sightline's film camera!** Real-time LUT previews, film grain, halation, vignette, and hardware lens switching. |
| **[alex2201/Essential-Cam](https://github.com/alex2201/Essential-Cam)** | SwiftUI, AVFoundation, Swift Concurrency | Clean manual controls for exposure, focus, white balance, flash, and physical lens selection. |
| **[nshizirunguwilson/camremote](https://github.com/nshizirunguwilson/camremote)** | Swift, AVFoundation, Metal | Cinema monitoring tools: **3-color focus peaking, zebras, live histogram, waveforms, and `.cube` LUT previews**. |
| **[JKleissJL/iCamera-Pro](https://github.com/JKleissJL/iCamera-Pro)** | Swift, UIKit, AVFoundation | Manual P/S/I/M exposure modes, physical lens routing, and **Apple ProRAW** capture. |
| **[scodes73/rawPipeline](https://github.com/scodes73/rawPipeline)** | Swift, AVFoundation | Bypasses Apple's default ISP to capture direct uncompressed Bayer RAW/DNG sensor data. |
| **[Houssam-2021/Zoomify](https://github.com/Houssam-2021/Zoomify)** | SwiftUI, AVFoundation, Metal | Stock-like camera UX with smooth multi-lens zoom transitions. |
| **Apple Official `AVCam`** | Swift 6 `actor`, AVFoundation | Reference thread-safe `CaptureService` actor architecture. |
| **[dfeler/Disposable-Camera](https://github.com/GitHub-dfeler/Disposable-Camera)** | Swift / iOS | Simple disposable film layering patterns. |

## 2. Free Analog Film 3D LUTs (`.cube` & HaldCLUT)
| Repo / Collection | Format | Film Stocks Included |
|---|---|---|
| **[Hoggormino/free-lut-mega-vault](https://github.com/Hoggormino/free-lut-mega-vault)** | 10,000+ `.cube` | **Kodak 2383/2393, Vision3, Portra, Ektar, CineStill 800T, Fuji 3513DI, Eterna, Velvia, Agfa, Polaroid** mapped for Log & Rec.709. |
| **[YahiaAngelo/Film-Luts](https://github.com/YahiaAngelo/Film-Luts)** | `.cube` | G'MIC film stocks converted to `.cube` (**Portra 160, Portra 400, Portra 160 VC, Ilford HP5**, etc.). |
| **[JanLohse/spectral_film_lut](https://github.com/JanLohse/spectral_film_lut)** | Python -> `.cube` | **Datasheet-accurate** spectral simulation generating `.cube` 3D LUTs directly from real Kodak & Fuji film datasheets. |
| **[Norton0924/OpenSourceLuts](https://huggingface.co/datasets/Norton0924/OpenSourceLuts)** | 154+ `.cube` (MIT / CC-BY-SA) | Curated bundle of *spektrafilm*, *Spectral Film LUT*, and RawTherapee film stocks. |
| **[cedeber/hald-clut](https://github.com/cedeber/hald-clut)** | HaldCLUT PNG | Open-source PNG LUT matrices ready for Canvas/CoreImage/Darktable/RawTherapee. |

## 3. Aesthetic Auto-Cropping & Quality Scoring Models
| Repo | Stack | What to Grab |
|---|---|---|
| **[HuiZeng/Grid-Anchor-based-Image-Cropping-Pytorch](https://github.com/HuiZeng/Grid-Anchor-based-Image-Cropping-Pytorch)** | PyTorch | **Gold-standard GAICD** grid-anchor multi-crop ranker with pretrained weights. |
| **[bo-zhang-cs/GAIC-Pytorch](https://github.com/bo-zhang-cs/GAIC-Pytorch)** | PyTorch | Clean GAICD implementation with pretrained `.pth` weights & configs. |
| **[bcmi/Human-Centric-Image-Cropping](https://github.com/bcmi/Human-Centric-Image-Cropping)** | PyTorch | Human/portrait-aware cropping (avoids cutting heads/joints). |
| **[yulingtianxia/PhotoAssessment](https://github.com/yulingtianxia/PhotoAssessment)** | **CoreML + Metal (Swift)** | On-device local photo quality & aesthetic appraisal on iOS. |
| **[idealo/image-quality-assessment](https://github.com/idealo/image-quality-assessment)** | TF -> ONNX | **NIMA** (MobileNet backbone) technical + aesthetic quality scoring. |
| **[murasakii0118/cpp-MUSIQ](https://github.com/murasakii0118/cpp-MUSIQ)** | C++ / ONNX Runtime | Lightweight multi-scale **MUSIQ** image quality assessment. |
| **[LAION-AI/aesthetic-predictor](https://github.com/LAION-AI/aesthetic-predictor)** | Linear/MLP head on CLIP | 1–10 aesthetic score head (pairs easily with ONNX/CoreML CLIP). |
| **[imazen/zensally](https://github.com/imazen/zensally)** | Pure Rust | Micro-model content-aware cropping (saliency + YuNet face landmarks + segmentation). |
| **smartcrop.js** | JS / TypeScript (`npm i smartcrop`) | Classic zero-dependency client-side composition cropper. |

> **CoreML tip:** When converting GAICD PyTorch models to CoreML via `coremltools`, replace custom C++ `RoIAlign`/`RoDAlign` layers with native `torchvision.ops.roi_align`.

## 4. Film Grain, Halation, Histograms & GPU Engines
| Repo | Stack | What to Grab |
|---|---|---|
| **[yangKJ/Harbeth](https://github.com/yangKJ/Harbeth)** | Swift / Metal *(wired in `ios/project.yml`)* | Texture-first GPU filter engine with LUTs and modular cinematic filters. |
| **[MetalPetal/MetalPetal](https://github.com/MetalPetal/MetalPetal)** | Swift / Metal | Battle-tested real-time GPU image/video framework for custom diffusion, halation & grain kernels. |
| **[frolovilya/FastHistogram](https://github.com/frolovilya/FastHistogram)** | Swift / Metal *(wired in `ios/project.yml`)* | High-FPS GPU-accelerated RGBL/luminance histogram for live ETTR metering. |
| **VideoGrade** | Pure Swift / CoreImage | On-device grading engine with `.cube` / HALD LUTs, fade, grain, bloom, halation & filmic highlight rolloff. |
| **[claudiofabian-sudo/grainlight](https://github.com/claudiofabian-sudo/grainlight)** | GLSL / Lua | Real-time GPU 35mm film suite: organic grain, gate weave, lamp flicker & **halation**. |
| **[mattdesl/glsl-film-grain](https://github.com/mattdesl/glsl-film-grain)** | GLSL / WebGL | Natural 3D-noise film grain shader (much richer than random hash noise). |
| **[ainalem/FilmGrainShader](https://github.com/ainalem/FilmGrainShader)** | Skia Shaders | Mobile animated film grain shader with adjustable intensity. |
| **[xiaoqinxing/raw-image-tools](https://github.com/xiaoqinxing/raw-image-tools)** | React, TS, WebGL2, WASM | Browser-based RAW/DNG editor & ISP workbench. |

## 5. Interactive Croppers & Gesture UI
| Repo | Stack | What to Grab |
|---|---|---|
| **[guoyingtao/Mantis](https://github.com/guoyingtao/Mantis)** | Swift / SwiftUI *(wired in `ios/project.yml`)* | Full Apple Photos-style cropper: rotation, flip, aspect lock, perspective/skew, undo/redo. |
| **[benedom/SwiftyCrop](https://github.com/benedom/SwiftyCrop)** | Pure SwiftUI | Minimal pinch-to-zoom / drag cropper. |
| **[laosb/CropImage](https://github.com/laosb/CropImage)** | Pure SwiftUI | Lightweight `ImageRenderer`-based cropper for iOS/macOS/visionOS. |

## 6. EXIF Parsing & Print Borders ("Specs" Card)
| Repo | Stack | What to Grab |
|---|---|---|
| **[injekim/EXIFKit](https://github.com/injekim/EXIFKit)** | Pure Swift *(wired in `ios/project.yml`)* | Zero-dependency EXIF read/write across 13 formats for the `Specs` border. |
| **[amemya/ExifFrame](https://github.com/amemya/ExifFrame)** | React / TypeScript / Vite | Styled EXIF + analog film recipe border generator (closest web twin to Framed's Specs card). |
| **[LordAmit/borderify](https://github.com/LordAmit/borderify)** | PWA | Polaroid/gallery borders, blurred backgrounds, logos & batch processing. |
| **[innei/exif-tools](https://github.com/innei/exif-tools)** | React 19 / TypeScript | Clean EXIF reader/editor UI. |

## 7. Gemini Integration (Swift & Web)
| Repo | Stack | Notes |
|---|---|---|
| **[google/generative-ai-swift](https://github.com/google/generative-ai-swift)** | Swift Package | Official prototyping SDK (use REST or Firebase AI Logic for production). |
| **[shu223/iOS-GenAI-Sampler](https://github.com/shu223/iOS-GenAI-Sampler)** | SwiftUI | Real-world iOS multimodal Gemini vision examples. |

---

## Fastest Path to a True Personal "Framed" App
1. **iOS base**: Fork/borrow `YahiaAngelo/Film-Camera-IOS` (live LUT camera) + `alex2201/Essential-Cam` (manual controls) — **80% of the camera & film UX done on day 1**.
2. **Packages** (already in `ios/project.yml`): `EXIFKit` + `Harbeth` + `Mantis` + `FastHistogram`.
3. **Film stocks**: Drop 10–15 curated `.cube` files from `YahiaAngelo/Film-Luts` or `Hoggormino/free-lut-mega-vault` into `Resources/LUTs/` (Portra 400, Gold 200, Ektar 100, CineStill 800T, Velvia 50, Fuji Classic Chrome, Ilford HP5, Tri-X 400).
4. **Local math** (0 AI tokens): `Vision` (`VNDetectHorizonRequest` + `VNDetectFaceRectanglesRequest` + saliency) + our 12-feature `trainedWeights.json` + ETTR `FastHistogram` + prime focal snapping (`24/28/35/50/85mm`).
5. **Minimal Gemini Free API**: Send a `512px` JPEG + top-6 math-proposed crops -> Gemini ONLY picks `pick`, `alt`, `look` (matching your real `.cube` filename!), `title`, `caption`, and a 1-line `tip`.
