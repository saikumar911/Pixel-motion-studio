import {
  applyPrimitives,
  createRgbaBuffer,
  decodePngDataUrlToRgba,
  encodeRgbaToPngDataUrl,
  renderAsciiRowsToBuffer,
  type PixelPrimitive,
} from './pngCodec.ts';
import type {
  AnimatableProperty,
  AnimationClip,
  BlendMode,
  DitherAlgorithm,
  EasingType,
  PaletteData,
  ParticleEmitterConfig,
  PixelMotionProject,
  PixelShaderSettings,
  ProjectType,
  Scene3DSettings,
  SceneObject,
  SceneObjectKind,
  ShapeType,
  Transform2D,
} from '../types/studio.ts';

export const MCP_BUILTIN_PALETTES: PaletteData[] = [
  {
    id: 'endesga-32',
    name: 'Endesga 32',
    colors: [
      '#be4a2f', '#d77643', '#ead4aa', '#e4a672', '#b86f50', '#733e39', '#3e2731', '#a22633',
      '#e43b44', '#f77622', '#feae34', '#fee761', '#63c74d', '#3e8948', '#265c42', '#193c3e',
      '#124e89', '#0099db', '#2ce8f5', '#ffffff', '#c0cbdc', '#8b9bb4', '#5a6988', '#3a4466',
      '#262b44', '#181425', '#ff0044', '#68386c', '#b55088', '#f6757a', '#e8b796', '#c28569',
    ],
  },
  {
    id: 'pico-8',
    name: 'PICO-8',
    colors: [
      '#000000', '#1D2B53', '#7E2553', '#008751', '#AB5236', '#5F574F', '#C2C3C7', '#FFF1E8',
      '#FF004D', '#FFA300', '#FFEC27', '#00E436', '#29ADFF', '#83769C', '#FF77A8', '#FFCCAA',
    ],
  },
  {
    id: 'sweetie-16',
    name: 'Sweetie 16',
    colors: [
      '#1a1c2c', '#5d275d', '#b13e53', '#ef7d57', '#ffcd75', '#a7f070', '#38b764', '#257179',
      '#29366f', '#3b5dc9', '#41a6f6', '#73eff7', '#f4f4f4', '#94b0c2', '#566c86', '#333c57',
    ],
  },
  {
    id: 'gameboy-dmg',
    name: 'GameBoy DMG',
    colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'],
  },
  {
    id: 'pixelmotion-studio',
    name: 'PixelMotion 12',
    colors: [
      '#141414', '#252525', '#4b4b5c', '#8b79ff', '#38c9b0', '#f2f2f2',
      '#f59e0b', '#ef4444', '#3b82f6', '#10b981', '#eab308', '#ec4899',
    ],
  },
];

