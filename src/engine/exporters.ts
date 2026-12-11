import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import JSZip from 'jszip';
import type { AnimationClip, PixelMotionProject, SceneObject } from '../types/studio';
import { computeWorldTransform, getBoneWorldSegment, getEvaluatedObjectState } from './math';
import { apply2DLightingToBuffer, hexToRgb, processPixelBuffer } from './pixelPipeline';
import { evaluateParticlesAtTime } from './particles';
import { loadImageElement } from './importers';

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const imageCache = new Map<string, HTMLImageElement>();

export async function getCachedImage(dataUrl: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(dataUrl);
  if (cached && cached.complete) return cached;
  const img = await loadImageElement(dataUrl);
  imageCache.set(dataUrl, img);
  return img;
}

/**
 * Render an entire 2D PixelMotion scene frame onto an offscreen canvas at exact canvas resolution
 */
export async function renderSceneFrameToCanvas(
  project: PixelMotionProject,
  frame: number,
  clip: AnimationClip | undefined,
  options?: {
    transparent?: boolean;
    backgroundColor?: string;
    onlyObjectIds?: Set<string>;
    scale?: number;
    poseMode?: 'pose' | 'rest';
    applyCamera?: boolean;
  }
): Promise<HTMLCanvasElement> {
  const scale = Math.max(1, Math.round(options?.scale ?? 1));
  const width = project.settings.width;
  const height = project.settings.height;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const transparent = options?.transparent ?? project.settings.transparentBackground;
  const bg = options?.backgroundColor ?? project.settings.backgroundColor;
  if (!transparent) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  ctx.save();
  ctx.scale(scale, scale);

  // Camera2D transform if active
  if (options?.applyCamera) {
    const activeCam = Object.values(project.objects).find((o) => o.kind === 'camera2d' && o.visible && o.camera2d?.active);
    if (activeCam && activeCam.camera2d) {
      const camWorld = computeWorldTransform(activeCam.id, project.objects, clip, frame, options?.poseMode ?? 'pose');
      ctx.translate(width / 2, height / 2);
      ctx.scale(activeCam.camera2d.zoom, activeCam.camera2d.zoom);
      ctx.rotate((-camWorld.rotation * Math.PI) / 180);
      ctx.translate(-camWorld.x, -camWorld.y);
    }
  }

  const allObjects = Object.values(project.objects).sort((a, b) => a.zOrder - b.zOrder);
  const lights = allObjects
    .filter((o) => o.kind === 'light2d' && o.visible && o.light2d)
    .map((o) => {
      const w = computeWorldTransform(o.id, project.objects, clip, frame, options?.poseMode ?? 'pose');
      return { x: w.x, y: w.y, config: o.light2d! };
    });

  const timeSec = frame / Math.max(1, clip?.fps || project.settings.fps);

  for (const obj of allObjects) {
    if (obj.kind === 'layer2d' || obj.kind === 'layer3d' || obj.kind === 'container' || obj.kind === 'bone' || obj.kind === 'light2d' || obj.kind === 'camera2d') {
      continue;
    }
    if (options?.onlyObjectIds && !options.onlyObjectIds.has(obj.id)) continue;

    // Check ancestor visibility
    let visible = obj.visible;
    let currParent = obj.parentId ? project.objects[obj.parentId] : undefined;
    while (currParent) {
      if (!currParent.visible) visible = false;
      currParent = currParent.parentId ? project.objects[currParent.parentId] : undefined;
    }
    if (!visible) continue;

    const evalState = getEvaluatedObjectState(obj, clip, frame, options?.poseMode ?? 'pose');
    if (!evalState.visible || evalState.opacity <= 0.005) continue;

    const world = computeWorldTransform(obj.id, project.objects, clip, frame, options?.poseMode ?? 'pose');

    ctx.save();
    ctx.globalAlpha = evalState.opacity;
    ctx.globalCompositeOperation = (obj.blendMode === 'add' ? 'lighter' : obj.blendMode) as GlobalCompositeOperation;

    if (obj.kind === 'particle' && obj.particle) {
      const parts = evaluateParticlesAtTime(world.x, world.y, obj.particle, timeSec, obj.zOrder + 7);
      for (const p of parts) {
        ctx.save();
        ctx.globalAlpha = evalState.opacity * p.alpha;
        ctx.fillStyle = `rgb(${p.r},${p.g},${p.b})`;
        ctx.translate(Math.round(p.x), Math.round(p.y));
        ctx.rotate((p.rotation * Math.PI) / 180);
        const s = Math.max(1, Math.round(p.size));
        ctx.fillRect(-Math.floor(s / 2), -Math.floor(s / 2), s, s);
        ctx.restore();
      }
      ctx.restore();
      continue;
    }

    ctx.translate(world.x, world.y);
    ctx.rotate((world.rotation * Math.PI) / 180);
    ctx.scale(world.scaleX, world.scaleY);
    if (evalState.transform.skewX !== 0 || evalState.transform.skewY !== 0) {
      ctx.transform(1, Math.tan((evalState.transform.skewY * Math.PI) / 180), Math.tan((evalState.transform.skewX * Math.PI) / 180), 1, 0, 0);
    }

    const w = evalState.transform.width;
    const h = evalState.transform.height;
    const ox = -w * evalState.transform.pivotX;
    const oy = -h * evalState.transform.pivotY;

    if ((obj.kind === 'image' || obj.kind === 'animated-image') && (obj.imageDataUrl || (obj.frames && obj.frames.length > 0))) {
      let srcUrl = obj.imageDataUrl;
      if (obj.kind === 'animated-image' && obj.frames && obj.frames.length > 0) {
        const fIdx = Math.floor(frame) % obj.frames.length;
        srcUrl = obj.frames[fIdx]?.dataUrl || srcUrl;
      }
      if (srcUrl) {
        const img = await getCachedImage(srcUrl);
        const tmp = document.createElement('canvas');
        tmp.width = Math.max(1, img.width);
        tmp.height = Math.max(1, img.height);
        const tCtx = tmp.getContext('2d')!;
        tCtx.imageSmoothingEnabled = obj.resampling === 'linear';
        tCtx.drawImage(img, 0, 0);

        const shaderCopy = { ...obj.shader, pixelSize: evalState.pixelSize, ditherAmount: evalState.ditherAmount, colorCyclingSpeed: evalState.colorCyclingSpeed };
        if (shaderCopy.enabled || obj.depthDisplacement?.enabled || lights.length > 0) {
          const imgData = tCtx.getImageData(0, 0, tmp.width, tmp.height);
          const pal = project.palettes.find((p) => p.id === shaderCopy.paletteId)?.colors || shaderCopy.customPalette;
          const processed = processPixelBuffer(imgData.data, tmp.width, tmp.height, shaderCopy, pal, timeSec, obj.depthDisplacement);
          let finalData = processed.data;
          if (lights.length > 0) {
            finalData = apply2DLightingToBuffer(
              finalData,
              processed.width,
              processed.height,
              world.x,
              world.y,
              lights,
              project.settings.ambientLightColor,
              project.settings.ambientLightIntensity
            );
          }
          const outImg = new ImageData(new Uint8ClampedArray(finalData), processed.width, processed.height);
          tCtx.putImageData(outImg, 0, 0);
        }

        // Mesh Deformation rendering if bound
        if (obj.mesh?.enabled && obj.mesh.vertices.length > 0) {
          drawDeformedMesh(ctx, tmp, obj, ox, oy, w, h, project, clip, frame, options?.poseMode ?? 'pose');
        } else {
          ctx.imageSmoothingEnabled = obj.resampling === 'linear';
          ctx.drawImage(tmp, ox, oy, w, h);
        }
      }
    } else if (obj.kind === 'shape') {
      drawShapeObject(ctx, obj, ox, oy, w, h);
    } else if (obj.kind === 'gradient' && obj.gradient) {
      drawGradientObject(ctx, obj, ox, oy, w, h);
    } else if (obj.kind === 'text') {
      drawTextObject(ctx, obj, ox, oy, w);
    }

    ctx.restore();
  }

  ctx.restore();
  return canvas;
}

