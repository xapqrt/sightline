export type AspectRatioKey = 'auto' | '3:2' | '4:5' | '1:1' | '16:9' | '9:16';

export type GuideMode = 'thirds' | 'golden' | 'cross' | 'diagonal' | 'off';

export type BorderStyle = 'plain' | 'white' | 'paper' | 'black' | 'negative' | 'specs';

export type LightLeakStyle = 'amber' | 'rose' | 'cinema' | 'prism';

export type FilmLookId =
  | 'natural'
  | 'portra'
  | 'gold'
  | 'cinestill'
  | 'trix'
  | 'velvia'
  | 'matte'
  | 'noir';

export type HSLBandId = 'red' | 'orange' | 'yellow' | 'green' | 'aqua' | 'blue' | 'purple' | 'magenta';

export interface HSLAdjustment {
  hue: number; // -100..100
  sat: number; // -100..100
  lum: number; // -100..100
}

export type HSLMixer = Record<HSLBandId, HSLAdjustment>;

export interface NormalizedRect {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
}

export interface FrameCandidate {
  id: string;
  rect: NormalizedRect;
  aspectLabel: string;
  score: number; // 0..100 overall
  composition: number; // 0..100 rule of thirds / balance
  lighting: number; // 0..100 dynamic range & exposure
  sharpness: number; // 0..100 edge crispness
  color: number; // 0..100 color richness / harmony
  horizonLevel?: number; // 0..100 level confidence
  visualBalance?: number; // 0..100 LR + diagonal weight balance
  leadingLines?: number; // 0..100 edge tangent convergence
  tiltDeg?: number; // suggested straightening angle in degrees
  recommendedFocalMm?: number; // snapped prime: 24/28/35/50/85
  recommendedZoom?: number; // optical zoom factor relative to 24mm
  tip: string;
  label: string;
  focusPoint: { x: number; y: number }; // 0..1 inside full image
  source?: 'gemini' | 'on-device';
}

export interface CameraDirection {
  move: string; // e.g. "Step 2 steps left"
  zoom: string; // e.g. "2x (48mm)"
  angle: string; // e.g. "Lower slightly"
  exposure: string; // e.g. "-0.7 EV for lanterns"
}

export interface GeminiAnalysisResult {
  source: 'gemini' | 'on-device';
  model?: string;
  sceneTitle: string;
  subject: string;
  lightingNote: string;
  direction: CameraDirection;
  frames: FrameCandidate[];
  recommendedLook: FilmLookId;
  recommendedIntensity: number;
  recommendedAdjustments: Partial<Adjustments>;
  suggestedCaption: string;
  analysisMs: number;
}

export interface GeminiConfig {
  apiKey: string;
  model: string;
  autoGradeOnCapture: boolean;
}

export interface PhotoSpecs {
  camera: string;
  lens: string;
  focalLength: string;
  aperture: string;
  shutter: string;
  iso: string;
  date: string;
  location?: string;
}

export interface Adjustments {
  exposure: number; // -100..100
  contrast: number; // -100..100
  highlights: number; // -100..100
  shadows: number; // -100..100
  clarity: number; // -100..100
  warmth: number; // -100..100
  tint: number; // -100..100
  saturation: number; // -100..100
  vibrance: number; // -100..100
  fade: number; // 0..100
  grain: number; // 0..100
  halation: number; // 0..100
  lightLeak: number; // 0..100
  vignette: number; // 0..100
  softness: number; // 0..100
}

/**
 * Tone/colour engine used by the renderer.
 * - 'filmic'  : Sightline Filmic v2 — scene-linear, luminance-preserving filmic tone
 *               map with volumetric (hue-preserving) gamut compression, WB in linear
 *               light, luminous highlight desaturation, local-contrast clarity and
 *               perceptual OKLCh HSL mixer. ACES 2.0-inspired, 0 AI tokens.
 * - 'classic' : the original 8-bit gamma-domain pipeline (kept for A/B comparison).
 */
export type ToneEngine = 'filmic' | 'classic';

export interface DevelopSettings {
  engine: ToneEngine;
  dehaze: number; // 0..100 — dark-channel-prior dehaze (edge-aware, halo-free)
  sharpen: number; // 0..100 — output sharpening (luminance unsharp mask, 1 px)
  denoise: number; // 0..100 — edge-preserving linear-light luma + chroma denoise
  shoulder: number; // 0..100 — highlight roll-off + highlight desaturation amount
}

export interface ShotReportScores {
  exposure: number; // 0..100
  dynamicRange: number; // 0..100
  whiteBalance: number; // 0..100
  sharpness: number; // 0..100
  noise: number; // 0..100 (higher = cleaner)
  color: number; // 0..100
  composition: number; // 0..100 (0 if unknown)
}

