import React from 'react';
import { useStudioStore } from '../store/useStudioStore';

export const StatusBar: React.FC = () => {
  const { project, cursorCanvasPos, zoom, selectedIds, currentFrame, activeTool, poseMode, workspaceMode } = useStudioStore();
  if (!project) return null;

  const selected = selectedIds.length === 1 ? project.objects[selectedIds[0]] : null;
  const clip = project.animations.find((a) => a.id === project.activeAnimationId);

  return (
    <footer className="h-6 bg-[var(--pm-bg-panel)] border-t border-[var(--pm-border)] px-3 flex items-center justify-between text-[11px] text-[var(--pm-text-secondary)] select-none shrink-0 font-mono-tabular">
      <div className="flex items-center gap-4 min-w-0 truncate">
        <span>Tool: {activeTool}</span>
        <span>
          Canvas: {project.settings.width}×{project.settings.height}
        </span>
        <span>
          Cursor: {cursorCanvasPos ? `${Math.round(cursorCanvasPos.x)}, ${Math.round(cursorCanvasPos.y)}` : '—'}
        </span>
        {selected && <span className="truncate">Selected: {selected.name} ({selected.kind})</span>}
        {selectedIds.length > 1 && <span>Selected: {selectedIds.length} objects</span>}
      </div>

      <div className="flex items-center gap-4 shrink-0">
        <span>Mode: {workspaceMode === '3d' ? '3D Studio' : poseMode === 'rest' ? 'Rest Pose' : 'Animate Pose'}</span>
        <span>
          Frame: {currentFrame}/{clip?.durationFrames ?? 24} · {clip?.fps ?? project.settings.fps} FPS
        </span>
        <span>Zoom: {Math.round(zoom * 100)}%</span>
      </div>
    </footer>
  );
};