export function drawShapeObject(
  ctx: CanvasRenderingContext2D,
  obj: SceneObject,
  ox: number,
  oy: number,
  w: number,
  h: number
): void {
  ctx.fillStyle = obj.fillColor || '#8b79ff';
  ctx.strokeStyle = obj.strokeColor || '#f2f2f2';
  ctx.lineWidth = obj.strokeWidth ?? 1;

  const st = obj.shapeType || 'rect';
  ctx.beginPath();
  if (st === 'rect') {
    ctx.rect(ox, oy, w, h);
  } else if (st === 'rounded-rect') {
    const r = Math.min(obj.cornerRadius ?? 4, w / 2, h / 2);
    ctx.roundRect(ox, oy, w, h, r);
  } else if (st === 'circle' || st === 'ellipse') {
    ctx.ellipse(ox + w / 2, oy + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
  } else if (st === 'line') {
    ctx.moveTo(ox, oy + h / 2);
    ctx.lineTo(ox + w, oy + h / 2);
  } else if (st === 'bezier' && obj.bezierPoints && obj.bezierPoints.length >= 2) {
    const pts = obj.bezierPoints;
    ctx.moveTo(ox + pts[0].x * w, oy + pts[0].y * h);
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      if (p.cx1 !== undefined && p.cy1 !== undefined && p.cx2 !== undefined && p.cy2 !== undefined) {
        ctx.bezierCurveTo(ox + p.cx1 * w, oy + p.cy1 * h, ox + p.cx2 * w, oy + p.cy2 * h, ox + p.x * w, oy + p.y * h);
      } else {
        ctx.lineTo(ox + p.x * w, oy + p.y * h);
      }
    }
  }
  if (st !== 'line' && obj.fillColor && obj.fillColor !== 'transparent') ctx.fill();
  if ((obj.strokeWidth ?? 0) > 0) ctx.stroke();
}