const SHADER_PRESETS: Record<string, Partial<PixelShaderSettings>> = {
  'retro-dither': {
    enabled: true,
    pixelationEnabled: true,
    pixelSize: 2,
    indexationEnabled: true,
    paletteId: 'sweetie-16',
    ditheringEnabled: true,
    ditherAlgorithm: 'bayer4',
    ditherAmount: 0.48,
    outlineEnabled: true,
    outerOutline: true,
    outlineColor: '#1a1c2c',
  },
  'gameboy-lcd': {
    enabled: true,
    pixelationEnabled: true,
    pixelSize: 2,
    colorAdjustEnabled: true,
    contrast: 22,
    indexationEnabled: true,
    paletteId: 'gameboy-dmg',
    ditheringEnabled: true,
    ditherAlgorithm: 'bayer2',
    ditherAmount: 0.55,
    outlineEnabled: false,
  },
  'crisp-sprite': {
    enabled: true,
    pixelationEnabled: false,
    indexationEnabled: true,
    paletteId: 'endesga-32',
    ditheringEnabled: false,
    outlineEnabled: true,
    outerOutline: true,
    innerOutline: false,
    outlineThickness: 1,
    outlineColor: '#181425',
    pixelPolish: true,
  },
  'water-shimmer': {
    enabled: true,
    waterDistortion: 0.55,
    colorCyclingSpeed: 3.5,
    ditheringEnabled: true,
    ditherAlgorithm: 'hline',
    ditherAmount: 0.25,
  },
};

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function sanitizeHex(color: unknown, fallback = '#8b79ff'): string {
  if (typeof color !== 'string') return fallback;
  const trimmed = color.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

export function createDefaultShader(): PixelShaderSettings {
  return {
    enabled: false,
    pixelationEnabled: true,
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
    tintColor: '#ffffff',
    tintAmount: 0,
    indexationEnabled: false,
    paletteId: 'endesga-32',
    customPalette: [],
    distanceMetric: 'rgb',
    matchIndexationEnabled: false,
    sourcePalette: [],
    targetPalette: [],
    ditheringEnabled: false,
    ditherAlgorithm: 'bayer4',
    ditherAmount: 0.45,
    ditherScale: 1,
    ditherDensity: 0.5,
    ditherThreshold: 0.5,
    outlineEnabled: false,
    outerOutline: true,
    innerOutline: false,
    outlineThickness: 1,
    outlineColor: '#181425',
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

export function createDefault3D(): Scene3DSettings {
  return {
    previewMode: 'pixel',
    pixelResolution: 128,
    projection: 'perspective',
    fov: 40,
    backgroundColor: '#181920',
    transparentBg: true,
    ambientColor: '#9fb4d8',
    ambientIntensity: 0.65,
    keyLightColor: '#fff1db',
    keyLightIntensity: 2.1,
    keyLightPos: [4, 6, 4],
    pointLightEnabled: true,
    pointLightColor: '#8b79ff',
    pointLightIntensity: 1.5,
    pointLightPos: [-3, 2.5, 3],
    shadowsEnabled: true,
    edgeDetectionEnabled: true,
    edgeThreshold: 0.22,
    edgeColor: '#14141c',
    outlineThickness: 1,
    ditheringEnabled: true,
    ditherAmount: 0.35,
    paletteIndexation: true,
    paletteId: 'endesga-32',
    turntable: {
      directions: 8,
      axis: 'y',
      startAngle: 0,
      totalRotation: 360,
      cameraDistance: 4.5,
      framesPerDirection: 4,
    },
  };
}

function createNode(
  id: string,
  name: string,
  kind: SceneObjectKind,
  parentId: string | null,
  zOrder: number,
  extra?: Partial<SceneObject>
): SceneObject {
  const isContainer = kind === 'layer2d' || kind === 'layer3d' || kind === 'container';
  const baseTransform: Transform2D = {
    x: isContainer ? 0 : 64,
    y: isContainer ? 0 : 64,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    skewX: 0,
    skewY: 0,
    width: isContainer ? 0 : 32,
    height: isContainer ? 0 : 32,
    pivotX: isContainer ? 0 : 0.5,
    pivotY: isContainer ? 0 : 0.5,
    ...extra?.transform,
  };
  return {
    id,
    name,
    kind,
    parentId,
    childrenIds: [],
    expanded: true,
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'source-over',
    zOrder,
    resampling: 'nearest',
    pixelSnap: true,
    transform: baseTransform,
    restTransform: { ...baseTransform },
    shader: createDefaultShader(),
    ...extra,
  };
}

function linkHierarchy(objects: Record<string, SceneObject>, rootIds: string[]): void {
  for (const obj of Object.values(objects)) obj.childrenIds = [];
  rootIds.length = 0;
  for (const obj of Object.values(objects)) {
    if (obj.parentId && objects[obj.parentId]) {
      objects[obj.parentId].childrenIds.push(obj.id);
    } else {
      obj.parentId = null;
      rootIds.push(obj.id);
    }
  }
}

export function createMcpProject(params?: {
  name?: string;
  width?: number;
  height?: number;
  type?: ProjectType;
  fps?: number;
  backgroundColor?: string;
  transparentBackground?: boolean;
  gridSize?: number;
}): PixelMotionProject {
  const now = Date.now();
  const width = clamp(Math.round(params?.width ?? 128), 8, 1920);
  const height = clamp(Math.round(params?.height ?? 128), 8, 1080);
  const fps = clamp(Math.round(params?.fps ?? 12), 1, 60);
  const gridSize = clamp(Math.round(params?.gridSize ?? 8), 1, 64);

  const layerId = 'layer_main';
  const layerObj = createNode(layerId, '2D Scene Layer', 'layer2d', null, 0);
  const objects: Record<string, SceneObject> = { [layerId]: layerObj };
  const rootIds: string[] = [layerId];

  const defaultClip: AnimationClip = {
    id: 'anim_idle',
    name: 'Idle',
    folder: 'Default',
    durationFrames: 24,
    fps,
    loop: true,
    tracks: [],
  };

  return {
    version: '1.0.0',
    settings: {
      id: `proj_${now}`,
      name: (params?.name || 'AI Studio Scene').slice(0, 80),
      type: params?.type ?? '2d',
      width,
      height,
      backgroundColor: sanitizeHex(params?.backgroundColor, '#181425'),
      transparentBackground: params?.transparentBackground ?? true,
      fps,
      pixelResolution: Math.min(width, height),
      gridEnabled: true,
      gridSize,
      pixelSnap: true,
      snapToGrid: false,
      showRulers: true,
      showAxisGuides: true,
      ambientLightColor: '#a9b8d4',
      ambientLightIntensity: 0.85,
      createdAt: now,
      updatedAt: now,
    },
    rootIds,
    objects,
    palettes: MCP_BUILTIN_PALETTES.map((p) => ({ ...p, colors: [...p.colors] })),
    activeAnimationId: defaultClip.id,
    animations: [defaultClip],
    scene3d: createDefault3D(),
  };
}

function solveTwoBoneIkMath(
  rootX: number,
  rootY: number,
  len1: number,
  len2: number,
  targetX: number,
  targetY: number,
  bendDir: 1 | -1
): { angle1WorldDeg: number; angle2LocalDeg: number } {
  const dx = targetX - rootX;
  const dy = targetY - rootY;
  const maxReach = Math.max(0.001, len1 + len2 - 0.001);
  const minReach = Math.abs(len1 - len2) + 0.001;
  const dist = clamp(Math.hypot(dx, dy), minReach, maxReach);
  const baseAngle = Math.atan2(dy, dx);

  const cosA = clamp((len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist), -1, 1);
  const angleA = Math.acos(cosA);
  const angle1 = baseAngle + bendDir * angleA;

  const cosB = clamp((len1 * len1 + len2 * len2 - dist * dist) / (2 * len1 * len2), -1, 1);
  const angleB = Math.acos(cosB);
  const angle2Local = bendDir * (Math.PI - angleB);

  return {
    angle1WorldDeg: (angle1 * 180) / Math.PI,
    angle2LocalDeg: (angle2Local * 180) / Math.PI,
  };
}

function getWorldTransform(
  obj: SceneObject,
  objects: Record<string, SceneObject>
): { x: number; y: number; rotation: number } {
  const chain: SceneObject[] = [];
  let cur: SceneObject | undefined = obj;
  let guard = 0;
  while (cur && guard++ < 64) {
    chain.unshift(cur);
    cur = cur.parentId ? objects[cur.parentId] : undefined;
  }
  let wx = 0;
  let wy = 0;
  let wrot = 0;
  for (const node of chain) {
    const rad = (wrot * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rx = node.transform.x * cos - node.transform.y * sin;
    const ry = node.transform.x * sin + node.transform.y * cos;
    wx += rx;
    wy += ry;
    wrot += node.transform.rotation;
  }
  return { x: wx, y: wy, rotation: wrot };
}

type CharacterArchetype = 'knight' | 'ninja' | 'mage' | 'robot' | 'slime' | 'ranger' | 'custom';
type WeaponType = 'sword' | 'staff' | 'katana' | 'blaster' | 'bow' | 'none';

interface CharacterPalette {
  primary: string;
  secondary: string;
  accent: string;
  skin: string;
  outline: string;
  eye: string;
}

const ARCHETYPE_PALETTES: Record<CharacterArchetype, CharacterPalette> = {
  knight: { primary: '#5a6988', secondary: '#8b9bb4', accent: '#feae34', skin: '#c0cbdc', outline: '#181425', eye: '#38c9b0' },
  ninja: { primary: '#262b44', secondary: '#3a4466', accent: '#e43b44', skin: '#e8b796', outline: '#141414', eye: '#2ce8f5' },
  mage: { primary: '#68386c', secondary: '#8b79ff', accent: '#fee761', skin: '#ead4aa', outline: '#181425', eye: '#73eff7' },
  robot: { primary: '#566c86', secondary: '#94b0c2', accent: '#38c9b0', skin: '#c0cbdc', outline: '#1a1c2c', eye: '#ff0044' },
  slime: { primary: '#38b764', secondary: '#a7f070', accent: '#73eff7', skin: '#38b764', outline: '#193c3e', eye: '#181425' },
  ranger: { primary: '#3e8948', secondary: '#733e39', accent: '#feae34', skin: '#e4a672', outline: '#181425', eye: '#ffffff' },
  custom: { primary: '#8b79ff', secondary: '#38c9b0', accent: '#feae34', skin: '#ead4aa', outline: '#181425', eye: '#ffffff' },
};

function renderCharacterHead(archetype: CharacterArchetype, pal: CharacterPalette): string {
  const buf = createRgbaBuffer(24, 24);
  const prims: PixelPrimitive[] = [];

  if (archetype === 'slime') {
    prims.push(
      { kind: 'ellipse', cx: 12, cy: 14, rx: 9, ry: 7, color: pal.outline, filled: true },
      { kind: 'ellipse', cx: 12, cy: 14, rx: 8, ry: 6, color: pal.primary, filled: true },
      { kind: 'ellipse', cx: 11, cy: 11, rx: 5, ry: 2, color: pal.secondary, filled: true },
      { kind: 'rect', x: 8, y: 12, w: 2, h: 3, color: pal.eye },
      { kind: 'rect', x: 14, y: 12, w: 2, h: 3, color: pal.eye },
      { kind: 'pixel', x: 9, y: 12, color: '#ffffff' },
      { kind: 'pixel', x: 15, y: 12, color: '#ffffff' }
    );
  } else if (archetype === 'mage') {
    prims.push(
      // Pointed hat
      { kind: 'rect', x: 4, y: 8, w: 16, h: 2, color: pal.outline },
      { kind: 'rect', x: 5, y: 7, w: 14, h: 2, color: pal.primary },
      { kind: 'rect', x: 8, y: 4, w: 8, h: 4, color: pal.primary },
      { kind: 'rect', x: 10, y: 2, w: 4, h: 3, color: pal.secondary },
      { kind: 'rect', x: 7, y: 7, w: 10, h: 1, color: pal.accent },
      // Hooded face
      { kind: 'rect', x: 6, y: 10, w: 12, h: 10, color: pal.outline },
      { kind: 'rect', x: 7, y: 11, w: 10, h: 8, color: '#1a1c2c' },
      { kind: 'rect', x: 9, y: 14, w: 2, h: 2, color: pal.eye },
      { kind: 'rect', x: 14, y: 14, w: 2, h: 2, color: pal.eye }
    );
  } else if (archetype === 'robot') {
    prims.push(
      // Antenna
      { kind: 'rect', x: 11, y: 1, w: 2, h: 4, color: pal.secondary },
      { kind: 'rect', x: 10, y: 0, w: 4, h: 2, color: pal.accent },
      // Chassis head
      { kind: 'rect', x: 5, y: 5, w: 14, h: 14, color: pal.outline },
      { kind: 'rect', x: 6, y: 6, w: 12, h: 12, color: pal.primary },
      { kind: 'rect', x: 7, y: 7, w: 10, h: 4, color: pal.secondary },
      // LED visor
      { kind: 'rect', x: 7, y: 11, w: 10, h: 3, color: '#141414' },
      { kind: 'rect', x: 9, y: 12, w: 6, h: 1, color: pal.eye },
      // Grill
      { kind: 'rect', x: 8, y: 15, w: 8, h: 2, color: pal.outline }
    );
  } else if (archetype === 'ninja') {
    prims.push(
      // Hood & scarf tail
      { kind: 'rect', x: 5, y: 4, w: 14, h: 15, color: pal.outline },
      { kind: 'rect', x: 6, y: 5, w: 12, h: 13, color: pal.primary },
      { kind: 'rect', x: 2, y: 8, w: 4, h: 3, color: pal.accent },
      { kind: 'rect', x: 6, y: 7, w: 12, h: 2, color: pal.accent },
      // Eye opening
      { kind: 'rect', x: 7, y: 10, w: 10, h: 4, color: pal.skin },
      { kind: 'rect', x: 9, y: 11, w: 2, h: 2, color: pal.outline },
      { kind: 'rect', x: 14, y: 11, w: 2, h: 2, color: pal.outline },
      { kind: 'pixel', x: 10, y: 11, color: pal.eye },
      { kind: 'pixel', x: 15, y: 11, color: pal.eye }
    );
  } else {
    // Knight / Ranger / Custom helmet or hair + face
    prims.push(
      // Plume or crest
      { kind: 'rect', x: 8, y: 1, w: 8, h: 4, color: pal.accent },
      // Head outline & base
      { kind: 'rect', x: 5, y: 5, w: 14, h: 14, color: pal.outline },
      { kind: 'rect', x: 6, y: 6, w: 12, h: 12, color: pal.primary },
      { kind: 'rect', x: 7, y: 6, w: 10, h: 5, color: pal.secondary },
      // Visor / Face
      { kind: 'rect', x: 7, y: 11, w: 10, h: 3, color: archetype === 'knight' ? '#141414' : pal.skin },
      { kind: 'rect', x: 12, y: 12, w: 4, h: 1, color: pal.eye }
    );
  }

  applyPrimitives(buf, prims);
  return encodeRgbaToPngDataUrl(buf);
}

function renderCharacterTorso(archetype: CharacterArchetype, pal: CharacterPalette): string {
  const buf = createRgbaBuffer(26, 30);
  if (archetype === 'slime') {
    applyPrimitives(buf, [
      { kind: 'ellipse', cx: 13, cy: 16, rx: 10, ry: 8, color: pal.outline, filled: true },
      { kind: 'ellipse', cx: 13, cy: 16, rx: 9, ry: 7, color: pal.primary, filled: true },
      { kind: 'ellipse', cx: 11, cy: 13, rx: 5, ry: 3, color: pal.secondary, filled: true },
    ]);
    return encodeRgbaToPngDataUrl(buf);
  }

  applyPrimitives(buf, [
    // Cloak / backpack
    { kind: 'rect', x: 4, y: 5, w: 18, h: 20, color: pal.outline },
    { kind: 'rect', x: 5, y: 6, w: 16, h: 18, color: pal.primary },
    // Chest plate / tunic highlight
    { kind: 'rect', x: 7, y: 6, w: 12, h: 12, color: pal.secondary },
    // Belt & core emblem
    { kind: 'rect', x: 5, y: 18, w: 16, h: 3, color: pal.outline },
    { kind: 'rect', x: 11, y: 18, w: 4, h: 3, color: pal.accent },
    { kind: 'rect', x: 11, y: 9, w: 4, h: 4, color: pal.accent },
  ]);
  return encodeRgbaToPngDataUrl(buf);
}

function renderCharacterLeg(pal: CharacterPalette): string {
  const buf = createRgbaBuffer(12, 22);
  applyPrimitives(buf, [
    { kind: 'rect', x: 2, y: 1, w: 8, h: 19, color: pal.outline },
    { kind: 'rect', x: 3, y: 2, w: 6, h: 13, color: pal.primary },
    { kind: 'rect', x: 4, y: 3, w: 4, h: 10, color: pal.secondary },
    { kind: 'rect', x: 2, y: 15, w: 9, h: 5, color: pal.outline },
    { kind: 'rect', x: 3, y: 16, w: 7, h: 3, color: pal.accent },
  ]);
  return encodeRgbaToPngDataUrl(buf);
}

function renderCharacterArmWeapon(weapon: WeaponType, pal: CharacterPalette): string {
  const buf = createRgbaBuffer(34, 16);
  const prims: PixelPrimitive[] = [
    // Gauntlet / hand
    { kind: 'rect', x: 2, y: 5, w: 8, h: 6, color: pal.outline },
    { kind: 'rect', x: 3, y: 6, w: 6, h: 4, color: pal.secondary },
  ];

  if (weapon === 'sword' || weapon === 'katana') {
    prims.push(
      { kind: 'rect', x: 9, y: 3, w: 3, h: 10, color: pal.accent },
      { kind: 'rect', x: 12, y: 6, w: 18, h: 4, color: pal.outline },
      { kind: 'rect', x: 12, y: 7, w: 17, h: 2, color: weapon === 'katana' ? '#e2e8f0' : '#ffffff' },
      { kind: 'rect', x: 29, y: 7, w: 3, h: 2, color: pal.eye }
    );
  } else if (weapon === 'staff') {
    prims.push(
      { kind: 'rect', x: 9, y: 7, w: 18, h: 2, color: '#733e39' },
      { kind: 'circle', cx: 29, cy: 8, r: 4, color: pal.outline, filled: true },
      { kind: 'circle', cx: 29, cy: 8, r: 3, color: pal.accent, filled: true },
      { kind: 'pixel', cx: 28, cy: 7, x: 28, y: 7, color: '#ffffff' } as unknown as PixelPrimitive
    );
  } else if (weapon === 'blaster') {
    prims.push(
      { kind: 'rect', x: 9, y: 4, w: 14, h: 6, color: pal.outline },
      { kind: 'rect', x: 10, y: 5, w: 12, h: 4, color: pal.primary },
      { kind: 'rect', x: 21, y: 6, w: 4, h: 2, color: pal.eye }
    );
  } else if (weapon === 'bow') {
    prims.push(
      { kind: 'line', x0: 14, y0: 1, x1: 18, y1: 8, color: pal.accent },
      { kind: 'line', x0: 18, y0: 8, x1: 14, y1: 14, color: pal.accent },
      { kind: 'line', x0: 14, y0: 1, x1: 14, y1: 14, color: '#c0cbdc' },
      { kind: 'line', x0: 10, y0: 8, x1: 24, y1: 8, color: '#ffffff' }
    );
  }

  // Fix any staff pixel typo safely
  const safePrims = prims.map((p) =>
    p.kind === 'pixel' ? ({ kind: 'pixel', x: p.x, y: p.y, color: p.color } as PixelPrimitive) : p
  );
  applyPrimitives(buf, safePrims);
  return encodeRgbaToPngDataUrl(buf);
}

export interface McpToolExecutionResult {
  project: PixelMotionProject;
  summary: string;
  data?: Record<string, unknown>;
  changed: boolean;
}

function resolveParentId(proj: PixelMotionProject, requestedParentId?: string): string | null {
  if (requestedParentId && proj.objects[requestedParentId]) return requestedParentId;
  const firstLayer = proj.rootIds
    .map((id) => proj.objects[id])
    .find((o) => o && (o.kind === 'layer2d' || o.kind === 'container' || o.kind === 'layer3d'));
  if (firstLayer) return firstLayer.id;
  return proj.rootIds[0] ?? null;
}

export function executeMcpTool(
  currentProject: PixelMotionProject | null,
  toolName: string,
  args: Record<string, unknown>
): McpToolExecutionResult {
  const proj: PixelMotionProject = currentProject
    ? (JSON.parse(JSON.stringify(currentProject)) as PixelMotionProject)
    : createMcpProject();

  switch (toolName) {
    case 'get_project_state': {
      const includeImages = Boolean(args.includeImages);
      const objectsSummary = Object.values(proj.objects).map((o) => ({
        id: o.id,
        name: o.name,
        kind: o.kind,
        parentId: o.parentId,
        childrenIds: o.childrenIds,
        visible: o.visible,
        zOrder: o.zOrder,
        transform: o.transform,
        shaderEnabled: o.shader.enabled,
        bone: o.bone,
        hasImage: Boolean(o.imageDataUrl),
        ...(includeImages && o.imageDataUrl ? { imageDataUrl: o.imageDataUrl } : {}),
      }));
      return {
        project: proj,
        changed: false,
        summary: `Project "${proj.settings.name}" (${proj.settings.width}x${proj.settings.height}, ${objectsSummary.length} objects, ${proj.animations.length} animations).`,
        data: {
          settings: proj.settings,
          rootIds: proj.rootIds,
          objects: objectsSummary,
          activeAnimationId: proj.activeAnimationId,
          animations: proj.animations,
          palettes: proj.palettes,
        },
      };
    }

    case 'create_project': {
      const next = createMcpProject({
        name: typeof args.name === 'string' ? args.name : 'AI Character Project',
        width: typeof args.width === 'number' ? args.width : 128,
        height: typeof args.height === 'number' ? args.height : 128,
        type: args.type === '3d' || args.type === 'mixed' ? args.type : '2d',
        fps: typeof args.fps === 'number' ? args.fps : 12,
        backgroundColor: typeof args.backgroundColor === 'string' ? args.backgroundColor : '#181425',
        transparentBackground: typeof args.transparentBackground === 'boolean' ? args.transparentBackground : true,
        gridSize: typeof args.gridSize === 'number' ? args.gridSize : 8,
      });
      return {
        project: next,
        changed: true,
        summary: `Created project "${next.settings.name}" (${next.settings.width}x${next.settings.height}, ${next.settings.fps} FPS).`,
        data: { projectId: next.settings.id, settings: next.settings },
      };
    }

    case 'create_character': {
      const charName = typeof args.name === 'string' && args.name.trim() ? args.name.trim().slice(0, 48) : 'Hero';
      const archetypeRaw = typeof args.archetype === 'string' ? args.archetype.toLowerCase() : 'knight';
      const archetype: CharacterArchetype =
        archetypeRaw === 'knight' ||
        archetypeRaw === 'ninja' ||
        archetypeRaw === 'mage' ||
        archetypeRaw === 'robot' ||
        archetypeRaw === 'slime' ||
        archetypeRaw === 'ranger' ||
        archetypeRaw === 'custom'
          ? archetypeRaw
          : 'knight';

      const defaultWeapon: WeaponType =
        archetype === 'ninja'
          ? 'katana'
          : archetype === 'mage'
          ? 'staff'
          : archetype === 'robot'
          ? 'blaster'
          : archetype === 'ranger'
          ? 'bow'
          : archetype === 'slime'
          ? 'none'
          : 'sword';
      const weaponRaw = typeof args.weapon === 'string' ? args.weapon.toLowerCase() : defaultWeapon;
      const weapon: WeaponType =
        weaponRaw === 'sword' ||
        weaponRaw === 'staff' ||
        weaponRaw === 'katana' ||
        weaponRaw === 'blaster' ||
        weaponRaw === 'bow' ||
        weaponRaw === 'none'
          ? weaponRaw
          : defaultWeapon;

      const basePal = ARCHETYPE_PALETTES[archetype];
      const userPal = (args.palette && typeof args.palette === 'object' ? args.palette : {}) as Record<string, unknown>;
      const pal: CharacterPalette = {
        primary: sanitizeHex(userPal.primary, basePal.primary),
        secondary: sanitizeHex(userPal.secondary, basePal.secondary),
        accent: sanitizeHex(userPal.accent, basePal.accent),
        skin: sanitizeHex(userPal.skin, basePal.skin),
        outline: sanitizeHex(userPal.outline, basePal.outline),
        eye: sanitizeHex(userPal.eye, basePal.eye),
      };

      const cx = typeof args.x === 'number' ? args.x : Math.round(proj.settings.width / 2);
      const cy = typeof args.y === 'number' ? args.y : Math.round(proj.settings.height * 0.62);
      const scale = clamp(typeof args.scale === 'number' ? args.scale : 1, 0.25, 4);
      const withAnimations = args.withAnimations !== false;
      const layerName = typeof args.layerName === 'string' && args.layerName.trim() ? args.layerName.trim() : `${charName} Rig`;

      const layerId = makeId('layer_char');
      const hipId = makeId('bone_hip');
      const spineId = makeId('bone_spine');
      const headBoneId = makeId('bone_head');
      const upperArmId = makeId('bone_arm_u');
      const forearmId = makeId('bone_arm_f');
      const legLId = makeId('bone_leg_l');
      const legRId = makeId('bone_leg_r');

      const torsoImgId = makeId('img_torso');
      const headImgId = makeId('img_head');
      const weaponImgId = makeId('img_weapon');
      const legLImgId = makeId('img_leg_l');
      const legRImgId = makeId('img_leg_r');

      const zBase = Object.keys(proj.objects).length + 10;

      proj.objects[layerId] = createNode(layerId, layerName, 'layer2d', null, zBase);

      proj.objects[hipId] = createNode(hipId, `${charName} Hip`, 'bone', layerId, zBase + 1, {
        transform: {
          x: cx,
          y: cy,
          rotation: -90,
          scaleX: scale,
          scaleY: scale,
          skewX: 0,
          skewY: 0,
          width: 10,
          height: 10,
          pivotX: 0.5,
          pivotY: 0.5,
        },
        bone: {
          length: 10,
          restX: cx,
          restY: cy,
          restRotation: -90,
          restLength: 10,
          ikTargetEnabled: false,
          ikTargetX: 0,
          ikTargetY: 0,
          ikChainLength: 1,
          ikBendDirection: 1,
          attachedObjectIds: [torsoImgId],
        },
      });

      proj.objects[spineId] = createNode(spineId, `${charName} Spine`, 'bone', hipId, zBase + 2, {
        transform: { x: 10, y: 0, rotation: 0, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, width: 14, height: 14, pivotX: 0.5, pivotY: 0.5 },
        bone: {
          length: 14,
          restX: 10,
          restY: 0,
          restRotation: 0,
          restLength: 14,
          ikTargetEnabled: false,
          ikTargetX: 0,
          ikTargetY: 0,
          ikChainLength: 1,
          ikBendDirection: 1,
          attachedObjectIds: [],
        },
      });

      proj.objects[headBoneId] = createNode(headBoneId, `${charName} Head Bone`, 'bone', spineId, zBase + 3, {
        transform: { x: 14, y: 0, rotation: 0, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, width: 12, height: 12, pivotX: 0.5, pivotY: 0.5 },
        bone: {
          length: 12,
          restX: 14,
          restY: 0,
          restRotation: 0,
          restLength: 12,
          ikTargetEnabled: false,
          ikTargetX: 0,
          ikTargetY: 0,
          ikChainLength: 1,
          ikBendDirection: 1,
          attachedObjectIds: [headImgId],
        },
      });

      proj.objects[upperArmId] = createNode(upperArmId, `${charName} Upper Arm`, 'bone', spineId, zBase + 4, {
        transform: { x: 10, y: 4, rotation: 115, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, width: 12, height: 12, pivotX: 0.5, pivotY: 0.5 },
        bone: {
          length: 12,
          restX: 10,
          restY: 4,
          restRotation: 115,
          restLength: 12,
          ikTargetEnabled: false,
          ikTargetX: 0,
          ikTargetY: 0,
          ikChainLength: 1,
          ikBendDirection: 1,
          attachedObjectIds: [],
        },
      });

      proj.objects[forearmId] = createNode(forearmId, `${charName} Hand (IK)`, 'bone', upperArmId, zBase + 5, {
        transform: { x: 12, y: 0, rotation: -35, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, width: 14, height: 14, pivotX: 0.5, pivotY: 0.5 },
        bone: {
          length: 14,
          restX: 12,
          restY: 0,
          restRotation: -35,
          restLength: 14,
          ikTargetEnabled: true,
          ikTargetX: cx + 22 * scale,
          ikTargetY: cy - 12 * scale,
          ikChainLength: 2,
          ikBendDirection: 1,
          attachedObjectIds: [weaponImgId],
        },
      });

      proj.objects[legLId] = createNode(legLId, `${charName} Left Leg`, 'bone', hipId, zBase + 1, {
        transform: { x: -2, y: -4, rotation: 175, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, width: 18, height: 18, pivotX: 0.5, pivotY: 0.5 },
        bone: {
          length: 18,
          restX: -2,
          restY: -4,
          restRotation: 175,
          restLength: 18,
          ikTargetEnabled: false,
          ikTargetX: 0,
          ikTargetY: 0,
          ikChainLength: 1,
          ikBendDirection: 1,
          attachedObjectIds: [legLImgId],
        },
      });

      proj.objects[legRId] = createNode(legRId, `${charName} Right Leg`, 'bone', hipId, zBase + 2, {
        transform: { x: -2, y: 4, rotation: -175, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, width: 18, height: 18, pivotX: 0.5, pivotY: 0.5 },
        bone: {
          length: 18,
          restX: -2,
          restY: 4,
          restRotation: -175,
          restLength: 18,
          ikTargetEnabled: false,
          ikTargetX: 0,
          ikTargetY: 0,
          ikChainLength: 1,
          ikBendDirection: 1,
          attachedObjectIds: [legRImgId],
        },
      });

      // Attach PNG sprites aligned to their bones
      proj.objects[torsoImgId] = createNode(torsoImgId, `${charName} Torso`, 'image', hipId, zBase + 3, {
        imageDataUrl: renderCharacterTorso(archetype, pal),
        transform: { x: 8, y: 0, rotation: 90, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, width: 26, height: 30, pivotX: 0.5, pivotY: 0.5 },
      });

      proj.objects[headImgId] = createNode(headImgId, `${charName} Head`, 'image', headBoneId, zBase + 4, {
        imageDataUrl: renderCharacterHead(archetype, pal),
        transform: { x: 4, y: 0, rotation: 90, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, width: 24, height: 24, pivotX: 0.5, pivotY: 0.5 },
      });

      proj.objects[legLImgId] = createNode(legLImgId, `${charName} Left Leg Sprite`, 'image', legLId, zBase + 1, {
        imageDataUrl: renderCharacterLeg(pal),
        transform: { x: 9, y: 0, rotation: -85, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, width: 12, height: 22, pivotX: 0.5, pivotY: 0.5 },
      });

      proj.objects[legRImgId] = createNode(legRImgId, `${charName} Right Leg Sprite`, 'image', legRId, zBase + 2, {
        imageDataUrl: renderCharacterLeg(pal),
        transform: { x: 9, y: 0, rotation: -95, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, width: 12, height: 22, pivotX: 0.5, pivotY: 0.5 },
      });

      proj.objects[weaponImgId] = createNode(weaponImgId, `${charName} ${weapon}`, 'image', forearmId, zBase + 6, {
        imageDataUrl: renderCharacterArmWeapon(weapon, pal),
        transform: { x: 10, y: 0, rotation: 10, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, width: 34, height: 16, pivotX: 0.25, pivotY: 0.5 },
      });

      if (withAnimations) {
        const idleClip: AnimationClip = {
          id: makeId('anim_idle'),
          name: `${charName} / Idle`,
          folder: charName,
          durationFrames: 24,
          fps: proj.settings.fps,
          loop: true,
          tracks: [
            {
              id: makeId('tr_hip'),
              objectId: hipId,
              property: 'y',
              keyframes: [
                { id: makeId('kf'), frame: 0, value: cy, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 12, value: cy - 2 * scale, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 24, value: cy, easing: 'linear' },
              ],
            },
            {
              id: makeId('tr_head'),
              objectId: headBoneId,
              property: 'rotation',
              keyframes: [
                { id: makeId('kf'), frame: 0, value: 0, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 12, value: -5, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 24, value: 0, easing: 'linear' },
              ],
            },
            {
              id: makeId('tr_arm'),
              objectId: upperArmId,
              property: 'rotation',
              keyframes: [
                { id: makeId('kf'), frame: 0, value: 115, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 12, value: 105, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 24, value: 115, easing: 'linear' },
              ],
            },
          ],
        };

        const walkClip: AnimationClip = {
          id: makeId('anim_walk'),
          name: `${charName} / Walk`,
          folder: charName,
          durationFrames: 16,
          fps: proj.settings.fps,
          loop: true,
          tracks: [
            {
              id: makeId('tr_wlegL'),
              objectId: legLId,
              property: 'rotation',
              keyframes: [
                { id: makeId('kf'), frame: 0, value: 155, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 8, value: 205, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 16, value: 155, easing: 'linear' },
              ],
            },
            {
              id: makeId('tr_wlegR'),
              objectId: legRId,
              property: 'rotation',
              keyframes: [
                { id: makeId('kf'), frame: 0, value: -155, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 8, value: -205, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 16, value: -155, easing: 'linear' },
              ],
            },
            {
              id: makeId('tr_whip'),
              objectId: hipId,
              property: 'y',
              keyframes: [
                { id: makeId('kf'), frame: 0, value: cy, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 4, value: cy - 2 * scale, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 8, value: cy, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 12, value: cy - 2 * scale, easing: 'ease-in-out' },
                { id: makeId('kf'), frame: 16, value: cy, easing: 'linear' },
              ],
            },
          ],
        };

        proj.animations.push(idleClip, walkClip);
        proj.activeAnimationId = idleClip.id;
      }

      linkHierarchy(proj.objects, proj.rootIds);
      proj.settings.updatedAt = Date.now();
      return {
        project: proj,
        changed: true,
        summary: `Created rigged ${archetype} character "${charName}" at (${cx}, ${cy}) with 7 bones, IK forearm, pixel sprites, and ${withAnimations ? 'Idle + Walk animations' : 'static pose'}.`,
        data: {
          layerId,
          rootBoneId: hipId,
          ikBoneId: forearmId,
          spriteIds: { torsoImgId, headImgId, weaponImgId, legLImgId, legRImgId },
          boneIds: { hipId, spineId, headBoneId, upperArmId, forearmId, legLId, legRId },
        },
      };
    }

    case 'draw_pixel_sprite': {
      const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim().slice(0, 64) : 'Pixel Sprite';
      const parentId = resolveParentId(proj, typeof args.parentId === 'string' ? args.parentId : undefined);
      let buf;

      if (Array.isArray(args.rows) && args.rows.length > 0) {
        const rows = args.rows.filter((r): r is string => typeof r === 'string').slice(0, 256);
        const paletteInput = (args.palette && typeof args.palette === 'object' ? args.palette : {}) as Record<string, string | null>;
        buf = renderAsciiRowsToBuffer(rows, paletteInput);
      } else {
        const width = clamp(Math.round(typeof args.width === 'number' ? args.width : 32), 1, 512);
        const height = clamp(Math.round(typeof args.height === 'number' ? args.height : 32), 1, 512);
        const fill = typeof args.backgroundColor === 'string' ? args.backgroundColor : undefined;
        buf = createRgbaBuffer(width, height, fill);
      }

      if (Array.isArray(args.primitives)) {
        applyPrimitives(buf, args.primitives as PixelPrimitive[]);
      }

      const dataUrl = encodeRgbaToPngDataUrl(buf);
      const id = typeof args.objectId === 'string' && proj.objects[args.objectId] ? args.objectId : makeId('sprite');
      const existing = proj.objects[id];

      if (existing) {
        existing.name = name;
        existing.imageDataUrl = dataUrl;
        existing.transform.width = buf.width;
        existing.transform.height = buf.height;
      } else {
        const zOrder = typeof args.zOrder === 'number' ? args.zOrder : Object.keys(proj.objects).length;
        proj.objects[id] = createNode(id, name, 'image', parentId, zOrder, {
          imageDataUrl: dataUrl,
          transform: {
            x: typeof args.x === 'number' ? args.x : Math.round(proj.settings.width / 2),
            y: typeof args.y === 'number' ? args.y : Math.round(proj.settings.height / 2),
            rotation: typeof args.rotation === 'number' ? args.rotation : 0,
            scaleX: typeof args.scale === 'number' ? args.scale : 1,
            scaleY: typeof args.scale === 'number' ? args.scale : 1,
            skewX: 0,
            skewY: 0,
            width: buf.width,
            height: buf.height,
            pivotX: 0.5,
            pivotY: 0.5,
          },
        });
      }

      linkHierarchy(proj.objects, proj.rootIds);
      proj.settings.updatedAt = Date.now();
      return {
        project: proj,
        changed: true,
        summary: `Rendered ${buf.width}x${buf.height} pixel-art sprite "${name}" (id: ${id}).`,
        data: { objectId: id, width: buf.width, height: buf.height },
      };
    }

    case 'edit_sprite_pixels': {
      const objectId = typeof args.objectId === 'string' ? args.objectId : '';
      const obj = proj.objects[objectId];
      if (!obj || (obj.kind !== 'image' && obj.kind !== 'animated-image')) {
        throw new Error(`Image object "${objectId}" not found.`);
      }
      const existingBuf = obj.imageDataUrl ? decodePngDataUrlToRgba(obj.imageDataUrl) : null;
      const buf = existingBuf ?? createRgbaBuffer(obj.transform.width || 32, obj.transform.height || 32);
      if (Array.isArray(args.primitives)) {
        applyPrimitives(buf, args.primitives as PixelPrimitive[]);
      }
      obj.imageDataUrl = encodeRgbaToPngDataUrl(buf);
      obj.transform.width = buf.width;
      obj.transform.height = buf.height;
      proj.settings.updatedAt = Date.now();
      return {
        project: proj,
        changed: true,
        summary: `Edited pixels on "${obj.name}" (${buf.width}x${buf.height}).`,
        data: { objectId: obj.id, width: buf.width, height: buf.height },
      };
    }

    case 'create_object': {
      const allowedKinds: SceneObjectKind[] = [
        'layer2d',
        'layer3d',
        'container',
        'shape',
        'text',
        'gradient',
        'light2d',
        'particle',
        'camera2d',
        'model3d',
      ];
      const kind = allowedKinds.includes(args.kind as SceneObjectKind) ? (args.kind as SceneObjectKind) : 'shape';
      const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim().slice(0, 64) : `New ${kind}`;
      const isRootLayer = kind === 'layer2d' || kind === 'layer3d';
      const parentId = isRootLayer ? null : resolveParentId(proj, typeof args.parentId === 'string' ? args.parentId : undefined);
      const id = makeId(kind);
      const zOrder = typeof args.zOrder === 'number' ? args.zOrder : Object.keys(proj.objects).length;

      const extra: Partial<SceneObject> = {
        transform: {
          x: typeof args.x === 'number' ? args.x : isRootLayer ? 0 : Math.round(proj.settings.width / 2),
          y: typeof args.y === 'number' ? args.y : isRootLayer ? 0 : Math.round(proj.settings.height / 2),
          width: typeof args.width === 'number' ? args.width : isRootLayer ? 0 : 32,
          height: typeof args.height === 'number' ? args.height : isRootLayer ? 0 : 32,
          rotation: typeof args.rotation === 'number' ? args.rotation : 0,
          scaleX: typeof args.scaleX === 'number' ? args.scaleX : 1,
          scaleY: typeof args.scaleY === 'number' ? args.scaleY : 1,
          skewX: 0,
          skewY: 0,
          pivotX: isRootLayer ? 0 : 0.5,
          pivotY: isRootLayer ? 0 : 0.5,
        },
      };

      if (kind === 'shape') {
        extra.shapeType = (typeof args.shapeType === 'string' ? args.shapeType : 'rect') as ShapeType;
        extra.fillColor = sanitizeHex(args.fillColor, '#8b79ff');
        extra.strokeColor = sanitizeHex(args.strokeColor, '#ffffff');
        extra.strokeWidth = typeof args.strokeWidth === 'number' ? args.strokeWidth : 1;
      } else if (kind === 'text') {
        extra.textContent = typeof args.text === 'string' ? args.text.slice(0, 200) : 'PIXEL';
        extra.fontSize = clamp(typeof args.fontSize === 'number' ? args.fontSize : 12, 4, 128);
        extra.fontFamily = typeof args.fontFamily === 'string' ? args.fontFamily : 'monospace';
        extra.fillColor = sanitizeHex(args.fillColor, '#f2f2f2');
      } else if (kind === 'gradient') {
        const c1 = sanitizeHex(args.colorStart, '#262b44');
        const c2 = sanitizeHex(args.colorEnd, '#68386c');
        extra.gradient = {
          type: args.gradientType === 'radial' || args.gradientType === 'conic' ? args.gradientType : 'linear',
          angle: typeof args.angle === 'number' ? args.angle : 180,
          repeatMode: 'pad',
          stops: [
            { offset: 0, color: c1 },
            { offset: 1, color: c2 },
          ],
        };
      } else if (kind === 'light2d') {
        extra.light2d = {
          lightType: args.lightType === 'directional' ? 'directional' : 'point',
          color: sanitizeHex(args.color, '#feae34'),
          intensity: clamp(typeof args.intensity === 'number' ? args.intensity : 1.4, 0, 5),
          height: 30,
          range: clamp(typeof args.range === 'number' ? args.range : 90, 5, 1000),
          attenuation: 1.4,
          castShadows: false,
        };
      } else if (kind === 'particle') {
        const presetName = typeof args.preset === 'string' ? args.preset : 'fire';
        const presetColor = sanitizeHex(args.color, presetName === 'magic' ? '#8b79ff' : presetName === 'snow' ? '#ffffff' : '#feae34');
        extra.particle = {
          preset: (['fire', 'smoke', 'sparks', 'rain', 'snow', 'magic', 'dust', 'custom'].includes(presetName)
            ? presetName
            : 'fire') as ParticleEmitterConfig['preset'],
          emissionRate: clamp(typeof args.emissionRate === 'number' ? args.emissionRate : 18, 1, 200),
          lifetime: 1.4,
          velocity: 26,
          direction: -90,
          spread: 35,
          gravity: presetName === 'sparks' || presetName === 'rain' ? 32 : -14,
          size: 2.5,
          sizeVariation: 1,
          color: presetColor,
          colorEnd: sanitizeHex(args.colorEnd, '#e43b44'),
          colorVariation: 0.2,
          opacity: 0.9,
          rotationSpeed: 0,
          maxParticles: 60,
        };
      } else if (kind === 'camera2d') {
        extra.camera2d = {
          zoom: clamp(typeof args.zoom === 'number' ? args.zoom : 1, 0.1, 10),
          frameWidth: typeof args.width === 'number' ? args.width : proj.settings.width,
          frameHeight: typeof args.height === 'number' ? args.height : proj.settings.height,
          active: true,
        };
      } else if (kind === 'model3d') {
        const preset = args.proceduralPreset === 'mecha' || args.proceduralPreset === 'crystal' ? args.proceduralPreset : 'knight';
        extra.model3d = {
          sourceType: `procedural-${preset}`,
          proceduralPreset: preset,
          color: sanitizeHex(args.color, '#8b79ff'),
          roughness: 0.45,
          metalness: 0.55,
          opacity: 1,
          wireframe: false,
          position3D: [0, 0, 0],
          rotation3D: [0, 0, 0],
          scale3D: [1, 1, 1],
          selectedAnimationIndex: 0,
        };
      }

      proj.objects[id] = createNode(id, name, kind, parentId, zOrder, extra);
      linkHierarchy(proj.objects, proj.rootIds);
      proj.settings.updatedAt = Date.now();
      return {
        project: proj,
        changed: true,
        summary: `Created ${kind} "${name}" (id: ${id}).`,
        data: { objectId: id, kind, parentId },
      };
    }

    case 'update_transform': {
      const objectId = typeof args.objectId === 'string' ? args.objectId : '';
      const obj = proj.objects[objectId];
      if (!obj) throw new Error(`Object "${objectId}" not found.`);

      const tPatch: Partial<Transform2D> = {};
      for (const key of ['x', 'y', 'width', 'height', 'rotation', 'scaleX', 'scaleY', 'skewX', 'skewY', 'pivotX', 'pivotY'] as const) {
        if (typeof args[key] === 'number' && Number.isFinite(args[key] as number)) {
          tPatch[key] = args[key] as number;
        }
      }
      obj.transform = { ...obj.transform, ...tPatch };
      if (typeof args.name === 'string' && args.name.trim()) obj.name = args.name.trim().slice(0, 64);
      if (typeof args.visible === 'boolean') obj.visible = args.visible;
      if (typeof args.opacity === 'number') obj.opacity = clamp(args.opacity, 0, 1);
      if (typeof args.zOrder === 'number') obj.zOrder = Math.round(args.zOrder);
      if (typeof args.blendMode === 'string') obj.blendMode = args.blendMode as BlendMode;
      if (typeof args.parentId === 'string' && args.parentId !== obj.id && proj.objects[args.parentId]) {
        obj.parentId = args.parentId;
        linkHierarchy(proj.objects, proj.rootIds);
      }

      proj.settings.updatedAt = Date.now();
      return {
        project: proj,
        changed: true,
        summary: `Updated "${obj.name}" (${obj.id}).`,
        data: { objectId: obj.id, transform: obj.transform },
      };
    }

    case 'create_bone': {
      const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim().slice(0, 48) : 'Bone';
      const parentId = resolveParentId(proj, typeof args.parentId === 'string' ? args.parentId : undefined);
      const id = makeId('bone');
      const length = clamp(typeof args.length === 'number' ? args.length : 16, 2, 512);
      const x = typeof args.x === 'number' ? args.x : 0;
      const y = typeof args.y === 'number' ? args.y : 0;
      const rotation = typeof args.rotation === 'number' ? args.rotation : 0;
      const attachedObjectIds = Array.isArray(args.attachObjectIds)
        ? args.attachObjectIds.filter((oid): oid is string => typeof oid === 'string' && Boolean(proj.objects[oid]))
        : [];

      const zOrder = Object.keys(proj.objects).length;
      proj.objects[id] = createNode(id, name, 'bone', parentId, zOrder, {
        transform: {
          x,
          y,
          rotation,
          scaleX: 1,
          scaleY: 1,
          skewX: 0,
          skewY: 0,
          width: length,
          height: length,
          pivotX: 0.5,
          pivotY: 0.5,
        },
        bone: {
          length,
          restX: x,
          restY: y,
          restRotation: rotation,
          restLength: length,
          ikTargetEnabled: Boolean(args.ikTargetEnabled),
          ikTargetX: typeof args.ikTargetX === 'number' ? args.ikTargetX : 64,
          ikTargetY: typeof args.ikTargetY === 'number' ? args.ikTargetY : 64,
          ikChainLength: args.ikTargetEnabled ? 2 : 1,
          ikBendDirection: args.ikBendDirection === -1 ? -1 : 1,
          attachedObjectIds,
        },
      });

      for (const attId of attachedObjectIds) {
        if (proj.objects[attId]) proj.objects[attId].parentId = id;
      }

      linkHierarchy(proj.objects, proj.rootIds);
      proj.settings.updatedAt = Date.now();
      return {
        project: proj,
        changed: true,
        summary: `Created bone "${name}" (id: ${id}, length: ${length}).`,
        data: { boneId: id, parentId },
      };
    }

    case 'solve_bone_ik': {
      const boneId = typeof args.boneId === 'string' ? args.boneId : '';
      const effector = proj.objects[boneId];
      if (!effector || effector.kind !== 'bone' || !effector.bone) {
        throw new Error(`Bone "${boneId}" not found.`);
      }
      const targetX = typeof args.targetX === 'number' ? args.targetX : effector.bone.ikTargetX;
      const targetY = typeof args.targetY === 'number' ? args.targetY : effector.bone.ikTargetY;
      effector.bone.ikTargetEnabled = true;
      effector.bone.ikTargetX = targetX;
      effector.bone.ikTargetY = targetY;
      if (args.bendDirection === 1 || args.bendDirection === -1) {
        effector.bone.ikBendDirection = args.bendDirection;
      }

      const parentBone = effector.parentId ? proj.objects[effector.parentId] : undefined;
      if (parentBone && parentBone.kind === 'bone' && parentBone.bone) {
        const segRoot = getWorldTransform(parentBone, proj.objects);
        const solved = solveTwoBoneIkMath(
          segRoot.x,
          segRoot.y,
          parentBone.bone.length,
          effector.bone.length,
          targetX,
          targetY,
          effector.bone.ikBendDirection
        );
        const grandParentRot = segRoot.rotation - parentBone.transform.rotation;
        parentBone.transform.rotation = solved.angle1WorldDeg - grandParentRot;
        effector.transform.rotation = solved.angle2LocalDeg;
      }

      proj.settings.updatedAt = Date.now();
      return {
        project: proj,
        changed: true,
        summary: `Solved Two-Bone IK on "${effector.name}" toward (${targetX}, ${targetY}).`,
        data: { boneId: effector.id, targetX, targetY, effectorRotation: effector.transform.rotation },
      };
    }

    case 'apply_pixel_shader': {
      const objectId = typeof args.objectId === 'string' ? args.objectId : '';
      const obj = proj.objects[objectId];
      if (!obj) throw new Error(`Object "${objectId}" not found.`);

      const patch: Partial<PixelShaderSettings> = {};
      if (typeof args.preset === 'string' && SHADER_PRESETS[args.preset]) {
        Object.assign(patch, SHADER_PRESETS[args.preset]);
      }

      if (typeof args.enabled === 'boolean') patch.enabled = args.enabled;
      else if (Object.keys(patch).length === 0) patch.enabled = true;

      if (typeof args.pixelSize === 'number') {
        patch.pixelationEnabled = true;
        patch.pixelSize = clamp(Math.round(args.pixelSize), 1, 32);
      }
      if (typeof args.paletteId === 'string') {
        patch.indexationEnabled = true;
        patch.paletteId = args.paletteId;
      }
      if (Array.isArray(args.customPalette)) {
        patch.indexationEnabled = true;
        patch.paletteId = 'custom';
        patch.customPalette = args.customPalette.map((c) => sanitizeHex(c, '#ffffff')).slice(0, 64);
      }
      if (typeof args.ditherAlgorithm === 'string') {
        patch.ditheringEnabled = args.ditherAlgorithm !== 'none';
        patch.ditherAlgorithm = args.ditherAlgorithm as DitherAlgorithm;
      }
      if (typeof args.ditherAmount === 'number') patch.ditherAmount = clamp(args.ditherAmount, 0, 1);
      if (typeof args.outerOutline === 'boolean') {
        patch.outlineEnabled = true;
        patch.outerOutline = args.outerOutline;
      }
      if (typeof args.innerOutline === 'boolean') {
        patch.outlineEnabled = true;
        patch.innerOutline = args.innerOutline;
      }
      if (typeof args.outlineColor === 'string') patch.outlineColor = sanitizeHex(args.outlineColor, '#181425');
      if (typeof args.outlineThickness === 'number') patch.outlineThickness = clamp(Math.round(args.outlineThickness), 1, 4);
      if (typeof args.brightness === 'number') {
        patch.colorAdjustEnabled = true;
        patch.brightness = clamp(args.brightness, -100, 100);
      }
      if (typeof args.contrast === 'number') {
        patch.colorAdjustEnabled = true;
        patch.contrast = clamp(args.contrast, -100, 100);
      }
      if (typeof args.saturation === 'number') {
        patch.colorAdjustEnabled = true;
        patch.saturation = clamp(args.saturation, -100, 100);
      }
      if (typeof args.waterDistortion === 'number') patch.waterDistortion = clamp(args.waterDistortion, 0, 1);
      if (typeof args.shockwaveDistortion === 'number') patch.shockwaveDistortion = clamp(args.shockwaveDistortion, 0, 1);
      if (typeof args.colorCyclingSpeed === 'number') patch.colorCyclingSpeed = clamp(args.colorCyclingSpeed, 0, 10);
      if (typeof args.pixelPolish === 'boolean') patch.pixelPolish = args.pixelPolish;

      obj.shader = { ...obj.shader, ...patch };
      proj.settings.updatedAt = Date.now();
      return {
        project: proj,
        changed: true,
        summary: `Applied pixel shader settings to "${obj.name}" (enabled=${obj.shader.enabled}, pixelSize=${obj.shader.pixelSize}).`,
        data: { objectId: obj.id, shader: obj.shader },
      };
    }

    case 'create_animation': {
      const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim().slice(0, 64) : `Clip ${proj.animations.length + 1}`;
      const clip: AnimationClip = {
        id: makeId('anim'),
        name,
        folder: typeof args.folder === 'string' ? args.folder : 'AI Clips',
        durationFrames: clamp(Math.round(typeof args.durationFrames === 'number' ? args.durationFrames : 24), 2, 600),
        fps: clamp(Math.round(typeof args.fps === 'number' ? args.fps : proj.settings.fps), 1, 60),
        loop: typeof args.loop === 'boolean' ? args.loop : true,
        tracks: [],
      };
      proj.animations.push(clip);
      proj.activeAnimationId = clip.id;
      proj.settings.updatedAt = Date.now();
      return {
        project: proj,
        changed: true,
        summary: `Created animation clip "${clip.name}" (${clip.durationFrames} frames @ ${clip.fps} FPS).`,
        data: { animationId: clip.id, clip },
      };
    }

    case 'add_keyframe': {
      const objectId = typeof args.objectId === 'string' ? args.objectId : '';
      if (!proj.objects[objectId]) throw new Error(`Object "${objectId}" not found.`);
      const animId = typeof args.animationId === 'string' ? args.animationId : proj.activeAnimationId;
      const clip = proj.animations.find((a) => a.id === animId) ?? proj.animations[0];
      if (!clip) throw new Error('No animation clip available.');

      const prop = (typeof args.property === 'string' ? args.property : 'rotation') as AnimatableProperty;
      const frame = clamp(Math.round(typeof args.frame === 'number' ? args.frame : 0), 0, clip.durationFrames);
      const value = typeof args.value === 'number' && Number.isFinite(args.value) ? args.value : 0;
      const easing = (typeof args.easing === 'string' ? args.easing : 'ease-in-out') as EasingType;

      let track = clip.tracks.find((t) => t.objectId === objectId && t.property === prop);
      if (!track) {
        track = { id: makeId('tr'), objectId, property: prop, keyframes: [] };
        clip.tracks.push(track);
      }

      const existing = track.keyframes.find((k) => k.frame === frame);
      if (existing) {
        existing.value = value;
        existing.easing = easing;
      } else {
        track.keyframes.push({ id: makeId('kf'), frame, value, easing });
        track.keyframes.sort((a, b) => a.frame - b.frame);
      }

      proj.settings.updatedAt = Date.now();
      return {
        project: proj,
        changed: true,
        summary: `Set keyframe on "${proj.objects[objectId].name}" (${prop} = ${value} @ F${frame}) in "${clip.name}".`,
        data: { animationId: clip.id, trackId: track.id, frame, value },
      };
    }

    case 'delete_object': {
      const objectId = typeof args.objectId === 'string' ? args.objectId : '';
      if (!proj.objects[objectId]) throw new Error(`Object "${objectId}" not found.`);
      const toDelete = new Set<string>();
      const collect = (id: string) => {
        toDelete.add(id);
        for (const cid of proj.objects[id]?.childrenIds ?? []) collect(cid);
      };
      collect(objectId);
      for (const id of toDelete) delete proj.objects[id];
      for (const clip of proj.animations) {
        clip.tracks = clip.tracks.filter((t) => !toDelete.has(t.objectId));
      }
      linkHierarchy(proj.objects, proj.rootIds);
      proj.settings.updatedAt = Date.now();
      return {
        project: proj,
        changed: true,
        summary: `Deleted object "${objectId}" (${toDelete.size} node(s) removed).`,
        data: { deletedIds: Array.from(toDelete) },
      };
    }

    default:
      throw new Error(`Unknown MCP tool: ${toolName}`);
  }
}
