import { useEffect, useRef, useState } from 'react';
import {
  Aperture,
  ArrowLeft,
  Check,
  Crop,
  Download,
  Eye,
  Film,
  Frame,
  Gauge,
  Lightbulb,
  Palette,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  Adjustments,
  BorderStyle,
  BurstAlternate,
  BurstInfo,
  DevelopSettings,
  EditState,
  GeminiConfig,
  HSLBandId,
  PhotoProject,
  ShotReport,
  ToneEngine,
} from '../types';
import { createDefaultDevelop, createDefaultHSL, DEFAULT_ADJUSTMENTS } from '../types';
import {
  BORDER_STYLES,
  FILM_LOOKS,
  HSL_BANDS,
  LIGHT_LEAK_STYLES,
  renderEditedPhoto,
  renderEditedPhotoAsync,
} from '../lib/looks';
import { runAutoDevelop } from '../lib/autoDevelop';
import { analyzeWithGemini } from '../lib/gemini';
import { loadImageElement, makeThumbnail } from '../lib/storage';

interface EditorViewProps {
  project: PhotoProject;
  geminiConfig: GeminiConfig;
  onOpenGeminiSettings: () => void;
  onBack: () => void;
  onSaveProject: (updated: PhotoProject) => void;
}

type EditorTab = 'frame' | 'develop' | 'looks' | 'adjust' | 'hsl' | 'border';
type ExportFormat = 'jpeg' | 'png';
type ExportMaxEdge = 2400 | 4096 | 0; // 0 = original full resolution

const DEVELOP_SLIDERS: { key: keyof Omit<DevelopSettings, 'engine'>; label: string; min: number; max: number }[] = [
  { key: 'dehaze', label: 'Dehaze', min: 0, max: 100 },
  { key: 'denoise', label: 'Denoise', min: 0, max: 100 },
  { key: 'sharpen', label: 'Sharpen', min: 0, max: 100 },
  { key: 'shoulder', label: 'Shoulder', min: 0, max: 100 },
];

const REPORT_AXES: { key: keyof ShotReport['scores']; label: string }[] = [
  { key: 'exposure', label: 'Exposure' },
  { key: 'dynamicRange', label: 'Dynamic range' },
  { key: 'whiteBalance', label: 'White balance' },
  { key: 'sharpness', label: 'Sharpness' },
  { key: 'noise', label: 'Noise' },
  { key: 'color', label: 'Colour' },
  { key: 'composition', label: 'Composition' },
];

function scoreColor(score: number): string {
  if (score >= 85) return 'var(--good)';
  if (score >= 70) return 'var(--accent)';
  if (score >= 55) return '#e88f4a';
  return 'var(--danger)';
}

