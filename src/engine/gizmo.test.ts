import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeConstrainedMove,
  computeConstrainedScale,
  computeScaleFromDelta,
  getGizmoMode,
  hitTestGizmoHandle,
  shouldShowTransformGizmo,
} from './gizmo';
import { createSceneObject } from './presets';

test('shouldShowTransformGizmo shows XY arrows for move/scale/rotate/select and all tools on text objects', () => {
  const sprite = createSceneObject('s1', 'Knight Helm', 'image', null, 1);
  const label = createSceneObject('t1', 'Zone Label', 'text', null, 2);

  assert.equal(shouldShowTransformGizmo('move', sprite), true);
  assert.equal(shouldShowTransformGizmo('scale', sprite), true);
  assert.equal(shouldShowTransformGizmo('rotate', sprite), true);
  assert.equal(shouldShowTransformGizmo('transform', sprite), true);
  assert.equal(shouldShowTransformGizmo('select', sprite), true);
  assert.equal(shouldShowTransformGizmo('pencil', sprite), false);

  // Text objects show XY arrows for ALL tools
  assert.equal(shouldShowTransformGizmo('text', label), true);
  assert.equal(shouldShowTransformGizmo('move', label), true);
  assert.equal(shouldShowTransformGizmo('scale', label), true);
  assert.equal(shouldShowTransformGizmo('rotate', label), true);
  assert.equal(shouldShowTransformGizmo('pencil', label), true);
});

test('hitTestGizmoHandle distinguishes Move XY arrows vs Scale X-only / Y-only / XY handles', () => {
  const moveLayout = {
    px: 200,
    py: 150,
    arrowLen: 54,
    bx: 170,
    by: 130,
    bw: 60,
    bh: 40,
    mode: 'transform' as const,
    showScaleHandles: true,
    showRotateHandle: true,
    rotateHandleX: 200,
    rotateHandleY: 102,
  };

  assert.equal(hitTestGizmoHandle(200, 150, moveLayout), 'move-xy');
  assert.equal(hitTestGizmoHandle(240, 150, moveLayout), 'move-x');
  assert.equal(hitTestGizmoHandle(200, 190, moveLayout), 'move-y');
  assert.equal(hitTestGizmoHandle(200, 102, moveLayout), 'rotate');
  assert.equal(hitTestGizmoHandle(230, 170, moveLayout), 'scale-corner');
  assert.equal(hitTestGizmoHandle(400, 400, moveLayout), null);

  const sprite = createSceneObject('s2', 'Body', 'shape', null, 1);
  assert.equal(getGizmoMode('scale', sprite), 'scale');

  const scaleLayout = {
    px: 200,
    py: 150,
    arrowLen: 68,
    bx: 170,
    by: 130,
    bw: 60,
    bh: 40,
    mode: 'scale' as const,
    showScaleHandles: false,
    showRotateHandle: false,
    rotateHandleX: 200,
    rotateHandleY: 150,
  };

  assert.equal(hitTestGizmoHandle(200, 150, scaleLayout), 'scale-xy');
  assert.equal(hitTestGizmoHandle(268, 150, scaleLayout), 'scale-x');
  assert.equal(hitTestGizmoHandle(200, 218, scaleLayout), 'scale-y');
  // Corners are omitted in pure X/Y scale mode
  assert.equal(hitTestGizmoHandle(230, 170, scaleLayout), null);
});

test('computeConstrainedMove and computeConstrainedScale constrain axes accurately', () => {
  const xOnlyMove = computeConstrainedMove(50, 80, 12.4, 30, 'x', 1);
  assert.equal(xOnlyMove.x, 62);
  assert.equal(xOnlyMove.y, 80);

  const yOnlyMove = computeConstrainedMove(50, 80, 25, -10.2, 'y', 1);
  assert.equal(yOnlyMove.x, 50);
  assert.equal(yOnlyMove.y, 70);

  const xOnlyScale = computeConstrainedScale(1, 1, 16, 40, 32, 32, 'x');
  assert.equal(xOnlyScale.scaleX, 2);
  assert.equal(xOnlyScale.scaleY, 1);

  const yOnlyScale = computeConstrainedScale(1, 1, 40, 16, 32, 32, 'y');
  assert.equal(yOnlyScale.scaleX, 1);
  assert.equal(yOnlyScale.scaleY, 2);

  const uniformScale = computeScaleFromDelta(1, 1, 16, 0, 32, 32, true);
  assert.equal(uniformScale.scaleX, 2);
  assert.equal(uniformScale.scaleY, 2);
});
