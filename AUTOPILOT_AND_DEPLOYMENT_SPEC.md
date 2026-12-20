# Sightline — Zero-Tap Autopilot, Decisive-Moment Shutter & `$0` iPhone Deployment (Wave 6)

Synthesized from **Wave 6: 3 parallel Gemini Helium (Medium) subagents**. **Research-only — no code modified.**

---

## Part 1 — Zero-Tap "Open & Shoot" Autopilot State Machine
**Timeline (`t = 0 ms` → Saved Gallery Print, 100% Local & Non-Blocking):**
`COLD_BOOT (0–80ms) → PREVIEW_WARM (80–260ms) → SCENE_SENSE (260–550ms) → CONFIG_COMMITTED (550–850ms) → GUIDED_SEEK → LOCKING (450ms) → CAPTURING (240ms) → DEVELOPING (240–900ms) → PRINT_SAVED`.

- **10-Scene Auto-Config Matrix (0 AI Tokens):**
  | Scene | Lens | Capture Format | ETTR | Film Look (`.bin` `0..7`) | Border |
  |---|---|---|---|---|---|
  | **Portrait** | `85mm` (`50` close) | Process Zero DNG | `0.0 EV` | `0` Portra 400 (`airy`) | Archival Gallery |
  | **Group (≥3)** | `28mm` (`24` ≥5) | ProRAW | `-0.3 EV` | `0` Portra / `1` Gold | Leica Minimal |
  | **Street Daylight** | `35mm` | Zone Focus (`H=4.74m`) | `-0.3 EV` | `6` Chrome / `4` Tri-X | 35mm Rebate |
  | **Neon Night** | `35mm` | Night Stack (4–8) | `-1.0 EV` | `3` CineStill 800T (`moody`) | Leica Dark + Quartz |
  | **Golden Hour** | `50mm` (`85` rim) | ProRAW | `-0.7 EV` | `1` Gold 200 | Archival + Quartz |
  | **Landscape / Haze** | `24mm` (`13` vista) | ProRAW | `-0.7 EV` | `7` Velvia / `2` Ektar | Editorial Mag |
  | **Food / Café** | `50mm` (`35` spread) | Process Zero DNG | `+0.3 EV` | `1` Gold / `0` Portra | Archival Gallery |
  | **Architecture** | `24mm` (`13` tall) | ProRAW + DLT Verticals | `-0.7 EV` | `4` Tri-X / `6` Chrome | Editorial Mag |
  | **Macro / Object** | `13mm` (`2cm` UW) | Process Zero DNG (+Stack) | `0.0 EV` | `2` Ektar / `5` HP5+ | Leica Minimal |
  | **Flat-Lay (`-90°`)** | `28mm` | Process Zero DNG | `+0.3 EV` | `5` HP5+ / `0` Portra | Archival Gallery |

- **Surgical One-Tap Pins & `[UNDO]`:** Pin any single slot (`Lens`, `Look`, `EV`, `Format`, `G/C/M`) while the rest stay on Autopilot; `[UNDO]` reverts an auto-switch and suppresses that scene for `15s`.
- **Anti-Jitter Stability Rules:** Schmitt margin (`conf(B) ≥ 0.62 && conf(B) - conf(A) ≥ 0.14`), dwell times (`1.8s` scene, `2.2s` lens, `2.0s` LUT, `2.5s` format), `1.5s` post-switch cooldown, and motion-gated freeze when walking (`gyroVel > 0.60 rad/s`).

---

## Part 2 — "Decisive Moment" Auto-Shutter, Secret Burst & Auto-Curated Gallery
- **Decisive-Moment Peak Prediction (`0–100`, 0 AI Tokens):**
  - Combines `S_stab` (`gyroVel < 0.04 rad/s`), `S_expr` (`EAR > 0.25` + mouth-corner smile curve apex), `S_traj` (time-to-closest-approach `t* ≈ T_lead` heading onto Rule-of-Thirds power point!), `S_edge` (12% border intrusion clearance), and `S_level`.
  - **3 instant `FIRE` triggers** inside `ARMED` (hysteresis `D ≥ 76` arm / `< 68` drop): `PEAK_CROSSING` (`0 ms` wait!), `PEAK_APEX` (inflection `Ḋ ≤ -1.5 pts/100ms` or smile apex), and `STEADY_HOLD` (`140 ms` static confirm). `COOLDOWN = 900 ms` + `dHash > 6`.
- **Zero-Tap Secret Burst (`-2` to `+2` Frames, `< 40 ms` Parallel Score):**
  - Keeps 2 rolling NV12 frames (`~6.2 MB` @ 1080p) + 3 post-tap stills (`+2.5 pt` tie-break bias for full-res).
  - Hard blink veto (`EAR < 0.20`) & blur veto (`lapVar < 0.38 * max`).
  - Silently keeps **ONLY the #1 winner**; stores 4 alternates in `Caches/` for **24h** (`50 MB` LRU) for optional swap (feeding pairwise `Sherman-Morrison` taste updates!).
- **Auto-Curated Best-Of Gallery:**
  - Blends `Q_i = score + tasteModel_adj + dHash diversity (H ≤ 6 duplicate cluster, MMR λ_div = 14)` → auto-tiers **`Hero ★` (top 10%)**, **`Keep` (60%)**, **`Review` (30% + duplicates)**.
  - Auto-generates **"Today's Best 3"** card with 1-tap Share to `3`-slide IG carousel or OKLab triptych.

---

## Part 3 — Free (`$0`) iPhone Build, GitHub Actions CI & Sideloading
- **GitHub Actions `.github/workflows/ios-build.yml` (`macos-15`, `< 4 min` warm):**
  - Runs `xcodegen generate --spec project.yml`, caches `.spm-cache` (`EXIFKit`, `Harbeth`, `Mantis`, `FastHistogram`), builds unsigned `Release` `Sightline.app`, packages `Sightline-unsigned.ipa`, and uploads artifact.
  - Public repo = **free unlimited macOS minutes**; Private repo = ~`190 min/mo` included (`workflow_dispatch` + `ios/**` path filter).
- **Best `$0` Sideloader:** **`SideStore` + WireGuard** (untethered on-device Wi-Fi auto-refresh every 7 days — no Mac needed after initial USB pair!). Alternatives: `AltStore Classic`, `Sideloadly`.
- **Free Apple ID Limits (`$0`):** 3 apps max, 7-day expiry, 10 App IDs/week. Core camera, Metal `Harbeth`, `Mantis`, `FastHistogram`, `EXIFKit`, `CoreHaptics`, and `Vision` **all work 100%**. Only `LockedCameraCapture`, `iCloud Drive` CloudKit sync, and `App Groups` shared widgets need `$99/yr`.
