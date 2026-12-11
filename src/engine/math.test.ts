import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEasing,
  evaluateKeyframes,
  solveCCDIK,
  solveTwoBoneIK,
} from './math';

test('analytical two-bone IK reaches reachable target accurately', () => {
  const res = solveTwoBoneIK(0, 0, 10, 10, 12, 8, 1);
  const distToTarget = Math.hypot(res.effectorX - 12, res.effectorY - 8);
  assert.ok(distToTarget < 0.01, `expected effector near target, got delta ${distToTarget}`);
  const len1 = Math.hypot(res.elbowX, res.elbowY);
  const len2 = Math.hypot(res.effectorX - res.elbowX, res.effectorY - res.elbowY);
  assert.ok(Math.abs(len1 - 10) < 0.01);
  assert.ok(Math.abs(len2 - 10) < 0.01);
});

test('analytical two-bone IK clamps gracefully beyond max reach', () => {
  const res = solveTwoBoneIK(0, 0, 10, 10, 50, 0, -1);
  const dist = Math.hypot(res.effectorX, res.effectorY);
  assert.ok(dist <= 20.01 && dist >= 19.9, `expected clamped reach ~20, got ${dist}`);
});

test('CCD IK converges toward target for 3-bone chain', () => {
  const angles = solveCCDIK(
    [
      { x: 0, y: 0, length: 10, angleDeg: 0 },
      { x: 10, y: 0, length: 10, angleDeg: 0 },
      { x: 20, y: 0, length: 10, angleDeg: 0 },
    ],
    15,
    18,
    20
  );
  let x = 0;
  let y = 0;
  let acc = 0;
  for (const a of angles) {
    acc += (a * Math.PI) / 180;
    x += Math.cos(acc) * 10;
    y += Math.sin(acc) * 10;
  }
  const err = Math.hypot(x - 15, y - 18);
  assert.ok(err < 0.5, `expected CCD effector close to (15,18), got error ${err}`);
});

test('keyframe interpolation and easing curves behave deterministically', () => {
  const kfs = [
    { id: 'a', frame: 0, value: 0, easing: 'linear' as const },
    { id: 'b', frame: 10, value: 100, easing: 'step' as const },
    { id: 'c', frame: 20, value: 200, easing: 'linear' as const },
  ];
  assert.equal(evaluateKeyframes(kfs, 5, 0), 50);
  assert.equal(evaluateKeyframes(kfs, 15, 0), 100); // step holds 100 until frame 20
  assert.equal(evaluateKeyframes(kfs, 20, 0), 200);
  assert.ok(applyEasing(0.5, 'ease-in-out') === 0.5);
  assert.ok(applyEasing(0.25, 'ease-in') < 0.25);
  assert.ok(applyEasing(0.25, 'ease-out') > 0.25);
});
