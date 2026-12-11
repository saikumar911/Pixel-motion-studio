import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  Clock,
  FileImage,
  FolderOpen,
  Grid,
  Layers,
  Plug,
  Plus,
  RotateCcw,
  Settings,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  deleteProjectFromDB,
  listProjectsFromDB,
  loadAutosaveBackup,
  loadProjectFromDB,
  type SavedProjectMeta,
} from '../engine/persistence';
import { useStudioStore } from '../store/useStudioStore';
import type { PixelMotionProject } from '../types/studio';

export const HomeScreen: React.FC = () => {
  const {
    loadExampleProject,
    openProject,
    setModal,
    setPendingImportFiles,
    preferences,
    updatePreferences,
    setToast,
  } = useStudioStore();

  const [recentProjects, setRecentProjects] = useState<SavedProjectMeta[]>([]);
  const [autosaveInfo, setAutosaveInfo] = useState<{ savedAt: number; project: PixelMotionProject } | null>(null);

  const openProjInputRef = useRef<HTMLInputElement>(null);
  const importImgInputRef = useRef<HTMLInputElement>(null);
  const importSheetInputRef = useRef<HTMLInputElement>(null);

  const refreshLibrary = async () => {
    const [list, backup] = await Promise.all([listProjectsFromDB(), loadAutosaveBackup()]);
    setRecentProjects(list);
    setAutosaveInfo(backup);
  };

  useEffect(() => {
    refreshLibrary();
  }, []);

  const handleOpenPixelMotionFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as PixelMotionProject;
      if (!parsed.settings || !parsed.objects) throw new Error('Invalid .pixelmotion file');
      openProject(parsed);
    } catch {
      setToast('Could not parse .pixelmotion project file.');
    }
    e.target.value = '';
  };

  const handleImportFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    loadExampleProject('knight');
    setPendingImportFiles(files);
    setModal('importWizardOpen', true);
    e.target.value = '';
  };

  return (
    <div className="min-h-screen w-full bg-[var(--pm-bg-main)] text-[var(--pm-text-primary)] flex flex-col">
      {/* Top Header */}
      <header className="h-14 border-b border-[var(--pm-border)] bg-[var(--pm-bg-panel)] px-6 flex items-center justify-between gap-8 shrink-0">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <div className="w-7 h-7 rounded bg-[#8B79FF] flex items-center justify-center text-white font-bold text-sm">
            PM
          </div>
          <span className="text-base font-semibold tracking-tight">PixelMotion Studio</span>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm text-[var(--pm-text-secondary)]">
          <button
            type="button"
            onClick={() => setModal('newProjectOpen', true)}
            className="hover:text-[var(--pm-text-primary)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            New Canvas
          </button>
          <button
            type="button"
            onClick={() => openProjInputRef.current?.click()}
            className="hover:text-[var(--pm-text-primary)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open File
          </button>
          <button
            type="button"
            onClick={() => importImgInputRef.current?.click()}
            className="hover:text-[var(--pm-text-primary)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Import Image
          </button>
          <button
            type="button"
            onClick={() => setModal('settingsOpen', true)}
            className="hover:text-[var(--pm-text-primary)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Preferences
          </button>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setModal('mcpModalOpen', true)}
            className="px-3 py-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#38C9B0] text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plug className="w-3.5 h-3.5 text-[#38C9B0]" />
            Connect AI (MCP)
          </button>
          <button
            type="button"
            onClick={() => setModal('newProjectOpen', true)}
            className="px-4 py-1.5 rounded bg-[#8B79FF] hover:bg-[#7A66F5] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Project
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column: Actions & Recovery */}
        <section className="lg:col-span-4 flex flex-col gap-6">
          <div className="bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] rounded-lg p-5">
            <h1 className="text-lg font-semibold mb-1">Start Creating</h1>
            <p className="text-xs text-[var(--pm-text-secondary)] mb-4">
              Local-first 2D/3D pixel art, bone rigging, shaders, and animation suite.
            </p>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => setModal('newProjectOpen', true)}
                className="w-full px-3.5 py-2.5 rounded bg-[#8B79FF] hover:bg-[#7A66F5] text-white text-sm font-medium flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                New Project
              </button>
              <button
                type="button"
                onClick={() => openProjInputRef.current?.click()}
                className="w-full px-3.5 py-2 rounded bg-[var(--pm-bg-secondary)] hover:border-[#8B79FF] border border-[var(--pm-border)] text-sm font-medium flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <FolderOpen className="w-4 h-4 text-[#8B79FF]" />
                Open Project (.pixelmotion / .pixemotion)
              </button>
              <button
                type="button"
                onClick={() => importImgInputRef.current?.click()}
                className="w-full px-3.5 py-2 rounded bg-[var(--pm-bg-secondary)] hover:border-[#8B79FF] border border-[var(--pm-border)] text-sm font-medium flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <FileImage className="w-4 h-4 text-[#38C9B0]" />
                Import Image / GIF / 3D Model
              </button>
              <button
                type="button"
                onClick={() => importSheetInputRef.current?.click()}
                className="w-full px-3.5 py-2 rounded bg-[var(--pm-bg-secondary)] hover:border-[#8B79FF] border border-[var(--pm-border)] text-sm font-medium flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Grid className="w-4 h-4 text-[#38C9B0]" />
                Open Spritesheet Slicer
              </button>
              <button
                type="button"
                onClick={() => setModal('settingsOpen', true)}
                className="w-full px-3.5 py-2 rounded bg-[var(--pm-bg-secondary)] hover:border-[#8B79FF] border border-[var(--pm-border)] text-sm font-medium flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Settings className="w-4 h-4 text-[var(--pm-text-secondary)]" />
                Application Settings
              </button>
            </div>
          </div>

          {/* Recovery Panel */}
          <div className="bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] rounded-lg p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold">Recover Previous Work</h2>
              <button
                type="button"
                onClick={() => updatePreferences({ theme: preferences.theme === 'dark' ? 'light' : 'dark' })}
                className="text-xs text-[#8B79FF] hover:underline cursor-pointer"
              >
                {preferences.theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
              </button>
            </div>
            {autosaveInfo ? (
              <div className="flex items-center justify-between gap-3 p-3 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)]">
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate">{autosaveInfo.project.settings.name}</div>
                  <div className="text-[11px] text-[var(--pm-text-secondary)] tabular-nums">
                    Autosaved {new Date(autosaveInfo.savedAt).toLocaleTimeString()} · {autosaveInfo.project.settings.width}×{autosaveInfo.project.settings.height}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openProject(autosaveInfo.project)}
                  className="px-3 py-1.5 rounded bg-[#38C9B0] text-[#141414] text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Recover
                </button>
              </div>
            ) : (
              <p className="text-xs text-[var(--pm-text-secondary)]">
                No autosave snapshot recorded yet. Work is automatically backed up locally as you edit.
              </p>
            )}
          </div>
        </section>

        {/* Right Column: Example Projects & Recent Library */}
        <section className="lg:col-span-8 flex flex-col gap-6">
          {/* Example Projects */}
          <div className="bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] rounded-lg p-5">
            <h2 className="text-sm font-semibold mb-1">Example Projects</h2>
            <p className="text-xs text-[var(--pm-text-secondary)] mb-4">
              Explore skeletal bone rigging, two-bone IK, mesh deformation, pixel shaders, and 3D multidirectional turntables.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <button
                type="button"
                onClick={() => loadExampleProject('knight')}
                className="text-left p-4 rounded-md bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#8B79FF] transition-colors flex flex-col gap-2 cursor-pointer"
              >
                <div className="w-9 h-9 rounded bg-[#8B79FF]/15 text-[#8B79FF] flex items-center justify-center">
                  <Layers className="w-5 h-5" />
                </div>
                <div className="text-sm font-semibold">Knight Rig & Combat</div>
                <div className="text-xs text-[var(--pm-text-secondary)] leading-relaxed">
                  128×128 · 7-bone skeleton, two-bone arm IK, bound torso mesh, 2D torch light, fire particles, Idle/Walk/Attack clips.
                </div>
              </button>

              <button
                type="button"
                onClick={() => loadExampleProject('mecha')}
                className="text-left p-4 rounded-md bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#38C9B0] transition-colors flex flex-col gap-2 cursor-pointer"
              >
                <div className="w-9 h-9 rounded bg-[#38C9B0]/15 text-[#38C9B0] flex items-center justify-center">
                  <Box className="w-5 h-5" />
                </div>
                <div className="text-sm font-semibold">Mecha 3D Turntable</div>
                <div className="text-xs text-[var(--pm-text-secondary)] leading-relaxed">
                  3D PBR composite model with real-time pixelation, edge outlines, dithering, and 8-direction spritesheet generator.
                </div>
              </button>

              <button
                type="button"
                onClick={() => loadExampleProject('shrine')}
                className="text-left p-4 rounded-md bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#8B79FF] transition-colors flex flex-col gap-2 cursor-pointer"
              >
                <div className="w-9 h-9 rounded bg-[#8B79FF]/15 text-[#8B79FF] flex items-center justify-center">
                  <Sliders className="w-5 h-5" />
                </div>
                <div className="text-sm font-semibold">Island Shrine & Dither</div>
                <div className="text-xs text-[var(--pm-text-secondary)] leading-relaxed">
                  160×160 · Deterministic Bayer 4×4 dithering, Endesga 32 palette indexation, water distortion, and split comparison.
                </div>
              </button>
            </div>
          </div>

          {/* Recent Projects */}
          <div className="bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] rounded-lg p-5 flex-1">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold">Recent Projects & Files</h2>
              <span className="text-xs text-[var(--pm-text-secondary)] tabular-nums">
                {recentProjects.length} saved locally
              </span>
            </div>

            {recentProjects.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-[var(--pm-border)] rounded-md">
                <Sparkles className="w-6 h-6 mx-auto mb-2 text-[var(--pm-text-secondary)]" />
                <div className="text-sm font-medium mb-1">No Saved Projects Yet</div>
                <p className="text-xs text-[var(--pm-text-secondary)] mb-4">
                  Create a new project or open an example above and press Ctrl+S to save it to IndexedDB.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--pm-border)]">
                {recentProjects.map((item) => (
                  <div
                    key={item.id}
                    className="py-2.5 flex items-center justify-between gap-4"
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        const loaded = await loadProjectFromDB(item.id);
                        if (loaded) openProject(loaded);
                      }}
                      className="flex-1 text-left flex items-center gap-3 hover:text-[#8B79FF] transition-colors cursor-pointer"
                    >
                      <Clock className="w-4 h-4 text-[var(--pm-text-secondary)] shrink-0" />
                      <div>
                        <div className="text-sm font-medium">{item.name}</div>
                        <div className="text-xs text-[var(--pm-text-secondary)] tabular-nums">
                          {item.type.toUpperCase()} · {item.width}×{item.height} · Updated {new Date(item.updatedAt).toLocaleString()}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${item.name}`}
                      onClick={async () => {
                        await deleteProjectFromDB(item.id);
                        refreshLibrary();
                      }}
                      className="p-1.5 rounded text-[var(--pm-text-secondary)] hover:text-red-400 hover:bg-[var(--pm-bg-secondary)] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>

      <input
        ref={openProjInputRef}
        type="file"
        accept=".pixelmotion,.pixemotion,.json"
        className="hidden"
        onChange={handleOpenPixelMotionFile}
      />
      <input
        ref={importImgInputRef}
        type="file"
        multiple
        accept=".png,.jpg,.jpeg,.bmp,.webp,.svg,.gif,.ase,.aseprite,.glb,.gltf,.obj"
        className="hidden"
        onChange={handleImportFiles}
      />
      <input
        ref={importSheetInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={handleImportFiles}
      />
    </div>
  );
};
