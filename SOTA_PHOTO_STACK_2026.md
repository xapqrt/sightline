# Sightline — The 2026 State-of-the-Art Photo Stack (Capstone)

Researched directly. Everything below is checked against 2026 sources: SIDD/RealSR/GAICD/AGIQA leaderboards, ACES 2.0 (4 Apr 2025), ISO 21496-1:2025 gain maps, Gemini 3 Pro Image, and current on-device CoreML ports. **Research only — no code touched.**

The question this answers: *what is the best photo that a phone can possibly produce in 2026, and which parts of that ceiling can software actually reach?*

---

## 0. The uncomfortable answer first

Ranked by how much each stage actually improves a photograph:

| # | Lever | Real gain | Who ignores it |
|---|---|---|---|
| 1 | **Light + subject + moment** | enormous | everyone |
| 2 | **Capture discipline** (steady, focused, correctly exposed) | huge | most apps |
| 3 | **RAW instead of JPEG** | large | most apps |
| 4 | **Denoise in the RAW/linear domain** | large at high ISO | most apps (they denoise after demosaic, where it's too late) |
| 5 | **Gain-map HDR export (ISO 21496-1)** | large on every modern display, ~free | almost every third-party camera app |
| 6 | **Tone mapping + gamut mapping (ACES 2.0)** | medium-large on saturated highlights | every consumer app |
| 7 | **Composition / crop** | large *for beginners* | most apps offer 1 auto-crop |
| 8 | **Super-resolution** | small, often negative on native photos | the entire AI upscaler industry |
| 9 | **Generative fill** | cosmetic | hype |

Software cannot beat physics. Its job is **not to waste the sensor**. That framing is the whole design.

---

## 1. Denoise & restore — what's actually SOTA

Real-image denoising on **SIDD (val)**, 2026 leaderboard:

| Model | PSNR | SSIM | Cost | Note |
|---|---|---|---|---|
| **NAFNet** (ECCV'22, tuned) | **40.3** | 0.962 | **65 GMACs** | best quality-per-FLOP; still the efficiency king |
| **MambaIRv2** (CVPR'25) | 40.21 | 0.963 | 69.5 G, **18 ms** @256² | state-space; fastest of the top tier |
| Restormer (CVPR'22) | 40.02 | 0.960 | 140 GMACs | 2× the cost of NAFNet for less PSNR |
| AKDT (2026) | — | — | — | adaptive kernel dilation attention, new SOTA claim |
| NAFNet (GoPro deblur) | 33.69 dB | — | 65 G vs MPRNet's 778 G | 8.4% of the compute for +0.38 dB |

**Verdict for us:** a **NAFNet-width-16/32, INT8/FP16 CoreML** model, applied **before demosaic** on the RAW Bayer/ProRAW plane, is the correct SOTA choice. It beats every post-demosaic pipeline because noise is still independent per photosite; after demosaic it is correlated and cannot be removed cleanly.

**Diffusion denoisers are the wrong answer on device** — 10–50× the compute, and they *invent* texture, which is exactly what a photograph must not do.

---

## 2. Super-resolution — the honest verdict

Real-world SR on **RealSR**:

| Model | PSNR | SSIM | Class |
|---|---|---|---|
| **Real-ESRGAN** | **25.69** | 76.16 | deterministic GAN |
| SinSR | 25.64 | 73.52 | one-step diffusion |
| BDG | 25.51 | 75.09 | — |
| S3Diff / OSEDiff | 25.18 / 25.15 | — | one-step diffusion |
| **SUPIR** | **23.70** | 65.64 | multi-step diffusion |

Read that again: the "best" diffusion upscaler has **2 dB *lower* PSNR** than plain Real-ESRGAN. It wins on perceptual sharpness by *hallucinating*. ODTSR (CVPR 2026) is 20 B parameters — a datacentre model.

**Verdict:** we shoot 48 MP. **We do not upscale our own photos.** Super-resolution exists in Sightline only inside the **Roll Rescue** flow, for old/low-res imports, and it must be:
- **deterministic** (Real-ESRGAN-class, BSD-3) by default,
- **labelled "AI upscaled"** when diffusion is used (EU AI Act Art. 50 hygiene, Wave 8),
- **never applied to a photo we just took** — that would be admitting the capture failed.

---

## 3. Quality & aesthetics — and why the leaderboard is a trap

No-reference IQA on **AGIQA-3K** (SRCC/PLCC): HyperIQA `0.85/0.904`, CLIP-IQA+ `0.844/0.894`, LEAF `0.841/0.899`, StairIQA `0.834/0.893`, Q-Align `0.723/0.786`, MUSIQ `0.635/0.673`.
On **KonIQ-10k**: MUSIQ `0.916/0.928`; TOPIQ-ResNet50 `0.928/0.941`.

**The trap:** these models predict *perceived technical quality* (blur, noise, compression, contrast). They are **not** composition critics and they are **not** taste. A tack-sharp, well-exposed photo of nothing scores high. A deliberately soft, high-key portrait scores low.

**Verdict — a two-part system:**
1. **IQA as a veto, not a judge.** MUSIQ-small/TOPIQ-distilled on-device (0 tokens) flags blur, noise, clipping, and "this frame is technically broken". It never decides what's beautiful.
2. **Taste = your own pairwise history.** The `2.2 KB` Sherman-Morrison model (Wave 4) learns *your* preferences from a handful of picks and beats any generic aesthetic net at predicting what *you* will like. That's the only honest personalisation, and it costs nothing.

Q-ReAlign (Qwen3.5-VL, `qrealign-mini` 0.8 B, 2026) is the SOTA *reasoning* quality scorer — worth one optional cloud call per roll report, never per frame.

---

## 4. Cropping & composition — where SOTA is genuinely cheap

| Method | Result | Speed |
|---|---|---|
| **GAICD** benchmark | 1,236 imgs / **106,860** annotated crops, 5-level MOS, ≤ 90 grid anchors | — |
| **CACNet** | FLMS cross-domain **IoU 0.854 / BDE 0.033** (best in table) | **155 FPS** |
| **Cropper** (VLM, in-context) | GAICD **Acc-1/5 = 88.9** vs ~70 for supervised SOTA | cloud |
| **VFCNet** (DINOv3 + gradient flow) | +33.1% CDA-1 over CACNet | research |
| **CropReward** (2026) | human-preference reward model for crops | research |

**Verdict:** run **CACNet-style regression** (single forward pass, 155 FPS, tiny) to propose the top-1 crop live in the viewfinder at **0 tokens**, and score a **90-candidate GAICD grid** with a small head to produce 6 diverse alternatives. Then — only then — spend ~20 tokens letting Gemini pick among those 6. That is SOTA composition for one call per photo, and it degrades gracefully offline.

---

## 5. Segmentation, depth, matting (the editing primitives)

| Task | On-device SOTA | Size | Note |
|---|---|---|---|
| Tap-to-select | **MobileSAM** | 9.66 M params / 23 MB | 12 ms on GPU-class |
| Better masks | **EdgeSAM** | — | **30+ FPS on iPhone 14**, beats MobileSAM by 1–2 mIoU |
| Video tracking | **EdgeTAM** | — | **16 FPS on 15 Pro Max** vs ~1 FPS for SAM 2 tiny |
| Segment-everything | FastSAM (YOLOv8-seg) | — | real-time |
| Depth | Depth Anything V2 Small FP16 | — | **17.4 ms on ANE** (Wave 3) |
| Matting | BiRefNet / BRIA RMBG 1.4 | ~8 MB fallback (DeepLabV3) | |
| Cloud-only | SAM 3 / Grounded SAM 2 | ~848 M | not for us |

`john-rocky/SamKit` already ships MobileSAM (23 MB), SAM2-Tiny (76 MB) and FastSAM as a Swift package — that is the shortest path to tap-to-remove and tap-to-select.

---

## 6. Colour — ACES 2.0 is the real 2026 upgrade

**ACES 2.0** (released **4 April 2025**; ACES moved under the **Academy Software Foundation on 6 Aug 2025**) replaced the entire output pipeline:

- **Volumetric gamut mapping in JMH** (Joint Hue–Chroma–Lightness) instead of per-channel clipping → **neon lights, LED panels and saturated costumes no longer invert or clip**.
- **Unified Display Rendering Transform (DRT)** replacing RRT + ODT.
- **Gentler tone scale, less mid-tone contrast, smoother highlight rolloff** — "less digital, more photographic".
- Robust inverse transforms for round-tripping.

Blender 5.0+ ships it; OCIO 2.5 (VFX Reference Platform 2026) ships the configs.

**Verdict:** implement the **ACES 2.0 DRT** as our *reference* output transform (baked to a 33³/65³ LUT per display target: sRGB, P3, HDR PQ), and use **AgX/OKLab** as the fast live-preview approximation. No consumer camera app does this. It is the single most visible "why do my photos look expensive" upgrade available, and it is a shader.

---

## 7. HDR — the free win nobody takes

**ISO 21496-1:2025** unified Adobe's gain-map spec with **Apple Adaptive HDR** and **Google Ultra HDR**. Status in 2026:

- Safari **26.0** (Sept 2025) renders HDR images in web content + `dynamic-range-limit` CSS.
- Chrome has rendered JPEG gain maps by default since 116.
- Practitioner estimate: **~95% of in-use browsers** render gain-map HDR on capable displays (Firefox the holdout).
- Backward compatible by construction: an SDR decoder just sees the base image.

**Verdict:** export **HEIC/JPEG with an embedded gain map by default**. One photo, correct on an SDR laptop *and* a 1600-nit phone. Our 12-stop log capture finally has somewhere to go. Also: Apple's own encoder is single-channel and Adobe's is multi-channel — **they are not interchangeable**, so write ISO 21496-1 and test round-trip in Photos, Chrome and Safari.

---

## 8. Generative editing — where it belongs (and where it doesn't)

**Gemini 3 Pro Image ("Nano Banana Pro")**, GA June 2026: **1K/2K/4K**, up to **14 reference images**, **5 consistent identities**, best-in-class multilingual text, Google-Search grounding, **SynthID** watermark. ~$0.134/image. The cheap tier is `gemini-2.5-flash-image` (~$0.039, ~1K).

**Verdict — a hard line:**
- ✅ **Cleanup**: remove a litter bin, a cable, sensor dust, a photobomber at the edge (LaMa locally first; Gemini only for hard cases).
- ✅ **Expansion / outpainting** for print aspect ratios, clearly labelled.
- ❌ **Never** generate the subject, the sky, or a person who wasn't there. That is not photography; it's illustration, and it is exactly what the EU AI Act's deepfake disclosure is aimed at.
- Every generative edit writes `sightline.aiEdits[]` + an optional visible badge + C2PA credentials.

---

## 9. The definitive pipeline (shutter → export)

```
RAW (ProRAW / Bayer)
 ├─ black level, lens shading, hot-pixel map                    [local, exact]
 ├─ NAFNet-W16 denoise in the RAW domain                        [CoreML, ~15 ms]
 ├─ demosaic (Malvar/AMaZE)                                     [Metal]
 ├─ lens correction + CA + cos⁴θ vignette                       [Metal]
 ├─ white balance: Shades-of-Gray p=6 + Grey-Edge, scene-damped  [OKLab]
 ├─ scene-linear → ACES 2.0 DRT (JMH gamut map + new tone scale) [LUT, exact]
 ├─ local contrast: Fast Guided Filter / bilateral grid          [Metal, halo-free]
 ├─ colour: OKLab split-tone (C ≤ 0.035) + film `.bin` LUT        [Metal]
 ├─ optics: dual-radius halation + luminance-enveloped grain      [Metal]
 ├─ output sharpening (screen 0.4 px / print 0.6 px @300 DPI)     [Metal]
 ├─ gain map (ISO 21496-1) + base SDR                            [Apple API]
 └─ encode: HEIC (P3 + gain map) / JPEG / DNG sidecar            [exact]
```

Everything above is **local and 0 tokens**. Gemini touches exactly three decisions per photo: which of 6 crops, which of 8 looks, and one line of coaching. That is the whole cloud budget.

---

## 10. Benchmarks we hold ourselves to (so "SOTA" means something)

| Metric | Target | Why |
|---|---|---|
| RAW-denoise PSNR vs SIDD protocol @ ISO 3200-equivalent | **≥ 39.5 dB** | NAFNet-class parity |
| ΔE2000 vs ACES 2.0 reference render | **≤ 2.0** mean, ≤ 4.0 p95 | colour is not vibes |
| Gain-map round-trip (Photos / Chrome / Safari) | **0 visible banding**, SDR fallback intact | ISO 21496-1 |
| Crop agreement with GAICD MOS | **top-1 within 0.05 IoU of human best** on 80% | CACNet-class |
| Blur veto precision (reject only truly soft) | **≥ 97%** | never throw away the best frame |
| End-to-end shutter→saved 48 MP | **≤ 900 ms** | feels like a camera, not a computer |
| Tokens per 36-shot walk | **≤ 7 calls** | the free-tier promise |

---

## 11. The one-paragraph conclusion

In 2026 the software ceiling is **not** generative AI — it is **doing the unglamorous linear-light work correctly**: denoise before demosaic, tone-map through ACES 2.0, write a gain map, and crop like a photographer. The SOTA models that matter are small and boring (NAFNet, CACNet, MobileSAM, Depth Anything V2); the SOTA models that get headlines (SUPIR, 20 B-parameter SR transformers) score *worse* on fidelity and belong in a lab, not a camera. A phone that nails capture discipline, RAW denoise, ACES 2.0 and ISO 21496-1 will out-resolve and out-colour every app on the store — at **zero tokens**, on-device, forever.
