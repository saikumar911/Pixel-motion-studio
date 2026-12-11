import type {
  AdvancedBrushSubTool,
  EyeStyle,
  HairStyle,
  MouthStyle,
  PixelMotionProject,
  SceneObject,
  ToolId,
} from '../types/studio';
import { clamp, computeWorldTransform } from './math';
import {
  generateColorShades,
  resolveDrawingTarget,
  setPixel,
  worldToLocalPixel,
} from './drawing';
import { hexToRgb } from './pixelPipeline';

export interface HeadSelectionResult {
  isHead: boolean;
  reason: string;
  targetId: string | null;
  targetName: string | null;
  /** Local pixel region within the target sprite (or null if no pixel target yet) */
  localRegion: { x: number; y: number; w: number; h: number } | null;
}

export interface PixelStampPoint {
  x: number;
  y: number;
  hex: string;
}

export interface AdvancedBrushGenerateParams {
  subTool: AdvancedBrushSubTool;
  style: EyeStyle | MouthStyle | HairStyle;
  centerX: number;
  centerY: number;
  regionW: number;
  regionH: number;
  primaryColor: string;
  secondaryColor?: string;
  scale?: number;
  opacity?: number;
  preserveTransparency?: boolean;
  clipRect?: { x: number; y: number; w: number; h: number } | null;
}

export function isAdvancedBrushTool(tool: ToolId): boolean {
  return tool === 'adv-eyes' || tool === 'adv-mouth' || tool === 'adv-hair';
}

export function toolToAdvancedSubTool(tool: ToolId): AdvancedBrushSubTool | null {
  if (tool === 'adv-eyes') return 'eyes';
  if (tool === 'adv-mouth') return 'mouth';
  if (tool === 'adv-hair') return 'hair';
  return null;
}

const HEAD_NAME_RE = /\b(head|helm|helmet|face|skull|mask|visor|portrait|cranium|hood|crown|brow)\b/i;
const NON_HEAD_NAME_RE = /\b(floor|backdrop|background|bg|wall|ground|sword|blade|weapon|leg|greave|foot|boot|arm|torso|chest|cape|torch|flame|light|camera|label)\b/i;

function hasHeadAncestor(project: PixelMotionProject, obj: SceneObject): boolean {
  let curr: SceneObject | undefined = obj;
  let guard = 0;
  while (curr && guard < 16) {
    if (HEAD_NAME_RE.test(curr.name)) return true;
    curr = curr.parentId ? project.objects[curr.parentId] : undefined;
    guard++;
  }
  return false;
}

function isHeadLikeProportions(w: number, h: number): boolean {
  if (w < 6 || h < 6) return false;
  const aspect = w / h;
  return aspect >= 0.55 && aspect <= 1.65;
}

