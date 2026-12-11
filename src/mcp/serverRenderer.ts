import { createRequire } from 'node:module';
import type * as GifencTypes from 'gifenc';
import JSZip from 'jszip';

const require = createRequire(import.meta.url);
const { applyPalette, GIFEncoder, quantize } = require('gifenc') as typeof GifencTypes;
import {
  applyPrimitives,
  createRgbaBuffer,
  decodePngDataUrlToRgba,
  encodeRgbaToPngBuffer,
  parseHexRgba,
  setPixelRgba,
  type RgbaBuffer,
} from './pngCodec.ts';
import type {
  AnimatableProperty,
  AnimationClip,
  DitherAlgorithm,
  EasingType,
  Light2DConfig,
  ParticleEmitterConfig,
  PixelMotionProject,
  PixelShaderSettings,
  SceneObject,
  Transform2D,
} from '../types/studio.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function applyEasing(t: number, easing: EasingType): number {
  const u = clamp(t, 0, 1);
  switch (easing) {
    case 'step':
      return u >= 1 ? 1 : 0;
    case 'ease-in':
      return u * u * u;
    case 'ease-out':
      return 1 - Math.pow(1 - u, 3);
    case 'ease-in-out':
      return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    case 'linear':
    default:
      return u;
  }
}

function getPropertyValue(obj: SceneObject, prop: AnimatableProperty): number {
  switch (prop) {
    case 'x':
      return obj.transform.x;
    case 'y':
      return obj.transform.y;
    case 'rotation':
      return obj.transform.rotation;
    case 'scaleX':
      return obj.transform.scaleX;
    case 'scaleY':
      return obj.transform.scaleY;
    case 'skewX':
      return obj.transform.skewX;
    case 'skewY':
      return obj.transform.skewY;
    case 'opacity':
      return obj.opacity;
    case 'visible':
      return obj.visible ? 1 : 0;
    case 'pixelSize':
      return obj.shader.pixelSize;
    case 'ditherAmount':
      return obj.shader.ditherAmount;
    case 'colorCyclingSpeed':
      return obj.shader.colorCyclingSpeed;
  }
}

function evaluateKeyframes(
  keyframes: Array<{ frame: number; value: number; easing: EasingType }>,
  frame: number,
  fallback: number
): number {
  if (!keyframes || keyframes.length === 0) return fallback;
  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);
  if (frame <= sorted[0].frame) return sorted[0].value;
  if (frame >= sorted[sorted.length - 1].frame) return sorted[sorted.length - 1].value;
  for (let i = 0; i < sorted.length - 1; i++) {
    const k1 = sorted[i];
    const k2 = sorted[i + 1];
    if (frame >= k1.frame && frame <= k2.frame) {
      if (k1.frame === k2.frame) return k2.value;
      const rawT = (frame - k1.frame) / (k2.frame - k1.frame);
      return lerp(k1.value, k2.value, applyEasing(rawT, k1.easing));
    }
  }
  return fallback;
}

function getEvaluatedState(
  obj: SceneObject,
  clip: AnimationClip | undefined,
  frame: number
): { transform: Transform2D; opacity: number; visible: boolean; pixelSize: number; ditherAmount: number; colorCyclingSpeed: number } {
  const result = {
    transform: { ...obj.transform },
    opacity: obj.opacity,
    visible: obj.visible,
    pixelSize: obj.shader.pixelSize,
    ditherAmount: obj.shader.ditherAmount,
    colorCyclingSpeed: obj.shader.colorCyclingSpeed,
  };
  if (!clip) return result;
  for (const track of clip.tracks) {
    if (track.objectId !== obj.id) continue;
    const val = evaluateKeyframes(track.keyframes, frame, getPropertyValue(obj, track.property));
    switch (track.property) {
      case 'x':
        result.transform.x = val;
        break;
      case 'y':
        result.transform.y = val;
        break;
      case 'rotation':
        result.transform.rotation = val;
        break;
      case 'scaleX':
        result.transform.scaleX = val;
        break;
      case 'scaleY':
        result.transform.scaleY = val;
        break;
      case 'skewX':
        result.transform.skewX = val;
        break;
      case 'skewY':
        result.transform.skewY = val;
        break;
      case 'opacity':
        result.opacity = clamp(val, 0, 1);
        break;
      case 'visible':
        result.visible = val >= 0.5;
        break;
      case 'pixelSize':
        result.pixelSize = Math.max(1, Math.round(val));
        break;
      case 'ditherAmount':
        result.ditherAmount = clamp(val, 0, 1);
        break;
      case 'colorCyclingSpeed':
        result.colorCyclingSpeed = clamp(val, 0, 10);
        break;
    }
  }
  return result;
}