export function drawGradientObject(
  ctx: CanvasRenderingContext2D,
  obj: SceneObject,
  ox: number,
  oy: number,
  w: number,
  h: number
): void {
  const g = obj.gradient;
  if (!g) return;
  let grad: CanvasGradient;
  if (g.type === 'radial') {
    grad = ctx.createRadialGradient(ox + w / 2, oy + h / 2, 1, ox + w / 2, oy + h / 2, Math.max(w, h) / 2);
  } else if (g.type === 'conic' && typeof ctx.createConicGradient === 'function') {
    grad = ctx.createConicGradient((g.angle * Math.PI) / 180, ox + w / 2, oy + h / 2);
  } else {
    const rad = (g.angle * Math.PI) / 180;
    const dx = Math.cos(rad) * (w / 2);
    const dy = Math.sin(rad) * (h / 2);
    grad = ctx.createLinearGradient(ox + w / 2 - dx, oy + h / 2 - dy, ox + w / 2 + dx, oy + h / 2 + dy);
  }
  for (const s of g.stops) {
    grad.addColorStop(Math.max(0, Math.min(1, s.offset)), s.color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(ox, oy, w, h);
}

export function drawTextObject(
  ctx: CanvasRenderingContext2D,
  obj: SceneObject,
  ox: number,
  oy: number,
  w: number
): void {
  const fontSize = obj.fontSize ?? 12;
  ctx.font = `${fontSize}px "${obj.fontFamily || 'JetBrains Mono'}", monospace`;
  ctx.fillStyle = obj.textColor || '#f2f2f2';
  ctx.textAlign = obj.textAlign || 'left';
  ctx.textBaseline = 'top';
  const lines = (obj.textContent || 'Pixel').split('\n');
  const lineH = fontSize * (obj.lineHeight ?? 1.2);
  const startX = obj.textAlign === 'center' ? ox + w / 2 : obj.textAlign === 'right' ? ox + w : ox;
  lines.forEach((line, idx) => {
    ctx.fillText(line, startX, oy + idx * lineH);
  });
}

function drawDeformedMesh(
  ctx: CanvasRenderingContext2D,
  srcCanvas: HTMLCanvasElement,
  obj: SceneObject,
  ox: number,
  oy: number,
  w: number,
  h: number,
  project: PixelMotionProject,
  clip: AnimationClip | undefined,
  frame: number,
  poseMode: 'pose' | 'rest'
): void {
  const mesh = obj.mesh;
  if (!mesh) return;
  const cols = mesh.cols;
  const rows = mesh.rows;

  // Compute deformed vertex positions using bone deltas + manual offsets
  const boneDeltas = new Map<string, { dx: number; dy: number; dRot: number }>();
  for (const bId of mesh.boundBoneIds) {
    const boneObj = project.objects[bId];
    if (!boneObj || boneObj.kind !== 'bone' || !boneObj.bone) continue;
    const poseSeg = getBoneWorldSegment(boneObj, project.objects, clip, frame, poseMode);
    const restSeg = getBoneWorldSegment(boneObj, project.objects, clip, frame, 'rest');
    if (poseSeg && restSeg) {
      boneDeltas.set(bId, {
        dx: poseSeg.startX - restSeg.startX,
        dy: poseSeg.startY - restSeg.startY,
        dRot: ((poseSeg.worldRotationDeg - restSeg.worldRotationDeg) * Math.PI) / 180,
      });
    }
  }

  const pts = mesh.vertices.map((v) => {
    const bx = ox + v.u * w;
    const by = oy + v.v * h;
    let offX = v.dx;
    let offY = v.dy;
    for (const bw of v.weights) {
      const bd = boneDeltas.get(bw.boneId);
      if (bd) {
        offX += (bd.dx + Math.sin(bd.dRot) * 8) * bw.weight;
        offY += (bd.dy + (1 - Math.cos(bd.dRot)) * 4) * bw.weight;
      }
    }
    return { x: bx + offX, y: by + offY, sx: v.u * srcCanvas.width, sy: v.v * srcCanvas.height };
  });

  // Render textured triangles via affine canvas mapping
  const drawTri = (
    p0: { x: number; y: number; sx: number; sy: number },
    p1: { x: number; y: number; sx: number; sy: number },
    p2: { x: number; y: number; sx: number; sy: number }
  ) => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.closePath();
    ctx.clip();

    const denom = p0.sx * (p1.sy - p2.sy) - p0.sy * (p1.sx - p2.sx) + (p1.sx * p2.sy - p2.sx * p1.sy);
    if (Math.abs(denom) > 0.001) {
      const a = (p0.x * (p1.sy - p2.sy) - p0.sy * (p1.x - p2.x) + (p1.x * p2.sy - p2.x * p1.sy)) / denom;
      const b = (p0.y * (p1.sy - p2.sy) - p0.sy * (p1.y - p2.y) + (p1.y * p2.sy - p2.y * p1.sy)) / denom;
      const c = (p0.sx * (p1.x - p2.x) - p0.x * (p1.sx - p2.sx) + (p1.sx * p2.x - p2.sx * p1.x)) / denom;
      const d = (p0.sx * (p1.y - p2.y) - p0.y * (p1.sx - p2.sx) + (p1.sx * p2.y - p2.sx * p1.y)) / denom;
      const e = (p0.sx * (p1.sy * p2.x - p2.sy * p1.x) - p0.sy * (p1.sx * p2.x - p2.sx * p1.x) + p0.x * (p1.sx * p2.sy - p2.sx * p1.sy)) / denom;
      const f = (p0.sx * (p1.sy * p2.y - p2.sy * p1.y) - p0.sy * (p1.sx * p2.y - p2.sx * p1.y) + p0.y * (p1.sx * p2.sy - p2.sx * p1.sy)) / denom;
      ctx.transform(a, b, c, d, e, f);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(srcCanvas, 0, 0);
    }
    ctx.restore();
  };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i0 = r * (cols + 1) + c;
      const i1 = i0 + 1;
      const i2 = i0 + (cols + 1);
      const i3 = i2 + 1;
      if (pts[i0] && pts[i1] && pts[i2] && pts[i3]) {
        drawTri(pts[i0], pts[i1], pts[i2]);
        drawTri(pts[i1], pts[i3], pts[i2]);
      }
    }
  }
}

