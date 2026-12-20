# Sightline — Cloud-Free Sync & Portability, Accessibility, Onboarding, and Free Location Scouting (Wave 9)

Researched and written directly (no subagents, no code touched). Grounded in: Apple MultipeerConnectivity docs + TN3213, CryptoKit/Secure Enclave practice, Open-Meteo free-tier terms (verified Dec 2026), NOAA CO-OPS, and SwiftUI accessibility APIs.

---

## Part 1 — Cloud-Free Sync, Encrypted Backup & Library Portability

**Principle: your photos and your taste model belong to you, not to an account.** No login, no server, no iCloud requirement.

### 1.1 Device-to-device sync with MultipeerConnectivity (no internet, no router)

Apple's public P2P stack — what it actually is and its real limits:

| Property | Reality |
|---|---|
| Transport | infrastructure Wi-Fi, peer-to-peer Wi-Fi / **AWDL**, Bluetooth PAN — chosen automatically |
| Peers | **≤ 8 per session**, including the local peer |
| Lifetime | **app in foreground only** (iOS suspends it in background) |
| Throughput | ~**42.7 Mbps** median for large transfers in one published 28-device benchmark (awdl is faster when both peers are awake and close) |
| Encryption | `MCEncryptionPreference.required`. Apple's TN3213 notes *optional* "adds complexity without any actual security benefit" — use **`.required`** with a custom `MCPeerID`-bound identity, or keep `.none` and encrypt at the application layer |

**Protocol:**
1. `MCNearbyServiceAdvertiser` advertises `_sightline._tcp`; the accepting device shows a **6-digit pairing code** (derived from a random session nonce + both peer display names, compared out loud).
2. Exchange a small **manifest** first: asset `PHCloudIdentifier`, `dHash`, `captureDate`, `score`, `sidecar` JSON. Tiny payload, instant dedup on the receiving side — never re-send a frame the other device already has.
3. **Bulk transfer in 8–16 MB chunks** via `sendResource(at:withName:toPeer:)`, each chunk an `AES-GCM` sealed box (CryptoKit) keyed by a per-session key derived with `HKDF-SHA256` from a 256-bit random secret exchanged in the pairing step.
4. Resume: receiver persists the chunk bitmap in SQLite; dropped transfers restart at the last confirmed chunk.
5. **For big libraries (10k+), fall back to AirDrop / a local `NWListener` HTTP server** (Bonjour `_sightline-http._tcp`, `NWConnection` over the same Wi-Fi) — a direct TCP stream is far faster for multi-GB, and the phone's browser can pull the library to a Mac with zero installs. MPC stays for discovery + small metadata.

### 1.2 Encrypted backup archive (a single file you can put anywhere)

- **Format:** `SightlineBackup-YYYYMMDD.sightline` = a **ZIP** (stored, not deflated — photos are already compressed) containing:
  - `manifest.json` (schema version, device model, iOS version, counts, hashes)
  - `library.sqlite` (the roll index: dHash, featureprint, scores, tiers)
  - `sidecars/<assetID>.json` (every `SightlineSidecar v1` document)
  - `catalog/` (optional originals; a "metadata-only" mode is **< 20 MB** for 10,000 photos — the full taste + history + reports, no images)
  - `taste.json` (the `2.2 KB` Sherman-Morrison model from Wave 4)
  - `drills.json`, `roll-reports/`
- **Encryption:** the whole ZIP sealed with **AES-256-GCM**, key wrapped by a **Secure Enclave P-256 key** (biometric-gated) *or* a user passphrase via `HKDF-SHA256` (salt = archive ID, 210k iterations). Losing the key loses the archive — say so in bold, and offer a printed recovery code.
- **Restore** validates the manifest hashes before touching the live index, and restores into a **new** index file, then atomically swaps.
- **Portability is the point:** `SightlineSidecar v1` (Wave 2) is the interchange unit. Any tool — web app, iOS app, a text editor — can read the catalog without the binary.

