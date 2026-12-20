# Sightline — Camera Engineering, Long-Exposure Automation & Legal Compliance (Wave 8)

Researched and written directly (no subagents, no code touched). Grounded in: Apple AVFoundation docs & WWDC22 "Discover advancements in iOS camera capture", `builtInLiDARDepthCamera` (iOS 15.4+), Vision registration requests, astro stacking practice (Siril/DeepSkyStacker/kimage), Apple's privacy-manifest requirement (in force since 1 May 2024), and **EU AI Act Article 50** (in force since **2 August 2026** — i.e. already binding today).

---

## Part 1 — Metering, Focus & Stabilization Engineering (the part that actually decides sharpness)

### 1.1 LiDAR is not a gimmick — it is free autofocus accuracy in the dark

`AVCaptureDevice.DeviceType.builtInLiDARDepthCamera` (iOS 15.4+, iPhone 12 Pro / iPad Pro 5th gen and later) fuses the **rear wide camera with the LiDAR scanner through an ML model** to produce dense depth. Real published limits:

| Mode | Max colour | Max depth |
|---|---|---|
| Streaming | 4032×3024 formats listed; practical preview ≤ 1080p | **320×240** depth |
| Photo | 12 MP | **768×576** depth |

Consequences we exploit (all zero-token):
- **Focus pull in near-darkness.** LiDAR measures distance by time-of-flight, not by contrast — so it works when the image is too dark for phase/contrast AF. When `device.isLowLightFocusBoostSupported`-class conditions fail, we set `focusPointOfInterest` from the LiDAR plane rather than from a contrast search.
- **Subject-distance badge** in the HUD (`0.8 m`, `2.4 m`, `∞`) — the single most beginner-useful number in photography, and nobody shows it.
- **True depth-of-field warnings:** at `f/1.78` equivalent and `0.8 m`, DoF is centimetres. Warn *before* the shot, not after.
- **Bokeh fallback** when `AVDepthData` from the dual camera is missing (Wave 2's portrait mode).
- **Never trust LiDAR beyond ~5 m** (error grows quadratically) and never use it for a landscape/horizon — gate by scene classifier.

### 1.2 Metering that behaves like a pro camera

- **ETTR via the offset, not via guesswork:** `device.setExposureTargetBias(+x)` then read `device.exposureTargetOffset` to confirm. Aim highlights at the top of the usable range and let the log curve hold them: with **Apple Log 2, 90 % scene reflection encodes at 0.6817 and 1200 % at 1.0** — so "protect the highlights" means *stop raising exposure once `exposureTargetOffset > +1.7 EV`*, not "underexpose by two stops". The old ±2 EV instinct is a Rec.709 habit and it wastes the log curve.
- **Highlight-weighted metering** (optional pro mode): compute the 99.5th percentile of luma on the 320 px preview, solve for the bias that lands it at 0.6817 encoded.
- **Face-driven AE/AF:** enable `setFaceDrivenAutoExposureEnabled(true)` / `setFaceDrivenAutoFocusEnabled(true)` where available, and **override** with our own face box when the subject is < 12 % of the frame (Apple's face bias under-weights small faces).
- **ISO ceiling policy:** never let auto-ISO exceed the point where `noiseσ` crosses the denoiser's comfort zone. On a 1/1.3" sensor that's roughly ISO 1600–3200 with our Wave 5 denoise, versus 6400+ without. Expose it as "Clean / Balanced / Bright".
- **Shutter floor:** handheld stills `≥ 1/60 s` at 24 mm equivalent, `≥ 1/125 s` at 50 mm, `≥ 1/250 s` at 85 mm (1/focal-length rule with a stabilisation credit of ~2 stops). Below that, switch to the night stack instead of raising ISO.

### 1.3 Focus quality, measured honestly

- **Metric:** Laplacian variance **plus** Tenengrad on the *sharpest detected face's eye region*, falling back to the centre 40 % box when no face exists. Report both; never a single opaque "focus score".
- **Focus peaking:** Sobel magnitude, threshold at the 92nd percentile, drawn in a single accent colour. Cheap, and it is the one feature every manual-focus shooter asks for.
- **AF hunting detection:** if `focusPointOfInterest` moves > 3× in 500 ms, freeze AF and tell the user to tap-lock. Hunting is the #1 cause of "why is my video garbage".
- **`smoothAutoFocusEnabled = true`** for video only — it is a lie for stills (it delays lock).

### 1.4 Stabilisation: pick one lane

| Mode | Mechanism | Use |
|---|---|---|
| **OIS** (hardware) | lens-shift | always on for stills |
| **EIS** (Apple) | crop + warp | video default |
| **Gyro warp** (Wave 7) | quaternion mesh warp + RS correction | when we want horizon lock or a cinematic float |

**Never stack gyro warp on top of Apple's cinematic stabilisation** — double-corrected footage "swims". Read `AVCaptureConnection` / metadata to know whether stabilisation was already applied, and disable ours if so.

---

## Part 2 — Long Exposure, Timelapse, Hyperlapse & Panorama Automation

### 2.1 The hard constraint nobody mentions
Third-party apps get `device.activeFormat.maxExposureDuration` — on iPhone this is typically **~1 second**, not 30 s. There is no bulb mode. Therefore **every "long exposure" in this app is a stack**, and that is the better engineering answer anyway (a 30-minute single exposure cooks the sensor and fills with hot pixels).

### 2.2 Handheld night stack (the flagship)
1. **Burst** `N = 8–24` frames at the longest allowed exposure, fixed ISO, fixed focus (`isFocusMode = .locked` — any AF movement ruins alignment).
2. **Align** with `VNTranslationalImageRegistrationRequest` (free, on-device) per frame against the reference, then refine with `VNHomographicImageRegistrationRequest` for rotation. Reject frames with `alignmentConfidence` below threshold.
3. **Combine** with **sigma-clipped mean** (`σ_low = 4`, `σ_high = 3`, 3 iterations) — this is the standard that kills satellite trails, hot pixels and random noise while preserving real signal. Median for `N < 8`; Winsorised mean when frames are few and you can't afford to reject.
4. **SNR gain** is `√N`: 16 frames ≈ **4×** cleaner, which is the difference between ISO 3200 and ISO 200.
5. **Dark-frame subtraction** for hot pixels: capture 1–2 frames with the shutter closed (or lens covered) at the same exposure/ISO/temperature, subtract before stacking. A per-device **hot-pixel map** cached across sessions is even better.
6. **Handheld budget:** at 1 s × 16 frames + gaps, that's ~20 s of holding still. Show a live progress ring with "keep still" and auto-abort if gyro velocity exceeds threshold (partial stack is still usable — return the best 8).

### 2.3 Star trails & astro (extends Wave 7's NPF work)
- **Sky rotation is 15.04°/hour** (sidereal). A 1-hour trail is a 15° arc — use it to *preview* the composition before shooting ("your trail will sweep this far").
- **Star trails:** max/lighten combine across frames (Siril's "maximum" algorithm). **Turn long-exposure NR off** — the black gap between frames breaks the trail.
- **NPF max exposure:** `t = (35·N + 30·p) / f` where `N` = f-number, `p` = pixel pitch in µm, `f` = focal length in mm. With `p ≈ 2.44 µm` (binned 48 MP main), a 24 mm-equivalent lens at f/1.78 gives ~`3.2 s` — which is why phone astro is always a stack.
- **Dither** between frames (shift the aim by a few pixels) so stacking can reject fixed-pattern noise.
- Red OLED mode (`#991B1B`), all UI dimmed to ≤ 5 % luminance — already in Wave 7.

### 2.4 Timelapse & "holy grail" exposure ramping
- **Interval table** (auto, from scene motion + battery):
  | Subject | Interval | Duration | Frames @30fps |
  |---|---|---|---|
  | Clouds | 2 s | 20 min | 600 → 20 s clip |
  | Crowd / street | 1 s | 10 min | 600 |
  | Sunset | 3 s | 45 min | 900 → 30 s |
  | Stars | 15 s | 3 h | 720 |
  | Construction / plant | 60 s | 8 h | 480 |
- **Flicker-free exposure ramping:** lock ISO and shutter; ramp **only** via exposure bias in ≤ 1/3-stop steps, one step per N frames, and **deflicker in post** by fitting a smooth curve to per-frame mean luma and correcting residuals. This is the "holy grail" sunset problem and it is entirely solvable with math.
- **Encode** with `AVAssetWriter` at 30 fps (not 24 — timelapse reads better slightly fast), HEVC, and write the frame sequence to disk as a resumable project so a killed session doesn't lose an hour.

### 2.5 Hyperlapse (moving timelapse)
- Per-frame gyro + visual odometry path → **smooth the camera path** (not the image) → warp each frame to the smoothed path with the same mesh warp as Wave 7.
- Cap the crop at 1.25×; beyond that the resolution loss is visible.
- **Speed ramp** by dropping frames on a curve, never by re-timing with interpolation.

### 2.6 Panorama (Vision does the hard part, free)
1. Guide the sweep with a horizon-locked arc overlay + gyro angular progress (`0° → 180°`), which prevents the classic "wandered off the arc" failure.
2. Register consecutive frames with **`VNTranslationalImageRegistrationRequest`** (and `VNHomographicImageRegistrationRequest` for tilt), project to a **cylindrical** surface, blend seams with a linear feather in the overlap band.
3. **Exposure-lock across the sweep** (`isExposureMode = .locked` after frame 1) — auto-exposure per frame is why phone panoramas band.
4. Detect and reject frames with a moving subject crossing the seam (temporal median over 3 frames in the overlap).
5. Output stitched at full resolution, plus a "vertical" mode for architecture (Wave 2's keystone correction applies).

### 2.7 Live Photo / Motion Photo
`AVCapturePhotoOutput` with `livePhotoMovieFileURL` gives a 3 s motion clip around the still — free "decisive moment" insurance that pairs perfectly with Wave 6's secret burst: if the burst winner is soft, fall back to the Live Photo's best frame.

---

## Part 3 — Legal, Licensing & Compliance (this is the part that gets apps rejected)

### 3.1 `PrivacyInfo.xcprivacy` — mandatory since 1 May 2024
App Store Connect **rejects** uploads that use a required-reason API without a declared reason (`ITMS-91053` and friends). Categories that apply to us:

| Category | Why we touch it |
|---|---|
| `NSPrivacyAccessedAPICategoryFileTimestamp` | sidecar/roll index timestamps, cache freshness |
| `NSPrivacyAccessedAPICategoryDiskSpace` | pre-flight storage check before a 48 MP stack or timelapse |
| `NSPrivacyAccessedAPICategoryUserDefaults` | settings, pins, taste model cache |
| `NSPrivacyAccessedAPICategorySystemBootTime` | uptime-based cache invalidation (if used) |

Plus: **each third-party SDK must ship its own manifest** — the app's manifest cannot cover `Harbeth`, `Mantis`, `FastHistogram`, or `EXIFKit`. Verify each package bundle actually contains one before submission; some SPM resource bundles get stripped during integration.

**Data-collection declaration:** the honest answer is **"Data Not Collected"**. No account, no analytics, no crash reporter that phones home, no ad SDK. That is both the differentiator and the simplest compliance posture.

### 3.2 EU AI Act Article 50 — already in force (2 Aug 2026)
Two duties: **providers mark outputs machine-readably**, **deployers disclose** AI-manipulated image/audio/video that constitutes a deepfake.

What that means concretely for us:
- **Assistive editing that doesn't substantially alter the input is exempt** (Art. 50(2)) — auto-contrast, white balance, curves, LUTs, crop, denoise, sharpening, straightening: **no disclosure needed**. These are the bulk of the app.
- **Generative fill / object removal / sky replacement** *can* cross the line when it changes what the scene depicted. Our policy:
  1. Write `sightline.aiEdits[]` into the sidecar (tool, model, mask bbox, timestamp) — always, even for personal use.
  2. Offer a visible **"AI-edited" badge** on export, on by default for generative fill, off for tonal edits.
  3. Offer **C2PA Content Credentials** on export (iOS 18+ Photos already surfaces Content Credentials; writing a manifest is the machine-readable marking the Act asks for).
  4. Never generate a person who wasn't there. Not a legal nicety — a product principle.
- **Artistic/satirical works** get a lighter "appropriate, non-disruptive" disclosure — irrelevant to a camera app, don't rely on it.

### 3.3 The LUT licensing trap (10,000 free `.cube` files ≠ 10,000 usable files)
- **Audit every pack.** "Free to download" ≠ "licensed to redistribute inside an app". Many vaults are re-uploads of commercial packs (Kodak 2383, CineStill, Portra conversions) with no license at all.
- **Prefer generated LUTs:** `JanLohse/spectral_film_lut` builds `.cube` files *from published datasheets* — the code is licensed, and a curve derived from a published datasheet is far safer than a scraped commercial LUT.
- **Trademarks are separate from copyright.** You can emulate Portra's response; you generally **cannot ship the name "Kodak Portra 400"** as a product label without a licence. Use descriptive names: `Warm Portrait 400`, `Cool Tungsten 800`, `Chrome 64`, `B&W Push 1600`. Keep a private mapping in dev notes only.
- Store per-LUT provenance: `{source_repo, license, sha256, derived_from}`. If provenance is missing, the LUT does not ship.

### 3.4 Model licensing — check each one, they are not all permissive
| Model | Upstream license | Verdict |
|---|---|---|
| **LaMa** (`advimman/lama`) | Apache-2.0 | ✅ usable (verify the CoreML conversion's own license) |
| **Depth Anything V2** | Apache-2.0 | ✅ |
| **YuNet** (face detect) | MIT/Apache per repo | ✅ |
| **NIMA** implementations | varies wildly | ⚠️ re-implement from the paper, or use a clearly-licensed port |
| **Zero-DCE / Zero-DCE++** | frequently **research/non-commercial** | ⚠️ **do not ship** without a permissive fork; substitute a permissive low-light net or plain exposure fusion |
| **MUSIQ / cpp-MUSIQ** | check per repo | ⚠️ |
| **Harbeth / Mantis / FastHistogram / EXIFKit** | MIT (verify) | ✅ |

Rule: a model with an unclear licence is a **dev-only** feature, never in a build you distribute.

### 3.5 App Review landmines for a camera app
- **2.5.1 private APIs** — no `AVCaptureDevice` private selectors, no `PhotoLibrary` internals. (Easy to trip when "borrowing" from the film-camera repos.)
- **4.3 spam** — a camera app that is one of fifty lookalikes gets rejected; the AI coach + roll report is the differentiation, so *lead with it in the screenshots*.
- **5.1.1 permissions** — `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSPhotoLibraryAddUsageDescription`, and `NSMicrophoneUsageDescription` (video) must each say something specific and true. "This app needs camera access" is a rejection.
- **2.5.2 executable code** — on-device CoreML weights are data, not downloaded code; fine. Downloading a *model* post-install is also fine if it isn't executable logic; keep it to weights only.
- **Limited Photos access** — the app must be fully usable with the user picking 3 photos. Design the roll rescue around `PHPhotoLibrary.requestAuthorization(for: .readWrite)` with graceful degradation, never a blocking wall.

### 3.6 Sustainability without a subscription
The user-facing promise is **free, local, no account**. Keep it honest:
- No analytics SDK, no ad SDK, no "sign in to continue".
- If it ever ships publicly: **one-time price or donation**, never a subscription, never a paywall on the coach.
- The only recurring cost is optional Gemini usage, and Wave 2 already reduced a 36-shot walk to **7 calls**. A user who never enables cloud AI costs **$0 forever**.

---

## Cross-doc additions

- **`MASTER_BUILD_PLAYBOOK.md`** — insert `Sources/Engineering/` (LiDAR, metering, focus metrics) as **Phase 2.5** — before the darkroom, because bad focus cannot be fixed in post. Add `Sources/Capture/LongExposure/` (stack, trails, timelapse, hyperlapse, pano) as **Phase 9**.
- **`ARCHITECTURE_BLUEPRINT.md`** — LiDAR depth and the gyro warp must **not** share the stills `CIContext`; `VNTranslationalImageRegistrationRequest` is a 0-token local-CV tier citizen.
- **`HARDENING_DATASETS_AND_EXPORT_SPEC.md`** — add the `PrivacyInfo.xcprivacy` checklist, the LUT provenance table, and the per-model licence table above.
- **`PRO_UI_TOKENS_AND_FEATURES_SPEC.md`** — the AI-edit badge and C2PA toggle belong in the export sheet; the subject-distance badge belongs in the HUD.
