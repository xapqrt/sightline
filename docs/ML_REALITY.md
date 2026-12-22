# Wave 7 — In-Browser ML Reality Check

Status: **Doc-first bounded spike.** No ML runtime dependencies were added to `package.json`.
Disk check at time of writing: ~20 GiB free (kept lean intentionally to stay well above the 15 GiB floor).

## Decision matrix

| Candidate Feature | Browser Runtime Options | Expected Model Size | Viability Verdict | What to Measure on Hardware / VM |
| --- | --- | --- | --- | --- |
| RAW-ish / low-light denoiser (256² tiles) | `onnxruntime-web` (WebGPU / WASM SIMD) | ~2–15 MB (FP16/INT8 tiny CNN, e.g. Zero-DCE++ / small NAFNet) | **patience-required** (use linear bilateral denoise in `develop.ts` today) | `ms/tile`, tile-seam visibility, peak JS + WASM heap, thermal throttle after 20 frames |
| Subject segmentation / portrait depth bokeh | `@huggingface/transformers` (WebGPU) or MediaPipe Vision | ~10–50 MB (MODNet / RMBG-1.4 quantized / Depth Anything V2 Small FP16) | **patience-required** (native iOS `VNGenerateForegroundInstanceMaskRequest` / `AVDepthData` wins on mobile) | Cold download time, first-inference warmup, mask edge quality on hair, mobile Safari memory crash threshold |
| IQA / aesthetic veto & crop rerank | Local 12-feature linear model (`trainedWeights.json`) vs NIMA/MUSIQ ONNX | `0.5 KB` local vs ~9–18 MB ONNX | **ship-in-browser** (keep 12-feature + `taste.ts` linear model; ONNX optional) | Rank correlation vs user pairwise picks in `TasteTrainerOverlay`, latency per 6-crop burst |
| Semantic shot ideas / scene critique / captioning | Gemini Free API (opt-in only, 512 px / sprite sheet, `thinkingBudget: 0`) | 0 MB client | **stays-cloud-opt-in** | Token count per 36-shot walk, 429 fallback rate, latency on cellular |

## Current measured baseline (this repo)

- **Zero-token Filmic v2 CPU render (`1024×682`, Node):** ~59–87 ms/MP (`scripts/verify_develop.ts`).
- **Zero-token decisive-moment analysis (`192 px`):** not separately benchmarked in-browser yet.
- **ONNX Runtime / Transformers.js tile latency & heap:** **not measured** (optional packages intentionally not installed).

## Why Sightline stays zero-ML by default

1. **Instant cold load:** Total web app JS bundle is ~502 kB uncompressed (~159 kB gzip) — no 20–50 MB model downloads.
2. **Offline & private:** Every frame, crop, auto-develop plan, burst keeper, duplicate cluster, and taste update stays on-device.
3. **Predictable mobile memory:** Safari kills tabs aggressively under heavy WASM/WebGPU allocations; small typed-array math runs reliably on older phones.

## Next steps on a full VM / hardware runner

1. Install optional dev packages only when benchmarking: `npm i -D onnxruntime-web @huggingface/transformers`.
2. Run `scripts/bench_ml.ts --run` with a local FP16/INT8 model fixture and record actual `ms/tile`, peak heap, and warmup time here.
3. Only promote a model into the app if it beats the existing pure-math baseline visibly without pushing cold-load time past 2 seconds on 4G.
