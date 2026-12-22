import { RefreshCw, Sun, X } from 'lucide-react';
import { PHASE_LABELS, type LightPhase } from '../lib/sun';
import type { ShotRecipe } from '../lib/recipes';

interface LightPillButtonProps {
  text: string;
  phase: LightPhase['phase'];
  onClick: () => void;
}

export function LightPillButton({ text, phase, onClick }: LightPillButtonProps) {
  const isWarm = phase === 'goldenHour';
  const isCool = phase === 'blueHour' || phase === 'civilTwilight';
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="light-pill"
      title="What to shoot right now (offline recipes)"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 5,
        height: 30,
        padding: '0 9px',
        borderRadius: 8,
        background: isWarm
          ? 'var(--accent-soft)'
          : isCool
            ? 'rgba(90,140,255,0.14)'
            : 'var(--surface)',
        border: `1px solid ${
          isWarm
            ? 'rgba(240,168,48,0.45)'
            : isCool
              ? 'rgba(90,140,255,0.38)'
              : 'var(--border)'
        }`,
        color: isWarm ? 'var(--accent)' : isCool ? '#8ab4ff' : 'var(--text-muted)',
        fontSize: 10,
        fontWeight: 700,
        maxWidth: 168,
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        textOverflow: 'ellipsis',
      }}
    >
      <Sun size={12} style={{ flexShrink: 0 }} />
      <span className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {text}
      </span>
    </button>
  );
}

interface RecipesSheetProps {
  open: boolean;
  info: LightPhase;
  isApprox: boolean;
  recipes: ShotRecipe[];
  onClose: () => void;
  onShuffle: () => void;
}

export function RecipesSheet({
  open,
  info,
  isApprox,
  recipes,
  onClose,
  onShuffle,
}: RecipesSheetProps) {
  if (!open) return null;

  return (
    <div
      data-testid="recipes-sheet-backdrop"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.62)',
        zIndex: 60,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
      }}
    >
      <div
        data-testid="recipes-sheet"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 520,
          maxHeight: '80dvh',
          overflowY: 'auto',
          background: '#111114',
          borderTop: '1px solid var(--border-strong)',
          borderLeft: '1px solid var(--border)',
          borderRight: '1px solid var(--border)',
          borderRadius: '18px 18px 0 0',
          padding: '14px 16px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Sun size={14} color="var(--accent)" />
              <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                What to shoot · {PHASE_LABELS[info.phase]}
              </span>
            </div>
            <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>
              {isApprox
                ? 'approximate — enable location for precision'
                : `sun ${info.sunElevation.toFixed(1)}° · ${info.compassHint} (${Math.round(info.sunAzimuth)}°)`}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={onShuffle}
              title="Show 3 different ideas"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                height: 30,
                padding: '0 9px',
                borderRadius: 8,
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
                fontSize: 10,
                fontWeight: 700,
              }}
            >
              <RefreshCw size={11} />
              <span className="mono">NEW 3</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close recipes"
              style={{
                width: 30,
                height: 30,
                borderRadius: 8,
                display: 'grid',
                placeItems: 'center',
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)',
              }}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {recipes.map((recipe, idx) => (
            <div
              key={recipe.id}
              data-testid={`recipe-card-${idx}`}
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 12,
                padding: '11px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                  {recipe.title}
                </span>
                <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                  {recipe.lens && (
                    <span
                      className="mono"
                      style={{
                        fontSize: 9,
                        fontWeight: 700,
                        padding: '2px 6px',
                        borderRadius: 5,
                        background: 'var(--accent-soft)',
                        color: 'var(--accent)',
                      }}
                    >
                      {recipe.lens}mm
                    </span>
                  )}
                  <span
                    className="mono"
                    style={{
                      fontSize: 9,
                      padding: '2px 6px',
                      borderRadius: 5,
                      background: 'rgba(255,255,255,0.06)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {recipe.exposureHint}
                  </span>
                </div>
              </div>

              <p style={{ margin: 0, fontSize: 11.5, lineHeight: 1.4, color: 'var(--text-muted)' }}>
                {recipe.why}
              </p>

              <ol style={{ margin: '2px 0 0', paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 3 }}>
                {recipe.steps.map((step, sIdx) => (
                  <li key={sIdx} style={{ fontSize: 11.5, lineHeight: 1.38, color: 'var(--text)' }}>
                    {step}
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
