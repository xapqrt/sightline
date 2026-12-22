# Wave 6b — WebGPU Spike

Status: **Isolated prototype only — NOT wired into the main editor.**
Entry point: open the dev or built app with `?gpu=bench`.

## What is included

- `src/lib/gpu/filmicLutShader.ts` — WGSL compute shader (`@workgroup_size(64)`) implementing:
  - sRGB → linear decode
  - luminance-preserving soft-knee filmic tone curve (matching `src/lib/develop.ts` in spirit)
  - highlight desaturation toward neutral white
  - saturation adjustment around luminance
  - tetrahedral 3D-LUT interpolation over a storage buffer (`lutData`)
  - linear → sRGB encode + packed RGBA8 output
- `src/lib/gpu/webgpuBench.ts` — feature detection (`navigator.gpu`), JS reference runner at `1024×682`, WGSL dispatch + readback, and safe fallback report when WebGPU is unavailable.
- `src/components/GpuBenchView.tsx` — minimal screen mounted only for `?gpu=bench`.

## Browser support matrix

| Browser / Platform | WebGPU Status | Notes |
| --- | --- | --- |
| Chrome / Edge (macOS, Windows, ChromeOS) | Supported | Default on modern desktop GPUs |
| Safari 26+ (macOS / iOS) | Supported / Rolling out | Verify `navigator.gpu` and `f32` storage buffer limits on real iPhones |
| Firefox | Partial / Flagged depending on OS | Requires fallback to Worker CPU path |
| Headless / CI without GPU | Unavailable | Gracefully reports unavailability with zero crash |

## Measurements in this environment

- **WGSL Compute ms:** *not measured — no headless GPU run performed in this session.*
- **Max Channel Error vs JS reference:** *not measured — needs hardware run via `?gpu=bench`.*
- **Parity tolerance target:** `maxChannelError ≤ 1` (due to GPU `pow`/`exp` rounding vs JS IEEE-754).

## Integration plan (when hardware bench passes)

1. Pre-compile the compute pipeline once per session in a dedicated GPU controller.
2. Add the remaining Filmic v2 stages (dark-channel dehaze, OKLCh band mixer, linear denoise, output sharpen).
3. Keep `src/lib/renderWorker.ts` (`processFilmicBuffer`) as the permanent fallback for browsers without WebGPU or after device loss (`device.lost`).
4. Gate WebGPU behind a setting toggle until mobile Safari thermal/readback timing beats the CPU Worker cleanly.

## Risks

- Buffer readback (`mapAsync`) can dominate runtime on small previews — rendering directly to a WebGPU canvas texture avoids readback for live previews.
- `device.lost` events on iOS backgrounding require re-creating pipelines and LUT buffers.
- Adding `@webgpu/types` was intentionally avoided to keep zero new dependencies in this wave.
