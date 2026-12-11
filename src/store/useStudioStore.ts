import { create } from 'zustand';
import type {
  AdvancedBrushSubTool,
  AnimatableProperty,
  AnimationClip,
  AppPreferences,
  ComparisonMode,
  EasingType,
  EditPoseMode,
  EyeStyle,
  HairStyle,
  Keyframe,
  MouthStyle,
  PaletteData,
  PixelMotionProject,
  PixelShaderSettings,
  Scene3DSettings,
  SceneObject,
  SceneObjectKind,
  ToolId,
  WorkspaceMode,
} from '../types/studio';
import {
  applyAdvancedBrushToContext,
  detectHeadSelection,
  findOpaquePixelBounds,
  getHeadFeatureAnchor,
} from '../engine/advancedBrush';
import {
  loadPreferences,
  saveAutosaveBackup,
  savePreferences,
  saveProjectToDB,
} from '../engine/persistence';
import {
  createBaseTransform,
  createEmptyProject,
  createKnightDemoProject,
  createMecha3DDemoProject,
  createSceneObject,
  createShrineShaderDemoProject,
} from '../engine/presets';
import { createMeshGrid, getBoneWorldSegment, solveTwoBoneIK } from '../engine/math';
import { PARTICLE_PRESETS } from '../engine/particles';

export interface StudioState {
  screen: 'home' | 'editor';
  project: PixelMotionProject | null;
  past: PixelMotionProject[];
  future: PixelMotionProject[];
  preferences: AppPreferences;

  // Workspace & View
  workspaceMode: WorkspaceMode;
  comparisonMode: ComparisonMode;
  splitPercent: number;
  zoom: number;
  panX: number;
  panY: number;
  cursorCanvasPos: { x: number; y: number } | null;

  // Selection & Tools
  activeTool: ToolId;
  selectedIds: string[];
  clipboardObjects: SceneObject[];
  foregroundColor: string;
  backgroundColor: string;
  recentColors: string[];
  activePaletteId: string;
  brushSize: number;
  brushOpacity: number;
  brushMirrorX: boolean;
  pixelPerfectBrush: boolean;
  preserveTransparency: boolean;
  bucketTolerance: number;
  bucketContiguous: boolean;
  selectionRect: { x: number; y: number; w: number; h: number } | null;
  selectionShape: 'rect' | 'ellipse' | null;
  advEyeStyle: EyeStyle;
  advMouthStyle: MouthStyle;
  advHairStyle: HairStyle;
  advBrushScale: number;

  // Animation & Rigging
  currentFrame: number;
  isPlaying: boolean;
  playbackSpeed: number;
  autoKeyframe: boolean;
  poseMode: EditPoseMode;
  timelineView: 'dopesheet' | 'graph';
  timelineZoom: number;
  copiedKeyframes: Array<{ property: AnimatableProperty; value: number; easing: EasingType }>;
  activeInspectorTab: 'transform' | 'draw' | 'shader' | 'rig';

  // Panel Geometry
  leftPanelWidth: number;
  rightPanelWidth: number;
  timelineHeight: number;
  leftPanelCollapsed: boolean;
  rightPanelCollapsed: boolean;
  timelineCollapsed: boolean;

  // Modals & Imported Staging
  newProjectOpen: boolean;
  importWizardOpen: boolean;
  pendingImportFiles: File[];
  exportOpen: boolean;
  settingsOpen: boolean;
  helpOpen: boolean;
  mcpModalOpen: boolean;
  toastMessage: string | null;

  // MCP Live Bridge (token held in JS memory only)
  mcpConnected: boolean;
  mcpWorkspaceId: string | null;
  mcpToken: string | null;
  mcpPairingCode: string | null;
  mcpActivityLog: Array<{ id: string; timestamp: number; tool: string; summary: string }>;
  lastMcpMutationAt: number;

  // Actions
  setToast: (msg: string | null) => void;
  updatePreferences: (patch: Partial<AppPreferences>) => void;
  openProject: (proj: PixelMotionProject, mode?: WorkspaceMode) => void;
  loadExampleProject: (key: 'knight' | 'mecha' | 'shrine') => void;
  closeProject: () => void;
  saveCurrentProject: () => Promise<void>;

  pushUndo: () => void;
  undo: () => void;
  redo: () => void;

  setWorkspaceMode: (mode: WorkspaceMode) => void;
  setComparisonMode: (mode: ComparisonMode) => void;
  setSplitPercent: (pct: number) => void;
  setZoom: (z: number) => void;
  setPan: (x: number, y: number) => void;
  centerCanvas: () => void;
  setCursorCanvasPos: (pos: { x: number; y: number } | null) => void;

  setActiveTool: (tool: ToolId) => void;
  selectObjects: (ids: string[], append?: boolean) => void;
  selectAll: () => void;
  setForegroundColor: (c: string) => void;
  setBackgroundColor: (c: string) => void;
  setActivePaletteId: (id: string) => void;
  swapColors: () => void;
  setBrushOptions: (
    patch: Partial<
      Pick<
        StudioState,
        'brushSize' | 'brushOpacity' | 'brushMirrorX' | 'pixelPerfectBrush' | 'preserveTransparency' | 'bucketTolerance' | 'bucketContiguous'
      >
    >
  ) => void;
  setSelectionRect: (rect: { x: number; y: number; w: number; h: number } | null, shape?: 'rect' | 'ellipse' | null) => void;
  setAdvancedBrushOptions: (
    patch: Partial<Pick<StudioState, 'advEyeStyle' | 'advMouthStyle' | 'advHairStyle' | 'advBrushScale'>>
  ) => void;
  applyAdvancedBrushOnHead: (subTool: AdvancedBrushSubTool) => Promise<boolean>;

  // Scene Graph CRUD
  addSceneNode: (kind: SceneObjectKind, parentId?: string | null, extra?: Partial<SceneObject>) => string;
  addDrawingLayerOnSelection: () => string;
  deleteSelectedObjects: () => void;
  duplicateSelectedObjects: () => void;
  copySelectedObjects: () => void;
  pasteClipboardObjects: () => void;
  groupSelectedObjects: () => void;
  renameObject: (id: string, name: string) => void;
  toggleObjectExpanded: (id: string) => void;
  toggleObjectVisible: (id: string) => void;
  toggleObjectLocked: (id: string) => void;
  reparentObject: (id: string, newParentId: string | null, index?: number) => void;
  updateObjectProps: (id: string, patch: Partial<SceneObject>, recordHistory?: boolean) => void;
  updateObjectTransform: (id: string, patch: Partial<SceneObject['transform']>, recordHistory?: boolean) => void;
  updateObjectShader: (id: string, patch: Partial<PixelShaderSettings>, recordHistory?: boolean) => void;
  updateProjectSettings: (patch: Partial<PixelMotionProject['settings']>) => void;
  updateScene3D: (patch: Partial<Scene3DSettings>) => void;

