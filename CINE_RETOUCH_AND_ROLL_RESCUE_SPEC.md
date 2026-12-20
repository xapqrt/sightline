# Sightline — Cine Log & Motion Film, Local Retouching, and Camera-Roll Rescue (Wave 7)

Researched and written directly (no subagents, no code touched). Grounded in: Apple Log 2 White Paper (Sept 2025), Apple iPhone 18 Pro tech specs, Gyroflow / SIGGRAPH-2015 gyro stabilization, LaMa CoreML ports, Photoshop/Affinity frequency-separation practice, and current culling tools (Aftershoot, SwiftCull, mAlbum, SnapGrade, Facet).

---

## Part 1 — Cine Log, Motion Film (8/16/35mm) & Gyro-Stabilized Video

### 1.1 Apple Log 2 — exact transfer function (drop-in, no guessing)

Apple Log 2 keeps the **same transfer curve as Apple Log** and changes only the **primaries** (Apple Wide Gamut is wider than BT.2020, especially in blues and reds). Piecewise encode, with the parabola below `Rt` preserving negative signal + noise:

```
P = f(R) =  γ·log2(R + β) + δ        for R ≥ Rt
           c·(R − R0)²               for R0 ≤ R < Rt
           0                         for R < R0

γ  = 0.08550479      β = 0.00964052     δ = 0.69336945
c  = 47.28711236     R0 = −0.05641088   Rt = 0.01
Pt = c·(Rt − R0)²  ≈ 0.0519
```

Decode (this is the one you actually run per pixel, as a **1D LUT baked once** at 4096 entries, then trilinear-free):

```
R = 2^((P − δ)/γ) − β          for P ≥ Pt
    sqrt(P/c) + R0             for 0 ≤ P < Pt
    R0                         for P < 0
```

**Reference points to unit-test against (non-negotiable golden values):**

| Scene reflection | Float P | 10-bit full-range code |
|---|---|---|
| 0 % (black) | 0.150477 | 154 |
| 18 % (mid grey) | 0.488272 | 500 |
| 90 % | 0.681686 | 697 |
| 1200 % (clip) | 1.0 | 1023 |

Consequences we exploit:
- **18 % sits at 0.488, not 0.5** → a naive `0.5` mid-grey assumption shifts every auto-exposure by ~**+0.03 EV**. Bake the real value.
- **Black floor is 0.1505**, not 0 → any `P/1.0` "normalize" crushes shadows. Always run the true decode.
- `Y'C'B C'R` uses the **BT.2020-2** matrix: `Y' = 0.2627R' + 0.6780G' + 0.0593B'`, `C'b = (B'−Y')/1.8814`, `C'r = (R'−Y')/1.4746`.

### 1.2 Capture tiers (gate every feature on real device capability)

| Tier | Hardware | What we enable |
|---|---|---|
| **T0** | any iPhone, HEVC | 4K30 HEVC, `.cube` look baked, gyro-stabilized post |
| **T1** | Pro/A-series | 4K60 HEVC + Apple Log (BT.2020), log→LUT live |
| **T2** | Pro, external SSD | **ProRes 4K60**, Apple Log 2, ACES IDT, 10-bit 4:2:2 |
| **T3** | newest Pro | **ProRes 4K120**, **ProRes RAW**, genlock, ACES |

Never advertise ProRes RAW on a device that writes it only with an external recorder — the spec sheet is explicit: *"ProRes video recording up to 4K at 120 fps with external recording."* Probe with `AVCaptureDevice.activeFormat.supportedColorSpaces` and `AVAssetWriter` capability, not with a model-string lookup.

### 1.3 The motion-film engine (18 fps grid is the whole trick)

Every mechanical artefact must **step once per film frame, not once per video frame**. This is the single detail that separates "Instagram filter" from "actually looks like film":

| Format | Native fps | Shutter angle | Exposure @ 24fps equiv | Look |
|---|---|---|---|---|
| **Super 8** | 18 | **150°** (open longer, tiny frame needs light) | `150/360 = 0.4167` of frame interval | soft, heavy halation, warm fade |
| **Regular 8** | 16 | 150–170° | — | wobblier, lower res |
| **16mm (Bolex)** | 24 | 180° (variable 133/170/180) | `1/48 s` | crisp, moderate grain |
| **35mm** | 24 | 180° | `1/48 s` | fine grain, low weave |