### 1.3 What syncs between the Web app and the iPhone
- **Taste model** (`taste.json`), **pins**, **drills completed**, **LUT selection** — tiny JSON, via the same pairing channel.
- **Roll reports** (JSON) — so the mentor's memory of your habits follows you across devices.
- **Never** the photos themselves unless the user asks.

### 1.4 Export paths that matter
- **System share sheet** with full EXIF + GPS preserved (opt-out toggle: "strip location on share" — on by default for social).
- **Files app** export of `.sightline` archive + a plain `README.txt` explaining the format.
- **Photos** save via `PHAssetCreationRequest` with `.original` resources when the user wants the developed JPEG alongside the RAW.

---

## Part 2 — Accessibility, Onboarding & Habit Loop

### 2.1 Accessibility is a differentiator, not a checklist

A camera app is one of the hardest things to make accessible — and the one where it matters most, because **blind and low-vision people want to take photos too**, and almost nobody builds for them.

**VoiceOver-first camera mode (the headline feature):**
- Every HUD element gets `.accessibilityLabel` + `.accessibilityValue` (e.g. `"Horizon, level"`, `"Exposure, plus zero point seven EV, highlights safe"`), and the **rotary dial** is exposed as `.accessibilityAdjustableAction` — swipe up/down changes lens/EV/look, exactly like a native picker.
- **Announcements via `UIAccessibility.post(notification: .announcement, argument:)`** at the moments that matter: "Locked. Holding for the decisive moment." / "Captured. Your best frame so far." / "Scene: neon night. I chose 35 millimetres and CineStill-style tungsten."
- **Haptics-only / eyes-free mode:** the whole guidance loop becomes CoreHaptics patterns (Wave 3): double-tick = horizon level, rising ramp = subject approaching the power point, firm thump = shutter fired. A blind user can frame by feel: "step left… stop… level… hold… *click*."
- **Voice coach** (Wave 3 Whisper/AVSpeech) reads the one-line tip — but never talks over VoiceOver; duck or queue.
- **Contrast & colour:** HUD passes WCAG AA against `#000`; every state has a **shape or text** cue, never colour alone (`@Environment(\.accessibilityDifferentiateWithoutColor)`); respect `Reduce Motion` (no develop wave, no flip) and `Reduce Transparency` (solid matte panels).

