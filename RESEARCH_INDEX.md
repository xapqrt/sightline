# Sightline — Complete Research Index (Start Here)

All research & architecture specs for building **Sightline** (free, local-first, Leica/Halide/Framed-class iOS + Web camera, Auto-Frame, AI Coach, Film Darkroom & Auto-Reporting Mentor). **Zero code edited during the research waves — start from [MASTER_BUILD_PLAYBOOK.md](MASTER_BUILD_PLAYBOOK.md) when ready to code.**

| # | Document | What's Inside |
|---|---|---|
| **0** | **[MASTER_BUILD_PLAYBOOK.md](MASTER_BUILD_PLAYBOOK.md)** | **Single source of truth:** final file tree, 8-step build sequence, cross-doc conflict resolutions, Top 10 integration traps. |
| **1** | [OPEN_SOURCE_STACK.md](OPEN_SOURCE_STACK.md) | Best mature GitHub repos (`Film-Camera-IOS`, `Essential-Cam`, `camremote`, `iCamera-Pro`, `GAICD`, `Harbeth`, `Mantis`, `FastHistogram`, `EXIFKit`, `ExifFrame`, `10,000+` free `.cube` LUTs). |
| **2** | [ARCHITECTURE_BLUEPRINT.md](ARCHITECTURE_BLUEPRINT.md) | 60 FPS iOS actor topology, `33³` Float16 `.bin` LUT spec, `CoreMotion`+`Vision` horizon filter, `k(θ)` auto-straighten, `SightlineSidecar v1`, 3 real `ios/` bugs caught. |
| **3** | [COACH_IDEAS_AND_REPORTING_SPEC.md](COACH_IDEAS_AND_REPORTING_SPEC.md) | Beginner-to-pro HUD, Ghost Match `450ms` auto-shutter, 3-tier modes, 36-Frame Roll Report + 8 habit detectors + 5-min drills, `SunCalc` math, 32 offline shot recipes, 3-Shot ideation. |
| **4** | [PRO_UI_TOKENS_AND_FEATURES_SPEC.md](PRO_UI_TOKENS_AND_FEATURES_SPEC.md) | **>98% Gemini token savings** (7 calls / 36-shot walk via `258`-token sprite sheets & `thinkingBudget: 0`), Leica/Halide OLED UI thumb zones, rotary dial, 4 print borders, P0–P2 pro features (*Process Zero*, curves/wheels, bokeh, batch sync, `LockedCameraCapture`). |
| **5** | [SOUND_HAPTICS_COLOR_AND_EDGE_ML_SPEC.md](SOUND_HAPTICS_COLOR_AND_EDGE_ML_SPEC.md) | Procedural 48 kHz Leica M shutter/ratchet/chime, 6 `.ahap` haptic files, Whisper voice coach, motion tokens, `<12 MB` offline Edge ML bundle (`Depth Anything V2`, `Zero-DCE++`, `NIMA`, `YuNet`), `AgX`/`CAT16`/`OKLab` & 8 film stock curves, 300 DPI print calibration. |
| **6** | [HARDENING_DATASETS_AND_EXPORT_SPEC.md](HARDENING_DATASETS_AND_EXPORT_SPEC.md) | Real datasets (`GAICD`, `FCDB`, `CADB`, `FiveK`, `LOL`, `SID`), `2.2 KB` `Sherman-Morrison` online taste learning, Keychain/`x-goog-api-key`/atomic `tmp→fsync→rename`, 48MP proxy caps, `<300ms` cold launch, IG carousels, OKLab diptychs, `9:16` reels, A5 saddle-stitch zines. |
| **7** | [SPECIALTY_MODES_SPEC.md](SPECIALTY_MODES_SPEC.md) | Zone Focus (`24/28/35/50mm` hyperfocal), Astrophotography (`NPF` rule, dark frames, red OLED `#991B1B`), Macro/Food (`-90°` flatlay lock, side-light meter, Laplacian focus stack), Double Exposure (live 60 FPS ghost blend). |
| **8** | [AUTO_CONTRAST_AND_COLOR_GRADING_SPEC.md](AUTO_CONTRAST_AND_COLOR_GRADING_SPEC.md) | Zero-AI Auto-Dehaze (DCP `<6.7ms`), OKLab `L` CLAHE, Guided-Filter halo-free clarity, Filmic LTM/MSRCR router, `Shades-of-Gray p=6` + `Grey-Edge` AWB, `<5ms` `Reinhard`/`MKL` movie-still color transfer, k-means++ split-toning, ~18-token Gemini Color Director. |
| **9** | [QA_AND_PROFILING_SPEC.md](QA_AND_PROFILING_SPEC.md) | `vitest` + `Swift Testing` shared vectors, 5 synthetic golden-image charts (`ΔE2000`/`SSIM`), hard FPS/RAM/thermal/battery budgets. |
| **10** | [AUTOPILOT_AND_DEPLOYMENT_SPEC.md](AUTOPILOT_AND_DEPLOYMENT_SPEC.md) | Zero-tap **Open & Shoot Autopilot** (10-scene matrix, pins, dwell times), **Decisive-Moment auto-shutter** & `-2..+2` **Secret Burst**, auto-curated `Hero ★ / Keep / Review` gallery, and **`$0` GitHub Actions `macos-15` CI + SideStore** iPhone install guide. |
| **11** | [CINE_RETOUCH_AND_ROLL_RESCUE_SPEC.md](CINE_RETOUCH_AND_ROLL_RESCUE_SPEC.md) | **Exact Apple Log 2 curve** (γ/β/δ/c/R0/Rt + golden reference codes), `T0–T3` ProRes/ProRAW/genlock capture tiers, **18 fps motion-film engine** (150° Super 8 shutter, gate weave, `2-2-1` cadence, halation, dust), SIGGRAPH-2015 **gyro + rolling-shutter mesh warp**, **LaMa CoreML** distraction removal with tile/feather/re-grain, lossless **OKLab frequency separation** with a 95% texture-retention budget, and **Camera-Roll Rescue** (10k photos in 5–7 min via `VNGenerateImageFeaturePrintRequest`, LSH dedup, face-sharpness scoring, "buried gem" discovery). |
| **12** | [CAMERA_ENGINEERING_AND_COMPLIANCE_SPEC.md](CAMERA_ENGINEERING_AND_COMPLIANCE_SPEC.md) | **LiDAR** (`builtInLiDARDepthCamera`, 320×240 stream / 768×576 photo) for dark AF + subject-distance badge, real ETTR against the **log** curve (not Rec.709 habits), ISO/shutter policy, focus metrics on the **eye region**; **handheld night stack** (sigma-clipped mean, `√N` SNR, dark frames, hot-pixel map), star trails (15.04°/hr), timelapse interval table + holy-grail deflicker, gyro hyperlapse, **Vision-registered panorama**; and **compliance**: `PrivacyInfo.xcprivacy` (since 1 May 2024), **EU AI Act Art. 50** (since 2 Aug 2026) + C2PA, the LUT-licensing/trademark trap, per-model licence table, App Review landmines. |
| **13** | [SYNC_ACCESSIBILITY_AND_SCOUTING_SPEC.md](SYNC_ACCESSIBILITY_AND_SCOUTING_SPEC.md) | **Cloud-free sync** (MultipeerConnectivity `MCSession` + encrypted manifest, `SightlineSidecar v1` as the portability format, iCloud-optional), **accessibility** (VoiceOver-first camera, haptics-only mode, Dynamic Type, Reduce Motion, one-thumb reach, colour-blind-safe HUD), **first-run in 60 s** + habit loop, and **free scouting** (`Open-Meteo` no-key weather, sun/moon path, tide, "photo walk" planner, offline travel packs). |
| **14** | [SOTA_PHOTO_STACK_2026.md](SOTA_PHOTO_STACK_2026.md) | **The capstone.** Honest ranking of what actually improves a photo (light > capture discipline > RAW > RAW-domain denoise > gain-map HDR > ACES 2.0 > crop > SR > generative fill). 2026 leaderboard reality: NAFNet `40.3 dB` SIDD at `65 GMACs`, MambaIRv2 `18 ms`, Real-ESRGAN `25.69 dB` **beating** SUPIR `23.70 dB` on fidelity, CACNet `155 FPS`, MobileSAM `23 MB` / EdgeSAM `30+ FPS`, **ACES 2.0** JMH gamut mapping, **ISO 21496-1:2025** gain maps, Gemini 3 Pro Image limits. Ends with the definitive shutter→export pipeline and hard benchmark targets. |

## Reading order for a fresh build session
0. **SOTA_PHOTO_STACK_2026** (the ceiling, what actually matters, and what to ignore)
1. **MASTER_BUILD_PLAYBOOK** (what to build, in what order)
2. **ARCHITECTURE_BLUEPRINT** (how the runtime is shaped)
3. **CAMERA_ENGINEERING_AND_COMPLIANCE** (what makes it sharp, and what keeps it shippable)
4. **COACH + AUTOPILOT** (what makes it feel magic)
5. Everything else as reference while coding.

## Standing rules across every doc
- **Free, local-first, no account, no analytics.** Cloud AI is opt-in and costs ~7 calls per 36-shot walk.
- **Zero-token by default.** Local CV (Vision, Metal, OKLab math) does the work; Gemini only breaks ties.
- **Non-destructive.** Sidecars and albums, never silent deletion.
- **No identity-altering retouching.** Blemishes yes, jawlines never.
- **Every licence checked before shipping.** No provenance, no asset.