  // Rigging, IK & Mesh
  convertSelectedImageToMesh: (cols?: number, rows?: number) => void;
  moveBoneIKTarget: (boneId: string, targetX: number, targetY: number) => void;
  updateMeshVertexOffset: (objId: string, vertexId: string, dx: number, dy: number) => void;

  // Palettes
  addPalette: (pal: PaletteData) => void;
  updatePaletteColors: (paletteId: string, colors: string[]) => void;

  // Animation
  setCurrentFrame: (frame: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setPlaybackSpeed: (speed: number) => void;
  setAutoKeyframe: (on: boolean) => void;
  setPoseMode: (mode: EditPoseMode) => void;
  setTimelineView: (view: 'dopesheet' | 'graph') => void;
  setTimelineZoom: (z: number) => void;
  setActiveInspectorTab: (tab: 'transform' | 'draw' | 'shader' | 'rig') => void;

  setActiveAnimation: (id: string) => void;
  createAnimation: (name: string, folder?: string) => void;
  renameAnimation: (id: string, name: string) => void;
  duplicateAnimation: (id: string) => void;
  deleteAnimation: (id: string) => void;
  updateAnimationMeta: (id: string, patch: Partial<AnimationClip>) => void;
  addOrUpdateKeyframe: (objectId: string, property: AnimatableProperty, frame: number, value: number, easing?: EasingType) => void;
  deleteKeyframe: (trackId: string, keyframeId: string) => void;
  moveKeyframe: (trackId: string, keyframeId: string, newFrame: number, newValue?: number) => void;
  updateKeyframeEasing: (trackId: string, keyframeId: string, easing: EasingType) => void;
  copyKeyframesAtFrame: (frame: number) => void;
  pasteKeyframesAtFrame: (frame: number) => void;

  // Panels & Modals
  setPanelLayout: (patch: Partial<Pick<StudioState, 'leftPanelWidth' | 'rightPanelWidth' | 'timelineHeight' | 'leftPanelCollapsed' | 'rightPanelCollapsed' | 'timelineCollapsed'>>) => void;
  setModal: (key: 'newProjectOpen' | 'importWizardOpen' | 'exportOpen' | 'settingsOpen' | 'helpOpen' | 'mcpModalOpen', open: boolean) => void;
  setPendingImportFiles: (files: File[]) => void;

  // MCP Bridge Actions
  setMcpSession: (
    patch: Partial<Pick<StudioState, 'mcpConnected' | 'mcpWorkspaceId' | 'mcpToken' | 'mcpPairingCode' | 'mcpActivityLog'>>
  ) => void;
  applyRemoteMcpProject: (proj: PixelMotionProject, activity?: { id: string; timestamp: number; tool: string; summary: string }) => void;
}

function cloneProject(p: PixelMotionProject): PixelMotionProject {
  return JSON.parse(JSON.stringify(p)) as PixelMotionProject;
}

export const useStudioStore = create<StudioState>((set, get) => ({
  screen: 'home',
  project: null,
  past: [],
  future: [],
  preferences: loadPreferences(),

  workspaceMode: '2d',
  comparisonMode: 'edited',
  splitPercent: 50,
  zoom: 4,
  panX: 0,
  panY: 0,
  cursorCanvasPos: null,

  activeTool: 'select',
  selectedIds: [],
  clipboardObjects: [],
  foregroundColor: '#ffffff',
  backgroundColor: '#141414',
  recentColors: ['#ffffff', '#141414', '#8b79ff', '#38c9b0', '#ffb703', '#ef476f', '#0099db', '#ead4aa'],
  activePaletteId: 'endesga-32',
  brushSize: 1,
  brushOpacity: 1,
  brushMirrorX: false,
  pixelPerfectBrush: true,
  preserveTransparency: false,
  bucketTolerance: 16,
  bucketContiguous: true,
  selectionRect: null,
  selectionShape: null,
  advEyeStyle: 'knight-glow',
  advMouthStyle: 'smile',
  advHairStyle: 'spiky',
  advBrushScale: 1,

  currentFrame: 0,
  isPlaying: false,
  playbackSpeed: 1,
  autoKeyframe: false,
  poseMode: 'pose',
  timelineView: 'dopesheet',
  timelineZoom: 1,
  copiedKeyframes: [],
  activeInspectorTab: 'transform',

  leftPanelWidth: 256,
  rightPanelWidth: 312,
  timelineHeight: 224,
  leftPanelCollapsed: false,
  rightPanelCollapsed: false,
  timelineCollapsed: false,

  newProjectOpen: false,
  importWizardOpen: false,
  pendingImportFiles: [],
  exportOpen: false,
  settingsOpen: false,
  helpOpen: false,
  mcpModalOpen: false,
  toastMessage: null,

  mcpConnected: false,
  mcpWorkspaceId: null,
  mcpToken: null,
  mcpPairingCode: null,
  mcpActivityLog: [],
  lastMcpMutationAt: 0,

  setToast: (msg) => set({ toastMessage: msg }),

  updatePreferences: (patch) => {
    const next = { ...get().preferences, ...patch };
    savePreferences(next);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', next.theme === 'dark');
    }
    set({ preferences: next });
  },

  openProject: (proj, mode) => {
    const objs = Object.values(proj.objects);
    const firstSelectable =
      objs.find((o) => o.kind === 'bone' && o.bone?.ikTargetEnabled)?.id ||
      objs.find((o) => o.kind === 'image' || o.kind === 'animated-image')?.id ||
      objs.find((o) => o.kind !== 'layer2d' && o.kind !== 'layer3d')?.id ||
      proj.rootIds[0] ||
      '';
    const useMode = mode ?? (proj.settings.type === '3d' ? '3d' : '2d');
    const idealZoom = proj.settings.width <= 64 ? 6 : proj.settings.width <= 160 ? 3.5 : proj.settings.width <= 512 ? 1.5 : 0.6;
    set({
      screen: 'editor',
      project: cloneProject(proj),
      past: [],
      future: [],
      selectedIds: firstSelectable ? [firstSelectable] : [],
      currentFrame: 0,
      isPlaying: false,
      workspaceMode: useMode,
      zoom: idealZoom,
      panX: 0,
      panY: 0,
      newProjectOpen: false,
    });
  },

  loadExampleProject: (key) => {
    if (key === 'knight') get().openProject(createKnightDemoProject(), '2d');
    else if (key === 'mecha') get().openProject(createMecha3DDemoProject(), '3d');
    else get().openProject(createShrineShaderDemoProject(), '2d');
  },

  closeProject: () => set({ screen: 'home', project: null, isPlaying: false, selectedIds: [] }),

  saveCurrentProject: async () => {
    const proj = get().project;
    if (!proj) return;
    await saveProjectToDB(proj);
    await saveAutosaveBackup(proj);
    set({ toastMessage: `Saved "${proj.settings.name}" to local library` });
    setTimeout(() => {
      if (get().toastMessage?.startsWith('Saved')) set({ toastMessage: null });
    }, 2200);
  },

  pushUndo: () => {
    const { project, past } = get();
    if (!project) return;
    const nextPast = [...past.slice(-39), cloneProject(project)];
    set({ past: nextPast, future: [] });
  },

  undo: () => {
    const { past, future, project } = get();
    if (past.length === 0 || !project) return;
    const prev = past[past.length - 1];
    set({
      project: prev,
      past: past.slice(0, -1),
      future: [cloneProject(project), ...future.slice(0, 39)],
    });
  },

  redo: () => {
    const { past, future, project } = get();
    if (future.length === 0 || !project) return;
    const next = future[0];
    set({
      project: next,
      past: [...past, cloneProject(project)],
      future: future.slice(1),
    });
  },

  setWorkspaceMode: (mode) => set({ workspaceMode: mode }),
  setComparisonMode: (mode) => set({ comparisonMode: mode }),
  setSplitPercent: (pct) => set({ splitPercent: Math.max(5, Math.min(95, pct)) }),
  setZoom: (z) => set({ zoom: Math.max(0.25, Math.min(24, z)) }),
  setPan: (x, y) => set({ panX: x, panY: y }),
  centerCanvas: () => {
    const p = get().project;
    const z = p ? (p.settings.width <= 64 ? 6 : p.settings.width <= 160 ? 3.5 : p.settings.width <= 512 ? 1.5 : 0.6) : 3;
    set({ panX: 0, panY: 0, zoom: z });
  },
  setCursorCanvasPos: (pos) => set({ cursorCanvasPos: pos }),

  setActiveTool: (tool) =>
    set((s) => {
      const isDraw =
        tool === 'pencil' ||
        tool === 'eraser' ||
        tool === 'bucket' ||
        tool === 'eyedropper' ||
        tool === 'adv-eyes' ||
        tool === 'adv-mouth' ||
        tool === 'adv-hair';
      if (isDraw) {
        return { activeTool: tool, activeInspectorTab: 'draw', rightPanelCollapsed: false };
      }
      const isTransform =
        tool === 'select' || tool === 'move' || tool === 'rotate' || tool === 'scale' || tool === 'transform';
      if (isTransform && s.activeInspectorTab === 'draw') {
        return { activeTool: tool, activeInspectorTab: 'transform' };
      }
      return { activeTool: tool };
    }),
  selectObjects: (ids, append = false) =>
    set((s) => {
      if (!append) return { selectedIds: ids };
      const merged = new Set([...s.selectedIds, ...ids]);
      return { selectedIds: Array.from(merged) };
    }),
  selectAll: () => {
    const p = get().project;
    if (!p) return;
    const ids = Object.values(p.objects)
      .filter((o) => o.kind !== 'layer2d' && o.kind !== 'layer3d' && !o.locked)
      .map((o) => o.id);
    set({ selectedIds: ids });
  },
  setForegroundColor: (c) =>
    set((s) => {
      const normalized = c.trim().toLowerCase();
      const nextRecent = [normalized, ...s.recentColors.filter((item) => item.toLowerCase() !== normalized)].slice(0, 12);
      return { foregroundColor: normalized, recentColors: nextRecent };
    }),
  setBackgroundColor: (c) => set({ backgroundColor: c.trim().toLowerCase() }),
  setActivePaletteId: (id) => set({ activePaletteId: id }),
  swapColors: () => set((s) => ({ foregroundColor: s.backgroundColor, backgroundColor: s.foregroundColor })),
  setBrushOptions: (patch) => set((s) => ({ ...s, ...patch })),
  setSelectionRect: (rect, shape = null) => set({ selectionRect: rect, selectionShape: rect ? shape ?? 'rect' : null }),
  setAdvancedBrushOptions: (patch) => set((s) => ({ ...s, ...patch })),

  applyAdvancedBrushOnHead: async (subTool) => {
    const state = get();
    if (!state.project) return false;
    const headInfo = detectHeadSelection(
      state.project,
      state.selectedIds,
      state.selectionRect,
      state.selectionShape,
      state.currentFrame,
      state.poseMode
    );
    if (!headInfo.isHead) {
      set({ toastMessage: 'Select a head/helm part, circle shape, or draw an elliptical selection first.' });
      return false;
    }

    let targetId = headInfo.targetId;
    const selectedObj = state.selectedIds[0] ? state.project.objects[state.selectedIds[0]] : undefined;
    if (!targetId || (selectedObj && selectedObj.kind === 'shape')) {
      targetId = state.addDrawingLayerOnSelection();
    }

    const latest = get();
    const target = latest.project?.objects[targetId];
    if (!target || !latest.project) return false;

    const activeFrameIdx =
      target.kind === 'animated-image' && target.frames?.length
        ? Math.floor(latest.currentFrame) % target.frames.length
        : 0;
    const srcUrl =
      target.kind === 'animated-image' && target.frames?.length
        ? target.frames[activeFrameIdx]?.dataUrl || target.imageDataUrl
        : target.imageDataUrl;
    if (!srcUrl) return false;

    const loadImg = (url: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = url;
      });

    const img = await loadImg(srcUrl);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, img.width);
    canvas.height = Math.max(1, img.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0);

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let region = headInfo.localRegion && latest.selectionRect ? headInfo.localRegion : findOpaquePixelBounds(imgData.data, canvas.width, canvas.height);

    // If painting onto a fresh blank Drawing layer (e.g. Knight Helm Drawing), inspect sibling head sprite bounds
    if (!region && target.parentId) {
      const siblingIds = latest.project.objects[target.parentId]?.childrenIds ?? [];
      for (const sid of siblingIds) {
        const sib = latest.project.objects[sid];
        if (sib && sib.id !== target.id && sib.kind === 'image' && sib.imageDataUrl) {
          const sibImg = await loadImg(sib.imageDataUrl);
          const sc = document.createElement('canvas');
          sc.width = sibImg.width;
          sc.height = sibImg.height;
          const sctx = sc.getContext('2d', { willReadFrequently: true });
          if (sctx) {
            sctx.drawImage(sibImg, 0, 0);
            region = findOpaquePixelBounds(sctx.getImageData(0, 0, sc.width, sc.height).data, sc.width, sc.height);
            if (region) break;
          }
        }
      }
    }

    if (!region) {
      region = { x: 0, y: 0, w: canvas.width, h: canvas.height };
    }

    const anchor = getHeadFeatureAnchor(subTool, region);
    const style =
      subTool === 'eyes' ? latest.advEyeStyle : subTool === 'mouth' ? latest.advMouthStyle : latest.advHairStyle;

    latest.pushUndo();
    applyAdvancedBrushToContext(ctx, {
      subTool,
      style,
      centerX: anchor.cx,
      centerY: anchor.cy,
      regionW: region.w,
      regionH: region.h,
      primaryColor: latest.foregroundColor,
      secondaryColor: latest.backgroundColor === '#141414' ? '#ffffff' : latest.backgroundColor,
      scale: latest.advBrushScale,
      opacity: latest.brushOpacity,
      preserveTransparency: latest.preserveTransparency,
      clipRect: latest.selectionRect && headInfo.localRegion ? headInfo.localRegion : null,
    });

    const nextUrl = canvas.toDataURL('image/png');
    if (target.kind === 'animated-image' && target.frames?.length) {
      const nextFrames = target.frames.map((fr, idx) => (idx === activeFrameIdx ? { ...fr, dataUrl: nextUrl } : fr));
      latest.updateObjectProps(target.id, { frames: nextFrames, imageDataUrl: nextUrl }, false);
    } else {
      latest.updateObjectProps(target.id, { imageDataUrl: nextUrl }, false);
    }

    const toolId: ToolId = subTool === 'eyes' ? 'adv-eyes' : subTool === 'mouth' ? 'adv-mouth' : 'adv-hair';
    set({
      activeTool: toolId,
      activeInspectorTab: 'draw',
      rightPanelCollapsed: false,
      toastMessage: `Generated ${subTool} (${style}) onto "${target.name}"`,
    });
    return true;
  },

