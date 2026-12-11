import type { PixelMotionProject, SceneObject, Transform2D } from '../types/studio';
import { clamp, computeWorldTransform } from './math';
import { hexToRgb } from './pixelPipeline';

export interface BrushOptions {
  size: number;
  opacity: number; // 0..1
  color: string;
  erase?: boolean;
  preserveTransparency?: boolean;
  mirrorX?: boolean;
}

export function setPixel(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a: number,
  erase = false,
  preserveTransparency = false
): void {
  if (x < 0 || x >= width || y < 0 || y >= height) return;
  const idx = (y * width + x) * 4;

  if (erase) {
    if (preserveTransparency) return;
    const factor = 1 - a / 255;
    data[idx + 3] = Math.round(data[idx + 3] * factor);
    if (data[idx + 3] === 0) {
      data[idx] = 0;
      data[idx + 1] = 0;
      data[idx + 2] = 0;
    }
    return;
  }

  if (preserveTransparency && data[idx + 3] === 0) return;

  const srcA = a / 255;
  const dstA = data[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0.001) return;

  data[idx] = Math.round((r * srcA + data[idx] * dstA * (1 - srcA)) / outA);
  data[idx + 1] = Math.round((g * srcA + data[idx + 1] * dstA * (1 - srcA)) / outA);
  data[idx + 2] = Math.round((b * srcA + data[idx + 2] * dstA * (1 - srcA)) / outA);
  data[idx + 3] = preserveTransparency ? data[idx + 3] : Math.round(outA * 255);
}

function stampSingleCenter(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  opts: BrushOptions
): void {
  const rgb = hexToRgb(opts.color);
  const alpha = Math.round(clamp(opts.opacity, 0, 1) * 255);
  const size = Math.max(1, Math.round(opts.size));
  const r = Math.floor(size / 2);

  if (size === 1) {
    setPixel(data, width, height, Math.round(cx), Math.round(cy), rgb.r, rgb.g, rgb.b, alpha, opts.erase, opts.preserveTransparency);
    return;
  }

  const startX = Math.round(cx) - r;
  const startY = Math.round(cy) - r;
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      const dist = Math.hypot(dx - (size - 1) / 2, dy - (size - 1) / 2);
      if (size <= 2 || dist <= size / 2 + 0.15) {
        setPixel(data, width, height, startX + dx, startY + dy, rgb.r, rgb.g, rgb.b, alpha, opts.erase, opts.preserveTransparency);
      }
    }
  }
}

export function drawBrushStamp(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  opts: BrushOptions
): void {
  stampSingleCenter(data, width, height, cx, cy, opts);
  if (opts.mirrorX) {
    const mirrorCx = width - 1 - Math.round(cx);
    if (mirrorCx !== Math.round(cx)) {
      stampSingleCenter(data, width, height, mirrorCx, cy, opts);
    }
  }
}

export function drawBresenhamLine(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: BrushOptions
): void {
  let ix0 = Math.round(x0);
  let iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);

  const dx = Math.abs(ix1 - ix0);
  const dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1;
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    drawBrushStamp(data, width, height, ix0, iy0, opts);
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      ix0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      iy0 += sy;
    }
  }
}

/**
 * Pixel-perfect filter: removes L-shaped corners from a 1px stroke sequence
 */
export function filterPixelPerfectPoints(points: Array<{ x: number; y: number }>): Array<{ x: number; y: number }> {
  if (points.length < 3) return points;
  const out: Array<{ x: number; y: number }> = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = out[out.length - 1];
    const curr = points[i];
    const next = points[i + 1];
    const isCorner =
      (prev.x === curr.x || prev.y === curr.y) &&
      (curr.x === next.x || curr.y === next.y) &&
      Math.abs(prev.x - next.x) === 1 &&
      Math.abs(prev.y - next.y) === 1;
    if (!isCorner) {
      out.push(curr);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

export function floodFillBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fillHex: string,
  tolerance = 16,
  contiguous = true,
  opacity = 1
): void {
  const sx = Math.round(startX);
  const sy = Math.round(startY);
  if (sx < 0 || sx >= width || sy < 0 || sy >= height) return;

  const startIdx = (sy * width + sx) * 4;
  const tr = data[startIdx];
  const tg = data[startIdx + 1];
  const tb = data[startIdx + 2];
  const ta = data[startIdx + 3];

  const fill = hexToRgb(fillHex);
  const fillA = Math.round(clamp(opacity, 0, 1) * 255);
  if (tr === fill.r && tg === fill.g && tb === fill.b && ta === fillA) return;

  const matches = (idx: number) => {
    const dr = Math.abs(data[idx] - tr);
    const dg = Math.abs(data[idx + 1] - tg);
    const db = Math.abs(data[idx + 2] - tb);
    const da = Math.abs(data[idx + 3] - ta);
    return Math.max(dr, dg, db, da) <= tolerance;
  };

  if (!contiguous) {
    for (let i = 0; i < data.length; i += 4) {
      if (matches(i)) {
        data[i] = fill.r;
        data[i + 1] = fill.g;
        data[i + 2] = fill.b;
        data[i + 3] = fillA;
      }
    }
    return;
  }

  const visited = new Uint8Array(width * height);
  const stack: number[] = [sx, sy];
  visited[sy * width + sx] = 1;

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    const idx = (y * width + x) * 4;

    data[idx] = fill.r;
    data[idx + 1] = fill.g;
    data[idx + 2] = fill.b;
    data[idx + 3] = fillA;

    const neighbors = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        const vIdx = ny * width + nx;
        if (!visited[vIdx] && matches(vIdx * 4)) {
          visited[vIdx] = 1;
          stack.push(nx, ny);
        }
      }
    }
  }
}

