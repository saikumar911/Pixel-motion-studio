import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import {
  exportAnimatedGif,
  exportPngImage,
  exportProjectFile,
  exportSpritesheetBundle,
  renderSceneFrameToCanvas,
} from '../engine/exporters';
import { useStudioStore } from '../store/useStudioStore';

export const ExportModal: React.FC = () => {
  const { exportOpen, setModal, project, currentFrame, selectedIds, setToast } = useStudioStore();
  const [format, setFormat] = useState<'png' | 'gif' | 'spritesheet' | 'project'>('spritesheet');
  const [projectExt, setProjectExt] = useState<'pixelmotion' | 'pixemotion'>('pixelmotion');
  const [filename, setFilename] = useState('pixelmotion_asset');
  const [scale, setScale] = useState(2);
  const [transparent, setTransparent] = useState(true);
  const [bgColor, setBgColor] = useState('#141414');
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [fps, setFps] = useState(12);
  const [loop, setLoop] = useState(true);
  const [cols, setCols] = useState(6);
  const [margin, setMargin] = useState(0);
  const [padding, setPadding] = useState(2);
  const [includeJson, setIncludeJson] = useState(true);
  const [separateAnims, setSeparateAnims] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [exporting, setExporting] = useState(false);

  const activeClip = project?.animations.find((a) => a.id === project.activeAnimationId) || project?.animations[0];

  useEffect(() => {
    if (!exportOpen || !project) return;
    setFilename(project.settings.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '_') || 'asset');
    setFps(activeClip?.fps || project.settings.fps);
    let cancelled = false;
    renderSceneFrameToCanvas(project, currentFrame, activeClip, {
      transparent,
      backgroundColor: bgColor,
      scale: 2,
      onlyObjectIds: selectedOnly && selectedIds.length > 0 ? new Set(selectedIds) : undefined,
    }).then((c) => {
      if (!cancelled) setPreviewUrl(c.toDataURL('image/png'));
    });
    return () => {
      cancelled = true;
    };
  }, [exportOpen, project, currentFrame, transparent, bgColor, selectedOnly]);

  if (!exportOpen || !project) return null;

  const handleDownload = async () => {
    setExporting(true);
    try {
      if (format === 'project') {
        exportProjectFile(project, projectExt, filename);
      } else if (format === 'png') {
        await exportPngImage(project, currentFrame, activeClip, {
          filename,
          scale,
          transparent,
          backgroundColor: bgColor,
          selectedOnlyIds: selectedOnly && selectedIds.length > 0 ? new Set(selectedIds) : undefined,
          applyCamera: true,
        });
      } else if (format === 'gif' && activeClip) {
        await exportAnimatedGif(project, activeClip, {
          filename,
          fps,
          startFrame: 0,
          endFrame: activeClip.durationFrames,
          scale,
          transparent,
          backgroundColor: bgColor,
          loop,
        });
      } else if (format === 'spritesheet') {
        await exportSpritesheetBundle(project, {
          filename,
          scale,
          cols,
          margin,
          padding,
          transparent,
          backgroundColor: bgColor,
          includeJson,
          clips: project.animations,
          separateAnimations: separateAnims,
        });
      }
      setToast(`Exported ${format.toUpperCase()} successfully`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export Assets"
        className="w-full max-w-2xl bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] rounded-lg shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-5 py-3.5 border-b border-[var(--pm-border)] flex items-center justify-between">
          <h2 className="text-sm font-semibold">Export Game-Ready Assets</h2>
          <button type="button" onClick={() => setModal('exportOpen', false)} className="p-1 rounded hover:bg-[var(--pm-bg-secondary)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Left Preview */}
          <div className="md:col-span-5 flex flex-col gap-2">
            <div className="aspect-square rounded bg-[#141414] border border-[var(--pm-border)] flex items-center justify-center p-3">
              {previewUrl && <img src={previewUrl} alt="Export Preview" className="max-w-full max-h-full object-contain pixelated" />}
            </div>
            <div className="text-[11px] text-[var(--pm-text-secondary)] font-mono-tabular text-center">
              Output: {project.settings.width * scale}×{project.settings.height * scale} px ({scale}× scale)
            </div>
          </div>

          {/* Right Configuration */}
          <div className="md:col-span-7 flex flex-col gap-3">
            <div className="grid grid-cols-4 gap-1.5">
              {([
                { id: 'png', label: 'PNG Image' },
                { id: 'gif', label: 'GIF Anim' },
                { id: 'spritesheet', label: 'Spritesheet' },
                { id: 'project', label: '.pixelmotion' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFormat(tab.id)}
                  className={`py-1.5 rounded border font-medium cursor-pointer ${
                    format === tab.id ? 'bg-[#8B79FF] text-white border-[#8B79FF]' : 'bg-[var(--pm-bg-secondary)] border-[var(--pm-border)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[var(--pm-text-secondary)]">Filename</span>
                <input type="text" value={filename} onChange={(e) => setFilename(e.target.value)} className="px-2.5 py-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)]" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[var(--pm-text-secondary)]">Export Scale</span>
                <select value={scale} onChange={(e) => setScale(Number(e.target.value))} className="px-2.5 py-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums">
                  {[1, 2, 3, 4, 6, 8].map((s) => (
                    <option key={s} value={s}>{s}× ({project.settings.width * s}×{project.settings.height * s})</option>
                  ))}
                </select>
              </label>
            </div>

            {format === 'project' ? (
              <div className="flex flex-col gap-2">
                <span className="text-[var(--pm-text-secondary)]">Project File Extension</span>
                <div className="grid grid-cols-2 gap-2">
                  {(['pixelmotion', 'pixemotion'] as const).map((ext) => (
                    <button
                      key={ext}
                      type="button"
                      onClick={() => setProjectExt(ext)}
                      className={`py-1.5 px-2.5 rounded border font-mono-tabular cursor-pointer ${
                        projectExt === ext
                          ? 'bg-[#38C9B0]/20 border-[#38C9B0] text-[#38C9B0] font-semibold'
                          : 'bg-[var(--pm-bg-secondary)] border-[var(--pm-border)]'
                      }`}
                    >
                      .{ext}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} />
                  <span>Transparent Background</span>
                </label>
                {!transparent && (
                  <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="w-7 h-6 rounded border border-[var(--pm-border)] bg-transparent" />
                )}
              </div>
            )}

            {format === 'png' && (
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={selectedOnly} onChange={(e) => setSelectedOnly(e.target.checked)} />
                <span>Export Selected Objects Only</span>
              </label>
            )}

            {format === 'gif' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[var(--pm-text-secondary)]">GIF FPS</span>
                  <input type="number" min={1} max={60} value={fps} onChange={(e) => setFps(Number(e.target.value) || 12)} className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums" />
                </label>
                <label className="flex items-center gap-2 pt-4 cursor-pointer">
                  <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />
                  <span>Loop Forever</span>
                </label>
              </div>
            )}

            {format === 'spritesheet' && (
              <div className="flex flex-col gap-2.5">
                <div className="grid grid-cols-3 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[var(--pm-text-secondary)]">Columns</span>
                    <input type="number" min={1} max={64} value={cols} onChange={(e) => setCols(Number(e.target.value) || 4)} className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[var(--pm-text-secondary)]">Margin (px)</span>
                    <input type="number" min={0} max={32} value={margin} onChange={(e) => setMargin(Number(e.target.value) || 0)} className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[var(--pm-text-secondary)]">Padding (px)</span>
                    <input type="number" min={0} max={32} value={padding} onChange={(e) => setPadding(Number(e.target.value) || 0)} className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums" />
                  </label>
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={includeJson} onChange={(e) => setIncludeJson(e.target.checked)} />
                  <span>Include JSON Metadata (ZIP bundle)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={separateAnims} onChange={(e) => setSeparateAnims(e.target.checked)} />
                  <span>Separate Spritesheet per Animation</span>
                </label>
              </div>
            )}

            <div className="mt-auto pt-3 border-t border-[var(--pm-border)] flex justify-end gap-2">
              <button type="button" onClick={() => setModal('exportOpen', false)} className="px-3.5 py-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] cursor-pointer">
                Close
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={handleDownload}
                className="px-4 py-1.5 rounded bg-[#8B79FF] hover:bg-[#7A66F5] text-white font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {exporting ? 'Exporting...' : `Download ${format === 'project' ? `.${projectExt}` : format.toUpperCase()}`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
