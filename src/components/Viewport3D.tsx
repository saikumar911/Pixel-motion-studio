import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { Camera, Download, Grid, RefreshCw, Upload } from 'lucide-react';
import { exportMultidirectionalSheet } from '../engine/exporters';
import { createDefaultShaderSettings, hexToRgb, processPixelBuffer } from '../engine/pixelPipeline';
import { useStudioStore } from '../store/useStudioStore';
import type { Model3DConfig } from '../types/studio';

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function buildCompositeProceduralModel(cfg: Model3DConfig): THREE.Group {
  const group = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.color),
    roughness: cfg.roughness,
    metalness: cfg.metalness,
    transparent: cfg.opacity < 1,
    opacity: cfg.opacity,
    wireframe: cfg.wireframe,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#38c9b0'),
    roughness: Math.max(0.1, cfg.roughness - 0.25),
    metalness: Math.min(1, cfg.metalness + 0.25),
    wireframe: cfg.wireframe,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#252736'),
    roughness: 0.78,
    metalness: 0.2,
    wireframe: cfg.wireframe,
  });

  if (cfg.proceduralPreset === 'crystal') {
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), baseMat);
    core.position.y = 1.35;
    core.castShadow = true;
    group.add(core);

    const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.35, 8), darkMat);
    baseRing.position.y = 0.175;
    group.add(baseRing);

    for (let i = 0; i < 4; i++) {
      const shard = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.85, 5), trimMat);
      const a = (i * Math.PI) / 2;
      shard.position.set(Math.cos(a) * 0.85, 0.9, Math.sin(a) * 0.85);
      shard.rotation.z = -Math.cos(a) * 0.35;
      shard.rotation.x = Math.sin(a) * 0.35;
      group.add(shard);
    }
    return group;
  }

  // Composite multi-part Mecha / Knight character (10 parts, grounded at y=0)
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.28, 0.45), darkMat);
  pelvis.position.y = 0.92;
  group.add(pelvis);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.82, 0.58), baseMat);
  torso.position.y = 1.48;
  torso.castShadow = true;
  group.add(torso);

  const chestCore = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 8), trimMat);
  chestCore.rotation.x = Math.PI / 2;
  chestCore.position.set(0, 1.54, 0.28);
  group.add(chestCore);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.48, 0.5), baseMat);
  head.position.y = 2.18;
  group.add(head);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.08), trimMat);
  visor.position.set(0, 2.2, 0.25);
  group.add(visor);

  for (const side of [-1, 1]) {
    const pauldron = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.46), trimMat);
    pauldron.position.set(side * 0.68, 1.78, 0);
    group.add(pauldron);

    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.72, 6), darkMat);
    arm.position.set(side * 0.72, 1.28, 0);
    group.add(arm);

    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.86, 0.34), baseMat);
    leg.position.set(side * 0.24, 0.46, 0);
    group.add(leg);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.46), darkMat);
    boot.position.set(side * 0.24, 0.08, 0.05);
    group.add(boot);
  }

  if (cfg.proceduralPreset === 'knight') {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.15, 0.16), trimMat);
    blade.position.set(0.78, 1.25, 0.55);
    blade.rotation.x = Math.PI / 3;
    group.add(blade);
  }

  return group;
}