export function samplePixelColor(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number
): string | null {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= width || iy < 0 || iy >= height) return null;
  const idx = (iy * width + ix) * 4;
  if (data[idx + 3] === 0) return null;
  const toHex = (v: number) => v.toString(16).padStart(2, '0');
  return `#${toHex(data[idx])}${toHex(data[idx + 1])}${toHex(data[idx + 2])}`;
}

/**
 * Map world/canvas coordinates into a sprite's local pixel grid, accounting for world position,
 * rotation, scale/flip, and pivot.
 */
export function worldToLocalPixel(
  cx: number,
  cy: number,
  world: { x: number; y: number; rotation: number; scaleX: number; scaleY: number },
  transform: Pick<Transform2D, 'width' | 'height' | 'pivotX' | 'pivotY'>,
  imgW: number,
  imgH: number
): { lx: number; ly: number; inBounds: boolean } {
  const dx = cx - world.x;
  const dy = cy - world.y;
  const rad = (-world.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = dx * cos - dy * sin;
  const ry = dx * sin + dy * cos;
  const sx = Math.abs(world.scaleX) < 1e-4 ? 1 : world.scaleX;
  const sy = Math.abs(world.scaleY) < 1e-4 ? 1 : world.scaleY;
  const tw = Math.max(1, transform.width);
  const th = Math.max(1, transform.height);
  const ux = rx / sx + tw * transform.pivotX;
  const uy = ry / sy + th * transform.pivotY;
  const lx = Math.floor((ux / tw) * imgW);
  const ly = Math.floor((uy / th) * imgH);
  const inBounds = lx >= 0 && lx < imgW && ly >= 0 && ly < imgH;
  return { lx, ly, inBounds };
}

function isDrawableSprite(obj: SceneObject | undefined): boolean {
  if (!obj || !obj.visible || obj.locked) return false;
  if (obj.kind === 'image') return Boolean(obj.imageDataUrl);
  if (obj.kind === 'animated-image') return Boolean((obj.frames && obj.frames.length > 0) || obj.imageDataUrl);
  return false;
}

function findDrawableDescendant(project: PixelMotionProject, rootId: string): SceneObject | null {
  const queue = [...(project.objects[rootId]?.childrenIds ?? [])];
  const visited = new Set<string>();
  const matches: SceneObject[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const node = project.objects[id];
    if (!node) continue;
    if (isDrawableSprite(node)) matches.push(node);
    if (node.childrenIds.length > 0) queue.push(...node.childrenIds);
  }
  if (matches.length === 0) return null;
  matches.sort((a, b) => b.zOrder - a.zOrder);
  return matches[0];
}

/**
 * Resolve which pixel sprite should receive brush/bucket/eyedropper input:
 * 1) Selected drawable image/animated-image
 * 2) Child drawable sprite of selected bone/container (e.g. selecting Head Bone -> Head Sprite)
 * 3) Highest-zOrder drawable sprite under (cx, cy) if coordinates are provided
 * 4) Fallback to highest-zOrder visible unlocked drawable sprite in the project
 */
export function resolveDrawingTarget(
  project: PixelMotionProject,
  selectedIds: string[],
  cx?: number,
  cy?: number,
  currentFrame = 0,
  poseMode: 'pose' | 'rest' = 'pose'
): SceneObject | null {
  for (const sid of selectedIds) {
    const sel = project.objects[sid];
    if (!sel) continue;
    if (isDrawableSprite(sel)) return sel;
    if (sel.kind === 'bone' || sel.kind === 'container') {
      const child = findDrawableDescendant(project, sel.id);
      if (child) return child;
    }
  }

  const allDrawables = Object.values(project.objects)
    .filter((o) => isDrawableSprite(o))
    .sort((a, b) => b.zOrder - a.zOrder);

  if (cx !== undefined && cy !== undefined) {
    const clip = project.animations.find((a) => a.id === project.activeAnimationId);
    for (const candidate of allDrawables) {
      const w = computeWorldTransform(candidate.id, project.objects, clip, currentFrame, poseMode);
      const { inBounds } = worldToLocalPixel(
        cx,
        cy,
        w,
        candidate.transform,
        Math.max(1, Math.round(candidate.transform.width)),
        Math.max(1, Math.round(candidate.transform.height))
      );
      if (inBounds) return candidate;
    }
  }

  if (selectedIds.length > 0) {
    const sel = project.objects[selectedIds[0]];
    if (sel && (sel.kind === 'layer2d' || sel.kind === 'layer3d')) {
      const child = findDrawableDescendant(project, sel.id);
      if (child) return child;
    }
  }

  return allDrawables[0] ?? null;
}

export function normalizeHexColor(input: string): string | null {
  const raw = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    return `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`.toLowerCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(raw)) {
    return `#${raw.toLowerCase()}`;
  }
  return null;
}

export function generateColorShades(hex: string): string[] {
  const { r, g, b } = hexToRgb(hex);
  const factors = [-0.55, -0.35, -0.18, 0, 0.2, 0.42, 0.68];
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return factors.map((f) => {
    if (f < 0) {
      const k = 1 + f;
      return `#${toHex(r * k)}${toHex(g * k)}${toHex(b * k)}`;
    }
    if (f > 0) {
      return `#${toHex(r + (255 - r) * f)}${toHex(g + (255 - g) * f)}${toHex(b + (255 - b) * f)}`;
    }
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  });
}