export interface ShotReport {
  generatedAt: number;
  overall: number; // 0..100
  scores: ShotReportScores;
  metrics: {
    medianLuma: number; // 0..1 display luma
    p99Luma: number; // 0..1
    highlightClipPct: number; // % of pixels clipped at capture
    shadowCrushPct: number; // % of pixels crushed at capture
    haze: number; // 0..1 estimate
    noiseSigma: number; // 0..1-estimated noise sigma (display domain)
    sharpnessGrad: number; // mean gradient magnitude
    wbShift: [number, number, number]; // auto WB linear gains (r,g,b)
    width: number;
    height: number;
  };
  headline: string;
  biggestFix: string;
  strengths: string[];
  drill: string;
}

export type BurstVeto = 'blur' | 'clipped' | null;

/** Quality + score for one frame captured in a decisive-moment burst. */
export interface BurstFrameMeta {
  sharpness: number; // mean |Laplacian| of display luma on the burst sample
  medianLuma: number; // 0..1
  clipFrac: number; // fraction of clipped highlights
  crushFrac: number; // fraction of crushed shadows
  offsetMs: number; // ms since the trigger
  score: number; // 0..100 composite (sharpness + exposure + press bias)
  veto: BurstVeto;
}

/** A runner-up frame kept as an alternate the user can swap in. */
export interface BurstAlternate {
  dataUrl: string; // full-resolution JPEG data URL
  frameIndex: number; // index into BurstInfo.frames
  score: number; // 0..100
  sharpness: number;
  offsetMs: number;
  veto: BurstVeto;
  width: number;
  height: number;
}

/** Local proof that the shutter fired at the decisive moment and why this frame won. */
export interface BurstInfo {
  count: number; // frames analysed in the burst
  frames: BurstFrameMeta[]; // in capture order
  keptIndex: number; // frame index currently held as sourceDataUrl
  trigger: 'manual' | 'auto';
  readiness?: number | null; // readiness score at the moment of capture (0..100)
  alternates: BurstAlternate[]; // non-vetoed runner-ups, best score first
}

export interface EditState {
  look: FilmLookId;
  lookIntensity: number; // 0..100
  adjustments: Adjustments;
  hsl: HSLMixer;
  lightLeakStyle: LightLeakStyle;
  crop: NormalizedRect;
  /** Horizon straighten in degrees (−20..20, 0 = none). Positive rotates clockwise. */
  straighten: number;
  border: BorderStyle;
  caption: string;
  showDateOnSpecs: boolean;
  frameNumber: number;
  develop: DevelopSettings;
}

export interface PhotoProject {
  id: string;
  createdAt: number;
  name: string;
  sourceDataUrl: string; // original image data URL (non-destructive)
  thumbDataUrl: string;
  width: number;
  height: number;
  specs: PhotoSpecs;
  edit: EditState;
  suggestedFrames: FrameCandidate[];
  activeFrameId: string | null;
  aiAnalysis?: GeminiAnalysisResult | null;
  report?: ShotReport | null;
  /** Present when the frame came from a camera burst (kept frame + alternates). */
  burst?: BurstInfo | null;
}

export interface SampleScene {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  specs: PhotoSpecs;
}

export const DEFAULT_ADJUSTMENTS: Adjustments = {
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  clarity: 0,
  warmth: 0,
  tint: 0,
  saturation: 0,
  vibrance: 0,
  fade: 0,
  grain: 0,
  halation: 0,
  lightLeak: 0,
  vignette: 0,
  softness: 0,
};

export function createDefaultHSL(): HSLMixer {
  return {
    red: { hue: 0, sat: 0, lum: 0 },
    orange: { hue: 0, sat: 0, lum: 0 },
    yellow: { hue: 0, sat: 0, lum: 0 },
    green: { hue: 0, sat: 0, lum: 0 },
    aqua: { hue: 0, sat: 0, lum: 0 },
    blue: { hue: 0, sat: 0, lum: 0 },
    purple: { hue: 0, sat: 0, lum: 0 },
    magenta: { hue: 0, sat: 0, lum: 0 },
  };
}

export const DEFAULT_DEVELOP: DevelopSettings = {
  engine: 'filmic',
  dehaze: 0,
  sharpen: 0,
  denoise: 0,
  shoulder: 55,
};

export function createDefaultDevelop(): DevelopSettings {
  return { ...DEFAULT_DEVELOP };
}

export function createDefaultEdit(crop?: NormalizedRect, frameNumber = 1): EditState {
  return {
    look: 'portra',
    lookIntensity: 85,
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    hsl: createDefaultHSL(),
    lightLeakStyle: 'amber',
    crop: crop ? { ...crop } : { x: 0, y: 0, w: 1, h: 1 },
    straighten: 0,
    border: 'specs',
    caption: '',
    showDateOnSpecs: true,
    frameNumber,
    develop: createDefaultDevelop(),
  };
}