export const Viewport3D: React.FC = () => {
  const { project, updateScene3D, updateObjectProps, selectedIds, setToast } = useStudioStore();
  const mountRef = useRef<HTMLDivElement>(null);
  const pixelCanvasRef = useRef<HTMLCanvasElement>(null);
  const modelFileRef = useRef<HTMLInputElement>(null);

  const [turntableFrames, setTurntableFrames] = useState<
    Array<{ directionLabel: string; directionIndex: number; frameIndex: number; dataUrl: string }>
  >([]);
  const [capturingSheet, setCapturingSheet] = useState(false);

  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    perspCam: THREE.PerspectiveCamera;
    orthoCam: THREE.OrthographicCamera;
    controls: OrbitControls;
    subjectGroup: THREE.Group;
    keyLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
    pointLight: THREE.PointLight;
    mixer: THREE.AnimationMixer | null;
    clips: THREE.AnimationClip[];
    isSoftwareGl: boolean;
    requestRender: () => void;
    renderPixelPass: () => void;
  } | null>(null);

  const scene3dRef = useRef(project?.scene3d);
  scene3dRef.current = project?.scene3d;

  const modelObj = project
    ? project.objects[selectedIds[0]]?.kind === 'model3d'
      ? project.objects[selectedIds[0]]
      : Object.values(project.objects).find((o) => o.kind === 'model3d')
    : undefined;

  const modelCfg = modelObj?.model3d;

  // Mount Three.js once
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const isSoftwareGl = detectSoftwareGl();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(Math.max(100, mount.clientWidth), Math.max(100, mount.clientHeight));

    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const aspect = Math.max(0.5, mount.clientWidth / Math.max(1, mount.clientHeight));
    const perspCam = new THREE.PerspectiveCamera(40, aspect, 0.1, 100);
    perspCam.position.set(3.2, 2.3, 4.2);

    const frustum = 3.2;
    const orthoCam = new THREE.OrthographicCamera(
      (-frustum * aspect) / 2,
      (frustum * aspect) / 2,
      frustum / 2,
      -frustum / 2,
      0.1,
      100
    );
    orthoCam.position.copy(perspCam.position);

    const controls = new OrbitControls(perspCam, renderer.domElement);
    controls.target.set(0, 1.1, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.autoRotate = false;
    controls.update();

    const hemiLight = new THREE.HemisphereLight('#b6c8ef', '#2d2638', 0.75);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff1db', 2.0);
    keyLight.position.set(4, 6, 4);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const pointLight = new THREE.PointLight('#8b79ff', 1.4, 16);
    pointLight.position.set(-3, 2.5, 3);
    scene.add(pointLight);

    // Subtle ground grid + contact shadow disc
    const grid = new THREE.GridHelper(10, 10, '#3f3f4e', '#282834');
    scene.add(grid);

    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(1.1, 24),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.015;
    scene.add(shadowDisc);

    const subjectGroup = new THREE.Group();
    scene.add(subjectGroup);

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const renderPixelPass = () => {
      const s3d = scene3dRef.current;
      const pxCanvas = pixelCanvasRef.current;
      if (!s3d || !pxCanvas) return;
      const activeCam = s3d.projection === 'orthographic' ? orthoCam : perspCam;
      const res = Math.max(32, Math.min(256, s3d.pixelResolution));

      if (s3d.previewMode === 'normal') {
        pxCanvas.style.display = 'none';
        return;
      }

      pxCanvas.style.display = 'block';
      const w = res;
      const h = Math.max(32, Math.round(res * (mount.clientHeight / Math.max(1, mount.clientWidth))));

      // Render WebGL at low target resolution
      const prevW = renderer.domElement.width;
      const prevH = renderer.domElement.height;
      renderer.setSize(w, h, false);

      // Apply override material for Depth or Normal Map view
      const origOverride = scene.overrideMaterial;
      if (s3d.previewMode === 'depth') {
        scene.overrideMaterial = new THREE.MeshDepthMaterial();
      } else if (s3d.previewMode === 'normal-map') {
        scene.overrideMaterial = new THREE.MeshNormalMaterial();
      }

      renderer.render(scene, activeCam);
      scene.overrideMaterial = origOverride;

      // Read low-res framebuffer into 2D pixel pipeline
      pxCanvas.width = w;
      pxCanvas.height = h;
      const ctx = pxCanvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(renderer.domElement, 0, 0, w, h);

      if (s3d.previewMode === 'pixel') {
        const imgData = ctx.getImageData(0, 0, w, h);
        const pal = useStudioStore.getState().project?.palettes.find((p) => p.id === s3d.paletteId)?.colors || [];
        const shader = {
          ...createDefaultShaderSettings(),
          enabled: true,
          indexationEnabled: s3d.paletteIndexation,
          paletteId: s3d.paletteId,
          ditheringEnabled: s3d.ditheringEnabled,
          ditherAlgorithm: 'bayer4' as const,
          ditherAmount: s3d.ditherAmount,
          outlineEnabled: s3d.edgeDetectionEnabled,
          outerOutline: true,
          colorBoundaryLines: true,
          outlineThickness: s3d.outlineThickness,
          outlineColor: s3d.edgeColor,
        };
        const processed = processPixelBuffer(imgData.data, w, h, shader, pal, 0);
        ctx.putImageData(new ImageData(new Uint8ClampedArray(processed.data), w, h), 0, 0);
      }

      // Restore viewport renderer size
      renderer.setSize(prevW / renderer.getPixelRatio(), prevH / renderer.getPixelRatio(), false);
      renderer.render(scene, activeCam);
    };

    const requestRender = () => {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        const s3d = scene3dRef.current;
        const activeCam = s3d?.projection === 'orthographic' ? orthoCam : perspCam;
        (controls as unknown as { object: THREE.Camera }).object = activeCam;
        controls.update();
        if (s3d?.previewMode !== 'normal') {
          renderPixelPass();
        } else {
          if (pixelCanvasRef.current) pixelCanvasRef.current.style.display = 'none';
          renderer.render(scene, activeCam);
        }
        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    controls.addEventListener('change', requestRender);

    const onResize = () => {
      if (!mount) return;
      const w = Math.max(100, mount.clientWidth);
      const h = Math.max(100, mount.clientHeight);
      const asp = w / h;
      perspCam.aspect = asp;
      perspCam.updateProjectionMatrix();
      orthoCam.left = (-frustum * asp) / 2;
      orthoCam.right = (frustum * asp) / 2;
      orthoCam.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    threeRef.current = {
      renderer,
      scene,
      perspCam,
      orthoCam,
      controls,
      subjectGroup,
      keyLight,
      hemiLight,
      pointLight,
      mixer: null,
      clips: [],
      isSoftwareGl,
      requestRender,
      renderPixelPass,
    };

    requestRender();

    return () => {
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderer.dispose();
      threeRef.current = null;
    };
  }, []);

  // Sync subject model when modelCfg changes
  useEffect(() => {
    const ctx3 = threeRef.current;
    if (!ctx3 || !modelCfg) return;

    while (ctx3.subjectGroup.children.length > 0) {
      ctx3.subjectGroup.remove(ctx3.subjectGroup.children[0]);
    }

    if (modelCfg.sourceType === 'glb' && modelCfg.rawDataBase64) {
      const loader = new GLTFLoader();
      fetch(modelCfg.rawDataBase64)
        .then((r) => r.arrayBuffer())
        .then((buf) => {
          loader.parse(buf, '', (gltf) => {
            const box = new THREE.Box3().setFromObject(gltf.scene);
            const center = box.getCenter(new THREE.Vector3());
            const size = box.getSize(new THREE.Vector3());
            const maxDim = Math.max(0.01, size.x, size.y, size.z);
            const scale = 2.0 / maxDim;
            gltf.scene.scale.setScalar(scale);
            gltf.scene.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
            ctx3.subjectGroup.add(gltf.scene);
            ctx3.clips = gltf.animations || [];
            ctx3.mixer = ctx3.clips.length > 0 ? new THREE.AnimationMixer(gltf.scene) : null;
            ctx3.requestRender();
          });
        });
    } else if (modelCfg.sourceType === 'obj' && modelCfg.rawDataBase64) {
      const loader = new OBJLoader();
      const obj = loader.parse(atob(modelCfg.rawDataBase64.split(',')[1] || ''));
      obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          (child as THREE.Mesh).material = new THREE.MeshStandardMaterial({
            color: modelCfg.color,
            roughness: modelCfg.roughness,
            metalness: modelCfg.metalness,
          });
        }
      });
      const box = new THREE.Box3().setFromObject(obj);
      const size = box.getSize(new THREE.Vector3());
      const scale = 2.0 / Math.max(0.01, size.x, size.y, size.z);
      obj.scale.setScalar(scale);
      ctx3.subjectGroup.add(obj);
      ctx3.requestRender();
    } else {
      const built = buildCompositeProceduralModel(modelCfg);
      ctx3.subjectGroup.add(built);
      ctx3.clips = [];
      ctx3.mixer = null;
      ctx3.requestRender();
    }
  }, [
    modelCfg?.sourceType,
    modelCfg?.proceduralPreset,
    modelCfg?.rawDataBase64,
    modelCfg?.color,
    modelCfg?.roughness,
    modelCfg?.metalness,
    modelCfg?.opacity,
    modelCfg?.wireframe,
  ]);

  // Sync Scene3D lighting, projection, and transform
  useEffect(() => {
    const ctx3 = threeRef.current;
    const s3d = project?.scene3d;
    if (!ctx3 || !s3d) return;

    ctx3.renderer.setClearColor(s3d.transparentBg ? 0x000000 : new THREE.Color(s3d.backgroundColor), s3d.transparentBg ? 0 : 1);
    ctx3.perspCam.fov = s3d.fov;
    ctx3.perspCam.updateProjectionMatrix();
    ctx3.hemiLight.color.set(s3d.ambientColor);
    ctx3.hemiLight.intensity = s3d.ambientIntensity;
    ctx3.keyLight.color.set(s3d.keyLightColor);
    ctx3.keyLight.intensity = s3d.keyLightIntensity;
    ctx3.keyLight.position.set(...s3d.keyLightPos);
    ctx3.pointLight.visible = s3d.pointLightEnabled;
    ctx3.pointLight.color.set(s3d.pointLightColor);
    ctx3.pointLight.intensity = s3d.pointLightIntensity;

    if (modelCfg) {
      ctx3.subjectGroup.position.set(...modelCfg.position3D);
      ctx3.subjectGroup.rotation.set(
        (modelCfg.rotation3D[0] * Math.PI) / 180,
        (modelCfg.rotation3D[1] * Math.PI) / 180,
        (modelCfg.rotation3D[2] * Math.PI) / 180
      );
      ctx3.subjectGroup.scale.set(...modelCfg.scale3D);
    }

    ctx3.requestRender();
  }, [project?.scene3d, modelCfg?.position3D, modelCfg?.rotation3D, modelCfg?.scale3D]);

  if (!project) return null;
  const s3d = project.scene3d;

  const handleImport3DModel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !modelObj) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      updateObjectProps(modelObj.id, {
        name: file.name,
        model3d: {
          ...modelObj.model3d!,
          sourceType: ext === 'obj' ? 'obj' : 'glb',
          rawDataBase64: dataUrl,
          fileName: file.name,
        },
      });
      setToast(`Loaded 3D model: ${file.name}`);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleGenerateMultidirectionalSheet = async () => {
    const ctx3 = threeRef.current;
    if (!ctx3) return;
    setCapturingSheet(true);

    const { directions, axis, startAngle, totalRotation, cameraDistance, framesPerDirection } = s3d.turntable;
    const res = Math.max(32, Math.min(256, s3d.pixelResolution));
    const activeCam = s3d.projection === 'orthographic' ? ctx3.orthoCam : ctx3.perspCam;

    const origPos = activeCam.position.clone();
    const origRot = ctx3.subjectGroup.rotation.clone();
    const origW = ctx3.renderer.domElement.width;
    const origH = ctx3.renderer.domElement.height;

    ctx3.renderer.setSize(res, res, false);
    if (activeCam instanceof THREE.PerspectiveCamera) {
      activeCam.aspect = 1;
      activeCam.updateProjectionMatrix();
    }

    const pal = project.palettes.find((p) => p.id === s3d.paletteId)?.colors || [];
    const shader = {
      ...createDefaultShaderSettings(),
      enabled: s3d.previewMode === 'pixel',
      indexationEnabled: s3d.paletteIndexation,
      paletteId: s3d.paletteId,
      ditheringEnabled: s3d.ditheringEnabled,
      ditherAlgorithm: 'bayer4' as const,
      ditherAmount: s3d.ditherAmount,
      outlineEnabled: s3d.edgeDetectionEnabled,
      outerOutline: true,
      outlineThickness: s3d.outlineThickness,
      outlineColor: s3d.edgeColor,
    };

    const captured: typeof turntableFrames = [];
    const capCanvas = document.createElement('canvas');
    capCanvas.width = res;
    capCanvas.height = res;
    const capCtx = capCanvas.getContext('2d')!;

    for (let d = 0; d < directions; d++) {
      const angleDeg = startAngle + (d * totalRotation) / Math.max(1, directions);
      const rad = (angleDeg * Math.PI) / 180;
      if (axis === 'y') activeCam.position.set(Math.sin(rad) * cameraDistance, 1.5, Math.cos(rad) * cameraDistance);
      else if (axis === 'x') activeCam.position.set(0, Math.sin(rad) * cameraDistance + 1.1, Math.cos(rad) * cameraDistance);
      else activeCam.position.set(Math.cos(rad) * cameraDistance, Math.sin(rad) * cameraDistance + 1.1, 2);
      activeCam.lookAt(0, 1.1, 0);

      for (let f = 0; f < framesPerDirection; f++) {
        if (ctx3.mixer && ctx3.clips[0]) {
          const action = ctx3.mixer.clipAction(ctx3.clips[0]);
          action.play();
          ctx3.mixer.setTime((f / Math.max(1, framesPerDirection)) * ctx3.clips[0].duration);
        } else {
          // Subtle idle bob for procedural models
          ctx3.subjectGroup.position.y = Math.sin((f / Math.max(1, framesPerDirection)) * Math.PI * 2) * 0.08;
        }
        ctx3.renderer.render(ctx3.scene, activeCam);
        capCtx.clearRect(0, 0, res, res);
        capCtx.drawImage(ctx3.renderer.domElement, 0, 0, res, res);
        if (shader.enabled) {
          const imgD = capCtx.getImageData(0, 0, res, res);
          const proc = processPixelBuffer(imgD.data, res, res, shader, pal, 0);
          capCtx.putImageData(new ImageData(new Uint8ClampedArray(proc.data), res, res), 0, 0);
        }
        captured.push({
          directionLabel: `dir_${Math.round(angleDeg)}deg`,
          directionIndex: d,
          frameIndex: f,
          dataUrl: capCanvas.toDataURL('image/png'),
        });
      }
    }

    // Restore viewport
    ctx3.subjectGroup.rotation.copy(origRot);
    ctx3.subjectGroup.position.y = modelCfg?.position3D[1] ?? 0;
    activeCam.position.copy(origPos);
    if (activeCam instanceof THREE.PerspectiveCamera) {
      activeCam.aspect = origW / Math.max(1, origH);
      activeCam.updateProjectionMatrix();
    }
    ctx3.renderer.setSize(origW / ctx3.renderer.getPixelRatio(), origH / ctx3.renderer.getPixelRatio(), false);
    ctx3.requestRender();

    setTurntableFrames(captured);
    setCapturingSheet(false);
    setToast(`Captured ${captured.length} multidirectional frames`);
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[var(--pm-bg-main)] relative">
      {/* Top 3D Toolbar */}
      <div className="h-9 px-3 border-b border-[var(--pm-border)] bg-[var(--pm-bg-panel)] flex items-center justify-between gap-2 text-xs shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1.5">
          {(['normal', 'pixel', 'depth', 'normal-map'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => updateScene3D({ previewMode: mode })}
              className={`px-2.5 py-1 rounded text-xs capitalize whitespace-nowrap cursor-pointer ${
                s3d.previewMode === mode
                  ? 'bg-[#38C9B0] text-[#141414] font-semibold'
                  : 'bg-[var(--pm-bg-secondary)] text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)]'
              }`}
            >
              {mode === 'normal-map' ? 'Normals' : mode === 'pixel' ? 'Pixel-Art' : mode === 'depth' ? 'Depth' : 'Normal 3D'}
            </button>
          ))}

          <div className="h-4 w-px bg-[var(--pm-border)] mx-1" />

          <select
            aria-label="Procedural 3D Subject"
            value={modelCfg?.proceduralPreset || 'mecha'}
            onChange={(e) => {
              if (!modelObj) return;
              updateObjectProps(modelObj.id, {
                model3d: {
                  ...modelObj.model3d!,
                  sourceType: `procedural-${e.target.value}` as Model3DConfig['sourceType'],
                  proceduralPreset: e.target.value as 'mecha' | 'knight' | 'crystal',
                },
              });
            }}
            className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)]"
          >
            <option value="mecha">Procedural Mecha</option>
            <option value="knight">Procedural Knight</option>
            <option value="crystal">Procedural Crystal</option>
          </select>

          <button
            type="button"
            onClick={() => modelFileRef.current?.click()}
            className="px-2.5 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#8B79FF] flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import GLB / OBJ
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label className="flex items-center gap-1 text-[var(--pm-text-secondary)]">
            <span>Res</span>
            <select
              value={s3d.pixelResolution}
              onChange={(e) => updateScene3D({ pixelResolution: Number(e.target.value) })}
              className="px-1.5 py-0.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] text-[var(--pm-text-primary)] tabular-nums"
            >
              {[48, 64, 96, 128, 192, 256].map((r) => (
                <option key={r} value={r}>{r}px</option>
              ))}
            </select>
          </label>
          <select
            aria-label="3D Camera Projection"
            value={s3d.projection}
            onChange={(e) => updateScene3D({ projection: e.target.value as 'perspective' | 'orthographic' })}
            className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)]"
          >
            <option value="perspective">Perspective</option>
            <option value="orthographic">Orthographic</option>
          </select>
        </div>
      </div>

      {/* Main 3D Canvas Area */}
      <div className="flex-1 relative min-h-0 overflow-hidden">
        <div ref={mountRef} data-testid="viewport-3d" className="w-full h-full" />
        <canvas
          ref={pixelCanvasRef}
          className="absolute inset-0 w-full h-full object-contain pointer-events-none pixelated"
        />

        {/* Collapsible Bottom 3D & Multidirectional Spritesheet Bar */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[96%] bg-[var(--pm-bg-panel)]/95 border border-[var(--pm-border)] rounded-lg px-3 py-1.5 flex items-center gap-3 text-xs shadow-xl whitespace-nowrap overflow-x-auto">
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--pm-text-secondary)]">Dirs</span>
            <select
              aria-label="Turntable Directions"
              value={s3d.turntable.directions}
              onChange={(e) => updateScene3D({ turntable: { ...s3d.turntable, directions: Number(e.target.value) } })}
              className="px-1.5 py-0.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
            >
              {[1, 4, 8, 16].map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--pm-text-secondary)]">Frames/Dir</span>
            <input
              type="number"
              min={1}
              max={16}
              value={s3d.turntable.framesPerDirection}
              onChange={(e) =>
                updateScene3D({ turntable: { ...s3d.turntable, framesPerDirection: Math.max(1, Number(e.target.value) || 1) } })
              }
              className="w-11 px-1.5 py-0.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
            />
          </div>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={s3d.edgeDetectionEnabled}
              onChange={(e) => updateScene3D({ edgeDetectionEnabled: e.target.checked })}
            />
            <span>Outlines</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={s3d.ditheringEnabled}
              onChange={(e) => updateScene3D({ ditheringEnabled: e.target.checked })}
            />
            <span>Dither</span>
          </label>
          {modelObj && modelCfg && (
            <label className="flex items-center gap-1.5">
              <span className="text-[var(--pm-text-secondary)]">Tint</span>
              <input
                type="color"
                value={modelCfg.color}
                onChange={(e) => updateObjectProps(modelObj.id, { model3d: { ...modelCfg, color: e.target.value } }, false)}
                className="w-6 h-5 rounded border border-[var(--pm-border)] bg-transparent"
              />
            </label>
          )}
          <button
            type="button"
            disabled={capturingSheet}
            onClick={handleGenerateMultidirectionalSheet}
            className="px-3 py-1 rounded bg-[#8B79FF] hover:bg-[#7A66F5] text-white font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            {capturingSheet ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
            Capture {s3d.turntable.directions}-Dir Sheet
          </button>
        </div>
      </div>

      {/* Turntable Preview Drawer */}
      {turntableFrames.length > 0 && (
        <div className="h-36 border-t border-[var(--pm-border)] bg-[var(--pm-bg-panel)] p-2.5 flex flex-col gap-2 shrink-0">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 font-semibold">
              <Grid className="w-3.5 h-3.5 text-[#38C9B0]" />
              <span>Multidirectional Preview ({turntableFrames.length} frames)</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  exportMultidirectionalSheet(
                    turntableFrames,
                    s3d.turntable.framesPerDirection,
                    2,
                    2,
                    project.settings.name.toLowerCase().replace(/\s+/g, '_')
                  )
                }
                className="px-3 py-1 rounded bg-[#38C9B0] text-[#141414] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download PNG + JSON ZIP
              </button>
              <button
                type="button"
                onClick={() => setTurntableFrames([])}
                className="px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-x-auto flex items-center gap-2">
            {turntableFrames.map((tf, idx) => (
              <div key={idx} className="shrink-0 flex flex-col items-center gap-0.5">
                <img
                  src={tf.dataUrl}
                  alt={`${tf.directionLabel} frame ${tf.frameIndex}`}
                  className="w-16 h-16 rounded border border-[var(--pm-border)] bg-[#141414] pixelated"
                />
                <span className="text-[10px] font-mono-tabular text-[var(--pm-text-secondary)]">
                  {tf.directionLabel} #{tf.frameIndex}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <input
        ref={modelFileRef}
        type="file"
        accept=".glb,.gltf,.obj"
        className="hidden"
        onChange={handleImport3DModel}
      />
    </div>
  );
};
