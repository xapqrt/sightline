import { useEffect, useState } from 'react';
import { runGpuBench, type GpuBenchReport } from '../lib/gpu/webgpuBench';

export function GpuBenchView() {
  const [report, setReport] = useState<GpuBenchReport | null>(null);

  useEffect(() => {
    let active = true;
    void runGpuBench(1024, 682).then((res) => {
      if (active) setReport(res);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div
      data-testid="gpu-bench-view"
      style={{
        minHeight: '100dvh',
        background: '#0a0a0b',
        color: '#f2f2f3',
        padding: 24,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        maxWidth: 640,
        margin: '0 auto',
      }}
    >
      <h1 style={{ fontSize: 16, letterSpacing: '0.08em', textTransform: 'uppercase', margin: 0 }}>
        Sightline · WebGPU Spike (?gpu=bench)
      </h1>
      {!report ? (
        <p style={{ color: '#a1a1aa', fontSize: 13 }}>Running 1024×682 reference benchmark…</p>
      ) : (
        <div
          style={{
            background: '#141417',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: 12,
            padding: 16,
            fontSize: 13,
            lineHeight: 1.7,
          }}
        >
          <div>Status: <strong>{report.available ? 'WebGPU Active' : 'WebGPU unavailable in this environment'}</strong></div>
          {report.reason && <div style={{ color: '#f0a830' }}>{report.reason}</div>}
          {report.adapterName && <div>Adapter: {report.adapterName}</div>}
          <div>Frame: {report.width}×{report.height}</div>
          <div>JS Reference: {report.jsMs.toFixed(2)} ms</div>
          <div>WGSL Compute: {report.gpuMs !== null ? `${report.gpuMs.toFixed(2)} ms` : 'not measured'}</div>
          <div>Max Channel Error: {report.maxChannelError !== null ? `${report.maxChannelError} / 255` : 'not measured'}</div>
        </div>
      )}
      <a href="/" style={{ color: '#f0a830', fontSize: 12 }}>← Back to Sightline</a>
    </div>
  );
}
