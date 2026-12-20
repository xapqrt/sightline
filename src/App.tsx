import { useCallback, useEffect, useState } from 'react';
import type {
  BurstInfo,
  FrameCandidate,
  GeminiAnalysisResult,
  GeminiConfig,
  PhotoProject,
  PhotoSpecs,
  ShotReport,
} from './types';
import { createDefaultEdit } from './types';
import { deleteProject, listProjects, loadImageElement, makeThumbnail, saveProject } from './lib/storage';
import { loadGeminiConfig, saveGeminiConfig } from './lib/gemini';
import { renderEditedPhoto } from './lib/looks';
import { runAutoDevelop } from './lib/autoDevelop';
import { ViewfinderView } from './components/ViewfinderView';
import { EditorView } from './components/EditorView';
import { LibraryView } from './components/LibraryView';
import { GeminiSettingsModal } from './components/GeminiSettingsModal';

type Screen = 'viewfinder' | 'editor' | 'library';

export function App() {
  const [screen, setScreen] = useState<Screen>('viewfinder');
  const [projects, setProjects] = useState<PhotoProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [geminiConfig, setGeminiConfig] = useState<GeminiConfig>(() => loadGeminiConfig());
  const [showGeminiModal, setShowGeminiModal] = useState(false);

  useEffect(() => {
    listProjects().then((items) => setProjects(items));
  }, []);

  const handleSaveGeminiConfig = useCallback((next: GeminiConfig) => {
    setGeminiConfig(next);
    saveGeminiConfig(next);
  }, []);

  const handleCaptureComplete = useCallback(
    async (payload: {
      sourceDataUrl: string;
      width: number;
      height: number;
      specs: PhotoSpecs;
      frames: FrameCandidate[];
      activeFrameId: string | null;
      name: string;
      aiAnalysis: GeminiAnalysisResult | null;
      burst?: BurstInfo | null;
    }) => {
      const selectedFrame =
        payload.frames.find((f) => f.id === payload.activeFrameId) ?? payload.frames[0] ?? null;
      const edit = createDefaultEdit(selectedFrame?.rect, projects.length + 1);
      // Auto-level: apply the composition detector's suggested straighten (tiltDeg = −detectedTilt)
      // for the chosen frame. Users can adjust or reset it from the Frame tab.
      edit.straighten = selectedFrame?.tiltDeg ?? 0;
      let report: ShotReport | null = null;

      let thumbDataUrl = payload.sourceDataUrl;
      try {
        const img = await loadImageElement(payload.sourceDataUrl);
        // Sightline Auto-Develop first: pure local math, 0 AI tokens.
        // Analyses the frame, sets the filmic tone stack, sliders, look pick and Shot Report.
        const plan = runAutoDevelop(img, {
          suggestedFrames: payload.frames,
          activeFrameId: payload.activeFrameId,
        });
        if (plan) {
          edit.adjustments = { ...edit.adjustments, ...plan.adjustments };
          edit.develop = { ...edit.develop, ...plan.develop };
          edit.look = plan.look;
          edit.lookIntensity = plan.lookIntensity;
          report = plan.report;
        }

        // If Gemini already picked a look + caption, layer it on top
        if (payload.aiAnalysis && geminiConfig.autoGradeOnCapture) {
          edit.look = payload.aiAnalysis.recommendedLook;
          edit.lookIntensity = payload.aiAnalysis.recommendedIntensity;
          edit.caption = payload.aiAnalysis.suggestedCaption || '';
        }

        const rendered = renderEditedPhoto(img, edit, payload.specs, {
          maxEdge: 360,
          includeBorder: true,
        });
        thumbDataUrl = makeThumbnail(rendered, 360);
      } catch {
        // Fallback to raw source URL
      }

      const project: PhotoProject = {
        id: `sl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        createdAt: Date.now(),
        name: payload.name,
        sourceDataUrl: payload.sourceDataUrl,
        thumbDataUrl,
        width: payload.width,
        height: payload.height,
        specs: payload.specs,
        edit,
        suggestedFrames: payload.frames,
        activeFrameId: selectedFrame?.id ?? null,
        aiAnalysis: payload.aiAnalysis,
        report,
        burst: payload.burst ?? null,
      };

      setProjects((prev) => [project, ...prev]);
      setActiveProjectId(project.id);
      setScreen('editor');
      void saveProject(project);
    },
    [projects.length, geminiConfig.autoGradeOnCapture]
  );

  const handleSaveProject = useCallback((updated: PhotoProject) => {
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    void saveProject(updated);
  }, []);

  const handleDeleteProject = useCallback(
    (id: string) => {
      setProjects((prev) => prev.filter((p) => p.id !== id));
      if (activeProjectId === id) {
        setActiveProjectId(null);
        setScreen('library');
      }
      void deleteProject(id);
    },
    [activeProjectId]
  );

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  return (
    <main className="app-shell">
      {screen === 'viewfinder' && (
        <ViewfinderView
          libraryCount={projects.length}
          lastThumb={projects[0]?.thumbDataUrl ?? null}
          geminiConfig={geminiConfig}
          onOpenGeminiSettings={() => setShowGeminiModal(true)}
          onOpenLibrary={() => setScreen('library')}
          onCaptureComplete={handleCaptureComplete}
        />
      )}

      {screen === 'editor' && activeProject && (
        <EditorView
          project={activeProject}
          geminiConfig={geminiConfig}
          onOpenGeminiSettings={() => setShowGeminiModal(true)}
          onBack={() => setScreen('viewfinder')}
          onSaveProject={handleSaveProject}
        />
      )}

      {screen === 'library' && (
        <LibraryView
          projects={projects}
          onBack={() => setScreen('viewfinder')}
          onSelect={(proj) => {
            setActiveProjectId(proj.id);
            setScreen('editor');
          }}
          onDelete={handleDeleteProject}
        />
      )}

      {showGeminiModal && (
        <GeminiSettingsModal
          config={geminiConfig}
          onSave={handleSaveGeminiConfig}
          onClose={() => setShowGeminiModal(false)}
        />
      )}
    </main>
  );
}

export default App;