export async function exportPngImage(
  project: PixelMotionProject,
  frame: number,
  clip: AnimationClip | undefined,
  opts: {
    filename: string;
    scale: number;
    transparent: boolean;
    backgroundColor: string;
    selectedOnlyIds?: Set<string>;
    applyCamera?: boolean;
  }
): Promise<void> {
  const canvas = await renderSceneFrameToCanvas(project, frame, clip, {
    scale: opts.scale,
    transparent: opts.transparent,
    backgroundColor: opts.backgroundColor,
    onlyObjectIds: opts.selectedOnlyIds,
    applyCamera: opts.applyCamera,
  });
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
  downloadBlob(blob, opts.filename.endsWith('.png') ? opts.filename : `${opts.filename}.png`);
}

export async function exportAnimatedGif(
  project: PixelMotionProject,
  clip: AnimationClip,
  opts: {
    filename: string;
    fps: number;
    startFrame: number;
    endFrame: number;
    scale: number;
    transparent: boolean;
    backgroundColor: string;
    loop: boolean;
  }
): Promise<void> {
  const gif = GIFEncoder();
  const delayMs = Math.max(20, Math.round(1000 / Math.max(1, opts.fps)));
  const start = Math.max(0, opts.startFrame);
  const end = Math.max(start, opts.endFrame);

  for (let f = start; f <= end; f++) {
    const canvas = await renderSceneFrameToCanvas(project, f, clip, {
      scale: opts.scale,
      transparent: opts.transparent,
      backgroundColor: opts.backgroundColor,
    });
    const ctx = canvas.getContext('2d')!;
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const palette = quantize(data, 256, { format: 'rgba4444', oneBitAlpha: true });
    const index = applyPalette(data, palette, 'rgba4444');
    gif.writeFrame(index, width, height, {
      palette,
      delay: delayMs,
      repeat: opts.loop ? 0 : -1,
      transparent: opts.transparent,
      transparentIndex: 0,
    });
  }

  gif.finish();
  const bytes = gif.bytes();
  const blob = new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
  downloadBlob(blob, opts.filename.endsWith('.gif') ? opts.filename : `${opts.filename}.gif`);
}

