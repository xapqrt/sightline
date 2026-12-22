/**
 * WebGPU feature detection and isolated 1024px benchmark harness.
 * Accessed via `?gpu=bench`. Never throws when `navigator.gpu` is absent.
 */

import { buildIdentityLut, FILMIC_LUT_WGSL } from './filmicLutShader';

export interface GpuBenchReport {
  available: boolean;
  reason?: string;
  adapterName?: string;
  width: number;
  height: number;
  jsMs: number;
  gpuMs: number | null;
  maxChannelError: number | null;
}

function srgbToLinearJs(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgbJs(c: number): number {
  const x = Math.max(0, Math.min(1, c));
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

function filmicToneJs(x: number, knee: number): number {
  if (x <= knee) return Math.max(0, x);
  const over = (x - knee) / Math.max(1e-4, 1 - knee);
  return knee + (1 - knee) * (1 - Math.exp(-over));
}

function runJsReference(src: Uint8ClampedArray, dst: Uint8ClampedArray, knee: number): number {
  const t0 = performance.now();
  for (let i = 0; i < src.length; i += 4) {
    let lr = srgbToLinearJs(src[i] / 255);
    let lg = srgbToLinearJs(src[i + 1] / 255);
    let lb = srgbToLinearJs(src[i + 2] / 255);
    const luma = Math.max(1e-6, 0.2126 * lr + 0.7152 * lg + 0.0722 * lb);
    const mapped = filmicToneJs(luma, knee);
    const s = mapped / luma;
    lr *= s; lg *= s; lb *= s;
    const d = Math.max(0, Math.min(1, (mapped - 0.65) / 0.35));
    const desat = d * d * (3 - 2 * d) * 0.35;
    lr = lr * (1 - desat) + mapped * desat;
    lg = lg * (1 - desat) + mapped * desat;
    lb = lb * (1 - desat) + mapped * desat;
    dst[i] = Math.round(linearToSrgbJs(lr) * 255);
    dst[i + 1] = Math.round(linearToSrgbJs(lg) * 255);
    dst[i + 2] = Math.round(linearToSrgbJs(lb) * 255);
    dst[i + 3] = src[i + 3];
  }
  return performance.now() - t0;
}

interface GpuLike {
  requestAdapter(): Promise<{
    info?: { device?: string; vendor?: string; description?: string };
    requestDevice(): Promise<unknown>;
  } | null>;
}

export async function runGpuBench(width = 1024, height = 682): Promise<GpuBenchReport> {
  const total = width * height;
  const src = new Uint8ClampedArray(total * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      src[i] = (x * 255 / width) | 0;
      src[i + 1] = (y * 255 / height) | 0;
      src[i + 2] = (((x + y) * 127) / (width + height)) | 0;
      src[i + 3] = 255;
    }
  }

  const jsOut = new Uint8ClampedArray(total * 4);
  const knee = 0.55;
  const jsMs = runJsReference(src, jsOut, knee);

  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { gpu?: GpuLike }) : undefined;
  if (!nav?.gpu) {
    return {
      available: false,
      reason: 'WebGPU unavailable in this environment (navigator.gpu is undefined).',
      width,
      height,
      jsMs,
      gpuMs: null,
      maxChannelError: null,
    };
  }

  try {
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) {
      return {
        available: false,
        reason: 'WebGPU unavailable in this environment (no compatible GPU adapter returned).',
        width,
        height,
        jsMs,
        gpuMs: null,
        maxChannelError: null,
      };
    }

    // Minimal typed bindings to avoid adding @webgpu/types as a dependency.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const device = (await adapter.requestDevice()) as any;
    const lutSize = 17;
    const lut = buildIdentityLut(lutSize);

    const t0 = performance.now();
    const shaderModule = device.createShaderModule({ code: FILMIC_LUT_WGSL });
    const pipeline = device.createComputePipeline({
      layout: 'auto',
      compute: { module: shaderModule, entryPoint: 'main' },
    });

    const paramsBuf = device.createBuffer({
      size: 32,
      usage: 0x0040 | 0x0008, // UNIFORM | COPY_DST
    });
    const paramsData = new ArrayBuffer(32);
    const dv = new DataView(paramsData);
    dv.setUint32(0, width, true);
    dv.setUint32(4, height, true);
    dv.setUint32(8, lutSize, true);
    dv.setFloat32(12, 1.0, true);
    dv.setFloat32(16, knee, true);
    dv.setFloat32(20, 1.0, true);
    device.queue.writeBuffer(paramsBuf, 0, paramsData);

    const byteSize = src.byteLength;
    const srcBuf = device.createBuffer({ size: byteSize, usage: 0x0080 | 0x0008 }); // STORAGE | COPY_DST
    const dstBuf = device.createBuffer({ size: byteSize, usage: 0x0080 | 0x0004 }); // STORAGE | COPY_SRC
    const readBuf = device.createBuffer({ size: byteSize, usage: 0x0008 | 0x0001 }); // COPY_DST | MAP_READ
    const lutBuf = device.createBuffer({ size: lut.byteLength, usage: 0x0080 | 0x0008 });

    device.queue.writeBuffer(srcBuf, 0, src);
    device.queue.writeBuffer(lutBuf, 0, lut);

    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: paramsBuf } },
        { binding: 1, resource: { buffer: srcBuf } },
        { binding: 2, resource: { buffer: dstBuf } },
        { binding: 3, resource: { buffer: lutBuf } },
      ],
    });

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(total / 64));
    pass.end();
    encoder.copyBufferToBuffer(dstBuf, 0, readBuf, 0, byteSize);
    device.queue.submit([encoder.finish()]);

    await readBuf.mapAsync(1 /* MAP_READ */);
    const gpuOut = new Uint8ClampedArray(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    const gpuMs = performance.now() - t0;

    let maxErr = 0;
    for (let i = 0; i < total * 4; i++) {
      const e = Math.abs(gpuOut[i] - jsOut[i]);
      if (e > maxErr) maxErr = e;
    }

    const adapterName = adapter.info?.description || adapter.info?.device || adapter.info?.vendor || 'unknown GPU';
    return {
      available: true,
      adapterName,
      width,
      height,
      jsMs,
      gpuMs,
      maxChannelError: maxErr,
    };
  } catch (err) {
    return {
      available: false,
      reason: err instanceof Error ? err.message : String(err),
      width,
      height,
      jsMs,
      gpuMs: null,
      maxChannelError: null,
    };
  }
}
