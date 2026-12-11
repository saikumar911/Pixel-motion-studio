import type {
  AnimationClip,
  PaletteData,
  PixelMotionProject,
  PixelShaderSettings,
  ProjectSettings,
  Scene3DSettings,
  SceneObject,
  SceneObjectKind,
  Transform2D,
} from '../types/studio';
import { createDefaultShaderSettings } from './pixelPipeline';
import { PARTICLE_PRESETS } from './particles';
import { createMeshGrid } from './math';

export const BUILTIN_PALETTES: PaletteData[] = [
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

export const SHADER_PRESETS: Array<{ id: string; name: string; patch: Partial<PixelShaderSettings> }> = [
  {
    id: 'retro-dither',
    name: 'Retro Bayer 4×4 + Index',
    patch: {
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
  },
  {
    id: 'gameboy-lcd',
    name: 'Handheld 4-Tone LCD',
    patch: {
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
  },
  {
    id: 'crisp-sprite',
    name: 'Crisp Sprite + Outline',
    patch: {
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
  },
  {
    id: 'water-shimmer',
    name: 'Water Distortion + Color Cycle',
    patch: {
      enabled: true,
      waterDistortion: 0.55,
      colorCyclingSpeed: 3.5,
      ditheringEnabled: true,
      ditherAlgorithm: 'hline',
      ditherAmount: 0.25,
    },
  },
];

export const ANIMATION_PRESET_NAMES = ['Idle', 'Walk', 'Run', 'Jump', 'Attack', 'Death'] as const;

export function createDefault3DSettings(): Scene3DSettings {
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

export function createBaseTransform(partial?: Partial<Transform2D>): Transform2D {
  return {
    x: 64,
    y: 64,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    skewX: 0,
    skewY: 0,
    width: 32,
    height: 32,
    pivotX: 0.5,
    pivotY: 0.5,
    ...partial,
  };
}

export function createSceneObject(
  id: string,
  name: string,
  kind: SceneObjectKind,
  parentId: string | null,
  zOrder: number,
  extra?: Partial<SceneObject>
): SceneObject {
  const isContainer = kind === 'layer2d' || kind === 'layer3d' || kind === 'container';
  const transform = isContainer
    ? createBaseTransform({ x: 0, y: 0, width: 0, height: 0, pivotX: 0, pivotY: 0, ...extra?.transform })
    : createBaseTransform(extra?.transform);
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
    transform,
    restTransform: { ...transform },
    shader: createDefaultShaderSettings(),
    ...extra,
  };
}

function paintPixelGrid(width: number, height: number, drawFn: (ctx: CanvasRenderingContext2D) => void): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  drawFn(ctx);
  return canvas.toDataURL('image/png');
}

function makeKnightTorsoSprite(): string {
  return paintPixelGrid(28, 32, (ctx) => {
    // Cape shadow
    ctx.fillStyle = '#68386c';
    ctx.fillRect(4, 6, 20, 22);
    // Steel armor chest
    ctx.fillStyle = '#5a6988';
    ctx.fillRect(6, 5, 16, 18);
    ctx.fillStyle = '#8b9bb4';
    ctx.fillRect(7, 6, 14, 14);
    ctx.fillStyle = '#c0cbdc';
    ctx.fillRect(9, 7, 6, 10);
    // Belt & gold buckle
    ctx.fillStyle = '#733e39';
    ctx.fillRect(6, 21, 16, 4);
    ctx.fillStyle = '#feae34';
    ctx.fillRect(12, 21, 4, 4);
    // Emblem
    ctx.fillStyle = '#8b79ff';
    ctx.fillRect(12, 10, 4, 5);
    // Outline accents
    ctx.fillStyle = '#181425';
    ctx.fillRect(6, 4, 16, 1);
    ctx.fillRect(5, 5, 1, 20);
    ctx.fillRect(22, 5, 1, 20);
  });
}

function makeKnightHeadSprite(): string {
  return paintPixelGrid(24, 24, (ctx) => {
    // Plume
    ctx.fillStyle = '#e43b44';
    ctx.fillRect(8, 1, 8, 4);
    ctx.fillStyle = '#f77622';
    ctx.fillRect(10, 2, 5, 2);
    // Helmet dome
    ctx.fillStyle = '#5a6988';
    ctx.fillRect(5, 5, 14, 14);
    ctx.fillStyle = '#8b9bb4';
    ctx.fillRect(6, 6, 12, 10);
    ctx.fillStyle = '#c0cbdc';
    ctx.fillRect(8, 7, 5, 4);
    // Visor slit + glowing eye
    ctx.fillStyle = '#181425';
    ctx.fillRect(7, 11, 11, 3);
    ctx.fillStyle = '#38c9b0';
    ctx.fillRect(12, 12, 4, 1);
    // Chin guard
    ctx.fillStyle = '#3a4466';
    ctx.fillRect(6, 15, 12, 4);
  });
}

function makeSwordArmSprite(): string {
  return paintPixelGrid(36, 16, (ctx) => {
    // Gauntlet
    ctx.fillStyle = '#5a6988';
    ctx.fillRect(2, 5, 8, 6);
    ctx.fillStyle = '#c0cbdc';
    ctx.fillRect(3, 6, 5, 3);
    // Crossguard
    ctx.fillStyle = '#feae34';
    ctx.fillRect(10, 3, 3, 10);
    // Blade
    ctx.fillStyle = '#c0cbdc';
    ctx.fillRect(13, 6, 18, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(13, 6, 17, 2);
    ctx.fillStyle = '#38c9b0';
    ctx.fillRect(14, 7, 8, 1);
    // Tip
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(31, 7, 3, 2);
  });
}

function makeShieldLegSprite(): string {
  return paintPixelGrid(14, 24, (ctx) => {
    ctx.fillStyle = '#3a4466';
    ctx.fillRect(3, 2, 8, 18);
    ctx.fillStyle = '#8b9bb4';
    ctx.fillRect(4, 3, 6, 14);
    ctx.fillStyle = '#5a6988';
    ctx.fillRect(2, 17, 10, 5);
    ctx.fillStyle = '#181425';
    ctx.fillRect(2, 21, 10, 2);
  });
}

function makeIslandShrineIllustration(): string {
  return paintPixelGrid(160, 160, (ctx) => {
    // Sunset gradient sky
    const sky = ctx.createLinearGradient(0, 0, 0, 110);
    sky.addColorStop(0, '#262b44');
    sky.addColorStop(0.55, '#68386c');
    sky.addColorStop(1, '#f77622');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 160, 160);

    // Sun disc
    ctx.fillStyle = '#fee761';
    ctx.beginPath();
    ctx.arc(112, 48, 20, 0, Math.PI * 2);
    ctx.fill();

    // Distant mountains
    ctx.fillStyle = '#3e2731';
    ctx.beginPath();
    ctx.moveTo(0, 102);
    ctx.lineTo(35, 68);
    ctx.lineTo(72, 92);
    ctx.lineTo(118, 60);
    ctx.lineTo(160, 96);
    ctx.lineTo(160, 115);
    ctx.lineTo(0, 115);
    ctx.closePath();
    ctx.fill();

    // Water lake
    const water = ctx.createLinearGradient(0, 105, 0, 160);
    water.addColorStop(0, '#124e89');
    water.addColorStop(1, '#193c3e');
    ctx.fillStyle = water;
    ctx.fillRect(0, 105, 160, 55);

    // Sun reflection in water
    ctx.fillStyle = '#feae34';
    for (let y = 110; y < 152; y += 5) {
      const w = Math.max(4, 24 - (y - 110) * 0.45);
      ctx.fillRect(112 - w / 2, y, w, 2);
    }

    // Floating shrine cliff & Torii gate
    ctx.fillStyle = '#265c42';
    ctx.beginPath();
    ctx.ellipse(54, 102, 34, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#63c74d';
    ctx.beginPath();
    ctx.ellipse(54, 99, 28, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Shrine pillars
    ctx.fillStyle = '#e43b44';
    ctx.fillRect(40, 62, 5, 36);
    ctx.fillRect(64, 62, 5, 36);
    ctx.fillStyle = '#a22633';
    ctx.fillRect(34, 58, 41, 5);
    ctx.fillRect(37, 68, 35, 4);
  });
}

export function createEmptyProject(config: {
  name: string;
  width: number;
  height: number;
  backgroundColor: string;
  transparentBackground: boolean;
  type: '2d' | '3d' | 'mixed';
  fps: number;
  pixelResolution: number;
  gridEnabled: boolean;
  gridSize: number;
}): PixelMotionProject {
  const now = Date.now();
  const settings: ProjectSettings = {
    id: `proj_${now}`,
    name: config.name || 'Untitled Project',
    type: config.type,
    width: config.width,
    height: config.height,
    backgroundColor: config.backgroundColor,
    transparentBackground: config.transparentBackground,
    fps: config.fps,
    pixelResolution: config.pixelResolution,
    gridEnabled: config.gridEnabled,
    gridSize: config.gridSize,
    pixelSnap: true,
    snapToGrid: false,
    showRulers: true,
    showAxisGuides: true,
    ambientLightColor: '#a9b8d4',
    ambientLightIntensity: 0.85,
    createdAt: now,
    updatedAt: now,
  };

  const layerId = 'layer_main';
  const canvasImgId = 'obj_canvas_paint';

  // Blank paintable layer sized to project
  const blankUrl = paintPixelGrid(config.width, config.height, () => {});

  const layerObj = createSceneObject(layerId, '2D Layer 1', 'layer2d', null, 0);
  const paintObj = createSceneObject(canvasImgId, 'Sprite Canvas', 'image', layerId, 1, {
    imageDataUrl: blankUrl,
    transform: createBaseTransform({
      x: config.width / 2,
      y: config.height / 2,
      width: config.width,
      height: config.height,
    }),
  });
  layerObj.childrenIds = [canvasImgId];

  const objects: Record<string, SceneObject> = {
    [layerId]: layerObj,
    [canvasImgId]: paintObj,
  };
  const rootIds = [layerId];

  if (config.type === '3d' || config.type === 'mixed') {
    const l3d = createSceneObject('layer_3d', '3D Stage', 'layer3d', null, 10);
    const model = createSceneObject('obj_model_3d', 'Mecha Model', 'model3d', 'layer_3d', 11, {
      model3d: {
        sourceType: 'procedural-mecha',
        proceduralPreset: 'mecha',
        color: '#8b79ff',
        roughness: 0.45,
        metalness: 0.55,
        opacity: 1,
        wireframe: false,
        position3D: [0, 0, 0],
        rotation3D: [0, 0, 0],
        scale3D: [1, 1, 1],
        selectedAnimationIndex: 0,
      },
    });
    l3d.childrenIds = ['obj_model_3d'];
    objects['layer_3d'] = l3d;
    objects['obj_model_3d'] = model;
    rootIds.push('layer_3d');
  }

  const idleClip: AnimationClip = {
    id: 'anim_idle',
    name: 'Idle',
    folder: 'Default',
    fps: config.fps,
    durationFrames: 24,
    loop: true,
    tracks: [],
  };

  return {
    version: '1.0.0',
    settings,
    rootIds,
    objects,
    animations: [idleClip],
    activeAnimationId: 'anim_idle',
    palettes: BUILTIN_PALETTES,
    scene3d: createDefault3DSettings(),
  };
}

export function createKnightDemoProject(): PixelMotionProject {
  const now = Date.now();
  const settings: ProjectSettings = {
    id: 'demo_knight_rig',
    name: 'Knight Rig & Combat',
    type: 'mixed',
    width: 128,
    height: 128,
    backgroundColor: '#1b1d28',
    transparentBackground: false,
    fps: 12,
    pixelResolution: 128,
    gridEnabled: true,
    gridSize: 8,
    pixelSnap: true,
    snapToGrid: false,
    showRulers: true,
    showAxisGuides: true,
    ambientLightColor: '#8d9fc9',
    ambientLightIntensity: 0.85,
    createdAt: now,
    updatedAt: now,
  };

  const layerBg = createSceneObject('layer_bg', 'Backdrop', 'layer2d', null, 0);
  const skyGrad = createSceneObject('obj_sky', 'Dungeon Backdrop', 'gradient', 'layer_bg', 1, {
    transform: createBaseTransform({ x: 64, y: 64, width: 128, height: 128 }),
    gradient: {
      type: 'linear',
      angle: 90,
      repeatMode: 'pad',
      stops: [
        { offset: 0, color: '#181425' },
        { offset: 0.72, color: '#262b44' },
        { offset: 1, color: '#3a4466' },
      ],
    },
  });
  const floorRect = createSceneObject('obj_floor', 'Stone Floor', 'shape', 'layer_bg', 2, {
    shapeType: 'rect',
    fillColor: '#3e2731',
    strokeColor: '#5a6988',
    strokeWidth: 1,
    transform: createBaseTransform({ x: 64, y: 112, width: 128, height: 32 }),
  });
  layerBg.childrenIds = ['obj_sky', 'obj_floor'];

  const layerRig = createSceneObject('layer_rig', 'Knight Skeleton & Mesh', 'layer2d', null, 5);

  // Bone hierarchy: Root Hip -> Spine -> Head, UpperArm -> Forearm (Two-Bone IK), LegL, LegR
  const boneHip = createSceneObject('bone_hip', 'Hip Root', 'bone', 'layer_rig', 6, {
    transform: createBaseTransform({ x: 60, y: 76, rotation: -90, width: 14, height: 14 }),
    bone: {
      length: 14,
      restX: 60,
      restY: 76,
      restRotation: -90,
      restLength: 14,
      ikTargetEnabled: false,
      ikTargetX: 60,
      ikTargetY: 62,
      ikChainLength: 1,
      ikBendDirection: 1,
      attachedObjectIds: ['img_torso'],
    },
  });

  const boneSpine = createSceneObject('bone_spine', 'Spine', 'bone', 'bone_hip', 7, {
    transform: createBaseTransform({ x: 14, y: 0, rotation: 0, width: 16, height: 16 }),
    bone: {
      length: 16,
      restX: 14,
      restY: 0,
      restRotation: 0,
      restLength: 16,
      ikTargetEnabled: false,
      ikTargetX: 60,
      ikTargetY: 46,
      ikChainLength: 1,
      ikBendDirection: 1,
      attachedObjectIds: [],
    },
  });

  const boneHead = createSceneObject('bone_head', 'Head Bone', 'bone', 'bone_spine', 8, {
    transform: createBaseTransform({ x: 16, y: 0, rotation: 2, width: 14, height: 14 }),
    bone: {
      length: 14,
      restX: 16,
      restY: 0,
      restRotation: 2,
      restLength: 14,
      ikTargetEnabled: false,
      ikTargetX: 60,
      ikTargetY: 32,
      ikChainLength: 1,
      ikBendDirection: 1,
      attachedObjectIds: ['img_head'],
    },
  });

  const boneUpperArm = createSceneObject('bone_arm_upper', 'Upper Arm', 'bone', 'bone_spine', 9, {
    transform: createBaseTransform({ x: 10, y: 6, rotation: 115, width: 14, height: 14 }),
    bone: {
      length: 14,
      restX: 10,
      restY: 6,
      restRotation: 115,
      restLength: 14,
      ikTargetEnabled: false,
      ikTargetX: 74,
      ikTargetY: 62,
      ikChainLength: 2,
      ikBendDirection: 1,
      attachedObjectIds: [],
    },
  });

  const boneForearm = createSceneObject('bone_arm_fore', 'Sword Forearm (IK)', 'bone', 'bone_arm_upper', 10, {
    transform: createBaseTransform({ x: 14, y: 0, rotation: -35, width: 16, height: 16 }),
    bone: {
      length: 16,
      restX: 14,
      restY: 0,
      restRotation: -35,
      restLength: 16,
      ikTargetEnabled: true,
      ikTargetX: 88,
      ikTargetY: 64,
      ikChainLength: 2,
      ikBendDirection: 1,
      attachedObjectIds: ['img_sword'],
    },
  });

  const boneLegL = createSceneObject('bone_leg_l', 'Left Leg', 'bone', 'bone_hip', 11, {
    transform: createBaseTransform({ x: 0, y: -5, rotation: 175, width: 18, height: 18 }),
    bone: {
      length: 18,
      restX: 0,
      restY: -5,
      restRotation: 175,
      restLength: 18,
      ikTargetEnabled: false,
      ikTargetX: 54,
      ikTargetY: 96,
      ikChainLength: 1,
      ikBendDirection: 1,
      attachedObjectIds: ['img_leg_l'],
    },
  });

  const boneLegR = createSceneObject('bone_leg_r', 'Right Leg', 'bone', 'bone_hip', 12, {
    transform: createBaseTransform({ x: 0, y: 5, rotation: 185, width: 18, height: 18 }),
    bone: {
      length: 18,
      restX: 0,
      restY: 5,
      restRotation: 185,
      restLength: 18,
      ikTargetEnabled: false,
      ikTargetX: 66,
      ikTargetY: 96,
      ikChainLength: 1,
      ikBendDirection: 1,
      attachedObjectIds: ['img_leg_r'],
    },
  });

  // Sprite parts attached to bones
  const imgLegL = createSceneObject('img_leg_l', 'Left Greave', 'image', 'bone_leg_l', 13, {
    imageDataUrl: makeShieldLegSprite(),
    transform: createBaseTransform({ x: 9, y: 0, rotation: -90, width: 14, height: 24 }),
  });
  const imgLegR = createSceneObject('img_leg_r', 'Right Greave', 'image', 'bone_leg_r', 14, {
    imageDataUrl: makeShieldLegSprite(),
    transform: createBaseTransform({ x: 9, y: 0, rotation: -90, width: 14, height: 24 }),
  });

  const torsoMesh = createMeshGrid(3, 3, 28, 32, 60, 66, [
    { id: 'bone_hip', startX: 60, startY: 76, endX: 60, endY: 62 },
    { id: 'bone_spine', startX: 60, startY: 62, endX: 60, endY: 46 },
  ]);

  const imgTorso = createSceneObject('img_torso', 'Knight Armor', 'image', 'bone_hip', 15, {
    imageDataUrl: makeKnightTorsoSprite(),
    transform: createBaseTransform({ x: 12, y: 0, rotation: 90, width: 28, height: 32 }),
    mesh: torsoMesh,
  });

  const imgHead = createSceneObject('img_head', 'Knight Helm', 'image', 'bone_head', 16, {
    imageDataUrl: makeKnightHeadSprite(),
    transform: createBaseTransform({ x: 6, y: 0, rotation: 88, width: 24, height: 24 }),
  });

  const imgSword = createSceneObject('img_sword', 'Runic Sword Arm', 'image', 'bone_arm_fore', 17, {
    imageDataUrl: makeSwordArmSprite(),
    transform: createBaseTransform({ x: 14, y: 0, rotation: 0, width: 36, height: 16, pivotX: 0.25, pivotY: 0.5 }),
  });

  boneHip.childrenIds = ['bone_spine', 'bone_leg_l', 'bone_leg_r', 'img_torso'];
  boneSpine.childrenIds = ['bone_head', 'bone_arm_upper'];
  boneHead.childrenIds = ['img_head'];
  boneUpperArm.childrenIds = ['bone_arm_fore'];
  boneForearm.childrenIds = ['img_sword'];
  boneLegL.childrenIds = ['img_leg_l'];
  boneLegR.childrenIds = ['img_leg_r'];
  layerRig.childrenIds = ['bone_hip'];

  // Atmospheric FX & Camera Layer
  const layerFx = createSceneObject('layer_fx', 'Lighting, FX & Camera', 'layer2d', null, 20);
  const torchParticles = createSceneObject('obj_torch_fire', 'Torch Flame', 'particle', 'layer_fx', 21, {
    transform: createBaseTransform({ x: 22, y: 82, width: 16, height: 16 }),
    particle: { ...PARTICLE_PRESETS.fire },
  });
  const torchLight = createSceneObject('obj_torch_light', 'Torch Point Light', 'light2d', 'layer_fx', 22, {
    transform: createBaseTransform({ x: 22, y: 78, width: 12, height: 12 }),
    light2d: {
      lightType: 'point',
      color: '#ffb703',
      intensity: 1.45,
      height: 22,
      range: 95,
      attenuation: 1.2,
      castShadows: false,
    },
  });
  const cam2d = createSceneObject('obj_cam_2d', 'Main Camera 2D', 'camera2d', 'layer_fx', 23, {
    transform: createBaseTransform({ x: 64, y: 64, width: 128, height: 128 }),
    camera2d: { zoom: 1, frameWidth: 128, frameHeight: 128, active: false },
  });
  const titleText = createSceneObject('obj_title', 'Zone Label', 'text', 'layer_fx', 24, {
    transform: createBaseTransform({ x: 64, y: 12, width: 100, height: 16 }),
    textContent: 'CITADEL KEEP',
    fontFamily: 'JetBrains Mono',
    fontSize: 8,
    textColor: '#ead4aa',
    textAlign: 'center',
  });
  layerFx.childrenIds = ['obj_torch_fire', 'obj_torch_light', 'obj_cam_2d', 'obj_title'];

  // 3D Reference Layer
  const layer3d = createSceneObject('layer_3d', '3D Stage', 'layer3d', null, 30);
  const model3d = createSceneObject('obj_model_3d', 'Knight Armor 3D', 'model3d', 'layer_3d', 31, {
    model3d: {
      sourceType: 'procedural-knight',
      proceduralPreset: 'knight',
      color: '#8b79ff',
      roughness: 0.4,
      metalness: 0.65,
      opacity: 1,
      wireframe: false,
      position3D: [0, 0, 0],
      rotation3D: [0, 0, 0],
      scale3D: [1, 1, 1],
      selectedAnimationIndex: 0,
    },
  });
  layer3d.childrenIds = ['obj_model_3d'];

  const idleAnim: AnimationClip = {
    id: 'anim_idle',
    name: 'Idle',
    folder: 'Combat',
    fps: 12,
    durationFrames: 24,
    loop: true,
    tracks: [
      {
        id: 't_hip_y',
        objectId: 'bone_hip',
        property: 'y',
        keyframes: [
          { id: 'k1', frame: 0, value: 76, easing: 'ease-in-out' },
          { id: 'k2', frame: 12, value: 78, easing: 'ease-in-out' },
          { id: 'k3', frame: 24, value: 76, easing: 'linear' },
        ],
      },
      {
        id: 't_arm_rot',
        objectId: 'bone_arm_upper',
        property: 'rotation',
        keyframes: [
          { id: 'k4', frame: 0, value: 115, easing: 'ease-in-out' },
          { id: 'k5', frame: 12, value: 124, easing: 'ease-in-out' },
          { id: 'k6', frame: 24, value: 115, easing: 'linear' },
        ],
      },
      {
        id: 't_fore_rot',
        objectId: 'bone_arm_fore',
        property: 'rotation',
        keyframes: [
          { id: 'k7', frame: 0, value: -35, easing: 'ease-in-out' },
          { id: 'k8', frame: 12, value: -45, easing: 'ease-in-out' },
          { id: 'k9', frame: 24, value: -35, easing: 'linear' },
        ],
      },
      {
        id: 't_head_rot',
        objectId: 'bone_head',
        property: 'rotation',
        keyframes: [
          { id: 'k10', frame: 0, value: 2, easing: 'ease-in-out' },
          { id: 'k11', frame: 12, value: -4, easing: 'ease-in-out' },
          { id: 'k12', frame: 24, value: 2, easing: 'linear' },
        ],
      },
    ],
  };

  const attackAnim: AnimationClip = {
    id: 'anim_attack',
    name: 'Attack',
    folder: 'Combat',
    fps: 12,
    durationFrames: 16,
    loop: true,
    tracks: [
      {
        id: 'ta_1',
        objectId: 'bone_arm_upper',
        property: 'rotation',
        keyframes: [
          { id: 'ka1', frame: 0, value: 145, easing: 'ease-out' },
          { id: 'ka2', frame: 5, value: 45, easing: 'ease-in-out' },
          { id: 'ka3', frame: 16, value: 145, easing: 'linear' },
        ],
      },
      {
        id: 'ta_2',
        objectId: 'bone_arm_fore',
        property: 'rotation',
        keyframes: [
          { id: 'ka4', frame: 0, value: -65, easing: 'ease-out' },
          { id: 'ka5', frame: 5, value: 12, easing: 'ease-in-out' },
          { id: 'ka6', frame: 16, value: -65, easing: 'linear' },
        ],
      },
      {
        id: 'ta_3',
        objectId: 'bone_spine',
        property: 'rotation',
        keyframes: [
          { id: 'ka7', frame: 0, value: -8, easing: 'ease-out' },
          { id: 'ka8', frame: 5, value: 14, easing: 'ease-in-out' },
          { id: 'ka9', frame: 16, value: -8, easing: 'linear' },
        ],
      },
    ],
  };

  const walkAnim: AnimationClip = {
    id: 'anim_walk',
    name: 'Walk',
    folder: 'Locomotion',
    fps: 12,
    durationFrames: 16,
    loop: true,
    tracks: [
      {
        id: 'tw_1',
        objectId: 'bone_leg_l',
        property: 'rotation',
        keyframes: [
          { id: 'kw1', frame: 0, value: 155, easing: 'ease-in-out' },
          { id: 'kw2', frame: 8, value: 205, easing: 'ease-in-out' },
          { id: 'kw3', frame: 16, value: 155, easing: 'linear' },
        ],
      },
      {
        id: 'tw_2',
        objectId: 'bone_leg_r',
        property: 'rotation',
        keyframes: [
          { id: 'kw4', frame: 0, value: 205, easing: 'ease-in-out' },
          { id: 'kw5', frame: 8, value: 155, easing: 'ease-in-out' },
          { id: 'kw6', frame: 16, value: 205, easing: 'linear' },
        ],
      },
      {
        id: 'tw_3',
        objectId: 'bone_hip',
        property: 'y',
        keyframes: [
          { id: 'kw7', frame: 0, value: 76, easing: 'ease-out' },
          { id: 'kw8', frame: 4, value: 73, easing: 'ease-in' },
          { id: 'kw9', frame: 8, value: 76, easing: 'ease-out' },
          { id: 'kw10', frame: 12, value: 73, easing: 'ease-in' },
          { id: 'kw11', frame: 16, value: 76, easing: 'linear' },
        ],
      },
    ],
  };

  return {
    version: '1.0.0',
    settings,
    rootIds: ['layer_bg', 'layer_rig', 'layer_fx', 'layer_3d'],
    objects: {
      layer_bg: layerBg,
      obj_sky: skyGrad,
      obj_floor: floorRect,
      layer_rig: layerRig,
      bone_hip: boneHip,
      bone_spine: boneSpine,
      bone_head: boneHead,
      bone_arm_upper: boneUpperArm,
      bone_arm_fore: boneForearm,
      bone_leg_l: boneLegL,
      bone_leg_r: boneLegR,
      img_leg_l: imgLegL,
      img_leg_r: imgLegR,
      img_torso: imgTorso,
      img_head: imgHead,
      img_sword: imgSword,
      layer_fx: layerFx,
      obj_torch_fire: torchParticles,
      obj_torch_light: torchLight,
      obj_cam_2d: cam2d,
      obj_title: titleText,
      layer_3d: layer3d,
      obj_model_3d: model3d,
    },
    animations: [idleAnim, walkAnim, attackAnim],
    activeAnimationId: 'anim_idle',
    palettes: BUILTIN_PALETTES,
    scene3d: createDefault3DSettings(),
  };
}

export function createShrineShaderDemoProject(): PixelMotionProject {
  const now = Date.now();
  const settings: ProjectSettings = {
    id: 'demo_shrine_shader',
    name: 'Island Shrine & Dither',
    type: '2d',
    width: 160,
    height: 160,
    backgroundColor: '#141414',
    transparentBackground: false,
    fps: 12,
    pixelResolution: 80,
    gridEnabled: false,
    gridSize: 8,
    pixelSnap: true,
    snapToGrid: false,
    showRulers: true,
    showAxisGuides: false,
    ambientLightColor: '#ffffff',
    ambientLightIntensity: 1,
    createdAt: now,
    updatedAt: now,
  };

  const layerMain = createSceneObject('layer_shrine', 'Shrine Composition', 'layer2d', null, 0);
  const shrineImg = createSceneObject('obj_shrine', 'Island Sunset Artwork', 'image', 'layer_shrine', 1, {
    imageDataUrl: makeIslandShrineIllustration(),
    transform: createBaseTransform({ x: 80, y: 80, width: 160, height: 160 }),
    shader: {
      ...createDefaultShaderSettings(),
      enabled: true,
      pixelationEnabled: true,
      pixelSize: 2,
      indexationEnabled: true,
      paletteId: 'endesga-32',
      ditheringEnabled: true,
      ditherAlgorithm: 'bayer4',
      ditherAmount: 0.45,
      waterDistortion: 0.25,
    },
  });
  const dustFx = createSceneObject('obj_dust', 'Sunset Dust', 'particle', 'layer_shrine', 2, {
    transform: createBaseTransform({ x: 80, y: 70, width: 16, height: 16 }),
    particle: { ...PARTICLE_PRESETS.dust },
  });
  layerMain.childrenIds = ['obj_shrine', 'obj_dust'];

  return {
    version: '1.0.0',
    settings,
    rootIds: ['layer_shrine'],
    objects: {
      layer_shrine: layerMain,
      obj_shrine: shrineImg,
      obj_dust: dustFx,
    },
    animations: [
      {
        id: 'anim_shimmer',
        name: 'Water Shimmer',
        folder: 'Environment',
        fps: 12,
        durationFrames: 24,
        loop: true,
        tracks: [],
      },
    ],
    activeAnimationId: 'anim_shimmer',
    palettes: BUILTIN_PALETTES,
    scene3d: createDefault3DSettings(),
  };
}

export function createMecha3DDemoProject(): PixelMotionProject {
  const base = createEmptyProject({
    name: 'Mecha 3D Turntable',
    width: 128,
    height: 128,
    backgroundColor: '#181920',
    transparentBackground: true,
    type: '3d',
    fps: 12,
    pixelResolution: 128,
    gridEnabled: true,
    gridSize: 8,
  });
  base.settings.id = 'demo_mecha_3d';
  return base;
}