- **Gate weave:** low-frequency lateral drift **0.3–0.6** (normalized px) plus per-frame jitter. Implement as a 1D smoothed-noise walk sampled on the **18 Hz grid**, then held across the 2-2-1 cadence when conforming 18→30. Above ~0.8 it reads as camera shake, not weave — cap it.
- **Cadence when conforming 18 → 30/60:** hold-frame pattern `2,2,1,2,2,1,…` (three film frames per five video frames). **Do not** interpolate — interpolation is what makes fake Super 8 look like smooth video with grain on top.
- **Flicker:** per-film-frame luminance multiplier `1 ± U(0.03, 0.06)`, on the same 18 Hz grid.
- **Dust / hair:** sprite overlay, probability per film frame, changes every frame, seeded by reel ID so it's reproducible.
- **Halation:** dual-radius linear scatter in **linear** light — narrow red-orange core (`r ≈ 1.5 px @ 4K`) + wide soft falloff (`r ≈ 18 px`), amplitude masked to `L > 0.75` so only highlights bloom.
- **Grain:** 3D noise, resampled per film frame, amplitude enveloped by luminance (peak in midtones, near-zero in blacks and clipped whites). Reuse the Wave 3 three-layer dye-cloud model.
- **Gate edge:** rounded aperture mask + overscan option (real scans show the frame above/below).

### 1.4 Gyro stabilization & rolling-shutter correction (open algorithm, no license)

Follow the **SIGGRAPH 2015 "Digital Video Stabilization and Rolling Shutter Correction using Gyroscopes"** formulation, the same one **Gyroflow** (MIT) ships:

1. `CMDeviceMotion` at `.xArbitraryZVertical` / 200 Hz, timestamped against `CMSampleBuffer` PTS (gyro delay must be **calibrated**, typically 5–25 ms, and differs per device).
2. Integrate angular velocity → quaternion orientation per frame; low-pass the *smoothed* path (not the raw), then `Δq = q_smooth⁻¹ · q_raw`.
3. **Rolling shutter:** each scanline is exposed at `t_line = t_frame + (y/H)·T_readout`. Warp with a **per-row homography** — this is why the algorithm is a mesh warp, not a global transform.
4. Crop budget: adaptive zoom to eliminate black borders, capped at **1.18×** so we never silently destroy resolution. Report the crop in the sidecar.
5. Horizon leveling: blend `CoreMotion` gravity roll with `VNDetectHorizonRequest` confidence (indoors horizon detection is unreliable → weight gravity).

Reject the temptation to reuse Apple's `cinematic` stabilization *and* add gyro — double-correcting produces the "swimming" artefact. Either use the native pipeline, or do ours, and say which in the UI.

### 1.5 Video-specific extras that cost nothing
- **8MP still while recording 4K** is a hardware capability — expose it as a "grab frame" button rather than post-hoc extraction.
- **Audio:** 48 kHz stereo AAC, four-mic spatial capture where available, wind-noise reduction on by default outdoors. A film-look clip with phone-mic wind noise is the fastest way to look amateur.
- **Motion-aware `.cube`:** reuse the `33³` Float16 `.bin` LUT from Wave 2, but author cine variants with a **shaper LUT** (`log → Cineon-style`) so 10-bit banding never appears in gradients.

---

## Part 2 — Local Distraction Removal & Frequency-Separation Retouching

### 2.1 Object removal: real, on-device, free

**LaMa (Large-Mask Inpainting, WACV 2022)** is available as a working **Core ML** conversion (`mlboydaisuke/LaMa-CoreML`, Apache-2.0 upstream `advimman/lama`; Big-LaMa variants at 832×832 and 1024×1024 exist, including an 8-bit palettized `.aimodel`). The FFC (Fast Fourier Convolution) global receptive field is exactly what makes it beat patch-based methods on **large** holes — sky, pavement, walls.

Pipeline (all local, ~0 cloud tokens):