function computeWorldTransform(
  objId: string,
  objects: Record<string, SceneObject>,
  clip: AnimationClip | undefined,
  frame: number
): { x: number; y: number; rotation: number; scaleX: number; scaleY: number } {
  const chain: SceneObject[] = [];
  let curr: SceneObject | undefined = objects[objId];
  const visited = new Set<string>();
  while (curr && !visited.has(curr.id)) {
    visited.add(curr.id);
    chain.unshift(curr);
    curr = curr.parentId ? objects[curr.parentId] : undefined;
  }

  let wx = 0;
  let wy = 0;
  let wRot = 0;
  let wScaleX = 1;
  let wScaleY = 1;

  for (const node of chain) {
    const evalState = getEvaluatedState(node, clip, frame);
    let t = evalState.transform;
    if (node.copyTransformFromId && objects[node.copyTransformFromId]) {
      const targetState = getEvaluatedState(objects[node.copyTransformFromId], clip, frame);
      t = { ...t, rotation: targetState.transform.rotation, scaleX: targetState.transform.scaleX, scaleY: targetState.transform.scaleY };
    }
    const rad = (wRot * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const lx = t.x * wScaleX;
    const ly = t.y * wScaleY;
    wx += lx * cos - ly * sin;
    wy += lx * sin + ly * cos;
    wRot += t.rotation;
    wScaleX *= t.scaleX;
    wScaleY *= t.scaleY;
  }

  return { x: wx, y: wy, rotation: wRot, scaleX: wScaleX, scaleY: wScaleY };
}

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

function getDitherBias(x: number, y: number, algo: DitherAlgorithm, scale: number, density: number): number {
  if (algo === 'none') return 0;
  const sx = Math.floor(x / Math.max(1, scale));
  const sy = Math.floor(y / Math.max(1, scale));
  let norm = 0.5;
  if (algo === 'bayer2') {
    norm = (((sy & 1) * 2 + (sx & 1) + 0.5) / 4);
  } else if (algo === 'bayer4' || algo === 'bayer8') {
    norm = (BAYER_4X4[sy & 3][sx & 3] + 0.5) / 16;
  } else if (algo === 'hline') {
    norm = (sy & 1) === 0 ? 0.78 : 0.22;
  } else if (algo === 'vline') {
    norm = (sx & 1) === 0 ? 0.78 : 0.22;
  } else {
    norm = ((sx + sy) & 1) === 0 ? 0.72 : 0.28;
  }
  return (norm - 0.5) * density;
}

function applyPixelShaderToRgba(
  src: RgbaBuffer,
  shader: PixelShaderSettings,
  paletteColors: string[],
  timeSec: number
): RgbaBuffer {
  if (!shader.enabled) return src;
  let workW = src.width;
  let workH = src.height;
  if (shader.pixelationEnabled && shader.pixelSize > 1) {
    workW = Math.max(4, Math.round(src.width / shader.pixelSize));
    workH = Math.max(4, Math.round(src.height / shader.pixelSize));
  }

  const outData = new Uint8Array(workW * workH * 4);
  const waterAmp = shader.waterDistortion * 4;
  for (let y = 0; y < workH; y++) {
    for (let x = 0; x < workW; x++) {
      let u = (x + 0.5) / workW;
      let v = (y + 0.5) / workH;
      if (waterAmp > 0) {
        u += Math.sin(v * Math.PI * 6 + timeSec * 4) * (waterAmp / Math.max(16, workW));
      }
      const sx = clamp(Math.floor(u * src.width), 0, src.width - 1);
      const sy = clamp(Math.floor(v * src.height), 0, src.height - 1);
      const inIdx = (sy * src.width + sx) * 4;
      const outIdx = (y * workW + x) * 4;
      outData[outIdx] = src.data[inIdx];
      outData[outIdx + 1] = src.data[inIdx + 1];
      outData[outIdx + 2] = src.data[inIdx + 2];
      outData[outIdx + 3] = src.data[inIdx + 3];
    }
  }

  if (shader.colorAdjustEnabled) {
    const contrastFactor = Math.pow((100 + shader.contrast) / 100, 2);
    const brightOffset = (shader.brightness / 100) * 255;
    for (let i = 0; i < outData.length; i += 4) {
      if (outData[i + 3] === 0) continue;
      outData[i] = clamp(Math.round((outData[i] - 128) * contrastFactor + 128 + brightOffset), 0, 255);
      outData[i + 1] = clamp(Math.round((outData[i + 1] - 128) * contrastFactor + 128 + brightOffset), 0, 255);
      outData[i + 2] = clamp(Math.round((outData[i + 2] - 128) * contrastFactor + 128 + brightOffset), 0, 255);
    }
  }

  const parsedPal = paletteColors.map((c) => parseHexRgba(c));
  const useDither = shader.ditheringEnabled && shader.ditherAlgorithm !== 'none';
  if ((useDither || shader.indexationEnabled) && parsedPal.length > 0) {
    const ditherSpread = shader.ditherAmount * 96;
    const cycleShift = shader.colorCyclingSpeed > 0 ? Math.floor(timeSec * shader.colorCyclingSpeed) : 0;
    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        const idx = (y * workW + x) * 4;
        if (outData[idx + 3] === 0) continue;
        let r = outData[idx];
        let g = outData[idx + 1];
        let b = outData[idx + 2];
        if (useDither) {
          const offset = getDitherBias(x, y, shader.ditherAlgorithm, shader.ditherScale, shader.ditherDensity) * ditherSpread;
          r = clamp(r + offset, 0, 255);
          g = clamp(g + offset, 0, 255);
          b = clamp(b + offset, 0, 255);
        }
        if (shader.indexationEnabled) {
          let bestIdx = 0;
          let bestDist = Infinity;
          for (let p = 0; p < parsedPal.length; p++) {
            const dr = r - parsedPal[p][0];
            const dg = g - parsedPal[p][1];
            const db = b - parsedPal[p][2];
            const d = dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;
            if (d < bestDist) {
              bestDist = d;
              bestIdx = p;
            }
          }
          const mapped = parsedPal[(bestIdx + cycleShift) % parsedPal.length];
          r = mapped[0];
          g = mapped[1];
          b = mapped[2];
        }
        outData[idx] = Math.round(r);
        outData[idx + 1] = Math.round(g);
        outData[idx + 2] = Math.round(b);
      }
    }
  }

  if (shader.outlineEnabled && shader.outerOutline) {
    const outRgba = parseHexRgba(shader.outlineColor || '#181425');
    const thick = clamp(Math.round(shader.outlineThickness), 1, 4);
    const snap = new Uint8Array(outData);
    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        const idx = (y * workW + x) * 4;
        if (snap[idx + 3] > 20) continue;
        let touch = false;
        for (let oy = -thick; oy <= thick && !touch; oy++) {
          for (let ox = -thick; ox <= thick; ox++) {
            if (ox === 0 && oy === 0) continue;
            const nx = x + ox;
            const ny = y + oy;
            if (nx >= 0 && nx < workW && ny >= 0 && ny < workH && snap[(ny * workW + nx) * 4 + 3] > 20) {
              touch = true;
              break;
            }
          }
        }
        if (touch) {
          outData[idx] = outRgba[0];
          outData[idx + 1] = outRgba[1];
          outData[idx + 2] = outRgba[2];
          outData[idx + 3] = 255;
        }
      }
    }
  }

  if (workW !== src.width || workH !== src.height) {
    const upscaled = new Uint8Array(src.width * src.height * 4);
    for (let y = 0; y < src.height; y++) {
      const sy = Math.min(workH - 1, Math.floor((y / src.height) * workH));
      for (let x = 0; x < src.width; x++) {
        const sx = Math.min(workW - 1, Math.floor((x / src.width) * workW));
        const inIdx = (sy * workW + sx) * 4;
        const outIdx = (y * src.width + x) * 4;
        upscaled[outIdx] = outData[inIdx];
        upscaled[outIdx + 1] = outData[inIdx + 1];
        upscaled[outIdx + 2] = outData[inIdx + 2];
        upscaled[outIdx + 3] = outData[inIdx + 3];
      }
    }
    return { width: src.width, height: src.height, data: upscaled };
  }

  return { width: workW, height: workH, data: outData };
}

