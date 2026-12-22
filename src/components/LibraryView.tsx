import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Calendar, ChartColumn, Copy, Images, Sparkles, Trash2, Trophy } from 'lucide-react';
import type { PhotoProject } from '../types';
import { getLookPreset } from '../lib/looks';
import {
  AXIS_LABELS,
  SCORE_AXES,
  TRIAGE_MIN_SCORED,
  bestToday,
  clusterDuplicates,
  compositeScore,
  dHash64,
  hasReport,
  sameLocalDay,
  triage,
  type TriageTier,
} from '../lib/culling';
import { buildRollReport } from '../lib/rollReport';
import {
  isTasteTrained,
  loadTaste,
  rankedAxes,
  resetTaste,
  saveTaste,
  type TasteModel,
} from '../lib/taste';
import { RollReportOverlay } from './RollReportOverlay';
import { TasteTrainerOverlay } from './TasteTrainerOverlay';

interface LibraryViewProps {
  projects: PhotoProject[];
  onBack: () => void;
  onSelect: (project: PhotoProject) => void;
  onDelete: (id: string) => void;
}

type LibraryFilter = 'all' | TriageTier | 'today';

interface HashEntry {
  src: string;
  hash: string; // 64-bit dHash string, or '' when the thumbnail could not be read
}

const HASH_SIZE = 32;

function scoreColor(v: number): string {
  return v >= 85 ? 'var(--good)' : v >= 70 ? 'var(--accent)' : 'var(--danger)';
}

/** 64-bit dHash of an image: draw to 32×32, convert to luma, diff-hash horizontally. DOM-only helper. */
function hashImage(img: HTMLImageElement): string {
  const canvas = document.createElement('canvas');
  canvas.width = HASH_SIZE;
  canvas.height = HASH_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';
  ctx.drawImage(img, 0, 0, HASH_SIZE, HASH_SIZE);
  const { data } = ctx.getImageData(0, 0, HASH_SIZE, HASH_SIZE);
  const luma = new Float32Array(HASH_SIZE * HASH_SIZE);
  for (let i = 0; i < luma.length; i++) {
    luma[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
  }
  return dHash64(luma, HASH_SIZE, HASH_SIZE);
}

const actionPill = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  padding: '10px 10px',
  borderRadius: 999,
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  color: 'var(--text)',
  fontSize: 12,
  fontWeight: 700,
} as const;

const badgeBase = {
  fontSize: 8.5,
  fontWeight: 700,
  letterSpacing: '0.08em',
  padding: '2px 5px',
  borderRadius: 4,
  lineHeight: 1.3,
} as const;