1. **Mask from a tap, not a brush.** `VNGenerateObjectnessBasedSaliencyImageRequest` → tap picks the nearest salient blob → dilate 2–3 px → user can refine with a brush. (Also offer `VNGenerateForegroundInstanceMaskRequest` for "remove the person".)
2. **Tile & feather.** For a 48 MP frame, run LaMa on overlapping 800 px tiles with 64 px overlap, composite with a raised-cosine feather. Never upscale the whole image down to 800 px and back — that is the #1 quality killer.
3. **Re-grain the patch.** Inpainted regions are unnaturally clean. Estimate the local noise σ from an annulus around the mask and synthesize matched grain **inside** the patch, or the repair glows under any film look.
4. **Colour re-anchor.** Match the patch's OKLab mean to the surrounding annulus (small shift, ≤ 3 ΔE) so the fill doesn't drift warm/cool.
5. **Fallbacks, cheapest first:** Criminisi exemplar fill (good on textureless walls), OpenCV `xphoto` shift-map (good on wallpaper/pattern), Telea/Navier–Stokes (tiny spots only). **Skip PatchMatch** — patented into ~2029.

Guardrail: removal is for **transient junk** (litter, exit signs, a stray cable, sensor dust, a photobomber at the edge). It is not for rewriting history in a way the sidecar can't disclose — every removal writes `edits.removal[]` with mask bbox into `SightlineSidecar v1`.

### 2.2 Frequency separation that doesn't look plastic

The invariant is the whole point: **`low + high = original`, losslessly.**

```
low  = Gaussian(original, r)      // or bilateral/median for edge-safe separation
high = original − low             // centred on 0, contains negatives — this is correct, not a bug
recombine: original = low + high  // no clamping
```

Pro-grade choices we make:
- Do it in **OKLab**, and separate **L** (tone/form) from **a,b** (colour blotches) — this prevents the classic grey-halo when you smooth colour on an RGB low layer.
- **Radius:** `0.30–0.50 %` of image width (≈ 12–20 px on a 4000 px frame). Bigger radius = broader tone work but visible structure loss.
- **Bilateral/median low layer** for portraits — Gaussian bleeds across the eyelid and jawline, which is exactly where retouchers get caught.
- **Texture retention budget:** measure high-frequency energy (Laplacian variance) inside detected face polygons; refuse to reduce it below **95 %** of the original. Above that the model is just smoothing skin, which is a beauty filter, not a retouch.
- **Auto mode removes only:** sensor dust, small blemishes, stray hairs, temporary redness, and background clutter — never facial geometry, never eye size, never jaw shape. State this in the UI. It's both the ethical line and the differentiator: every competitor's "AI retouch" is a face-slimming filter.

### 2.3 Dodge & burn, clarity, sharpening (auto, math-only)
- **Shape-the-light:** build a soft-light linear layer from detected face/horizon/saliency; apply masked radial gradients (max ±0.35 EV) to lift the subject and fall off the corners. Feels like a retoucher's dodge-and-burn pass, costs 0 tokens.
- **Clarity:** reuse Wave 5's halo-free **Fast Guided Filter / 3D bilateral grid** — never a plain unsharp mask on midtones.
- **Sharpening, staged:** *capture* (deconvolution-lite, radius 0.6 px, halo-suppressed) → *creative* (0) → *output* (screen: 0.4 px / print 300 DPI: 0.6 px / social: 0.3 px after downscale). Sharpening before a downscale is wasted; sharpening after a JPEG encode is impossible. Order matters.

---

## Part 3 — Camera-Roll Rescue (turn 10,000 messy photos into curated best-of rolls)

### 3.1 The index (build once, incremental forever)

One **SQLite (GRDB, WAL)** table per asset, keyed by `PHCloudIdentifier` + `localIdentifier`:

| Column | Source | Cost |
|---|---|---|
| `dhash` (64-bit) | 9×8 grey | ~0.4 ms |
| `ahash` (64-bit) | 8×8 grey | ~0.2 ms |
| `hist64` (64-bin OKLab) | 256 px thumb | ~0.3 ms |
| `featureprint` (Vision, 2048-d) | `VNGenerateImageFeaturePrintRequest` | ~15–30 ms |
| `sharpness`, `clipHi`, `clipLo`, `noiseσ` | Laplacian/Tenengrad + histogram | ~1 ms |
| `faces[]` (bbox, EAR, smile, blur-per-face) | `VNDetectFaceLandmarksRequest` | ~8 ms |
| `aesthetic` | NIMA-class CoreML (Wave 3 bundle) | ~12 ms |

**Throughput reality check:** ~30–45 ms/photo at 256 px on A16-class silicon → **10,000 photos ≈ 5–7 minutes**, one background pass, resumable by `modificationDate` cursor. Throttle on `ProcessInfo.thermalState` and pause at `.serious`. First pass sets `isNetworkAccessAllowed = false` so iCloud-only assets are skipped, then a second low-priority pass fetches them.

