import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, RotateCcw, Sparkles, Trophy, X } from 'lucide-react';
import type { PhotoProject } from '../types';
import { AXIS_LABELS, SCORE_AXES, hasReport } from '../lib/culling';
import {
  SESSION_SIZE,
  applySession,
  isTasteTrained,
  pickPairs,
  projectVector,
  rankedAxes,
  type TasteModel,
  type TasteOutcome,
  type TastePair,
} from '../lib/taste';

interface TasteTrainerOverlayProps {
  projects: PhotoProject[];
  model: TasteModel;
  onClose: () => void;
  /** Called once per completed session with the updated model (parent saves it). */
  onChange: (next: TasteModel) => void;
  /** Called by "Reset taste" (parent clears storage and state). */
  onReset: () => void;
}

let seedCounter = 0;
function nextSeed(): number {
  seedCounter += 1;
  return ((Date.now() & 0x7fffffff) ^ (seedCounter * 7919 * 2654435761)) >>> 0;
}

function sessionPairs(projects: PhotoProject[], weights: ArrayLike<number> | null): TastePair[] {
  return pickPairs(projects, weights, SESSION_SIZE, nextSeed());
}

const styles = {
  pairCard: {
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 14,
    overflow: 'hidden',
    textAlign: 'left' as const,
    display: 'flex',
    flexDirection: 'column' as const,
    width: '100%',
  },
  badge: {
    position: 'absolute' as const,
    top: 8,
    left: 8,
    fontSize: 10,
    fontWeight: 700,
    padding: '3px 7px',
    borderRadius: 6,
    background: 'rgba(8,8,9,0.8)',
    color: 'var(--text)',
    letterSpacing: '0.06em',
  },
};

