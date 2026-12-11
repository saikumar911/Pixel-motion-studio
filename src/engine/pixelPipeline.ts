import type {
  ColorDistanceMetric,
  DepthDisplacementConfig,
  DitherAlgorithm,
  Light2DConfig,
  PixelShaderSettings,
} from '../types/studio';
import { clamp } from './math';

export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

const BAYER_2X2 = [
  [0, 2],
  [3, 1],
];

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

const BAYER_8X8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) || 0;
    const g = parseInt(clean[1] + clean[1], 16) || 0;
    const b = parseInt(clean[2] + clean[2], 16) || 0;
    return { r, g, b };
  }
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return { r, g, b };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  const s = max === 0 ? 0 : d / max;
  const v = max;

  if (d !== 0) {
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h, s, v };
}

export function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
  const hh = ((h % 1) + 1) % 1;
  const i = Math.floor(hh * 6);
  const f = hh * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  let r = 0;
  let g = 0;
  let b = 0;
  switch (i % 6) {
    case 0: r = v; g = t; b = p; break;
    case 1: r = q; g = v; b = p; break;
    case 2: r = p; g = v; b = t; break;
    case 3: r = p; g = q; b = v; break;
    case 4: r = t; g = p; b = v; break;
    case 5: r = v; g = p; b = q; break;
  }
  return {
    r: Math.round(r * 255),
    g: Math.round(g * 255),
    b: Math.round(b * 255),
  };
}