export function findOpaquePixelBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number
): { x: number; y: number; w: number; h: number } | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = data[(y * width + x) * 4 + 3];
      if (a > 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/**
 * Determine whether the active selection represents a head-shaped region or head part,
 * unlocking the Eyes, Mouth, and Hair sub-tools of the Advanced Pixel Brush.
 */
export function detectHeadSelection(
  project: PixelMotionProject | null,
  selectedIds: string[],
  selectionRect: { x: number; y: number; w: number; h: number } | null,
  selectionShape: 'rect' | 'ellipse' | null = null,
  currentFrame = 0,
  poseMode: 'pose' | 'rest' = 'pose'
): HeadSelectionResult {
  if (!project) {
    return {
      isHead: false,
      reason: 'No active project',
      targetId: null,
      targetName: null,
      localRegion: null,
    };
  }

  const target = resolveDrawingTarget(project, selectedIds, undefined, undefined, currentFrame, poseMode);

  const mapWorldRectToLocal = (
    rect: { x: number; y: number; w: number; h: number },
    obj: SceneObject
  ): { x: number; y: number; w: number; h: number } => {
    const clip = project.animations.find((a) => a.id === project.activeAnimationId);
    const w = computeWorldTransform(obj.id, project.objects, clip, currentFrame, poseMode);
    const imgW = Math.max(1, Math.round(obj.transform.width));
    const imgH = Math.max(1, Math.round(obj.transform.height));
    const corners = [
      worldToLocalPixel(rect.x, rect.y, w, obj.transform, imgW, imgH),
      worldToLocalPixel(rect.x + rect.w, rect.y, w, obj.transform, imgW, imgH),
      worldToLocalPixel(rect.x, rect.y + rect.h, w, obj.transform, imgW, imgH),
      worldToLocalPixel(rect.x + rect.w, rect.y + rect.h, w, obj.transform, imgW, imgH),
    ];
    const minX = clamp(Math.min(...corners.map((c) => c.lx)), 0, imgW - 1);
    const maxX = clamp(Math.max(...corners.map((c) => c.lx)), 0, imgW);
    const minY = clamp(Math.min(...corners.map((c) => c.ly)), 0, imgH - 1);
    const maxY = clamp(Math.max(...corners.map((c) => c.ly)), 0, imgH);
    return {
      x: minX,
      y: minY,
      w: Math.max(4, maxX - minX),
      h: Math.max(4, maxY - minY),
    };
  };

  // 1) Explicit marquee selection with head/oval proportions
  if (selectionRect && selectionRect.w >= 6 && selectionRect.h >= 6) {
    const aspect = selectionRect.w / selectionRect.h;
    const ellipticalOk = selectionShape === 'ellipse' && aspect >= 0.45 && aspect <= 1.85;
    const compactRectOk = isHeadLikeProportions(selectionRect.w, selectionRect.h) && selectionRect.w <= 96 && selectionRect.h <= 96;
    if (ellipticalOk || compactRectOk) {
      const localRegion = target
        ? mapWorldRectToLocal(selectionRect, target)
        : { x: 0, y: 0, w: Math.round(selectionRect.w), h: Math.round(selectionRect.h) };
      return {
        isHead: true,
        reason: selectionShape === 'ellipse' ? 'Elliptical Head Marquee' : 'Head-Proportioned Selection',
        targetId: target?.id ?? null,
        targetName: target?.name ?? 'Marquee Selection',
        localRegion,
      };
    }
  }

  // 2) Selected object inspection
  for (const sid of selectedIds) {
    const sel = project.objects[sid];
    if (!sel) continue;

    const defaultRegion = target
      ? {
          x: 0,
          y: 0,
          w: Math.max(8, Math.round(target.transform.width)),
          h: Math.max(8, Math.round(target.transform.height)),
        }
      : {
          x: 0,
          y: 0,
          w: Math.max(8, Math.round(sel.transform.width || 24)),
          h: Math.max(8, Math.round(sel.transform.height || 24)),
        };

    // Named head/helm/face part or child of Head Bone
    if (HEAD_NAME_RE.test(sel.name) || hasHeadAncestor(project, sel)) {
      return {
        isHead: true,
        reason: `Head Part (${sel.name})`,
        targetId: target?.id ?? null,
        targetName: target?.name ?? sel.name,
        localRegion: defaultRegion,
      };
    }

    // Circle or ellipse shape with head proportions
    if (
      sel.kind === 'shape' &&
      (sel.shapeType === 'circle' || sel.shapeType === 'ellipse' || sel.shapeType === 'rounded-rect') &&
      isHeadLikeProportions(sel.transform.width, sel.transform.height)
    ) {
      return {
        isHead: true,
        reason: `Head Shape (${sel.shapeType})`,
        targetId: target?.id ?? sel.id,
        targetName: sel.name,
        localRegion: defaultRegion,
      };
    }

    // Compact head-proportioned sprite (excluding backdrop/floor/limbs/weapons)
    if (
      (sel.kind === 'image' || sel.kind === 'animated-image') &&
      !NON_HEAD_NAME_RE.test(sel.name) &&
      isHeadLikeProportions(sel.transform.width, sel.transform.height) &&
      Math.max(sel.transform.width, sel.transform.height) <= 72
    ) {
      return {
        isHead: true,
        reason: `Head-Sized Sprite (${sel.name})`,
        targetId: sel.id,
        targetName: sel.name,
        localRegion: defaultRegion,
      };
    }
  }

  return {
    isHead: false,
    reason: 'Select a head/helm layer, circle shape, or elliptical selection',
    targetId: target?.id ?? null,
    targetName: target?.name ?? null,
    localRegion: null,
  };
}

/**
 * Compute default anatomical anchor coordinates inside a head region
 * for one-click generation of Eyes, Mouth, or Hair.
 */
export function getHeadFeatureAnchor(
  subTool: AdvancedBrushSubTool,
  region: { x: number; y: number; w: number; h: number }
): { cx: number; cy: number } {
  const cx = Math.round(region.x + region.w / 2);
  if (subTool === 'eyes') {
    return { cx, cy: Math.round(region.y + region.h * 0.48) };
  }
  if (subTool === 'mouth') {
    return { cx, cy: Math.round(region.y + region.h * 0.68) };
  }
  return { cx, cy: Math.round(region.y + region.h * 0.22) };
}

/**
 * Deterministic procedural pixel-art stamp generator for Eyes, Mouth, and Hair.
 */
export function buildAdvancedBrushPixels(params: AdvancedBrushGenerateParams): PixelStampPoint[] {
  const {
    subTool,
    style,
    centerX,
    centerY,
    regionW,
    regionH,
    primaryColor,
    secondaryColor = '#ffffff',
    scale = 1,
  } = params;

  const shades = generateColorShades(primaryColor);
  const darkTone = shades[0] || '#181425';
  const midDarkTone = shades[1] || primaryColor;
  const baseTone = primaryColor;
  const lightTone = shades[5] || '#ffffff';
  const highlightTone = shades[6] || '#ffffff';
  const outlineDark = '#181425';
  const sclera = secondaryColor === primaryColor ? '#f2f5ff' : secondaryColor;

  const points: PixelStampPoint[] = [];
  const s = clamp(Math.round(scale), 1, 3);

  const addPx = (dx: number, dy: number, hex: string) => {
    for (let sy = 0; sy < s; sy++) {
      for (let sx = 0; sx < s; sx++) {
        points.push({
          x: Math.round(centerX + dx * s + sx),
          y: Math.round(centerY + dy * s + sy),
          hex,
        });
      }
    }
  };

  if (subTool === 'eyes') {
    const eyeStyle = style as EyeStyle;
    const halfSpan = Math.max(2, Math.min(8, Math.round(regionW / (7 * s))));

    const drawPair = (offsets: Array<{ dx: number; dy: number; hex: string }>, mirrorLeftRight = true) => {
      for (const p of offsets) {
        addPx(halfSpan + p.dx, p.dy, p.hex);
        if (mirrorLeftRight) {
          addPx(-halfSpan - p.dx, p.dy, p.hex);
        } else {
          addPx(-halfSpan + p.dx, p.dy, p.hex);
        }
      }
    };

    if (eyeStyle === 'pixel-dot') {
      drawPair([
        { dx: 0, dy: 0, hex: baseTone },
        { dx: 0, dy: -1, hex: darkTone },
      ]);
    } else if (eyeStyle === 'knight-glow') {
      drawPair([
        { dx: -1, dy: 0, hex: outlineDark },
        { dx: 0, dy: -1, hex: outlineDark },
        { dx: 1, dy: -1, hex: outlineDark },
        { dx: 0, dy: 0, hex: baseTone },
        { dx: 1, dy: 0, hex: lightTone },
        { dx: 0, dy: 1, hex: midDarkTone },
        { dx: 1, dy: 1, hex: outlineDark },
      ]);
    } else if (eyeStyle === 'anime') {
      drawPair(
        [
          { dx: -1, dy: -1, hex: outlineDark },
          { dx: 0, dy: -1, hex: outlineDark },
          { dx: 1, dy: -1, hex: outlineDark },
          { dx: -1, dy: 0, hex: sclera },
          { dx: 0, dy: 0, hex: darkTone },
          { dx: 1, dy: 0, hex: lightTone },
          { dx: -1, dy: 1, hex: sclera },
          { dx: 0, dy: 1, hex: baseTone },
          { dx: 1, dy: 1, hex: baseTone },
        ],
        true
      );
    } else if (eyeStyle === 'visor-slit') {
      const span = Math.max(3, halfSpan + 2);
      for (let x = -span; x <= span; x++) {
        addPx(x, -1, outlineDark);
        addPx(x, 1, outlineDark);
        addPx(x, 0, Math.abs(x) >= span - 1 ? midDarkTone : Math.abs(x) <= 1 ? highlightTone : baseTone);
      }
    } else {
      // determined
      drawPair([
        { dx: -1, dy: -2, hex: outlineDark },
        { dx: 0, dy: -1, hex: outlineDark },
        { dx: 1, dy: -1, hex: outlineDark },
        { dx: 0, dy: 0, hex: baseTone },
        { dx: 1, dy: 0, hex: sclera },
        { dx: 0, dy: 1, hex: darkTone },
      ]);
    }
  } else if (subTool === 'mouth') {
    const mouthStyle = style as MouthStyle;
    const halfW = Math.max(2, Math.min(5, Math.round(regionW / (9 * s))));

    if (mouthStyle === 'neutral') {
      for (let x = -halfW; x <= halfW; x++) {
        addPx(x, 0, Math.abs(x) === halfW ? midDarkTone : darkTone);
      }
    } else if (mouthStyle === 'smile') {
      addPx(-halfW, -1, midDarkTone);
      addPx(halfW, -1, midDarkTone);
      for (let x = -halfW + 1; x <= halfW - 1; x++) {
        addPx(x, 0, darkTone);
      }
      if (halfW >= 2) {
        addPx(0, 1, midDarkTone);
      }
    } else if (mouthStyle === 'smirk') {
      for (let x = -halfW; x <= halfW - 1; x++) {
        addPx(x, 0, darkTone);
      }
      addPx(halfW, -1, darkTone);
      addPx(halfW - 1, -1, lightTone);
    } else if (mouthStyle === 'open-o') {
      addPx(-1, -1, outlineDark);
      addPx(0, -1, outlineDark);
      addPx(1, -1, outlineDark);
      addPx(-1, 0, outlineDark);
      addPx(0, 0, baseTone);
      addPx(1, 0, outlineDark);
      addPx(-1, 1, outlineDark);
      addPx(0, 1, darkTone);
      addPx(1, 1, outlineDark);
    } else {
      // grit
      for (let x = -halfW; x <= halfW; x++) {
        addPx(x, -1, outlineDark);
        addPx(x, 1, outlineDark);
        addPx(x, 0, x % 2 === 0 ? '#f2f5ff' : '#cbd5e1');
      }
    }
  } else if (subTool === 'hair') {
    const hairStyle = style as HairStyle;
    const halfW = Math.max(4, Math.min(11, Math.round(regionW / (2.7 * s))));
    const crownH = Math.max(3, Math.min(7, Math.round(regionH / (5.5 * s))));

    if (hairStyle === 'spiky') {
      for (let x = -halfW; x <= halfW; x++) {
        const spike = Math.abs(x % 3) === 0 ? -crownH - 1 : Math.abs(x % 2) === 0 ? -crownH : -crownH + 1;
        for (let y = spike; y <= 0; y++) {
          const isEdge = y === spike || Math.abs(x) === halfW;
          const isHighlight = y === spike + 1 && x < 0;
          addPx(x, y, isEdge ? darkTone : isHighlight ? lightTone : baseTone);
        }
      }
      // Sideburns
      for (let y = 1; y <= 3; y++) {
        addPx(-halfW, y, darkTone);
        addPx(-halfW + 1, y, baseTone);
        addPx(halfW, y, darkTone);
        addPx(halfW - 1, y, midDarkTone);
      }
    } else if (hairStyle === 'mohawk') {
      const crestW = Math.max(1, Math.floor(halfW / 3));
      for (let y = -crownH - 2; y <= 1; y++) {
        for (let x = -crestW; x <= crestW; x++) {
          const isRim = y === -crownH - 2 || Math.abs(x) === crestW;
          const isLight = x === 0 && y < -1;
          addPx(x, y, isRim ? darkTone : isLight ? highlightTone : baseTone);
        }
      }
    } else if (hairStyle === 'bob') {
      for (let x = -halfW; x <= halfW; x++) {
        const arch = Math.round((x * x) / Math.max(4, halfW * 2));
        const topY = -crownH + arch;
        for (let y = topY; y <= 1; y++) {
          const isRim = y === topY || Math.abs(x) === halfW;
          const isHighlight = y === topY + 1 && x >= -halfW + 2 && x <= 1;
          addPx(x, y, isRim ? darkTone : isHighlight ? lightTone : baseTone);
        }
      }
      for (let y = 2; y <= crownH + 3; y++) {
        addPx(-halfW, y, darkTone);
        addPx(-halfW + 1, y, baseTone);
        addPx(halfW, y, darkTone);
        addPx(halfW - 1, y, midDarkTone);
      }
    } else if (hairStyle === 'bangs') {
      for (let x = -halfW; x <= halfW; x++) {
        const topY = -crownH + (Math.abs(x) >= halfW - 1 ? 1 : 0);
        const bottomY = Math.abs(x % 3) === 1 ? 2 : 1;
        for (let y = topY; y <= bottomY; y++) {
          const isRim = y === topY || y === bottomY || Math.abs(x) === halfW;
          const isHighlight = y === 0 && x < 2 && x > -halfW + 1;
          addPx(x, y, isRim ? darkTone : isHighlight ? lightTone : baseTone);
        }
      }
    } else {
      // flowing
      for (let x = -halfW; x <= halfW; x++) {
        const partOffset = Math.abs(x) <= 1 ? 1 : 0;
        const topY = -crownH + (Math.abs(x) >= halfW - 1 ? 1 : 0);
        for (let y = topY; y <= 1 - partOffset; y++) {
          const isRim = y === topY || Math.abs(x) === halfW;
          addPx(x, y, isRim ? darkTone : y === topY + 1 ? lightTone : baseTone);
        }
      }
      for (let y = 1; y <= crownH + 5; y++) {
        const flare = y > crownH + 2 ? 1 : 0;
        addPx(-halfW - flare, y, darkTone);
        addPx(-halfW + 1 - flare, y, baseTone);
        addPx(halfW + flare, y, darkTone);
        addPx(halfW - 1 + flare, y, midDarkTone);
      }
    }
  }

  return points;
}

export function applyAdvancedBrushToBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  params: AdvancedBrushGenerateParams
): PixelStampPoint[] {
  const points = buildAdvancedBrushPixels(params);
  const alpha = Math.round(clamp(params.opacity ?? 1, 0, 1) * 255);
  const clip = params.clipRect;

  for (const pt of points) {
    if (clip) {
      if (pt.x < clip.x || pt.x >= clip.x + clip.w || pt.y < clip.y || pt.y >= clip.y + clip.h) {
        continue;
      }
    }
    const rgb = hexToRgb(pt.hex);
    setPixel(
      data,
      width,
      height,
      pt.x,
      pt.y,
      rgb.r,
      rgb.g,
      rgb.b,
      alpha,
      false,
      Boolean(params.preserveTransparency)
    );
  }
  return points;
}

/**
 * Directly applies the Advanced Pixel Brush (Eyes, Mouth, or Hair)
 * onto an existing 2D CanvasRenderingContext2D.
 */
export function applyAdvancedBrushToContext(
  ctx: CanvasRenderingContext2D,
  params: AdvancedBrushGenerateParams
): PixelStampPoint[] {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  const imgData = ctx.getImageData(0, 0, width, height);
  const painted = applyAdvancedBrushToBuffer(imgData.data, width, height, params);
  ctx.putImageData(imgData, 0, 0);
  return painted;
}