export interface SpritesheetExportOptions {
  filename: string;
  scale: number;
  cols: number;
  margin: number;
  padding: number;
  transparent: boolean;
  backgroundColor: string;
  includeJson: boolean;
  clips: AnimationClip[];
  separateAnimations: boolean;
}

export async function exportSpritesheetBundle(
  project: PixelMotionProject,
  opts: SpritesheetExportOptions
): Promise<void> {
  const frameW = project.settings.width * Math.max(1, opts.scale);
  const frameH = project.settings.height * Math.max(1, opts.scale);

  const buildSheetForClips = async (clips: AnimationClip[], namePrefix: string) => {
    const frameEntries: Array<{ clip: AnimationClip; frame: number; canvas: HTMLCanvasElement }> = [];
    for (const c of clips) {
      for (let f = 0; f < c.durationFrames; f++) {
        const canvas = await renderSceneFrameToCanvas(project, f, c, {
          scale: opts.scale,
          transparent: opts.transparent,
          backgroundColor: opts.backgroundColor,
        });
        frameEntries.push({ clip: c, frame: f, canvas });
      }
    }

    const total = Math.max(1, frameEntries.length);
    const cols = Math.max(1, Math.min(opts.cols, total));
    const rows = Math.ceil(total / cols);
    const sheetW = opts.margin * 2 + cols * frameW + Math.max(0, cols - 1) * opts.padding;
    const sheetH = opts.margin * 2 + rows * frameH + Math.max(0, rows - 1) * opts.padding;

    const sheet = document.createElement('canvas');
    sheet.width = sheetW;
    sheet.height = sheetH;
    const sCtx = sheet.getContext('2d')!;
    sCtx.imageSmoothingEnabled = false;

    const jsonFrames: Record<string, unknown> = {};
    const animRanges: Array<{ name: string; from: number; to: number; fps: number }> = [];

    let cursor = 0;
    for (const c of clips) {
      const from = cursor;
      for (let f = 0; f < c.durationFrames; f++) {
        const entry = frameEntries[cursor];
        const col = cursor % cols;
        const row = Math.floor(cursor / cols);
        const dx = opts.margin + col * (frameW + opts.padding);
        const dy = opts.margin + row * (frameH + opts.padding);
        if (entry) {
          sCtx.drawImage(entry.canvas, dx, dy);
        }
        jsonFrames[`${c.name}_${f}`] = {
          frame: { x: dx, y: dy, w: frameW, h: frameH },
          duration: Math.round(1000 / Math.max(1, c.fps)),
          animation: c.name,
        };
        cursor++;
      }
      animRanges.push({ name: c.name, from, to: Math.max(from, cursor - 1), fps: c.fps });
    }

    const pngBlob = await new Promise<Blob>((resolve) => sheet.toBlob((b) => resolve(b!), 'image/png'));
    const metadata = {
      meta: {
        app: 'PixelMotion Studio',
        format: 'RGBA8888',
        size: { w: sheetW, h: sheetH },
        frameSize: { w: frameW, h: frameH },
        animations: animRanges,
      },
      frames: jsonFrames,
    };
    return { namePrefix, pngBlob, jsonText: JSON.stringify(metadata, null, 2) };
  };

  if (opts.separateAnimations && opts.clips.length > 1) {
    const zip = new JSZip();
    for (const c of opts.clips) {
      const safe = c.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
      const res = await buildSheetForClips([c], safe);
      zip.file(`${safe}.png`, res.pngBlob);
      if (opts.includeJson) zip.file(`${safe}.json`, res.jsonText);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `${opts.filename}_spritesheets.zip`);
    return;
  }

  const res = await buildSheetForClips(opts.clips, opts.filename);
  if (opts.includeJson) {
    const zip = new JSZip();
    zip.file(`${opts.filename}.png`, res.pngBlob);
    zip.file(`${opts.filename}.json`, res.jsonText);
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `${opts.filename}_spritesheet.zip`);
  } else {
    downloadBlob(res.pngBlob, `${opts.filename}.png`);
  }
}

