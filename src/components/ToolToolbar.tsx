import React from 'react';
import {
  ArrowLeftRight,
  Bone,
  BoxSelect,
  Circle,
  CircleDot,
  Eraser,
  Eye,
  Grid3X3,
  Lasso,
  Maximize2,
  Minus,
  MousePointer2,
  Move,
  PaintBucket,
  Pencil,
  Pipette,
  RotateCw,
  Smile,
  Sparkles,
  Spline,
  Square,
  Type,
  Wand2,
} from 'lucide-react';
import { detectHeadSelection } from '../engine/advancedBrush';
import { useStudioStore } from '../store/useStudioStore';
import type { ToolId } from '../types/studio';

const TOOLS: Array<{ id: ToolId; label: string; shortcut: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'select', label: 'Selection', shortcut: 'V', icon: MousePointer2 },
  { id: 'move', label: 'Move', shortcut: 'G', icon: Move },
  { id: 'rotate', label: 'Rotate', shortcut: 'R', icon: RotateCw },
  { id: 'scale', label: 'Scale', shortcut: 'S', icon: Maximize2 },
  { id: 'transform', label: 'Transform Box', shortcut: 'T', icon: BoxSelect },
  { id: 'pencil', label: 'Pencil', shortcut: 'B', icon: Pencil },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: Eraser },
  { id: 'bucket', label: 'Paint Bucket', shortcut: 'F', icon: PaintBucket },
  { id: 'eyedropper', label: 'Eyedropper', shortcut: 'I', icon: Pipette },
  { id: 'rect-select', label: 'Rectangular Selection', shortcut: 'M', icon: BoxSelect },
  { id: 'ellipse-select', label: 'Elliptical Selection', shortcut: 'Shift+M', icon: CircleDot },
  { id: 'line', label: 'Line', shortcut: 'L', icon: Minus },
  { id: 'rect', label: 'Rectangle', shortcut: 'U', icon: Square },
  { id: 'circle', label: 'Circle', shortcut: 'O', icon: Circle },
  { id: 'bezier-shape', label: 'Bezier Shape', shortcut: 'P', icon: Wand2 },
  { id: 'bezier-line', label: 'Bezier Line', shortcut: 'Shift+P', icon: Spline },
  { id: 'text', label: 'Text', shortcut: 'X', icon: Type },
  { id: 'bone', label: 'Bone Tool', shortcut: 'K', icon: Bone },
  { id: 'mesh', label: 'Mesh Tool', shortcut: 'J', icon: Grid3X3 },
];

