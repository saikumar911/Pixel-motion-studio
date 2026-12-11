import test from 'node:test';
import assert from 'node:assert/strict';
import {
  colorDistance,
  createDefaultShaderSettings,
  extractPaletteFromImageData,
  processPixelBuffer,
} from './pixelPipeline';

test('palette indexation maps every opaque pixel to a valid palette color', () => {
  const w = 4;
  const h = 4;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    src[i * 4] = (i * 17) % 255;
    src[i * 4 + 1] = (i * 31) % 255;
    src[i * 4 + 2] = (i * 53) % 255;
    src[i * 4 + 3] = 255;
  }

  const shader = {
    ...createDefaultShaderSettings(),
    enabled: true,
    indexationEnabled: true,
    ditheringEnabled: true,
    ditherAlgorithm: 'bayer4' as const,
    ditherAmount: 0.4,
  };
  const palette = ['#000000', '#ffffff', '#ff0000', '#00ff00'];
  const out = processPixelBuffer(src, w, h, shader, palette, 0);

  const allowed = new Set(['0,0,0', '255,255,255', '255,0,0', '0,255,0']);
  for (let i = 0; i < out.data.length; i += 4) {
    const key = `${out.data[i]},${out.data[i + 1]},${out.data[i + 2]}`;
    assert.ok(allowed.has(key), `unexpected unindexed color ${key}`);
  }
});

test('outer outline adds opaque border pixels around a centered pixel block', () => {
  const w = 5;
  const h = 5;
  const src = new Uint8ClampedArray(w * h * 4);
  // Center pixel at (2,2) opaque white
  const cIdx = (2 * w + 2) * 4;
  src[cIdx] = 255;
  src[cIdx + 1] = 255;
  src[cIdx + 2] = 255;
  src[cIdx + 3] = 255;

  const shader = {
    ...createDefaultShaderSettings(),
    enabled: true,
    outlineEnabled: true,
    outerOutline: true,
    outlineThickness: 1,
    outlineColor: '#ff0000',
  };

  const out = processPixelBuffer(src, w, h, shader, [], 0);
  const topNeighborIdx = (1 * w + 2) * 4;
  assert.equal(out.data[topNeighborIdx], 255);
  assert.equal(out.data[topNeighborIdx + 1], 0);
  assert.equal(out.data[topNeighborIdx + 2], 0);
  assert.equal(out.data[topNeighborIdx + 3], 255);
});

test('palette extraction and CIELAB distance behave deterministically', () => {
  const data = new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 255, 0, 255,
    0, 0, 255, 255,
    255, 255, 0, 255,
  ]);
  const pal = extractPaletteFromImageData(data, 4);
  assert.ok(pal.length >= 2 && pal.length <= 4);
  const dSame = colorDistance(120, 80, 40, 120, 80, 40, 'lab');
  const dDiff = colorDistance(120, 80, 40, 20, 200, 220, 'lab');
  assert.equal(dSame, 0);
  assert.ok(dDiff > 100);
});