const ADJUST_GROUPS: {
  title: string;
  items: { key: keyof Adjustments; label: string; min: number; max: number }[];
}[] = [
  {
    title: 'Light',
    items: [
      { key: 'exposure', label: 'Exposure', min: -100, max: 100 },
      { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
      { key: 'highlights', label: 'Highlights', min: -100, max: 100 },
      { key: 'shadows', label: 'Shadows', min: -100, max: 100 },
      { key: 'clarity', label: 'Clarity', min: -100, max: 100 },
    ],
  },
  {
    title: 'Color',
    items: [
      { key: 'warmth', label: 'Warmth', min: -100, max: 100 },
      { key: 'tint', label: 'Tint', min: -100, max: 100 },
      { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
      { key: 'vibrance', label: 'Vibrance', min: -100, max: 100 },
      { key: 'fade', label: 'Fade', min: 0, max: 100 },
    ],
  },
  {
    title: 'Film Effects',
    items: [
      { key: 'grain', label: 'Grain', min: 0, max: 100 },
      { key: 'halation', label: 'Halation', min: 0, max: 100 },
      { key: 'lightLeak', label: 'Light Leak', min: 0, max: 100 },
      { key: 'vignette', label: 'Vignette', min: 0, max: 100 },
      { key: 'softness', label: 'Softness', min: 0, max: 100 },
    ],
  },
];

export function EditorView({
  project,
  geminiConfig,
  onOpenGeminiSettings,
  onBack,
  onSaveProject,
}: EditorViewProps) {
  const [edit, setEdit] = useState<EditState>(() => ({
    ...project.edit,
    hsl: project.edit.hsl ?? createDefaultHSL(),
    lightLeakStyle: project.edit.lightLeakStyle ?? 'amber',
    // Projects saved before horizon straighten have no `straighten` — default to level.
    straighten: project.edit.straighten ?? 0,
    adjustments: { ...DEFAULT_ADJUSTMENTS, ...project.edit.adjustments },
    // Projects saved before Filmic v2 have no `develop` block — fill it in.
    develop: { ...createDefaultDevelop(), ...(project.edit.develop ?? {}) },
  }));
  const [report, setReport] = useState<ShotReport | null>(project.report ?? null);
  // Decisive-moment burst info (kept frame + alternates) for camera captures; null for samples/imports.
  const [burst, setBurst] = useState<BurstInfo | null>(project.burst ?? null);
  const [isSwapping, setIsSwapping] = useState(false);
  const [activeFrameId, setActiveFrameId] = useState<string | null>(project.activeFrameId);
  const [tab, setTab] = useState<EditorTab>('looks');
  const [selectedHslBand, setSelectedHslBand] = useState<HSLBandId>('orange');
  const [showOriginal, setShowOriginal] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isAiBusy, setIsAiBusy] = useState(false);
  const [isDeveloping, setIsDeveloping] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('jpeg');
  const [exportMaxEdge, setExportMaxEdge] = useState<ExportMaxEdge>(2400);
  const [exportToast, setExportToast] = useState<string | null>(null);
  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let mounted = true;
    loadImageElement(project.sourceDataUrl).then((img) => {
      if (mounted) setSourceImg(img);
    });
    return () => {
      mounted = false;
    };
  }, [project.sourceDataUrl]);

  useEffect(() => {
    if (!sourceImg || !canvasHostRef.current) return;
    const raf = window.requestAnimationFrame(() => {
      const rendered = renderEditedPhoto(sourceImg, edit, project.specs, {
        maxEdge: 900,
        bypassEdits: showOriginal,
        includeBorder: !showOriginal,
      });
      rendered.style.maxWidth = '100%';
      rendered.style.maxHeight = '100%';
      rendered.style.width = 'auto';
      rendered.style.height = 'auto';
      rendered.style.borderRadius = edit.border === 'plain' ? '10px' : '4px';
      rendered.style.boxShadow = '0 22px 54px rgba(0,0,0,0.72)';
      rendered.style.display = 'block';

      if (canvasHostRef.current) {
        canvasHostRef.current.innerHTML = '';
        canvasHostRef.current.appendChild(rendered);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [sourceImg, edit, project.specs, showOriginal]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      let thumb = project.thumbDataUrl;
      if (sourceImg) {
        const preview = renderEditedPhoto(sourceImg, edit, project.specs, {
          maxEdge: 380,
          includeBorder: true,
        });
        thumb = makeThumbnail(preview, 380);
      }
      onSaveProject({
        ...project,
        edit,
        activeFrameId,
        report,
        burst,
        thumbDataUrl: thumb,
      });
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit, activeFrameId, report, burst]);

  const toast = (msg: string) => {
    setExportToast(msg);
    window.setTimeout(() => setExportToast(null), 2200);
  };

  /**
   * Sightline Auto-Develop — 0 AI tokens.
   * Analyses the frame locally (exposure, WB, haze, noise, sharpness, colour, comp),
   * sets the filmic tone stack + sliders + look pick, and writes a Shot Report.
   */
  const handleAutoDevelop = () => {
    if (!sourceImg || isDeveloping) return;
    setIsDeveloping(true);
    try {
      const activeFrame = project.suggestedFrames.find((f) => f.id === activeFrameId) ?? null;
      const plan = runAutoDevelop(sourceImg, {
        suggestedFrames: project.suggestedFrames,
        activeFrameId: activeFrame?.id ?? activeFrameId,
        compositionScore: activeFrame?.score,
      });
      if (!plan) {
        toast('Could not analyse this image');
        return;
      }
      setEdit((prev) => ({
        ...prev,
        adjustments: { ...DEFAULT_ADJUSTMENTS, ...plan.adjustments },
        develop: { ...prev.develop, ...plan.develop },
        look: plan.look,
        lookIntensity: plan.lookIntensity,
      }));
      setReport(plan.report);
      toast(`Auto-Developed · ${plan.look.toUpperCase()} · ${plan.report.overall}/100 · 0 tokens`);
    } finally {
      setIsDeveloping(false);
    }
  };

  const updateDevelop = (key: keyof Omit<DevelopSettings, 'engine'>, value: number) => {
    setEdit((prev) => ({
      ...prev,
      develop: { ...prev.develop, [key]: value },
    }));
  };

  const resetDevelop = () => {
    setEdit((prev) => ({
      ...prev,
      develop: { ...prev.develop, dehaze: 0, denoise: 0, sharpen: 0, shoulder: 55 },
    }));
  };

  /** Active frame's suggested horizon straighten from the composition detector (tiltDeg = −detectedTilt). */
  const suggestedTilt =
    (project.suggestedFrames.find((f) => f.id === activeFrameId) ?? project.suggestedFrames[0])?.tiltDeg ?? 0;
  const suggestedTiltClamped = Math.max(-20, Math.min(20, suggestedTilt));

  const handleAutoLevel = () => {
    setEdit((prev) => ({ ...prev, straighten: suggestedTiltClamped }));
    toast(
      Math.abs(suggestedTiltClamped) > 0.05
        ? `Horizon leveled · ${suggestedTiltClamped > 0 ? '+' : ''}${suggestedTiltClamped.toFixed(1)}°`
        : 'Horizon is already level'
    );
  };

  /**
   * Swap a burst alternate in as the kept frame. The previously kept frame goes back
   * into the alternates tray, and Auto-Develop + the Shot Report re-run on the new frame
   * (still 0 tokens) so the darkroom matches the swap.
   */
  const handleSwapAlternate = async (alt: BurstAlternate) => {
    if (!burst || isSwapping || alt.frameIndex === burst.keptIndex) return;
    setIsSwapping(true);
    try {
      const img = await loadImageElement(alt.dataUrl);
      const prevKeptIndex = burst.keptIndex;
      const prevKept = burst.frames[prevKeptIndex];
      const nextAlternates = burst.alternates.filter((a) => a.frameIndex !== alt.frameIndex);
      // Put the previously kept frame back in the tray so the user can always swap back.
      if (prevKept && prevKept.veto === null) {
        nextAlternates.push({
          dataUrl: project.sourceDataUrl,
          frameIndex: prevKeptIndex,
          score: prevKept.score,
          sharpness: prevKept.sharpness,
          offsetMs: prevKept.offsetMs,
          veto: null,
          width: project.width,
          height: project.height,
        });
        nextAlternates.sort((a, b) => b.score - a.score);
      }
      const nextBurst: BurstInfo = {
        ...burst,
        keptIndex: alt.frameIndex,
        alternates: nextAlternates,
      };

      const activeFrame = project.suggestedFrames.find((f) => f.id === activeFrameId) ?? null;
      const plan = runAutoDevelop(img, {
        suggestedFrames: project.suggestedFrames,
        activeFrameId: activeFrame?.id ?? activeFrameId,
        compositionScore: activeFrame?.score,
      });
      let nextEdit = edit;
      if (plan) {
        nextEdit = {
          ...edit,
          adjustments: { ...DEFAULT_ADJUSTMENTS, ...plan.adjustments },
          develop: { ...edit.develop, ...plan.develop },
          look: plan.look,
          lookIntensity: plan.lookIntensity,
        };
      }
      const preview = renderEditedPhoto(img, nextEdit, project.specs, {
        maxEdge: 380,
        includeBorder: true,
      });
      const thumb = makeThumbnail(preview, 380);
      const nextReport = plan ? plan.report : report;

      setBurst(nextBurst);
      if (plan) {
        setEdit(nextEdit);
        setReport(plan.report);
      }
      onSaveProject({
        ...project,
        sourceDataUrl: alt.dataUrl,
        width: alt.width,
        height: alt.height,
        thumbDataUrl: thumb,
        edit: nextEdit,
        report: nextReport,
        burst: nextBurst,
      });
      toast(
        plan
          ? `Kept frame #${alt.frameIndex + 1} · Auto-Developed ${plan.look.toUpperCase()} · ${plan.report.overall}/100`
          : `Kept frame #${alt.frameIndex + 1}`
      );
    } catch {
      toast('Could not swap that alternate');
    } finally {
      setIsSwapping(false);
    }
  };

  /** Semantic AI Pick via Gemini Free API (picks look, caption, crop) */
  const handleAiPick = async () => {
    if (!sourceImg || isAiBusy) return;
    if (!geminiConfig.apiKey.trim()) {
      onOpenGeminiSettings();
      return;
    }
    setIsAiBusy(true);
    try {
      const result = await analyzeWithGemini(sourceImg, geminiConfig, 'auto');
      const hero = result.frames[0];
      setEdit((prev) => ({
        ...prev,
        look: result.recommendedLook,
        lookIntensity: result.recommendedIntensity,
        caption: result.suggestedCaption || prev.caption,
        crop: hero ? { ...hero.rect } : prev.crop,
        adjustments: { ...prev.adjustments, ...result.recommendedAdjustments },
      }));
      if (hero) setActiveFrameId(hero.id);
      toast(`AI Picked ${result.recommendedLook.toUpperCase()} · "${result.sceneTitle}"`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'AI pick failed');
    } finally {
      setIsAiBusy(false);
    }
  };

  const handleExport = async (preferShare: boolean) => {
    if (!sourceImg || isExporting) return;
    setIsExporting(true);
    try {
      const full = await renderEditedPhotoAsync(sourceImg, edit, project.specs, {
        maxEdge: exportMaxEdge === 0 ? Number.POSITIVE_INFINITY : exportMaxEdge,
        includeBorder: true,
      });
      const mime = exportFormat === 'png' ? 'image/png' : 'image/jpeg';
      const ext = exportFormat === 'png' ? 'png' : 'jpg';
      const blob = await new Promise<Blob | null>((resolve) =>
        exportFormat === 'png'
          ? full.toBlob((b) => resolve(b), mime)
          : full.toBlob((b) => resolve(b), mime, 0.94)
      );
      if (!blob) throw new Error('Export failed');

      const safeName = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'sightline';
      const fileName = `${safeName}-${edit.look}-${edit.border}.${ext}`;

      // Only use the OS share sheet on touch devices — on desktop it can sit open
      // invisibly behind the window and stall the export. Desktop always downloads.
      const isTouch =
        typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      if (preferShare && isTouch && navigator.share && navigator.canShare) {
        const file = new File([blob], fileName, { type: mime });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: project.name });
          toast('Ready to save to Photos');
          setIsExporting(false);
          return;
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast(exportFormat === 'png' ? 'Saved lossless PNG' : 'Saved high-res print');
    } catch {
      toast('Export cancelled');
    } finally {
      setIsExporting(false);
    }
  };

  const updateAdj = (key: keyof Adjustments, value: number) => {
    setEdit((prev) => ({
      ...prev,
      adjustments: { ...prev.adjustments, [key]: value },
    }));
  };

  const updateHsl = (band: HSLBandId, key: 'hue' | 'sat' | 'lum', value: number) => {
    setEdit((prev) => ({
      ...prev,
      hsl: {
        ...prev.hsl,
        [band]: { ...prev.hsl[band], [key]: value },
      },
    }));
  };

  const curHsl = edit.hsl[selectedHslBand] ?? { hue: 0, sat: 0, lum: 0 };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg)' }}>
      {/* Top Darkroom Header */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: 'calc(env(safe-area-inset-top) + 10px) 12px 10px',
          borderBottom: '1px solid var(--border)',
          background: 'rgba(10,10,11,0.95)',
        }}
      >
        <button
          onClick={onBack}
          style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 600, color: 'var(--text)', padding: '5px 6px' }}
        >
          <ArrowLeft size={16} />
          Back
        </button>

        <div style={{ textAlign: 'center', minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Darkroom
          </div>
          <div className="mono" style={{ fontSize: 9, color: 'var(--text-muted)' }}>
            {project.specs.focalLength} · {project.specs.aperture} · {project.specs.shutter}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            onPointerDown={() => setShowOriginal(true)}
            onPointerUp={() => setShowOriginal(false)}
            onPointerLeave={() => setShowOriginal(false)}
            onPointerCancel={() => setShowOriginal(false)}
            title="Hold to compare original"
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              display: 'grid',
              placeItems: 'center',
              background: showOriginal ? 'var(--accent-soft)' : 'var(--surface)',
              border: '1px solid var(--border)',
              color: showOriginal ? 'var(--accent)' : 'var(--text-muted)',
            }}
          >
            <Eye size={15} />
          </button>

          <button
            onClick={() => handleExport(typeof navigator !== 'undefined' && 'share' in navigator)}
            disabled={isExporting}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              padding: '6px 11px',
              borderRadius: 8,
              background: 'var(--accent)',
              color: '#080809',
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {typeof navigator !== 'undefined' && 'share' in navigator ? <Share2 size={13} /> : <Download size={13} />}
            Save
          </button>
        </div>
      </header>

      {/* Quick Action Bar: Script Auto-Fix vs Gemini AI Pick */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          padding: '7px 14px',
          borderBottom: '1px solid var(--border)',
          background: '#0c0c0e',
        }}
      >
        <button
          onClick={handleAutoDevelop}
          disabled={isDeveloping}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            padding: '6px 10px',
            borderRadius: 8,
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-strong)',
            fontSize: 11,
            fontWeight: 600,
          }}
        >
          <Wand2 size={13} color="var(--text)" />
          {isDeveloping ? 'Developing…' : 'Auto-Develop'}{' '}
          <span className="mono" style={{ fontSize: 9, color: 'var(--text-muted)' }}>0 TOKENS</span>
        </button>

        <button
          onClick={() => void handleAiPick()}
          disabled={isAiBusy}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            padding: '6px 10px',
            borderRadius: 8,
            background: 'var(--accent-soft)',
            border: '1px solid rgba(240,168,48,0.45)',
            fontSize: 11,
            fontWeight: 700,
            color: 'var(--accent)',
          }}
        >
          <Sparkles size={13} />
          {isAiBusy ? 'Picking…' : 'AI Pick Look'}
        </button>
      </div>

      {/* Canvas Stage */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '12px 16px',
          position: 'relative',
          background: 'radial-gradient(circle at 50% 45%, #17171a 0%, #080809 75%)',
        }}
      >
        <div
          ref={canvasHostRef}
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        />

        {showOriginal && (
          <div
            className="mono"
            style={{
              position: 'absolute',
              top: 16,
              left: '50%',
              transform: 'translateX(-50%)',
              padding: '3px 10px',
              borderRadius: 999,
              background: 'rgba(8,8,9,0.82)',
              border: '1px solid var(--border-strong)',
              fontSize: 10,
              color: 'var(--text)',
            }}
          >
            ORIGINAL
          </div>
        )}

        {exportToast && (
          <div
            className="mono"
            style={{
              position: 'absolute',
              bottom: 16,
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 14px',
              borderRadius: 999,
              background: 'rgba(18,18,20,0.95)',
              border: '1px solid rgba(240,168,48,0.55)',
              fontSize: 11,
              color: 'var(--accent)',
              boxShadow: '0 10px 30px rgba(0,0,0,0.6)',
              whiteSpace: 'nowrap',
            }}
          >
            <Check size={13} />
            {exportToast}
          </div>
        )}
      </div>

      {/* Tool Panel */}
      <div
        style={{
          background: 'var(--surface)',
          borderTop: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '42%',
        }}
      >
        <div style={{ flex: 1, overflowY: 'auto', padding: '12px 14px 8px' }}>
          {/* FRAME TAB */}
          {tab === 'frame' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {/* DECISIVE MOMENT — burst keeper + alternates (live camera captures only) */}
              {burst && (
                <div
                  data-testid="burst-panel"
                  style={{
                    padding: '10px 11px',
                    borderRadius: 10,
                    background: 'var(--surface-elevated)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span
                      className="mono"
                      data-testid="burst-title"
                      style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', color: 'var(--accent)' }}
                    >
                      DECISIVE MOMENT · KEPT #{burst.keptIndex + 1} OF {burst.count}
                    </span>
                    <span className="mono" style={{ fontSize: 9, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                      {burst.trigger === 'auto' ? 'AUTO-SHOOT' : 'MANUAL BURST'}
                      {burst.readiness != null ? ` · READY ${burst.readiness}` : ''}
                    </span>
                  </div>

                  {/* Score strip: one pill per burst frame */}
                  <div style={{ display: 'flex', gap: 4, marginTop: 8 }}>
                    {burst.frames.map((f, i) => {
                      const kept = i === burst.keptIndex;
                      return (
                        <div
                          key={i}
                          title={`Frame #${i + 1} · ${f.score}/100 · sharp ${f.sharpness.toFixed(3)} · clip ${(f.clipFrac * 100).toFixed(1)}% · +${f.offsetMs}ms${f.veto ? ` · veto: ${f.veto}` : ''}`}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            padding: '5px 0',
                            borderRadius: 6,
                            textAlign: 'center',
                            background: kept ? 'var(--accent-soft)' : 'var(--bg)',
                            border: `1px solid ${kept ? 'var(--accent)' : f.veto ? 'rgba(248,113,113,0.4)' : 'var(--border)'}`,
                            opacity: f.veto && !kept ? 0.55 : 1,
                          }}
                        >
                          <div
                            className="mono"
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              color: kept ? 'var(--accent)' : f.veto ? 'var(--danger)' : 'var(--text)',
                            }}
                          >
                            {f.score}
                          </div>
                          <div className="mono" style={{ fontSize: 8, color: 'var(--text-dim)', marginTop: 1, whiteSpace: 'nowrap' }}>
                            #{i + 1}
                            {f.veto ? (f.veto === 'blur' ? ' BLUR' : ' CLIP') : ''}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="mono" style={{ fontSize: 9, color: 'var(--text-dim)', marginTop: 6, lineHeight: 1.45 }}>
                    SCORED LOCALLY · 0 TOKENS · SHARPNESS + EXPOSURE + PRESS BIAS · BLUR / CLIP VETO
                  </div>

                  {burst.alternates.length > 0 ? (
                    <div style={{ marginTop: 10 }}>
                      <div
                        className="mono"
                        style={{ fontSize: 9, color: 'var(--text-muted)', letterSpacing: '0.08em', marginBottom: 5 }}
                      >
                        ALTERNATES · TAP TO SWAP IN
                      </div>
                      <div className="hide-scrollbar" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
                        {burst.alternates.map((alt) => (
                          <button
                            key={alt.frameIndex}
                            onClick={() => void handleSwapAlternate(alt)}
                            disabled={isSwapping}
                            data-alt-index={alt.frameIndex}
                            title={`Frame #${alt.frameIndex + 1} · ${alt.score}/100 · +${alt.offsetMs}ms — tap to swap in`}
                            style={{
                              flex: '0 0 auto',
                              width: 84,
                              borderRadius: 8,
                              overflow: 'hidden',
                              padding: 0,
                              border: '1px solid var(--border-strong)',
                              background: 'var(--bg)',
                              opacity: isSwapping ? 0.6 : 1,
                              textAlign: 'left',
                            }}
                          >
                            <img
                              src={alt.dataUrl}
                              alt={`Alternate frame ${alt.frameIndex + 1}`}
                              style={{ width: '100%', height: 56, objectFit: 'cover', display: 'block' }}
                            />
                            <div
                              className="mono"
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                padding: '3px 6px',
                                fontSize: 9,
                                color: 'var(--text-muted)',
                              }}
                            >
                              <span>#{alt.frameIndex + 1}</span>
                              <span style={{ color: scoreColor(alt.score), fontWeight: 700 }}>{alt.score}</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div style={{ marginTop: 8, fontSize: 10.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                      No clean runner-ups — every other frame was vetoed for blur or clipping.
                    </div>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Auto-Frame Suggestions
                </span>
                <button
                  onClick={() => {
                    setActiveFrameId(null);
                    setEdit((prev) => ({ ...prev, crop: { x: 0, y: 0, w: 1, h: 1 } }));
                  }}
                  style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--accent)' }}
                >
                  <RotateCcw size={12} /> Full Frame
                </button>
              </div>

              <div className="hide-scrollbar" style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                {project.suggestedFrames.map((f) => {
                  const active = activeFrameId === f.id;
                  return (
                    <button
                      key={f.id}
                      onClick={() => {
                        setActiveFrameId(f.id);
                        setEdit((prev) => ({
                          ...prev,
                          crop: { ...f.rect },
                          straighten: Math.max(-20, Math.min(20, f.tiltDeg ?? 0)),
                        }));
                      }}
                      style={{
                        flex: '0 0 auto',
                        minWidth: 118,
                        padding: '10px 11px',
                        borderRadius: 10,
                        textAlign: 'left',
                        background: active ? 'var(--accent-soft)' : 'var(--surface-elevated)',
                        border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: active ? 'var(--accent)' : 'var(--text)' }}>
                          {f.label}
                        </span>
                        <span className="mono" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text)' }}>
                          {f.score}
                        </span>
                      </div>
                      <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>
                        {f.aspectLabel} · {f.source === 'gemini' ? 'AI' : 'CV'}
                      </div>
                    </button>
                  );
                })}
              </div>
              <p style={{ margin: 0, fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                {project.suggestedFrames.find((f) => f.id === activeFrameId)?.tip ??
                  'Full sensor crop active. Pick a trained CV or AI frame above.'}
              </p>

              {/* HORIZON STRAIGHTEN — applied for real in the renderer (rotate + corner-safe zoom) */}
              <div
                data-testid="straighten-panel"
                style={{
                  padding: '9px 11px',
                  borderRadius: 10,
                  background: 'var(--surface-elevated)',
                  border: '1px solid var(--border)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span
                    className="mono"
                    style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', color: 'var(--text-muted)' }}
                  >
                    STRAIGHTEN
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button
                      onClick={handleAutoLevel}
                      data-testid="auto-level"
                      title="Apply the horizon tilt suggested by the composition detector"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        fontSize: 10.5,
                        fontWeight: 600,
                        color: Math.abs(suggestedTiltClamped) > 0.05 ? 'var(--accent)' : 'var(--text-muted)',
                      }}
                    >
                      <Wand2 size={11} />
                      Auto level
                      {Math.abs(suggestedTiltClamped) > 0.05
                        ? ` (${suggestedTiltClamped > 0 ? '+' : ''}${suggestedTiltClamped.toFixed(1)}°)`
                        : ''}
                    </button>
                    {Math.abs(edit.straighten) > 0.01 && (
                      <button
                        onClick={() => setEdit((prev) => ({ ...prev, straighten: 0 }))}
                        data-testid="reset-straighten"
                        style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10.5, color: 'var(--text-muted)' }}
                      >
                        <RotateCcw size={11} /> Reset
                      </button>
                    )}
                    <span
                      className="mono"
                      data-testid="straighten-value"
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        width: 48,
                        textAlign: 'right',
                        color: Math.abs(edit.straighten) > 0.05 ? 'var(--accent)' : 'var(--text-muted)',
                      }}
                    >
                      {edit.straighten > 0.0001 ? '+' : ''}
                      {(Math.abs(edit.straighten) < 0.05 ? 0 : edit.straighten).toFixed(1)}°
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
                  <span className="mono" style={{ fontSize: 9, color: 'var(--text-dim)' }}>
                    −20°
                  </span>
                  <input
                    type="range"
                    className="studio-slider"
                    aria-label="Straighten horizon"
                    min={-20}
                    max={20}
                    step={0.1}
                    value={edit.straighten}
                    onChange={(e) => setEdit((prev) => ({ ...prev, straighten: Number(e.target.value) }))}
                  />
                  <span className="mono" style={{ fontSize: 9, color: 'var(--text-dim)' }}>
                    +20°
                  </span>
                </div>
                <div className="mono" style={{ fontSize: 9, color: 'var(--text-dim)', marginTop: 5, lineHeight: 1.45 }}>
                  ROTATES THE CROP AND ZOOMS JUST ENOUGH TO HIDE THE CORNERS · POSITIVE = CLOCKWISE
                </div>
              </div>
            </div>
          )}

          {/* DEVELOP TAB — Sightline Filmic v2 + Shot Report + Export */}
          {tab === 'develop' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Engine toggle + reset */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div
                  style={{
                    display: 'flex',
                    gap: 2,
                    padding: 2,
                    borderRadius: 8,
                    background: 'var(--bg)',
                    border: '1px solid var(--border)',
                  }}
                >
                  {(['filmic', 'classic'] as ToneEngine[]).map((eng) => {
                    const active = edit.develop.engine === eng;
                    return (
                      <button
                        key={eng}
                        onClick={() => setEdit((prev) => ({ ...prev, develop: { ...prev.develop, engine: eng } }))}
                        style={{
                          padding: '4px 10px',
                          borderRadius: 6,
                          fontSize: 10.5,
                          fontWeight: 700,
                          background: active ? 'var(--accent-soft)' : 'transparent',
                          border: `1px solid ${active ? 'rgba(240,168,48,0.45)' : 'transparent'}`,
                          color: active ? 'var(--accent)' : 'var(--text-muted)',
                        }}
                      >
                        {eng === 'filmic' ? 'Filmic v2' : 'Classic'}
                      </button>
                    );
                  })}
                </div>
                <span className="mono" style={{ flex: 1, fontSize: 9, color: 'var(--text-dim)', letterSpacing: '0.06em' }}>
                  {edit.develop.engine === 'filmic' ? 'SCENE-LINEAR · OKLCH · SOFT SHOULDER' : 'LEGACY GAMMA PIPELINE'}
                </span>
                <button
                  onClick={resetDevelop}
                  style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--accent)' }}
                >
                  <RotateCcw size={12} /> Reset
                </button>
              </div>

              {/* Develop sliders */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="mono" style={{ fontSize: 10, color: 'var(--text-dim)', letterSpacing: '0.1em' }}>
                  LAB — FILMIC PIPELINE
                </div>
                {DEVELOP_SLIDERS.map((item) => {
                  const val = edit.develop[item.key];
                  const isDefault = item.key === 'shoulder' ? val === 55 : val === 0;
                  return (
                    <div key={item.key} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', width: 70 }}>{item.label}</span>
                      <input
                        type="range"
                        className="studio-slider"
                        min={item.min}
                        max={item.max}
                        value={val}
                        disabled={edit.develop.engine === 'classic' && item.key !== 'shoulder'}
                        onChange={(e) => updateDevelop(item.key, Number(e.target.value))}
                      />
                      <span
                        className="mono"
                        style={{
                          fontSize: 11,
                          width: 34,
                          textAlign: 'right',
                          color: !isDefault ? 'var(--accent)' : 'var(--text-muted)',
                        }}
                      >
                        {val}
                      </span>
                    </div>
                  );
                })}
                <div className="mono" style={{ fontSize: 9, color: 'var(--text-dim)', marginTop: -2 }}>
                  {edit.develop.engine === 'classic'
                    ? 'Dehaze · denoise · output sharpen run on Filmic v2.'
                    : 'Dehaze = dark-channel prior · Denoise = edge-preserving linear light · Sharpen = 1 px luminance unsharp · Shoulder = highlight roll-off'}
                </div>
              </div>

              {/* Film texture quick sliders */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="mono" style={{ fontSize: 10, color: 'var(--text-dim)', letterSpacing: '0.1em' }}>
                  FILM TEXTURE
                </div>
                {(
                  [
                    { key: 'grain', label: 'Grain' },
                    { key: 'halation', label: 'Halation' },
                  ] as const
                ).map((item) => (
                  <div key={item.key} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', width: 70 }}>{item.label}</span>
                    <input
                      type="range"
                      className="studio-slider"
                      min={0}
                      max={100}
                      value={edit.adjustments[item.key]}
                      onChange={(e) => updateAdj(item.key, Number(e.target.value))}
                    />
                    <span
                      className="mono"
                      style={{
                        fontSize: 11,
                        width: 34,
                        textAlign: 'right',
                        color: edit.adjustments[item.key] !== 0 ? 'var(--accent)' : 'var(--text-muted)',
                      }}
                    >
                      {edit.adjustments[item.key]}
                    </span>
                  </div>
                ))}
              </div>

              {/* Shot Report */}
              {report ? (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    padding: 12,
                    borderRadius: 10,
                    background: 'var(--bg)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
                    <div
                      style={{
                        width: 46,
                        height: 46,
                        borderRadius: '50%',
                        border: `3px solid ${scoreColor(report.overall)}`,
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                        background: 'var(--surface)',
                      }}
                    >
                      <span className="mono" style={{ fontSize: 16, fontWeight: 800, color: scoreColor(report.overall) }}>
                        {report.overall}
                      </span>
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="mono" style={{ fontSize: 9, color: 'var(--text-dim)', letterSpacing: '0.1em' }}>
                        SHOT REPORT · {report.metrics.width}×{report.metrics.height}
                      </div>
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text)', lineHeight: 1.3, marginTop: 2 }}>
                        {report.headline}
                      </div>
                    </div>
                    <button
                      onClick={handleAutoDevelop}
                      disabled={isDeveloping}
                      title="Re-run Auto-Develop (0 tokens)"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '5px 8px',
                        borderRadius: 8,
                        background: 'var(--surface-elevated)',
                        border: '1px solid var(--border-strong)',
                        fontSize: 10,
                        fontWeight: 600,
                        color: 'var(--text)',
                        flexShrink: 0,
                      }}
                    >
                      <Wand2 size={11} />
                      {isDeveloping ? '…' : 'Re-run'}
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 14px' }}>
                    {REPORT_AXES.filter((a) => a.key !== 'composition' || report.scores.composition > 0).map((a) => {
                      const val = report.scores[a.key];
                      return (
                        <div key={a.key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 10.5, color: 'var(--text-muted)', width: 84, whiteSpace: 'nowrap' }}>
                            {a.label}
                          </span>
                          <div
                            style={{
                              flex: 1,
                              height: 4,
                              borderRadius: 999,
                              background: 'var(--surface-elevated)',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${Math.max(2, Math.min(100, val))}%`,
                                height: '100%',
                                borderRadius: 999,
                                background: scoreColor(val),
                              }}
                            />
                          </div>
                          <span
                            className="mono"
                            style={{ fontSize: 10, width: 20, textAlign: 'right', color: 'var(--text-muted)' }}
                          >
                            {val}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      gap: 8,
                      alignItems: 'flex-start',
                      padding: '9px 10px',
                      borderRadius: 8,
                      background: 'var(--surface)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <Lightbulb size={14} color="var(--accent)" style={{ flexShrink: 0, marginTop: 1 }} />
                    <div>
                      <div
                        className="mono"
                        style={{ fontSize: 9, color: 'var(--accent)', letterSpacing: '0.08em', marginBottom: 2 }}
                      >
                        BIGGEST FIX
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text)', lineHeight: 1.45 }}>{report.biggestFix}</div>
                    </div>
                  </div>

                  {report.strengths.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {report.strengths.map((s, i) => (
                        <div
                          key={i}
                          style={{
                            display: 'flex',
                            gap: 6,
                            alignItems: 'flex-start',
                            fontSize: 11,
                            color: 'var(--text-muted)',
                            lineHeight: 1.4,
                          }}
                        >
                          <Check size={12} color="var(--good)" style={{ flexShrink: 0, marginTop: 1 }} />
                          <span>{s}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                    <Gauge size={14} color="var(--text-muted)" style={{ flexShrink: 0, marginTop: 1 }} />
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                      <span className="mono" style={{ fontSize: 9, color: 'var(--text-dim)', letterSpacing: '0.08em' }}>
                        NEXT-SHOT DRILL ·{' '}
                      </span>
                      {report.drill}
                    </div>
                  </div>

                  <div
                    className="mono"
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '4px 12px',
                      fontSize: 9.5,
                      color: 'var(--text-dim)',
                      paddingTop: 8,
                      borderTop: '1px solid var(--border)',
                    }}
                  >
                    <span>LUMA {(report.metrics.medianLuma * 100).toFixed(0)}%</span>
                    <span>P99 {(report.metrics.p99Luma * 100).toFixed(0)}%</span>
                    <span>CLIP {report.metrics.highlightClipPct.toFixed(1)}%</span>
                    <span>CRUSH {report.metrics.shadowCrushPct.toFixed(1)}%</span>
                    <span>HAZE {(report.metrics.haze * 100).toFixed(0)}%</span>
                    <span>NOISE σ {(report.metrics.noiseSigma * 100).toFixed(1)}%</span>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: 12,
                    borderRadius: 10,
                    background: 'var(--bg)',
                    border: '1px dashed var(--border-strong)',
                  }}
                >
                  <Gauge size={18} color="var(--text-dim)" />
                  <div style={{ flex: 1, fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                    No Shot Report yet. Run Auto-Develop to score exposure, dynamic range, white balance,
                    sharpness, noise and colour — and get one concrete fix for next time.
                  </div>
                  <button
                    onClick={handleAutoDevelop}
                    disabled={isDeveloping}
                    style={{
                      padding: '6px 10px',
                      borderRadius: 8,
                      background: 'var(--accent)',
                      color: '#080809',
                      fontSize: 11,
                      fontWeight: 700,
                      flexShrink: 0,
                    }}
                  >
                    {isDeveloping ? 'Working…' : 'Run'}
                  </button>
                </div>
              )}

              {/* Export options */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="mono" style={{ fontSize: 10, color: 'var(--text-dim)', letterSpacing: '0.1em' }}>
                  EXPORT QUALITY
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <div
                    style={{
                      flex: 1,
                      display: 'flex',
                      gap: 2,
                      padding: 2,
                      borderRadius: 8,
                      background: 'var(--bg)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    {(
                      [
                        { id: 'jpeg' as ExportFormat, label: 'JPEG' },
                        { id: 'png' as ExportFormat, label: 'PNG' },
                      ]
                    ).map((f) => {
                      const active = exportFormat === f.id;
                      return (
                        <button
                          key={f.id}
                          onClick={() => setExportFormat(f.id)}
                          style={{
                            flex: 1,
                            padding: '5px 0',
                            borderRadius: 6,
                            fontSize: 10.5,
                            fontWeight: 700,
                            background: active ? 'var(--accent-soft)' : 'transparent',
                            border: `1px solid ${active ? 'rgba(240,168,48,0.45)' : 'transparent'}`,
                            color: active ? 'var(--accent)' : 'var(--text-muted)',
                          }}
                        >
                          {f.label}
                        </button>
                      );
                    })}
                  </div>
                  <div
                    style={{
                      flex: 1.5,
                      display: 'flex',
                      gap: 2,
                      padding: 2,
                      borderRadius: 8,
                      background: 'var(--bg)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    {(
                      [
                        { v: 2400 as ExportMaxEdge, label: '2400' },
                        { v: 4096 as ExportMaxEdge, label: '4096' },
                        { v: 0 as ExportMaxEdge, label: 'Full' },
                      ]
                    ).map((o) => {
                      const active = exportMaxEdge === o.v;
                      return (
                        <button
                          key={o.v}
                          onClick={() => setExportMaxEdge(o.v)}
                          style={{
                            flex: 1,
                            padding: '5px 0',
                            borderRadius: 6,
                            fontSize: 10.5,
                            fontWeight: 700,
                            background: active ? 'var(--accent-soft)' : 'transparent',
                            border: `1px solid ${active ? 'rgba(240,168,48,0.45)' : 'transparent'}`,
                            color: active ? 'var(--accent)' : 'var(--text-muted)',
                          }}
                        >
                          {o.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="mono" style={{ fontSize: 9, color: 'var(--text-dim)' }}>
                  {exportFormat === 'jpeg'
                    ? 'JPEG · quality 94 · full filmic render + border'
                    : 'PNG · lossless · full filmic render + border'}
                </div>
              </div>
            </div>
          )}

          {/* LOOKS TAB */}
          {tab === 'looks' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="hide-scrollbar" style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
                {FILM_LOOKS.map((look) => {
                  const active = edit.look === look.id;
                  return (
                    <button
                      key={look.id}
                      onClick={() => setEdit((prev) => ({ ...prev, look: look.id }))}
                      style={{
                        flex: '0 0 auto',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 5,
                        width: 66,
                      }}
                    >
                      <div
                        style={{
                          width: 56,
                          height: 44,
                          borderRadius: 9,
                          background: look.swatch,
                          border: `2px solid ${active ? 'var(--accent)' : 'rgba(255,255,255,0.1)'}`,
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
                        <span className="mono" style={{ fontSize: 9, fontWeight: 700, color: '#fff', textShadow: '0 1px 4px rgba(0,0,0,0.8)' }}>
                          {look.tag}
                        </span>
                      </div>
                      <span style={{ fontSize: 10, fontWeight: active ? 700 : 500, color: active ? 'var(--accent)' : 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                        {look.name}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', width: 64 }}>
                  INTENSITY
                </span>
                <input
                  type="range"
                  className="studio-slider"
                  min={0}
                  max={100}
                  value={edit.lookIntensity}
                  onChange={(e) => setEdit((prev) => ({ ...prev, lookIntensity: Number(e.target.value) }))}
                />
                <span className="mono" style={{ fontSize: 11, width: 32, textAlign: 'right' }}>
                  {edit.lookIntensity}
                </span>
              </div>
            </div>
          )}

          {/* ADJUST TAB */}
          {tab === 'adjust' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  {LIGHT_LEAK_STYLES.map((ll) => {
                    const active = edit.lightLeakStyle === ll.id;
                    return (
                      <button
                        key={ll.id}
                        onClick={() =>
                          setEdit((prev) => ({
                            ...prev,
                            lightLeakStyle: ll.id,
                            adjustments: {
                              ...prev.adjustments,
                              lightLeak: prev.adjustments.lightLeak === 0 ? 30 : prev.adjustments.lightLeak,
                            },
                          }))
                        }
                        title={`Light leak: ${ll.label}`}
                        style={{
                          width: 24,
                          height: 18,
                          borderRadius: 4,
                          background: ll.swatch,
                          border: `1.5px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                        }}
                      />
                    );
                  })}
                </div>
                <button
                  onClick={() => setEdit((prev) => ({ ...prev, adjustments: { ...DEFAULT_ADJUSTMENTS } }))}
                  style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--accent)' }}
                >
                  <RotateCcw size={12} /> Reset
                </button>
              </div>
              {ADJUST_GROUPS.map((group) => (
                <div key={group.title} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--text-dim)', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                    {group.title}
                  </div>
                  {group.items.map((item) => (
                    <div key={item.key} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', width: 70 }}>{item.label}</span>
                      <input
                        type="range"
                        className="studio-slider"
                        min={item.min}
                        max={item.max}
                        value={edit.adjustments[item.key]}
                        onChange={(e) => updateAdj(item.key, Number(e.target.value))}
                      />
                      <span
                        className="mono"
                        style={{
                          fontSize: 11,
                          width: 34,
                          textAlign: 'right',
                          color: edit.adjustments[item.key] !== 0 ? 'var(--accent)' : 'var(--text-muted)',
                        }}
                      >
                        {edit.adjustments[item.key] > 0 ? `+${edit.adjustments[item.key]}` : edit.adjustments[item.key]}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {/* HSL COLOR MIXER TAB */}
          {tab === 'hsl' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
                  {HSL_BANDS.map((band) => {
                    const active = selectedHslBand === band.id;
                    const changed =
                      edit.hsl[band.id].hue !== 0 ||
                      edit.hsl[band.id].sat !== 0 ||
                      edit.hsl[band.id].lum !== 0;
                    return (
                      <button
                        key={band.id}
                        onClick={() => setSelectedHslBand(band.id)}
                        title={band.label}
                        style={{
                          width: active ? 26 : 20,
                          height: active ? 26 : 20,
                          borderRadius: '50%',
                          background: band.color,
                          border: active ? '2.5px solid #fff' : changed ? '2px solid var(--accent)' : '1px solid rgba(255,255,255,0.2)',
                          transition: 'all 120ms ease',
                        }}
                      />
                    );
                  })}
                </div>
                <button
                  onClick={() => setEdit((prev) => ({ ...prev, hsl: createDefaultHSL() }))}
                  style={{ fontSize: 11, color: 'var(--accent)' }}
                >
                  Reset
                </button>
              </div>

              {(
                [
                  { key: 'hue', label: 'Hue' },
                  { key: 'sat', label: 'Saturation' },
                  { key: 'lum', label: 'Luminance' },
                ] as const
              ).map((ch) => (
                <div key={ch.key} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', width: 70 }}>{ch.label}</span>
                  <input
                    type="range"
                    className="studio-slider"
                    min={-100}
                    max={100}
                    value={curHsl[ch.key]}
                    onChange={(e) => updateHsl(selectedHslBand, ch.key, Number(e.target.value))}
                  />
                  <span
                    className="mono"
                    style={{
                      fontSize: 11,
                      width: 34,
                      textAlign: 'right',
                      color: curHsl[ch.key] !== 0 ? 'var(--accent)' : 'var(--text-muted)',
                    }}
                  >
                    {curHsl[ch.key] > 0 ? `+${curHsl[ch.key]}` : curHsl[ch.key]}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* BORDER TAB */}
          {tab === 'border' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 7 }}>
                {BORDER_STYLES.map((b) => {
                  const active = edit.border === b.id;
                  return (
                    <button
                      key={b.id}
                      onClick={() => setEdit((prev) => ({ ...prev, border: b.id as BorderStyle }))}
                      style={{
                        padding: '8px 8px',
                        borderRadius: 9,
                        textAlign: 'left',
                        background: active ? 'var(--accent-soft)' : 'var(--surface-elevated)',
                        border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                      }}
                    >
                      <div style={{ fontSize: 12, fontWeight: 600, color: active ? 'var(--accent)' : 'var(--text)' }}>
                        {b.label}
                      </div>
                      <div style={{ fontSize: 9, color: 'var(--text-muted)', marginTop: 1 }}>{b.desc}</div>
                    </button>
                  );
                })}
              </div>

              {edit.border === 'specs' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <input
                    type="text"
                    placeholder={`Caption (defaults to ${project.specs.camera})`}
                    value={edit.caption}
                    onChange={(e) => setEdit((prev) => ({ ...prev, caption: e.target.value }))}
                    style={{
                      width: '100%',
                      padding: '8px 11px',
                      borderRadius: 8,
                      background: 'var(--bg)',
                      border: '1px solid var(--border-strong)',
                      fontSize: 12,
                      color: 'var(--text)',
                      outline: 'none',
                    }}
                  />
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--text-muted)', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={edit.showDateOnSpecs}
                      onChange={(e) => setEdit((prev) => ({ ...prev, showDateOnSpecs: e.target.checked }))}
                    />
                    Print capture date on Specs border
                  </label>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Tab Bar (6 tabs) */}
        <nav
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(6, 1fr)',
            borderTop: '1px solid var(--border)',
            padding: '6px 6px calc(env(safe-area-inset-bottom) + 8px)',
            background: '#0b0b0d',
          }}
        >
          {(
            [
              { id: 'frame', label: 'Frame', Icon: Crop },
              { id: 'develop', label: 'Develop', Icon: Aperture },
              { id: 'looks', label: 'Looks', Icon: Film },
              { id: 'adjust', label: 'Adjust', Icon: SlidersHorizontal },
              { id: 'hsl', label: 'HSL', Icon: Palette },
              { id: 'border', label: 'Border', Icon: Frame },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 3,
                  padding: '6px 0',
                  borderRadius: 8,
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                  background: active ? 'rgba(240,168,48,0.08)' : 'transparent',
                }}
              >
                <Icon size={16} />
                <span style={{ fontSize: 10, fontWeight: 600 }}>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
