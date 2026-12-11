import type {
  AnimatableProperty,
  AnimationClip,
  EasingType,
  Keyframe,
  MeshDeformConfig,
  SceneObject,
  Transform2D,
} from '../types/studio';

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function snapValue(val: number, step: number, enabled: boolean): number {
  if (!enabled || step <= 0) return val;
  return Math.round(val / step) * step;
}

export function evaluateCubicBezier(t: number, p1x: number, p1y: number, p2x: number, p2y: number): number {
  const cx = 3 * p1x;
  const bx = 3 * (p2x - p1x) - cx;
  const ax = 1 - cx - bx;

  const cy = 3 * p1y;
  const by = 3 * (p2y - p1y) - cy;
  const ay = 1 - cy - by;

  // Solve x(u) = t using Newton-Raphson
  let u = t;
  for (let i = 0; i < 6; i++) {
    const x = ((ax * u + bx) * u + cx) * u - t;
    if (Math.abs(x) < 1e-4) break;
    const dx = (3 * ax * u + 2 * bx) * u + cx;
    if (Math.abs(dx) < 1e-6) break;
    u -= x / dx;
  }
  u = clamp(u, 0, 1);
  return ((ay * u + by) * u + cy) * u;
}

export function applyEasing(t: number, easing: EasingType, bezier?: [number, number, number, number]): number {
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
    case 'cubic-bezier':
      if (bezier) return evaluateCubicBezier(u, bezier[0], bezier[1], bezier[2], bezier[3]);
      return u;
    case 'linear':
    default:
      return u;
  }
}

export function evaluateKeyframes(keyframes: Keyframe[], frame: number, fallback: number): number {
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
      const easedT = applyEasing(rawT, k1.easing, k1.bezier);
      return lerp(k1.value, k2.value, easedT);
    }
  }
  return fallback;
}

