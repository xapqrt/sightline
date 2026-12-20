import { useState } from 'react';
import { CheckCircle2, KeyRound, Sparkles, X, AlertCircle, Loader2, ExternalLink } from 'lucide-react';
import type { GeminiConfig } from '../types';
import { GEMINI_MODELS, testGeminiConnection } from '../lib/gemini';

interface GeminiSettingsModalProps {
  config: GeminiConfig;
  onSave: (next: GeminiConfig) => void;
  onClose: () => void;
}

export function GeminiSettingsModal({ config, onSave, onClose }: GeminiSettingsModalProps) {
  const [apiKey, setApiKey] = useState(config.apiKey);
  const [model, setModel] = useState(config.model);
  const [autoGradeOnCapture, setAutoGradeOnCapture] = useState(config.autoGradeOnCapture);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testGeminiConnection({ apiKey, model, autoGradeOnCapture });
    setTestResult(res);
    setTesting(false);
  };

  const handleSave = () => {
    onSave({ apiKey: apiKey.trim(), model, autoGradeOnCapture });
    onClose();
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: 'rgba(0,0,0,0.74)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 520,
          background: '#131316',
          borderTopLeftRadius: 20,
          borderTopRightRadius: 20,
          border: '1px solid var(--border-strong)',
          borderBottom: 'none',
          padding: '18px 18px calc(env(safe-area-inset-bottom) + 20px)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          boxShadow: '0 -20px 60px rgba(0,0,0,0.75)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={17} color="var(--accent)" />
            <span style={{ fontSize: 15, fontWeight: 700, letterSpacing: '0.02em' }}>
              Gemini Vision AI
            </span>
            <span
              className="mono"
              style={{
                fontSize: 9,
                padding: '2px 6px',
                borderRadius: 4,
                background: 'var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              FREE TIER
            </span>
          </div>
          <button
            onClick={onClose}
            style={{ width: 30, height: 30, borderRadius: 8, display: 'grid', placeItems: 'center', color: 'var(--text-muted)' }}
          >
            <X size={18} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--text-muted)' }}>
          Pair Sightline with your free Google AI Studio key for real multimodal{' '}
          <strong style={{ color: 'var(--text)' }}>Auto-Frame</strong>,{' '}
          <strong style={{ color: 'var(--text)' }}>Camera Direction</strong>, and{' '}
          <strong style={{ color: 'var(--text)' }}>AI Film Grading</strong>. Stored only on this device.
        </p>

        {/* API Key input */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', letterSpacing: '0.08em' }}>
              API KEY
            </label>
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
              style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--accent)', textDecoration: 'none' }}
            >
              Get free key <ExternalLink size={11} />
            </a>
          </div>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <KeyRound size={14} color="var(--text-dim)" style={{ position: 'absolute', left: 11 }} />
            <input
              type="password"
              placeholder="AIzaSy..."
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                setTestResult(null);
              }}
              style={{
                width: '100%',
                padding: '10px 12px 10px 34px',
                borderRadius: 10,
                background: 'var(--bg)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text)',
                fontSize: 13,
                fontFamily: 'var(--font-mono)',
                outline: 'none',
              }}
            />
          </div>
        </div>

        {/* Model selector */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', letterSpacing: '0.08em' }}>
            VISION MODEL
          </label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {GEMINI_MODELS.map((m) => {
              const active = model === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => {
                    setModel(m.id);
                    setTestResult(null);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '9px 12px',
                    borderRadius: 10,
                    background: active ? 'var(--accent-soft)' : 'var(--bg)',
                    border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                    fontSize: 12,
                    fontWeight: active ? 600 : 500,
                    color: active ? 'var(--accent)' : 'var(--text)',
                  }}
                >
                  <span>{m.label}</span>
                  <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                    {m.id}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Auto-grade toggle */}
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 12px',
            borderRadius: 10,
            background: 'var(--bg)',
            border: '1px solid var(--border)',
            fontSize: 12,
            cursor: 'pointer',
          }}
        >
          <span>Auto-apply AI film look & caption on capture</span>
          <input
            type="checkbox"
            checked={autoGradeOnCapture}
            onChange={(e) => setAutoGradeOnCapture(e.target.checked)}
          />
        </label>

        {testResult && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '9px 12px',
              borderRadius: 10,
              fontSize: 12,
              background: testResult.ok ? 'rgba(74,222,128,0.12)' : 'rgba(248,113,113,0.12)',
              border: `1px solid ${testResult.ok ? 'rgba(74,222,128,0.4)' : 'rgba(248,113,113,0.4)'}`,
              color: testResult.ok ? 'var(--good)' : 'var(--danger)',
            }}
          >
            {testResult.ok ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{testResult.message}</span>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
          <button
            onClick={handleTest}
            disabled={testing || !apiKey.trim()}
            style={{
              flex: 1,
              padding: '11px 0',
              borderRadius: 11,
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border-strong)',
              fontSize: 13,
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            {testing && <Loader2 size={14} style={{ animation: 'spin 0.8s linear infinite' }} />}
            Test Key
          </button>
          <button
            onClick={handleSave}
            style={{
              flex: 1.4,
              padding: '11px 0',
              borderRadius: 11,
              background: 'var(--accent)',
              color: '#080809',
              fontSize: 13,
              fontWeight: 700,
            }}
          >
            Save & Use
          </button>
        </div>
      </div>
    </div>
  );
}
