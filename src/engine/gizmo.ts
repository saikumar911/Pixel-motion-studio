import type { SceneObject, ToolId } from '../types/studio';
import { clamp, snapValue } from './math';

export type GizmoHandleHit =
  | 'move-xy'
  | 'move-x'
  | 'move-y'
  | 'scale-x'
  | 'scale-y'
  | 'scale-xy'
  | 'scale-corner'
  | 'rotate';

export type GizmoMode = 'move' | 'scale' | 'rotate' | 'transform';

export interface GizmoScreenLayout {
  px: number;
  py: number;
  arrowLen: number;
  bx: number;
  by: number;
  bw: number;
  bh: number;
  mode?: GizmoMode;
  showScaleHandles: boolean;
  showRotateHandle: boolean;
  rotateHandleX: number;
  rotateHandleY: number;
}

const TRANSFORM_GIZMO_TOOLS = new Set<ToolId>(['select', 'move', 'scale', 'rotate', 'transform', 'text']);

/**
 * Show XY gizmo handles for transform/select/text tools,
 * and for ALL tools whenever a Text object is selected.
 */
export function shouldShowTransformGizmo(activeTool: ToolId, obj: SceneObject | undefined): boolean {
  if (!obj || !obj.visible || obj.locked) return false;
  if (obj.kind === 'layer2d' || obj.kind === 'layer3d' || obj.kind === 'container') return false;
  if (obj.kind === 'text') return true;
  return TRANSFORM_GIZMO_TOOLS.has(activeTool);
}

export function getGizmoMode(activeTool: ToolId, obj: SceneObject | undefined): GizmoMode {
  if (!obj || obj.kind === 'bone') return 'move';
  if (activeTool === 'scale') return 'scale';
  if (activeTool === 'rotate') return 'rotate';
  if (activeTool === 'transform') return 'transform';
  return 'move';
}

export function hitTestGizmoHandle(
  screenX: number,
  screenY: number,
  layout: GizmoScreenLayout
): GizmoHandleHit | null {
  const dx = screenX - layout.px;
  const dy = screenY - layout.py;
  const isScaleMode = layout.mode === 'scale';

  // 1) Center handle (uniform XY scale in Scale mode, free XY move otherwise)
  const centerHit = isScaleMode ? 11 : 9;
  if (Math.abs(dx) <= centerHit && Math.abs(dy) <= centerHit) {
    return isScaleMode ? 'scale-xy' : 'move-xy';
  }

  // 2) Red X-axis handle (+X rightward)
  const axisReach = layout.arrowLen + (isScaleMode ? 18 : 14);
  const axisHalfBand = isScaleMode ? 13 : 10;
  if (dx >= centerHit && dx <= axisReach && Math.abs(dy) <= axisHalfBand) {
    return isScaleMode ? 'scale-x' : 'move-x';
  }

  // 3) Green Y-axis handle (+Y downward matching canvas Y coordinates)
  if (dy >= centerHit && dy <= axisReach && Math.abs(dx) <= axisHalfBand) {
    return isScaleMode ? 'scale-y' : 'move-y';
  }

  // 4) Rotation knob
  if (layout.showRotateHandle) {
    if (Math.hypot(screenX - layout.rotateHandleX, screenY - layout.rotateHandleY) <= 10) {
      return 'rotate';
    }
  }

  // 5) Corner scale handles (for Transform Box mode)
  if (layout.showScaleHandles) {
    const corners: Array<[number, number]> = [
      [layout.bx, layout.by],
      [layout.bx + layout.bw, layout.by],
      [layout.bx, layout.by + layout.bh],
      [layout.bx + layout.bw, layout.by + layout.bh],
    ];
    for (const [cx, cy] of corners) {
      if (Math.hypot(screenX - cx, screenY - cy) <= 9) {
        return 'scale-corner';
      }
    }
  }

  return null;
}

export function computeConstrainedMove(
  origX: number,
  origY: number,
  deltaCX: number,
  deltaCY: number,
  axis: 'x' | 'y' | 'xy',
  snap: number
): { x: number; y: number } {
  const rawX = axis === 'y' ? origX : origX + deltaCX;
  const rawY = axis === 'x' ? origY : origY + deltaCY;
  return {
    x: axis === 'y' ? origX : snap > 0 ? snapValue(rawX, snap, true) : rawX,
    y: axis === 'x' ? origY : snap > 0 ? snapValue(rawY, snap, true) : rawY,
  };
}

export function computeConstrainedScale(
  origScaleX: number,
  origScaleY: number,
  deltaCX: number,
  deltaCY: number,
  baseWidth: number,
  baseHeight: number,
  axis: 'x' | 'y' | 'xy',
  uniform = false
): { scaleX: number; scaleY: number } {
  const wRef = Math.max(8, Math.abs(baseWidth));
  const hRef = Math.max(8, Math.abs(baseHeight));
  const sx = clamp(Number((origScaleX + (deltaCX * 2) / wRef).toFixed(2)), 0.1, 16);
  const sy = clamp(Number((origScaleY + (deltaCY * 2) / hRef).toFixed(2)), 0.1, 16);

  if (axis === 'x') {
    return { scaleX: sx, scaleY: origScaleY };
  }
  if (axis === 'y') {
    return { scaleX: origScaleX, scaleY: sy };
  }
  if (uniform) {
    const dominant = Math.abs(deltaCX) >= Math.abs(deltaCY) ? sx : sy;
    const ratio = origScaleX !== 0 ? dominant / origScaleX : 1;
    return {
      scaleX: dominant,
      scaleY: clamp(Number((origScaleY * ratio).toFixed(2)), 0.1, 16),
    };
  }
  return { scaleX: sx, scaleY: sy };
}

export function computeScaleFromDelta(
  origScaleX: number,
  origScaleY: number,
  deltaCX: number,
  deltaCY: number,
  baseWidth: number,
  baseHeight: number,
  uniform = false
): { scaleX: number; scaleY: number } {
  return computeConstrainedScale(origScaleX, origScaleY, deltaCX, deltaCY, baseWidth, baseHeight, 'xy', uniform);
}