`VNGenerateImageFeaturePrintRequest` is the sleeper here: **free, on-device, no model download**, and it clusters semantic near-duplicates ("same beach, same day") that any perceptual hash misses.

### 3.2 Dedup and burst grouping (measured thresholds, not vibes)

- **Burst:** `Δt ≤ 2.0 s` **and** (`dHash Hamming ≤ 6` **or** featureprint distance below the 5th percentile of the library). Both conditions, or every rapid sequence of different subjects collapses into one group.
- **Near-duplicate:** `dHash ≤ 6` catches re-encodes/resizes; for **crops and rotations** dHash is the wrong tool (measured: pHash recovers 25 % of geometric changes, dHash 43 %, aHash 40 % at 10 % crop) → require **featureprint** agreement for anything flagged as "same shot, different crop".
- **Cluster, don't pair-compare:** LSH on the 64-bit hash (8 × 8-bit bands) + HNSW over featureprints. Pairwise on 10k assets is 50 M comparisons; banded LSH makes it ~linear.
- **Canonical keeper:** highest `score`, tie-break toward **largest pixel dimensions**, then **least-compressed** (file size / px), then earliest capture. Never keep the smallest re-encode.

### 3.3 Scoring, and the one insight that matters

> **Measure sharpness on the sharpest face, not on the frame.** An 85 mm portrait at f/1.4 is soft everywhere except the eyes; a frame-wide Laplacian throws away the photographer's best work, and one out-of-focus guest at the edge condemns a whole group shot.

`score = w₁·sharp_face + w₂·exposure + w₃·blink + w₄·composition + w₅·aesthetic + w₆·noise`, with hard vetoes: `EAR < 0.20` on the primary subject, `clipHi > 8 %` of the frame, `sharp_face < 0.35·max_in_group`.

Then **MMR diversity** (λ_div ≈ 14, from Wave 6) so a "Best of" isn't 9 near-identical sunsets.

### 3.4 What Rescue actually ships (the outputs users feel)

1. **Best-of rolls by year** — auto contact sheets (`2048×2560`, reusing Wave 3's export path), `Hero ★ / Keep / Review / Reject` tiers.
2. **"The buried gem"** — highest-scoring photos **never opened** (Photos doesn't expose view counts; use `PHAsset.isFavorite == false` + no edit history + not in any user album + high score). This is the emotional hook: *"you have 14 photos from 2021 you've never looked at, and three are excellent."*
3. **Roll Report, library-wide** — feed the same 8 habit detectors from Wave 3 (tilt bias, blown highlights, too-wide, clipped heads, dead-centre horizon, soft frames, burst spam, flat light) across **years**, so the mentor can say *"your tilt bias has improved 40 % since 2023, but you still shoot wide in low light."*
4. **Rescue queue** — screenshots → archive album, duplicates → canonical-only album, `0.5 s` accidental bursts → single keeper, blurred receipts/documents → text-extraction flag.
5. **Non-destructive, always.** Rescue writes albums and sidecars **inside the app sandbox**. Deletion is a separate, explicit, per-item user action with a 30-day undo (`Recently Deleted` still applies). No batch "clean up my library" button — that is how an app loses someone's wedding photos and its own reputation.

### 3.5 Cost
Entirely local. **Zero Gemini tokens** for the full 10k rescue. One optional ~90-token roll critique at the end, on the summary JSON + 3 × 256 px thumbs (Wave 3 budget).

---

## Cross-doc additions (append to the existing specs)

- **`MASTER_BUILD_PLAYBOOK.md`** — add `Sources/Cine/` (log curve, motion-film engine, gyro warp) and `Sources/Rescue/` (index, dedup, scoring) as **Phase 7/8**, after the autopilot.
- **`PRO_UI_TOKENS_AND_FEATURES_SPEC.md`** — the cine tier gate (`T0–T3`) belongs in the format picker; never show a ProRes RAW chip that can't record.
- **`ARCHITECTURE_BLUEPRINT.md`** — the gyro warp is another `actor` (it must not share the `CIContext` with stills); `VNGenerateImageFeaturePrintRequest` joins the local-CV tier of the cascade router at 0 tokens.
- **`SOUND_HAPTICS_COLOR_AND_EDGE_ML_SPEC.md`** — add LaMa-CoreML (~Apache-2.0, verify weights license before any store submission) and the 18 Hz mechanical sound bed (shutter/flicker hum) as a film-mode audio option.
