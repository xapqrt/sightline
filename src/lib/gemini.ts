import type {
  AspectRatioKey,
  FilmLookId,
  FrameCandidate,
  GeminiAnalysisResult,
  GeminiConfig,
} from '../types';
import { analyzeComposition } from './composition';

const CONFIG_STORAGE_KEY = 'sightline-gemini-config-v1';

export const GEMINI_MODELS = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Best Free)' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite (Fastest)' },
  { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
];

export const DEFAULT_GEMINI_CONFIG: GeminiConfig = {
  apiKey: '',
  model: 'gemini-2.5-flash',
  autoGradeOnCapture: true,
};

export function loadGeminiConfig(): GeminiConfig {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_GEMINI_CONFIG;
    const parsed = JSON.parse(raw) as Partial<GeminiConfig>;
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      model: typeof parsed.model === 'string' && parsed.model ? parsed.model : 'gemini-2.5-flash',
      autoGradeOnCapture: parsed.autoGradeOnCapture ?? true,
    };
  } catch {
    return DEFAULT_GEMINI_CONFIG;
  }
}

export function saveGeminiConfig(config: GeminiConfig): void {
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota issues
  }
}

const VALID_LOOKS: FilmLookId[] = [
  'natural',
  'portra',
  'gold',
  'cinestill',
  'trix',
  'velvia',
  'matte',
  'noir',
];

function normalizeLook(val: unknown): FilmLookId {
  if (typeof val === 'string' && (VALID_LOOKS as string[]).includes(val)) {
    return val as FilmLookId;
  }
  return 'portra';
}

/**
 * Downscales to a compact 512px JPEG (~25-45KB) to minimize Gemini free-tier
 * image tokens while keeping full semantic context for crop reranking.
 */
export function encodeSourceForGemini(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  maxEdge = 512
): string {
  const sw =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth || source.width
        : source.width;
  const sh =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight || source.height
        : source.height;

  const scale = Math.min(1, maxEdge / Math.max(sw || 1, sh || 1));
  const w = Math.max(128, Math.round((sw || 512) * scale));
  const h = Math.max(128, Math.round((sh || 384) * scale));

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(source, 0, 0, w, h);
  return (c.toDataURL('image/jpeg', 0.68).split(',')[1]) ?? '';
}

function formatCandidatesForPrompt(candidates: FrameCandidate[]): string {
  return candidates
    .slice(0, 6)
    .map((f, i) => {
      const ymin = Math.round(f.rect.y * 1000);
      const xmin = Math.round(f.rect.x * 1000);
      const ymax = Math.round((f.rect.y + f.rect.h) * 1000);
      const xmax = Math.round((f.rect.x + f.rect.w) * 1000);
      return `C${i} ${f.aspectLabel} ${f.recommendedFocalMm ?? 24}mm score=${f.score} bal=${f.visualBalance ?? 75} lead=${f.leadingLines ?? 60} [${ymin},${xmin},${ymax},${xmax}]`;
    })
    .join('\n');
}

function buildRerankPrompt(candidates: FrameCandidate[]): string {
  return `You are a master editorial photographer inside Sightline.
Local math already computed the top mathematically valid crops [ymin,xmin,ymax,xmax] (0..1000).
DO NOT invent coordinates or sliders — just pick the semantically strongest hero & alt crop by index, film look, title, caption, and a crisp 1-line director tip.

Candidates:
${formatCandidatesForPrompt(candidates)}

Return ONLY raw JSON (~50 tokens):
{"pick":0,"alt":1,"look":"portra|gold|cinestill|trix|velvia|matte|noir|natural","title":"2-4 word gallery title","caption":"3-6 word print caption","tip":"max 10 word framing reason","move":"e.g. Step left or Hold steady","angle":"e.g. Slightly lower or Eye level","ev":"e.g. -0.3 EV or 0.0 EV"}`;
}