export function TasteTrainerOverlay({ projects, model, onClose, onChange, onReset }: TasteTrainerOverlayProps) {
  const byId = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const [pairs, setPairs] = useState<TastePair[]>(() =>
    sessionPairs(projects, isTasteTrained(model) ? model.w : null)
  );
  const [index, setIndex] = useState(0);
  const [outcomes, setOutcomes] = useState<TasteOutcome[]>([]);
  const [result, setResult] = useState<TasteModel | null>(null);
  const [done, setDone] = useState(false);

  const trained = isTasteTrained(model);
  const resetDisabled = model.sessions === 0 && model.comparisons === 0 && !result;

  const startFresh = useCallback(
    (weights: ArrayLike<number> | null) => {
      setPairs(sessionPairs(projects, weights));
      setIndex(0);
      setOutcomes([]);
      setResult(null);
      setDone(false);
    },
    [projects]
  );

  const choose = useCallback(
    (winner: 'a' | 'b') => {
      if (done || index < 0 || index >= pairs.length) return;
      const pair = pairs[index];
      const pa = byId.get(pair.aId);
      const pb = byId.get(pair.bId);
      if (!pa || !pb) return;
      const nextOutcomes: TasteOutcome[] = [
        ...outcomes,
        { a: projectVector(pa), b: projectVector(pb), winner },
      ];
      setOutcomes(nextOutcomes);
      if (index + 1 >= pairs.length) {
        const next = applySession(model, nextOutcomes, Date.now());
        setResult(next);
        setDone(true);
        onChange(next);
      } else {
        setIndex(index + 1);
      }
    },
    [byId, done, index, model, onChange, outcomes, pairs]
  );

  // Keyboard: ← prefers the left frame, → prefers the right frame, Esc closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        choose('a');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        choose('b');
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [choose, onClose]);

  const handleAgain = () => {
    const base = result?.w ?? (isTasteTrained(model) ? model.w : null);
    startFresh(base);
  };

  const handleReset = () => {
    onReset();
    startFresh(null);
  };

  const shown = result ?? model;
  const axes = rankedAxes(shown.w);
  const pair = !done && pairs.length > 0 ? pairs[index] : null;
  const projectA = pair ? byId.get(pair.aId) ?? null : null;
  const projectB = pair ? byId.get(pair.bId) ?? null : null;
  const scoredCount = projects.filter(hasReport).length;

  const progressText = pairs.length === 0 ? '0 / 0' : `${Math.min(index + (done ? 0 : 1), pairs.length)} / ${pairs.length}`;

  return (
    <div
      data-testid="taste-overlay"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 60,
        background: 'var(--bg)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: 'calc(env(safe-area-inset-top) + 12px) 14px 12px',
          borderBottom: '1px solid var(--border)',
          flexShrink: 0,
        }}
      >
        <button
          data-testid="taste-close"
          onClick={onClose}
          aria-label="Close taste trainer"
          style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--text)' }}
        >
          <X size={17} />
          Library
        </button>
        <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
          Train your taste
        </span>
        <span data-testid="taste-progress" className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {progressText}
        </span>
      </header>

      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        {pairs.length === 0 ? (
          <div
            data-testid="taste-empty"
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              gap: 10,
              padding: 32,
              color: 'var(--text-muted)',
            }}
          >
            <Sparkles size={30} color="var(--text-dim)" />
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>Not enough scored frames yet</div>
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, maxWidth: 280 }}>
              Taste training compares pairs of frames using their local Shot Report sub-scores, so it needs at
              least two scored shots. You have {scoredCount} scored so far — capture a few more and come back.
            </p>
          </div>
        ) : done && result ? (
          <div data-testid="taste-summary" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                background: 'rgba(240,168,48,0.08)',
                border: '1px solid rgba(240,168,48,0.3)',
                borderRadius: 14,
                padding: 14,
                display: 'flex',
                gap: 12,
                alignItems: 'flex-start',
              }}
            >
              <Trophy size={20} color="var(--accent)" style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 700 }}>Session complete — your eye is on record</div>
                <p style={{ margin: '4px 0 0', fontSize: 12, lineHeight: 1.5, color: 'var(--text-muted)' }}>
                  {pairs.length} comparison{pairs.length === 1 ? '' : 's'} this round · {result.comparisons} total
                  across {result.sessions} session{result.sessions === 1 ? '' : 's'}.
                </p>
              </div>
            </div>

            <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
                <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                  What your eye rewards
                </span>
                <span className="mono" style={{ fontSize: 9.5, color: 'var(--accent)' }}>
                  {AXIS_LABELS[SCORE_AXES[axes[0]]].toUpperCase()} LEADS
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 8 }}>
                {axes.map((axisIdx) => {
                  const axis = SCORE_AXES[axisIdx];
                  const pct = result.w[axisIdx] * 100;
                  return (
                    <div key={axis} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ width: 96, fontSize: 11.5, color: 'var(--text)', flexShrink: 0 }}>
                        {AXIS_LABELS[axis]}
                      </span>
                      <div style={{ flex: 1, height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.07)', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${Math.max(0, Math.min(100, pct))}%`,
                            height: '100%',
                            borderRadius: 999,
                            background: axisIdx === axes[0] ? 'var(--accent)' : 'rgba(240,168,48,0.45)',
                          }}
                        />
                      </div>
                      <span
                        data-testid={`taste-weight-${axis}`}
                        data-weight={result.w[axisIdx].toFixed(4)}
                        className="mono"
                        style={{ width: 38, textAlign: 'right', fontSize: 11, color: 'var(--text-muted)' }}
                      >
                        {pct.toFixed(0)}%
                      </span>
                    </div>
                  );
                })}
              </div>
              <p style={{ margin: '10px 0 0', fontSize: 11, lineHeight: 1.5, color: 'var(--text-muted)' }}>
                Weights always sum to 100%. They re-rank triage, Today&rsquo;s Best, the Roll Report and
                duplicate keepers right away. Your original Shot Report scores are never modified.
              </p>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                data-testid="taste-done"
                onClick={onClose}
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '11px 12px',
                  borderRadius: 999,
                  background: 'var(--accent)',
                  color: '#080809',
                  fontSize: 12.5,
                  fontWeight: 700,
                }}
              >
                <Check size={15} />
                Done — show my roll
              </button>
              <button
                data-testid="taste-again"
                onClick={handleAgain}
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '11px 12px',
                  borderRadius: 999,
                  background: 'var(--surface)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text)',
                  fontSize: 12.5,
                  fontWeight: 700,
                }}
              >
                Train another {SESSION_SIZE}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span style={{ fontSize: 14.5, fontWeight: 700 }}>Which frame would you keep?</span>
                <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                  PAIR {index + 1} OF {pairs.length}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-muted)' }}>
                Tap a frame — or press ← / → — to pick the one you like more. Scores are hidden on purpose; there
                are no wrong answers. 0 AI tokens.
              </p>
              <div style={{ display: 'flex', gap: 5, marginTop: 4 }}>
                {pairs.map((_, i) => (
                  <span
                    key={i}
                    style={{
                      width: i === index ? 16 : 6,
                      height: 6,
                      borderRadius: 999,
                      background: i < index ? 'var(--accent)' : i === index ? 'var(--text)' : 'rgba(255,255,255,0.14)',
                      transition: 'width 160ms ease, background 160ms ease',
                    }}
                  />
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {(['a', 'b'] as const).map((side) => {
                const p = side === 'a' ? projectA : projectB;
                if (!p) return null;
                return (
                  <button
                    key={side}
                    data-testid={`taste-pair-${side}`}
                    data-project-id={p.id}
                    aria-label={`Prefer ${p.name} (${side === 'a' ? 'left' : 'right'})`}
                    onClick={() => choose(side)}
                    style={styles.pairCard}
                  >
                    <div style={{ position: 'relative', aspectRatio: '4 / 3', width: '100%', overflow: 'hidden', background: 'var(--surface-elevated)' }}>
                      <img
                        src={p.thumbDataUrl || p.sourceDataUrl}
                        alt={p.name}
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      />
                      <span className="mono" style={styles.badge}>
                        {side === 'a' ? '← A' : 'B →'}
                      </span>
                    </div>
                    <div style={{ padding: '9px 10px 10px' }}>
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
                      <div className="mono" style={{ fontSize: 8.5, color: 'var(--text-dim)', marginTop: 3, letterSpacing: '0.04em' }}>
                        KEEP THIS ONE
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <p style={{ margin: 0, textAlign: 'center', fontSize: 11, color: 'var(--text-dim)' }}>
              {index === 0 && !trained
                ? 'First session — weights start neutral and move after every answer.'
                : `Round ${trained ? model.sessions + 1 : 1} · ${outcomes.length} of ${pairs.length} answered.`}
            </p>
          </>
        )}

        <div
          style={{
            marginTop: 'auto',
            paddingTop: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <span className="mono" style={{ fontSize: 9.5, color: 'var(--text-dim)' }}>
            {trained ? `${model.sessions} SESSION${model.sessions === 1 ? '' : 'S'} · ${model.comparisons} COMPARISONS` : 'NO TASTE DATA YET'}
          </span>
          <button
            data-testid="taste-reset"
            onClick={handleReset}
            disabled={resetDisabled}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 11,
              fontWeight: 600,
              color: resetDisabled ? 'var(--text-dim)' : 'var(--text-muted)',
              padding: '5px 8px',
              borderRadius: 999,
              border: '1px solid var(--border)',
              background: 'var(--surface)',
            }}
          >
            <RotateCcw size={12} />
            Reset taste
          </button>
        </div>
      </div>
    </div>
  );
}