export function rgbToLab(r: number, g: number, b: number): { l: number; a: number; b: number } {
  let rn = r / 255;
  let gn = g / 255;
  let bn = b / 255;
  rn = rn > 0.04045 ? Math.pow((rn + 0.055) / 1.055, 2.4) : rn / 12.92;
  gn = gn > 0.04045 ? Math.pow((gn + 0.055) / 1.055, 2.4) : gn / 12.92;
  bn = bn > 0.04045 ? Math.pow((bn + 0.055) / 1.055, 2.4) : bn / 12.92;

  const x = (rn * 0.4124 + gn * 0.3576 + bn * 0.1805) / 0.95047;
  const y = (rn * 0.2126 + gn * 0.7152 + bn * 0.0722) / 1.0;
  const z = (rn * 0.0193 + gn * 0.1192 + bn * 0.9505) / 1.08883;

  const fx = x > 0.008856 ? Math.cbrt(x) : 7.787 * x + 16 / 116;
  const fy = y > 0.008856 ? Math.cbrt(y) : 7.787 * y + 16 / 116;
  const fz = z > 0.008856 ? Math.cbrt(z) : 7.787 * z + 16 / 116;

  return {
    l: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

export function colorDistance(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  metric: ColorDistanceMetric
): number {
  if (metric === 'rgb') {
    const dr = r1 - r2;
    const dg = g1 - g2;
    const db = b1 - b2;
    return dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;
  }
  if (metric === 'hsv') {
    const c1 = rgbToHsv(r1, g1, b1);
    const c2 = rgbToHsv(r2, g2, b2);
    let dh = Math.abs(c1.h - c2.h);
    if (dh > 0.5) dh = 1 - dh;
    const ds = c1.s - c2.s;
    const dv = c1.v - c2.v;
    return dh * dh * 2.0 + ds * ds * 0.8 + dv * dv * 1.2;
  }
  const l1 = rgbToLab(r1, g1, b1);
  const l2 = rgbToLab(r2, g2, b2);
  const dl = l1.l - l2.l;
  const da = l1.a - l2.a;
  const db = l1.b - l2.b;
  return dl * dl + da * da + db * db;
}

export function getDitherBias(x: number, y: number, algo: DitherAlgorithm, scale: number, density: number): number {
  if (algo === 'none') return 0;
  const sx = Math.floor(x / Math.max(1, scale));
  const sy = Math.floor(y / Math.max(1, scale));

  let norm = 0.5;
  switch (algo) {
    case 'bayer2':
      norm = (BAYER_2X2[sy & 1][sx & 1] + 0.5) / 4;
      break;
    case 'bayer4':
      norm = (BAYER_4X4[sy & 3][sx & 3] + 0.5) / 16;
      break;
    case 'bayer8':
      norm = (BAYER_8X8[sy & 7][sx & 7] + 0.5) / 64;
      break;
    case 'ordered':
      norm = (((sx * 3 + sy * 5) % 8) + 0.5) / 8;
      break;
    case 'dot':
      norm = ((sx & 1) === 0 && (sy & 1) === 0) ? 0.82 : ((sx + sy) & 1) === 0 ? 0.45 : 0.18;
      break;
    case 'hline':
      norm = (sy & 1) === 0 ? 0.78 : 0.22;
      break;
    case 'vline':
      norm = (sx & 1) === 0 ? 0.78 : 0.22;
      break;
    case 'simple':
      norm = ((sx + sy) & 1) === 0 ? 0.72 : 0.28;
      break;
  }

  return (norm - 0.5) * density;
}

export function extractPaletteFromImageData(
  data: Uint8ClampedArray,
  maxColors: number
): string[] {
  const samples: Array<[number, number, number]> = [];
  const step = Math.max(1, Math.floor(data.length / (4 * 2500)));
  for (let i = 0; i < data.length; i += 4 * step) {
    if (data[i + 3] < 24) continue;
    samples.push([data[i], data[i + 1], data[i + 2]]);
  }
  if (samples.length === 0) return ['#000000', '#ffffff'];

  // Median-cut quantization
  const target = clamp(Math.round(maxColors), 2, 64);
  let buckets: Array<Array<[number, number, number]>> = [samples];

  while (buckets.length < target) {
    let splitIdx = -1;
    let maxRange = -1;
    let splitChannel = 0;

    for (let b = 0; b < buckets.length; b++) {
      const bucket = buckets[b];
      if (bucket.length < 2) continue;
      let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
      for (const p of bucket) {
        if (p[0] < minR) minR = p[0];
        if (p[0] > maxR) maxR = p[0];
        if (p[1] < minG) minG = p[1];
        if (p[1] > maxG) maxG = p[1];
        if (p[2] < minB) minB = p[2];
        if (p[2] > maxB) maxB = p[2];
      }
      const rRange = maxR - minR;
      const gRange = maxG - minG;
      const bRange = maxB - minB;
      const range = Math.max(rRange, gRange, bRange);
      if (range > maxRange) {
        maxRange = range;
        splitIdx = b;
        splitChannel = range === rRange ? 0 : range === gRange ? 1 : 2;
      }
    }

    if (splitIdx === -1 || maxRange === 0) break;
    const chosen = buckets.splice(splitIdx, 1)[0];
    chosen.sort((a, b) => a[splitChannel] - b[splitChannel]);
    const mid = Math.floor(chosen.length / 2);
    buckets.push(chosen.slice(0, mid), chosen.slice(mid));
  }

  const colors = buckets.map((bucket) => {
    let sr = 0, sg = 0, sb = 0;
    for (const p of bucket) {
      sr += p[0];
      sg += p[1];
      sb += p[2];
    }
    const n = bucket.length || 1;
    return rgbToHex(sr / n, sg / n, sb / n);
  });

  // Deduplicate
  return Array.from(new Set(colors));
}

export function createDefaultShaderSettings(): PixelShaderSettings {
  return {
    enabled: false,
    pixelationEnabled: false,
    pixelSize: 1,
    targetWidth: 0,
    targetHeight: 0,
    preserveAspectRatio: true,
    colorAdjustEnabled: false,
    hue: 0,
    brightness: 0,
    contrast: 0,
    saturation: 0,
    gamma: 1,
    temperature: 0,
    tintColor: '#8b79ff',
    tintAmount: 0,
    indexationEnabled: false,
    paletteId: 'endesga-32',
    customPalette: ['#141414', '#4b3d44', '#79444a', '#ba756a', '#e9b5a3', '#e3e6ff', '#8b79ff', '#38c9b0'],
    distanceMetric: 'rgb',
    matchIndexationEnabled: false,
    sourcePalette: [],
    targetPalette: [],
    ditheringEnabled: false,
    ditherAlgorithm: 'bayer4',
    ditherAmount: 0.45,
    ditherScale: 1,
    ditherDensity: 1,
    ditherThreshold: 0.5,
    outlineEnabled: false,
    outerOutline: true,
    innerOutline: false,
    outlineThickness: 1,
    outlineColor: '#111116',
    colorBoundaryLines: false,
    canvasBorder: false,
    denoise: 0,
    pixelPolish: false,
    tiledMode: false,
    waterDistortion: 0,
    shockwaveDistortion: 0,
    colorCyclingSpeed: 0,
    opacityMultiplier: 1,
  };
}

/**
 * Pure deterministic pixel-art processing pipeline operating on raw RGBA ImageData-like buffers.
 * Runs identically in browser, Web Worker, OffscreenCanvas, and Node.js unit tests.
 */
export function processPixelBuffer(
  srcData: Uint8ClampedArray,
  srcWidth: number,
  srcHeight: number,
  shader: PixelShaderSettings,
  paletteColors: string[],
  timeSec = 0,
  depthConfig?: DepthDisplacementConfig,
  depthData?: Uint8ClampedArray
): { data: Uint8ClampedArray; width: number; height: number } {
  if (!shader.enabled && !depthConfig?.enabled) {
    return {
      data: new Uint8ClampedArray(srcData),
      width: srcWidth,
      height: srcHeight,
    };
  }

  // 1. Determine working resolution (pixelation / nearest-neighbor downscale)
  let workW = srcWidth;
  let workH = srcHeight;
  if (shader.enabled && shader.pixelationEnabled) {
    if (shader.targetWidth > 0 && shader.targetHeight > 0) {
      workW = clamp(Math.round(shader.targetWidth), 4, srcWidth * 2);
      workH = clamp(Math.round(shader.targetHeight), 4, srcHeight * 2);
    } else if (shader.pixelSize > 1) {
      workW = Math.max(4, Math.round(srcWidth / shader.pixelSize));
      workH = Math.max(4, Math.round(srcHeight / shader.pixelSize));
    }
  }

  let buf = new Uint8ClampedArray(workW * workH * 4);

  // Resample with nearest-neighbor & optional water/shockwave/depth/tiled distortion
  const waterAmp = shader.enabled ? shader.waterDistortion * 4 : 0;
  const shockAmp = shader.enabled ? shader.shockwaveDistortion * 8 : 0;
  const depthStrength = depthConfig?.enabled ? depthConfig.strength : 0;

  for (let y = 0; y < workH; y++) {
    for (let x = 0; x < workW; x++) {
      let u = (x + 0.5) / workW;
      let v = (y + 0.5) / workH;

      if (waterAmp > 0) {
        u += Math.sin(v * Math.PI * 6 + timeSec * 4) * (waterAmp / Math.max(16, workW));
        v += Math.cos(u * Math.PI * 5 + timeSec * 3.2) * (waterAmp * 0.6 / Math.max(16, workH));
      }

      if (shockAmp > 0) {
        const dx = u - 0.5;
        const dy = v - 0.5;
        const dist = Math.hypot(dx, dy);
        const wave = Math.sin(dist * 24 - timeSec * 6) * Math.exp(-dist * 3);
        const factor = (wave * shockAmp) / Math.max(16, workW);
        u += dx * factor;
        v += dy * factor;
      }

      if (shader.enabled && shader.tiledMode) {
        u = ((u % 1) + 1) % 1;
        v = ((v % 1) + 1) % 1;
      }

      let sx = Math.floor(u * srcWidth);
      let sy = Math.floor(v * srcHeight);

      if (depthStrength !== 0) {
        const clampedSx = clamp(sx, 0, srcWidth - 1);
        const clampedSy = clamp(sy, 0, srcHeight - 1);
        const idx = (clampedSy * srcWidth + clampedSx) * 4;
        let depthVal = 0.5;
        if (depthData && idx + 2 < depthData.length) {
          depthVal = (depthData[idx] * 0.299 + depthData[idx + 1] * 0.587 + depthData[idx + 2] * 0.114) / 255;
        } else {
          // Auto depth estimate from luminance & vertical gradient
          const lum = (srcData[idx] * 0.299 + srcData[idx + 1] * 0.587 + srcData[idx + 2] * 0.114) / 255;
          depthVal = lum * 0.7 + (1 - v) * 0.3;
        }
        const disp = (depthVal - 0.5) * depthStrength;
        sx = Math.round(sx + disp * (depthConfig?.offsetX ?? 0.6));
        sy = Math.round(sy + disp * (depthConfig?.offsetY ?? -0.4));
      }

      const outIdx = (y * workW + x) * 4;
      if (sx < 0 || sx >= srcWidth || sy < 0 || sy >= srcHeight) {
        buf[outIdx] = 0;
        buf[outIdx + 1] = 0;
        buf[outIdx + 2] = 0;
        buf[outIdx + 3] = 0;
        continue;
      }

      const inIdx = (sy * srcWidth + sx) * 4;
      buf[outIdx] = srcData[inIdx];
      buf[outIdx + 1] = srcData[inIdx + 1];
      buf[outIdx + 2] = srcData[inIdx + 2];
      buf[outIdx + 3] = srcData[inIdx + 3];
    }
  }

  // 2. Denoise (3x3 median-like smoothing before quantization)
  if (shader.enabled && shader.denoise > 0) {
    const denoiseStrength = clamp(shader.denoise, 0, 1);
    const copy = new Uint8ClampedArray(buf);
    for (let y = 1; y < workH - 1; y++) {
      for (let x = 1; x < workW - 1; x++) {
        const idx = (y * workW + x) * 4;
        if (copy[idx + 3] === 0) continue;
        let sr = 0, sg = 0, sb = 0, cnt = 0;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const nIdx = ((y + oy) * workW + (x + ox)) * 4;
            if (copy[nIdx + 3] > 20) {
              sr += copy[nIdx];
              sg += copy[nIdx + 1];
              sb += copy[nIdx + 2];
              cnt++;
            }
          }
        }
        if (cnt > 0) {
          buf[idx] = Math.round(copy[idx] * (1 - denoiseStrength) + (sr / cnt) * denoiseStrength);
          buf[idx + 1] = Math.round(copy[idx + 1] * (1 - denoiseStrength) + (sg / cnt) * denoiseStrength);
          buf[idx + 2] = Math.round(copy[idx + 2] * (1 - denoiseStrength) + (sb / cnt) * denoiseStrength);
        }
      }
    }
  }

  // 3. Color Adjustment
  if (shader.enabled && shader.colorAdjustEnabled) {
    const contrastFactor = Math.pow((100 + shader.contrast) / 100, 2);
    const brightOffset = (shader.brightness / 100) * 255;
    const satMult = 1 + shader.saturation / 100;
    const hueShift = shader.hue / 360;
    const invGamma = 1 / clamp(shader.gamma, 0.2, 3.0);
    const temp = shader.temperature * 0.6;
    const tintRgb = hexToRgb(shader.tintColor);
    const tintAmt = clamp(shader.tintAmount, 0, 1);

    for (let i = 0; i < buf.length; i += 4) {
      if (buf[i + 3] === 0) continue;
      let r = buf[i];
      let g = buf[i + 1];
      let b = buf[i + 2];

      // Brightness & Contrast
      r = (r - 128) * contrastFactor + 128 + brightOffset;
      g = (g - 128) * contrastFactor + 128 + brightOffset;
      b = (b - 128) * contrastFactor + 128 + brightOffset;

      // Temperature
      r += temp;
      b -= temp;

      // Gamma
      r = 255 * Math.pow(clamp(r / 255, 0, 1), invGamma);
      g = 255 * Math.pow(clamp(g / 255, 0, 1), invGamma);
      b = 255 * Math.pow(clamp(b / 255, 0, 1), invGamma);

      // Hue / Saturation
      if (hueShift !== 0 || satMult !== 1) {
        const hsv = rgbToHsv(clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255));
        hsv.h = (((hsv.h + hueShift) % 1) + 1) % 1;
        hsv.s = clamp(hsv.s * satMult, 0, 1);
        const out = hsvToRgb(hsv.h, hsv.s, hsv.v);
        r = out.r;
        g = out.g;
        b = out.b;
      }

      // Tint modulation
      if (tintAmt > 0) {
        r = r * (1 - tintAmt) + tintRgb.r * tintAmt;
        g = g * (1 - tintAmt) + tintRgb.g * tintAmt;
        b = b * (1 - tintAmt) + tintRgb.b * tintAmt;
      }

      buf[i] = clamp(Math.round(r), 0, 255);
      buf[i + 1] = clamp(Math.round(g), 0, 255);
      buf[i + 2] = clamp(Math.round(b), 0, 255);
    }
  }

  // 4. Dithering + Palette Indexation + Match Indexation + Color Cycling
  const parsedPalette = paletteColors.length > 0 ? paletteColors.map(hexToRgb) : [];
  const matchSrc = shader.sourcePalette.map(hexToRgb);
  const matchDst = shader.targetPalette.map(hexToRgb);
  const cycleShift = shader.enabled && shader.colorCyclingSpeed > 0
    ? Math.floor(timeSec * shader.colorCyclingSpeed)
    : 0;

  if (shader.enabled && (shader.ditheringEnabled || shader.indexationEnabled || shader.matchIndexationEnabled)) {
    const useDither = shader.ditheringEnabled && shader.ditherAlgorithm !== 'none';
    const ditherSpread = shader.ditherAmount * 96;
    const ditherThresholdBias = (shader.ditherThreshold - 0.5) * 64;

    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        const idx = (y * workW + x) * 4;
        if (buf[idx + 3] === 0) continue;

        let r = buf[idx];
        let g = buf[idx + 1];
        let b = buf[idx + 2];

        // Alpha threshold crispness
        if (buf[idx + 3] < 128 && shader.indexationEnabled) {
          buf[idx + 3] = 0;
          continue;
        }

        if (useDither) {
          const bias = getDitherBias(x, y, shader.ditherAlgorithm, shader.ditherScale, shader.ditherDensity);
          const offset = bias * ditherSpread + ditherThresholdBias;
          r = clamp(r + offset, 0, 255);
          g = clamp(g + offset, 0, 255);
          b = clamp(b + offset, 0, 255);
        }

        if (shader.matchIndexationEnabled && matchSrc.length > 0 && matchDst.length === matchSrc.length) {
          let bestIdx = 0;
          let bestDist = Infinity;
          for (let p = 0; p < matchSrc.length; p++) {
            const d = colorDistance(r, g, b, matchSrc[p].r, matchSrc[p].g, matchSrc[p].b, shader.distanceMetric);
            if (d < bestDist) {
              bestDist = d;
              bestIdx = p;
            }
          }
          const mappedIdx = (bestIdx + cycleShift) % matchDst.length;
          r = matchDst[mappedIdx].r;
          g = matchDst[mappedIdx].g;
          b = matchDst[mappedIdx].b;
        } else if (shader.indexationEnabled && parsedPalette.length > 0) {
          let bestIdx = 0;
          let bestDist = Infinity;
          for (let p = 0; p < parsedPalette.length; p++) {
            const d = colorDistance(r, g, b, parsedPalette[p].r, parsedPalette[p].g, parsedPalette[p].b, shader.distanceMetric);
            if (d < bestDist) {
              bestDist = d;
              bestIdx = p;
            }
          }
          const mappedIdx = (bestIdx + cycleShift) % parsedPalette.length;
          r = parsedPalette[mappedIdx].r;
          g = parsedPalette[mappedIdx].g;
          b = parsedPalette[mappedIdx].b;
        } else if (useDither) {
          // Quantize to crisp 6-bit per channel steps when dithering without palette
          r = Math.round(r / 32) * 32;
          g = Math.round(g / 32) * 32;
          b = Math.round(b / 32) * 32;
        }

        buf[idx] = clamp(Math.round(r), 0, 255);
        buf[idx + 1] = clamp(Math.round(g), 0, 255);
        buf[idx + 2] = clamp(Math.round(b), 0, 255);
      }
    }
  }

  // 5. Pixel-Art Polishing (remove isolated single-pixel orphan noise along silhouettes)
  if (shader.enabled && shader.pixelPolish && workW > 2 && workH > 2) {
    const copy = new Uint8ClampedArray(buf);
    for (let y = 1; y < workH - 1; y++) {
      for (let x = 1; x < workW - 1; x++) {
        const idx = (y * workW + x) * 4;
        if (copy[idx + 3] === 0) continue;
        const n = copy[((y - 1) * workW + x) * 4 + 3] > 20;
        const s = copy[((y + 1) * workW + x) * 4 + 3] > 20;
        const w = copy[(y * workW + x - 1) * 4 + 3] > 20;
        const e = copy[(y * workW + x + 1) * 4 + 3] > 20;
        if (!n && !s && !w && !e) {
          buf[idx + 3] = 0;
        }
      }
    }
  }

  // 6. Outlines & Color-Boundary Lines & Canvas Border
  if (shader.enabled && shader.outlineEnabled) {
    const outRgb = hexToRgb(shader.outlineColor);
    const thick = clamp(Math.round(shader.outlineThickness), 1, 4);
    const snap = new Uint8ClampedArray(buf);

    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        const idx = (y * workW + x) * 4;
        const alpha = snap[idx + 3];

        if (shader.canvasBorder && (x < thick || y < thick || x >= workW - thick || y >= workH - thick)) {
          if (alpha > 20) {
            buf[idx] = outRgb.r;
            buf[idx + 1] = outRgb.g;
            buf[idx + 2] = outRgb.b;
            buf[idx + 3] = 255;
            continue;
          }
        }

        // Outer outline: transparent pixel adjacent to opaque pixel
        if (shader.outerOutline && alpha <= 20) {
          let touchOpaque = false;
          for (let oy = -thick; oy <= thick && !touchOpaque; oy++) {
            for (let ox = -thick; ox <= thick; ox++) {
              if (ox === 0 && oy === 0) continue;
              if (Math.abs(ox) + Math.abs(oy) > thick + (thick > 1 ? 1 : 0)) continue;
              const nx = x + ox;
              const ny = y + oy;
              if (nx >= 0 && nx < workW && ny >= 0 && ny < workH) {
                if (snap[(ny * workW + nx) * 4 + 3] > 20) {
                  touchOpaque = true;
                  break;
                }
              }
            }
          }
          if (touchOpaque) {
            buf[idx] = outRgb.r;
            buf[idx + 1] = outRgb.g;
            buf[idx + 2] = outRgb.b;
            buf[idx + 3] = 255;
            continue;
          }
        }

        // Inner outline: opaque pixel adjacent to transparent pixel or boundary
        if (shader.innerOutline && alpha > 20) {
          let touchEmpty = false;
          for (let oy = -1; oy <= 1 && !touchEmpty; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              if (Math.abs(ox) + Math.abs(oy) !== 1) continue;
              const nx = x + ox;
              const ny = y + oy;
              if (nx < 0 || nx >= workW || ny < 0 || ny >= workH || snap[(ny * workW + nx) * 4 + 3] <= 20) {
                touchEmpty = true;
                break;
              }
            }
          }
          if (touchEmpty) {
            buf[idx] = outRgb.r;
            buf[idx + 1] = outRgb.g;
            buf[idx + 2] = outRgb.b;
            continue;
          }
        }

        // Color-boundary lines: internal edge where neighbor color differs strongly
        if (shader.colorBoundaryLines && alpha > 20 && x + 1 < workW && y + 1 < workH) {
          const rightIdx = (y * workW + (x + 1)) * 4;
          const downIdx = ((y + 1) * workW + x) * 4;
          const diffR =
            snap[rightIdx + 3] > 20 &&
            Math.abs(snap[idx] - snap[rightIdx]) +
              Math.abs(snap[idx + 1] - snap[rightIdx + 1]) +
              Math.abs(snap[idx + 2] - snap[rightIdx + 2]) > 95;
          const diffD =
            snap[downIdx + 3] > 20 &&
            Math.abs(snap[idx] - snap[downIdx]) +
              Math.abs(snap[idx + 1] - snap[downIdx + 1]) +
              Math.abs(snap[idx + 2] - snap[downIdx + 2]) > 95;
          if (diffR || diffD) {
            buf[idx] = outRgb.r;
            buf[idx + 1] = outRgb.g;
            buf[idx + 2] = outRgb.b;
          }
        }
      }
    }
  }

  // 7. Opacity multiplier
  if (shader.enabled && shader.opacityMultiplier < 1) {
    const mult = clamp(shader.opacityMultiplier, 0, 1);
    for (let i = 3; i < buf.length; i += 4) {
      buf[i] = Math.round(buf[i] * mult);
    }
  }

  // 8. Rescale back to source width/height with crisp nearest-neighbor if pixelation shrank it
  if (workW !== srcWidth || workH !== srcHeight) {
    const finalBuf = new Uint8ClampedArray(srcWidth * srcHeight * 4);
    for (let y = 0; y < srcHeight; y++) {
      const sy = Math.min(workH - 1, Math.floor((y / srcHeight) * workH));
      for (let x = 0; x < srcWidth; x++) {
        const sx = Math.min(workW - 1, Math.floor((x / srcWidth) * workW));
        const inIdx = (sy * workW + sx) * 4;
        const outIdx = (y * srcWidth + x) * 4;
        finalBuf[outIdx] = buf[inIdx];
        finalBuf[outIdx + 1] = buf[inIdx + 1];
        finalBuf[outIdx + 2] = buf[inIdx + 2];
        finalBuf[outIdx + 3] = buf[inIdx + 3];
      }
    }
    return { data: finalBuf, width: srcWidth, height: srcHeight };
  }

  return { data: buf, width: workW, height: workH };
}