  addSceneNode: (kind, parentId, extra) => {
    const state = get();
    if (!state.project) return '';
    state.pushUndo();
    const proj = cloneProject(state.project);
    const id = `${kind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const maxZ = Math.max(0, ...Object.values(proj.objects).map((o) => o.zOrder));

    let targetParentId = parentId ?? null;
    if (targetParentId === undefined || (targetParentId === null && kind !== 'layer2d' && kind !== 'layer3d')) {
      const sel = proj.objects[state.selectedIds[0]];
      if (sel && (sel.kind === 'layer2d' || sel.kind === 'layer3d' || sel.kind === 'container' || sel.kind === 'bone')) {
        targetParentId = sel.id;
      } else {
        targetParentId = proj.rootIds.find((rid) => proj.objects[rid]?.kind === (kind.endsWith('3d') ? 'layer3d' : 'layer2d')) || proj.rootIds[0] || null;
      }
    }

    const cx = proj.settings.width / 2;
    const cy = proj.settings.height / 2;

    const isContainer = kind === 'layer2d' || kind === 'layer3d' || kind === 'container';
    const defaultsByKind: Partial<SceneObject> = {
      transform: isContainer
        ? createBaseTransform({ x: 0, y: 0, width: 0, height: 0, pivotX: 0, pivotY: 0 })
        : createBaseTransform({ x: cx, y: cy, width: 32, height: 32 }),
    };

    if (kind === 'shape') {
      defaultsByKind.shapeType = 'rect';
      defaultsByKind.fillColor = state.foregroundColor;
      defaultsByKind.strokeColor = '#f2f2f2';
      defaultsByKind.strokeWidth = 1;
    } else if (kind === 'text') {
      defaultsByKind.textContent = 'Pixel Text';
      defaultsByKind.fontSize = 12;
      defaultsByKind.fontFamily = 'JetBrains Mono';
      defaultsByKind.textColor = state.foregroundColor;
      defaultsByKind.transform = createBaseTransform({ x: cx, y: cy, width: 80, height: 20 });
    } else if (kind === 'gradient') {
      defaultsByKind.gradient = {
        type: 'linear',
        angle: 90,
        repeatMode: 'pad',
        stops: [
          { offset: 0, color: '#8b79ff' },
          { offset: 1, color: '#38c9b0' },
        ],
      };
    } else if (kind === 'bone') {
      const parentObj = targetParentId ? proj.objects[targetParentId] : undefined;
      const isChildBone = parentObj?.kind === 'bone';
      defaultsByKind.transform = createBaseTransform({
        x: isChildBone ? parentObj!.bone?.length || 16 : cx,
        y: isChildBone ? 0 : cy,
        rotation: isChildBone ? 15 : -90,
        width: 16,
        height: 16,
      });
      defaultsByKind.bone = {
        length: 16,
        restX: defaultsByKind.transform.x,
        restY: defaultsByKind.transform.y,
        restRotation: defaultsByKind.transform.rotation,
        restLength: 16,
        ikTargetEnabled: false,
        ikTargetX: cx + 20,
        ikTargetY: cy,
        ikChainLength: 2,
        ikBendDirection: 1,
        attachedObjectIds: [],
      };
    } else if (kind === 'light2d') {
      defaultsByKind.light2d = {
        lightType: 'point',
        color: '#ffb703',
        intensity: 1.4,
        height: 24,
        range: 96,
        attenuation: 1.2,
        castShadows: false,
      };
    } else if (kind === 'particle') {
      defaultsByKind.particle = { ...PARTICLE_PRESETS.fire };
    } else if (kind === 'camera2d') {
      defaultsByKind.camera2d = {
        zoom: 1,
        frameWidth: proj.settings.width,
        frameHeight: proj.settings.height,
        active: true,
      };
    } else if (kind === 'image') {
      const c = document.createElement('canvas');
      c.width = 32;
      c.height = 32;
      defaultsByKind.imageDataUrl = c.toDataURL('image/png');
    } else if (kind === 'model3d') {
      defaultsByKind.model3d = {
        sourceType: 'procedural-crystal',
        proceduralPreset: 'crystal',
        color: '#38c9b0',
        roughness: 0.35,
        metalness: 0.7,
        opacity: 1,
        wireframe: false,
        position3D: [0, 0, 0],
        rotation3D: [0, 0, 0],
        scale3D: [1, 1, 1],
        selectedAnimationIndex: 0,
      };
    }

    const labelMap: Record<SceneObjectKind, string> = {
      layer2d: '2D Layer',
      layer3d: '3D Layer',
      container: 'Group Container',
      image: 'Pixel Sprite',
      'animated-image': 'Animated Sprite',
      shape: 'Shape',
      text: 'Text',
      gradient: 'Gradient',
      bone: 'Bone',
      light2d: '2D Light',
      camera2d: '2D Camera',
      particle: 'Particle Emitter',
      model3d: '3D Model',
      light3d: '3D Light',
      camera3d: '3D Camera',
    };

    const node = createSceneObject(id, extra?.name || labelMap[kind], kind, targetParentId, maxZ + 1, {
      ...defaultsByKind,
      ...extra,
    });

    proj.objects[id] = node;
    if (targetParentId && proj.objects[targetParentId]) {
      proj.objects[targetParentId].childrenIds.push(id);
    } else {
      proj.rootIds.push(id);
    }

    set({ project: proj, selectedIds: [id] });
    return id;
  },

  addDrawingLayerOnSelection: () => {
    const state = get();
    if (!state.project) return '';
    state.pushUndo();
    const proj = cloneProject(state.project);
    const sel = state.selectedIds[0] ? proj.objects[state.selectedIds[0]] : undefined;

    let parentId: string | null =
      proj.rootIds.find((rid) => proj.objects[rid]?.kind === 'layer2d') || proj.rootIds[0] || null;
    let transform = createBaseTransform({
      x: proj.settings.width / 2,
      y: proj.settings.height / 2,
      width: Math.min(64, proj.settings.width),
      height: Math.min(64, proj.settings.height),
    });
    let zOrder = Math.max(0, ...Object.values(proj.objects).map((o) => o.zOrder)) + 1;
    let label = 'Drawing Layer';
    let toastTarget = 'canvas';

    if (sel && (sel.kind === 'image' || sel.kind === 'animated-image' || sel.kind === 'shape')) {
      parentId = sel.parentId;
      transform = { ...sel.transform };
      zOrder = sel.zOrder + 1;
      const baseName = sel.name.replace(/\s+Drawing(\s+\d+)?$/i, '');
      label = `${baseName} Drawing`;
      toastTarget = sel.name;
    } else if (sel && sel.kind === 'bone') {
      parentId = sel.id;
      const childImg = sel.childrenIds
        .map((cid) => proj.objects[cid])
        .find((child) => child && (child.kind === 'image' || child.kind === 'animated-image'));
      if (childImg) {
        transform = { ...childImg.transform };
        zOrder = childImg.zOrder + 1;
      } else {
        transform = createBaseTransform({
          x: Math.round((sel.bone?.length ?? 16) / 2),
          y: 0,
          width: 24,
          height: 24,
        });
      }
      label = `${sel.name} Drawing`;
      toastTarget = sel.name;
    } else if (sel && (sel.kind === 'layer2d' || sel.kind === 'container')) {
      parentId = sel.id;
      label = `${sel.name} Drawing`;
      toastTarget = sel.name;
    }

    const imgW = Math.max(8, Math.min(256, Math.round(transform.width || 32)));
    const imgH = Math.max(8, Math.min(256, Math.round(transform.height || 32)));
    const blankCanvas = document.createElement('canvas');
    blankCanvas.width = imgW;
    blankCanvas.height = imgH;
    const blankUrl = blankCanvas.toDataURL('image/png');

    const id = `draw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const node = createSceneObject(id, label, 'image', parentId, zOrder, {
      imageDataUrl: blankUrl,
      transform,
    });

    proj.objects[id] = node;
    if (parentId && proj.objects[parentId]) {
      proj.objects[parentId].expanded = true;
      proj.objects[parentId].childrenIds.push(id);
    } else {
      proj.rootIds.push(id);
    }

    set({
      project: proj,
      selectedIds: [id],
      activeTool: 'pencil',
      activeInspectorTab: 'draw',
      rightPanelCollapsed: false,
      brushSize: 1,
      toastMessage: `Draw layer ready on "${toastTarget}" — use Pencil (B) or Mirror X to paint details`,
    });
    return id;
  },

