/**
 * Isolated WebGPU spike for Sightline Filmic v2 tone mapping + tetrahedral 3D LUT.
 *
 * NOT wired into the main editor pipeline — mounted only when visiting `?gpu=bench`.
 * Gracefully detects missing `navigator.gpu` and reports unavailability without throwing.
 */

export const FILMIC_LUT_WGSL = /* wgsl */ `
struct Params {
  width: u32,
  height: u32,
  lutSize: u32,
  exposureMul: f32,
  shoulder: f32,
  satMul: f32,
  pad0: u32,
  pad1: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> srcPixels: array<u32>;
@group(0) @binding(2) var<storage, read_write> dstPixels: array<u32>;
@group(0) @binding(3) var<storage, read> lutData: array<vec4<f32>>;

fn srgbToLinear(c: f32) -> f32 {
  if (c <= 0.04045) { return c / 12.92; }
  return pow((c + 0.055) / 1.055, 2.4);
}

fn linearToSrgb(c: f32) -> f32 {
  let x = clamp(c, 0.0, 1.0);
  if (x <= 0.0031308) { return 12.92 * x; }
  return 1.055 * pow(x, 1.0 / 2.4) - 0.055;
}

// Luminance-preserving soft-knee filmic curve matching develop.ts in spirit.
fn filmicTone(x: f32, knee: f32) -> f32 {
  if (x <= knee) { return max(0.0, x); }
  let over = (x - knee) / max(1e-4, 1.0 - knee);
  return knee + (1.0 - knee) * (1.0 - exp(-over));
}

fn lutAt(r: u32, g: u32, b: u32, n: u32) -> vec3<f32> {
  return lutData[r + g * n + b * n * n].xyz;
}

// Tetrahedral 3D-LUT interpolation (industry-standard for film .cube LUTs).
fn sampleLutTetrahedral(rgb: vec3<f32>, n: u32) -> vec3<f32> {
  let maxIdx = f32(n - 1u);
  let scaled = clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0)) * maxIdx;
  let base = vec3<u32>(floor(scaled));
  let hi = min(base + vec3<u32>(1u), vec3<u32>(n - 1u));
  let f = scaled - floor(scaled);

  let c000 = lutAt(base.x, base.y, base.z, n);
  let c111 = lutAt(hi.x, hi.y, hi.z, n);

  if (f.x >= f.y) {
    if (f.y >= f.z) {
      let c100 = lutAt(hi.x, base.y, base.z, n);
      let c110 = lutAt(hi.x, hi.y, base.z, n);
      return c000 + f.x * (c100 - c000) + f.y * (c110 - c100) + f.z * (c111 - c110);
    } else if (f.x >= f.z) {
      let c100 = lutAt(hi.x, base.y, base.z, n);
      let c101 = lutAt(hi.x, base.y, hi.z, n);
      return c000 + f.x * (c100 - c000) + f.z * (c101 - c100) + f.y * (c111 - c101);
    } else {
      let c001 = lutAt(base.x, base.y, hi.z, n);
      let c101 = lutAt(hi.x, base.y, hi.z, n);
      return c000 + f.z * (c001 - c000) + f.x * (c101 - c001) + f.y * (c111 - c101);
    }
  } else {
    if (f.z >= f.y) {
      let c001 = lutAt(base.x, base.y, hi.z, n);
      let c011 = lutAt(base.x, hi.y, hi.z, n);
      return c000 + f.z * (c001 - c000) + f.y * (c011 - c001) + f.x * (c111 - c011);
    } else if (f.z >= f.x) {
      let c010 = lutAt(base.x, hi.y, base.z, n);
      let c011 = lutAt(base.x, hi.y, hi.z, n);
      return c000 + f.y * (c010 - c000) + f.z * (c011 - c010) + f.x * (c111 - c011);
    } else {
      let c010 = lutAt(base.x, hi.y, base.z, n);
      let c110 = lutAt(hi.x, hi.y, base.z, n);
      return c000 + f.y * (c010 - c000) + f.x * (c110 - c010) + f.z * (c111 - c110);
    }
  }
}

fn unpackRGBA8(p: u32) -> vec4<f32> {
  return vec4<f32>(
    f32(p & 255u) / 255.0,
    f32((p >> 8u) & 255u) / 255.0,
    f32((p >> 16u) & 255u) / 255.0,
    f32((p >> 24u) & 255u) / 255.0,
  );
}

fn packRGBA8(c: vec4<f32>) -> u32 {
  let r = u32(clamp(round(c.x * 255.0), 0.0, 255.0));
  let g = u32(clamp(round(c.y * 255.0), 0.0, 255.0));
  let b = u32(clamp(round(c.z * 255.0), 0.0, 255.0));
  let a = u32(clamp(round(c.w * 255.0), 0.0, 255.0));
  return r | (g << 8u) | (b << 16u) | (a << 24u);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let total = params.width * params.height;
  if (idx >= total) { return; }

  let px = unpackRGBA8(srcPixels[idx]);
  var lin = vec3<f32>(srgbToLinear(px.x), srgbToLinear(px.y), srgbToLinear(px.z)) * params.exposureMul;

  let luma = max(1e-6, dot(lin, vec3<f32>(0.2126, 0.7152, 0.0722)));
  let mappedLuma = filmicTone(luma, params.shoulder);
  lin = lin * (mappedLuma / luma);

  // Subtle highlight desaturation toward neutral white as luminance nears 1.0
  let desat = smoothstep(0.65, 1.0, mappedLuma) * 0.35;
  lin = mix(lin, vec3<f32>(mappedLuma), desat);

  // Saturation adjust around luminance
  let outLuma = dot(lin, vec3<f32>(0.2126, 0.7152, 0.0722));
  lin = max(vec3<f32>(0.0), mix(vec3<f32>(outLuma), lin, params.satMul));

  var srgb = vec3<f32>(linearToSrgb(lin.x), linearToSrgb(lin.y), linearToSrgb(lin.z));
  srgb = sampleLutTetrahedral(srgb, params.lutSize);
  dstPixels[idx] = packRGBA8(vec4<f32>(srgb, px.w));
}
`;

export function buildIdentityLut(size = 17): Float32Array {
  const data = new Float32Array(size * size * size * 4);
  const denom = Math.max(1, size - 1);
  let i = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        data[i++] = r / denom;
        data[i++] = g / denom;
        data[i++] = b / denom;
        data[i++] = 1;
      }
    }
  }
  return data;
}
