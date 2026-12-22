/**
 * Wave 7 — Flag-guarded in-browser ML benchmark stub.
 *
 * NOT run by default and adds zero npm dependencies. Run with `--run` only on a
 * machine with >= 15 GiB free disk after installing optional dev dependencies:
 *   npm i -D onnxruntime-web @huggingface/transformers
 *
 * See docs/ML_REALITY.md for sizing, viability verdicts, and measurement goals.
 */

const SHOULD_RUN = process.argv.includes('--run');

async function main() {
  if (!SHOULD_RUN) {
    console.log('Wave 7 ML bench is flag-guarded. Pass --run after checking disk (>=15 GiB free).');
    console.log('See docs/ML_REALITY.md for the decision matrix and unmeasured targets.');
    return;
  }

  console.log('Attempting optional dynamic imports for onnxruntime-web / @huggingface/transformers...');
  const heapStart = process.memoryUsage().heapUsed;

  try {
    // Dynamic string import keeps TypeScript & Vite free of optional dependency resolution.
    const ortName = 'onnxruntime-web';
    const ort = (await import(/* @vite-ignore */ ortName)) as unknown as Record<string, unknown>;
    console.log('onnxruntime-web loaded; exports:', Object.keys(ort).slice(0, 6).join(', '));
    console.log('Denoiser 256×256 tile latency: not measured (supply local .onnx model path).');
  } catch {
    console.log('onnxruntime-web not installed — skipping denoiser benchmark.');
  }

  try {
    const tfName = '@huggingface/transformers';
    await import(/* @vite-ignore */ tfName);
    console.log('@huggingface/transformers loaded.');
    console.log('Segmentation smoke test: not measured (supply model id & fixture image).');
  } catch {
    console.log('@huggingface/transformers not installed — skipping segmentation smoke test.');
  }

  const heapDeltaMb = (process.memoryUsage().heapUsed - heapStart) / (1024 * 1024);
  console.log(`Heap delta: ${heapDeltaMb.toFixed(2)} MB`);
}

void main();