export const ToolToolbar: React.FC = () => {
  const {
    project,
    selectedIds,
    selectionRect,
    selectionShape,
    currentFrame,
    poseMode,
    activeTool,
    setActiveTool,
    foregroundColor,
    backgroundColor,
    setForegroundColor,
    setBackgroundColor,
    swapColors,
    brushSize,
    brushOpacity,
    brushMirrorX,
    pixelPerfectBrush,
    preserveTransparency,
    bucketTolerance,
    bucketContiguous,
    setBrushOptions,
  } = useStudioStore();

  const headInfo = React.useMemo(
    () => detectHeadSelection(project, selectedIds, selectionRect, selectionShape, currentFrame, poseMode),
    [project, selectedIds, selectionRect, selectionShape, currentFrame, poseMode]
  );

  const ADV_TOOLS: Array<{ id: ToolId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'adv-eyes', label: 'Advanced Pixel Brush: Eyes', icon: Eye },
    { id: 'adv-mouth', label: 'Advanced Pixel Brush: Mouth', icon: Smile },
    { id: 'adv-hair', label: 'Advanced Pixel Brush: Hair', icon: Sparkles },
  ];

  return (
    <aside
      aria-label="Drawing and Editing Tools"
      className="w-11 bg-[var(--pm-bg-panel)] border-r border-[var(--pm-border)] flex flex-col items-center py-1.5 gap-0.5 shrink-0 select-none overflow-y-auto z-20"
    >
      {TOOLS.map((tool, idx) => {
        const Icon = tool.icon;
        const active = activeTool === tool.id;
        return (
          <React.Fragment key={tool.id}>
            {idx === 5 || idx === 9 || idx === 11 || idx === 17 ? (
              <div className="w-6 border-t border-[var(--pm-border)] my-0.5" />
            ) : null}
            <button
              type="button"
              aria-label={`${tool.label} (${tool.shortcut})`}
              title={`${tool.label} (${tool.shortcut})`}
              onClick={() => setActiveTool(tool.id)}
              className={`w-7 h-7 rounded flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                active
                  ? 'bg-[#8B79FF] text-white'
                  : 'text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)] hover:bg-[var(--pm-bg-secondary)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
            </button>
          </React.Fragment>
        );
      })}

      {/* Advanced Pixel Brush Extension (Eyes, Mouth, Hair when head-shaped selection active) */}
      <div className="w-6 border-t border-[var(--pm-border)] my-0.5" />
      <div
        role="group"
        aria-label="Advanced Pixel Brush Set"
        className="flex flex-col items-center gap-0.5 w-full"
      >
        {ADV_TOOLS.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              disabled={!headInfo.isHead}
              aria-label={tool.label}
              title={
                headInfo.isHead
                  ? `${tool.label} — Click on canvas or use Generate in top bar (${headInfo.reason})`
                  : `${tool.label} — Locked: ${headInfo.reason}`
              }
              onClick={() => setActiveTool(tool.id)}
              className={`w-7 h-7 rounded flex items-center justify-center transition-colors shrink-0 ${
                !headInfo.isHead
                  ? 'opacity-35 text-[var(--pm-text-secondary)] cursor-not-allowed'
                  : active
                    ? 'bg-[#38C9B0] text-[#141414] cursor-pointer'
                    : 'text-[#38C9B0] hover:bg-[#38C9B0]/15 cursor-pointer'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
            </button>
          );
        })}
      </div>

      {/* Foreground / Background Color Swatches */}
      <div className="mt-auto pt-3 border-t border-[var(--pm-border)] flex flex-col items-center gap-1.5 w-full">
        <div className="relative w-8 h-8">
          <input
            type="color"
            aria-label="Background Color"
            title="Background Color"
            value={backgroundColor}
            onChange={(e) => setBackgroundColor(e.target.value)}
            className="absolute bottom-0 right-0 w-5 h-5 rounded border border-[var(--pm-border)] bg-transparent cursor-pointer"
          />
          <input
            type="color"
            aria-label="Foreground Color"
            title="Foreground Color"
            value={foregroundColor}
            onChange={(e) => setForegroundColor(e.target.value)}
            className="absolute top-0 left-0 w-5 h-5 rounded border border-white/70 bg-transparent cursor-pointer z-10"
          />
        </div>
        <button
          type="button"
          aria-label="Swap Foreground and Background Colors"
          title="Swap Colors"
          onClick={swapColors}
          className="p-1 rounded text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)] cursor-pointer"
        >
          <ArrowLeftRight className="w-3 h-3" />
        </button>

        {/* Quick Brush Size readout */}
        {(activeTool === 'pencil' || activeTool === 'eraser') && (
          <div className="flex flex-col items-center gap-1 px-1 pb-1">
            <input
              type="number"
              aria-label="Brush Size"
              title="Brush Size (px)"
              min={1}
              max={32}
              value={brushSize}
              onChange={(e) => setBrushOptions({ brushSize: Math.max(1, Math.min(32, Number(e.target.value) || 1)) })}
              className="w-9 text-center text-[10px] py-0.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
            />
            <button
              type="button"
              title="Toggle Horizontal Mirror Symmetry (draw eyes together)"
              onClick={() => setBrushOptions({ brushMirrorX: !brushMirrorX })}
              className={`w-9 text-[9px] py-0.5 rounded border cursor-pointer ${
                brushMirrorX ? 'border-[#38C9B0] text-[#38C9B0]' : 'border-[var(--pm-border)] text-[var(--pm-text-secondary)]'
              }`}
            >
              SYM
            </button>
            <button
              type="button"
              title={activeTool === 'pencil' ? 'Toggle Pixel-Perfect Brush' : 'Toggle Preserve Transparency'}
              onClick={() =>
                activeTool === 'pencil'
                  ? setBrushOptions({ pixelPerfectBrush: !pixelPerfectBrush })
                  : setBrushOptions({ preserveTransparency: !preserveTransparency })
              }
              className={`w-9 text-[9px] py-0.5 rounded border cursor-pointer ${
                (activeTool === 'pencil' ? pixelPerfectBrush : preserveTransparency)
                  ? 'border-[#38C9B0] text-[#38C9B0]'
                  : 'border-[var(--pm-border)] text-[var(--pm-text-secondary)]'
              }`}
            >
              {activeTool === 'pencil' ? 'PX' : 'α'}
            </button>
            <input
              type="number"
              aria-label="Brush Opacity Percent"
              title="Brush Opacity %"
              min={10}
              max={100}
              step={10}
              value={Math.round(brushOpacity * 100)}
              onChange={(e) => setBrushOptions({ brushOpacity: Math.max(0.1, Math.min(1, Number(e.target.value) / 100)) })}
              className="w-9 text-center text-[10px] py-0.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
            />
          </div>
        )}

        {activeTool === 'bucket' && (
          <div className="flex flex-col items-center gap-1 px-1 pb-1">
            <input
              type="number"
              aria-label="Bucket Tolerance"
              title="Flood Fill Tolerance"
              min={0}
              max={255}
              value={bucketTolerance}
              onChange={(e) => setBrushOptions({ bucketTolerance: Math.max(0, Math.min(255, Number(e.target.value) || 0)) })}
              className="w-9 text-center text-[10px] py-0.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
            />
            <button
              type="button"
              title="Contiguous vs Global Flood Fill"
              onClick={() => setBrushOptions({ bucketContiguous: !bucketContiguous })}
              className={`w-9 text-[9px] py-0.5 rounded border cursor-pointer ${
                bucketContiguous ? 'border-[#38C9B0] text-[#38C9B0]' : 'border-[var(--pm-border)] text-[var(--pm-text-secondary)]'
              }`}
            >
              {bucketContiguous ? 'CTG' : 'ALL'}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