function hash01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function evalParticles(
  originX: number,
  originY: number,
  config: ParticleEmitterConfig,
  timeSec: number,
  seedOffset: number
): Array<{ x: number; y: number; size: number; r: number; g: number; b: number; alpha: number }> {
  const rate = Math.max(1, config.emissionRate);
  const lifetime = Math.max(0.1, config.lifetime);
  const dtSpawn = 1 / rate;
  const maxCheck = Math.min(config.maxParticles, Math.ceil(lifetime * rate) + 2);
  const currentIndex = Math.floor(timeSec / dtSpawn);
  const cStart = parseHexRgba(config.color);
  const cEnd = parseHexRgba(config.colorEnd || config.color);

  const out: Array<{ x: number; y: number; size: number; r: number; g: number; b: number; alpha: number }> = [];
  for (let i = 0; i < maxCheck; i++) {
    const idx = currentIndex - i;
    if (idx < 0) break;
    const age = timeSec - idx * dtSpawn;
    if (age < 0 || age > lifetime) continue;
    const s1 = hash01(idx * 3.1 + seedOffset);
    const s2 = hash01(idx * 7.7 + seedOffset + 19);
    const s3 = hash01(idx * 11.3 + seedOffset + 41);
    const s4 = hash01(idx * 17.9 + seedOffset + 73);
    const pLife = lifetime * (0.75 + s4 * 0.5);
    if (age > pLife) continue;
    const t = clamp(age / pLife, 0, 1);
    const angleRad = ((config.direction + (s1 - 0.5) * config.spread) * Math.PI) / 180;
    const speed = config.velocity * (0.7 + s2 * 0.6);
    out.push({
      x: originX + Math.cos(angleRad) * speed * age,
      y: originY + Math.sin(angleRad) * speed * age + 0.5 * config.gravity * age * age,
      size: Math.max(1, config.size + (s3 - 0.5) * 2 * config.sizeVariation),
      r: Math.round(lerp(cStart[0], cEnd[0], t)),
      g: Math.round(lerp(cStart[1], cEnd[1], t)),
      b: Math.round(lerp(cStart[2], cEnd[2], t)),
      alpha: config.opacity * (1 - t),
    });
  }
  return out;
}

