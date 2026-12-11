import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  detectSpritesheetGrid,
  importGifFile,
  importStaticImageFile,
  parseAsepriteFile,
  sliceSpritesheet,
} from '../engine/importers';
import { useStudioStore } from '../store/useStudioStore';
import type { AnimatedFrameData } from '../types/studio';

export const ImportWizardModal: React.FC = () => {
  const {
    importWizardOpen,
    pendingImportFiles,
    project,
    setModal,
    setPendingImportFiles,
    addSceneNode,
    setWorkspaceMode,
    setToast,
  } = useStudioStore();

  const [mode, setMode] = useState<'image' | 'sequence' | 'spritesheet' | 'gif' | 'aseprite' | 'model3d'>('image');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [frames, setFrames] = useState<AnimatedFrameData[]>([]);
  const [aseInfo, setAseInfo] = useState<{ layers: string[]; tags: string[]; note?: string } | null>(null);
  const [sheetOpts, setSheetOpts] = useState({
    frameWidth: 32,
    frameHeight: 32,
    cols: 4,
    rows: 1,
    margin: 0,
    padding: 0,
    order: 'row-major' as 'row-major' | 'col-major',
  });
  const [multiImportAsSequence, setMultiImportAsSequence] = useState(true);

  useEffect(() => {
    if (!importWizardOpen || pendingImportFiles.length === 0) return;
    let cancelled = false;

    const analyze = async () => {
      const first = pendingImportFiles[0];
      const ext = first.name.split('.').pop()?.toLowerCase() || '';

      if (ext === 'glb' || ext === 'gltf' || ext === 'obj') {
        setMode('model3d');
        return;
      }

      if (ext === 'gif') {
        setMode('gif');
        const decoded = await importGifFile(first);
        if (!cancelled) {
          setFrames(decoded.frames);
          setPreviewUrl(decoded.frames[0]?.dataUrl || '');
        }
        return;
      }

      if (ext === 'ase' || ext === 'aseprite') {
        setMode('aseprite');
        try {
          const parsed = await parseAsepriteFile(first);
          if (!cancelled) {
            setFrames(parsed.frames);
            setPreviewUrl(parsed.frames[0]?.dataUrl || '');
            setAseInfo({
              layers: parsed.layers.map((l) => l.name),
              tags: parsed.tags.map((t) => `${t.name} (${t.from}-${t.to})`),
              note: parsed.supportedNote,
            });
          }
        } catch (err) {
          setToast(err instanceof Error ? err.message : 'Failed to parse Aseprite file');
        }
        return;
      }

      if (pendingImportFiles.length > 1) {
        setMode('sequence');
        const decoded = await Promise.all(pendingImportFiles.map(importStaticImageFile));
        if (!cancelled) {
          setFrames(decoded.map((d, i) => ({ id: `seq_${i}`, dataUrl: d.dataUrl, durationMs: 100 })));
          setPreviewUrl(decoded[0]?.dataUrl || '');
        }
        return;
      }

      const decoded = await importStaticImageFile(first);
      if (!cancelled) {
        setMode('image');
        setPreviewUrl(decoded.dataUrl);
        const auto = await detectSpritesheetGrid(decoded.dataUrl);
        setSheetOpts((prev) => ({
          ...prev,
          frameWidth: auto.frameWidth,
          frameHeight: auto.frameHeight,
          cols: auto.cols,
          rows: auto.rows,
        }));
      }
    };

    analyze();
    return () => {
      cancelled = true;
    };
  }, [importWizardOpen, pendingImportFiles]);

  if (!importWizardOpen || !project) return null;

  const closeWizard = () => {
    setModal('importWizardOpen', false);
    setPendingImportFiles([]);
    setFrames([]);
    setAseInfo(null);
  };

  const handleConfirmImport = async () => {
    const cx = project.settings.width / 2;
    const cy = project.settings.height / 2;
    const baseName = pendingImportFiles[0]?.name.replace(/\.[^.]+$/, '') || 'Imported';

    if (mode === 'model3d') {
      const file = pendingImportFiles[0];
      const ext = file.name.split('.').pop()?.toLowerCase();
      const reader = new FileReader();
      reader.onload = () => {
        addSceneNode('model3d', undefined, {
          name: file.name,
          model3d: {
            sourceType: ext === 'obj' ? 'obj' : 'glb',
            proceduralPreset: 'mecha',
            rawDataBase64: String(reader.result),
            fileName: file.name,
            color: '#ffffff',
            roughness: 0.5,
            metalness: 0.3,
            opacity: 1,
            wireframe: false,
            position3D: [0, 0, 0],
            rotation3D: [0, 0, 0],
            scale3D: [1, 1, 1],
            selectedAnimationIndex: 0,
          },
        });
        setWorkspaceMode('3d');
        closeWizard();
      };
      reader.readAsDataURL(file);
      return;
    }

    if (mode === 'spritesheet' && previewUrl) {
      const sliced = await sliceSpritesheet(previewUrl, sheetOpts);
      addSceneNode('animated-image', undefined, {
        name: `${baseName} Sheet`,
        imageDataUrl: sliced[0]?.dataUrl || previewUrl,
        frames: sliced,
        transform: {
          x: cx,
          y: cy,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          skewX: 0,
          skewY: 0,
          width: sheetOpts.frameWidth,
          height: sheetOpts.frameHeight,
          pivotX: 0.5,
          pivotY: 0.5,
        },
      });
      closeWizard();
      return;
    }

    if ((mode === 'gif' || mode === 'aseprite') && frames.length > 0) {
      const img = new Image();
      img.src = frames[0].dataUrl;
      await new Promise((r) => (img.onload = r));
      addSceneNode('animated-image', undefined, {
        name: baseName,
        imageDataUrl: frames[0].dataUrl,
        frames,
        transform: {
          x: cx,
          y: cy,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          skewX: 0,
          skewY: 0,
          width: img.width || 64,
          height: img.height || 64,
          pivotX: 0.5,
          pivotY: 0.5,
        },
      });
      closeWizard();
      return;
    }

    if (mode === 'sequence' && frames.length > 0) {
      if (multiImportAsSequence) {
        addSceneNode('animated-image', undefined, {
          name: `${baseName} Sequence`,
          imageDataUrl: frames[0].dataUrl,
          frames,
        });
      } else {
        for (let i = 0; i < frames.length; i++) {
          addSceneNode('image', undefined, {
            name: pendingImportFiles[i]?.name.replace(/\.[^.]+$/, '') || `Image ${i + 1}`,
            imageDataUrl: frames[i].dataUrl,
          });
        }
      }
      closeWizard();
      return;
    }

    // Single static image
    if (previewUrl) {
      const img = new Image();
      img.src = previewUrl;
      await new Promise((r) => (img.onload = r));
      const scaleFit = Math.min(1, project.settings.width / Math.max(1, img.width), project.settings.height / Math.max(1, img.height));
      addSceneNode('image', undefined, {
        name: baseName,
        imageDataUrl: previewUrl,
        transform: {
          x: cx,
          y: cy,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          skewX: 0,
          skewY: 0,
          width: Math.max(8, Math.round(img.width * scaleFit)),
          height: Math.max(8, Math.round(img.height * scaleFit)),
          pivotX: 0.5,
          pivotY: 0.5,
        },
      });
    }
    closeWizard();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import Asset Wizard"
        className="w-full max-w-xl bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] rounded-lg shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-5 py-3.5 border-b border-[var(--pm-border)] flex items-center justify-between">
          <h2 className="text-sm font-semibold">Import Asset Wizard ({pendingImportFiles.length} file{pendingImportFiles.length === 1 ? '' : 's'})</h2>
          <button type="button" onClick={closeWizard} className="p-1 rounded hover:bg-[var(--pm-bg-secondary)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4">
          {(mode === 'image' || mode === 'spritesheet') && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMode('image')}
                className={`px-3 py-1.5 rounded border cursor-pointer ${mode === 'image' ? 'bg-[#8B79FF] text-white border-[#8B79FF]' : 'bg-[var(--pm-bg-secondary)] border-[var(--pm-border)]'}`}
              >
                Import as Single Image
              </button>
              <button
                type="button"
                onClick={() => setMode('spritesheet')}
                className={`px-3 py-1.5 rounded border cursor-pointer ${mode === 'spritesheet' ? 'bg-[#8B79FF] text-white border-[#8B79FF]' : 'bg-[var(--pm-bg-secondary)] border-[var(--pm-border)]'}`}
              >
                Slice as Spritesheet
              </button>
            </div>
          )}

          {mode === 'sequence' && (
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" checked={multiImportAsSequence} onChange={() => setMultiImportAsSequence(true)} />
                <span>Import {frames.length} images as an Animated Sequence</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" checked={!multiImportAsSequence} onChange={() => setMultiImportAsSequence(false)} />
                <span>Import as {frames.length} individual image objects</span>
              </label>
            </div>
          )}

          {mode === 'spritesheet' && (
            <div className="grid grid-cols-3 gap-2.5">
              <label className="flex flex-col gap-1">
                <span>Frame Width</span>
                <input type="number" min={1} value={sheetOpts.frameWidth} onChange={(e) => setSheetOpts({ ...sheetOpts, frameWidth: Number(e.target.value) || 16 })} className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums" />
              </label>
              <label className="flex flex-col gap-1">
                <span>Frame Height</span>
                <input type="number" min={1} value={sheetOpts.frameHeight} onChange={(e) => setSheetOpts({ ...sheetOpts, frameHeight: Number(e.target.value) || 16 })} className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums" />
              </label>
              <label className="flex flex-col gap-1">
                <span>Order</span>
                <select value={sheetOpts.order} onChange={(e) => setSheetOpts({ ...sheetOpts, order: e.target.value as 'row-major' | 'col-major' })} className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)]">
                  <option value="row-major">Row Major</option>
                  <option value="col-major">Column Major</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span>Columns</span>
                <input type="number" min={1} value={sheetOpts.cols} onChange={(e) => setSheetOpts({ ...sheetOpts, cols: Number(e.target.value) || 1 })} className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums" />
              </label>
              <label className="flex flex-col gap-1">
                <span>Rows</span>
                <input type="number" min={1} value={sheetOpts.rows} onChange={(e) => setSheetOpts({ ...sheetOpts, rows: Number(e.target.value) || 1 })} className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums" />
              </label>
              <label className="flex flex-col gap-1">
                <span>Margin / Pad</span>
                <div className="flex gap-1">
                  <input type="number" min={0} value={sheetOpts.margin} onChange={(e) => setSheetOpts({ ...sheetOpts, margin: Number(e.target.value) || 0 })} className="w-1/2 px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums" />
                  <input type="number" min={0} value={sheetOpts.padding} onChange={(e) => setSheetOpts({ ...sheetOpts, padding: Number(e.target.value) || 0 })} className="w-1/2 px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums" />
                </div>
              </label>
            </div>
          )}

          {aseInfo && (
            <div className="p-3 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-1">
              <div>Layers: {aseInfo.layers.join(', ') || 'Default'}</div>
              <div>Tags: {aseInfo.tags.join(', ') || 'None'}</div>
              <div>Decoded Frames: {frames.length}</div>
            </div>
          )}

          {previewUrl && (
            <div className="p-3 rounded bg-[#141414] border border-[var(--pm-border)] flex items-center justify-center max-h-48 overflow-hidden">
              <img src={previewUrl} alt="Import Preview" className="max-h-40 object-contain pixelated" />
            </div>
          )}

          {frames.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto py-1">
              {frames.slice(0, 12).map((f, i) => (
                <img key={f.id} src={f.dataUrl} alt={`Frame ${i}`} className="w-10 h-10 rounded border border-[var(--pm-border)] bg-[#141414] pixelated shrink-0" />
              ))}
              {frames.length > 12 && <span className="text-[var(--pm-text-secondary)]">+{frames.length - 12} more</span>}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--pm-border)]">
            <button type="button" onClick={closeWizard} className="px-3.5 py-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] cursor-pointer">
              Cancel
            </button>
            <button type="button" onClick={handleConfirmImport} className="px-4 py-1.5 rounded bg-[#8B79FF] text-white font-semibold cursor-pointer">
              Import Into Scene
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
