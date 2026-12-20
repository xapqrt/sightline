import type { GuideMode } from '../types';

export function CompositionGrid({ mode }: { mode: GuideMode }) {
  if (mode === 'off') return null;

  return (
    <svg
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 4,
      }}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
    >
      {mode === 'thirds' && (
        <g stroke="rgba(255,255,255,0.24)" strokeWidth="0.35" vectorEffect="non-scaling-stroke">
          <line x1="33.33" y1="0" x2="33.33" y2="100" />
          <line x1="66.66" y1="0" x2="66.66" y2="100" />
          <line x1="0" y1="33.33" x2="100" y2="33.33" />
          <line x1="0" y1="66.66" x2="100" y2="66.66" />
          <circle cx="33.33" cy="33.33" r="0.9" fill="rgba(255,255,255,0.4)" stroke="none" />
          <circle cx="66.66" cy="33.33" r="0.9" fill="rgba(255,255,255,0.4)" stroke="none" />
          <circle cx="33.33" cy="66.66" r="0.9" fill="rgba(255,255,255,0.4)" stroke="none" />
          <circle cx="66.66" cy="66.66" r="0.9" fill="rgba(255,255,255,0.4)" stroke="none" />
        </g>
      )}
      {mode === 'golden' && (
        <g stroke="rgba(240,168,48,0.34)" strokeWidth="0.35" vectorEffect="non-scaling-stroke">
          <line x1="38.2" y1="0" x2="38.2" y2="100" />
          <line x1="61.8" y1="0" x2="61.8" y2="100" />
          <line x1="0" y1="38.2" x2="100" y2="38.2" />
          <line x1="0" y1="61.8" x2="100" y2="61.8" />
        </g>
      )}
      {mode === 'cross' && (
        <g stroke="rgba(255,255,255,0.32)" strokeWidth="0.35" vectorEffect="non-scaling-stroke">
          <line x1="46" y1="50" x2="54" y2="50" />
          <line x1="50" y1="46" x2="50" y2="54" />
          <circle cx="50" cy="50" r="8" fill="none" strokeDasharray="1.5 1.5" />
        </g>
      )}
      {mode === 'diagonal' && (
        <g stroke="rgba(255,255,255,0.22)" strokeWidth="0.35" vectorEffect="non-scaling-stroke">
          <line x1="0" y1="0" x2="100" y2="100" />
          <line x1="100" y1="0" x2="0" y2="100" />
        </g>
      )}
    </svg>
  );
}