function blitTransformedSprite(
  dst: RgbaBuffer,
  src: RgbaBuffer,
  worldX: number,
  worldY: number,
  rotDeg: number,
  scaleX: number,
  scaleY: number,
  targetW: number,
  targetH: number,
  pivotX: number,
  pivotY: number,
  opacity: number
): void {
  const sx = Math.abs(scaleX) < 1e-4 ? 1e-4 : scaleX;
  const sy = Math.abs(scaleY) < 1e-4 ? 1e-4 : scaleY;
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const ox = -targetW * pivotX;
  const oy = -targetH * pivotY;

  // Compute axis-aligned bounding box in dst space
  const corners: Array<[number, number]> = [
    [ox, oy],
    [ox + targetW, oy],
    [ox + targetW, oy + targetH],
    [ox, oy + targetH],
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [lx, ly] of corners) {
    const slx = lx * sx;
    const sly = ly * sy;
    const wx = worldX + slx * cos - sly * sin;
    const wy = worldY + slx * sin + sly * cos;
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;
  }

  const x0 = Math.max(0, Math.floor(minX) - 1);
  const x1 = Math.min(dst.width - 1, Math.ceil(maxX) + 1);
  const y0 = Math.max(0, Math.floor(minY) - 1);
  const y1 = Math.min(dst.height - 1, Math.ceil(maxY) + 1);

  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const dx = px + 0.5 - worldX;
      const dy = py + 0.5 - worldY;
      // Inverse rotate then inverse scale
      const rx = (dx * cos + dy * sin) / sx;
      const ry = (-dx * sin + dy * cos) / sy;
      const u = (rx - ox) / Math.max(1e-4, targetW);
      const v = (ry - oy) / Math.max(1e-4, targetH);
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;

      const srcX = Math.min(src.width - 1, Math.max(0, Math.floor(u * src.width)));
      const srcY = Math.min(src.height - 1, Math.max(0, Math.floor(v * src.height)));
      const sIdx = (srcY * src.width + srcX) * 4;
      const a = Math.round(src.data[sIdx + 3] * opacity);
      if (a <= 0) continue;
      setPixelRgba(dst, px, py, [src.data[sIdx], src.data[sIdx + 1], src.data[sIdx + 2], a]);
    }
  }
}

