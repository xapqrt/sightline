import { useMemo } from 'react';
import {
  ArrowLeft,
  Flame,
  Minus,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import type { PhotoProject } from '../types';
import { AXIS_LABELS } from '../lib/culling';
import type { RollReport } from '../lib/rollReport';
import { STREAK_MIN_SCORE } from '../lib/rollReport';

interface RollReportOverlayProps {
  report: RollReport;
  projects: PhotoProject[];
  tasteTrained: boolean;
  onClose: () => void;
  onOpen: (project: PhotoProject) => void;
}

function scoreColor(v: number): string {
  return v >= 85 ? 'var(--good)' : v >= 70 ? 'var(--accent)' : 'var(--danger)';
}

const styles = {
  tile: {
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 12,
    padding: '10px 12px',
    display: 'flex',
    flexDirection: 'column' as const,
    gap: 3,
  },
  tileLabel: {
    fontSize: 9,
    letterSpacing: '0.1em',
    textTransform: 'uppercase' as const,
    color: 'var(--text-muted)',
  },
  sectionTitle: {
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: '0.1em',
    textTransform: 'uppercase' as const,
    color: 'var(--text-muted)',
    margin: '4px 0 0',
  },
};

export function RollReportOverlay({
  report,
  projects,
  tasteTrained,
  onClose,
  onOpen,
}: RollReportOverlayProps) {
  const byId = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const bestProject = report.best ? byId.get(report.best.id) ?? null : null;
  const worstProject = report.worst ? byId.get(report.worst.id) ?? null : null;
  const maxWeakness = report.weaknesses.reduce((m, w) => Math.max(m, w.count), 0);
  const maxBar = Math.max(100, ...report.bars.map((b) => b.composite));

  const TrendIcon =
    report.trendDirection === 'up' ? TrendingUp : report.trendDirection === 'down' ? TrendingDown : Minus;
  const trendColor =
    report.trendDirection === 'up'
      ? 'var(--good)'
      : report.trendDirection === 'down'
        ? 'var(--danger)'
        : 'var(--text-muted)';
  const trendLabel =
    report.trendDirection === 'up'
      ? 'Trending up'
      : report.trendDirection === 'down'
        ? 'Trending down'
        : 'Holding steady';
  const slopeText = `${report.trendSlopePerDay > 0 ? '+' : ''}${report.trendSlopePerDay.toFixed(2)}`;

  const renderFrame = (
    label: string,
    frame: RollReport['best'],
    project: PhotoProject | null,
    accent: string,
    testId: string
  ) => {
    if (!frame) return null;
    return (
      <button
        data-testid={testId}
        onClick={() => project && onOpen(project)}
        disabled={!project}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '8px 10px',
          width: '100%',
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          textAlign: 'left',
        }}
      >
        <div
          style={{
            width: 44,
            height: 33,
            borderRadius: 6,
            overflow: 'hidden',
            flexShrink: 0,
            background: 'var(--surface-elevated)',
          }}
        >
          {project && (
            <img
              src={project.thumbDataUrl || project.sourceDataUrl}
              alt={frame.name}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="mono" style={{ fontSize: 8.5, letterSpacing: '0.1em', color: accent, fontWeight: 700 }}>
            {label}
          </div>
          <div
            style={{
              fontSize: 12.5,
              fontWeight: 600,
              color: 'var(--text)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {frame.name}
          </div>
        </div>
        <span className="mono" style={{ fontSize: 16, fontWeight: 700, color: scoreColor(frame.composite) }}>
          {frame.composite}
        </span>
      </button>
    );
  };

  return (
    <div
      data-testid="roll-overlay"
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
          data-testid="roll-close"
          onClick={onClose}
          style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--text)' }}
        >
          <ArrowLeft size={16} />
          Library
        </button>
        <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
          Roll Report
        </span>
        <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {report.scoredCount} SCORED
        </span>
      </header>

      <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {report.scoredCount === 0 ? (
          <div
            data-testid="roll-empty"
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
            <Trophy size={30} color="var(--text-dim)" />
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>No Shot Reports yet</div>
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, maxWidth: 270 }}>
              Sightline writes a local Shot Report for every frame you capture. The Roll Report appears as soon as
              at least one frame is scored.
            </p>
          </div>
        ) : (
          <>
            {/* Headline stats */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
              <div style={styles.tile}>
                <span style={styles.tileLabel}>Avg score</span>
                <span
                  data-testid="roll-avg"
                  className="mono"
                  style={{
                    fontSize: 26,
                    fontWeight: 700,
                    lineHeight: 1.1,
                    color: scoreColor(report.avgComposite ?? 0),
                  }}
                >
                  {report.avgComposite ?? '—'}
                  <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-dim)' }}> /100</span>
                </span>
              </div>
              <div style={styles.tile}>
                <span style={styles.tileLabel}>Frames</span>
                <span className="mono" style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.1 }}>
                  {report.scoredCount}
                  <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-dim)' }}>
                    {' '}
                    of {report.count}
                  </span>
                </span>
                <span style={{ fontSize: 10, color: 'var(--text-dim)' }}>last {report.count} of {report.totalProjects} shots</span>
              </div>
              <div style={styles.tile}>
                <span style={styles.tileLabel}>Streak</span>
                <span
                  data-testid="roll-streak"
                  className="mono"
                  style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.1, display: 'flex', alignItems: 'center', gap: 5 }}
                >
                  <Flame size={18} color={report.longestStreak > 0 ? 'var(--accent)' : 'var(--text-dim)'} />
                  {report.longestStreak}
                </span>
                <span style={{ fontSize: 10, color: 'var(--text-dim)' }}>
                  in a row at {STREAK_MIN_SCORE}+
                </span>
              </div>
              <div style={styles.tile}>
                <span style={styles.tileLabel}>Trend</span>
                <span
                  data-testid="roll-trend"
                  data-direction={report.trendDirection}
                  className="mono"
                  style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.5, color: trendColor, display: 'flex', alignItems: 'center', gap: 5 }}
                >
                  <TrendIcon size={16} color={trendColor} />
                  {slopeText} pts/day
                </span>
                <span style={{ fontSize: 10, color: 'var(--text-dim)' }}>
                  {trendLabel} over {report.scoredCount} scored frame{report.scoredCount === 1 ? '' : 's'}
                </span>
              </div>
            </div>

            {/* Score bars */}
            <section style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: '12px 12px 10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
                <span style={styles.sectionTitle}>Score history</span>
                <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                  {report.bars[0]?.composite} → {report.bars[report.bars.length - 1]?.composite}
                </span>
              </div>
              <div
                data-testid="roll-bars"
                style={{
                  position: 'relative',
                  height: 96,
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: 2,
                  borderBottom: '1px solid var(--border-strong)',
                }}
              >
                {/* 70-point reference line */}
                <div
                  aria-hidden
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: `${(70 / maxBar) * 100}%`,
                    borderTop: '1px dashed rgba(255,255,255,0.14)',
                    pointerEvents: 'none',
                  }}
                />
                {report.bars.map((b, i) => (
                  <button
                    key={b.id}
                    data-testid="roll-bar"
                    data-score={b.composite}
                    title={`${b.name} · ${b.composite}/100`}
                    onClick={() => {
                      const p = byId.get(b.id);
                      if (p) onOpen(p);
                    }}
                    style={{
                      flex: 1,
                      minWidth: 3,
                      height: `${Math.max(3, (b.composite / maxBar) * 100)}%`,
                      background: scoreColor(b.composite),
                      opacity: i === report.bars.length - 1 ? 1 : 0.72,
                      borderRadius: '2px 2px 0 0',
                      outline: i === report.bars.length - 1 ? '1px solid rgba(255,255,255,0.55)' : 'none',
                      outlineOffset: 1,
                    }}
                  />
                ))}
              </div>
              <div
                className="mono"
                style={{ display: 'flex', justifyContent: 'space-between', fontSize: 8.5, color: 'var(--text-dim)', marginTop: 5 }}
              >
                <span>OLDEST</span>
                <span>NEWEST</span>
              </div>
            </section>

            {/* Best and weakest */}
            <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={styles.sectionTitle}>Best &amp; weakest in this window</span>
              {renderFrame('BEST FRAME', report.best, bestProject, 'var(--good)', 'roll-best')}
              {renderFrame('NEEDS WORK', report.worst, worstProject, 'var(--danger)', 'roll-worst')}
            </section>

            {/* Weakness histogram */}
            {report.weaknesses.length > 0 && (
              <section style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
                  <span style={styles.sectionTitle}>What costs you points</span>
                  <span className="mono" style={{ fontSize: 9, color: 'var(--text-dim)' }}>
                    BIGGEST FIX · SHOT REPORTS
                  </span>
                </div>
                <div data-testid="roll-weakness" style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  {report.weaknesses.map((w) => (
                    <div key={w.axis} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ width: 96, fontSize: 11.5, color: 'var(--text)', flexShrink: 0 }}>
                        {AXIS_LABELS[w.axis]}
                      </span>
                      <div style={{ flex: 1, height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.07)', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${maxWeakness > 0 ? (w.count / maxWeakness) * 100 : 0}%`,
                            height: '100%',
                            borderRadius: 999,
                            background: w.axis === report.mostCommonWeakness ? 'var(--accent)' : 'rgba(240,168,48,0.45)',
                          }}
                        />
                      </div>
                      <span className="mono" style={{ width: 18, textAlign: 'right', fontSize: 11, color: 'var(--text-muted)' }}>
                        {w.count}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Next drill */}
            {report.drill && report.drillAxis && (
              <section
                data-testid="roll-drill"
                style={{
                  background: 'rgba(240,168,48,0.08)',
                  border: '1px solid rgba(240,168,48,0.3)',
                  borderRadius: 12,
                  padding: 12,
                }}
              >
                <div
                  className="mono"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 9.5,
                    fontWeight: 700,
                    letterSpacing: '0.1em',
                    color: 'var(--accent)',
                    marginBottom: 6,
                  }}
                >
                  <Target size={13} />
                  YOUR NEXT DRILL · {AXIS_LABELS[report.drillAxis].toUpperCase()}
                </div>
                <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.55, color: 'var(--text)' }}>{report.drill}</p>
              </section>
            )}

            <p
              className="mono"
              style={{ margin: '2px 0 8px', textAlign: 'center', fontSize: 9, lineHeight: 1.6, color: 'var(--text-dim)' }}
            >
              Computed on-device from your last {report.count} frames · 0 AI tokens
              {tasteTrained ? ' · ranked with your trained taste weights' : ''}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
