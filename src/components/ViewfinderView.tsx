import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Compass,
  Grid3x3,
  ImagePlus,
  Images,
  RefreshCw,
  Scan,
  Sparkles,
  SwitchCamera,
  Zap,
} from 'lucide-react';
import type {
  AspectRatioKey,
  BurstAlternate,
  BurstFrameMeta,
  BurstInfo,
  BurstVeto,
  FrameCandidate,
  GeminiAnalysisResult,
  GeminiConfig,
  GuideMode,
  PhotoSpecs,
  SampleScene,
} from '../types';
import { analyzeComposition, computeAlignmentLock } from '../lib/composition';
import {
  analyzePixelsQuality,
  computeReadiness,
  createMomentState,
  dHash,
  MOMENT_LIMITS,
  scoreBurst,
  stepMoment,
  type FrameQuality,
  type MomentPhase,
  type MomentState,
  type Readiness,
} from '../lib/decisiveMoment';
import { analyzeWithGemini } from '../lib/gemini';
import { createCameraSpecs, extractPhotoSpecs } from '../lib/exif';
import { fileToDataUrl, loadImageElement } from '../lib/storage';
import { SAMPLE_SCENES } from '../lib/samples';
import { CompositionGrid } from './CompositionGrid';
import { LightPillButton, RecipesSheet } from './RecipesSheet';
import { useLightRecipes } from '../hooks/useLightRecipes';

interface ViewfinderViewProps {
  libraryCount: number;
  lastThumb: string | null;
  geminiConfig: GeminiConfig;
  onOpenGeminiSettings: () => void;
  onOpenLibrary: () => void;
  onCaptureComplete: (payload: {
    sourceDataUrl: string;
    width: number;
    height: number;
    specs: PhotoSpecs;
    frames: FrameCandidate[];
    activeFrameId: string | null;
    name: string;
    aiAnalysis: GeminiAnalysisResult | null;
    /** Present for camera captures: the kept frame + alternates from the decisive-moment burst. */
    burst?: BurstInfo | null;
  }) => void;
}

type SourceMode = 'sample' | 'camera' | 'import';

/** Live HUD snapshot produced by the 130 ms decisive-moment sampler. */
interface LiveHud {
  readiness: Readiness;
  phase: MomentPhase;
  progress: number;
  blocked: boolean;
}

const GATE_PLACEHOLDERS: { key: string; label: string }[] = [
  { key: 'frame', label: 'FRAME' },
  { key: 'level', label: 'LEVEL' },
  { key: 'exposure', label: 'EXPO' },
  { key: 'focus', label: 'FOCUS' },
  { key: 'steady', label: 'STEADY' },
];

/** 192 px live-sample canvas (reused between ticks to avoid GC churn). */
let liveSampleCanvas: HTMLCanvasElement | null = null;

/**
 * Draw the live video down to a small canvas for the decisive-moment analysis.
 * Mirrors front-camera frames so motion / dHash match what the user sees.
 */
function readLiveSample(
  video: HTMLVideoElement,
  mirror: boolean,
  targetWidth = 192
): { data: Uint8ClampedArray; w: number; h: number } | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  const w = targetWidth;
  const h = Math.max(2, Math.round((targetWidth * vh) / vw));
  if (!liveSampleCanvas) liveSampleCanvas = document.createElement('canvas');
  if (liveSampleCanvas.width !== w) liveSampleCanvas.width = w;
  if (liveSampleCanvas.height !== h) liveSampleCanvas.height = h;
  const ctx = liveSampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.save();
  if (mirror) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0, w, h);
  ctx.restore();
  const img = ctx.getImageData(0, 0, w, h);
  return { data: img.data, w, h };
}

const round = (v: number, digits: number) => {
  const k = 10 ** digits;
  return Math.round(v * k) / k;
};

/**
 * Clipping zebra: paint diagonal amber/charcoal stripes over every pixel whose luma
 * is at/above the clip threshold, on a transparent overlay canvas (2× sample resolution
 * so the stripes stay crisp when stretched over the viewfinder). Returns true if any
 * clipped pixel was painted.
 */
function drawZebraOverlay(canvas: HTMLCanvasElement | null, luma: Float32Array, w: number, h: number): boolean {
  if (!canvas) return false;
  const scale = 2;
  const cw = w * scale;
  const ch = h * scale;
  if (canvas.width !== cw) canvas.width = cw;
  if (canvas.height !== ch) canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const img = ctx.createImageData(cw, ch);
  const out = img.data;
  let painted = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (luma[y * w + x] < 0.985) continue;
      painted++;
      for (let dy = 0; dy < scale; dy++) {
        const py = y * scale + dy;
        for (let dx = 0; dx < scale; dx++) {
          const px = x * scale + dx;
          const o = (py * cw + px) * 4;
          if ((((px + py) >> 1) & 1) === 0) {
            out[o] = 240;
            out[o + 1] = 168;
            out[o + 2] = 48;
            out[o + 3] = 235;
          } else {
            out[o] = 10;
            out[o + 1] = 10;
            out[o + 2] = 12;
            out[o + 3] = 150;
          }
        }
      }
    }
  }
  if (painted === 0) return false;
  ctx.putImageData(img, 0, 0);
  return true;
}

/** Compact live luminance histogram (48 bins, sqrt-scaled) for the viewfinder HUD. */
function drawLiveHistogram(canvas: HTMLCanvasElement | null, luma: Float32Array): void {
  if (!canvas) return;
  const W = 128;
  const H = 40;
  const bins = 48;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const counts = new Uint32Array(bins);
  for (let i = 0; i < luma.length; i++) {
    const b = Math.floor(luma[i] * bins);
    if (b >= 0) counts[b < bins ? b : bins - 1]++;
  }
  let max = 1;
  for (let b = 0; b < bins; b++) if (counts[b] > max) max = counts[b];
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(8,8,9,0.66)';
  ctx.fillRect(0, 0, W, H);
  const bw = W / bins;
  for (let b = 0; b < bins; b++) {
    if (counts[b] === 0) continue;
    const v = Math.sqrt(counts[b] / max);
    const bh = Math.max(1.5, v * (H - 3));
    // Red at the extreme shadow/highlight ends, amber in the highlight shoulder.
    ctx.fillStyle =
      b <= 0 || b >= bins - 1
        ? 'rgba(248,113,113,0.92)'
        : b >= bins - 7
          ? 'rgba(240,168,48,0.86)'
          : 'rgba(236,236,240,0.72)';
    ctx.fillRect(b * bw + 0.5, H - bh, Math.max(1, bw - 1), bh);
  }
}