export async function exportMultidirectionalSheet(
  frames: Array<{ directionLabel: string; directionIndex: number; frameIndex: number; dataUrl: string }>,
  cols: number,
  margin: number,
  padding: number,
  filename: string
): Promise<void> {
  if (frames.length === 0) return;
  const firstImg = await getCachedImage(frames[0].dataUrl);
  const fw = firstImg.width;
  const fh = firstImg.height;
  const useCols = Math.max(1, cols);
  const rows = Math.ceil(frames.length / useCols);
  const sheet = document.createElement('canvas');
  sheet.width = margin * 2 + useCols * fw + Math.max(0, useCols - 1) * padding;
  sheet.height = margin * 2 + rows * fh + Math.max(0, rows - 1) * padding;
  const ctx = sheet.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const metaFrames: Record<string, unknown> = {};
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const img = await getCachedImage(f.dataUrl);
    const col = i % useCols;
    const row = Math.floor(i / useCols);
    const dx = margin + col * (fw + padding);
    const dy = margin + row * (fh + padding);
    ctx.drawImage(img, dx, dy);
    metaFrames[`${f.directionLabel}_f${f.frameIndex}`] = {
      frame: { x: dx, y: dy, w: fw, h: fh },
      direction: f.directionLabel,
      directionIndex: f.directionIndex,
      frameIndex: f.frameIndex,
    };
  }

  const pngBlob = await new Promise<Blob>((resolve) => sheet.toBlob((b) => resolve(b!), 'image/png'));
  const zip = new JSZip();
  zip.file(`${filename}_multidir.png`, pngBlob);
  zip.file(
    `${filename}_multidir.json`,
    JSON.stringify({ meta: { app: 'PixelMotion Studio', frameSize: { w: fw, h: fh } }, frames: metaFrames }, null, 2)
  );
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(zipBlob, `${filename}_3d_multidir.zip`);
}

export function exportProjectFile(
  project: PixelMotionProject,
  extension: 'pixelmotion' | 'pixemotion' = 'pixelmotion',
  customFilename?: string
): void {
  const payload = JSON.stringify(project, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const rawName = (customFilename || project.settings.name || 'project').replace(/\.(pixelmotion|pixemotion|json)$/i, '');
  const safeName = rawName.toLowerCase().replace(/[^a-z0-9_-]+/g, '_') || 'project';
  downloadBlob(blob, `${safeName}.${extension}`);
}

export function rgbTupleToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function parseHexColor(hex: string): { r: number; g: number; b: number } {
  return hexToRgb(hex);
}