**Motor accessibility:**
- All primary controls inside the **bottom thumb arc** (Wave 2's one-hand map); no gesture essential to the task; **hold-to-shoot** timed to 450 ms (not a twitchy tap), plus a **switch-control-compatible** shutter button.
- Dynamic Type up to `AX5` for all dialogs and report cards; the live viewfinder stays fixed, the chrome scales.
- `accessibilityZoom` friendly: no critical text rendered inside the camera image; all labels are real text layers.

### 2.2 First run in 60 seconds (the only onboarding that gets read)

1. **One sentence:** "Sightline points out the shot, takes it at the right instant, and develops it like film. All on your phone. No account."
2. **Camera permission with context** — a tailored pre-permission sheet that explains *why* before iOS's system dialog (this measurably improves grant rates and is honest).
3. **Pick a starting mode** — *Guided* (default for beginners), *Coached*, *Pure* — one tap, changeable later.
4. **First Guided shot immediately**, not a tour: aim at anything, the HUD says `← STEP LEFT`, lock fires, the frame develops with a Leica shutter sound. **The aha moment is the onboarding.**
5. Everything else (film looks, roll report, ideas, pro modes) is discovered in context, never in a settings maze.

### 2.3 The habit loop (why people come back)
- **Daily 5-minute drill** surfaced from your own habits (e.g. "today: 10 frames at 1/250 s to cure your blur").
- **Streak** of days with ≥ 10 intentional frames — broken streaks forgiven once a week (a small kindness; strict streaks cause churn).
- **"Today's Best 3"** card every evening (Wave 6) — a tiny win that costs 0 tokens.
- **Weekly Roll Report** with one trend line ("tilt bias down 40 % since March").
- Push notifications are **opt-in, local, and capped at one per day** — no dark-pattern nagging.

---

## Part 3 — Free Location & Conditions Scouting (light you can plan for)

### 3.1 Open-Meteo — free, no key, but read the terms
- Base: `https://api.open-meteo.com/v1/forecast` — plain GET, JSON, no sign-up.
- **Free tier limits (verified Dec 2026):** non-commercial, **600 calls/min, 5,000/hour, 10,000/day**; data CC BY 4.0 (**attribution required** — put "Weather data by Open-Meteo.com (CC BY 4.0)" in the scout screen's footer).
- **Commercial use requires a paid subscription** — if Sightline ever ships as a paid app, either pay for the customer endpoint or drop the weather overlay to a cached manual entry. Flag this in the licence table (Wave 8).
- Useful daily vars: `sunrise, sunset, daylight_duration, uv_index_max, precipitation_probability_max, cloud_cover_mean`. Hourly: `cloud_cover, precipitation_probability, temperature_2m, wind_speed_10m, visibility`. Sibling host for air quality.
- **Call budget:** cache the forecast per ~1 km cell for **6 hours**; one call per location per session. A whole photo walk uses **1–2 calls** — utterly negligible against 10,000/day.

### 3.2 Zero-API celestial math (all local, `SunCalc`/NOAA equations — already in Wave 3)
- **Solar position** (azimuth + elevation) → exact golden hour (`−4° → +6°`), blue hour (`−6° → −4°`), civil/nautical/astronomical twilight, solar noon, and the **sun's arc** drawn on a compass.
- **Shadow ratio** `1 / tan(α)` → "your shadow is 2.4× your height right now" — the most intuitive hard-light / soft-light cue there is.
- **Moon:** phase (synodic month from a known new moon epoch), illumination %, moonrise/moonset, and **best moon-in-frame window** (when moon altitude ≈ 2–8° near a landmark).
- **Directional light classifier:** from phone heading vs sun azimuth → backlight / side / front / top light, and the matching tip ("turn 90° for raking side light on that façade").
- **Tide (optional, US only):** NOAA CO-OPS is free and keyless for US stations; elsewhere hide the widget rather than show unreliable data.

### 3.3 "Where to shoot" — the Photo Walk Planner
Combines conditions + your taste + local POIs (MapKit, no key):
| Input | Output |
|---|---|
| Sun/moon + weather + your habit gaps | "Sunset 18:42; 30 % cloud → high-chroma sky; golden hour 18:06–18:42; bring the 50 mm" |
| Your `(genre × focal × light)` strength map (Wave 3) | "You're strongest at street + 35 mm + hard light — go to the market side-street at 16:30." |
| POIs from `MKLocalSearch` (free, on-device quota-free) | A 3-stop walking route with one **shot idea** per stop, reusing the 32 offline recipes |
| Offline travel pack | Cached 7-day forecast + sun/moon tables + a saved route for when you're abroad with no data |

### 3.4 Privacy of location
GPS is used **only** for sun math and the planner. Never stored in the index, never sent to Gemini, and stripped from social exports by default. A "precise location off" path still gives correct sun position (it only needs coarse lat/lon, ~1° ≈ 111 km, plenty for sun angles).

---

## Cross-doc additions

- **`MASTER_BUILD_PLAYBOOK.md`** — `Sources/Sync/` (MPC session, archive, restore) as **Phase 10**; `Sources/Scout/` (Open-Meteo client + celestial math) as **Phase 6.5** (it feeds the Ideas engine); accessibility work threads through **every phase**, not a phase of its own.
- **`HARDENING_DATASETS_AND_EXPORT_SPEC.md`** — add the `.sightline` archive spec, AES-GCM + Secure Enclave key wrapping, and the Open-Meteo attribution/commercial clause to the licence table.
- **`PRO_UI_TOKENS_AND_FEATURES_SPEC.md`** — rotary dial must implement `.accessibilityAdjustableAction`; all HUD states need shape/text cues for `differentiateWithoutColor`.
- **`SOUND_HAPTICS_COLOR_AND_EDGE_ML_SPEC.md`** — add the **eyes-free haptics-only guidance grammar** (tick = level, ramp = approaching, thump = fired) to the `.ahap` set.
