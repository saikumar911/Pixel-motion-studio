import React, { useEffect, useRef, useState } from 'react';
import {
  drawBresenhamLine,
  drawBrushStamp,
  filterPixelPerfectPoints,
  floodFillBuffer,
  resolveDrawingTarget,
  samplePixelColor,
  worldToLocalPixel,
} from '../engine/drawing';
import {
  applyAdvancedBrushToContext,
  buildAdvancedBrushPixels,
  detectHeadSelection,
  isAdvancedBrushTool,
  toolToAdvancedSubTool,
} from '../engine/advancedBrush';
import {
  computeConstrainedMove,
  computeConstrainedScale,
  getGizmoMode,
  hitTestGizmoHandle,
  shouldShowTransformGizmo,
  type GizmoHandleHit,
  type GizmoScreenLayout,
} from '../engine/gizmo';
import { renderSceneFrameToCanvas } from '../engine/exporters';
import { loadImageElement } from '../engine/importers';
import { computeWorldTransform, getBoneWorldSegment, snapValue } from '../engine/math';
import { createDefaultShaderSettings } from '../engine/pixelPipeline';
import { useStudioStore } from '../store/useStudioStore';

export const Viewport2D: React.FC = () => {
  const {
    project,
    selectedIds,
    activeTool,
    zoom,
    panX,
    panY,
    comparisonMode,
    splitPercent,
    currentFrame,
    poseMode,
    foregroundColor,
    backgroundColor,
    brushSize,
    brushOpacity,
    brushMirrorX,
    pixelPerfectBrush,
    preserveTransparency,
    bucketTolerance,
    bucketContiguous,
    selectionRect,
    selectionShape,
    advEyeStyle,
    advMouthStyle,
    advHairStyle,
    advBrushScale,
    setZoom,
    setPan,
    setSplitPercent,
    setCursorCanvasPos,
    selectObjects,
    updateObjectTransform,
    updateObjectProps,
    setForegroundColor,
    setSelectionRect,
    moveBoneIKTarget,
    updateMeshVertexOffset,
    addSceneNode,
    addDrawingLayerOnSelection,
    pushUndo,
    setPendingImportFiles,
    setModal,
    setToast,
  } = useStudioStore();

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [spaceHeld, setSpaceHeld] = useState(false);
  const [hoverGizmo, setHoverGizmo] = useState<GizmoHandleHit | null>(null);
  const [hoverPixel, setHoverPixel] = useState<null | { targetId: string; lx: number; ly: number; imgW: number; imgH: number }>(null);
  const [dragState, setDragState] = useState<
    | null
    | { type: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
    | { type: 'move'; objId: string; axis: 'x' | 'y' | 'xy'; startCX: number; startCY: number; origX: number; origY: number }
    | { type: 'scale'; objId: string; axis: 'x' | 'y' | 'xy'; startCX: number; startCY: number; origScaleX: number; origScaleY: number; baseW: number; baseH: number }
    | { type: 'rotate'; objId: string; cx: number; cy: number; startAngle: number; origRot: number }
    | { type: 'ik'; boneId: string }
    | { type: 'mesh-vert'; objId: string; vertexId: string; startCX: number; startCY: number; origDx: number; origDy: number }
    | {
        type: 'draw';
        objId: string;
        erase: boolean;
        imgCanvas: HTMLCanvasElement;
        points: Array<{ x: number; y: number }>;
        lastX: number;
        lastY: number;
      }
    | { type: 'shape-drag'; startX: number; startY: number; currX: number; currY: number }
    | { type: 'split-drag' }
  >(null);

  // Track Spacebar for temporary pan
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        setSpaceHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceHeld(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Render central viewport
  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas || !project) return;

      const cw = Math.max(100, container.clientWidth);
      const ch = Math.max(100, container.clientHeight);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }

      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, cw, ch);

      const rulerOffset = project.settings.showRulers ? 20 : 0;
      const centerX = (cw + rulerOffset) / 2 + panX;
      const centerY = (ch + rulerOffset) / 2 + panY;
      const pw = project.settings.width;
      const ph = project.settings.height;
      const drawW = pw * zoom;
      const drawH = ph * zoom;
      const originX = centerX - drawW / 2;
      const originY = centerY - drawH / 2;

      const clip = project.animations.find((a) => a.id === project.activeAnimationId);

      // Prepare original project version (shaders disabled) when needed for comparison
      const makeOriginalProject = () => {
        const clone = JSON.parse(JSON.stringify(project)) as typeof project;
        Object.values(clone.objects).forEach((o) => {
          o.shader = createDefaultShaderSettings();
        });
        return clone;
      };

      const drawCheckerboard = (x: number, y: number, w: number, h: number) => {
        const cell = Math.max(8, Math.round(4 * zoom));
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        ctx.fillStyle = '#22242d';
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = '#2b2e3a';
        for (let py = 0; py < h; py += cell) {
          for (let px = 0; px < w; px += cell) {
            if (((Math.floor(px / cell) + Math.floor(py / cell)) & 1) === 0) {
              ctx.fillRect(x + px, y + py, cell, cell);
            }
          }
        }
        ctx.restore();
      };

      if (comparisonMode === 'side-by-side') {
        const halfGap = 12;
        const leftX = centerX - drawW - halfGap / 2;
        const rightX = centerX + halfGap / 2;
        const [origCanvas, editCanvas] = await Promise.all([
          renderSceneFrameToCanvas(makeOriginalProject(), currentFrame, clip, { poseMode }),
          renderSceneFrameToCanvas(project, currentFrame, clip, { poseMode }),
        ]);
        if (cancelled) return;
        drawCheckerboard(leftX, originY, drawW, drawH);
        drawCheckerboard(rightX, originY, drawW, drawH);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(origCanvas, leftX, originY, drawW, drawH);
        ctx.drawImage(editCanvas, rightX, originY, drawW, drawH);
        ctx.strokeStyle = '#353535';
        ctx.strokeRect(leftX, originY, drawW, drawH);
        ctx.strokeRect(rightX, originY, drawW, drawH);
        ctx.fillStyle = '#a3a3a3';
        ctx.font = '11px sans-serif';
        ctx.fillText('Original', leftX, originY - 6);
        ctx.fillText('Processed', rightX, originY - 6);
      } else {
        const activeProj = comparisonMode === 'original' ? makeOriginalProject() : project;
        const frameCanvas = await renderSceneFrameToCanvas(activeProj, currentFrame, clip, { poseMode });
        if (cancelled) return;

        drawCheckerboard(originX, originY, drawW, drawH);
        ctx.imageSmoothingEnabled = false;

        if (comparisonMode === 'split') {
          const origCanvas = await renderSceneFrameToCanvas(makeOriginalProject(), currentFrame, clip, { poseMode });
          if (cancelled) return;
          const splitX = originX + (drawW * splitPercent) / 100;
          ctx.save();
          ctx.beginPath();
          ctx.rect(originX, originY, splitX - originX, drawH);
          ctx.clip();
          ctx.drawImage(origCanvas, originX, originY, drawW, drawH);
          ctx.restore();

          ctx.save();
          ctx.beginPath();
          ctx.rect(splitX, originY, originX + drawW - splitX, drawH);
          ctx.clip();
          ctx.drawImage(frameCanvas, originX, originY, drawW, drawH);
          ctx.restore();

          ctx.strokeStyle = '#38C9B0';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(splitX, originY - 12);
          ctx.lineTo(splitX, originY + drawH + 12);
          ctx.stroke();
        } else {
          ctx.drawImage(frameCanvas, originX, originY, drawW, drawH);
        }

        // Pixel / Tile Grid
        if (project.settings.gridEnabled && zoom >= 2) {
          const step = Math.max(1, project.settings.gridSize);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let gx = 0; gx <= pw; gx += step) {
            const x = Math.round(originX + gx * zoom) + 0.5;
            ctx.moveTo(x, originY);
            ctx.lineTo(x, originY + drawH);
          }
          for (let gy = 0; gy <= ph; gy += step) {
            const y = Math.round(originY + gy * zoom) + 0.5;
            ctx.moveTo(originX, y);
            ctx.lineTo(originX + drawW, y);
          }
          ctx.stroke();
        }

        // Axis Guides
        if (project.settings.showAxisGuides) {
          ctx.strokeStyle = 'rgba(139, 121, 255, 0.25)';
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(originX + drawW / 2, originY);
          ctx.lineTo(originX + drawW / 2, originY + drawH);
          ctx.moveTo(originX, originY + drawH / 2);
          ctx.lineTo(originX + drawW, originY + drawH / 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Canvas Border
        ctx.strokeStyle = '#52525b';
        ctx.lineWidth = 1;
        ctx.strokeRect(originX, originY, drawW, drawH);

        // Render Bones, IK Targets, Mesh Vertices, Lights, Camera Frames, Selection Boxes
        for (const obj of Object.values(project.objects)) {
          if (!obj.visible) continue;
          const isSel = selectedIds.includes(obj.id);

          if (obj.kind === 'bone' && obj.bone) {
            const seg = getBoneWorldSegment(obj, project.objects, clip, currentFrame, poseMode);
            if (!seg) continue;
            const sx = originX + seg.startX * zoom;
            const sy = originY + seg.startY * zoom;
            const ex = originX + seg.endX * zoom;
            const ey = originY + seg.endY * zoom;

            const angle = Math.atan2(ey - sy, ex - sx);
            const perpX = -Math.sin(angle) * 5;
            const perpY = Math.cos(angle) * 5;
            const midX = sx + (ex - sx) * 0.22;
            const midY = sy + (ey - sy) * 0.22;

            ctx.fillStyle = isSel ? 'rgba(56, 201, 176, 0.55)' : 'rgba(139, 121, 255, 0.35)';
            ctx.strokeStyle = isSel ? '#38C9B0' : '#8B79FF';
            ctx.lineWidth = isSel ? 2 : 1.25;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(midX + perpX, midY + perpY);
            ctx.lineTo(ex, ey);
            ctx.lineTo(midX - perpX, midY - perpY);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Joint circle
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(sx, sy, 3, 0, Math.PI * 2);
            ctx.fill();

            // IK Target handle
            if (obj.bone.ikTargetEnabled) {
              const tx = originX + obj.bone.ikTargetX * zoom;
              const ty = originY + obj.bone.ikTargetY * zoom;
              ctx.strokeStyle = '#f59e0b';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.arc(tx, ty, 6, 0, Math.PI * 2);
              ctx.moveTo(tx - 9, ty);
              ctx.lineTo(tx + 9, ty);
              ctx.moveTo(tx, ty - 9);
              ctx.lineTo(tx, ty + 9);
              ctx.stroke();
            }
          } else if (obj.kind === 'light2d') {
            const w = computeWorldTransform(obj.id, project.objects, clip, currentFrame, poseMode);
            const lx = originX + w.x * zoom;
            const ly = originY + w.y * zoom;
            ctx.strokeStyle = obj.light2d?.color || '#ffb703';
            ctx.lineWidth = isSel ? 2 : 1;
            ctx.beginPath();
            ctx.arc(lx, ly, 6, 0, Math.PI * 2);
            ctx.stroke();
          } else if (obj.kind === 'camera2d' && obj.camera2d) {
            const w = computeWorldTransform(obj.id, project.objects, clip, currentFrame, poseMode);
            const fw = (obj.camera2d.frameWidth / obj.camera2d.zoom) * zoom;
            const fh = (obj.camera2d.frameHeight / obj.camera2d.zoom) * zoom;
            const cx = originX + w.x * zoom;
            const cy = originY + w.y * zoom;
            ctx.strokeStyle = obj.camera2d.active ? '#38C9B0' : '#a3a3a3';
            ctx.setLineDash([5, 3]);
            ctx.strokeRect(cx - fw / 2, cy - fh / 2, fw, fh);
            ctx.setLineDash([]);
          }

          // Selection bounding box, scale/rotate handles, & XY Transform Arrows
          if (isSel && obj.kind !== 'layer2d' && obj.kind !== 'layer3d' && obj.kind !== 'container') {
            const w = computeWorldTransform(obj.id, project.objects, clip, currentFrame, poseMode);
            const px = originX + w.x * zoom;
            const py = originY + w.y * zoom;
            const bw = obj.transform.width * w.scaleX * zoom;
            const bh = obj.transform.height * w.scaleY * zoom;
            const bx = px - bw * obj.transform.pivotX;
            const by = py - bh * obj.transform.pivotY;

            const gizmoMode = getGizmoMode(activeTool, obj);

            if (obj.kind !== 'bone') {
              ctx.strokeStyle = '#8B79FF';
              ctx.lineWidth = 1.5;
              ctx.strokeRect(bx, by, bw, bh);

              // Show corner handles in Transform Box mode (Scale mode uses big X and Y handles only)
              if (activeTool === 'transform') {
                const hs = 7;
                ctx.fillStyle = '#38C9B0';
                for (const [hx, hy] of [
                  [bx, by],
                  [bx + bw, by],
                  [bx, by + bh],
                  [bx + bw, by + bh],
                ]) {
                  ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
                  ctx.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
                }
              }
            }

            // Pivot crosshair
            ctx.strokeStyle = '#38C9B0';
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.arc(px, py, 4, 0, Math.PI * 2);
            ctx.stroke();

            // XY Transform / Big Scale X & Y Gizmo Handles
            if (shouldShowTransformGizmo(activeTool, obj)) {
              const isScale = gizmoMode === 'scale';
              const arrowLen = isScale ? 68 : 54;

              // Rotation ring & top knob when Rotate or Transform tool is active
              if ((activeTool === 'rotate' || activeTool === 'transform') && obj.kind !== 'bone') {
                const rotRadius = Math.max(24, Math.max(Math.abs(bw), Math.abs(bh)) / 2 + 14);
                ctx.save();
                ctx.strokeStyle = hoverGizmo === 'rotate' ? '#c4b5fd' : 'rgba(139, 121, 255, 0.7)';
                ctx.lineWidth = 1.5;
                ctx.setLineDash([4, 3]);
                ctx.beginPath();
                ctx.arc(px, py, rotRadius, 0, Math.PI * 2);
                ctx.stroke();
                ctx.setLineDash([]);
                const ry = py - rotRadius;
                ctx.beginPath();
                ctx.moveTo(px, py);
                ctx.lineTo(px, ry);
                ctx.stroke();
                ctx.fillStyle = hoverGizmo === 'rotate' ? '#ffffff' : '#8B79FF';
                ctx.beginPath();
                ctx.arc(px, ry, 5.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#141414';
                ctx.lineWidth = 1;
                ctx.stroke();
                ctx.restore();
              }

              // Red X Axis Handle (+X rightward) — Big Scale-X cap in Scale mode, Arrowhead in Move/Transform
              const xHover = hoverGizmo === 'move-x' || hoverGizmo === 'scale-x';
              ctx.save();
              ctx.strokeStyle = xHover ? '#fca5a5' : '#ef4444';
              ctx.fillStyle = xHover ? '#fca5a5' : '#ef4444';
              ctx.lineWidth = isScale ? (xHover ? 4.5 : 3.5) : (xHover ? 3 : 2.5);
              ctx.beginPath();
              ctx.moveTo(px + (isScale ? 9 : 7), py);
              ctx.lineTo(px + arrowLen - (isScale ? 6 : 8), py);
              ctx.stroke();
              if (isScale) {
                ctx.strokeStyle = '#141414';
                ctx.lineWidth = 1.5;
                ctx.fillRect(px + arrowLen - 6, py - 6, 12, 12);
                ctx.strokeRect(px + arrowLen - 6, py - 6, 12, 12);
                ctx.fillStyle = xHover ? '#fca5a5' : '#ef4444';
                ctx.font = 'bold 12px Inter, sans-serif';
                ctx.fillText('X', px + arrowLen + 10, py + 4);
              } else {
                ctx.beginPath();
                ctx.moveTo(px + arrowLen, py);
                ctx.lineTo(px + arrowLen - 10, py - 5);
                ctx.lineTo(px + arrowLen - 10, py + 5);
                ctx.closePath();
                ctx.fill();
                ctx.font = 'bold 11px Inter, sans-serif';
                ctx.fillText('X', px + arrowLen + 5, py + 4);
              }
              ctx.restore();

              // Green Y Axis Handle (+Y downward) — Big Scale-Y cap in Scale mode, Arrowhead in Move/Transform
              const yHover = hoverGizmo === 'move-y' || hoverGizmo === 'scale-y';
              ctx.save();
              ctx.strokeStyle = yHover ? '#86efac' : '#22c55e';
              ctx.fillStyle = yHover ? '#86efac' : '#22c55e';
              ctx.lineWidth = isScale ? (yHover ? 4.5 : 3.5) : (yHover ? 3 : 2.5);
              ctx.beginPath();
              ctx.moveTo(px, py + (isScale ? 9 : 7));
              ctx.lineTo(px, py + arrowLen - (isScale ? 6 : 8));
              ctx.stroke();
              if (isScale) {
                ctx.strokeStyle = '#141414';
                ctx.lineWidth = 1.5;
                ctx.fillRect(px - 6, py + arrowLen - 6, 12, 12);
                ctx.strokeRect(px - 6, py + arrowLen - 6, 12, 12);
                ctx.fillStyle = yHover ? '#86efac' : '#22c55e';
                ctx.font = 'bold 12px Inter, sans-serif';
                ctx.fillText('Y', px - 4, py + arrowLen + 20);
              } else {
                ctx.beginPath();
                ctx.moveTo(px, py + arrowLen);
                ctx.lineTo(px - 5, py + arrowLen - 10);
                ctx.lineTo(px + 5, py + arrowLen - 10);
                ctx.closePath();
                ctx.fill();
                ctx.font = 'bold 11px Inter, sans-serif';
                ctx.fillText('Y', px - 3.5, py + arrowLen + 14);
              }
              ctx.restore();

              // Center Handle (Teal uniform scale box in Scale mode, Yellow free-move box otherwise)
              const centerHover = hoverGizmo === 'move-xy' || hoverGizmo === 'scale-xy';
              const boxHalf = isScale ? 7 : 5.5;
              ctx.save();
              ctx.fillStyle = isScale
                ? centerHover
                  ? '#99f6e4'
                  : '#38C9B0'
                : centerHover
                  ? '#fde047'
                  : 'rgba(250, 204, 21, 0.9)';
              ctx.strokeStyle = '#141414';
              ctx.lineWidth = 1.5;
              ctx.fillRect(px - boxHalf, py - boxHalf, boxHalf * 2, boxHalf * 2);
              ctx.strokeRect(px - boxHalf, py - boxHalf, boxHalf * 2, boxHalf * 2);
              ctx.restore();
            }
          }

          // Mesh vertices overlay when mesh tool active or selected
          if (isSel && obj.mesh?.enabled && (activeTool === 'mesh' || activeTool === 'select')) {
            const w = computeWorldTransform(obj.id, project.objects, clip, currentFrame, poseMode);
            const ox = w.x - obj.transform.width * obj.transform.pivotX;
            const oy = w.y - obj.transform.height * obj.transform.pivotY;
            ctx.fillStyle = '#38C9B0';
            for (const v of obj.mesh.vertices) {
              const vx = originX + (ox + v.u * obj.transform.width + v.dx) * zoom;
              const vy = originY + (oy + v.v * obj.transform.height + v.dy) * zoom;
              ctx.fillRect(vx - 2.5, vy - 2.5, 5, 5);
            }
          }
        }

        // Pixel Selection Marquee (Rect or Elliptical Head Selection)
        if (selectionRect) {
          ctx.strokeStyle = '#38C9B0';
          ctx.lineWidth = 1.25;
          ctx.setLineDash([4, 3]);
          if (selectionShape === 'ellipse') {
            ctx.beginPath();
            ctx.ellipse(
              originX + (selectionRect.x + selectionRect.w / 2) * zoom,
              originY + (selectionRect.y + selectionRect.h / 2) * zoom,
              Math.max(1, (selectionRect.w / 2) * zoom),
              Math.max(1, (selectionRect.h / 2) * zoom),
              0,
              0,
              Math.PI * 2
            );
            ctx.stroke();
          } else {
            ctx.strokeRect(
              originX + selectionRect.x * zoom,
              originY + selectionRect.y * zoom,
              selectionRect.w * zoom,
              selectionRect.h * zoom
            );
          }
          ctx.setLineDash([]);
        }
      }

      // Pixel Brush & Advanced Pixel Brush Hover Preview
      const advSub = toolToAdvancedSubTool(activeTool);
      if (hoverPixel && (activeTool === 'pencil' || activeTool === 'eraser' || activeTool === 'bucket' || activeTool === 'eyedropper' || advSub)) {
        const target = project.objects[hoverPixel.targetId];
        if (target) {
          const w = computeWorldTransform(target.id, project.objects, clip, currentFrame, poseMode);
          if (advSub) {
            const style = advSub === 'eyes' ? advEyeStyle : advSub === 'mouth' ? advMouthStyle : advHairStyle;
            const previewPts = buildAdvancedBrushPixels({
              subTool: advSub,
              style,
              centerX: hoverPixel.lx,
              centerY: hoverPixel.ly,
              regionW: hoverPixel.imgW,
              regionH: hoverPixel.imgH,
              primaryColor: foregroundColor,
              secondaryColor: backgroundColor === '#141414' ? '#ffffff' : backgroundColor,
              scale: advBrushScale,
            });
            const pxW = (1 / hoverPixel.imgW) * target.transform.width * w.scaleX * zoom;
            const pxH = (1 / hoverPixel.imgH) * target.transform.height * w.scaleY * zoom;
            ctx.save();
            ctx.translate(originX + w.x * zoom, originY + w.y * zoom);
            ctx.rotate((w.rotation * Math.PI) / 180);
            ctx.globalAlpha = 0.72;
            for (const pt of previewPts) {
              if (pt.x < 0 || pt.x >= hoverPixel.imgW || pt.y < 0 || pt.y >= hoverPixel.imgH) continue;
              const relX = (pt.x / hoverPixel.imgW - target.transform.pivotX) * target.transform.width * w.scaleX;
              const relY = (pt.y / hoverPixel.imgH - target.transform.pivotY) * target.transform.height * w.scaleY;
              ctx.fillStyle = pt.hex;
              ctx.fillRect(relX * zoom, relY * zoom, Math.max(1, pxW), Math.max(1, pxH));
            }
            ctx.restore();
          } else {
            const drawBrushCell = (pxIndex: number, pyIndex: number, strokeStyle: string) => {
              const size = activeTool === 'bucket' || activeTool === 'eyedropper' ? 1 : Math.max(1, Math.round(brushSize));
              const r = Math.floor(size / 2);
              const localCellX = (pxIndex - r) / hoverPixel.imgW;
              const localCellY = (pyIndex - r) / hoverPixel.imgH;
              const cellW = (size / hoverPixel.imgW) * target.transform.width * w.scaleX * zoom;
              const cellH = (size / hoverPixel.imgH) * target.transform.height * w.scaleY * zoom;
              const relX = (localCellX - target.transform.pivotX) * target.transform.width * w.scaleX;
              const relY = (localCellY - target.transform.pivotY) * target.transform.height * w.scaleY;

              ctx.save();
              ctx.translate(originX + w.x * zoom, originY + w.y * zoom);
              ctx.rotate((w.rotation * Math.PI) / 180);
              ctx.strokeStyle = strokeStyle;
              ctx.lineWidth = 1.5;
              ctx.strokeRect(relX * zoom, relY * zoom, cellW, cellH);
              ctx.restore();
            };

            const primaryColor = activeTool === 'eraser' ? '#ef4444' : activeTool === 'eyedropper' ? '#38C9B0' : foregroundColor;
            drawBrushCell(hoverPixel.lx, hoverPixel.ly, primaryColor);
            if (brushMirrorX && (activeTool === 'pencil' || activeTool === 'eraser')) {
              const mx = hoverPixel.imgW - 1 - hoverPixel.lx;
              if (mx !== hoverPixel.lx) {
                drawBrushCell(mx, hoverPixel.ly, '#38C9B0');
              }
            }
          }
        }
      }

      // Shape creation preview
      if (dragState?.type === 'shape-drag') {
        const sx = originX + Math.min(dragState.startX, dragState.currX) * zoom;
        const sy = originY + Math.min(dragState.startY, dragState.currY) * zoom;
        const sw = Math.abs(dragState.currX - dragState.startX) * zoom;
        const sh = Math.abs(dragState.currY - dragState.startY) * zoom;
        ctx.strokeStyle = activeTool === 'ellipse-select' ? '#38C9B0' : '#8B79FF';
        ctx.lineWidth = 1.5;
        if (activeTool === 'ellipse-select') {
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.ellipse(sx + sw / 2, sy + sh / 2, Math.max(1, sw / 2), Math.max(1, sh / 2), 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.strokeRect(sx, sy, sw, sh);
        }
      }

      // Rulers
      if (project.settings.showRulers) {
        ctx.fillStyle = '#1E1E1E';
        ctx.fillRect(0, 0, cw, 20);
        ctx.fillRect(0, 0, 20, ch);
        ctx.strokeStyle = '#353535';
        ctx.beginPath();
        ctx.moveTo(0, 20);
        ctx.lineTo(cw, 20);
        ctx.moveTo(20, 0);
        ctx.lineTo(20, ch);
        ctx.stroke();

        ctx.fillStyle = '#A3A3A3';
        ctx.font = '9px JetBrains Mono, monospace';
        const step = zoom >= 4 ? 8 : zoom >= 2 ? 16 : 32;
        for (let px = 0; px <= pw; px += step) {
          const rx = originX + px * zoom;
          if (rx > 20 && rx < cw) {
            ctx.fillRect(rx, 14, 1, 6);
            ctx.fillText(String(px), rx + 2, 11);
          }
        }
        for (let py = 0; py <= ph; py += step) {
          const ry = originY + py * zoom;
          if (ry > 20 && ry < ch) {
            ctx.fillRect(14, ry, 6, 1);
            ctx.fillText(String(py), 2, ry + 9);
          }
        }
      }
    };

    render();
    return () => {
      cancelled = true;
    };
  }, [
    project,
    selectedIds,
    activeTool,
    zoom,
    panX,
    panY,
    comparisonMode,
    splitPercent,
    currentFrame,
    poseMode,
    selectionRect,
    selectionShape,
    dragState,
    hoverGizmo,
    hoverPixel,
    brushSize,
    brushMirrorX,
    foregroundColor,
    backgroundColor,
    advEyeStyle,
    advMouthStyle,
    advHairStyle,
    advBrushScale,
  ]);

  if (!project) return null;

  const clientToCanvas = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const rulerOffset = project.settings.showRulers ? 20 : 0;
    const centerX = (canvas.width + rulerOffset) / 2 + panX;
    const centerY = (canvas.height + rulerOffset) / 2 + panY;
    const originX = centerX - (project.settings.width * zoom) / 2;
    const originY = centerY - (project.settings.height * zoom) / 2;
    return {
      cx: (clientX - rect.left - originX) / zoom,
      cy: (clientY - rect.top - originY) / zoom,
    };
  };

  const handleMouseDown = async (e: React.MouseEvent<HTMLCanvasElement>) => {
    // Middle mouse or Space+drag pans
    if (e.button === 1 || spaceHeld) {
      setDragState({ type: 'pan', startX: e.clientX, startY: e.clientY, origPanX: panX, origPanY: panY });
      return;
    }

    const { cx, cy } = clientToCanvas(e.clientX, e.clientY);

    // Split comparison drag check
    if (comparisonMode === 'split') {
      const splitX = (project.settings.width * splitPercent) / 100;
      if (Math.abs(cx - splitX) < 8 / zoom) {
        setDragState({ type: 'split-drag' });
        return;
      }
    }

    const clip = project.animations.find((a) => a.id === project.activeAnimationId);

    const getGizmoLayoutForObj = (objId: string): GizmoScreenLayout | null => {
      const obj = project.objects[objId];
      if (!shouldShowTransformGizmo(activeTool, obj) || !canvasRef.current) return null;
      const w = computeWorldTransform(obj!.id, project.objects, clip, currentFrame, poseMode);
      const rulerOffset = project.settings.showRulers ? 20 : 0;
      const centerX = (canvasRef.current.width + rulerOffset) / 2 + panX;
      const centerY = (canvasRef.current.height + rulerOffset) / 2 + panY;
      const originX = centerX - (project.settings.width * zoom) / 2;
      const originY = centerY - (project.settings.height * zoom) / 2;
      const px = originX + w.x * zoom;
      const py = originY + w.y * zoom;
      const bw = obj!.transform.width * w.scaleX * zoom;
      const bh = obj!.transform.height * w.scaleY * zoom;
      const bx = px - bw * obj!.transform.pivotX;
      const by = py - bh * obj!.transform.pivotY;
      const rotRadius = Math.max(24, Math.max(Math.abs(bw), Math.abs(bh)) / 2 + 14);
      const gizmoMode = getGizmoMode(activeTool, obj);
      return {
        px,
        py,
        arrowLen: gizmoMode === 'scale' ? 68 : 54,
        bx,
        by,
        bw,
        bh,
        mode: gizmoMode,
        showScaleHandles: activeTool === 'transform' && obj!.kind !== 'bone',
        showRotateHandle: (activeTool === 'rotate' || activeTool === 'transform') && obj!.kind !== 'bone',
        rotateHandleX: px,
        rotateHandleY: py - rotRadius,
      };
    };

    // XY Transform / Scale Gizmo Hit Test
    if (selectedIds[0] && canvasRef.current) {
      const gizmoLayout = getGizmoLayoutForObj(selectedIds[0]);
      const selObj = project.objects[selectedIds[0]];
      if (gizmoLayout && selObj) {
        const rect = canvasRef.current.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const hit = hitTestGizmoHandle(sx, sy, gizmoLayout);
        if (hit) {
          pushUndo();
          if (hit === 'move-x' || hit === 'move-y' || hit === 'move-xy') {
            setDragState({
              type: 'move',
              objId: selObj.id,
              axis: hit === 'move-x' ? 'x' : hit === 'move-y' ? 'y' : 'xy',
              startCX: cx,
              startCY: cy,
              origX: selObj.transform.x,
              origY: selObj.transform.y,
            });
            return;
          }
          if (hit === 'scale-x' || hit === 'scale-y' || hit === 'scale-xy' || hit === 'scale-corner') {
            setDragState({
              type: 'scale',
              objId: selObj.id,
              axis: hit === 'scale-x' ? 'x' : hit === 'scale-y' ? 'y' : 'xy',
              startCX: cx,
              startCY: cy,
              origScaleX: selObj.transform.scaleX,
              origScaleY: selObj.transform.scaleY,
              baseW: selObj.transform.width,
              baseH: selObj.transform.height,
            });
            return;
          }
          if (hit === 'rotate') {
            const w = computeWorldTransform(selObj.id, project.objects, clip, currentFrame, poseMode);
            setDragState({
              type: 'rotate',
              objId: selObj.id,
              cx: w.x,
              cy: w.y,
              startAngle: (Math.atan2(cy - w.y, cx - w.x) * 180) / Math.PI,
              origRot: selObj.transform.rotation,
            });
            return;
          }
        }
      }
    }

    // Bone / IK Handle hit test first
    for (const obj of Object.values(project.objects)) {
      if (obj.kind === 'bone' && obj.bone?.ikTargetEnabled && obj.visible) {
        if (Math.hypot(cx - obj.bone.ikTargetX, cy - obj.bone.ikTargetY) <= 8 / zoom) {
          pushUndo();
          selectObjects([obj.id]);
          setDragState({ type: 'ik', boneId: obj.id });
          return;
        }
      }
    }

    // Mesh vertex hit test
    if (activeTool === 'mesh') {
      const sel = project.objects[selectedIds[0]];
      if (sel?.mesh?.enabled) {
        const w = computeWorldTransform(sel.id, project.objects, clip, currentFrame, poseMode);
        const ox = w.x - sel.transform.width * sel.transform.pivotX;
        const oy = w.y - sel.transform.height * sel.transform.pivotY;
        for (const v of sel.mesh.vertices) {
          const vx = ox + v.u * sel.transform.width + v.dx;
          const vy = oy + v.v * sel.transform.height + v.dy;
          if (Math.hypot(cx - vx, cy - vy) <= 6 / zoom) {
            pushUndo();
            setDragState({ type: 'mesh-vert', objId: sel.id, vertexId: v.id, startCX: cx, startCY: cy, origDx: v.dx, origDy: v.dy });
            return;
          }
        }
      }
    }

    // Drawing tools (Pencil, Eraser, Paint Bucket, Eyedropper, Advanced Pixel Brush) + Alt+Click quick color pick
    const isAdvBrush = isAdvancedBrushTool(activeTool);
    const isDrawingTool = activeTool === 'pencil' || activeTool === 'eraser' || activeTool === 'bucket' || activeTool === 'eyedropper' || isAdvBrush;
    if (isDrawingTool) {
      const wantPick = !isAdvBrush && (activeTool === 'eyedropper' || e.altKey);
      let target = resolveDrawingTarget(project, selectedIds, cx, cy, currentFrame, poseMode);

      if (wantPick) {
        let sampled: string | null = null;
        if (target) {
          const activeFrameIdx =
            target.kind === 'animated-image' && target.frames?.length
              ? Math.floor(currentFrame) % target.frames.length
              : 0;
          const srcUrl =
            target.kind === 'animated-image' && target.frames?.length
              ? target.frames[activeFrameIdx]?.dataUrl
              : target.imageDataUrl;
          if (srcUrl) {
            const w = computeWorldTransform(target.id, project.objects, clip, currentFrame, poseMode);
            const img = await loadImageElement(srcUrl);
            const { lx, ly } = worldToLocalPixel(cx, cy, w, target.transform, img.width, img.height);
            const imgCanvas = document.createElement('canvas');
            imgCanvas.width = img.width;
            imgCanvas.height = img.height;
            const iCtx = imgCanvas.getContext('2d', { willReadFrequently: true })!;
            iCtx.drawImage(img, 0, 0);
            const imgData = iCtx.getImageData(0, 0, img.width, img.height);
            sampled = samplePixelColor(imgData.data, img.width, img.height, lx, ly);
          }
        }
        // Fallback: sample composited pixel directly from viewport canvas
        if (!sampled && canvasRef.current) {
          const rect = canvasRef.current.getBoundingClientRect();
          const vx = Math.round(e.clientX - rect.left);
          const vy = Math.round(e.clientY - rect.top);
          const vCtx = canvasRef.current.getContext('2d');
          if (vCtx && vx >= 0 && vy >= 0 && vx < canvasRef.current.width && vy < canvasRef.current.height) {
            const px = vCtx.getImageData(vx, vy, 1, 1).data;
            if (px[3] > 0) {
              const toHex = (n: number) => n.toString(16).padStart(2, '0');
              sampled = `#${toHex(px[0])}${toHex(px[1])}${toHex(px[2])}`;
            }
          }
        }
        if (sampled) {
          setForegroundColor(sampled);
          setToast(`Picked color ${sampled}`);
        }
        return;
      }

      const advSub = toolToAdvancedSubTool(activeTool);
      if (advSub) {
        const headInfo = detectHeadSelection(project, selectedIds, selectionRect, selectionShape, currentFrame, poseMode);
        if (!headInfo.isHead) {
          setToast('Select a head/helm layer, circle shape, or elliptical marquee to use Eyes, Mouth, or Hair.');
          return;
        }
        const selectedObj = selectedIds[0] ? project.objects[selectedIds[0]] : undefined;
        if (!target || (selectedObj && selectedObj.kind === 'shape')) {
          const createdId = addDrawingLayerOnSelection();
          target = useStudioStore.getState().project?.objects[createdId] ?? target;
        }
      }

      if (!target) {
        setToast('Select a pixel layer or click + Draw Layer to paint.');
        return;
      }

      const activeFrameIdx =
        target.kind === 'animated-image' && target.frames?.length ? Math.floor(currentFrame) % target.frames.length : 0;
      const srcUrl =
        target.kind === 'animated-image' && target.frames?.length
          ? target.frames[activeFrameIdx]?.dataUrl || target.imageDataUrl
          : target.imageDataUrl;
      if (!srcUrl) return;

      const w = computeWorldTransform(target.id, project.objects, clip, currentFrame, poseMode);
      const img = await loadImageElement(srcUrl);
      const { lx, ly } = worldToLocalPixel(cx, cy, w, target.transform, img.width, img.height);

      const imgCanvas = document.createElement('canvas');
      imgCanvas.width = img.width;
      imgCanvas.height = img.height;
      const iCtx = imgCanvas.getContext('2d', { willReadFrequently: true })!;
      iCtx.drawImage(img, 0, 0);
      const imgData = iCtx.getImageData(0, 0, img.width, img.height);

      const commitTargetImage = (nextUrl: string) => {
        if (target!.kind === 'animated-image' && target!.frames?.length) {
          const nextFrames = target!.frames.map((fr, idx) => (idx === activeFrameIdx ? { ...fr, dataUrl: nextUrl } : fr));
          updateObjectProps(target!.id, { frames: nextFrames, imageDataUrl: nextUrl }, false);
        } else {
          updateObjectProps(target!.id, { imageDataUrl: nextUrl }, false);
        }
      };

      pushUndo();

      if (advSub) {
        const headInfo = detectHeadSelection(project, selectedIds, selectionRect, selectionShape, currentFrame, poseMode);
        const region = headInfo.localRegion ?? { x: 0, y: 0, w: img.width, h: img.height };
        const style = advSub === 'eyes' ? advEyeStyle : advSub === 'mouth' ? advMouthStyle : advHairStyle;
        applyAdvancedBrushToContext(iCtx, {
          subTool: advSub,
          style,
          centerX: lx,
          centerY: ly,
          regionW: region.w,
          regionH: region.h,
          primaryColor: foregroundColor,
          secondaryColor: backgroundColor === '#141414' ? '#ffffff' : backgroundColor,
          scale: advBrushScale,
          opacity: brushOpacity,
          preserveTransparency,
          clipRect: selectionRect && headInfo.localRegion ? headInfo.localRegion : null,
        });
        commitTargetImage(imgCanvas.toDataURL('image/png'));
        setToast(`Stamped ${advSub} (${style}) onto "${target.name}"`);
        return;
      }

      if (activeTool === 'bucket') {
        floodFillBuffer(imgData.data, img.width, img.height, lx, ly, foregroundColor, bucketTolerance, bucketContiguous, brushOpacity);
        iCtx.putImageData(imgData, 0, 0);
        commitTargetImage(imgCanvas.toDataURL('image/png'));
        return;
      }

      const isErase = activeTool === 'eraser' || (activeTool === 'pencil' && e.button === 2);
      drawBrushStamp(imgData.data, img.width, img.height, lx, ly, {
        size: brushSize,
        opacity: brushOpacity,
        color: foregroundColor,
        erase: isErase,
        preserveTransparency,
        mirrorX: brushMirrorX,
      });
      iCtx.putImageData(imgData, 0, 0);
      commitTargetImage(imgCanvas.toDataURL('image/png'));
      setDragState({
        type: 'draw',
        objId: target.id,
        erase: isErase,
        imgCanvas,
        points: [{ x: lx, y: ly }],
        lastX: lx,
        lastY: ly,
      });
      return;
    }

    // Bone creation tool
    if (activeTool === 'bone') {
      const parentBone = selectedIds[0] && project.objects[selectedIds[0]]?.kind === 'bone' ? selectedIds[0] : undefined;
      addSceneNode('bone', parentBone, {
        transform: {
          x: parentBone ? project.objects[parentBone].bone?.length || 16 : Math.round(cx),
          y: parentBone ? 0 : Math.round(cy),
          rotation: parentBone ? 15 : -90,
          scaleX: 1,
          scaleY: 1,
          skewX: 0,
          skewY: 0,
          width: 16,
          height: 16,
          pivotX: 0.5,
          pivotY: 0.5,
        },
      });
      return;
    }

    // Text tool: select/move existing text object if clicked, otherwise create new text node
    if (activeTool === 'text') {
      const textHit = Object.values(project.objects)
        .filter((o) => o.visible && !o.locked && o.kind === 'text')
        .sort((a, b) => b.zOrder - a.zOrder)
        .find((obj) => {
          const w = computeWorldTransform(obj.id, project.objects, clip, currentFrame, poseMode);
          const bw = Math.max(12, obj.transform.width * w.scaleX);
          const bh = Math.max(10, obj.transform.height * w.scaleY);
          const left = w.x - bw * obj.transform.pivotX;
          const top = w.y - bh * obj.transform.pivotY;
          return cx >= left && cx <= left + bw && cy >= top && cy <= top + bh;
        });

      if (textHit) {
        selectObjects([textHit.id], e.shiftKey);
        pushUndo();
        setDragState({
          type: 'move',
          objId: textHit.id,
          axis: 'xy',
          startCX: cx,
          startCY: cy,
          origX: textHit.transform.x,
          origY: textHit.transform.y,
        });
        return;
      }

      addSceneNode('text', undefined, {
        transform: {
          x: Math.round(cx),
          y: Math.round(cy),
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          skewX: 0,
          skewY: 0,
          width: 72,
          height: 18,
          pivotX: 0.5,
          pivotY: 0.5,
        },
      });
      return;
    }

    // Shape / Selection marquee tools
    if (['rect', 'circle', 'line', 'bezier-shape', 'bezier-line', 'rect-select', 'ellipse-select'].includes(activeTool)) {
      setDragState({ type: 'shape-drag', startX: cx, startY: cy, currX: cx, currY: cy });
      return;
    }

    // Object selection & Move/Scale/Rotate
    const candidates = Object.values(project.objects)
      .filter((o) => o.visible && !o.locked && o.kind !== 'layer2d' && o.kind !== 'layer3d')
      .sort((a, b) => b.zOrder - a.zOrder);

    for (const obj of candidates) {
      if (obj.kind === 'bone') {
        const seg = getBoneWorldSegment(obj, project.objects, clip, currentFrame, poseMode);
        if (seg) {
          const dist = Math.hypot(cx - (seg.startX + seg.endX) / 2, cy - (seg.startY + seg.endY) / 2);
          if (dist <= Math.max(8, seg.length / 2)) {
            selectObjects([obj.id], e.shiftKey);
            pushUndo();
            setDragState({
              type: 'rotate',
              objId: obj.id,
              cx: seg.startX,
              cy: seg.startY,
              startAngle: (Math.atan2(cy - seg.startY, cx - seg.startX) * 180) / Math.PI,
              origRot: obj.transform.rotation,
            });
            return;
          }
        }
        continue;
      }

      const w = computeWorldTransform(obj.id, project.objects, clip, currentFrame, poseMode);
      const bw = obj.transform.width * w.scaleX;
      const bh = obj.transform.height * w.scaleY;
      const left = w.x - bw * obj.transform.pivotX;
      const top = w.y - bh * obj.transform.pivotY;
      if (cx >= left && cx <= left + bw && cy >= top && cy <= top + bh) {
        selectObjects([obj.id], e.shiftKey);
        pushUndo();
        if (activeTool === 'rotate') {
          setDragState({
            type: 'rotate',
            objId: obj.id,
            cx: w.x,
            cy: w.y,
            startAngle: (Math.atan2(cy - w.y, cx - w.x) * 180) / Math.PI,
            origRot: obj.transform.rotation,
          });
        } else if (activeTool === 'scale') {
          setDragState({
            type: 'scale',
            objId: obj.id,
            axis: 'xy',
            startCX: cx,
            startCY: cy,
            origScaleX: obj.transform.scaleX,
            origScaleY: obj.transform.scaleY,
            baseW: obj.transform.width,
            baseH: obj.transform.height,
          });
        } else {
          setDragState({
            type: 'move',
            objId: obj.id,
            axis: 'xy',
            startCX: cx,
            startCY: cy,
            origX: obj.transform.x,
            origY: obj.transform.y,
          });
        }
        return;
      }
    }

    selectObjects([]);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { cx, cy } = clientToCanvas(e.clientX, e.clientY);
    setCursorCanvasPos({ x: cx, y: cy });

    if (!dragState) {
      // Update Gizmo hover highlight
      if (selectedIds[0] && canvasRef.current) {
        const selObj = project.objects[selectedIds[0]];
        if (shouldShowTransformGizmo(activeTool, selObj)) {
          const clip = project.animations.find((a) => a.id === project.activeAnimationId);
          const w = computeWorldTransform(selObj!.id, project.objects, clip, currentFrame, poseMode);
          const rulerOffset = project.settings.showRulers ? 20 : 0;
          const centerX = (canvasRef.current.width + rulerOffset) / 2 + panX;
          const centerY = (canvasRef.current.height + rulerOffset) / 2 + panY;
          const originX = centerX - (project.settings.width * zoom) / 2;
          const originY = centerY - (project.settings.height * zoom) / 2;
          const px = originX + w.x * zoom;
          const py = originY + w.y * zoom;
          const bw = selObj!.transform.width * w.scaleX * zoom;
          const bh = selObj!.transform.height * w.scaleY * zoom;
          const rotRadius = Math.max(24, Math.max(Math.abs(bw), Math.abs(bh)) / 2 + 14);
          const rect = canvasRef.current.getBoundingClientRect();
          const gizmoMode = getGizmoMode(activeTool, selObj);
          const hit = hitTestGizmoHandle(e.clientX - rect.left, e.clientY - rect.top, {
            px,
            py,
            arrowLen: gizmoMode === 'scale' ? 68 : 54,
            bx: px - bw * selObj!.transform.pivotX,
            by: py - bh * selObj!.transform.pivotY,
            bw,
            bh,
            mode: gizmoMode,
            showScaleHandles: activeTool === 'transform' && selObj!.kind !== 'bone',
            showRotateHandle: (activeTool === 'rotate' || activeTool === 'transform') && selObj!.kind !== 'bone',
            rotateHandleX: px,
            rotateHandleY: py - rotRadius,
          });
          if (hit !== hoverGizmo) setHoverGizmo(hit);
        } else if (hoverGizmo) {
          setHoverGizmo(null);
        }
      } else if (hoverGizmo) {
        setHoverGizmo(null);
      }

      if (
        activeTool === 'pencil' ||
        activeTool === 'eraser' ||
        activeTool === 'bucket' ||
        activeTool === 'eyedropper' ||
        isAdvancedBrushTool(activeTool)
      ) {
        const target = resolveDrawingTarget(project, selectedIds, cx, cy, currentFrame, poseMode);
        if (target) {
          const clip = project.animations.find((a) => a.id === project.activeAnimationId);
          const w = computeWorldTransform(target.id, project.objects, clip, currentFrame, poseMode);
          const imgW = Math.max(1, Math.round(target.transform.width));
          const imgH = Math.max(1, Math.round(target.transform.height));
          const { lx, ly, inBounds } = worldToLocalPixel(cx, cy, w, target.transform, imgW, imgH);
          if (inBounds) {
            setHoverPixel((prev) =>
              prev && prev.targetId === target.id && prev.lx === lx && prev.ly === ly && prev.imgW === imgW && prev.imgH === imgH
                ? prev
                : { targetId: target.id, lx, ly, imgW, imgH }
            );
          } else if (hoverPixel) {
            setHoverPixel(null);
          }
        } else if (hoverPixel) {
          setHoverPixel(null);
        }
      } else if (hoverPixel) {
        setHoverPixel(null);
      }
      return;
    }

    if (dragState.type === 'pan') {
      setPan(dragState.origPanX + (e.clientX - dragState.startX), dragState.origPanY + (e.clientY - dragState.startY));
    } else if (dragState.type === 'split-drag') {
      setSplitPercent((cx / project.settings.width) * 100);
    } else if (dragState.type === 'move') {
      const snap = project.settings.snapToGrid ? project.settings.gridSize : project.settings.pixelSnap ? 1 : 0;
      const pos = computeConstrainedMove(dragState.origX, dragState.origY, cx - dragState.startCX, cy - dragState.startCY, dragState.axis, snap);
      updateObjectTransform(dragState.objId, pos, false);
    } else if (dragState.type === 'scale') {
      const scaled = computeConstrainedScale(
        dragState.origScaleX,
        dragState.origScaleY,
        cx - dragState.startCX,
        cy - dragState.startCY,
        dragState.baseW,
        dragState.baseH,
        dragState.axis,
        dragState.axis === 'xy' || e.shiftKey
      );
      updateObjectTransform(dragState.objId, scaled, false);
    } else if (dragState.type === 'rotate') {
      const ang = (Math.atan2(cy - dragState.cy, cx - dragState.cx) * 180) / Math.PI;
      updateObjectTransform(dragState.objId, { rotation: Math.round(dragState.origRot + (ang - dragState.startAngle)) }, false);
    } else if (dragState.type === 'ik') {
      moveBoneIKTarget(dragState.boneId, Math.round(cx), Math.round(cy));
    } else if (dragState.type === 'mesh-vert') {
      updateMeshVertexOffset(dragState.objId, dragState.vertexId, dragState.origDx + (cx - dragState.startCX), dragState.origDy + (cy - dragState.startCY));
    } else if (dragState.type === 'shape-drag') {
      setDragState({ ...dragState, currX: cx, currY: cy });
    } else if (dragState.type === 'draw') {
      const target = project.objects[dragState.objId];
      if (!target) return;
      const clip = project.animations.find((a) => a.id === project.activeAnimationId);
      const w = computeWorldTransform(target.id, project.objects, clip, currentFrame, poseMode);
      const { lx, ly } = worldToLocalPixel(cx, cy, w, target.transform, dragState.imgCanvas.width, dragState.imgCanvas.height);

      const iCtx = dragState.imgCanvas.getContext('2d', { willReadFrequently: true })!;
      const imgData = iCtx.getImageData(0, 0, dragState.imgCanvas.width, dragState.imgCanvas.height);
      drawBresenhamLine(imgData.data, dragState.imgCanvas.width, dragState.imgCanvas.height, dragState.lastX, dragState.lastY, lx, ly, {
        size: brushSize,
        opacity: brushOpacity,
        color: foregroundColor,
        erase: dragState.erase,
        preserveTransparency,
        mirrorX: brushMirrorX,
      });
      iCtx.putImageData(imgData, 0, 0);
      const nextUrl = dragState.imgCanvas.toDataURL('image/png');
      if (target.kind === 'animated-image' && target.frames?.length) {
        const activeFrameIdx = Math.floor(currentFrame) % target.frames.length;
        const nextFrames = target.frames.map((fr, idx) => (idx === activeFrameIdx ? { ...fr, dataUrl: nextUrl } : fr));
        updateObjectProps(target.id, { frames: nextFrames, imageDataUrl: nextUrl }, false);
      } else {
        updateObjectProps(target.id, { imageDataUrl: nextUrl }, false);
      }
      setHoverPixel({ targetId: target.id, lx, ly, imgW: dragState.imgCanvas.width, imgH: dragState.imgCanvas.height });
      setDragState({
        ...dragState,
        points: [...dragState.points, { x: lx, y: ly }],
        lastX: lx,
        lastY: ly,
      });
    }
  };

  const handleMouseUp = () => {
    if (dragState?.type === 'draw' && pixelPerfectBrush && brushSize === 1 && dragState.points.length >= 3) {
      filterPixelPerfectPoints(dragState.points);
    } else if (dragState?.type === 'shape-drag') {
      const x = Math.round(Math.min(dragState.startX, dragState.currX));
      const y = Math.round(Math.min(dragState.startY, dragState.currY));
      const w = Math.max(4, Math.round(Math.abs(dragState.currX - dragState.startX)));
      const h = Math.max(4, Math.round(Math.abs(dragState.currY - dragState.startY)));

      if (activeTool === 'rect-select' || activeTool === 'ellipse-select') {
        setSelectionRect({ x, y, w, h }, activeTool === 'ellipse-select' ? 'ellipse' : 'rect');
      } else {
        const shapeMap: Record<string, 'rect' | 'circle' | 'line' | 'bezier'> = {
          rect: 'rect',
          circle: 'circle',
          line: 'line',
          'bezier-shape': 'bezier',
          'bezier-line': 'bezier',
        };
        addSceneNode('shape', undefined, {
          shapeType: shapeMap[activeTool] || 'rect',
          fillColor: activeTool === 'line' || activeTool === 'bezier-line' ? 'transparent' : foregroundColor,
          strokeColor: foregroundColor,
          strokeWidth: 1,
          bezierPoints:
            activeTool === 'bezier-shape' || activeTool === 'bezier-line'
              ? [
                  { x: 0, y: 0.8 },
                  { x: 1, y: 0.2, cx1: 0.25, cy1: 0, cx2: 0.75, cy2: 1 },
                ]
              : undefined,
          transform: {
            x: x + w / 2,
            y: y + h / 2,
            rotation: 0,
            scaleX: 1,
            scaleY: 1,
            skewX: 0,
            skewY: 0,
            width: w,
            height: h,
            pivotX: 0.5,
            pivotY: 0.5,
          },
        });
      }
    }
    setDragState(null);
  };

  return (
    <div
      ref={containerRef}
      data-testid="viewport-2d"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const files = Array.from(e.dataTransfer.files || []);
        if (files.length > 0) {
          setPendingImportFiles(files);
          setModal('importWizardOpen', true);
        }
      }}
      className="flex-1 relative overflow-hidden bg-[var(--pm-bg-main)]"
    >
      <canvas
        ref={canvasRef}
        onContextMenu={(e) => {
          if (activeTool === 'pencil' || activeTool === 'eraser' || activeTool === 'bucket' || activeTool === 'eyedropper') {
            e.preventDefault();
          }
        }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          setCursorCanvasPos(null);
          setHoverPixel(null);
          setHoverGizmo(null);
          if (dragState) handleMouseUp();
        }}
        onWheel={(e) => {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.15 : 0.87;
          setZoom(zoom * factor);
        }}
        className={`w-full h-full block ${
          spaceHeld
            ? 'cursor-grab'
            : hoverGizmo === 'move-x' || hoverGizmo === 'scale-x'
              ? 'cursor-ew-resize'
              : hoverGizmo === 'move-y' || hoverGizmo === 'scale-y'
                ? 'cursor-ns-resize'
                : hoverGizmo === 'move-xy'
                  ? 'cursor-move'
                  : hoverGizmo === 'scale-xy' || hoverGizmo === 'scale-corner'
                    ? 'cursor-nwse-resize'
                    : hoverGizmo === 'rotate'
                      ? 'cursor-grab'
                      : activeTool === 'pencil' || activeTool === 'eraser' || isAdvancedBrushTool(activeTool)
                        ? 'cursor-crosshair'
                        : 'cursor-default'
        }`}
      />

      {/* Split Compare Overlay Hint */}
      {comparisonMode === 'split' && (
        <div className="absolute top-7 right-3 px-2.5 py-1 rounded bg-[var(--pm-bg-panel)]/90 border border-[var(--pm-border)] text-[11px] flex items-center gap-2">
          <span>Split: {Math.round(splitPercent)}%</span>
          <input
            type="range"
            min={5}
            max={95}
            value={splitPercent}
            onChange={(e) => setSplitPercent(Number(e.target.value))}
            className="w-24 accent-[#38C9B0]"
          />
        </div>
      )}
    </div>
  );
};