  deleteSelectedObjects: () => {
    const state = get();
    if (!state.project || state.selectedIds.length === 0) return;
    state.pushUndo();
    const proj = cloneProject(state.project);

    const removeRecursive = (id: string) => {
      const obj = proj.objects[id];
      if (!obj) return;
      [...obj.childrenIds].forEach(removeRecursive);
      if (obj.parentId && proj.objects[obj.parentId]) {
        proj.objects[obj.parentId].childrenIds = proj.objects[obj.parentId].childrenIds.filter((c) => c !== id);
      } else {
        proj.rootIds = proj.rootIds.filter((r) => r !== id);
      }
      delete proj.objects[id];
    };

    state.selectedIds.forEach(removeRecursive);
    set({ project: proj, selectedIds: [] });
  },

  duplicateSelectedObjects: () => {
    const state = get();
    if (!state.project || state.selectedIds.length === 0) return;
    state.pushUndo();
    const proj = cloneProject(state.project);
    const newSel: string[] = [];

    const cloneSubtree = (srcId: string, parentId: string | null): string | null => {
      const src = proj.objects[srcId];
      if (!src) return null;
      const newId = `${src.kind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const maxZ = Math.max(0, ...Object.values(proj.objects).map((o) => o.zOrder));
      const copy: SceneObject = {
        ...JSON.parse(JSON.stringify(src)),
        id: newId,
        name: `${src.name} Copy`,
        parentId,
        childrenIds: [],
        zOrder: maxZ + 1,
      };
      copy.transform.x += 6;
      copy.transform.y += 6;
      proj.objects[newId] = copy;
      if (parentId && proj.objects[parentId]) {
        proj.objects[parentId].childrenIds.push(newId);
      } else {
        proj.rootIds.push(newId);
      }
      for (const childId of src.childrenIds) {
        cloneSubtree(childId, newId);
      }
      return newId;
    };

    for (const id of state.selectedIds) {
      const obj = proj.objects[id];
      if (obj) {
        const nid = cloneSubtree(id, obj.parentId);
        if (nid) newSel.push(nid);
      }
    }
    set({ project: proj, selectedIds: newSel });
  },

  copySelectedObjects: () => {
    const state = get();
    if (!state.project) return;
    const copied = state.selectedIds
      .map((id) => state.project!.objects[id])
      .filter(Boolean)
      .map((o) => JSON.parse(JSON.stringify(o)) as SceneObject);
    set({ clipboardObjects: copied });
  },

  pasteClipboardObjects: () => {
    const state = get();
    if (!state.project || state.clipboardObjects.length === 0) return;
    state.pushUndo();
    const proj = cloneProject(state.project);
    const newIds: string[] = [];
    for (const item of state.clipboardObjects) {
      const newId = `${item.kind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const maxZ = Math.max(0, ...Object.values(proj.objects).map((o) => o.zOrder));
      const copy: SceneObject = {
        ...JSON.parse(JSON.stringify(item)),
        id: newId,
        name: `${item.name} Pasted`,
        childrenIds: [],
        zOrder: maxZ + 1,
      };
      copy.transform.x += 8;
      copy.transform.y += 8;
      const targetParent = copy.parentId && proj.objects[copy.parentId] ? copy.parentId : proj.rootIds[0] || null;
      copy.parentId = targetParent;
      proj.objects[newId] = copy;
      if (targetParent && proj.objects[targetParent]) proj.objects[targetParent].childrenIds.push(newId);
      else proj.rootIds.push(newId);
      newIds.push(newId);
    }
    set({ project: proj, selectedIds: newIds });
  },

  groupSelectedObjects: () => {
    const state = get();
    if (!state.project || state.selectedIds.length < 1) return;
    state.pushUndo();
    const proj = cloneProject(state.project);
    const first = proj.objects[state.selectedIds[0]];
    if (!first) return;
    const parentId = first.parentId;
    const grpId = `container_${Date.now().toString(36)}`;
    const maxZ = Math.max(0, ...Object.values(proj.objects).map((o) => o.zOrder));
    const groupObj = createSceneObject(grpId, 'Group', 'container', parentId, maxZ + 1, {
      transform: createBaseTransform({ x: 0, y: 0, width: 32, height: 32 }),
    });
    proj.objects[grpId] = groupObj;
    if (parentId && proj.objects[parentId]) {
      proj.objects[parentId].childrenIds.push(grpId);
    } else {
      proj.rootIds.push(grpId);
    }

    for (const id of state.selectedIds) {
      const obj = proj.objects[id];
      if (!obj || id === grpId) continue;
      if (obj.parentId && proj.objects[obj.parentId]) {
        proj.objects[obj.parentId].childrenIds = proj.objects[obj.parentId].childrenIds.filter((c) => c !== id);
      } else {
        proj.rootIds = proj.rootIds.filter((r) => r !== id);
      }
      obj.parentId = grpId;
      groupObj.childrenIds.push(id);
    }

    set({ project: proj, selectedIds: [grpId] });
  },

  renameObject: (id, name) => {
    const state = get();
    if (!state.project || !state.project.objects[id]) return;
    state.pushUndo();
    const proj = cloneProject(state.project);
    proj.objects[id].name = name;
    set({ project: proj });
  },

  toggleObjectExpanded: (id) => {
    const proj = get().project;
    if (!proj || !proj.objects[id]) return;
    const next = cloneProject(proj);
    next.objects[id].expanded = !next.objects[id].expanded;
    set({ project: next });
  },

  toggleObjectVisible: (id) => {
    const state = get();
    if (!state.project || !state.project.objects[id]) return;
    state.pushUndo();
    const next = cloneProject(state.project);
    next.objects[id].visible = !next.objects[id].visible;
    set({ project: next });
  },

  toggleObjectLocked: (id) => {
    const proj = get().project;
    if (!proj || !proj.objects[id]) return;
    const next = cloneProject(proj);
    next.objects[id].locked = !next.objects[id].locked;
    set({ project: next });
  },

  reparentObject: (id, newParentId, index) => {
    const state = get();
    if (!state.project || !state.project.objects[id] || id === newParentId) return;
    // Prevent cycle
    let check = newParentId;
    while (check) {
      if (check === id) return;
      check = state.project.objects[check]?.parentId || null;
    }
    state.pushUndo();
    const proj = cloneProject(state.project);
    const obj = proj.objects[id];
    if (obj.parentId && proj.objects[obj.parentId]) {
      proj.objects[obj.parentId].childrenIds = proj.objects[obj.parentId].childrenIds.filter((c) => c !== id);
    } else {
      proj.rootIds = proj.rootIds.filter((r) => r !== id);
    }
    obj.parentId = newParentId;
    if (newParentId && proj.objects[newParentId]) {
      const arr = proj.objects[newParentId].childrenIds;
      if (index !== undefined && index >= 0 && index <= arr.length) arr.splice(index, 0, id);
      else arr.push(id);
    } else {
      if (index !== undefined && index >= 0 && index <= proj.rootIds.length) proj.rootIds.splice(index, 0, id);
      else proj.rootIds.push(id);
    }
    set({ project: proj });
  },

  updateObjectProps: (id, patch, recordHistory = true) => {
    const state = get();
    if (!state.project || !state.project.objects[id]) return;
    if (recordHistory) state.pushUndo();
    const proj = cloneProject(state.project);
    proj.objects[id] = { ...proj.objects[id], ...patch };
    set({ project: proj });
  },

  updateObjectTransform: (id, patch, recordHistory = false) => {
    const state = get();
    if (!state.project || !state.project.objects[id]) return;
    if (recordHistory) state.pushUndo();
    const proj = cloneProject(state.project);
    const obj = proj.objects[id];

    if (state.poseMode === 'rest') {
      obj.restTransform = { ...obj.restTransform, ...patch };
      obj.transform = { ...obj.transform, ...patch };
    } else {
      obj.transform = { ...obj.transform, ...patch };
      if (state.autoKeyframe) {
        const clip = proj.animations.find((a) => a.id === proj.activeAnimationId);
        if (clip) {
          const keys: Array<[AnimatableProperty, number | undefined]> = [
            ['x', patch.x],
            ['y', patch.y],
            ['rotation', patch.rotation],
            ['scaleX', patch.scaleX],
            ['scaleY', patch.scaleY],
            ['skewX', patch.skewX],
            ['skewY', patch.skewY],
          ];
          for (const [prop, val] of keys) {
            if (val === undefined) continue;
            let track = clip.tracks.find((t) => t.objectId === id && t.property === prop);
            if (!track) {
              track = { id: `tr_${id}_${prop}`, objectId: id, property: prop, keyframes: [] };
              clip.tracks.push(track);
            }
            const existing = track.keyframes.find((k) => k.frame === state.currentFrame);
            if (existing) existing.value = val;
            else track.keyframes.push({ id: `kf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, frame: state.currentFrame, value: val, easing: 'linear' });
          }
        }
      }
    }

    set({ project: proj });
  },

  updateObjectShader: (id, patch, recordHistory = false) => {
    const state = get();
    if (!state.project || !state.project.objects[id]) return;
    if (recordHistory) state.pushUndo();
    const proj = cloneProject(state.project);
    proj.objects[id].shader = { ...proj.objects[id].shader, ...patch };
    set({ project: proj });
  },

  updateProjectSettings: (patch) => {
    const state = get();
    if (!state.project) return;
    const proj = cloneProject(state.project);
    proj.settings = { ...proj.settings, ...patch };
    set({ project: proj });
  },

  updateScene3D: (patch) => {
    const state = get();
    if (!state.project) return;
    const proj = cloneProject(state.project);
    proj.scene3d = { ...proj.scene3d, ...patch };
    set({ project: proj });
  },

  convertSelectedImageToMesh: (cols = 4, rows = 4) => {
    const state = get();
    if (!state.project || state.selectedIds.length === 0) return;
    const obj = state.project.objects[state.selectedIds[0]];
    if (!obj || (obj.kind !== 'image' && obj.kind !== 'animated-image')) return;
    state.pushUndo();
    const proj = cloneProject(state.project);
    const bones = Object.values(proj.objects)
      .filter((o) => o.kind === 'bone')
      .map((b) => getBoneWorldSegment(b, proj.objects, undefined, 0, 'rest'))
      .filter((s): s is NonNullable<typeof s> => s !== null);

    proj.objects[obj.id].mesh = createMeshGrid(
      cols,
      rows,
      obj.transform.width,
      obj.transform.height,
      obj.transform.x,
      obj.transform.y,
      bones
    );
    set({ project: proj, activeInspectorTab: 'rig' });
  },

  moveBoneIKTarget: (boneId, targetX, targetY) => {
    const state = get();
    if (!state.project) return;
    const proj = cloneProject(state.project);
    const effectorBone = proj.objects[boneId];
    if (!effectorBone || effectorBone.kind !== 'bone' || !effectorBone.bone) return;

    effectorBone.bone.ikTargetEnabled = true;
    effectorBone.bone.ikTargetX = targetX;
    effectorBone.bone.ikTargetY = targetY;

    const parentBone = effectorBone.parentId ? proj.objects[effectorBone.parentId] : undefined;
    if (parentBone && parentBone.kind === 'bone' && parentBone.bone) {
      const clip = proj.animations.find((a) => a.id === proj.activeAnimationId);
      const segRoot = getBoneWorldSegment(parentBone, proj.objects, clip, state.currentFrame, state.poseMode);
      if (segRoot) {
        const solved = solveTwoBoneIK(
          segRoot.startX,
          segRoot.startY,
          parentBone.bone.length,
          effectorBone.bone.length,
          targetX,
          targetY,
          effectorBone.bone.ikBendDirection
        );
        // Convert angle1WorldDeg back to parentBone local rotation
        const grandParentRot = segRoot.worldRotationDeg - parentBone.transform.rotation;
        parentBone.transform.rotation = solved.angle1WorldDeg - grandParentRot;
        effectorBone.transform.rotation = solved.angle2LocalDeg;

        if (state.autoKeyframe && clip) {
          for (const [bId, rot] of [
            [parentBone.id, parentBone.transform.rotation],
            [effectorBone.id, effectorBone.transform.rotation],
          ] as Array<[string, number]>) {
            let track = clip.tracks.find((t) => t.objectId === bId && t.property === 'rotation');
            if (!track) {
              track = { id: `tr_${bId}_rotation`, objectId: bId, property: 'rotation', keyframes: [] };
              clip.tracks.push(track);
            }
            const existing = track.keyframes.find((k) => k.frame === state.currentFrame);
            if (existing) existing.value = rot;
            else track.keyframes.push({ id: `kf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, frame: state.currentFrame, value: rot, easing: 'linear' });
          }
        }
      }
    }

    set({ project: proj });
  },

  updateMeshVertexOffset: (objId, vertexId, dx, dy) => {
    const state = get();
    if (!state.project) return;
    const proj = cloneProject(state.project);
    const obj = proj.objects[objId];
    if (!obj?.mesh) return;
    const v = obj.mesh.vertices.find((vt) => vt.id === vertexId);
    if (v) {
      v.dx = dx;
      v.dy = dy;
    }
    set({ project: proj });
  },

  addPalette: (pal) => {
    const state = get();
    if (!state.project) return;
    state.pushUndo();
    const proj = cloneProject(state.project);
    proj.palettes.push(pal);
    set({ project: proj });
  },

  updatePaletteColors: (paletteId, colors) => {
    const state = get();
    if (!state.project) return;
    const proj = cloneProject(state.project);
    const pal = proj.palettes.find((p) => p.id === paletteId);
    if (pal) pal.colors = colors;
    set({ project: proj });
  },

  setCurrentFrame: (frame) => {
    const proj = get().project;
    const clip = proj?.animations.find((a) => a.id === proj.activeAnimationId);
    const maxF = clip ? clip.durationFrames : 24;
    const clamped = Math.max(0, Math.min(maxF, frame));
    set({ currentFrame: clamped });
  },

  setIsPlaying: (playing) => set({ isPlaying: playing }),
  setPlaybackSpeed: (speed) => set({ playbackSpeed: speed }),
  setAutoKeyframe: (on) => set({ autoKeyframe: on }),
  setPoseMode: (mode) => set({ poseMode: mode }),
  setTimelineView: (view) => set({ timelineView: view }),
  setTimelineZoom: (z) => set({ timelineZoom: Math.max(0.5, Math.min(4, z)) }),
  setActiveInspectorTab: (tab) => set({ activeInspectorTab: tab }),

  setActiveAnimation: (id) => {
    const state = get();
    if (!state.project) return;
    const proj = cloneProject(state.project);
    proj.activeAnimationId = id;
    set({ project: proj, currentFrame: 0, isPlaying: false });
  },

  createAnimation: (name, folder = 'Default') => {
    const state = get();
    if (!state.project) return;
    state.pushUndo();
    const proj = cloneProject(state.project);
    const id = `anim_${Date.now().toString(36)}`;
    proj.animations.push({
      id,
      name,
      folder,
      fps: proj.settings.fps,
      durationFrames: 24,
      loop: true,
      tracks: [],
    });
    proj.activeAnimationId = id;
    set({ project: proj, currentFrame: 0, isPlaying: false });
  },

  renameAnimation: (id, name) => {
    const state = get();
    if (!state.project) return;
    state.pushUndo();
    const proj = cloneProject(state.project);
    const anim = proj.animations.find((a) => a.id === id);
    if (anim) anim.name = name;
    set({ project: proj });
  },

  duplicateAnimation: (id) => {
    const state = get();
    if (!state.project) return;
    const src = state.project.animations.find((a) => a.id === id);
    if (!src) return;
    state.pushUndo();
    const proj = cloneProject(state.project);
    const newId = `anim_${Date.now().toString(36)}`;
    proj.animations.push({
      ...JSON.parse(JSON.stringify(src)),
      id: newId,
      name: `${src.name} Copy`,
    });
    proj.activeAnimationId = newId;
    set({ project: proj, currentFrame: 0 });
  },

  deleteAnimation: (id) => {
    const state = get();
    if (!state.project || state.project.animations.length <= 1) return;
    state.pushUndo();
    const proj = cloneProject(state.project);
    proj.animations = proj.animations.filter((a) => a.id !== id);
    if (proj.activeAnimationId === id) {
      proj.activeAnimationId = proj.animations[0].id;
    }
    set({ project: proj, currentFrame: 0 });
  },

  updateAnimationMeta: (id, patch) => {
    const state = get();
    if (!state.project) return;
    const proj = cloneProject(state.project);
    const anim = proj.animations.find((a) => a.id === id);
    if (anim) Object.assign(anim, patch);
    set({ project: proj });
  },

  addOrUpdateKeyframe: (objectId, property, frame, value, easing = 'linear') => {
    const state = get();
    if (!state.project) return;
    state.pushUndo();
    const proj = cloneProject(state.project);
    const clip = proj.animations.find((a) => a.id === proj.activeAnimationId);
    if (!clip) return;
    let track = clip.tracks.find((t) => t.objectId === objectId && t.property === property);
    if (!track) {
      track = { id: `tr_${objectId}_${property}`, objectId, property, keyframes: [] };
      clip.tracks.push(track);
    }
    const existing = track.keyframes.find((k) => k.frame === frame);
    if (existing) {
      existing.value = value;
      existing.easing = easing;
    } else {
      track.keyframes.push({
        id: `kf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        frame,
        value,
        easing,
      });
    }
    set({ project: proj });
  },

  deleteKeyframe: (trackId, keyframeId) => {
    const state = get();
    if (!state.project) return;
    state.pushUndo();
    const proj = cloneProject(state.project);
    const clip = proj.animations.find((a) => a.id === proj.activeAnimationId);
    if (!clip) return;
    const tr = clip.tracks.find((t) => t.id === trackId);
    if (tr) {
      tr.keyframes = tr.keyframes.filter((k) => k.id !== keyframeId);
      if (tr.keyframes.length === 0) {
        clip.tracks = clip.tracks.filter((t) => t.id !== trackId);
      }
    }
    set({ project: proj });
  },

  moveKeyframe: (trackId, keyframeId, newFrame, newValue) => {
    const state = get();
    if (!state.project) return;
    const proj = cloneProject(state.project);
    const clip = proj.animations.find((a) => a.id === proj.activeAnimationId);
    const tr = clip?.tracks.find((t) => t.id === trackId);
    const kf = tr?.keyframes.find((k) => k.id === keyframeId);
    if (kf && clip) {
      kf.frame = Math.max(0, Math.min(clip.durationFrames, Math.round(newFrame)));
      if (newValue !== undefined) kf.value = newValue;
    }
    set({ project: proj });
  },

  updateKeyframeEasing: (trackId, keyframeId, easing) => {
    const state = get();
    if (!state.project) return;
    state.pushUndo();
    const proj = cloneProject(state.project);
    const clip = proj.animations.find((a) => a.id === proj.activeAnimationId);
    const kf = clip?.tracks.find((t) => t.id === trackId)?.keyframes.find((k) => k.id === keyframeId);
    if (kf) kf.easing = easing;
    set({ project: proj });
  },

  copyKeyframesAtFrame: (frame) => {
    const state = get();
    if (!state.project) return;
    const clip = state.project.animations.find((a) => a.id === state.project!.activeAnimationId);
    if (!clip) return;
    const copied: StudioState['copiedKeyframes'] = [];
    for (const tr of clip.tracks) {
      if (state.selectedIds.length === 0 || state.selectedIds.includes(tr.objectId)) {
        const kf = tr.keyframes.find((k) => k.frame === frame);
        if (kf) copied.push({ property: tr.property, value: kf.value, easing: kf.easing });
      }
    }
    set({ copiedKeyframes: copied });
  },

  pasteKeyframesAtFrame: (frame) => {
    const state = get();
    if (!state.project || state.copiedKeyframes.length === 0 || state.selectedIds.length === 0) return;
    const targetId = state.selectedIds[0];
    for (const item of state.copiedKeyframes) {
      state.addOrUpdateKeyframe(targetId, item.property, frame, item.value, item.easing);
    }
  },

  setPanelLayout: (patch) => set((s) => ({ ...s, ...patch })),
  setModal: (key, open) => set({ [key]: open } as Partial<StudioState>),
  setPendingImportFiles: (files) => set({ pendingImportFiles: files }),

  setMcpSession: (patch) => set((s) => ({ ...s, ...patch })),

  applyRemoteMcpProject: (proj, activity) => {
    const state = get();
    const past = state.project ? [...state.past.slice(-49), cloneProject(state.project)] : state.past;
    const objs = Object.values(proj.objects);
    const validSelected = state.selectedIds.filter((id) => Boolean(proj.objects[id]));
    const fallbackSel =
      validSelected.length > 0
        ? validSelected
        : objs.find((o) => o.kind === 'bone' && o.bone?.ikTargetEnabled)?.id
        ? [objs.find((o) => o.kind === 'bone' && o.bone?.ikTargetEnabled)!.id]
        : objs.find((o) => o.kind === 'image')?.id
        ? [objs.find((o) => o.kind === 'image')!.id]
        : [];

    set({
      screen: 'editor',
      project: proj,
      past,
      future: [],
      selectedIds: fallbackSel,
      lastMcpMutationAt: Date.now(),
      mcpActivityLog: activity
        ? [activity, ...state.mcpActivityLog.filter((a) => a.id !== activity.id)].slice(0, 40)
        : state.mcpActivityLog,
      toastMessage: activity ? `MCP: ${activity.summary}` : state.toastMessage,
    });
  },
}));
