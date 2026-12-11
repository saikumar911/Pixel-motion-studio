import React, { useState } from 'react';
import { Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { loadImageElement } from '../engine/importers';
import { PARTICLE_PRESETS } from '../engine/particles';
import { saveCustomPaletteToDB, saveShaderPresetToDB } from '../engine/persistence';
import { createDefaultShaderSettings, extractPaletteFromImageData } from '../engine/pixelPipeline';
import { SHADER_PRESETS } from '../engine/presets';
import { useStudioStore } from '../store/useStudioStore';
import type { BlendMode, ColorDistanceMetric, DitherAlgorithm } from '../types/studio';
import { DrawingToolsBar } from './DrawingToolsBar';

export const InspectorPanel: React.FC = () => {
  const {
    project,
    selectedIds,
    rightPanelWidth,
    rightPanelCollapsed,
    activeInspectorTab,
    setActiveInspectorTab,
    updateObjectProps,
    updateObjectTransform,
    updateObjectShader,
    updateProjectSettings,
    addPalette,
    updatePaletteColors,
    convertSelectedImageToMesh,
    moveBoneIKTarget,
    setToast,
  } = useStudioStore();

  const [newColorHex, setNewColorHex] = useState('#38c9b0');
  const [extractMaxColors, setExtractMaxColors] = useState(12);
  const [newPaletteName, setNewPaletteName] = useState('');

  if (!project || rightPanelCollapsed) return null;

  const selected = selectedIds.length > 0 ? project.objects[selectedIds[0]] : undefined;
  const allObjectsList = Object.values(project.objects);

  const handleGeneratePaletteFromSelected = async () => {
    if (!selected?.imageDataUrl) return;
    try {
      const img = await loadImageElement(selected.imageDataUrl);
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      const colors = extractPaletteFromImageData(data, extractMaxColors);
      const palId = `pal_${Date.now().toString(36)}`;
      const pal = { id: palId, name: newPaletteName.trim() || `${selected.name} (${colors.length})`, colors };
      addPalette(pal);
      await saveCustomPaletteToDB(pal);
      updateObjectShader(selected.id, { enabled: true, indexationEnabled: true, paletteId: palId }, true);
      setNewPaletteName('');
      setToast(`Generated ${colors.length}-color palette`);
    } catch {
      setToast('Could not extract palette from image');
    }
  };

  return (
    <aside
      aria-label="Properties Inspector"
      style={{ width: `${rightPanelWidth}px` }}
      className="bg-[var(--pm-bg-panel)] border-l border-[var(--pm-border)] flex flex-col shrink-0 select-none text-xs z-10"
    >
      {/* Inspector Tabs */}
      <div className="h-9 px-1.5 border-b border-[var(--pm-border)] flex items-center gap-1 shrink-0">
        {([
          { id: 'transform', label: 'Transform' },
          { id: 'draw', label: 'Draw' },
          { id: 'shader', label: 'Shader' },
          { id: 'rig', label: 'Rig & FX' },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-label={`Inspector ${tab.label} Tab`}
            onClick={() => setActiveInspectorTab(tab.id)}
            className={`flex-1 py-1.5 px-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeInspectorTab === tab.id
                ? tab.id === 'draw'
                  ? 'bg-[#38C9B0] text-[#141414] font-semibold'
                  : 'bg-[#8B79FF] text-white'
                : 'text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)] hover:bg-[var(--pm-bg-secondary)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeInspectorTab === 'draw' ? (
        <div className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-3">
          <DrawingToolsBar />
        </div>
      ) : !selected ? (
        <div className="p-4 flex flex-col gap-4 overflow-y-auto">
          <div className="text-[var(--pm-text-secondary)]">
            No object selected. Editing Canvas & Ambient Lighting defaults:
          </div>
          <div className="grid grid-cols-2 gap-2">
            <NumField
              label="Canvas W"
              value={project.settings.width}
              onChange={(v) => updateProjectSettings({ width: Math.max(8, v) })}
            />
            <NumField
              label="Canvas H"
              value={project.settings.height}
              onChange={(v) => updateProjectSettings({ height: Math.max(8, v) })}
            />
          </div>
          <label className="flex items-center justify-between">
            <span className="text-[var(--pm-text-secondary)]">Ambient Light</span>
            <input
              type="color"
              value={project.settings.ambientLightColor}
              onChange={(e) => updateProjectSettings({ ambientLightColor: e.target.value })}
              className="w-8 h-6 rounded border border-[var(--pm-border)] bg-transparent"
            />
          </label>
          <RangeField
            label="Ambient Intensity"
            min={0}
            max={2}
            step={0.05}
            value={project.settings.ambientLightIntensity}
            onChange={(v) => updateProjectSettings({ ambientLightIntensity: v })}
          />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
          {/* Header summary */}
          <div className="pb-2 border-b border-[var(--pm-border)] flex items-center justify-between gap-2">
            <span className="font-semibold truncate">{selected.name}</span>
            <span className="text-[11px] text-[#38C9B0] font-mono-tabular shrink-0">{selected.kind}</span>
          </div>

          {activeInspectorTab === 'transform' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <NumField label="Pos X" value={Math.round(selected.transform.x * 10) / 10} onChange={(v) => updateObjectTransform(selected.id, { x: v })} />
                <NumField label="Pos Y" value={Math.round(selected.transform.y * 10) / 10} onChange={(v) => updateObjectTransform(selected.id, { y: v })} />
                <NumField label="Width" value={Math.round(selected.transform.width)} onChange={(v) => updateObjectTransform(selected.id, { width: Math.max(1, v) })} />
                <NumField label="Height" value={Math.round(selected.transform.height)} onChange={(v) => updateObjectTransform(selected.id, { height: Math.max(1, v) })} />
                <NumField label="Rotation °" value={Math.round(selected.transform.rotation * 10) / 10} onChange={(v) => updateObjectTransform(selected.id, { rotation: v })} />
                <NumField label="Z Order" value={selected.zOrder} onChange={(v) => updateObjectProps(selected.id, { zOrder: Math.round(v) })} />
                <NumField label="Scale X" step={0.1} value={selected.transform.scaleX} onChange={(v) => updateObjectTransform(selected.id, { scaleX: v })} />
                <NumField label="Scale Y" step={0.1} value={selected.transform.scaleY} onChange={(v) => updateObjectTransform(selected.id, { scaleY: v })} />
                <NumField label="Skew X °" value={selected.transform.skewX} onChange={(v) => updateObjectTransform(selected.id, { skewX: v })} />
                <NumField label="Skew Y °" value={selected.transform.skewY} onChange={(v) => updateObjectTransform(selected.id, { skewY: v })} />
                <NumField label="Pivot X" step={0.1} value={selected.transform.pivotX} onChange={(v) => updateObjectTransform(selected.id, { pivotX: Math.max(0, Math.min(1, v)) })} />
                <NumField label="Pivot Y" step={0.1} value={selected.transform.pivotY} onChange={(v) => updateObjectTransform(selected.id, { pivotY: Math.max(0, Math.min(1, v)) })} />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => updateObjectTransform(selected.id, { scaleX: -selected.transform.scaleX }, true)}
                  className="py-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#8B79FF] cursor-pointer"
                >
                  Flip Horizontal
                </button>
                <button
                  type="button"
                  onClick={() => updateObjectTransform(selected.id, { scaleY: -selected.transform.scaleY }, true)}
                  className="py-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#8B79FF] cursor-pointer"
                >
                  Flip Vertical
                </button>
              </div>

              <RangeField
                label="Opacity"
                min={0}
                max={1}
                step={0.05}
                value={selected.opacity}
                onChange={(v) => updateObjectProps(selected.id, { opacity: v }, false)}
              />

              <label className="flex flex-col gap-1">
                <span className="text-[var(--pm-text-secondary)]">Blend Mode</span>
                <select
                  value={selected.blendMode}
                  onChange={(e) => updateObjectProps(selected.id, { blendMode: e.target.value as BlendMode })}
                  className="px-2 py-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)]"
                >
                  {(['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'add'] as BlendMode[]).map((bm) => (
                    <option key={bm} value={bm}>{bm}</option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[var(--pm-text-secondary)]">Resampling</span>
                  <select
                    value={selected.resampling}
                    onChange={(e) => updateObjectProps(selected.id, { resampling: e.target.value as 'nearest' | 'linear' })}
                    className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)]"
                  >
                    <option value="nearest">Nearest Neighbor</option>
                    <option value="linear">Linear</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selected.pixelSnap}
                    onChange={(e) => updateObjectProps(selected.id, { pixelSnap: e.target.checked })}
                  />
                  <span>Pixel Snap</span>
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[var(--pm-text-secondary)]">Copy Transform From</span>
                <select
                  value={selected.copyTransformFromId || ''}
                  onChange={(e) => updateObjectProps(selected.id, { copyTransformFromId: e.target.value || null })}
                  className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)]"
                >
                  <option value="">None</option>
                  {allObjectsList
                    .filter((o) => o.id !== selected.id)
                    .map((o) => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))}
                </select>
              </label>
            </>
          )}

          {activeInspectorTab === 'shader' && (
            <>
              {/* Master Enable + Presets */}
              <div className="flex items-center justify-between p-2 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)]">
                <label className="flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selected.shader.enabled}
                    onChange={(e) => updateObjectShader(selected.id, { enabled: e.target.checked }, true)}
                  />
                  <span>Enable Pixel Shader</span>
                </label>
                <button
                  type="button"
                  title="Reset All Shader Effects"
                  onClick={() => updateObjectProps(selected.id, { shader: createDefaultShaderSettings() }, true)}
                  className="p-1 rounded hover:bg-[var(--pm-bg-panel)] text-[var(--pm-text-secondary)] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Apply Shader Preset"
                  defaultValue=""
                  onChange={(e) => {
                    const p = SHADER_PRESETS.find((sp) => sp.id === e.target.value);
                    if (p) updateObjectShader(selected.id, { ...p.patch, enabled: true }, true);
                    e.target.value = '';
                  }}
                  className="flex-1 px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)]"
                >
                  <option value="" disabled>Apply Shader Preset...</option>
                  {SHADER_PRESETS.map((sp) => (
                    <option key={sp.id} value={sp.id}>{sp.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={async () => {
                    await saveShaderPresetToDB(`${selected.name} Preset`, selected.shader);
                    setToast('Saved shader preset locally');
                  }}
                  className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#8B79FF] cursor-pointer"
                >
                  Save
                </button>
              </div>

              {/* A. Pixelation */}
              <SectionBox
                title="1. Pixelation & Resolution"
                enabled={selected.shader.pixelationEnabled}
                onToggle={(v) => updateObjectShader(selected.id, { enabled: true, pixelationEnabled: v })}
              >
                <RangeField
                  label="Pixel Size"
                  min={1}
                  max={16}
                  step={1}
                  value={selected.shader.pixelSize}
                  onChange={(v) => updateObjectShader(selected.id, { enabled: true, pixelationEnabled: true, pixelSize: v })}
                />
                <div className="grid grid-cols-2 gap-2">
                  <NumField
                    label="Target W (0=auto)"
                    value={selected.shader.targetWidth}
                    onChange={(v) => updateObjectShader(selected.id, { enabled: true, pixelationEnabled: true, targetWidth: Math.max(0, v) })}
                  />
                  <NumField
                    label="Target H (0=auto)"
                    value={selected.shader.targetHeight}
                    onChange={(v) => updateObjectShader(selected.id, { enabled: true, pixelationEnabled: true, targetHeight: Math.max(0, v) })}
                  />
                </div>
              </SectionBox>

              {/* B. Color Adjustment */}
              <SectionBox
                title="2. Color Adjustment"
                enabled={selected.shader.colorAdjustEnabled}
                onToggle={(v) => updateObjectShader(selected.id, { enabled: true, colorAdjustEnabled: v })}
              >
                <RangeField label="Hue °" min={-180} max={180} step={1} value={selected.shader.hue} onChange={(v) => updateObjectShader(selected.id, { enabled: true, colorAdjustEnabled: true, hue: v })} />
                <RangeField label="Brightness" min={-100} max={100} step={1} value={selected.shader.brightness} onChange={(v) => updateObjectShader(selected.id, { enabled: true, colorAdjustEnabled: true, brightness: v })} />
                <RangeField label="Contrast" min={-100} max={100} step={1} value={selected.shader.contrast} onChange={(v) => updateObjectShader(selected.id, { enabled: true, colorAdjustEnabled: true, contrast: v })} />
                <RangeField label="Saturation" min={-100} max={100} step={1} value={selected.shader.saturation} onChange={(v) => updateObjectShader(selected.id, { enabled: true, colorAdjustEnabled: true, saturation: v })} />
                <RangeField label="Gamma" min={0.2} max={3} step={0.05} value={selected.shader.gamma} onChange={(v) => updateObjectShader(selected.id, { enabled: true, colorAdjustEnabled: true, gamma: v })} />
                <RangeField label="Temperature" min={-100} max={100} step={1} value={selected.shader.temperature} onChange={(v) => updateObjectShader(selected.id, { enabled: true, colorAdjustEnabled: true, temperature: v })} />
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Tint Color"
                    value={selected.shader.tintColor}
                    onChange={(e) => updateObjectShader(selected.id, { enabled: true, colorAdjustEnabled: true, tintColor: e.target.value })}
                    className="w-7 h-6 rounded border border-[var(--pm-border)] bg-transparent"
                  />
                  <div className="flex-1">
                    <RangeField label="Tint Mix" min={0} max={1} step={0.05} value={selected.shader.tintAmount} onChange={(v) => updateObjectShader(selected.id, { enabled: true, colorAdjustEnabled: true, tintAmount: v })} />
                  </div>
                </div>
              </SectionBox>

              {/* C. Palette Indexation & Editor */}
              <SectionBox
                title="3. Palette Indexation"
                enabled={selected.shader.indexationEnabled}
                onToggle={(v) => updateObjectShader(selected.id, { enabled: true, indexationEnabled: v })}
              >
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Active Palette"
                    value={selected.shader.paletteId}
                    onChange={(e) => updateObjectShader(selected.id, { enabled: true, indexationEnabled: true, paletteId: e.target.value })}
                    className="px-2 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)]"
                  >
                    {project.palettes.map((pal) => (
                      <option key={pal.id} value={pal.id}>{pal.name}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Color Distance Metric"
                    value={selected.shader.distanceMetric}
                    onChange={(e) => updateObjectShader(selected.id, { distanceMetric: e.target.value as ColorDistanceMetric })}
                    className="px-2 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)]"
                  >
                    <option value="rgb">RGB Distance</option>
                    <option value="hsv">HSV Distance</option>
                    <option value="lab">CIELAB ΔE</option>
                  </select>
                </div>

                {/* Swatch Editor for Active Palette */}
                {(() => {
                  const activePal = project.palettes.find((p) => p.id === selected.shader.paletteId);
                  if (!activePal) return null;
                  return (
                    <div className="flex flex-col gap-2 pt-1">
                      <div className="flex flex-wrap gap-1">
                        {activePal.colors.map((c, idx) => (
                          <button
                            key={`${c}_${idx}`}
                            type="button"
                            title={`Click to remove ${c}`}
                            onClick={() => {
                              if (activePal.colors.length <= 2) return;
                              const next = activePal.colors.filter((_, i) => i !== idx);
                              updatePaletteColors(activePal.id, next);
                            }}
                            style={{ backgroundColor: c }}
                            className="w-4 h-4 rounded-sm border border-black/40 hover:scale-110 transition-transform cursor-pointer"
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={newColorHex}
                          onChange={(e) => setNewColorHex(e.target.value)}
                          className="w-6 h-6 rounded border border-[var(--pm-border)] bg-transparent"
                        />
                        <button
                          type="button"
                          onClick={() => updatePaletteColors(activePal.id, [...activePal.colors, newColorHex])}
                          className="px-2 py-0.5 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" /> Add Color
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* Generate Palette from Image */}
                {selected.imageDataUrl && (
                  <div className="flex items-center gap-1.5 pt-1 border-t border-[var(--pm-border)]/60">
                    <input
                      type="number"
                      min={2}
                      max={64}
                      value={extractMaxColors}
                      onChange={(e) => setExtractMaxColors(Number(e.target.value) || 8)}
                      title="Max Colors"
                      className="w-12 px-1.5 py-0.5 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={handleGeneratePaletteFromSelected}
                      className="flex-1 py-1 rounded bg-[#38C9B0]/15 border border-[#38C9B0]/40 text-[#38C9B0] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" /> Extract Palette
                    </button>
                  </div>
                )}

                {/* Match Indexation */}
                <label className="flex items-center gap-2 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selected.shader.matchIndexationEnabled}
                    onChange={(e) => {
                      const activePal = project.palettes.find((p) => p.id === selected.shader.paletteId);
                      const src = selected.shader.sourcePalette.length > 0 ? selected.shader.sourcePalette : activePal?.colors.slice(0, 4) || ['#141414', '#8b79ff', '#38c9b0', '#ffffff'];
                      const dst = selected.shader.targetPalette.length === src.length ? selected.shader.targetPalette : [...src].reverse();
                      updateObjectShader(selected.id, { enabled: true, matchIndexationEnabled: e.target.checked, sourcePalette: src, targetPalette: dst });
                    }}
                  />
                  <span>Match Indexation Remap</span>
                </label>
                {selected.shader.matchIndexationEnabled && (
                  <div className="flex flex-col gap-1">
                    {selected.shader.sourcePalette.map((sc, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="color"
                          value={sc}
                          onChange={(e) => {
                            const next = [...selected.shader.sourcePalette];
                            next[idx] = e.target.value;
                            updateObjectShader(selected.id, { sourcePalette: next });
                          }}
                          className="w-5 h-5"
                        />
                        <span>→</span>
                        <input
                          type="color"
                          value={selected.shader.targetPalette[idx] || sc}
                          onChange={(e) => {
                            const next = [...selected.shader.targetPalette];
                            next[idx] = e.target.value;
                            updateObjectShader(selected.id, { targetPalette: next });
                          }}
                          className="w-5 h-5"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </SectionBox>

              {/* D. Dithering */}
              <SectionBox
                title="4. Dithering"
                enabled={selected.shader.ditheringEnabled}
                onToggle={(v) => updateObjectShader(selected.id, { enabled: true, ditheringEnabled: v })}
              >
                <select
                  aria-label="Dither Algorithm"
                  value={selected.shader.ditherAlgorithm}
                  onChange={(e) => updateObjectShader(selected.id, { enabled: true, ditheringEnabled: true, ditherAlgorithm: e.target.value as DitherAlgorithm })}
                  className="w-full px-2 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)]"
                >
                  <option value="bayer2">Bayer 2 × 2</option>
                  <option value="bayer4">Bayer 4 × 4</option>
                  <option value="bayer8">Bayer 8 × 8</option>
                  <option value="ordered">Ordered Matrix</option>
                  <option value="dot">Dot Pattern</option>
                  <option value="hline">Horizontal Lines</option>
                  <option value="vline">Vertical Lines</option>
                  <option value="simple">Simple Checker</option>
                </select>
                <RangeField label="Amount" min={0} max={1} step={0.05} value={selected.shader.ditherAmount} onChange={(v) => updateObjectShader(selected.id, { enabled: true, ditheringEnabled: true, ditherAmount: v })} />
                <RangeField label="Pattern Scale" min={1} max={4} step={1} value={selected.shader.ditherScale} onChange={(v) => updateObjectShader(selected.id, { ditherScale: v })} />
                <RangeField label="Density" min={0.1} max={1} step={0.05} value={selected.shader.ditherDensity} onChange={(v) => updateObjectShader(selected.id, { ditherDensity: v })} />
                <RangeField label="Threshold" min={0} max={1} step={0.05} value={selected.shader.ditherThreshold} onChange={(v) => updateObjectShader(selected.id, { ditherThreshold: v })} />
              </SectionBox>

              {/* E. Outlines */}
              <SectionBox
                title="5. Outlines & Borders"
                enabled={selected.shader.outlineEnabled}
                onToggle={(v) => updateObjectShader(selected.id, { enabled: true, outlineEnabled: v })}
              >
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="color"
                    aria-label="Outline Color"
                    value={selected.shader.outlineColor}
                    onChange={(e) => updateObjectShader(selected.id, { enabled: true, outlineEnabled: true, outlineColor: e.target.value })}
                    className="w-7 h-6 rounded border border-[var(--pm-border)] bg-transparent"
                  />
                  <div className="flex-1">
                    <RangeField label="Thickness" min={1} max={4} step={1} value={selected.shader.outlineThickness} onChange={(v) => updateObjectShader(selected.id, { outlineThickness: v })} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={selected.shader.outerOutline} onChange={(e) => updateObjectShader(selected.id, { outerOutline: e.target.checked })} />
                    <span>Outer</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={selected.shader.innerOutline} onChange={(e) => updateObjectShader(selected.id, { innerOutline: e.target.checked })} />
                    <span>Inner</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={selected.shader.colorBoundaryLines} onChange={(e) => updateObjectShader(selected.id, { colorBoundaryLines: e.target.checked })} />
                    <span>Color Edge</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={selected.shader.canvasBorder} onChange={(e) => updateObjectShader(selected.id, { canvasBorder: e.target.checked })} />
                    <span>Border</span>
                  </label>
                </div>
              </SectionBox>

              {/* F. Additional FX */}
              <SectionBox
                title="6. Distortions, Polish & Color Cycle"
                enabled={selected.shader.enabled}
                onToggle={(v) => updateObjectShader(selected.id, { enabled: v })}
              >
                <RangeField label="Denoise" min={0} max={1} step={0.05} value={selected.shader.denoise} onChange={(v) => updateObjectShader(selected.id, { enabled: true, denoise: v })} />
                <RangeField label="Water Distortion" min={0} max={1} step={0.05} value={selected.shader.waterDistortion} onChange={(v) => updateObjectShader(selected.id, { enabled: true, waterDistortion: v })} />
                <RangeField label="Shockwave" min={0} max={1} step={0.05} value={selected.shader.shockwaveDistortion} onChange={(v) => updateObjectShader(selected.id, { enabled: true, shockwaveDistortion: v })} />
                <RangeField label="Color Cycle Speed" min={0} max={10} step={0.5} value={selected.shader.colorCyclingSpeed} onChange={(v) => updateObjectShader(selected.id, { enabled: true, colorCyclingSpeed: v })} />
                <div className="flex items-center gap-4 pt-1">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={selected.shader.pixelPolish} onChange={(e) => updateObjectShader(selected.id, { enabled: true, pixelPolish: e.target.checked })} />
                    <span>Pixel Polish</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={selected.shader.tiledMode} onChange={(e) => updateObjectShader(selected.id, { enabled: true, tiledMode: e.target.checked })} />
                    <span>Tiled Mode</span>
                  </label>
                </div>
              </SectionBox>
            </>
          )}

          {activeInspectorTab === 'rig' && (
            <>
              {/* Bone Rigging & IK */}
              {selected.kind === 'bone' && selected.bone && (
                <div className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-2">
                  <div className="font-semibold text-[#38C9B0]">2D Bone & Inverse Kinematics</div>
                  <NumField
                    label="Bone Length"
                    value={selected.bone.length}
                    onChange={(v) =>
                      updateObjectProps(selected.id, {
                        bone: { ...selected.bone!, length: Math.max(2, v), restLength: Math.max(2, v) },
                      })
                    }
                  />
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selected.bone.ikTargetEnabled}
                      onChange={(e) =>
                        updateObjectProps(selected.id, {
                          bone: { ...selected.bone!, ikTargetEnabled: e.target.checked },
                        })
                      }
                    />
                    <span>Enable Two-Bone IK Target</span>
                  </label>
                  {selected.bone.ikTargetEnabled && (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <NumField
                          label="IK Target X"
                          value={Math.round(selected.bone.ikTargetX)}
                          onChange={(v) => moveBoneIKTarget(selected.id, v, selected.bone!.ikTargetY)}
                        />
                        <NumField
                          label="IK Target Y"
                          value={Math.round(selected.bone.ikTargetY)}
                          onChange={(v) => moveBoneIKTarget(selected.id, selected.bone!.ikTargetX, v)}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const nextDir = selected.bone!.ikBendDirection === 1 ? -1 : 1;
                          updateObjectProps(selected.id, {
                            bone: { ...selected.bone!, ikBendDirection: nextDir },
                          });
                          moveBoneIKTarget(selected.id, selected.bone!.ikTargetX, selected.bone!.ikTargetY);
                        }}
                        className="py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] cursor-pointer"
                      >
                        Flip Bend Direction ({selected.bone.ikBendDirection === 1 ? 'CW' : 'CCW'})
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Image Mesh Deformation & 2.5D Depth */}
              {(selected.kind === 'image' || selected.kind === 'animated-image') && (
                <>
                  <div className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-2">
                    <div className="font-semibold">Mesh Deformation</div>
                    {selected.mesh?.enabled ? (
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--pm-text-secondary)]">
                          {selected.mesh.cols}×{selected.mesh.rows} grid ({selected.mesh.vertices.length} verts)
                        </span>
                        <button
                          type="button"
                          onClick={() => updateObjectProps(selected.id, { mesh: undefined }, true)}
                          className="p-1 text-red-400 hover:bg-[var(--pm-bg-panel)] rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => convertSelectedImageToMesh(4, 4)}
                        className="py-1.5 rounded bg-[#8B79FF] text-white font-medium cursor-pointer"
                      >
                        Convert Image to Deformable Mesh
                      </button>
                    )}
                  </div>

                  <div className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-2">
                    <label className="flex items-center justify-between font-semibold cursor-pointer">
                      <span>2.5D Depth Displacement</span>
                      <input
                        type="checkbox"
                        checked={Boolean(selected.depthDisplacement?.enabled)}
                        onChange={(e) =>
                          updateObjectProps(selected.id, {
                            depthDisplacement: {
                              enabled: e.target.checked,
                              autoGenerateDepth: true,
                              strength: selected.depthDisplacement?.strength ?? 10,
                              offsetX: selected.depthDisplacement?.offsetX ?? 0.6,
                              offsetY: selected.depthDisplacement?.offsetY ?? -0.4,
                              applyLighting: true,
                            },
                          })
                        }
                      />
                    </label>
                    {selected.depthDisplacement?.enabled && (
                      <>
                        <RangeField
                          label="Displacement"
                          min={-24}
                          max={24}
                          step={1}
                          value={selected.depthDisplacement.strength}
                          onChange={(v) =>
                            updateObjectProps(selected.id, {
                              depthDisplacement: { ...selected.depthDisplacement!, strength: v },
                            }, false)
                          }
                        />
                        <RangeField
                          label="Parallax X"
                          min={-2}
                          max={2}
                          step={0.1}
                          value={selected.depthDisplacement.offsetX}
                          onChange={(v) =>
                            updateObjectProps(selected.id, {
                              depthDisplacement: { ...selected.depthDisplacement!, offsetX: v },
                            }, false)
                          }
                        />
                      </>
                    )}
                  </div>
                </>
              )}

              {/* 2D Light Properties */}
              {selected.kind === 'light2d' && selected.light2d && (
                <div className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-2">
                  <div className="font-semibold text-amber-300">2D Lighting</div>
                  <select
                    value={selected.light2d.lightType}
                    onChange={(e) =>
                      updateObjectProps(selected.id, {
                        light2d: { ...selected.light2d!, lightType: e.target.value as 'point' | 'directional' },
                      })
                    }
                    className="px-2 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)]"
                  >
                    <option value="point">Point Light</option>
                    <option value="directional">Directional Light</option>
                  </select>
                  <label className="flex items-center justify-between">
                    <span>Light Color</span>
                    <input
                      type="color"
                      value={selected.light2d.color}
                      onChange={(e) => updateObjectProps(selected.id, { light2d: { ...selected.light2d!, color: e.target.value } }, false)}
                    />
                  </label>
                  <RangeField label="Intensity" min={0} max={3} step={0.1} value={selected.light2d.intensity} onChange={(v) => updateObjectProps(selected.id, { light2d: { ...selected.light2d!, intensity: v } }, false)} />
                  <RangeField label="Height (Z)" min={1} max={100} step={1} value={selected.light2d.height} onChange={(v) => updateObjectProps(selected.id, { light2d: { ...selected.light2d!, height: v } }, false)} />
                  <RangeField label="Range" min={10} max={300} step={2} value={selected.light2d.range} onChange={(v) => updateObjectProps(selected.id, { light2d: { ...selected.light2d!, range: v } }, false)} />
                </div>
              )}

              {/* Particle Emitter */}
              {selected.kind === 'particle' && selected.particle && (
                <div className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-2">
                  <div className="font-semibold text-[#8B79FF]">Particle Emitter</div>
                  <select
                    aria-label="Particle Preset"
                    value={selected.particle.preset}
                    onChange={(e) => {
                      const presetKey = e.target.value as keyof typeof PARTICLE_PRESETS;
                      updateObjectProps(selected.id, { particle: { ...PARTICLE_PRESETS[presetKey] } }, true);
                    }}
                    className="px-2 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)]"
                  >
                    {Object.keys(PARTICLE_PRESETS).map((k) => (
                      <option key={k} value={k}>{k.toUpperCase()}</option>
                    ))}
                  </select>
                  <RangeField label="Emission Rate" min={1} max={100} step={1} value={selected.particle.emissionRate} onChange={(v) => updateObjectProps(selected.id, { particle: { ...selected.particle!, emissionRate: v } }, false)} />
                  <RangeField label="Lifetime (s)" min={0.2} max={5} step={0.1} value={selected.particle.lifetime} onChange={(v) => updateObjectProps(selected.id, { particle: { ...selected.particle!, lifetime: v } }, false)} />
                  <RangeField label="Velocity" min={1} max={150} step={1} value={selected.particle.velocity} onChange={(v) => updateObjectProps(selected.id, { particle: { ...selected.particle!, velocity: v } }, false)} />
                  <RangeField label="Direction °" min={-180} max={180} step={5} value={selected.particle.direction} onChange={(v) => updateObjectProps(selected.id, { particle: { ...selected.particle!, direction: v } }, false)} />
                  <RangeField label="Spread °" min={0} max={360} step={5} value={selected.particle.spread} onChange={(v) => updateObjectProps(selected.id, { particle: { ...selected.particle!, spread: v } }, false)} />
                  <RangeField label="Gravity" min={-80} max={120} step={2} value={selected.particle.gravity} onChange={(v) => updateObjectProps(selected.id, { particle: { ...selected.particle!, gravity: v } }, false)} />
                  <RangeField label="Particle Size" min={1} max={12} step={0.5} value={selected.particle.size} onChange={(v) => updateObjectProps(selected.id, { particle: { ...selected.particle!, size: v } }, false)} />
                </div>
              )}

              {/* Text Properties */}
              {selected.kind === 'text' && (
                <div className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-2">
                  <div className="font-semibold">Text Properties</div>
                  <textarea
                    rows={2}
                    value={selected.textContent || ''}
                    onChange={(e) => updateObjectProps(selected.id, { textContent: e.target.value }, false)}
                    className="px-2 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)]"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <NumField label="Font Size" value={selected.fontSize ?? 12} onChange={(v) => updateObjectProps(selected.id, { fontSize: Math.max(4, v) }, false)} />
                    <label className="flex flex-col gap-1">
                      <span className="text-[var(--pm-text-secondary)]">Color</span>
                      <input type="color" value={selected.textColor || '#f2f2f2'} onChange={(e) => updateObjectProps(selected.id, { textColor: e.target.value }, false)} />
                    </label>
                  </div>
                </div>
              )}

              {/* Shape Properties */}
              {selected.kind === 'shape' && (
                <div className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-2">
                  <div className="font-semibold">Shape Properties</div>
                  <div className="flex items-center justify-between">
                    <span>Fill</span>
                    <input type="color" value={selected.fillColor || '#8b79ff'} onChange={(e) => updateObjectProps(selected.id, { fillColor: e.target.value }, false)} />
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Stroke</span>
                    <input type="color" value={selected.strokeColor || '#f2f2f2'} onChange={(e) => updateObjectProps(selected.id, { strokeColor: e.target.value }, false)} />
                  </div>
                  <NumField label="Stroke Width" value={selected.strokeWidth ?? 1} onChange={(v) => updateObjectProps(selected.id, { strokeWidth: Math.max(0, v) }, false)} />
                </div>
              )}

              {/* Camera 2D */}
              {selected.kind === 'camera2d' && selected.camera2d && (
                <div className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-2">
                  <div className="font-semibold">2D Camera</div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selected.camera2d.active}
                      onChange={(e) => updateObjectProps(selected.id, { camera2d: { ...selected.camera2d!, active: e.target.checked } })}
                    />
                    <span>Active Export Camera</span>
                  </label>
                  <RangeField label="Zoom" min={0.25} max={4} step={0.05} value={selected.camera2d.zoom} onChange={(v) => updateObjectProps(selected.id, { camera2d: { ...selected.camera2d!, zoom: v } }, false)} />
                </div>
              )}
            </>
          )}
        </div>
      )}
    </aside>
  );
};

const NumField: React.FC<{ label: string; value: number; step?: number; onChange: (v: number) => void }> = ({
  label,
  value,
  step = 1,
  onChange,
}) => (
  <label className="flex flex-col gap-0.5">
    <span className="text-[11px] text-[var(--pm-text-secondary)] truncate">{label}</span>
    <input
      type="number"
      step={step}
      value={Number.isFinite(value) ? value : 0}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
    />
  </label>
);

const RangeField: React.FC<{ label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void }> = ({
  label,
  min,
  max,
  step,
  value,
  onChange,
}) => (
  <label className="flex flex-col gap-0.5">
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-[var(--pm-text-secondary)]">{label}</span>
      <span className="font-mono-tabular">{Number(value).toFixed(step < 1 ? 2 : 0)}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full accent-[#8B79FF]"
    />
  </label>
);

const SectionBox: React.FC<{ title: string; enabled: boolean; onToggle: (v: boolean) => void; children: React.ReactNode }> = ({
  title,
  enabled,
  onToggle,
  children,
}) => (
  <div className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-2">
    <label className="flex items-center justify-between font-medium cursor-pointer">
      <span>{title}</span>
      <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} />
    </label>
    {enabled && <div className="flex flex-col gap-2 pt-1 border-t border-[var(--pm-border)]/60">{children}</div>}
  </div>
);
