import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Eraser,
  Eye,
  FlipHorizontal2,
  PaintBucket,
  Palette,
  Pencil,
  Pipette,
  Plus,
  Smile,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { detectHeadSelection, toolToAdvancedSubTool } from '../engine/advancedBrush';
import { generateColorShades, normalizeHexColor, resolveDrawingTarget } from '../engine/drawing';
import { hexToRgb } from '../engine/pixelPipeline';
import { useStudioStore } from '../store/useStudioStore';
import type { AdvancedBrushSubTool, EyeStyle, HairStyle, MouthStyle } from '../types/studio';

export const DrawingToolsBar: React.FC = () => {
  const {
    project,
    selectedIds,
    activeTool,
    foregroundColor,
    backgroundColor,
    recentColors,
    activePaletteId,
    brushSize,
    brushOpacity,
    brushMirrorX,
    pixelPerfectBrush,
    preserveTransparency,
    bucketTolerance,
    bucketContiguous,
    currentFrame,
    poseMode,
    selectionRect,
    selectionShape,
    advEyeStyle,
    advMouthStyle,
    advHairStyle,
    advBrushScale,
    setActiveTool,
    setForegroundColor,
    setBackgroundColor,
    setActivePaletteId,
    swapColors,
    setBrushOptions,
    setAdvancedBrushOptions,
    applyAdvancedBrushOnHead,
    addDrawingLayerOnSelection,
  } = useStudioStore();

  const [hexDraft, setHexDraft] = useState(foregroundColor);
  const [lastSubTool, setLastSubTool] = useState<AdvancedBrushSubTool>('eyes');

  useEffect(() => {
    setHexDraft(foregroundColor);
  }, [foregroundColor]);

  const targetObj = useMemo(() => {
    if (!project) return null;
    return resolveDrawingTarget(project, selectedIds, undefined, undefined, currentFrame, poseMode);
  }, [project, selectedIds, currentFrame, poseMode]);

  const activePalette = useMemo(() => {
    if (!project || project.palettes.length === 0) return null;
    return project.palettes.find((p) => p.id === activePaletteId) ?? project.palettes[0];
  }, [project, activePaletteId]);

  const headInfo = useMemo(
    () => detectHeadSelection(project, selectedIds, selectionRect, selectionShape, currentFrame, poseMode),
    [project, selectedIds, selectionRect, selectionShape, currentFrame, poseMode]
  );

  const activeAdvSubTool = toolToAdvancedSubTool(activeTool);
  const currentAdvSubTool: AdvancedBrushSubTool = activeAdvSubTool ?? lastSubTool;

  useEffect(() => {
    if (activeAdvSubTool) {
      setLastSubTool(activeAdvSubTool);
    }
  }, [activeAdvSubTool]);

  const shades = useMemo(() => generateColorShades(foregroundColor), [foregroundColor]);
  const rgb = useMemo(() => hexToRgb(foregroundColor), [foregroundColor]);

  if (!project) return null;

  const setRgbChannel = (channel: 'r' | 'g' | 'b', val: number) => {
    const clamped = Math.max(0, Math.min(255, Math.round(val)));
    const next = { ...rgb, [channel]: clamped };
    const toHex = (n: number) => n.toString(16).padStart(2, '0');
    setForegroundColor(`#${toHex(next.r)}${toHex(next.g)}${toHex(next.b)}`);
  };

  const selectAdvSubTool = (sub: AdvancedBrushSubTool) => {
    setLastSubTool(sub);
    setActiveTool(sub === 'eyes' ? 'adv-eyes' : sub === 'mouth' ? 'adv-mouth' : 'adv-hair');
  };

  return (
    <div className="flex flex-col gap-3 select-none text-xs">
      {/* 1. Target Layer & Paint Tools */}
      <div
        aria-label="Drawing and Color Controls"
        className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11px] text-[var(--pm-text-secondary)] shrink-0">Paint:</span>
            <span
              className="font-semibold text-[var(--pm-text-primary)] truncate"
              title={targetObj ? targetObj.name : 'No pixel layer'}
            >
              {targetObj ? targetObj.name : 'None'}
            </span>
          </div>
          <button
            type="button"
            aria-label="Draw Layer on Selected Part"
            onClick={addDrawingLayerOnSelection}
            title="Add a new transparent drawing layer directly on the selected part (e.g. Head)"
            className="px-2 py-1 rounded bg-[#38C9B0]/15 border border-[#38C9B0]/50 hover:bg-[#38C9B0]/25 text-[#38C9B0] font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer text-[11px]"
          >
            <Plus className="w-3 h-3" />
            Draw
          </button>
        </div>

        {/* Paint Tool Switcher */}
        <div className="grid grid-cols-4 gap-1 bg-[var(--pm-bg-panel)] p-1 rounded border border-[var(--pm-border)]">
          <button
            type="button"
            aria-label="Quick Pencil Tool"
            title="Pencil (B) — Right-click erases, Alt+click picks color"
            onClick={() => setActiveTool('pencil')}
            className={`py-1 rounded flex items-center justify-center gap-1 cursor-pointer text-[11px] ${
              activeTool === 'pencil'
                ? 'bg-[#8B79FF] text-white font-medium'
                : 'text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)]'
            }`}
          >
            <Pencil className="w-3 h-3" />
            Pen
          </button>
          <button
            type="button"
            aria-label="Quick Eraser Tool"
            title="Eraser (E)"
            onClick={() => setActiveTool('eraser')}
            className={`py-1 rounded flex items-center justify-center gap-1 cursor-pointer text-[11px] ${
              activeTool === 'eraser'
                ? 'bg-[#8B79FF] text-white font-medium'
                : 'text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)]'
            }`}
          >
            <Eraser className="w-3 h-3" />
            Erase
          </button>
          <button
            type="button"
            aria-label="Quick Paint Bucket Tool"
            title="Paint Bucket Fill (F)"
            onClick={() => setActiveTool('bucket')}
            className={`py-1 rounded flex items-center justify-center gap-1 cursor-pointer text-[11px] ${
              activeTool === 'bucket'
                ? 'bg-[#8B79FF] text-white font-medium'
                : 'text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)]'
            }`}
          >
            <PaintBucket className="w-3 h-3" />
            Fill
          </button>
          <button
            type="button"
            aria-label="Quick Eyedropper Tool"
            title="Eyedropper Color Picker (I)"
            onClick={() => setActiveTool('eyedropper')}
            className={`py-1 rounded flex items-center justify-center gap-1 cursor-pointer text-[11px] ${
              activeTool === 'eyedropper'
                ? 'bg-[#8B79FF] text-white font-medium'
                : 'text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)]'
            }`}
          >
            <Pipette className="w-3 h-3" />
            Pick
          </button>
        </div>

        {/* Brush Size, Symmetry, Alpha Lock, PX, Opacity */}
        {activeTool !== 'bucket' && activeTool !== 'eyedropper' && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--pm-text-secondary)]">Size</span>
              <div className="flex items-center gap-1">
                <div className="flex items-center gap-0.5 bg-[var(--pm-bg-panel)] p-0.5 rounded border border-[var(--pm-border)]">
                  {[1, 2, 3, 4].map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      aria-label={`Brush Size ${sz}px`}
                      title={`Brush Size ${sz}px`}
                      onClick={() => setBrushOptions({ brushSize: sz })}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono-tabular cursor-pointer ${
                        brushSize === sz
                          ? 'bg-[#8B79FF] text-white'
                          : 'text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)]'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
                <select
                  aria-label="Quick Brush Opacity"
                  title="Brush Opacity"
                  value={Math.round(brushOpacity * 100)}
                  onChange={(e) => setBrushOptions({ brushOpacity: Number(e.target.value) / 100 })}
                  className="px-1.5 py-0.5 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] text-[11px] font-mono-tabular cursor-pointer"
                >
                  <option value={100}>100%</option>
                  <option value={75}>75%</option>
                  <option value={50}>50%</option>
                  <option value={25}>25%</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                aria-label="Toggle Horizontal Mirror Symmetry"
                title="Mirror X Symmetry — paint left & right eyes together"
                onClick={() => setBrushOptions({ brushMirrorX: !brushMirrorX })}
                className={`py-1 px-1.5 rounded border flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer text-[11px] ${
                  brushMirrorX
                    ? 'bg-[#38C9B0]/20 border-[#38C9B0] text-[#38C9B0] font-medium'
                    : 'bg-[var(--pm-bg-panel)] border-[var(--pm-border)] text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)]'
                }`}
              >
                <FlipHorizontal2 className="w-3 h-3" />
                Mirror
              </button>

              <button
                type="button"
                aria-label="Toggle Lock Alpha Transparency"
                title="Alpha Lock — paint only inside existing pixels"
                onClick={() => setBrushOptions({ preserveTransparency: !preserveTransparency })}
                className={`py-1 px-1.5 rounded border whitespace-nowrap cursor-pointer text-[11px] ${
                  preserveTransparency
                    ? 'bg-[#38C9B0]/20 border-[#38C9B0] text-[#38C9B0] font-medium'
                    : 'bg-[var(--pm-bg-panel)] border-[var(--pm-border)] text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)]'
                }`}
              >
                α Lock
              </button>

              <button
                type="button"
                aria-label="Toggle Pixel Perfect Stroke"
                title="Pixel-Perfect 1px corners"
                onClick={() => setBrushOptions({ pixelPerfectBrush: !pixelPerfectBrush })}
                className={`py-1 px-1.5 rounded border whitespace-nowrap cursor-pointer text-[11px] ${
                  pixelPerfectBrush
                    ? 'border-[#8B79FF]/70 text-[#8B79FF] bg-[#8B79FF]/10 font-medium'
                    : 'bg-[var(--pm-bg-panel)] border-[var(--pm-border)] text-[var(--pm-text-secondary)]'
                }`}
              >
                PX Perfect
              </button>
            </div>
          </div>
        )}

        {activeTool === 'bucket' && (
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-[11px] text-[var(--pm-text-secondary)]">
              Tolerance
              <input
                type="number"
                min={0}
                max={255}
                value={bucketTolerance}
                onChange={(e) => setBrushOptions({ bucketTolerance: Math.max(0, Math.min(255, Number(e.target.value) || 0)) })}
                className="w-14 px-1.5 py-0.5 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] text-[var(--pm-text-primary)] font-mono-tabular"
              />
            </label>
            <button
              type="button"
              onClick={() => setBrushOptions({ bucketContiguous: !bucketContiguous })}
              className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                bucketContiguous
                  ? 'border-[#38C9B0] text-[#38C9B0] bg-[#38C9B0]/15'
                  : 'border-[var(--pm-border)] text-[var(--pm-text-secondary)]'
              }`}
            >
              {bucketContiguous ? 'Contiguous' : 'All Matching'}
            </button>
          </div>
        )}
      </div>

      {/* 2. Advanced Pixel Brush Extension (Eyes, Mouth, Hair) */}
      <div
        aria-label="Advanced Pixel Brush Extension"
        className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-2"
      >
        <div className="flex items-center justify-between gap-1.5">
          <span className="flex items-center gap-1.5 font-semibold text-[var(--pm-text-primary)] whitespace-nowrap">
            <Wand2 className="w-3.5 h-3.5 text-[#38C9B0]" />
            Advanced Pixel Brush
          </span>
          {headInfo.isHead && (
            <span
              className="px-1.5 py-0.5 rounded bg-[#38C9B0]/15 border border-[#38C9B0]/40 text-[#38C9B0] text-[10px] font-medium truncate max-w-[120px]"
              title={headInfo.reason}
            >
              {headInfo.reason}
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1 bg-[var(--pm-bg-panel)] p-1 rounded border border-[var(--pm-border)]">
          <button
            type="button"
            disabled={!headInfo.isHead}
            aria-label="Advanced Brush Eyes Sub-tool"
            title={headInfo.isHead ? 'Eyes Brush — click head canvas or press Generate' : headInfo.reason}
            onClick={() => selectAdvSubTool('eyes')}
            className={`py-1 px-1.5 rounded flex items-center justify-center gap-1 whitespace-nowrap text-[11px] ${
              !headInfo.isHead
                ? 'opacity-40 text-[var(--pm-text-secondary)] cursor-not-allowed'
                : activeTool === 'adv-eyes'
                  ? 'bg-[#38C9B0] text-[#141414] font-semibold cursor-pointer'
                  : 'text-[var(--pm-text-primary)] hover:bg-[var(--pm-bg-secondary)] cursor-pointer'
            }`}
          >
            <Eye className="w-3 h-3" />
            Eyes
          </button>

          <button
            type="button"
            disabled={!headInfo.isHead}
            aria-label="Advanced Brush Mouth Sub-tool"
            title={headInfo.isHead ? 'Mouth Brush — click head canvas or press Generate' : headInfo.reason}
            onClick={() => selectAdvSubTool('mouth')}
            className={`py-1 px-1.5 rounded flex items-center justify-center gap-1 whitespace-nowrap text-[11px] ${
              !headInfo.isHead
                ? 'opacity-40 text-[var(--pm-text-secondary)] cursor-not-allowed'
                : activeTool === 'adv-mouth'
                  ? 'bg-[#38C9B0] text-[#141414] font-semibold cursor-pointer'
                  : 'text-[var(--pm-text-primary)] hover:bg-[var(--pm-bg-secondary)] cursor-pointer'
            }`}
          >
            <Smile className="w-3 h-3" />
            Mouth
          </button>

          <button
            type="button"
            disabled={!headInfo.isHead}
            aria-label="Advanced Brush Hair Sub-tool"
            title={headInfo.isHead ? 'Hair Brush — click head canvas or press Generate' : headInfo.reason}
            onClick={() => selectAdvSubTool('hair')}
            className={`py-1 px-1.5 rounded flex items-center justify-center gap-1 whitespace-nowrap text-[11px] ${
              !headInfo.isHead
                ? 'opacity-40 text-[var(--pm-text-secondary)] cursor-not-allowed'
                : activeTool === 'adv-hair'
                  ? 'bg-[#38C9B0] text-[#141414] font-semibold cursor-pointer'
                  : 'text-[var(--pm-text-primary)] hover:bg-[var(--pm-bg-secondary)] cursor-pointer'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            Hair
          </button>
        </div>

        {headInfo.isHead ? (
          <>
            <div className="flex items-center gap-1.5">
              {currentAdvSubTool === 'eyes' && (
                <select
                  aria-label="Eyes Style"
                  value={advEyeStyle}
                  onChange={(e) => {
                    setAdvancedBrushOptions({ advEyeStyle: e.target.value as EyeStyle });
                    selectAdvSubTool('eyes');
                  }}
                  className="flex-1 px-2 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] text-[11px] cursor-pointer"
                >
                  <option value="knight-glow">Knight Glow</option>
                  <option value="anime">Anime Iris</option>
                  <option value="pixel-dot">Pixel Dot</option>
                  <option value="visor-slit">Visor Slit</option>
                  <option value="determined">Determined</option>
                </select>
              )}

              {currentAdvSubTool === 'mouth' && (
                <select
                  aria-label="Mouth Style"
                  value={advMouthStyle}
                  onChange={(e) => {
                    setAdvancedBrushOptions({ advMouthStyle: e.target.value as MouthStyle });
                    selectAdvSubTool('mouth');
                  }}
                  className="flex-1 px-2 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] text-[11px] cursor-pointer"
                >
                  <option value="smile">Smile</option>
                  <option value="neutral">Neutral</option>
                  <option value="smirk">Smirk</option>
                  <option value="open-o">Surprised O</option>
                  <option value="grit">Grit Teeth</option>
                </select>
              )}

              {currentAdvSubTool === 'hair' && (
                <select
                  aria-label="Hair Style"
                  value={advHairStyle}
                  onChange={(e) => {
                    setAdvancedBrushOptions({ advHairStyle: e.target.value as HairStyle });
                    selectAdvSubTool('hair');
                  }}
                  className="flex-1 px-2 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] text-[11px] cursor-pointer"
                >
                  <option value="spiky">Spiky</option>
                  <option value="bob">Bob Cut</option>
                  <option value="bangs">Fringe Bangs</option>
                  <option value="mohawk">Mohawk</option>
                  <option value="flowing">Flowing</option>
                </select>
              )}

              <div className="flex items-center gap-0.5 bg-[var(--pm-bg-panel)] p-0.5 rounded border border-[var(--pm-border)]">
                {[1, 2].map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    aria-label={`Feature Scale ${sc}x`}
                    onClick={() => setAdvancedBrushOptions({ advBrushScale: sc })}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular cursor-pointer ${
                      advBrushScale === sc
                        ? 'bg-[#8B79FF] text-white'
                        : 'text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)]'
                    }`}
                  >
                    {sc}×
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              aria-label="Generate Feature on Head"
              title={`Generate ${currentAdvSubTool} directly onto "${headInfo.targetName ?? 'Head'}" canvas context`}
              onClick={() => void applyAdvancedBrushOnHead(currentAdvSubTool)}
              className="w-full py-1.5 rounded bg-[#8B79FF] hover:bg-[#7A66FF] text-white font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              Generate {currentAdvSubTool === 'eyes' ? 'Eyes' : currentAdvSubTool === 'mouth' ? 'Mouth' : 'Hair'}
            </button>
          </>
        ) : (
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] text-[var(--pm-text-secondary)]">
              Select a Head/Helm part, Circle shape, or Elliptical Marquee to generate features.
            </span>
            <button
              type="button"
              aria-label="Draw Elliptical Head Selection"
              onClick={() => setActiveTool('ellipse-select')}
              className="w-full py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] hover:border-[#38C9B0] text-[11px] text-[var(--pm-text-secondary)] hover:text-[#38C9B0] cursor-pointer"
            >
              Ellipse Select (Shift+M)
            </button>
          </div>
        )}
      </div>

      {/* 3. Color Selector, Shades & Palette */}
      <div
        aria-label="Color and Palette Selector"
        className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-2.5"
      >
        <div className="flex items-center justify-between">
          <span className="font-semibold flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-[#8B79FF]" />
            Color & Palette
          </span>
          <button
            type="button"
            aria-label="Swap Foreground and Background"
            title="Swap Foreground / Background Colors"
            onClick={swapColors}
            className="px-1.5 py-0.5 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] hover:border-[#8B79FF] cursor-pointer flex items-center gap-1 text-[10px]"
          >
            <ArrowLeftRight className="w-3 h-3" />
            Swap
          </button>
        </div>

        {/* Quick Swatches */}
        <div className="flex flex-wrap items-center gap-1">
          {recentColors.slice(0, 8).map((hex) => (
            <button
              key={hex}
              type="button"
              aria-label={`Select color ${hex}`}
              title={`Left-click: Foreground (${hex}) · Right-click: Background`}
              onClick={() => setForegroundColor(hex)}
              onContextMenu={(e) => {
                e.preventDefault();
                setBackgroundColor(hex);
              }}
              style={{ backgroundColor: hex }}
              className={`w-5 h-5 rounded-sm border cursor-pointer transition-transform ${
                foregroundColor.toLowerCase() === hex.toLowerCase()
                  ? 'border-white scale-110 ring-1 ring-[#8B79FF]'
                  : 'border-black/40 hover:scale-105'
              }`}
            />
          ))}
        </div>

        {/* Spectrum + Hex */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 shrink-0">
            <input
              type="color"
              aria-label="Color Spectrum Picker"
              value={foregroundColor}
              onChange={(e) => setForegroundColor(e.target.value)}
              className="w-8 h-8 rounded border border-white/70 bg-transparent cursor-pointer"
            />
            <input
              type="color"
              aria-label="Background Color Picker"
              title="Background Color"
              value={backgroundColor}
              onChange={(e) => setBackgroundColor(e.target.value)}
              className="w-6 h-6 rounded border border-[var(--pm-border)] bg-transparent cursor-pointer self-end"
            />
          </div>
          <div className="flex-1 flex flex-col gap-0.5">
            <span className="text-[10px] text-[var(--pm-text-secondary)]">Hex Color</span>
            <input
              type="text"
              aria-label="Hex Color Input"
              value={hexDraft}
              onChange={(e) => {
                setHexDraft(e.target.value);
                const norm = normalizeHexColor(e.target.value);
                if (norm) setForegroundColor(norm);
              }}
              className="w-full px-2 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] font-mono-tabular text-xs uppercase"
            />
          </div>
        </div>

        {/* RGB Sliders */}
        <div className="flex flex-col gap-1 text-[10px]">
          {([
            { key: 'r', label: 'R', value: rgb.r, color: 'accent-red-500' },
            { key: 'g', label: 'G', value: rgb.g, color: 'accent-emerald-400' },
            { key: 'b', label: 'B', value: rgb.b, color: 'accent-sky-400' },
          ] as const).map((ch) => (
            <div key={ch.key} className="flex items-center gap-2">
              <span className="w-3 font-mono-tabular text-[var(--pm-text-secondary)]">{ch.label}</span>
              <input
                type="range"
                aria-label={`${ch.label} Channel`}
                min={0}
                max={255}
                value={ch.value}
                onChange={(e) => setRgbChannel(ch.key, Number(e.target.value))}
                className={`flex-1 ${ch.color} cursor-pointer`}
              />
              <span className="w-6 text-right font-mono-tabular">{ch.value}</span>
            </div>
          ))}
        </div>

        {/* Auto Shade Ramp */}
        <div>
          <div className="flex items-center justify-between mb-1 text-[10px] text-[var(--pm-text-secondary)]">
            <span>Shading Tones</span>
            <span>Dark → Light</span>
          </div>
          <div className="grid grid-cols-7 gap-1">
            {shades.map((sHex, idx) => (
              <button
                key={`${sHex}_${idx}`}
                type="button"
                aria-label={`Shade ${sHex}`}
                title={sHex}
                onClick={() => setForegroundColor(sHex)}
                style={{ backgroundColor: sHex }}
                className={`h-4 rounded-sm border cursor-pointer ${
                  foregroundColor.toLowerCase() === sHex.toLowerCase() ? 'border-white ring-1 ring-[#8B79FF]' : 'border-black/40'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Project Palette Selector */}
        {activePalette && (
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-[10px] text-[var(--pm-text-secondary)]">Palette</span>
              <select
                aria-label="Choose Color Palette"
                value={activePalette.id}
                onChange={(e) => setActivePaletteId(e.target.value)}
                className="px-1.5 py-0.5 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] text-[10px] cursor-pointer"
              >
                {project.palettes.map((pal) => (
                  <option key={pal.id} value={pal.id}>
                    {pal.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-8 gap-1 max-h-24 overflow-y-auto p-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)]">
              {activePalette.colors.map((c, idx) => (
                <button
                  key={`${c}_${idx}`}
                  type="button"
                  aria-label={`Palette swatch ${c}`}
                  title={`${c} (Right-click for BG)`}
                  onClick={() => setForegroundColor(c)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setBackgroundColor(c);
                  }}
                  style={{ backgroundColor: c }}
                  className={`h-4 rounded-sm border cursor-pointer ${
                    foregroundColor.toLowerCase() === c.toLowerCase() ? 'border-white ring-1 ring-[#8B79FF]' : 'border-black/40'
                  }`}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