export function getEvaluatedObjectState(
  obj: SceneObject,
  clip: AnimationClip | undefined,
  frame: number,
  poseMode: 'pose' | 'rest'
): { transform: Transform2D; opacity: number; visible: boolean; pixelSize: number; ditherAmount: number; colorCyclingSpeed: number } {
  const baseTransform = poseMode === 'rest' ? obj.restTransform : obj.transform;
  const result = {
    transform: { ...baseTransform },
    opacity: obj.opacity,
    visible: obj.visible,
    pixelSize: obj.shader.pixelSize,
    ditherAmount: obj.shader.ditherAmount,
    colorCyclingSpeed: obj.shader.colorCyclingSpeed,
  };

  if (poseMode === 'rest' || !clip) return result;

  const tracks = clip.tracks.filter((t) => t.objectId === obj.id);
  for (const track of tracks) {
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

export function getPropertyValue(obj: SceneObject, prop: AnimatableProperty): number {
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

export interface WorldBoneTransform {
  id: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  worldRotationDeg: number;
  length: number;
}

export function computeWorldTransform(
  objId: string,
  objects: Record<string, SceneObject>,
  clip: AnimationClip | undefined,
  frame: number,
  poseMode: 'pose' | 'rest'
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

  for (let i = 0; i < chain.length; i++) {
    const node = chain[i];
    const evalState = getEvaluatedObjectState(node, clip, frame, poseMode);
    let t = evalState.transform;

    // Copy-transform relationship
    if (node.copyTransformFromId && objects[node.copyTransformFromId]) {
      const targetState = getEvaluatedObjectState(objects[node.copyTransformFromId], clip, frame, poseMode);
      t = { ...t, rotation: targetState.transform.rotation, scaleX: targetState.transform.scaleX, scaleY: targetState.transform.scaleY };
    }

    const rad = (wRot * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    // If parent is a bone, child bone/attachment starts from parent's tip or local offset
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

export function getBoneWorldSegment(
  obj: SceneObject,
  objects: Record<string, SceneObject>,
  clip: AnimationClip | undefined,
  frame: number,
  poseMode: 'pose' | 'rest'
): WorldBoneTransform | null {
  if (obj.kind !== 'bone' || !obj.bone) return null;
  const world = computeWorldTransform(obj.id, objects, clip, frame, poseMode);
  const length = poseMode === 'rest' ? obj.bone.restLength : obj.bone.length;
  const rad = (world.rotation * Math.PI) / 180;
  return {
    id: obj.id,
    startX: world.x,
    startY: world.y,
    endX: world.x + Math.cos(rad) * length,
    endY: world.y + Math.sin(rad) * length,
    worldRotationDeg: world.rotation,
    length,
  };
}

/**
 * Analytical Two-Bone Inverse Kinematics Solver (Law of Cosines)
 * Given root position (rx, ry), lengths L1 and L2, target (tx, ty), and bendDirection (1 | -1),
 * returns exact world angles (in degrees) for bone 1 and bone 2 (local angle relative to bone 1).
 */
export function solveTwoBoneIK(
  rootX: number,
  rootY: number,
  length1: number,
  length2: number,
  targetX: number,
  targetY: number,
  bendDirection: 1 | -1 = 1
): { angle1WorldDeg: number; angle2LocalDeg: number; elbowX: number; elbowY: number; effectorX: number; effectorY: number } {
  const dx = targetX - rootX;
  const dy = targetY - rootY;
  const rawDist = Math.hypot(dx, dy);

  const minDist = Math.abs(length1 - length2) + 0.001;
  const maxDist = length1 + length2 - 0.001;
  const dist = clamp(rawDist, minDist, maxDist);

  const baseAngle = Math.atan2(dy, dx);

  // Law of cosines for shoulder/root interior angle
  const cosAngle1 = clamp((length1 * length1 + dist * dist - length2 * length2) / (2 * length1 * dist), -1, 1);
  const interior1 = Math.acos(cosAngle1);

  // Law of cosines for elbow interior angle
  const cosAngle2 = clamp((length1 * length1 + length2 * length2 - dist * dist) / (2 * length1 * length2), -1, 1);
  const interior2 = Math.acos(cosAngle2);

  const angle1World = baseAngle + bendDirection * interior1;
  const angle2Local = -bendDirection * (Math.PI - interior2);

  const elbowX = rootX + Math.cos(angle1World) * length1;
  const elbowY = rootY + Math.sin(angle1World) * length1;
  const effectorX = elbowX + Math.cos(angle1World + angle2Local) * length2;
  const effectorY = elbowY + Math.sin(angle1World + angle2Local) * length2;

  return {
    angle1WorldDeg: (angle1World * 180) / Math.PI,
    angle2LocalDeg: (angle2Local * 180) / Math.PI,
    elbowX,
    elbowY,
    effectorX,
    effectorY,
  };
}

/**
 * Cyclic Coordinate Descent (CCD) IK Solver for N-bone chains (>= 2 bones)
 */
export function solveCCDIK(
  joints: Array<{ x: number; y: number; length: number; angleDeg: number }>,
  targetX: number,
  targetY: number,
  iterations = 12
): number[] {
  if (joints.length === 0) return [];
  const angles = joints.map((j) => (j.angleDeg * Math.PI) / 180);
  const rootX = joints[0].x;
  const rootY = joints[0].y;

  const forwardKinematics = () => {
    const pts: Array<{ x: number; y: number }> = [{ x: rootX, y: rootY }];
    let cx = rootX;
    let cy = rootY;
    let accAngle = 0;
    for (let i = 0; i < joints.length; i++) {
      accAngle += angles[i];
      cx += Math.cos(accAngle) * joints[i].length;
      cy += Math.sin(accAngle) * joints[i].length;
      pts.push({ x: cx, y: cy });
    }
    return pts;
  };

  for (let iter = 0; iter < iterations; iter++) {
    for (let i = joints.length - 1; i >= 0; i--) {
      const pts = forwardKinematics();
      const effector = pts[pts.length - 1];
      const jointPt = pts[i];
      const toEffX = effector.x - jointPt.x;
      const toEffY = effector.y - jointPt.y;
      const toTargetX = targetX - jointPt.x;
      const toTargetY = targetY - jointPt.y;
      if (Math.hypot(toEffX, toEffY) < 1e-4 || Math.hypot(toTargetX, toTargetY) < 1e-4) continue;
      const aEff = Math.atan2(toEffY, toEffX);
      const aTgt = Math.atan2(toTargetY, toTargetX);
      let delta = aTgt - aEff;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      angles[i] += delta;
    }
  }

  return angles.map((a) => (a * 180) / Math.PI);
}

/**
 * Create a default deformable mesh grid for an image object and auto-bind to nearest bones
 */
export function createMeshGrid(
  cols: number,
  rows: number,
  width: number,
  height: number,
  objX: number,
  objY: number,
  bones: Array<{ id: string; startX: number; startY: number; endX: number; endY: number }>
): MeshDeformConfig {
  const vertices: MeshDeformConfig['vertices'] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const v = r / rows;
      const vx = objX + (u - 0.5) * width;
      const vy = objY + (v - 0.5) * height;
      const weights: Array<{ boneId: string; weight: number }> = [];

      if (bones.length > 0) {
        const distances = bones.map((b) => {
          const mx = (b.startX + b.endX) / 2;
          const my = (b.startY + b.endY) / 2;
          const d = Math.hypot(vx - mx, vy - my) + 1;
          return { boneId: b.id, inv: 1 / (d * d) };
        });
        const total = distances.reduce((acc, item) => acc + item.inv, 0) || 1;
        for (const d of distances) {
          const w = d.inv / total;
          if (w > 0.05) weights.push({ boneId: d.boneId, weight: w });
        }
        // Normalize remaining weights
        const wSum = weights.reduce((acc, item) => acc + item.weight, 0) || 1;
        weights.forEach((w) => (w.weight /= wSum));
      }

      vertices.push({
        id: `v_${r}_${c}`,
        u,
        v,
        dx: 0,
        dy: 0,
        weights,
      });
    }
  }

  return {
    enabled: true,
    cols,
    rows,
    vertices,
    boundBoneIds: bones.map((b) => b.id),
  };
}
