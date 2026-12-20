# Sightline — Auto-Contrast, Auto-Dehaze & Auto Color Grading Spec

Synthesized from the **2 dedicated Gemini Helium (Medium) auto-enhancement subagents** + live web lookups (`He-Zhang/image_dehaze`, `redlamp`, `colorcpp`, `alwan`, `Shades of Gray p=6`). **Research-only — no code modified.**

---

## Part 1 — Zero-AI Auto-Contrast, Local Tone Mapping, Auto-Dehaze & Halo-Free Clarity
**Execution order (critical!):**
`Linear RGB (RGBA16F) → 2^EV & CAT16 WB → 1. Auto-Dehaze → 2. Filmic LTM / MSRCR → 3. Auto Stretch + Knee + S-Curve (1× 1024-entry R16F 1D LUT) → 4. OKLab L-only CLAHE → 5. Edge-Aware Clarity (Guided Filter / Bilateral Grid) → Halation → AgX → 33³ LUT → OKLCH → Grain → Sharpen`.

1. **Auto Black/White Point & Adaptive Contrast (OKLab `L` only):**
   - Outlier-guarded `p0.005` / `p0.995` stretch with intentional-key caps (`L_b_max = 0.22`, `L_w_min = 0.72`, `g_max = 1.65`, `α_stretch ≤ 0.85`).
   - Normalized Shannon entropy `H` drives symmetric logistic S-curve `k_auto = 3.2 * ss(0.84, 0.52, H)`.
   - Zero-black anchored shadow knee + rational highlight rolloff knee.
2. **OKLab `L`-Only CLAHE (`8×8` tiles, `128` bins, `c_clip = 2.0`):**
   - Bilinear interpolation between tile centers + `m_shadow(L) * m_sky(σ_tile)` damping mask so skies never get blotchy; conservative chroma compensation `κ ∈ [0.88, 1.15]`.
3. **Halo-Free Edge-Aware Clarity (Fast Guided Filter / 3D Bilateral Grid):**
   - Self-guided `I = p = L` (`4` separable box filters at `s = 4`): snaps tightly to step edges (`a → 1, D → 0`) so **zero white/black halos**!
   - Multi-band defaults: Micro-Texture `r=6px`, Primary Clarity `r=24px`, Structure `r=64px`.
   - Noise coring (`τ = 0.004`), soft `tanh` saturation (`D_max = 0.14`), midtone envelope `4*L*(1-L)`. Attenuate `×0.25` inside Vision face boxes.
   - 60 FPS live path uses a `< 0.5 MB` 3D Bilateral Grid (`120×68×16`).
4. **Auto-Dehaze (Dark Channel Prior — `< 6.7 ms` on A15–A17 Pro!):**
   - `15×15` separable min filter at `400×300`, top-`0.1%` median atmospheric light `A` (disabled if `max(A) < 0.45` night!).
   - Aerial retention `ω = 0.85` + smooth sky-safe floor `smax(t, 0.25, 0.06)` + fast guided-filter refinement (`r_sub = 8, ε = 1e-3`).
   - Post-dehaze compensation: `+0.35 * α_dh * (1 - mean(t_safe))` EV lift, `sat_mult = 1 - 0.14 * α_dh`.
5. **Filmic LTM vs. L-Only MSRCR (Smooth `smoothstep` Router — Never Radioactive):**
   - Backlit portraits (`D_A > 2.0` or `ΔL_face > 0.22`): `w_filmic = 0.75, w_msr = 0.00`.
   - Dense fog/haze (`z ≥ 0.18`, no faces): `w_filmic = 0.45, w_msr = 0.30` (`w_msr` hard-capped `≤ 0.35`, **never** on portraits/night!).
6. **Tiny Optional Gemini Override (`4` tokens!):** `{"mood":"natural|airy|punchy|moody|matte"}` steers toe lift, `k_curve`, clarity `λ`, dehaze, CLAHE, and shadows/highlights.

---

## Part 2 — Auto White Balance, Reference Color Transfer & Palette Harmony
1. **Upgraded AWB (`Shades-of-Gray p=6` + `1st-Order Grey-Edge` + `White-Patch` stabilizer):**
   - Log-space two-axis scene-preservation damping: strip fluorescent green/magenta casts harder (`α_tint ∈ [0.65, 0.85]`) while preserving golden sunsets/warm cafés (`α_CCT ∈ [0.35, 0.65]` via McCamy CCT estimate!).
   - Applied via **`CAT16`** chromatic adaptation (`clamp [0.58, 1.72]`).
2. **Instant Reference-Photo / Movie-Still Color Transfer (`0` AI Tokens, `< 5 ms` precompute!):**
   - **Reinhard OKLab** (`μ, σ` match with safe clamps `r_L ∈ [0.65, 1.50]`, `r_ab ∈ [0.50, 1.75]`).
   - **1D CDF Histogram Matching** (256-bin `RGBA16F` 1D LUT on `L` for filmic curve matching).
   - **Cinema MKL (`Linear Monge-Kantorovich`):** closed-form `2×2`/`3×3` covariance transfer via 5-sweep Jacobi `eigh` (`~200 ns`) on chroma `(a, b)` + 1D CDF on `L`!
   - Optional **Sliced Optimal Transport (`K=16, M=8`)** baked into `33³` LUT for multimodal neon/teal stills.
   - Strength slider `0–100%` + **OKLCH skin-tone protection mask** (`h ≈ 40–70°`, `β_skin = 0.65`).
3. **Deterministic Weighted k-Means++ (`k=5` in OKLab, `< 0.8 ms`) → Editorial Split-Toning:**
   - 4 tasteful archetypes: *Subtle Teal–Orange*, *Warm-Cream / Slate*, *Golden-Olive*, *Cool-Noir*.
   - **Hard clamp: `C ≤ 0.035`** (zero tacky radioactive shadows!) + bell-shaped luminance gates keeping pure blacks & whites crisp.
4. **Tiny Gemini Color Director (`~18` output tokens!):**
   ```json
   {"palette":"warm_film|teal_amber|cool_noir|pastel_airy|muted_doc|vivid_slide","contrast":"soft|balanced|punchy|matte","sat":"muted|natural|rich"}
   ```
   Drives exact deterministic tables for `palette`, `AgX` punch, OKLab `L` S-curve, and skin-safe perceptual vibrance — with an instant `0 ms` offline fallback from k-means stats.
