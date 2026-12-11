import test from 'node:test';
import assert from 'node:assert/strict';
import {
  drawBrushStamp,
  generateColorShades,
  normalizeHexColor,
  resolveDrawingTarget,
  worldToLocalPixel,
} from './drawing';
import { createKnightDemoProject } from './presets';

test('worldToLocalPixel maps coordinates accurately across rotation and flip', () => {
  const transform = { width: 16, height: 16, pivotX: 0.5, pivotY: 0.5 };

  // Identity centered at (64, 64)
  const idRes = worldToLocalPixel(60, 60, { x: 64, y: 64, rotation: 0, scaleX: 1, scaleY: 1 }, transform, 16, 16);
  assert.equal(idRes.lx, 4);
  assert.equal(idRes.ly, 4);
  assert.equal(idRes.inBounds, true);

  // Rotated 90 deg CW: canvas (68, 64) -> local (+4, 0) rotated -90 deg -> (0, -4) -> pixel (8, 4)
  const rotRes = worldToLocalPixel(68, 64, { x: 64, y: 64, rotation: 90, scaleX: 1, scaleY: 1 }, transform, 16, 16);
  assert.equal(rotRes.lx, 8);
  assert.equal(rotRes.ly, 4);
  assert.equal(rotRes.inBounds, true);

  // Horizontal flip: canvas (60, 64) -> local (-4, 0) flipped -> (+4, 0) -> pixel (12, 8)
  const flipRes = worldToLocalPixel(60, 64, { x: 64, y: 64, rotation: 0, scaleX: -1, scaleY: 1 }, transform, 16, 16);
  assert.equal(flipRes.lx, 12);
  assert.equal(flipRes.ly, 8);
  assert.equal(flipRes.inBounds, true);
});

test('drawBrushStamp with mirrorX paints symmetrical pixels for eyes', () => {
  const w = 16;
  const h = 16;
  const data = new Uint8ClampedArray(w * h * 4);
  drawBrushStamp(data, w, h, 4, 6, {
    size: 1,
    opacity: 1,
    color: '#ffffff',
    mirrorX: true,
  });

  const leftIdx = (6 * w + 4) * 4;
  const rightIdx = (6 * w + 11) * 4;
  assert.equal(data[leftIdx], 255);
  assert.equal(data[leftIdx + 3], 255);
  assert.equal(data[rightIdx], 255);
  assert.equal(data[rightIdx + 3], 255);
});

test('resolveDrawingTarget finds attached head sprite when head bone is selected', () => {
  const project = createKnightDemoProject();
  for (const obj of Object.values(project.objects)) {
    if (obj.kind === 'image' && !obj.imageDataUrl) {
      obj.imageDataUrl = 'data:image/png;base64,iVBORw0KGgo=';
    }
  }
  const headBone = Object.values(project.objects).find((o) => o.kind === 'bone' && o.name.toLowerCase().includes('head'));
  assert.ok(headBone, 'Knight demo should have a head bone');
  const target = resolveDrawingTarget(project, [headBone.id]);
  assert.ok(target);
  assert.equal(target.kind, 'image');
  assert.equal(target.id, 'img_head');
});

test('normalizeHexColor and generateColorShades produce valid 7-tone shade ramps', () => {
  assert.equal(normalizeHexColor('f0a'), '#ff00aa');
  assert.equal(normalizeHexColor('#38C9B0'), '#38c9b0');
  assert.equal(normalizeHexColor('not-a-color'), null);

  const shades = generateColorShades('#38c9b0');
  assert.equal(shades.length, 7);
  assert.equal(shades[3], '#38c9b0');
  assert.ok(shades.every((s) => /^#[0-9a-f]{6}$/.test(s)));
});