const ASPECT_OPTIONS: { key: AspectRatioKey; label: string }[] = [
  { key: 'auto', label: 'AUTO' },
  { key: '3:2', label: '3:2' },
  { key: '4:5', label: '4:5' },
  { key: '1:1', label: '1:1' },
  { key: '16:9', label: '16:9' },
  { key: '9:16', label: '9:16' },
];

const GUIDE_ORDER: GuideMode[] = ['thirds', 'golden', 'cross', 'diagonal', 'off'];

export function ViewfinderView({
  libraryCount,
  lastThumb,
  geminiConfig,
  onOpenGeminiSettings,
  onOpenLibrary,
  onCaptureComplete,
}: ViewfinderViewProps) {
  const [sourceMode, setSourceMode] = useState<SourceMode>('sample');
  const [activeSample, setActiveSample] = useState<SampleScene>(SAMPLE_SCENES[0]);
  const [importedUrl, setImportedUrl] = useState<string | null>(null);
  const [importedSpecs, setImportedSpecs] = useState<PhotoSpecs | null>(null);
  const [importedName, setImportedName] = useState<string>('Imported Photo');
  const lightRecipes = useLightRecipes();

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);

  const [aspectFilter, setAspectFilter] = useState<AspectRatioKey>('auto');
  const [guideMode, setGuideMode] = useState<GuideMode>('thirds');
  // AUTO in camera mode = auto-shoot at the decisive moment (zero-token gate + burst).
  const [autoShoot, setAutoShoot] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [isGeminiBusy, setIsGeminiBusy] = useState(false);
  const [geminiError, setGeminiError] = useState<string | null>(null);
  const [showFlash, setShowFlash] = useState(false);
  const [hud, setHud] = useState<LiveHud | null>(null);
  const [burstBusy, setBurstBusy] = useState(false);
  const [zebraOn, setZebraOn] = useState(false);

  const [frames, setFrames] = useState<FrameCandidate[]>([]);
  const [aiAnalysis, setAiAnalysis] = useState<GeminiAnalysisResult | null>(null);
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [analysisMs, setAnalysisMs] = useState<number>(0);
  const [analysisSource, setAnalysisSource] = useState<'gemini' | 'on-device'>('on-device');
  const [lockStrength, setLockStrength] = useState<number>(0);
  const [mediaRatio, setMediaRatio] = useState<number>(3 / 2);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Decisive-moment refs (kept out of state so the 130 ms sampler never re-creates intervals)
  const momentStateRef = useRef<MomentState>(createMomentState());
  const prevLumaRef = useRef<Float32Array | null>(null);
  const lastFireHashRef = useRef<string | null>(null);
  const autoShootRef = useRef(false);
  const busyRef = useRef(false);
  const lockRef = useRef(0);
  const readinessRef = useRef<Readiness | null>(null);
  const framesRef = useRef<FrameCandidate[]>([]);
  const selectedFrameRef = useRef<FrameCandidate | null>(null);
  const aiAnalysisRef = useRef<GeminiAnalysisResult | null>(null);
  // Coach HUD refs: zebra + histogram canvases (drawn imperatively each tick) and haptic edges.
  const zebraRef = useRef<HTMLCanvasElement | null>(null);
  const histRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<MomentPhase>('seeking');
  const blockedRef = useRef(false);

  const hasGeminiKey = Boolean(geminiConfig.apiKey.trim());

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
  }, []);

  const startCamera = useCallback(
    async (facing: 'environment' | 'user') => {
      stopCamera();
      setCameraError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Live camera unavailable in this browser. Import a photo or use samples.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1920 },
            height: { ideal: 1440 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraReady(true);
      } catch {
        setCameraError('Camera access denied. Tap Import to pick from Photos or test a sample scene.');
      }
    },
    [stopCamera]
  );

  useEffect(() => {
    if (sourceMode === 'camera') {
      void startCamera(facingMode);
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [sourceMode, facingMode, startCamera, stopCamera]);

  const runOnDeviceScan = useCallback(
    (silent = false) => {
      const el = sourceMode === 'camera' ? videoRef.current : imgRef.current;
      if (!el) return;
      if (el instanceof HTMLVideoElement && el.readyState < 2) return;
      if (el instanceof HTMLImageElement && (!el.complete || !el.naturalWidth)) return;

      if (!silent) setIsScanning(true);
      const execute = () => {
        const result = analyzeComposition(el, aspectFilter, 4);
        setFrames(result.frames.map((f) => ({ ...f, source: 'on-device' })));
        setAnalysisMs(result.analysisMs);
        setAnalysisSource('on-device');
        if (result.frames.length > 0) {
          setSelectedFrameId((prev) =>
            silent && prev && result.frames.some((f) => f.id === prev)
              ? prev
              : result.frames[0].id
          );
          setLockStrength(computeAlignmentLock(result.frames[0].rect));
          if (!silent) navigator.vibrate?.(10);
        }
        if (!silent) window.setTimeout(() => setIsScanning(false), 320);
      };

      if (silent) execute();
      else window.setTimeout(execute, 140);
    },
    [sourceMode, aspectFilter]
  );

  const runGeminiScan = useCallback(async () => {
    const el = sourceMode === 'camera' ? videoRef.current : imgRef.current;
    if (!el) return;
    if (el instanceof HTMLVideoElement && el.readyState < 2) return;
    if (el instanceof HTMLImageElement && (!el.complete || !el.naturalWidth)) return;

    if (!hasGeminiKey) {
      onOpenGeminiSettings();
      return;
    }

    setGeminiError(null);
    setIsScanning(true);
    setIsGeminiBusy(true);
    try {
      const localFrames =
        frames.length >= 2 ? frames : analyzeComposition(el, aspectFilter, 6).frames;
      const result = await analyzeWithGemini(el, geminiConfig, aspectFilter, localFrames);
      setAiAnalysis(result);
      setFrames(result.frames);
      setSelectedFrameId(result.frames[0]?.id ?? null);
      setAnalysisMs(result.analysisMs);
      setAnalysisSource('gemini');
      if (result.frames[0]) {
        setLockStrength(computeAlignmentLock(result.frames[0].rect));
      }
      navigator.vibrate?.([12, 40, 12]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini scan failed';
      setGeminiError(msg);
      runOnDeviceScan(true);
    } finally {
      setIsGeminiBusy(false);
      setIsScanning(false);
    }
  }, [sourceMode, hasGeminiKey, geminiConfig, aspectFilter, onOpenGeminiSettings, runOnDeviceScan]);

  // Fast on-device preview whenever source/aspect changes
  useEffect(() => {
    setAiAnalysis(null);
    setGeminiError(null);
    if (sourceMode !== 'camera') {
      const id = window.setTimeout(() => runOnDeviceScan(true), 120);
      return () => window.clearTimeout(id);
    }
  }, [sourceMode, activeSample, importedUrl, aspectFilter, runOnDeviceScan]);

  // Camera composition scan: once when the camera is ready, then every 850 ms while AUTO is on.
  useEffect(() => {
    if (sourceMode !== 'camera' || !cameraReady) return;
    const first = window.setTimeout(() => runOnDeviceScan(true), 80);
    let interval: number | undefined;
    if (autoShoot) interval = window.setInterval(() => runOnDeviceScan(true), 850);
    return () => {
      window.clearTimeout(first);
      if (interval !== undefined) window.clearInterval(interval);
    };
  }, [sourceMode, cameraReady, autoShoot, runOnDeviceScan]);

  const selectedFrame = frames.find((f) => f.id === selectedFrameId) ?? frames[0] ?? null;
  const isLocked = lockStrength >= 0.72 && !!selectedFrame;
  const autoShootActive = sourceMode === 'camera' && autoShoot;

  // Keep refs in sync with the latest render values for the sampler / burst callbacks.
  useEffect(() => {
    autoShootRef.current = autoShootActive;
  }, [autoShootActive]);
  useEffect(() => {
    lockRef.current = lockStrength;
  }, [lockStrength]);
  useEffect(() => {
    framesRef.current = frames;
  }, [frames]);
  useEffect(() => {
    selectedFrameRef.current = selectedFrame;
  }, [selectedFrame]);
  useEffect(() => {
    aiAnalysisRef.current = aiAnalysis;
  }, [aiAnalysis]);

  /**
   * Decisive-moment camera capture: shoot a short burst straight off the live video,
   * score every frame locally (sharpness + exposure + press bias, blur/clip vetoes),
   * keep the winner and stash up to 3 clean runner-ups as alternates.
   * Manual shutter → 6 frames, auto-fire → 5 frames, ≈62 ms apart (~0.5 s total).
   */
  const runCameraBurst = useCallback(
    async (trigger: 'manual' | 'auto') => {
      const v = videoRef.current;
      if (!v || busyRef.current) return;
      if (v.readyState < 2 || !v.videoWidth || !v.videoHeight) return;

      busyRef.current = true;
      setBurstBusy(true);
      setShowFlash(true);
      navigator.vibrate?.(trigger === 'auto' ? [10, 30, 18] : 18);
      window.setTimeout(() => setShowFlash(false), 260);

      try {
        const width = v.videoWidth;
        const height = v.videoHeight;
        const mirror = facingMode === 'user';
        const count = trigger === 'auto' ? 5 : 6;
        const gapMs = 62;
        const sampleW = 256;
        const sampleH = Math.max(2, Math.round((sampleW * height) / width));

        const full = document.createElement('canvas');
        full.width = width;
        full.height = height;
        const fctx = full.getContext('2d');
        const sample = document.createElement('canvas');
        sample.width = sampleW;
        sample.height = sampleH;
        const sctx = sample.getContext('2d', { willReadFrequently: true });
        if (!fctx || !sctx) return;

        interface Captured {
          dataUrl: string;
          quality: FrameQuality;
          offsetMs: number;
          hash: string;
        }
        const captured: Captured[] = [];
        const t0 = performance.now();

        for (let i = 0; i < count; i++) {
          fctx.save();
          if (mirror) {
            fctx.translate(width, 0);
            fctx.scale(-1, 1);
          }
          fctx.drawImage(v, 0, 0, width, height);
          fctx.restore();
          const dataUrl = full.toDataURL('image/jpeg', 0.94);

          // Score from the same pixels that will be saved (downscaled to 256 px wide).
          sctx.drawImage(full, 0, 0, sampleW, sampleH);
          const pixels = sctx.getImageData(0, 0, sampleW, sampleH);
          const qs = analyzePixelsQuality(pixels.data, sampleW, sampleH);
          captured.push({
            dataUrl,
            quality: qs.quality,
            offsetMs: Math.round(performance.now() - t0),
            hash: dHash(qs.luma, sampleW, sampleH),
          });

          if (i < count - 1) {
            await new Promise<void>((resolve) => {
              window.setTimeout(resolve, gapMs);
            });
          }
        }
        if (captured.length === 0) return;

        const scored = scoreBurst(captured.map((c) => ({ quality: c.quality, offsetMs: c.offsetMs })));
        const keptIndex = Math.min(Math.max(scored.winnerIndex, 0), captured.length - 1);

        const framesMeta: BurstFrameMeta[] = captured.map((c, i) => ({
          sharpness: round(c.quality.sharpness, 4),
          medianLuma: round(c.quality.medianLuma, 3),
          clipFrac: round(c.quality.clipFrac, 4),
          crushFrac: round(c.quality.crushFrac, 4),
          offsetMs: c.offsetMs,
          score: scored.scores[i],
          veto: scored.vetoes[i] as BurstVeto,
        }));

        // Non-vetoed runner-ups, best score first, up to 3.
        const alternates: BurstAlternate[] = captured
          .map((_, i) => ({ i, score: scored.scores[i], veto: scored.vetoes[i] as BurstVeto }))
          .filter((r) => r.i !== keptIndex && r.veto === null)
          .sort((a, b) => b.score - a.score)
          .slice(0, 3)
          .map((r) => ({
            dataUrl: captured[r.i].dataUrl,
            frameIndex: r.i,
            score: scored.scores[r.i],
            sharpness: framesMeta[r.i].sharpness,
            offsetMs: captured[r.i].offsetMs,
            veto: null,
            width,
            height,
          }));

        // Remember this scene for the auto-shoot duplicate guard.
        lastFireHashRef.current = captured[keptIndex].hash;

        const burst: BurstInfo = {
          count: captured.length,
          frames: framesMeta,
          keptIndex,
          trigger,
          readiness: readinessRef.current?.score ?? null,
          alternates,
        };

        onCaptureComplete({
          sourceDataUrl: captured[keptIndex].dataUrl,
          width,
          height,
          specs: createCameraSpecs(mirror ? 'Front 23mm' : 'Main 24mm'),
          frames: framesRef.current,
          activeFrameId: selectedFrameRef.current?.id ?? framesRef.current[0]?.id ?? null,
          name: aiAnalysisRef.current?.sceneTitle || 'Sightline Shot',
          aiAnalysis: aiAnalysisRef.current,
          burst,
        });
      } catch (err) {
        console.error('Burst capture failed:', err);
      } finally {
        busyRef.current = false;
        setBurstBusy(false);
      }
    },
    [facingMode, onCaptureComplete]
  );

  // Decisive-moment live sampler: 130 ms ticks → quality + readiness + fire state machine.
  useEffect(() => {
    if (sourceMode !== 'camera' || !cameraReady) {
      readinessRef.current = null;
      prevLumaRef.current = null;
      momentStateRef.current = createMomentState();
      phaseRef.current = 'seeking';
      blockedRef.current = false;
      return;
    }
    let cancelled = false;
    phaseRef.current = 'seeking';
    blockedRef.current = false;
    const tick = () => {
      if (cancelled || busyRef.current) return;
      const v = videoRef.current;
      if (!v || v.readyState < 2 || !v.videoWidth) return;
      const sample = readLiveSample(v, facingMode === 'user');
      if (!sample) return;

      const hadPrev = prevLumaRef.current !== null;
      const qs = analyzePixelsQuality(sample.data, sample.w, sample.h, prevLumaRef.current);
      prevLumaRef.current = qs.luma;

      // Live coach HUD: histogram every tick; zebra only once clipping is worth warning about
      // (half the EXPO gate limit), so clean scenes stay free of stripes.
      drawLiveHistogram(histRef.current, qs.luma);
      if (qs.quality.clipFrac > MOMENT_LIMITS.clipMax * 0.5) {
        const drawn = drawZebraOverlay(zebraRef.current, qs.luma, sample.w, sample.h);
        setZebraOn((prev) => (prev === drawn ? prev : drawn));
      } else {
        setZebraOn((prev) => (prev ? false : prev));
      }

      const frame = selectedFrameRef.current;
      const readiness = computeReadiness({
        lock: lockRef.current,
        tiltDeg: frame?.tiltDeg ?? 0,
        horizonLevel: frame?.horizonLevel ?? 0,
        compositionScore: frame?.score ?? 0,
        quality: qs.quality,
        // The very first sample has no previous frame to compare with → not steady yet.
        motion: hadPrev ? qs.motion : 1,
      });
      readinessRef.current = readiness;

      const hash = dHash(qs.luma, sample.w, sample.h);
      const now = performance.now();
      const step = stepMoment(momentStateRef.current, {
        ready: readiness.ready && autoShootRef.current,
        now,
        dhash: hash,
        lastFireHash: lastFireHashRef.current,
      });
      momentStateRef.current = step.state;
      setHud({ readiness, phase: step.phase, progress: step.progress, blocked: step.blocked });

      // Haptic edges: a light tick the moment auto-shoot arms (start holding) and a
      // double-buzz if the duplicate guard blocks re-firing on an unchanged scene.
      const prevPhase = phaseRef.current;
      phaseRef.current = step.phase;
      if (prevPhase !== 'armed' && step.phase === 'armed') {
        navigator.vibrate?.(8);
      }
      if (!blockedRef.current && step.blocked) {
        navigator.vibrate?.([6, 45, 6]);
      }
      blockedRef.current = step.blocked;

      if (step.fire && autoShootRef.current) {
        lastFireHashRef.current = hash;
        void runCameraBurst('auto');
      }
    };
    tick();
    const interval = window.setInterval(tick, 130);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      // Zebra overlay is camera-only; clear it when the sampler stops (leaving Live).
      setZebraOn(false);
    };
  }, [sourceMode, cameraReady, facingMode, runCameraBurst]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const [dataUrl, specs] = await Promise.all([fileToDataUrl(file), extractPhotoSpecs(file)]);
    setImportedUrl(dataUrl);
    setImportedSpecs(specs);
    setImportedName(file.name.replace(/\.[^/.]+$/, '') || 'Imported Photo');
    setFrames([]);
    setSelectedFrameId(null);
    setAiAnalysis(null);
    setSourceMode('import');
  };

  const handleShutter = async () => {
    // Live camera: manual press runs the decisive-moment burst (scored locally, keeps the best frame).
    if (sourceMode === 'camera') {
      if (cameraReady) void runCameraBurst('manual');
      return;
    }

    setShowFlash(true);
    navigator.vibrate?.(18);
    window.setTimeout(() => setShowFlash(false), 260);

    try {
      let sourceDataUrl = '';
      let width = 1200;
      let height = 800;
      let specs: PhotoSpecs;
      let name = activeSample.title;

      if (sourceMode === 'import' && importedUrl) {
        sourceDataUrl = importedUrl;
        const img = await loadImageElement(importedUrl);
        width = img.naturalWidth;
        height = img.naturalHeight;
        specs = importedSpecs ?? createCameraSpecs();
        name = aiAnalysis?.sceneTitle || importedName;
      } else {
        const img = await loadImageElement(activeSample.url);
        width = img.naturalWidth;
        height = img.naturalHeight;
        const c = document.createElement('canvas');
        c.width = width;
        c.height = height;
        c.getContext('2d')!.drawImage(img, 0, 0);
        sourceDataUrl = c.toDataURL('image/jpeg', 0.94);
        specs = activeSample.specs;
        name = aiAnalysis?.sceneTitle || activeSample.title;
      }

      onCaptureComplete({
        sourceDataUrl,
        width,
        height,
        specs,
        frames,
        activeFrameId: selectedFrame?.id ?? frames[0]?.id ?? null,
        name,
        aiAnalysis,
        burst: null,
      });
    } catch (err) {
      console.error('Shutter capture failed:', err);
    }
  };

  const currentImageSrc = sourceMode === 'import' && importedUrl ? importedUrl : activeSample.url;

  // HUD + shutter ring derived state (live camera only).
  const hudGates: { key: string; label: string; pass: boolean; hint: string }[] = hud
    ? hud.readiness.gates
    : GATE_PLACEHOLDERS.map((g) => ({ ...g, pass: false, hint: 'Measuring the scene…' }));
  const readinessScore = hud?.readiness.score ?? 0;
  const firstFailHint = hud?.readiness.gates.find((g) => !g.pass)?.hint ?? '';
  const autoStatus = !hud
    ? 'Measuring the scene…'
    : hud.blocked
      ? 'Scene unchanged — recompose to fire again'
      : hud.phase === 'cooldown'
        ? 'Re-arming after the shot…'
        : hud.readiness.ready
          ? `READY · holding ${Math.round(hud.progress * 100)}% — fires at 100%`
          : `${readinessScore}/100 · ${firstFailHint}`;
  const autoStatusColor = !hud
    ? 'var(--text-muted)'
    : hud.blocked
      ? 'var(--accent)'
      : hud.phase === 'cooldown'
        ? 'var(--text-muted)'
        : hud.readiness.ready
          ? 'var(--good)'
          : 'var(--text-muted)';
  // Shutter ring: readiness score, or the hold progress while auto-shoot is armed.
  const ringPct = autoShootActive && hud?.phase === 'armed' ? hud.progress : readinessScore / 100;
  const ringColor = autoShootActive && hud?.phase === 'armed'
    ? 'var(--good)'
    : hud?.readiness.ready
      ? 'var(--good)'
      : 'var(--accent)';
  const ringDeg = Math.max(0, Math.min(1, ringPct)) * 360;
  const shutterLabel = burstBusy ? '···' : autoShootActive ? 'AUTO' : isLocked ? 'LOCK' : 'SHOT';
  const shutterLit = autoShootActive ? (hud?.readiness.ready ?? false) : isLocked;

  // Live coach HUD derived state: LEVEL gate drives the horizon line colour;
  // the line's tilt is the detector's `detectedTilt` (= −tiltDeg, positive = clockwise).
  const levelPass = hud?.readiness.gates.find((g) => g.key === 'level')?.pass ?? false;
  const visualTiltDeg = -(selectedFrame?.tiltDeg ?? 0);
  const isLevel = Math.abs(visualTiltDeg) <= 1.8;
  const horizonTop = selectedFrame ? `${(selectedFrame.rect.y + selectedFrame.rect.h / 2) * 100}%` : '50%';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg)' }}>
      {/* Top Rangefinder Bar */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: 'calc(env(safe-area-inset-top) + 10px) 14px 10px',
          borderBottom: '1px solid var(--border)',
          background: 'rgba(10,10,11,0.92)',
          zIndex: 20,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: isLocked ? 'var(--accent)' : sourceMode === 'camera' && cameraReady ? 'var(--good)' : 'var(--text-dim)',
              boxShadow: isLocked ? '0 0 10px var(--accent-glow)' : 'none',
            }}
          />
          <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase' }}>
            Sightline
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <LightPillButton
            text={lightRecipes.pillText}
            phase={lightRecipes.info.phase}
            onClick={lightRecipes.openSheet}
          />

          <button
            onClick={onOpenGeminiSettings}
            title="Configure Gemini Free API"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              height: 30,
              padding: '0 9px',
              borderRadius: 8,
              background: hasGeminiKey ? 'var(--accent-soft)' : 'var(--surface)',
              border: `1px solid ${hasGeminiKey ? 'rgba(240,168,48,0.5)' : 'var(--border)'}`,
              fontSize: 10,
              fontWeight: 700,
              color: hasGeminiKey ? 'var(--accent)' : 'var(--text-muted)',
            }}
          >
            <Sparkles size={12} />
            <span className="mono">{hasGeminiKey ? 'AI ON' : 'SET AI'}</span>
          </button>

          <button
            onClick={() => {
              const idx = GUIDE_ORDER.indexOf(guideMode);
              setGuideMode(GUIDE_ORDER[(idx + 1) % GUIDE_ORDER.length]);
            }}
            title="Cycle composition grid"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              height: 30,
              padding: '0 8px',
              borderRadius: 8,
              background: guideMode !== 'off' ? 'rgba(255,255,255,0.08)' : 'transparent',
              border: '1px solid var(--border)',
              fontSize: 11,
              color: guideMode === 'golden' ? 'var(--accent)' : 'var(--text-muted)',
            }}
          >
            <Grid3x3 size={14} />
            <span className="mono" style={{ fontSize: 10, textTransform: 'uppercase' }}>
              {guideMode === 'off' ? 'OFF' : guideMode.slice(0, 3)}
            </span>
          </button>

          {sourceMode === 'camera' && (
            <button
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              title="Switch camera"
              style={{
                width: 30,
                height: 30,
                borderRadius: 8,
                display: 'grid',
                placeItems: 'center',
                border: '1px solid var(--border)',
                color: 'var(--text)',
              }}
            >
              <SwitchCamera size={15} />
            </button>
          )}
        </div>
      </header>

      {/* Mode Switcher Strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 14px',
          gap: 8,
          background: 'var(--bg)',
        }}
      >
        <div
          style={{
            display: 'flex',
            padding: 2,
            borderRadius: 10,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
          }}
        >
          {(['camera', 'sample'] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => setSourceMode(mode)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: '5px 11px',
                borderRadius: 8,
                fontSize: 11,
                fontWeight: 600,
                background: sourceMode === mode ? 'var(--surface-elevated)' : 'transparent',
                color: sourceMode === mode ? 'var(--text)' : 'var(--text-muted)',
              }}
            >
              {mode === 'camera' ? <Camera size={12} /> : <Sparkles size={12} />}
              {mode === 'camera' ? 'Live' : 'Samples'}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button
            onClick={() => void runGeminiScan()}
            disabled={isGeminiBusy}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              padding: '6px 11px',
              borderRadius: 10,
              fontSize: 11,
              fontWeight: 700,
              background: hasGeminiKey ? 'var(--accent)' : 'var(--surface)',
              border: `1px solid ${hasGeminiKey ? 'var(--accent)' : 'var(--border)'}`,
              color: hasGeminiKey ? '#080809' : 'var(--accent)',
            }}
          >
            {isGeminiBusy ? (
              <RefreshCw size={12} style={{ animation: 'spin 0.8s linear infinite' }} />
            ) : (
              <Sparkles size={12} />
            )}
            {isGeminiBusy ? 'Thinking…' : 'AI Frame'}
          </button>

          <button
            onClick={() => fileInputRef.current?.click()}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              padding: '6px 10px',
              borderRadius: 10,
              fontSize: 11,
              fontWeight: 600,
              background: sourceMode === 'import' ? 'var(--accent-soft)' : 'var(--surface)',
              border: `1px solid ${sourceMode === 'import' ? 'rgba(240,168,48,0.45)' : 'var(--border)'}`,
              color: sourceMode === 'import' ? 'var(--accent)' : 'var(--text)',
            }}
          >
            <ImagePlus size={13} />
            Import
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          style={{ display: 'none' }}
        />
      </div>

      {/* Main Viewfinder Stage */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '4px 12px',
          position: 'relative',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: '100%',
            maxHeight: '100%',
            aspectRatio: `${mediaRatio}`,
            borderRadius: 14,
            overflow: 'hidden',
            background: '#0e0e10',
            border: '1px solid var(--border-strong)',
            boxShadow: '0 24px 60px rgba(0,0,0,0.65)',
          }}
        >
          {sourceMode === 'camera' ? (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (v.videoWidth && v.videoHeight) {
                    setMediaRatio(v.videoWidth / v.videoHeight);
                  }
                }}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  transform: facingMode === 'user' ? 'scaleX(-1)' : 'none',
                  display: cameraReady ? 'block' : 'none',
                }}
              />
              {!cameraReady && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 24,
                    textAlign: 'center',
                    gap: 10,
                    color: 'var(--text-muted)',
                  }}
                >
                  <Camera size={28} color="var(--accent)" />
                  <p style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>
                    {cameraError ?? 'Starting live viewfinder…'}
                  </p>
                  {cameraError && (
                    <button
                      onClick={() => setSourceMode('sample')}
                      style={{
                        marginTop: 4,
                        padding: '7px 14px',
                        borderRadius: 999,
                        background: 'var(--accent)',
                        color: '#0a0a0b',
                        fontSize: 12,
                        fontWeight: 700,
                      }}
                    >
                      Try Sample Scenes
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <img
              ref={imgRef}
              src={currentImageSrc}
              alt="Viewfinder scene"
              crossOrigin="anonymous"
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth && img.naturalHeight) {
                  setMediaRatio(img.naturalWidth / img.naturalHeight);
                }
                window.setTimeout(() => runOnDeviceScan(true), 60);
              }}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                display: 'block',
              }}
            />
          )}

          <CompositionGrid mode={guideMode} />
          {isScanning && <div className="scan-beam" />}
          {showFlash && <div className="shutter-flash" />}

          {/* Live clipping zebra — diagonal stripes over blown highlights (live camera only) */}
          {sourceMode === 'camera' && (
            <canvas
              ref={zebraRef}
              data-testid="zebra-overlay"
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                transform: facingMode === 'user' ? 'scaleX(-1)' : 'none',
                display: zebraOn ? 'block' : 'none',
                pointerEvents: 'none',
                zIndex: 9,
              }}
            />
          )}

          {/* Live luminance histogram — bottom-left of the viewfinder (live camera only) */}
          {sourceMode === 'camera' && (
            <canvas
              ref={histRef}
              data-testid="live-histogram"
              aria-label="Live luminance histogram"
              style={{
                position: 'absolute',
                left: 8,
                bottom: 8,
                width: 76,
                height: 24,
                borderRadius: 4,
                border: '1px solid rgba(255,255,255,0.18)',
                background: 'rgba(8,8,9,0.5)',
                pointerEvents: 'none',
                zIndex: 11,
              }}
            />
          )}

          {/* Horizon coach line — green when level, dashed white when tilted (live camera only) */}
          {sourceMode === 'camera' && cameraReady && (
            <>
              <div
                data-testid="horizon-line"
                data-level={levelPass && isLevel ? '1' : '0'}
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: '4%',
                  right: '4%',
                  top: horizonTop,
                  height: 2,
                  zIndex: 11,
                  pointerEvents: 'none',
                  opacity: hud ? 1 : 0.35,
                  transform: `translateY(-50%) rotate(${visualTiltDeg.toFixed(2)}deg)`,
                  transformOrigin: 'center',
                  borderRadius: 2,
                  background:
                    levelPass && isLevel
                      ? 'var(--good)'
                      : 'repeating-linear-gradient(90deg, rgba(255,255,255,0.82) 0 10px, transparent 10px 16px)',
                  boxShadow:
                    levelPass && isLevel ? '0 0 10px rgba(94,234,160,0.55), 0 0 2px rgba(0,0,0,0.8)' : '0 1px 2px rgba(0,0,0,0.7)',
                }}
              />
              <div
                className="mono"
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: '4%',
                  top: horizonTop,
                  zIndex: 11,
                  pointerEvents: 'none',
                  opacity: hud ? 0.95 : 0.4,
                  transform: `translateY(6px) rotate(${visualTiltDeg.toFixed(2)}deg)`,
                  transformOrigin: 'left top',
                  fontSize: 8.5,
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  padding: '1px 5px',
                  borderRadius: 3,
                  background: 'rgba(8,8,9,0.72)',
                  color: levelPass && isLevel ? 'var(--good)' : 'rgba(255,255,255,0.86)',
                  whiteSpace: 'nowrap',
                }}
              >
                {levelPass && isLevel
                  ? 'LEVEL'
                  : `TILT ${visualTiltDeg > 0 ? '+' : ''}${visualTiltDeg.toFixed(1)}°`}
              </div>
            </>
          )}

          {/* Decisive-moment burst overlay */}
          {burstBusy && (
            <div
              className="mono"
              role="status"
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transform: 'translate(-50%, -50%)',
                zIndex: 14,
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                padding: '8px 13px',
                borderRadius: 10,
                background: 'rgba(8,8,9,0.86)',
                border: '1px solid rgba(240,168,48,0.55)',
                boxShadow: '0 8px 28px rgba(0,0,0,0.5)',
                color: 'var(--accent)',
                fontSize: 10,
                fontWeight: 700,
                letterSpacing: '0.12em',
                whiteSpace: 'nowrap',
              }}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: 'var(--accent)',
                  boxShadow: '0 0 10px var(--accent-glow)',
                  animation: 'burstBlink 0.5s ease-in-out infinite alternate',
                }}
              />
              BURST · SCORING FRAMES
            </div>
          )}

          {/* Ghost runner-up frames */}
          {frames.map((frame) => {
            const isSelected = selectedFrame?.id === frame.id;
            if (isSelected) return null;
            return (
              <button
                key={frame.id}
                onClick={() => {
                  setSelectedFrameId(frame.id);
                  setLockStrength(computeAlignmentLock(frame.rect));
                }}
                aria-label={`Select frame ${frame.label}`}
                style={{
                  position: 'absolute',
                  left: `${frame.rect.x * 100}%`,
                  top: `${frame.rect.y * 100}%`,
                  width: `${frame.rect.w * 100}%`,
                  height: `${frame.rect.h * 100}%`,
                  border: '1px dashed rgba(255,255,255,0.38)',
                  borderRadius: 4,
                  zIndex: 6,
                  transition: 'all 220ms ease',
                }}
              >
                <span
                  className="mono"
                  style={{
                    position: 'absolute',
                    top: 4,
                    right: 4,
                    fontSize: 9,
                    padding: '1px 5px',
                    borderRadius: 3,
                    background: 'rgba(0,0,0,0.68)',
                    color: 'rgba(255,255,255,0.85)',
                  }}
                >
                  {frame.aspectLabel} · {frame.score}
                </span>
              </button>
            );
          })}

          {/* Active Auto-Frame Box */}
          {selectedFrame && (
            <div
              style={{
                position: 'absolute',
                left: `${selectedFrame.rect.x * 100}%`,
                top: `${selectedFrame.rect.y * 100}%`,
                width: `${selectedFrame.rect.w * 100}%`,
                height: `${selectedFrame.rect.h * 100}%`,
                border: '1.5px solid rgba(240,168,48,0.9)',
                boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.34)',
                borderRadius: 4,
                zIndex: 8,
                pointerEvents: 'none',
                transition: 'all 280ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              <span className="rf-corner tl" />
              <span className="rf-corner tr" />
              <span className="rf-corner bl" />
              <span className="rf-corner br" />

              <div
                className="mono"
                style={{
                  position: 'absolute',
                  top: 6,
                  left: 6,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '3px 7px',
                  borderRadius: 5,
                  background: 'rgba(8,8,9,0.84)',
                  backdropFilter: 'blur(8px)',
                  border: '1px solid rgba(240,168,48,0.5)',
                  fontSize: 10,
                  fontWeight: 600,
                  color: 'var(--accent)',
                }}
              >
                {analysisSource === 'gemini' && <Sparkles size={10} />}
                <span>{selectedFrame.label.toUpperCase()}</span>
                <span style={{ color: 'rgba(255,255,255,0.4)' }}>|</span>
                <span style={{ color: 'var(--text)' }}>{selectedFrame.score}</span>
                <span style={{ color: 'var(--text-muted)' }}>{selectedFrame.aspectLabel}</span>
              </div>

              <div
                style={{
                  position: 'absolute',
                  left: `${((selectedFrame.focusPoint.x - selectedFrame.rect.x) / selectedFrame.rect.w) * 100}%`,
                  top: `${((selectedFrame.focusPoint.y - selectedFrame.rect.y) / selectedFrame.rect.h) * 100}%`,
                  width: 14,
                  height: 14,
                  transform: 'translate(-50%, -50%)',
                  borderRadius: '50%',
                  border: '1.5px solid rgba(240,168,48,0.9)',
                  background: 'rgba(240,168,48,0.18)',
                }}
              />
            </div>
          )}

          {/* Source & Latency Badge */}
          {analysisMs > 0 && (
            <div
              className="mono"
              style={{
                position: 'absolute',
                bottom: 8,
                right: 8,
                fontSize: 9,
                padding: '2px 6px',
                borderRadius: 4,
                background: 'rgba(8,8,9,0.72)',
                color: analysisSource === 'gemini' ? 'var(--accent)' : 'var(--text-muted)',
                zIndex: 10,
              }}
            >
              {analysisSource === 'gemini' ? `GEMINI · ${analysisMs}ms` : `LOCAL CV · ${analysisMs}ms`}
            </div>
          )}
        </div>

        {/* AI Director Direction Pills (when Gemini analyzed) */}
        {aiAnalysis && (
          <div className="hide-scrollbar" style={{ width: '100%', display: 'flex', gap: 5, overflowX: 'auto', marginTop: 7 }}>
            {[
              { k: 'MOVE', v: aiAnalysis.direction.move },
              { k: 'LENS', v: aiAnalysis.direction.zoom },
              { k: 'ANGLE', v: aiAnalysis.direction.angle },
              { k: 'EV', v: aiAnalysis.direction.exposure },
            ].map((pill) => (
              <div
                key={pill.k}
                className="mono"
                style={{
                  flex: '0 0 auto',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '4px 8px',
                  borderRadius: 7,
                  background: 'var(--accent-soft)',
                  border: '1px solid rgba(240,168,48,0.32)',
                  fontSize: 9,
                }}
              >
                <Compass size={10} color="var(--accent)" />
                <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{pill.k}</span>
                <span style={{ color: 'var(--text)' }}>{pill.v}</span>
              </div>
            ))}
          </div>
        )}

        {geminiError && (
          <div
            style={{
              width: '100%',
              marginTop: 6,
              padding: '6px 10px',
              borderRadius: 8,
              background: 'rgba(248,113,113,0.12)',
              border: '1px solid rgba(248,113,113,0.35)',
              fontSize: 11,
              color: 'var(--danger)',
            }}
          >
            Gemini: {geminiError} (using on-device CV fallback)
          </div>
        )}

        {/* Live Coaching Tip + Score Card */}
        {selectedFrame && (
          <div
            style={{
              width: '100%',
              marginTop: 7,
              padding: '8px 11px',
              borderRadius: 10,
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {selectedFrame.tip}
              </div>
              <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2, display: 'flex', gap: 8 }}>
                <span>CMP {selectedFrame.composition}</span>
                <span>LGT {selectedFrame.lighting}</span>
                <span>SHP {selectedFrame.sharpness}</span>
                <span>CLR {selectedFrame.color}</span>
              </div>
            </div>
            <div
              className="mono"
              style={{
                flexShrink: 0,
                fontSize: 16,
                fontWeight: 700,
                color: selectedFrame.score >= 82 ? 'var(--accent)' : 'var(--text)',
                background: 'var(--accent-soft)',
                padding: '4px 9px',
                borderRadius: 8,
              }}
            >
              {selectedFrame.score}
            </div>
          </div>
        )}

        {/* Zero-token live readiness HUD (live camera) */}
        {sourceMode === 'camera' && cameraReady && (
          <div style={{ width: '100%', marginTop: 7 }}>
            <div style={{ display: 'flex', gap: 5 }}>
              {hudGates.map((g) => (
                <div
                  key={g.key}
                  title={g.hint}
                  className="mono"
                  data-gate={g.key}
                  data-pass={g.pass ? '1' : '0'}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 4,
                    padding: '4px 0',
                    borderRadius: 6,
                    fontSize: 8.5,
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    background: g.pass ? 'rgba(74,222,128,0.12)' : 'var(--surface)',
                    border: `1px solid ${g.pass ? 'rgba(74,222,128,0.5)' : 'var(--border)'}`,
                    color: g.pass ? 'var(--good)' : 'var(--text-muted)',
                    transition: 'all 160ms ease',
                  }}
                >
                  <span
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: '50%',
                      background: g.pass ? 'var(--good)' : 'rgba(255,255,255,0.22)',
                      boxShadow: g.pass ? '0 0 6px rgba(74,222,128,0.7)' : 'none',
                    }}
                  />
                  {g.label}
                </div>
              ))}
            </div>
            {autoShootActive && (
              <div
                className="mono"
                data-testid="auto-status"
                style={{
                  marginTop: 5,
                  fontSize: 9.5,
                  fontWeight: 600,
                  letterSpacing: '0.02em',
                  color: autoStatusColor,
                  textAlign: 'center',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                AUTO-SHOOT · {autoStatus}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Controls Deck */}
      <div
        style={{
          padding: '8px 14px calc(env(safe-area-inset-bottom) + 14px)',
          borderTop: '1px solid var(--border)',
          background: 'rgba(12,12,14,0.96)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {/* Sample Scene Selector or Frame Candidate Chips */}
        {sourceMode === 'sample' ? (
          <div className="hide-scrollbar" style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
            {SAMPLE_SCENES.map((scene) => {
              const active = activeSample.id === scene.id;
              return (
                <button
                  key={scene.id}
                  onClick={() => setActiveSample(scene)}
                  style={{
                    flex: '1 0 auto',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '5px 8px',
                    borderRadius: 9,
                    background: active ? 'var(--surface-elevated)' : 'var(--surface)',
                    border: `1px solid ${active ? 'rgba(240,168,48,0.5)' : 'var(--border)'}`,
                  }}
                >
                  <img
                    src={scene.url}
                    alt={scene.title}
                    style={{ width: 34, height: 24, borderRadius: 4, objectFit: 'cover' }}
                  />
                  <div style={{ textAlign: 'left' }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color: active ? 'var(--accent)' : 'var(--text)' }}>
                      {scene.title}
                    </div>
                    <div style={{ fontSize: 9, color: 'var(--text-muted)' }}>{scene.subtitle}</div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          frames.length > 0 && (
            <div className="hide-scrollbar" style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
              {frames.map((frame) => {
                const active = selectedFrame?.id === frame.id;
                return (
                  <button
                    key={frame.id}
                    onClick={() => {
                      setSelectedFrameId(frame.id);
                      setLockStrength(computeAlignmentLock(frame.rect));
                    }}
                    className="mono"
                    style={{
                      flex: '0 0 auto',
                      padding: '5px 10px',
                      borderRadius: 8,
                      fontSize: 10,
                      fontWeight: 600,
                      background: active ? 'var(--accent-soft)' : 'var(--surface)',
                      border: `1px solid ${active ? 'rgba(240,168,48,0.55)' : 'var(--border)'}`,
                      color: active ? 'var(--accent)' : 'var(--text-muted)',
                    }}
                  >
                    {frame.label} · {frame.aspectLabel} ({frame.score})
                  </button>
                );
              })}
            </div>
          )
        )}

        {/* Aspect Ratio Selector */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
          {ASPECT_OPTIONS.map((opt) => {
            const active = aspectFilter === opt.key;
            return (
              <button
                key={opt.key}
                onClick={() => setAspectFilter(opt.key)}
                className="mono"
                style={{
                  flex: 1,
                  padding: '5px 0',
                  borderRadius: 7,
                  fontSize: 10,
                  fontWeight: 600,
                  background: active ? 'var(--text)' : 'transparent',
                  color: active ? '#080809' : 'var(--text-muted)',
                  transition: 'all 140ms ease',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Tactile Shutter Row */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 8px 0' }}>
          <button
            onClick={onOpenLibrary}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 4,
              width: 58,
            }}
          >
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 10,
                overflow: 'hidden',
                border: '1px solid var(--border-strong)',
                background: 'var(--surface)',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              {lastThumb ? (
                <img src={lastThumb} alt="Library" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <Images size={18} color="var(--text-muted)" />
              )}
            </div>
            <span className="mono" style={{ fontSize: 9, color: 'var(--text-muted)' }}>
              LIB {libraryCount > 0 ? `(${libraryCount})` : ''}
            </span>
          </button>

          <button
            onClick={handleShutter}
            disabled={burstBusy}
            aria-label={autoShootActive ? 'Auto-shoot on — tap to fire a burst now' : 'Capture & Frame'}
            title={
              sourceMode === 'camera'
                ? 'Shutter — fires a scored burst and keeps the sharpest clean frame'
                : 'Capture & develop'
            }
            className={isLocked && !burstBusy ? 'lock-pulse' : ''}
            style={{
              width: 78,
              height: 78,
              borderRadius: '50%',
              padding: 0,
              background: 'none',
              border: 'none',
              display: 'grid',
              placeItems: 'center',
              opacity: burstBusy ? 0.88 : 1,
              transition: 'transform 100ms ease',
            }}
          >
            <div
              style={{
                width: 78,
                height: 78,
                borderRadius: '50%',
                padding: 5,
                background:
                  sourceMode === 'camera' && cameraReady
                    ? `conic-gradient(${ringColor} ${ringDeg}deg, rgba(255,255,255,0.12) ${ringDeg}deg)`
                    : 'rgba(255,255,255,0.16)',
                transition: 'background 160ms linear',
              }}
            >
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  borderRadius: '50%',
                  background: '#0c0c0e',
                  padding: 4,
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    borderRadius: '50%',
                    background: shutterLit ? 'var(--accent)' : 'var(--text)',
                    display: 'grid',
                    placeItems: 'center',
                    boxShadow: shutterLit ? '0 0 18px var(--accent-glow)' : 'none',
                    transition: 'background 180ms ease, box-shadow 180ms ease',
                  }}
                >
                  <span className="mono" style={{ fontSize: 9, fontWeight: 800, color: '#080809', letterSpacing: '0.06em' }}>
                    {shutterLabel}
                  </span>
                </div>
              </div>
            </div>
          </button>

          <button
            onClick={() => {
              if (sourceMode === 'camera') {
                // AUTO = auto-shoot at the decisive moment (composition rescans + live gate).
                setAutoShoot((v) => !v);
              } else {
                runOnDeviceScan(false);
              }
            }}
            aria-pressed={sourceMode === 'camera' ? autoShootActive : undefined}
            title={
              sourceMode === 'camera'
                ? autoShootActive
                  ? 'Auto-shoot ON — fires when frame, level, exposure, focus and steadiness all lock'
                  : 'Auto-shoot OFF — tap to let Sightline fire at the decisive moment'
                : 'Re-scan composition'
            }
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 4,
              width: 58,
            }}
          >
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                border: `1px solid ${autoShootActive || isScanning ? 'var(--accent)' : 'var(--border-strong)'}`,
                background: autoShootActive ? 'var(--accent-soft)' : 'var(--surface)',
                display: 'grid',
                placeItems: 'center',
                color: autoShootActive || isScanning ? 'var(--accent)' : 'var(--text)',
                boxShadow: autoShootActive ? '0 0 14px var(--accent-glow)' : 'none',
              }}
            >
              {isScanning && !autoShootActive ? (
                <RefreshCw size={18} style={{ animation: 'spin 0.8s linear infinite' }} />
              ) : sourceMode === 'camera' && autoShootActive ? (
                <Zap size={18} />
              ) : (
                <Scan size={18} />
              )}
            </div>
            <span className="mono" style={{ fontSize: 9, color: autoShootActive ? 'var(--accent)' : 'var(--text-muted)' }}>
              {sourceMode === 'camera' ? (autoShootActive ? 'AUTO ON' : 'AUTO') : 'SCAN'}
            </span>
          </button>
        </div>
      </div>

      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } } @keyframes burstBlink { from { opacity: 0.35; } to { opacity: 1; } }`}</style>

      <RecipesSheet
        open={lightRecipes.open}
        info={lightRecipes.info}
        isApprox={lightRecipes.isApprox}
        recipes={lightRecipes.recipes}
        onClose={lightRecipes.closeSheet}
        onShuffle={lightRecipes.shuffle}
      />
    </div>
  );
}
