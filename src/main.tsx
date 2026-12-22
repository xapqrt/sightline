import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { GpuBenchView } from './components/GpuBenchView.tsx';

const isGpuBench =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('gpu') === 'bench';

createRoot(document.getElementById('root')!).render(
  <StrictMode>{isGpuBench ? <GpuBenchView /> : <App />}</StrictMode>
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore SW registration failure in restricted environments
    });
  });
}
