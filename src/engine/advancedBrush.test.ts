import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAdvancedBrushToBuffer,
  buildAdvancedBrushPixels,
  detectHeadSelection,
  getHeadFeatureAnchor,
} from './advancedBrush';
import { createKnightDemoProject, createSceneObject, createBaseTransform } from './presets';

const PNG_1X1_STUB =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('detectHeadSelection enables only on head-shaped parts, circle shapes, or elliptical marquees', () => {
  const project = createKnightDemoProject();
  project.objects.img_head.imageDataUrl = PNG_1X1_STUB;
  project.objects.img_torso.imageDataUrl = PNG_1X1_STUB;
  project.objects.img_sword.imageDataUrl = PNG_1X1_STUB;

  // Non-head parts should be disabled
  const armRes = detectHeadSelection(project, ['bone_arm_fore'], null, null);
  assert.equal(armRes.isHead, false);

  const floorRes = detectHeadSelection(project, ['obj_floor'], null, null);
  assert.equal(floorRes.isHead, false);

  // Head bone and Knight Helm should be detected as head-shaped selection
  const headBoneRes = detectHeadSelection(project, ['bone_head'], null, null);
  assert.equal(headBoneRes.isHead, true);
  assert.equal(headBoneRes.targetId, 'img_head');

  const helmRes = detectHeadSelection(project, ['img_head'], null, null);
  assert.equal(helmRes.isHead, true);
  assert.equal(helmRes.targetId, 'img_head');

  // Circle shape should be detected as head-shaped
  project.objects.circle_head = createSceneObject('circle_head', 'Shape 1', 'shape', 'layer_chars', 5, {
    shapeType: 'circle',
    transform: createBaseTransform({ x: 64, y: 40, width: 24, height: 24 }),
  });
  const circleRes = detectHeadSelection(project, ['circle_head'], null, null);
  assert.equal(circleRes.isHead, true);

  // Elliptical marquee selection should unlock head tools
  const ellipseMarqueeRes = detectHeadSelection(
    project,
    ['img_torso'],
    { x: 50, y: 24, w: 28, h: 30 },
    'ellipse'
  );
  assert.equal(ellipseMarqueeRes.isHead, true);
});

test('getHeadFeatureAnchor orders Hair -> Eyes -> Mouth vertically inside a head region', () => {
  const region = { x: 0, y: 0, w: 24, h: 24 };
  const hair = getHeadFeatureAnchor('hair', region);
  const eyes = getHeadFeatureAnchor('eyes', region);
  const mouth = getHeadFeatureAnchor('mouth', region);

  assert.equal(hair.cx, 12);
  assert.equal(eyes.cx, 12);
  assert.equal(mouth.cx, 12);
  assert.ok(hair.cy < eyes.cy);
  assert.ok(eyes.cy < mouth.cy);
});

test('buildAdvancedBrushPixels and applyAdvancedBrushToBuffer paint Eyes, Mouth, and Hair deterministically and respect clipRect', () => {
  const width = 24;
  const height = 24;
  const buf = new Uint8ClampedArray(width * height * 4);

  const eyesPts = applyAdvancedBrushToBuffer(buf, width, height, {
    subTool: 'eyes',
    style: 'knight-glow',
    centerX: 12,
    centerY: 11,
    regionW: 24,
    regionH: 24,
    primaryColor: '#38c9b0',
    scale: 1,
  });
  assert.ok(eyesPts.length >= 10);

  // Verify symmetric pixels on left and right of centerX = 12
  const leftIdx = (11 * width + (12 - 3)) * 4;
  const rightIdx = (11 * width + (12 + 3)) * 4;
  assert.ok(buf[leftIdx + 3] > 0);
  assert.ok(buf[rightIdx + 3] > 0);

  const mouthPts = buildAdvancedBrushPixels({
    subTool: 'mouth',
    style: 'smile',
    centerX: 12,
    centerY: 16,
    regionW: 24,
    regionH: 24,
    primaryColor: '#e43b44',
  });
  assert.ok(mouthPts.length >= 4);

  const hairBuf = new Uint8ClampedArray(width * height * 4);
  const clip = { x: 6, y: 2, w: 12, h: 8 };
  applyAdvancedBrushToBuffer(hairBuf, width, height, {
    subTool: 'hair',
    style: 'spiky',
    centerX: 12,
    centerY: 5,
    regionW: 24,
    regionH: 24,
    primaryColor: '#feae34',
    clipRect: clip,
  });

  // Ensure nothing leaked outside clipRect
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = hairBuf[(y * width + x) * 4 + 3];
      if (x < clip.x || x >= clip.x + clip.w || y < clip.y || y >= clip.y + clip.h) {
        assert.equal(a, 0);
      }
    }
  }
});
