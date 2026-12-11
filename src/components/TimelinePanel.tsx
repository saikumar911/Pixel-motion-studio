import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Circle,
  Clipboard,
  Copy,
  Diamond,
  Pause,
  Play,
  Plus,
  Repeat,
  SkipBack,
  Square,
  Trash2,
} from 'lucide-react';
import { ANIMATION_PRESET_NAMES } from '../engine/presets';
import { getPropertyValue } from '../engine/math';
import { useStudioStore } from '../store/useStudioStore';
import type { AnimatableProperty, EasingType } from '../types/studio';

const TRACKABLE_PROPS: Array<{ id: AnimatableProperty; label: string }> = [
  { id: 'x', label: 'Position X' },
  { id: 'y', label: 'Position Y' },
  { id: 'rotation', label: 'Rotation' },
  { id: 'scaleX', label: 'Scale X' },
  { id: 'scaleY', label: 'Scale Y' },
  { id: 'skewX', label: 'Skew X' },
  { id: 'opacity', label: 'Opacity' },
  { id: 'pixelSize', label: 'Pixel Size' },
  { id: 'ditherAmount', label: 'Dither Amount' },
  { id: 'colorCyclingSpeed', label: 'Color Cycle' },
];

export const TimelinePanel: React.FC = () => {
  const {
    project,
    selectedIds,
    currentFrame,
    isPlaying,
    playbackSpeed,
    autoKeyframe,
    poseMode,
    timelineView,
    timelineZoom,
    timelineHeight,
    timelineCollapsed,
    setCurrentFrame,
    setIsPlaying,
    setPlaybackSpeed,
    setAutoKeyframe,
    setPoseMode,
    setTimelineView,
    setTimelineZoom,
    setActiveAnimation,
    createAnimation,
    duplicateAnimation,
    deleteAnimation,
    updateAnimationMeta,
    addOrUpdateKeyframe,
    deleteKeyframe,
    moveKeyframe,
    updateKeyframeEasing,
    copyKeyframesAtFrame,
    pasteKeyframesAtFrame,
  } = useStudioStore();

  const [newAnimName, setNewAnimName] = useState('');
  const [selectedKf, setSelectedKf] = useState<{ trackId: string; kfId: string } | null>(null);
  const [draggingKf, setDraggingKf] = useState<{ trackId: string; kfId: string } | null>(null);
  const [addProp, setAddProp] = useState<AnimatableProperty>('rotation');

  const rafRef = useRef<number>(0);

  const clip = project?.animations.find((a) => a.id === project.activeAnimationId) || project?.animations[0];

  // Playback loop
  useEffect(() => {
    if (!isPlaying || !clip) return;
    let last = performance.now();
    let acc = 0;
    const frameMs = 1000 / Math.max(1, clip.fps * playbackSpeed);

    const step = (now: number) => {
      const dt = now - last;
      last = now;
      acc += dt;
      if (acc >= frameMs) {
        const steps = Math.floor(acc / frameMs);
        acc -= steps * frameMs;
        const curr = useStudioStore.getState().currentFrame;
        let next = curr + steps;
        if (next > clip.durationFrames) {
          if (clip.loop) {
            next = 0;
          } else {
            useStudioStore.getState().setIsPlaying(false);
            return;
          }
        }
        useStudioStore.getState().setCurrentFrame(next);
      }
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [isPlaying, clip, playbackSpeed]);

  if (!project || !clip || timelineCollapsed) return null;

  const pxPerFrame = 22 * timelineZoom;
  const totalWidth = (clip.durationFrames + 2) * pxPerFrame;
  const selectedObj = project.objects[selectedIds[0]];

  const activeTrackForGraph =
    (selectedKf && clip.tracks.find((t) => t.id === selectedKf.trackId)) ||
    clip.tracks.find((t) => t.objectId === selectedIds[0]) ||
    clip.tracks[0];

  const selectedKeyframeObj = selectedKf
    ? clip.tracks.find((t) => t.id === selectedKf.trackId)?.keyframes.find((k) => k.id === selectedKf.kfId)
    : undefined;

  return (
    <section
      aria-label="Animation Timeline"
      style={{ height: `${timelineHeight}px` }}
      className="bg-[var(--pm-bg-panel)] border-t border-[var(--pm-border)] flex flex-col shrink-0 select-none z-10"
    >
      {/* Top Timeline Controls */}
      <div className="h-9 px-3 border-b border-[var(--pm-border)] flex items-center justify-between gap-3 overflow-x-auto shrink-0">
        {/* Playback Transport */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-label="Rewind to Frame 0"
            title="Rewind"
            onClick={() => setCurrentFrame(0)}
            className="p-1.5 rounded hover:bg-[var(--pm-bg-secondary)] cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Previous Frame"
            title="Previous Frame"
            onClick={() => setCurrentFrame(currentFrame - 1)}
            className="p-1.5 rounded hover:bg-[var(--pm-bg-secondary)] cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label={isPlaying ? 'Pause Animation' : 'Play Animation'}
            title={isPlaying ? 'Pause' : 'Play'}
            onClick={() => setIsPlaying(!isPlaying)}
            className="px-2 py-1 rounded bg-[#8B79FF] hover:bg-[#7A66F5] text-white cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            aria-label="Stop Animation"
            title="Stop"
            onClick={() => {
              setIsPlaying(false);
              setCurrentFrame(0);
            }}
            className="p-1.5 rounded hover:bg-[var(--pm-bg-secondary)] cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Next Frame"
            title="Next Frame"
            onClick={() => setCurrentFrame(currentFrame + 1)}
            className="p-1.5 rounded hover:bg-[var(--pm-bg-secondary)] cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Toggle Loop Playback"
            title="Loop Playback"
            onClick={() => updateAnimationMeta(clip.id, { loop: !clip.loop })}
            className={`p-1.5 rounded cursor-pointer ${clip.loop ? 'text-[#38C9B0] bg-[#38C9B0]/15' : 'text-[var(--pm-text-secondary)]'}`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Toggle Auto-Keyframe Recording"
            title="Auto-Keyframe Record Mode"
            onClick={() => setAutoKeyframe(!autoKeyframe)}
            className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 cursor-pointer ${
              autoKeyframe ? 'bg-red-500/20 text-red-400 border border-red-500/40' : 'text-[var(--pm-text-secondary)] hover:bg-[var(--pm-bg-secondary)]'
            }`}
          >
            <Circle className={`w-2.5 h-2.5 ${autoKeyframe ? 'fill-red-500 text-red-500' : ''}`} />
            Rec
          </button>

          <span className="ml-2 text-xs font-mono-tabular text-[var(--pm-text-secondary)] whitespace-nowrap">
            F{currentFrame} / {clip.durationFrames} ({(currentFrame / Math.max(1, clip.fps)).toFixed(2)}s)
          </span>
        </div>

        {/* Animation Clip Management + Rest/Pose Mode */}
        <div className="flex items-center gap-2 text-xs shrink-0">
          <div className="flex items-center bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] rounded p-0.5">
            <button
              type="button"
              onClick={() => setPoseMode('pose')}
              className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                poseMode === 'pose' ? 'bg-[#8B79FF] text-white' : 'text-[var(--pm-text-secondary)]'
              }`}
            >
              Pose Mode
            </button>
            <button
              type="button"
              onClick={() => setPoseMode('rest')}
              className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                poseMode === 'rest' ? 'bg-[#38C9B0] text-[#141414]' : 'text-[var(--pm-text-secondary)]'
              }`}
            >
              Rest Pose
            </button>
          </div>

          <select
            aria-label="Active Animation Clip"
            value={clip.id}
            onChange={(e) => setActiveAnimation(e.target.value)}
            className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] text-xs cursor-pointer"
          >
            {project.animations.map((a) => (
              <option key={a.id} value={a.id} className="bg-[var(--pm-bg-panel)]">
                {a.folder} / {a.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1">
            <input
              type="text"
              placeholder="New clip..."
              value={newAnimName}
              onChange={(e) => setNewAnimName(e.target.value)}
              className="w-24 px-2 py-0.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] text-xs"
            />
            <button
              type="button"
              aria-label="Create Animation Clip"
              title="Create Animation"
              onClick={() => {
                const name = newAnimName.trim() || ANIMATION_PRESET_NAMES[project.animations.length % ANIMATION_PRESET_NAMES.length];
                createAnimation(name, 'Custom');
                setNewAnimName('');
              }}
              className="p-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#8B79FF] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Duplicate Animation Clip"
              title="Duplicate Animation"
              onClick={() => duplicateAnimation(clip.id)}
              className="p-1 rounded hover:bg-[var(--pm-bg-secondary)] cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Delete Animation Clip"
              title="Delete Animation"
              disabled={project.animations.length <= 1}
              onClick={() => deleteAnimation(clip.id)}
              className="p-1 rounded hover:bg-[var(--pm-bg-secondary)] disabled:opacity-35 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Duration, FPS, Speed, Dopesheet/Graph View */}
        <div className="flex items-center gap-2 text-xs shrink-0">
          <label className="flex items-center gap-1 text-[var(--pm-text-secondary)]">
            <span>Frames</span>
            <input
              type="number"
              min={4}
              max={600}
              value={clip.durationFrames}
              onChange={(e) => updateAnimationMeta(clip.id, { durationFrames: Math.max(4, Number(e.target.value) || 24) })}
              className="w-12 px-1.5 py-0.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] text-[var(--pm-text-primary)] tabular-nums"
            />
          </label>
          <label className="flex items-center gap-1 text-[var(--pm-text-secondary)]">
            <span>FPS</span>
            <input
              type="number"
              min={1}
              max={60}
              value={clip.fps}
              onChange={(e) => updateAnimationMeta(clip.id, { fps: Math.max(1, Number(e.target.value) || 12) })}
              className="w-11 px-1.5 py-0.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] text-[var(--pm-text-primary)] tabular-nums"
            />
          </label>
          <select
            aria-label="Playback Speed"
            value={playbackSpeed}
            onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
            className="px-1.5 py-0.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] text-xs tabular-nums"
          >
            <option value={0.25}>0.25×</option>
            <option value={0.5}>0.5×</option>
            <option value={1}>1×</option>
            <option value={1.5}>1.5×</option>
            <option value={2}>2×</option>
          </select>
          <div className="flex items-center bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] rounded p-0.5">
            <button
              type="button"
              onClick={() => setTimelineView('dopesheet')}
              className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                timelineView === 'dopesheet' ? 'bg-[#8B79FF] text-white' : 'text-[var(--pm-text-secondary)]'
              }`}
            >
              Dopesheet
            </button>
            <button
              type="button"
              onClick={() => setTimelineView('graph')}
              className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                timelineView === 'graph' ? 'bg-[#8B79FF] text-white' : 'text-[var(--pm-text-secondary)]'
              }`}
            >
              Curve Graph
            </button>
          </div>
          <input
            type="range"
            aria-label="Timeline Zoom"
            min={0.5}
            max={3}
            step={0.1}
            value={timelineZoom}
            onChange={(e) => setTimelineZoom(Number(e.target.value))}
            className="w-16 accent-[#8B79FF]"
          />
        </div>
      </div>

      {/* Keyframe Quick Toolbar */}
      <div className="h-7 px-3 border-b border-[var(--pm-border)] bg-[var(--pm-bg-secondary)]/50 flex items-center justify-between text-[11px] shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-[var(--pm-text-secondary)]">
            Target: <strong className="text-[var(--pm-text-primary)]">{selectedObj?.name || 'None'}</strong>
          </span>
          {selectedObj && (
            <>
              <select
                aria-label="Property to Keyframe"
                value={addProp}
                onChange={(e) => setAddProp(e.target.value as AnimatableProperty)}
                className="px-1.5 py-0.5 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)]"
              >
                {TRACKABLE_PROPS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  addOrUpdateKeyframe(
                    selectedObj.id,
                    addProp,
                    currentFrame,
                    getPropertyValue(selectedObj, addProp),
                    'ease-in-out'
                  )
                }
                className="px-2 py-0.5 rounded bg-[#8B79FF]/20 border border-[#8B79FF]/50 text-[#8B79FF] flex items-center gap-1 cursor-pointer hover:bg-[#8B79FF]/30"
              >
                <Diamond className="w-3 h-3" />
                Add Keyframe
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {selectedKeyframeObj && selectedKf && (
            <div className="flex items-center gap-1.5">
              <span className="text-[var(--pm-text-secondary)]">Easing:</span>
              <select
                aria-label="Keyframe Easing"
                value={selectedKeyframeObj.easing}
                onChange={(e) => updateKeyframeEasing(selectedKf.trackId, selectedKf.kfId, e.target.value as EasingType)}
                className="px-1.5 py-0.5 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)]"
              >
                <option value="linear">Linear</option>
                <option value="ease-in">Ease In</option>
                <option value="ease-out">Ease Out</option>
                <option value="ease-in-out">Ease In/Out</option>
                <option value="cubic-bezier">Cubic Bezier</option>
                <option value="step">Step</option>
              </select>
              <button
                type="button"
                aria-label="Delete Selected Keyframe"
                onClick={() => {
                  deleteKeyframe(selectedKf.trackId, selectedKf.kfId);
                  setSelectedKf(null);
                }}
                className="px-1.5 py-0.5 rounded text-red-400 hover:bg-red-500/15 cursor-pointer"
              >
                Delete KF
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => copyKeyframesAtFrame(currentFrame)}
            className="px-2 py-0.5 rounded hover:bg-[var(--pm-bg-panel)] flex items-center gap-1 cursor-pointer"
          >
            <Copy className="w-3 h-3" />
            Copy F{currentFrame}
          </button>
          <button
            type="button"
            onClick={() => pasteKeyframesAtFrame(currentFrame)}
            className="px-2 py-0.5 rounded hover:bg-[var(--pm-bg-panel)] flex items-center gap-1 cursor-pointer"
          >
            <Clipboard className="w-3 h-3" />
            Paste
          </button>
        </div>
      </div>

      {/* Main Timeline Body: Dopesheet or Curve Graph */}
      {timelineView === 'dopesheet' ? (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Track Labels */}
          <div className="w-56 border-r border-[var(--pm-border)] overflow-y-auto shrink-0 bg-[var(--pm-bg-panel)]">
            <div className="h-6 border-b border-[var(--pm-border)] px-3 flex items-center text-[10px] text-[var(--pm-text-secondary)]">
              Animation Tracks ({clip.tracks.length})
            </div>
            {clip.tracks.length === 0 ? (
              <div className="p-3 text-[11px] text-[var(--pm-text-secondary)]">
                No tracks yet. Select an object and click Add Keyframe or toggle Rec.
              </div>
            ) : (
              clip.tracks.map((tr) => {
                const owner = project.objects[tr.objectId];
                return (
                  <div
                    key={tr.id}
                    className="h-7 px-3 border-b border-[var(--pm-border)]/60 flex items-center justify-between text-xs"
                  >
                    <span className="truncate">{owner?.name || tr.objectId}</span>
                    <span className="text-[10px] font-mono-tabular text-[#38C9B0] shrink-0">{tr.property}</span>
                  </div>
                );
              })
            )}
          </div>

          {/* Right Frame Grid & Playhead */}
          <div
            className="flex-1 overflow-auto relative bg-[var(--pm-bg-main)]"
            onMouseMove={(e) => {
              if (!draggingKf) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const scrollLeft = e.currentTarget.scrollLeft;
              const frame = Math.round((e.clientX - rect.left + scrollLeft) / pxPerFrame);
              moveKeyframe(draggingKf.trackId, draggingKf.kfId, frame);
            }}
            onMouseUp={() => setDraggingKf(null)}
            onMouseLeave={() => setDraggingKf(null)}
          >
            <div style={{ width: `${totalWidth}px` }} className="relative min-h-full">
              {/* Frame Ruler */}
              <div
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const f = Math.round((e.clientX - rect.left) / pxPerFrame);
                  setCurrentFrame(f);
                }}
                className="h-6 border-b border-[var(--pm-border)] bg-[var(--pm-bg-secondary)] relative cursor-ew-resize"
              >
                {Array.from({ length: clip.durationFrames + 1 }).map((_, f) => (
                  <div
                    key={f}
                    style={{ left: `${f * pxPerFrame}px` }}
                    className="absolute top-0 bottom-0 border-l border-[var(--pm-border)]/50 pl-1 text-[10px] font-mono-tabular text-[var(--pm-text-secondary)] flex items-center"
                  >
                    {f % 2 === 0 || timelineZoom >= 1.5 ? f : ''}
                  </div>
                ))}
              </div>

              {/* Track Rows */}
              {clip.tracks.map((tr) => (
                <div
                  key={tr.id}
                  onDoubleClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const f = Math.max(0, Math.min(clip.durationFrames, Math.round((e.clientX - rect.left) / pxPerFrame)));
                    const obj = project.objects[tr.objectId];
                    if (obj) addOrUpdateKeyframe(tr.objectId, tr.property, f, getPropertyValue(obj, tr.property), 'linear');
                  }}
                  className="h-7 border-b border-[var(--pm-border)]/40 relative"
                >
                  {tr.keyframes.map((kf) => {
                    const isSel = selectedKf?.kfId === kf.id && selectedKf?.trackId === tr.id;
                    return (
                      <button
                        key={kf.id}
                        type="button"
                        aria-label={`Keyframe ${tr.property} frame ${kf.frame}`}
                        title={`${tr.property}: ${kf.value.toFixed(1)} @ F${kf.frame} (${kf.easing})`}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          setSelectedKf({ trackId: tr.id, kfId: kf.id });
                          setDraggingKf({ trackId: tr.id, kfId: kf.id });
                          setCurrentFrame(kf.frame);
                        }}
                        style={{ left: `${kf.frame * pxPerFrame}px` }}
                        className={`absolute top-1.5 -translate-x-1/2 w-3.5 h-3.5 rotate-45 border transition-transform cursor-grab ${
                          isSel
                            ? 'bg-[#38C9B0] border-white scale-110'
                            : 'bg-[#8B79FF] border-[#141414] hover:scale-110'
                        }`}
                      />
                    );
                  })}
                </div>
              ))}

              {/* Playhead Line */}
              <div
                style={{ left: `${currentFrame * pxPerFrame}px` }}
                className="absolute top-0 bottom-0 w-0.5 bg-[#38C9B0] pointer-events-none z-20"
              >
                <div className="w-2.5 h-2.5 -ml-1 bg-[#38C9B0] rotate-45" />
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Curve Graph View */
        <div className="flex-1 flex min-h-0 p-3 gap-4 overflow-hidden bg-[var(--pm-bg-main)]">
          {!activeTrackForGraph ? (
            <div className="flex-1 flex items-center justify-center text-xs text-[var(--pm-text-secondary)]">
              Add a keyframe track to inspect and edit interpolation curves.
            </div>
          ) : (
            <div className="flex-1 flex flex-col gap-1 min-h-0">
              <div className="flex items-center justify-between text-xs">
                <span>
                  Curve: <strong>{project.objects[activeTrackForGraph.objectId]?.name}</strong> ·{' '}
                  <span className="text-[#38C9B0] font-mono-tabular">{activeTrackForGraph.property}</span>
                </span>
                <span className="text-[11px] text-[var(--pm-text-secondary)]">
                  Click a node to adjust easing in the toolbar above
                </span>
              </div>
              <svg viewBox="0 0 600 120" className="w-full flex-1 bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] rounded">
                {/* Grid lines */}
                <line x1="0" y1="60" x2="600" y2="60" stroke="rgba(255,255,255,0.08)" />
                <line
                  x1={(currentFrame / Math.max(1, clip.durationFrames)) * 600}
                  y1="0"
                  x2={(currentFrame / Math.max(1, clip.durationFrames)) * 600}
                  y2="120"
                  stroke="#38C9B0"
                  strokeWidth="1.5"
                />
                {(() => {
                  const sorted = [...activeTrackForGraph.keyframes].sort((a, b) => a.frame - b.frame);
                  if (sorted.length === 0) return null;
                  const vals = sorted.map((k) => k.value);
                  const minV = Math.min(...vals);
                  const maxV = Math.max(...vals);
                  const span = Math.max(1, maxV - minV);
                  const pts = sorted.map((k) => ({
                    k,
                    x: (k.frame / Math.max(1, clip.durationFrames)) * 580 + 10,
                    y: 105 - ((k.value - minV) / span) * 90,
                  }));
                  const poly = pts.map((p) => `${p.x},${p.y}`).join(' ');
                  return (
                    <>
                      <polyline fill="none" stroke="#8B79FF" strokeWidth="2" points={poly} />
                      {pts.map((p) => (
                        <circle
                          key={p.k.id}
                          cx={p.x}
                          cy={p.y}
                          r={selectedKf?.kfId === p.k.id ? 6 : 4.5}
                          fill={selectedKf?.kfId === p.k.id ? '#38C9B0' : '#8B79FF'}
                          stroke="#141414"
                          strokeWidth="1.5"
                          className="cursor-pointer"
                          onClick={() => {
                            setSelectedKf({ trackId: activeTrackForGraph.id, kfId: p.k.id });
                            setCurrentFrame(p.k.frame);
                          }}
                        />
                      ))}
                    </>
                  );
                })()}
              </svg>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
