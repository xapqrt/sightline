import { ArrowLeft, Trash2, Images } from 'lucide-react';
import type { PhotoProject } from '../types';
import { getLookPreset } from '../lib/looks';

interface LibraryViewProps {
  projects: PhotoProject[];
  onBack: () => void;
  onSelect: (project: PhotoProject) => void;
  onDelete: (id: string) => void;
}

export function LibraryView({ projects, onBack, onSelect, onDelete }: LibraryViewProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg)' }}>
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
        <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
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
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
            {projects.map((p) => {
              const look = getLookPreset(p.edit.look);
              return (
                <div
                  key={p.id}
                  style={{
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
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
                    {p.report && (
                      <span
                        className="mono"
                        title={`Shot Report · ${p.report.overall}/100`}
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
                          border: `1px solid ${p.report.overall >= 85 ? 'var(--good)' : p.report.overall >= 70 ? 'var(--accent)' : 'var(--danger)'}`,
                          color:
                            p.report.overall >= 85
                              ? 'var(--good)'
                              : p.report.overall >= 70
                                ? 'var(--accent)'
                                : 'var(--danger)',
                        }}
                      >
                        {p.report.overall}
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
    </div>
  );
}