export function renderSceneFrameRgba(
  project: PixelMotionProject,
  frame: number,
  clip: AnimationClip | undefined,
  options?: {
    transparent?: boolean;
    backgroundColor?: string;
    scale?: number;
  }
): RgbaBuffer {
  const scale = clamp(Math.round(options?.scale ?? 1), 1, 8);
  const width = clamp(Math.round(project.settings.width), 8, 1920);
  const height = clamp(Math.round(project.settings.height), 8, 1080);

  const transparent = options?.transparent ?? project.settings.transparentBackground;
  const bg = options?.backgroundColor ?? project.settings.backgroundColor;
  const sceneBuf = createRgbaBuffer(width, height, transparent ? undefined : bg);

  const allObjects = Object.values(project.objects).sort((a, b) => a.zOrder - b.zOrder);
  const lights: Array<{ x: number; y: number; config: Light2DConfig }> = allObjects
    .filter((o) => o.kind === 'light2d' && o.visible && o.light2d)
    .map((o) => {
      const w = computeWorldTransform(o.id, project.objects, clip, frame);
      return { x: w.x, y: w.y, config: o.light2d! };
    });

  const timeSec = frame / Math.max(1, clip?.fps || project.settings.fps);

  for (const obj of allObjects) {
    if (
      obj.kind === 'layer2d' ||
      obj.kind === 'layer3d' ||
      obj.kind === 'container' ||
      obj.kind === 'bone' ||
      obj.kind === 'light2d' ||
      obj.kind === 'camera2d'
    ) {
      continue;
    }

    let visible = obj.visible;
    let currParent = obj.parentId ? project.objects[obj.parentId] : undefined;
    while (currParent) {
      if (!currParent.visible) visible = false;
      currParent = currParent.parentId ? project.objects[currParent.parentId] : undefined;
    }
    if (!visible) continue;

    const evalState = getEvaluatedState(obj, clip, frame);
    if (!evalState.visible || evalState.opacity <= 0.005) continue;
    const world = computeWorldTransform(obj.id, project.objects, clip, frame);

    if (obj.kind === 'particle' && obj.particle) {
      const parts = evalParticles(world.x, world.y, obj.particle, timeSec, obj.zOrder + 7);
      for (const p of parts) {
        const s = Math.max(1, Math.round(p.size));
        const a = clamp(Math.round(evalState.opacity * p.alpha * 255), 0, 255);
        for (let dy = 0; dy < s; dy++) {
          for (let dx = 0; dx < s; dx++) {
            setPixelRgba(sceneBuf, Math.round(p.x - s / 2 + dx), Math.round(p.y - s / 2 + dy), [p.r, p.g, p.b, a]);
          }
        }
      }
      continue;
    }

    const w = Math.max(1, Math.round(evalState.transform.width));
    const h = Math.max(1, Math.round(evalState.transform.height));

    if ((obj.kind === 'image' || obj.kind === 'animated-image') && (obj.imageDataUrl || (obj.frames && obj.frames.length > 0))) {
      let srcUrl = obj.imageDataUrl;
      if (obj.kind === 'animated-image' && obj.frames && obj.frames.length > 0) {
        const fIdx = Math.floor(frame) % obj.frames.length;
        srcUrl = obj.frames[fIdx]?.dataUrl || srcUrl;
      }
      if (!srcUrl) continue;
      let spriteBuf = decodePngDataUrlToRgba(srcUrl);
      if (!spriteBuf) continue;

      const shaderCopy: PixelShaderSettings = {
        ...obj.shader,
        pixelSize: evalState.pixelSize,
        ditherAmount: evalState.ditherAmount,
        colorCyclingSpeed: evalState.colorCyclingSpeed,
      };
      if (shaderCopy.enabled) {
        const pal = project.palettes.find((p) => p.id === shaderCopy.paletteId)?.colors || shaderCopy.customPalette;
        spriteBuf = applyPixelShaderToRgba(spriteBuf, shaderCopy, pal, timeSec);
      }

      if (lights.length > 0) {
        const lit = new Uint8Array(spriteBuf.data);
        for (let py = 0; py < spriteBuf.height; py++) {
          for (let px = 0; px < spriteBuf.width; px++) {
            const idx = (py * spriteBuf.width + px) * 4;
            if (lit[idx + 3] === 0) continue;
            const wx = world.x - spriteBuf.width / 2 + px;
            const wy = world.y - spriteBuf.height / 2 + py;
            let lr = project.settings.ambientLightIntensity;
            let lg = project.settings.ambientLightIntensity;
            let lb = project.settings.ambientLightIntensity;
            for (const l of lights) {
              const dist = Math.hypot(l.x - wx, l.y - wy, l.config.height);
              if (dist < l.config.range) {
                const atten = Math.pow(1 - dist / l.config.range, Math.max(0.2, l.config.attenuation));
                const [cr, cg, cb] = parseHexRgba(l.config.color);
                const c = atten * l.config.intensity;
                lr += (cr / 255) * c;
                lg += (cg / 255) * c;
                lb += (cb / 255) * c;
              }
            }
            lit[idx] = clamp(Math.round(lit[idx] * lr), 0, 255);
            lit[idx + 1] = clamp(Math.round(lit[idx + 1] * lg), 0, 255);
            lit[idx + 2] = clamp(Math.round(lit[idx + 2] * lb), 0, 255);
          }
        }
        spriteBuf = { width: spriteBuf.width, height: spriteBuf.height, data: lit };
      }

      blitTransformedSprite(
        sceneBuf,
        spriteBuf,
        world.x,
        world.y,
        world.rotation,
        world.scaleX,
        world.scaleY,
        evalState.transform.width,
        evalState.transform.height,
        evalState.transform.pivotX,
        evalState.transform.pivotY,
        evalState.opacity
      );
    } else if (obj.kind === 'shape') {
      const shapeBuf = createRgbaBuffer(w, h);
      const fill = obj.fillColor || '#8b79ff';
      const st = obj.shapeType || 'rect';
      if (st === 'circle' || st === 'ellipse') {
        if (fill !== 'transparent') {
          applyPrimitives(shapeBuf, [{ kind: 'ellipse', cx: w / 2, cy: h / 2, rx: w / 2, ry: h / 2, color: fill, filled: true }]);
        }
        if ((obj.strokeWidth ?? 0) > 0 && obj.strokeColor) {
          applyPrimitives(shapeBuf, [{ kind: 'ellipse', cx: w / 2, cy: h / 2, rx: w / 2, ry: h / 2, color: obj.strokeColor, filled: false }]);
        }
      } else if (st === 'line') {
        applyPrimitives(shapeBuf, [{ kind: 'line', x0: 0, y0: Math.floor(h / 2), x1: w - 1, y1: Math.floor(h / 2), color: obj.strokeColor || fill }]);
      } else {
        if (fill !== 'transparent') {
          applyPrimitives(shapeBuf, [{ kind: 'rect', x: 0, y: 0, w, h, color: fill, filled: true }]);
        }
        if ((obj.strokeWidth ?? 0) > 0 && obj.strokeColor) {
          applyPrimitives(shapeBuf, [{ kind: 'rect', x: 0, y: 0, w, h, color: obj.strokeColor, filled: false }]);
        }
      }
      blitTransformedSprite(
        sceneBuf,
        shapeBuf,
        world.x,
        world.y,
        world.rotation,
        world.scaleX,
        world.scaleY,
        w,
        h,
        evalState.transform.pivotX,
        evalState.transform.pivotY,
        evalState.opacity
      );
    } else if (obj.kind === 'gradient' && obj.gradient) {
      const gradBuf = createRgbaBuffer(w, h);
      const stops = obj.gradient.stops.length > 0 ? obj.gradient.stops : [{ offset: 0, color: '#262b44' }, { offset: 1, color: '#68386c' }];
      const c0 = parseHexRgba(stops[0].color);
      const c1 = parseHexRgba(stops[stops.length - 1].color);
      const rad = (obj.gradient.angle * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      for (let py = 0; py < h; py++) {
        for (let px = 0; px < w; px++) {
          let t = 0.5;
          if (obj.gradient.type === 'radial') {
            t = clamp(Math.hypot(px - w / 2, py - h / 2) / Math.max(1, Math.max(w, h) / 2), 0, 1);
          } else {
            const nx = px / Math.max(1, w) - 0.5;
            const ny = py / Math.max(1, h) - 0.5;
            t = clamp(nx * cos + ny * sin + 0.5, 0, 1);
          }
          setPixelRgba(gradBuf, px, py, [
            Math.round(lerp(c0[0], c1[0], t)),
            Math.round(lerp(c0[1], c1[1], t)),
            Math.round(lerp(c0[2], c1[2], t)),
            Math.round(lerp(c0[3], c1[3], t)),
          ]);
        }
      }
      blitTransformedSprite(
        sceneBuf,
        gradBuf,
        world.x,
        world.y,
        world.rotation,
        world.scaleX,
        world.scaleY,
        w,
        h,
        evalState.transform.pivotX,
        evalState.transform.pivotY,
        evalState.opacity
      );
    }
  }

  if (scale <= 1) return sceneBuf;

  // Nearest-neighbor crisp pixel upscale
  const outW = width * scale;
  const outH = height * scale;
  const scaled = createRgbaBuffer(outW, outH);
  for (let y = 0; y < outH; y++) {
    const sy = Math.floor(y / scale);
    for (let x = 0; x < outW; x++) {
      const sx = Math.floor(x / scale);
      const inIdx = (sy * width + sx) * 4;
      const outIdx = (y * outW + x) * 4;
      scaled.data[outIdx] = sceneBuf.data[inIdx];
      scaled.data[outIdx + 1] = sceneBuf.data[inIdx + 1];
      scaled.data[outIdx + 2] = sceneBuf.data[inIdx + 2];
      scaled.data[outIdx + 3] = sceneBuf.data[inIdx + 3];
    }
  }
  return scaled;
}

export interface RenderedExportArtifact {
  filename: string;
  contentType: string;
  data: Buffer;
  isProjectJson: boolean;
  metadata: Record<string, unknown>;
}

function makeBaseSlug(project: PixelMotionProject, requestedName?: string): string {
  const raw = requestedName?.trim() || project.settings.name || 'pixelmotion_asset';
  const stripped = raw.replace(/\.(pixelmotion|pixemotion|json|png|gif|zip)$/i, '');
  return stripped.toLowerCase().replace(/[^a-z0-9_-]+/g, '_') || 'pixelmotion_asset';
}

function findClip(project: PixelMotionProject, animationId?: string, animationName?: string): AnimationClip | undefined {
  if (animationId) {
    const byId = project.animations.find((a) => a.id === animationId);
    if (byId) return byId;
  }
  if (animationName) {
    const needle = animationName.toLowerCase().trim();
    const byName = project.animations.find((a) => a.name.toLowerCase() === needle || a.name.toLowerCase().includes(needle));
    if (byName) return byName;
  }
  return project.animations.find((a) => a.id === project.activeAnimationId) ?? project.animations[0];
}

export function buildProjectFileExport(
  project: PixelMotionProject,
  opts?: { filename?: string; extension?: 'pixelmotion' | 'pixemotion' }
): RenderedExportArtifact {
  let ext: 'pixelmotion' | 'pixemotion' = opts?.extension === 'pixemotion' ? 'pixemotion' : 'pixelmotion';
  if (opts?.filename && /\.pixemotion$/i.test(opts.filename.trim())) {
    ext = 'pixemotion';
  }
  const slug = makeBaseSlug(project, opts?.filename);
  const filename = `${slug}.${ext}`;
  const json = JSON.stringify(project, null, 2);
  return {
    filename,
    contentType: 'application/json; charset=utf-8',
    data: Buffer.from(json, 'utf8'),
    isProjectJson: true,
    metadata: {
      format: ext,
      projectName: project.settings.name,
      width: project.settings.width,
      height: project.settings.height,
      objectCount: Object.keys(project.objects).length,
      animationCount: project.animations.length,
    },
  };
}

export function buildPngExport(
  project: PixelMotionProject,
  opts?: {
    filename?: string;
    frame?: number;
    animationId?: string;
    animationName?: string;
    scale?: number;
    transparent?: boolean;
    backgroundColor?: string;
  }
): RenderedExportArtifact {
  const clip = findClip(project, opts?.animationId, opts?.animationName);
  const frame = clamp(Math.round(opts?.frame ?? 0), 0, clip ? clip.durationFrames : 600);
  const scale = clamp(Math.round(opts?.scale ?? 2), 1, 8);
  const rgba = renderSceneFrameRgba(project, frame, clip, {
    scale,
    transparent: opts?.transparent,
    backgroundColor: opts?.backgroundColor,
  });
  const slug = makeBaseSlug(project, opts?.filename);
  const pngBuffer = encodeRgbaToPngBuffer(rgba);
  return {
    filename: `${slug}.png`,
    contentType: 'image/png',
    data: pngBuffer,
    isProjectJson: false,
    metadata: {
      format: 'png',
      width: rgba.width,
      height: rgba.height,
      scale,
      frame,
      animation: clip?.name || null,
    },
  };
}

export function buildGifExport(
  project: PixelMotionProject,
  opts?: {
    filename?: string;
    animationId?: string;
    animationName?: string;
    scale?: number;
    fps?: number;
    transparent?: boolean;
    backgroundColor?: string;
    loop?: boolean;
  }
): RenderedExportArtifact {
  const clip = findClip(project, opts?.animationId, opts?.animationName);
  const scale = clamp(Math.round(opts?.scale ?? 2), 1, 8);
  const fps = clamp(Math.round(opts?.fps ?? clip?.fps ?? project.settings.fps), 1, 60);
  const delayMs = Math.max(20, Math.round(1000 / fps));
  const transparent = opts?.transparent ?? project.settings.transparentBackground;
  const loop = opts?.loop ?? (clip?.loop ?? true);
  const totalFrames = clamp(clip?.durationFrames ?? 12, 1, 120);

  const gif = GIFEncoder();
  let outW = project.settings.width * scale;
  let outH = project.settings.height * scale;

  for (let f = 0; f < totalFrames; f++) {
    const rgba = renderSceneFrameRgba(project, f, clip, {
      scale,
      transparent,
      backgroundColor: opts?.backgroundColor,
    });
    outW = rgba.width;
    outH = rgba.height;
    const clamped = new Uint8ClampedArray(rgba.data);
    const palette = quantize(clamped, 256, { format: 'rgba4444', oneBitAlpha: true });
    const index = applyPalette(clamped, palette, 'rgba4444');
    gif.writeFrame(index, outW, outH, {
      palette,
      delay: delayMs,
      repeat: loop ? 0 : -1,
      transparent,
      transparentIndex: 0,
    });
  }

  gif.finish();
  const slug = makeBaseSlug(project, opts?.filename);
  return {
    filename: `${slug}.gif`,
    contentType: 'image/gif',
    data: Buffer.from(gif.bytes()),
    isProjectJson: false,
    metadata: {
      format: 'gif',
      width: outW,
      height: outH,
      scale,
      fps,
      frameCount: totalFrames,
      animation: clip?.name || 'Default',
    },
  };
}

export async function buildSpritesheetZipExport(
  project: PixelMotionProject,
  opts?: {
    filename?: string;
    animationId?: string;
    animationName?: string;
    scale?: number;
    cols?: number;
    margin?: number;
    padding?: number;
    transparent?: boolean;
    backgroundColor?: string;
    includeProjectFile?: boolean;
  }
): Promise<RenderedExportArtifact> {
  const scale = clamp(Math.round(opts?.scale ?? 2), 1, 8);
  const margin = clamp(Math.round(opts?.margin ?? 0), 0, 32);
  const padding = clamp(Math.round(opts?.padding ?? 2), 0, 32);
  const transparent = opts?.transparent ?? project.settings.transparentBackground;

  const selectedClip = opts?.animationId || opts?.animationName ? findClip(project, opts.animationId, opts.animationName) : undefined;
  const clips = selectedClip ? [selectedClip] : project.animations.length > 0 ? project.animations : [];

  const frameEntries: Array<{ clipName: string; frameIndex: number; fps: number; rgba: RgbaBuffer }> = [];
  if (clips.length === 0) {
    frameEntries.push({
      clipName: 'Idle',
      frameIndex: 0,
      fps: project.settings.fps,
      rgba: renderSceneFrameRgba(project, 0, undefined, { scale, transparent, backgroundColor: opts?.backgroundColor }),
    });
  } else {
    for (const c of clips) {
      const count = clamp(c.durationFrames, 1, 120);
      for (let f = 0; f < count; f++) {
        frameEntries.push({
          clipName: c.name,
          frameIndex: f,
          fps: c.fps,
          rgba: renderSceneFrameRgba(project, f, c, { scale, transparent, backgroundColor: opts?.backgroundColor }),
        });
      }
    }
  }

  const frameW = frameEntries[0].rgba.width;
  const frameH = frameEntries[0].rgba.height;
  const total = frameEntries.length;
  let cols = clamp(Math.round(opts?.cols ?? 6), 1, total);
  let rows = Math.ceil(total / cols);
  while (margin * 2 + rows * frameH + Math.max(0, rows - 1) * padding > 8192 && cols < total) {
    cols = Math.min(total, cols + 1);
    rows = Math.ceil(total / cols);
  }
  const sheetW = margin * 2 + cols * frameW + Math.max(0, cols - 1) * padding;
  const sheetH = margin * 2 + rows * frameH + Math.max(0, rows - 1) * padding;
  if (sheetW > 8192 || sheetH > 8192) {
    throw new Error(`Spritesheet ${sheetW}x${sheetH} exceeds 8192x8192 export limit; reduce scale or export a single animation`);
  }

  const sheetBuf = createRgbaBuffer(sheetW, sheetH, transparent ? undefined : opts?.backgroundColor ?? project.settings.backgroundColor);
  const jsonFrames: Record<string, unknown> = {};
  const animRanges: Array<{ name: string; from: number; to: number; fps: number }> = [];

  let cursor = 0;
  for (const c of clips.length > 0 ? clips : [{ name: 'Idle', durationFrames: 1, fps: project.settings.fps }]) {
    const count = clamp(c.durationFrames, 1, 120);
    const from = cursor;
    for (let f = 0; f < count; f++) {
      const entry = frameEntries[cursor];
      if (!entry) break;
      const col = cursor % cols;
      const row = Math.floor(cursor / cols);
      const dx = margin + col * (frameW + padding);
      const dy = margin + row * (frameH + padding);

      for (let sy = 0; sy < frameH; sy++) {
        if (dy + sy >= sheetBuf.height || dx + frameW > sheetBuf.width) continue;
        const srcOff = sy * frameW * 4;
        const dstOff = ((dy + sy) * sheetBuf.width + dx) * 4;
        sheetBuf.data.set(entry.rgba.data.subarray(srcOff, srcOff + frameW * 4), dstOff);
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

  const pngBuffer = encodeRgbaToPngBuffer(sheetBuf);
  const slug = makeBaseSlug(project, opts?.filename);
  const metadataJson = JSON.stringify(
    {
      meta: {
        app: 'PixelMotion Studio',
        format: 'RGBA8888',
        size: { w: sheetW, h: sheetH },
        frameSize: { w: frameW, h: frameH },
        animations: animRanges,
      },
      frames: jsonFrames,
    },
    null,
    2
  );

  const zip = new JSZip();
  zip.file(`${slug}.png`, pngBuffer);
  zip.file(`${slug}.json`, metadataJson);
  if (opts?.includeProjectFile !== false) {
    zip.file(`${slug}.pixelmotion`, JSON.stringify(project, null, 2));
  }
  const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });

  return {
    filename: `${slug}_spritesheet.zip`,
    contentType: 'application/zip',
    data: zipBuffer,
    isProjectJson: false,
    metadata: {
      format: 'spritesheet-zip',
      sheetWidth: sheetW,
      sheetHeight: sheetH,
      frameWidth: frameW,
      frameHeight: frameH,
      frameCount: total,
      animations: animRanges,
      filesInZip: [
        `${slug}.png`,
        `${slug}.json`,
        ...(opts?.includeProjectFile !== false ? [`${slug}.pixelmotion`] : []),
      ],
    },
  };
}