/**
 * Apply 2D Lighting with optional normal map to an RGBA buffer
 */
export function apply2DLightingToBuffer(
  buf: Uint8ClampedArray,
  width: number,
  height: number,
  objX: number,
  objY: number,
  lights: Array<{ x: number; y: number; config: Light2DConfig }>,
  ambientHex: string,
  ambientIntensity: number,
  normalMapData?: Uint8ClampedArray
): Uint8ClampedArray {
  if (lights.length === 0) return buf;
  const out = new Uint8ClampedArray(buf);
  const amb = hexToRgb(ambientHex);
  const ambR = (amb.r / 255) * ambientIntensity;
  const ambG = (amb.g / 255) * ambientIntensity;
  const ambB = (amb.b / 255) * ambientIntensity;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if (out[idx + 3] === 0) continue;

      let nx = 0;
      let ny = 0;
      let nz = 1;
      if (normalMapData && idx + 2 < normalMapData.length && normalMapData[idx + 3] > 20) {
        nx = (normalMapData[idx] / 255) * 2 - 1;
        ny = -((normalMapData[idx + 1] / 255) * 2 - 1);
        nz = (normalMapData[idx + 2] / 255) * 2 - 1;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
      }

      const wx = objX - width / 2 + x;
      const wy = objY - height / 2 + y;

      let lr = ambR;
      let lg = ambG;
      let lb = ambB;

      for (const light of lights) {
        const lc = hexToRgb(light.config.color);
        if (light.config.lightType === 'directional') {
          const lx = light.x - objX;
          const ly = light.y - objY;
          const lz = light.config.height;
          const lLen = Math.hypot(lx, ly, lz) || 1;
          const dot = Math.max(0, (nx * lx + ny * ly + nz * lz) / lLen);
          const contrib = dot * light.config.intensity;
          lr += (lc.r / 255) * contrib;
          lg += (lc.g / 255) * contrib;
          lb += (lc.b / 255) * contrib;
        } else {
          const dx = light.x - wx;
          const dy = light.y - wy;
          const dz = light.config.height;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < light.config.range) {
            const atten = Math.pow(1 - dist / light.config.range, Math.max(0.2, light.config.attenuation));
            const invD = 1 / (dist || 1);
            const dot = Math.max(0.15, (nx * dx + ny * dy + nz * dz) * invD);
            const contrib = atten * dot * light.config.intensity;
            lr += (lc.r / 255) * contrib;
            lg += (lc.g / 255) * contrib;
            lb += (lc.b / 255) * contrib;
          }
        }
      }

      out[idx] = clamp(Math.round(out[idx] * lr), 0, 255);
      out[idx + 1] = clamp(Math.round(out[idx + 1] * lg), 0, 255);
      out[idx + 2] = clamp(Math.round(out[idx + 2] * lb), 0, 255);
    }
  }

  return out;
}