export async function testGeminiConnection(config: GeminiConfig): Promise<{ ok: boolean; message: string }> {
  const key = config.apiKey.trim();
  if (!key) return { ok: false, message: 'Enter a Gemini API key first.' };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.model
  )}:generateContent?key=${encodeURIComponent(key)}`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: 'OK' }] }],
        generationConfig: { maxOutputTokens: 4 },
      }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const msg = (errBody as { error?: { message?: string } }).error?.message || `HTTP ${res.status}`;
      return { ok: false, message: msg };
    }
    return { ok: true, message: `Connected to ${config.model}` };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Network error reaching Gemini API',
    };
  }
}

/**
 * Ultra-light Gemini reranker:
 * 1. Local math generates & scores top-6 valid candidates (0 AI tokens)
 * 2. Sends 512px JPEG + compact candidate list to Gemini
 * 3. Gemini ONLY picks the winner, alt, film look, title, caption, and direction (~50 output tokens)
 */
export async function analyzeWithGemini(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  config: GeminiConfig,
  aspectFilter: AspectRatioKey = 'auto',
  precomputedCandidates?: FrameCandidate[]
): Promise<GeminiAnalysisResult> {
  const key = config.apiKey.trim();
  if (!key) throw new Error('Missing Gemini API key');

  const t0 = performance.now();
  const candidates =
    precomputedCandidates && precomputedCandidates.length > 0
      ? precomputedCandidates
      : analyzeComposition(source, aspectFilter, 6).frames;

  const base64Jpeg = encodeSourceForGemini(source, 512);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.model
  )}:generateContent?key=${encodeURIComponent(key)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: buildRerankPrompt(candidates) },
            { inline_data: { mime_type: 'image/jpeg', data: base64Jpeg } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.25,
        maxOutputTokens: 160,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg = (errBody as { error?: { message?: string } }).error?.message || `Gemini API HTTP ${res.status}`;
    throw new Error(msg);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };

  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  const pickIdx = Math.max(0, Math.min(candidates.length - 1, Number(parsed.pick ?? 0) || 0));
  const altIdxRaw = Number(parsed.alt ?? (pickIdx === 0 ? 1 : 0));
  const altIdx =
    candidates.length > 1
      ? Math.max(0, Math.min(candidates.length - 1, Number.isFinite(altIdxRaw) ? altIdxRaw : 0))
      : pickIdx;

  // Reorder candidates with Gemini's semantic winner first
  const winner: FrameCandidate = {
    ...candidates[pickIdx],
    label: 'AI Pick',
    tip: typeof parsed.tip === 'string' && parsed.tip.trim() ? parsed.tip.trim() : candidates[pickIdx].tip,
    source: 'gemini',
  };
  const ordered: FrameCandidate[] = [winner];
  if (altIdx !== pickIdx) {
    ordered.push({ ...candidates[altIdx], label: 'AI Alt', source: 'gemini' });
  }
  candidates.forEach((c, i) => {
    if (i !== pickIdx && i !== altIdx) ordered.push(c);
  });

  const bestFocal = winner.recommendedFocalMm ?? 24;
  const bestZoom = winner.recommendedZoom ?? 1;

  return {
    source: 'gemini',
    model: config.model,
    sceneTitle: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : 'Untitled Frame',
    subject: 'AI-ranked hero',
    lightingNote: typeof parsed.tip === 'string' ? parsed.tip : 'ETTR local metering active',
    direction: {
      move: typeof parsed.move === 'string' ? parsed.move : 'Hold steady',
      zoom: `${bestZoom}x (${bestFocal}mm)`,
      angle: typeof parsed.angle === 'string' ? parsed.angle : 'Eye level',
      exposure: typeof parsed.ev === 'string' ? parsed.ev : 'ETTR auto',
    },
    frames: ordered.slice(0, 6),
    recommendedLook: normalizeLook(parsed.look),
    recommendedIntensity: 84,
    // Sliders stay empty: local ETTR script (autoFix.ts) handles deterministic exposure/WB!
    recommendedAdjustments: {},
    suggestedCaption:
      typeof parsed.caption === 'string' && parsed.caption.trim()
        ? parsed.caption.trim()
        : typeof parsed.title === 'string'
          ? parsed.title.trim()
          : '',
    analysisMs: Math.round(performance.now() - t0),
  };
}
