import React, { useState } from 'react';
import { X } from 'lucide-react';
import { createEmptyProject } from '../engine/presets';
import { useStudioStore } from '../store/useStudioStore';
import type { ProjectType } from '../types/studio';

const DIMENSION_PRESETS = [
  { label: '16 × 16', w: 16, h: 16 },
  { label: '32 × 32', w: 32, h: 32 },
  { label: '64 × 64', w: 64, h: 64 },
  { label: '128 × 128', w: 128, h: 128 },
  { label: '256 × 256', w: 256, h: 256 },
  { label: '512 × 512', w: 512, h: 512 },
  { label: '1920 × 1080', w: 1920, h: 1080 },
];

export const NewProjectModal: React.FC = () => {
  const { newProjectOpen, setModal, openProject, preferences } = useStudioStore();
  const [name, setName] = useState('New Pixel Character');
  const [width, setWidth] = useState(128);
  const [height, setHeight] = useState(128);
  const [projectType, setProjectType] = useState<ProjectType>('2d');
  const [transparentBg, setTransparentBg] = useState(true);
  const [bgColor, setBgColor] = useState('#181920');
  const [fps, setFps] = useState(preferences.defaultFps || 12);
  const [pixelResolution, setPixelResolution] = useState(128);
  const [gridEnabled, setGridEnabled] = useState(true);
  const [gridSize, setGridSize] = useState(preferences.defaultGridSize || 8);

  if (!newProjectOpen) return null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const w = Math.max(8, Math.min(4096, Number(width) || 128));
    const h = Math.max(8, Math.min(4096, Number(height) || 128));
    const proj = createEmptyProject({
      name: name.trim() || 'Untitled Project',
      width: w,
      height: h,
      backgroundColor: bgColor,
      transparentBackground: transparentBg,
      type: projectType,
      fps: Math.max(1, Math.min(120, Number(fps) || 12)),
      pixelResolution: Math.max(8, Number(pixelResolution) || w),
      gridEnabled,
      gridSize: Math.max(1, Number(gridSize) || 8),
    });
    openProject(proj, projectType === '3d' ? '3d' : '2d');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Create New Project"
        className="w-full max-w-xl bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] rounded-lg shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[var(--pm-border)] flex items-center justify-between">
          <h2 className="text-sm font-semibold">New Project</h2>
          <button
            type="button"
            aria-label="Close New Project Dialog"
            onClick={() => setModal('newProjectOpen', false)}
            className="p-1 rounded hover:bg-[var(--pm-bg-secondary)] text-[var(--pm-text-secondary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="p-5 flex flex-col gap-4 text-xs">
          <div>
            <label htmlFor="np-name" className="block text-[var(--pm-text-secondary)] mb-1">
              Project Name
            </label>
            <input
              id="np-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] focus:outline-none focus:border-[#8B79FF]"
            />
          </div>

          <div>
            <div className="text-[var(--pm-text-secondary)] mb-1.5">Dimension Presets</div>
            <div className="grid grid-cols-4 gap-1.5">
              {DIMENSION_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setWidth(p.w);
                    setHeight(p.h);
                    setPixelResolution(p.w);
                  }}
                  className={`px-2 py-1.5 rounded border text-center tabular-nums cursor-pointer transition-colors ${
                    width === p.w && height === p.h
                      ? 'bg-[#8B79FF]/20 border-[#8B79FF] text-[#8B79FF] font-semibold'
                      : 'bg-[var(--pm-bg-secondary)] border-[var(--pm-border)] hover:border-[#8B79FF]/60'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="np-w" className="block text-[var(--pm-text-secondary)] mb-1">Width (px)</label>
              <input
                id="np-w"
                type="number"
                min={8}
                max={4096}
                value={width}
                onChange={(e) => setWidth(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="np-h" className="block text-[var(--pm-text-secondary)] mb-1">Height (px)</label>
              <input
                id="np-h"
                type="number"
                min={8}
                max={4096}
                value={height}
                onChange={(e) => setHeight(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="np-fps" className="block text-[var(--pm-text-secondary)] mb-1">Default FPS</label>
              <input
                id="np-fps"
                type="number"
                min={1}
                max={120}
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="np-res" className="block text-[var(--pm-text-secondary)] mb-1">Pixel Res</label>
              <input
                id="np-res"
                type="number"
                min={8}
                max={1024}
                value={pixelResolution}
                onChange={(e) => setPixelResolution(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="text-[var(--pm-text-secondary)] mb-1.5">Project Type</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['2d', '3d', 'mixed'] as ProjectType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setProjectType(t)}
                    className={`py-1.5 rounded border uppercase font-medium cursor-pointer ${
                      projectType === t
                        ? 'bg-[#8B79FF]/20 border-[#8B79FF] text-[#8B79FF]'
                        : 'bg-[var(--pm-bg-secondary)] border-[var(--pm-border)]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[var(--pm-text-secondary)] mb-1.5">Background</div>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={transparentBg}
                    onChange={(e) => setTransparentBg(e.target.checked)}
                  />
                  <span>Transparent</span>
                </label>
                {!transparentBg && (
                  <input
                    type="color"
                    aria-label="Background Color"
                    value={bgColor}
                    onChange={(e) => setBgColor(e.target.value)}
                    className="w-8 h-7 rounded border border-[var(--pm-border)] bg-transparent cursor-pointer"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1 border-t border-[var(--pm-border)]">
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={gridEnabled}
                  onChange={(e) => setGridEnabled(e.target.checked)}
                />
                <span>Show Pixel Grid</span>
              </label>
              <label className="flex items-center gap-1.5">
                <span className="text-[var(--pm-text-secondary)]">Grid Size</span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={gridSize}
                  onChange={(e) => setGridSize(Number(e.target.value))}
                  className="w-14 px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
                />
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setModal('newProjectOpen', false)}
                className="px-3.5 py-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded bg-[#8B79FF] hover:bg-[#7A66F5] text-white font-semibold cursor-pointer"
              >
                Create Project
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