export function LibraryView({ projects, onBack, onSelect, onDelete }: LibraryViewProps) {
  const [taste, setTaste] = useState<TasteModel>(() => loadTaste());
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [showRoll, setShowRoll] = useState(false);
  const [showTaste, setShowTaste] = useState(false);
  const [hashes, setHashes] = useState<Record<string, HashEntry>>({});
  const hashesRef = useRef<Record<string, HashEntry>>({});
  const pendingRef = useRef<Set<string>>(new Set());
  // Local clock, refreshed every minute so "Today's Best" rolls over at midnight while open.
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const trained = isTasteTrained(taste);
  const activeWeights = trained ? taste.w : null;

  const byId = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const scoredCount = useMemo(() => projects.filter(hasReport).length, [projects]);
  const triageMap = useMemo(() => triage(projects, activeWeights), [projects, activeWeights]);
  const hasTriage = Object.keys(triageMap).length > 0;
  const report = useMemo(() => buildRollReport(projects, activeWeights), [projects, activeWeights]);

  // Today's Best — local calendar day, top 3 scored frames.
  const best = bestToday(projects, now, activeWeights, 3);

  // Duplicate look-alikes from thumbnail dHash (advisory only — nothing is hidden or deleted).
  const duplicateClusters = useMemo(() => {
    const items: { id: string; hash: string; score: number; createdAt: number }[] = [];
    for (const p of projects) {
      const entry = hashes[p.id];
      if (!entry || !entry.hash) continue;
      items.push({
        id: p.id,
        hash: entry.hash,
        score: compositeScore(p, activeWeights) ?? 0,
        createdAt: p.createdAt,
      });
    }
    return clusterDuplicates(items);
  }, [projects, hashes, activeWeights]);
  const keeperIds = useMemo(() => new Set(duplicateClusters.map((c) => c.keeperId)), [duplicateClusters]);

  // Hash every project thumbnail once (best-effort; failures simply drop out of duplicate detection).
  useEffect(() => {
    let cancelled = false;
    const record = (id: string, entry: HashEntry) => {
      if (cancelled) return;
      hashesRef.current = { ...hashesRef.current, [id]: entry };
      setHashes(hashesRef.current);
    };
    for (const p of projects) {
      const src = p.thumbDataUrl || p.sourceDataUrl;
      if (!src) continue;
      const key = `${p.id}|${src.length}|${src.slice(-24)}`;
      if (hashesRef.current[p.id]?.src === key) continue;
      if (pendingRef.current.has(key)) continue;
      pendingRef.current.add(key);
      const id = p.id;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        pendingRef.current.delete(key);
        let hash = '';
        try {
          hash = hashImage(img);
        } catch {
          hash = '';
        }
        record(id, { src: key, hash });
      };
      img.onerror = () => {
        pendingRef.current.delete(key);
        if (hashesRef.current[id]?.src !== key) record(id, { src: key, hash: '' });
      };
      img.src = src;
    }
    return () => {
      cancelled = true;
    };
  }, [projects]);

  const handleTasteChange = useCallback((next: TasteModel) => {
    setTaste(next);
    saveTaste(next);
  }, []);
  const handleTasteReset = useCallback(() => {
    setTaste(resetTaste());
  }, []);
  const handleOpenProject = useCallback(
    (p: PhotoProject) => {
      setShowRoll(false);
      setShowTaste(false);
      onSelect(p);
    },
    [onSelect]
  );

  const tierCounts = useMemo(() => {
    const c: Record<TriageTier, number> = { hero: 0, keep: 0, review: 0 };
    for (const t of Object.values(triageMap)) c[t] += 1;
    return c;
  }, [triageMap]);
  const todayCount = projects.filter((p) => sameLocalDay(p.createdAt, now)).length;
  const filters: { id: LibraryFilter; label: string; count: number; disabled: boolean }[] = [
    { id: 'all', label: 'All', count: projects.length, disabled: false },
    { id: 'hero', label: 'Hero', count: tierCounts.hero, disabled: !hasTriage },
    { id: 'keep', label: 'Keep', count: tierCounts.keep, disabled: !hasTriage },
    { id: 'review', label: 'Review', count: tierCounts.review, disabled: !hasTriage },
    { id: 'today', label: 'Today', count: todayCount, disabled: false },
  ];
  const effectiveFilter: LibraryFilter =
    filter !== 'all' && filter !== 'today' && !hasTriage ? 'all' : filter;

  const visible = projects.filter((p) => {
    if (effectiveFilter === 'all') return true;
    if (effectiveFilter === 'today') return sameLocalDay(p.createdAt, now);
    return triageMap[p.id] === effectiveFilter;
  });
  if (effectiveFilter === 'today') {
    visible.sort((a, b) => {
      const ca = compositeScore(a, activeWeights);
      const cb = compositeScore(b, activeWeights);
      if (ca !== null && cb !== null && ca !== cb) return cb - ca;
      if (ca === null && cb !== null) return 1;
      if (ca !== null && cb === null) return -1;
      return b.createdAt - a.createdAt;
    });
  }

  const topTasteAxis = trained ? AXIS_LABELS[SCORE_AXES[rankedAxes(taste.w)[0]]] : null;

  return (
    <div
      data-testid="library-view"
      style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg)', position: 'relative' }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: 'calc(env(safe-area-inset-top) + 12px) 14px 12px',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <button
          onClick={onBack}
          style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--text)' }}
        >
          <ArrowLeft size={16} />
          Camera
        </button>
        <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
          Library
        </span>
        <span data-testid="library-count" className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {projects.length} ROLL{projects.length === 1 ? '' : 'S'}
        </span>
      </header>

      <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
        {projects.length === 0 ? (
          <div
            style={{
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-muted)',
              gap: 10,
              textAlign: 'center',
              padding: 32,
            }}
          >
            <Images size={32} color="var(--text-dim)" />
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>Your contact sheet is empty</div>
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, maxWidth: 260 }}>
              Every shot or imported photo is saved privately on-device with non-destructive edits.
            </p>
            <button
              onClick={onBack}
              style={{
                marginTop: 6,
                padding: '8px 16px',
                borderRadius: 999,
                background: 'var(--accent)',
                color: '#080809',
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              Open Viewfinder
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Today's Best */}
            {best.length > 0 && (
              <section data-testid="todays-best" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: '0.1em',
                      textTransform: 'uppercase',
                      color: 'var(--accent)',
                    }}
                  >
                    <Trophy size={13} />
                    Today&rsquo;s Best
                  </span>
                  <span className="mono" style={{ fontSize: 9.5, color: 'var(--text-dim)' }}>
                    TOP {best.length} · TODAY
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${best.length}, 1fr)`, gap: 8 }}>
                  {best.map((b, i) => {
                    const p = byId.get(b.id);
                    if (!p) return null;
                    return (
                      <button
                        key={b.id}
                        data-testid={`best-card-${b.id}`}
                        data-rank={i + 1}
                        onClick={() => onSelect(p)}
                        style={{
                          background: 'var(--surface)',
                          border: `1px solid ${i === 0 ? 'rgba(240,168,48,0.45)' : 'var(--border)'}`,
                          borderRadius: 10,
                          overflow: 'hidden',
                          textAlign: 'left',
                        }}
                      >
                        <div style={{ position: 'relative', aspectRatio: '4 / 3', background: 'var(--surface-elevated)' }}>
                          <img
                            src={p.thumbDataUrl || p.sourceDataUrl}
                            alt={p.name}
                            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                          />
                          <span
                            className="mono"
                            style={{
                              position: 'absolute',
                              top: 5,
                              left: 5,
                              fontSize: 9,
                              fontWeight: 700,
                              padding: '2px 5px',
                              borderRadius: 4,
                              background: 'rgba(8,8,9,0.8)',
                              color: i === 0 ? 'var(--accent)' : 'var(--text)',
                            }}
                          >
                            #{i + 1}
                          </span>
                          <span
                            className="mono"
                            style={{
                              position: 'absolute',
                              bottom: 5,
                              right: 5,
                              fontSize: 9.5,
                              fontWeight: 700,
                              padding: '2px 6px',
                              borderRadius: 999,
                              background: 'rgba(8,8,9,0.82)',
                              color: scoreColor(b.composite),
                            }}
                          >
                            {b.composite}
                          </span>
                        </div>
                        <div style={{ padding: '6px 7px 7px' }}>
                          <div
                            style={{
                              fontSize: 10.5,
                              fontWeight: 600,
                              color: 'var(--text)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {p.name}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Roll Report + Taste training */}
            <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <button data-testid="roll-report-btn" onClick={() => setShowRoll(true)} style={actionPill}>
                  <ChartColumn size={14} color="var(--accent)" />
                  Roll Report
                </button>
                <button
                  data-testid="taste-btn"
                  onClick={() => setShowTaste(true)}
                  style={{ ...actionPill, borderColor: trained ? 'rgba(240,168,48,0.4)' : 'var(--border)' }}
                >
                  <Sparkles size={14} color="var(--accent)" />
                  Train your taste
                </button>
              </div>
              <div
                data-testid="taste-status"
                style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: 'var(--text-muted)' }}
              >
                <span
                  className="mono"
                  style={{
                    fontSize: 9,
                    letterSpacing: '0.06em',
                    color: trained ? 'var(--accent)' : 'var(--text-dim)',
                    flexShrink: 0,
                  }}
                >
                  {trained ? 'TASTE TRAINED' : 'DEFAULT WEIGHTS'}
                </span>
                <span>
                  {trained
                    ? `${taste.sessions} session${taste.sessions === 1 ? '' : 's'} · ${taste.comparisons} comparisons · ${topTasteAxis} leads`
                    : 'Using the Shot Report weights until you train your taste'}
                </span>
              </div>
            </section>

            {/* Duplicate look-alikes (advisory) */}
            {duplicateClusters.length > 0 && (
              <section
                data-testid="duplicates-card"
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span
                    className="mono"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: '0.1em',
                      color: 'var(--text)',
                    }}
                  >
                    <Copy size={12} color="var(--accent)" />
                    DUPLICATES · {duplicateClusters.length}
                  </span>
                  <span className="mono" style={{ fontSize: 8.5, letterSpacing: '0.08em', color: 'var(--text-dim)' }}>
                    ADVISORY ONLY
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: 11, lineHeight: 1.5, color: 'var(--text-muted)' }}>
                  Look-alike frames grouped on-device by visual hash. Nothing is hidden or deleted — the
                  suggested keeper is simply marked.
                </p>
                {duplicateClusters.slice(0, 4).map((c, ci) => (
                  <div
                    key={`${ci}-${c.keeperId}`}
                    className="hide-scrollbar"
                    data-testid="duplicate-cluster"
                    style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}
                  >
                    {c.members.map((id) => {
                      const p = byId.get(id);
                      if (!p) return null;
                      const isKeeper = id === c.keeperId;
                      const comp = compositeScore(p, activeWeights);
                      return (
                        <button
                          key={id}
                          data-testid={`duplicate-member-${id}`}
                          data-keeper={isKeeper ? 'true' : 'false'}
                          onClick={() => onSelect(p)}
                          style={{
                            flexShrink: 0,
                            width: 82,
                            textAlign: 'left',
                            background: 'transparent',
                            borderRadius: 8,
                          }}
                        >
                          <div
                            style={{
                              position: 'relative',
                              width: 82,
                              aspectRatio: '4 / 3',
                              borderRadius: 8,
                              overflow: 'hidden',
                              border: isKeeper ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                              background: 'var(--surface-elevated)',
                            }}
                          >
                            <img
                              src={p.thumbDataUrl || p.sourceDataUrl}
                              alt={p.name}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                            />
                            {isKeeper && (
                              <span
                                className="mono"
                                style={{
                                  position: 'absolute',
                                  top: 3,
                                  left: 3,
                                  fontSize: 8,
                                  fontWeight: 700,
                                  letterSpacing: '0.06em',
                                  padding: '2px 4px',
                                  borderRadius: 4,
                                  background: 'var(--accent)',
                                  color: '#080809',
                                }}
                              >
                                KEEPER
                              </span>
                            )}
                          </div>
                          <div
                            style={{
                              marginTop: 4,
                              fontSize: 10,
                              fontWeight: 600,
                              color: 'var(--text)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {p.name}
                          </div>
                          <div className="mono" style={{ fontSize: 9, color: isKeeper ? 'var(--accent)' : 'var(--text-muted)' }}>
                            {comp !== null ? `${comp}/100` : 'unscored'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ))}
                {duplicateClusters.length > 4 && (
                  <span className="mono" style={{ fontSize: 9.5, color: 'var(--text-dim)' }}>
                    +{duplicateClusters.length - 4} MORE LOOK-ALIKE GROUPS
                  </span>
                )}
              </section>
            )}

            {/* Filters */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="hide-scrollbar" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
                {filters.map((f) => {
                  const active = effectiveFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      data-testid={`filter-${f.id}`}
                      disabled={f.disabled}
                      onClick={() => setFilter(f.id)}
                      title={
                        f.disabled
                          ? `Unlocks at ${TRIAGE_MIN_SCORED} scored frames (${scoredCount}/${TRIAGE_MIN_SCORED})`
                          : undefined
                      }
                      style={{
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '6px 10px',
                        borderRadius: 999,
                        fontSize: 11.5,
                        fontWeight: 600,
                        background: active ? 'var(--accent)' : 'var(--surface)',
                        color: active ? '#080809' : f.disabled ? 'var(--text-dim)' : 'var(--text)',
                        border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                        opacity: f.disabled ? 0.55 : 1,
                      }}
                    >
                      {f.label}
                      <span className="mono" style={{ fontSize: 10, opacity: 0.75 }}>
                        {f.count}
                      </span>
                    </button>
                  );
                })}
              </div>
              {!hasTriage && (
                <p data-testid="triage-hint" style={{ margin: 0, fontSize: 10.5, color: 'var(--text-dim)' }}>
                  Triage (Hero / Keep / Review) unlocks at {TRIAGE_MIN_SCORED} scored frames — {scoredCount}/
                  {TRIAGE_MIN_SCORED} scored so far.
                </p>
              )}
            </div>

            {/* Contact sheet */}
            {visible.length === 0 ? (
              <div
                data-testid="filter-empty"
                style={{
                  padding: '28px 16px',
                  textAlign: 'center',
                  borderRadius: 12,
                  border: '1px dashed var(--border-strong)',
                  color: 'var(--text-muted)',
                  fontSize: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  alignItems: 'center',
                }}
              >
                <Calendar size={20} color="var(--text-dim)" />
                <span>
                  {effectiveFilter === 'today'
                    ? 'No frames captured today yet.'
                    : 'No frames in this view.'}
                </span>
                <button
                  onClick={() => setFilter('all')}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 999,
                    background: 'var(--surface)',
                    border: '1px solid var(--border-strong)',
                    fontSize: 11,
                    fontWeight: 700,
                    color: 'var(--text)',
                  }}
                >
                  Show all frames
                </button>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
                {visible.map((p) => {
                  const look = getLookPreset(p.edit.look);
                  const composite = compositeScore(p, activeWeights);
                  const tier = triageMap[p.id];
                  const keeper = keeperIds.has(p.id);
                  return (
                    <div
                      key={p.id}
                      data-testid="project-card"
                      data-project-id={p.id}
                      style={{
                        background: 'var(--surface)',
                        border: `1px solid ${tier === 'hero' ? 'rgba(240,168,48,0.45)' : 'var(--border)'}`,
                        borderRadius: 12,
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                      }}
                    >
                      <button
                        onClick={() => onSelect(p)}
                        style={{ position: 'relative', aspectRatio: '4 / 3', width: '100%', overflow: 'hidden' }}
                      >
                        <img
                          src={p.thumbDataUrl || p.sourceDataUrl}
                          alt={p.name}
                          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                        />
                        <span
                          className="mono"
                          style={{
                            position: 'absolute',
                            top: 6,
                            left: 6,
                            fontSize: 9,
                            padding: '2px 5px',
                            borderRadius: 4,
                            background: 'rgba(8,8,9,0.78)',
                            color: 'var(--accent)',
                          }}
                        >
                          {look.tag} · {p.edit.border.toUpperCase()}
                        </span>
                        {composite !== null && (
                          <span
                            data-testid="score-pill"
                            title={
                              trained
                                ? `Sightline score (taste-weighted) · ${composite}/100`
                                : `Sightline score · ${composite}/100`
                            }
                            className="mono"
                            style={{
                              position: 'absolute',
                              top: 6,
                              right: 6,
                              display: 'flex',
                              alignItems: 'center',
                              gap: 3,
                              fontSize: 9.5,
                              fontWeight: 700,
                              padding: '2px 6px',
                              borderRadius: 999,
                              background: 'rgba(8,8,9,0.8)',
                              border: `1px solid ${scoreColor(composite)}`,
                              color: scoreColor(composite),
                            }}
                          >
                            {composite}
                          </span>
                        )}
                        {(tier === 'hero' || tier === 'review' || keeper) && (
                          <span
                            style={{
                              position: 'absolute',
                              left: 6,
                              bottom: 6,
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'flex-start',
                              gap: 4,
                            }}
                          >
                            {tier === 'hero' && (
                              <span
                                data-testid="tier-badge"
                                data-tier="hero"
                                title="Advisory triage: top 20% of scored frames"
                                className="mono"
                                style={{
                                  ...badgeBase,
                                  background: 'var(--accent)',
                                  color: '#080809',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 3,
                                }}
                              >
                                <Trophy size={9} />
                                HERO
                              </span>
                            )}
                            {tier === 'review' && (
                              <span
                                data-testid="tier-badge"
                                data-tier="review"
                                title="Advisory triage: bottom 30% of scored frames — worth a second look"
                                className="mono"
                                style={{
                                  ...badgeBase,
                                  background: 'rgba(8,8,9,0.82)',
                                  color: 'var(--danger)',
                                  border: '1px solid rgba(248,113,113,0.55)',
                                }}
                              >
                                REVIEW
                              </span>
                            )}
                            {keeper && (
                              <span
                                data-testid="keeper-badge"
                                title="Suggested keeper — best-scoring frame in a look-alike group. Advisory only."
                                className="mono"
                                style={{
                                  ...badgeBase,
                                  background: 'rgba(8,8,9,0.82)',
                                  color: 'var(--accent)',
                                  border: '1px solid rgba(240,168,48,0.55)',
                                }}
                              >
                                KEEPER
                              </span>
                            )}
                          </span>
                        )}
                      </button>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 10px',
                          gap: 6,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: 12,
                              fontWeight: 600,
                              color: 'var(--text)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {p.name}
                          </div>
                          <div className="mono" style={{ fontSize: 9, color: 'var(--text-muted)' }}>
                            {p.specs.focalLength} · {p.specs.aperture}
                          </div>
                        </div>
                        <button
                          onClick={() => onDelete(p.id)}
                          aria-label={`Delete ${p.name}`}
                          style={{ padding: 5, color: 'var(--text-dim)' }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {showRoll && (
        <RollReportOverlay
          report={report}
          projects={projects}
          tasteTrained={trained}
          onClose={() => setShowRoll(false)}
          onOpen={handleOpenProject}
        />
      )}
      {showTaste && (
        <TasteTrainerOverlay
          projects={projects}
          model={taste}
          onClose={() => setShowTaste(false)}
          onChange={handleTasteChange}
          onReset={handleTasteReset}
        />
      )}
    </div>
  );
}
