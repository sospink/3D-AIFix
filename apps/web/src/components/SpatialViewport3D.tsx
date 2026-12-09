import React, { useEffect, useRef, useState } from 'react';
import { CanvasLoading } from './CanvasLoading';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BuiltRepairModel, buildRepairModelForAsset } from '../three/modelBuilder';
import {
  createCeramicMicroGrainTexture,
  createContactShadowTexture,
  createInfiniteScaleGrid,
} from '../three/sceneEnvironment';
import {
  CameraPose,
  DEFAULT_STUDIO_CAMERA,
  getRegionAnchorWorldPoint,
} from '../three/viewportMath';

export type SpatialInteractionMode = 'orbit' | 'pan' | 'select';

export interface ProjectedAnchor {
  x: number;
  y: number;
  visible: boolean;
  width: number;
  height: number;
}

export interface SpatialViewport3DProps {
  assetId: string;
  showPatch: boolean;
  showBoundary: boolean;
  patchOpacity: number; // 0..1
  patchOnly: boolean;
  wireframe: boolean;
  measureMode: boolean;
  selectedRegion: 'R-01' | 'O-01' | 'F-01' | null;
  interactionMode: SpatialInteractionMode;
  resetSignal?: number;
  externalCameraPose?: CameraPose | null;
  /** Optional composition for embedded previews; also used by the reset control. */
  homeCameraPose?: CameraPose;
  /** Object media shares the containing panel surface, without the studio floor. */
  presentation?: 'studio' | 'object';
  cameraSyncSourceId?: string;
  viewportId?: string;
  onSelectRegion?: (region: 'R-01' | 'O-01' | 'F-01') => void;
  onPickObservedPoint?: (point: [number, number, number]) => void;
  onPickBoundary?: (id: string) => void;
  onCameraPoseChange?: (pose: CameraPose, sourceId: string) => void;
  onQuaternionChange?: (q: [number, number, number, number]) => void;
  onAnchorProject?: (anchor: ProjectedAnchor) => void;
  testId?: string;
  /** Explicit actual geometry anchor; null disables demo semantic anchors. */
  anchorPoint?: [number, number, number] | null;
  onPreviewImage?: (dataUrl: string) => void;
  boundingBoxMeasurement?: boolean;
}

const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();
const _projVec = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const SpatialViewport3D: React.FC<SpatialViewport3DProps> = ({
  assetId,
  showPatch,
  showBoundary,
  patchOpacity,
  patchOnly,
  wireframe,
  measureMode,
  selectedRegion,
  interactionMode,
  resetSignal = 0,
  externalCameraPose,
  homeCameraPose = DEFAULT_STUDIO_CAMERA,
  presentation = 'studio',
  cameraSyncSourceId,
  viewportId = 'main',
  onSelectRegion,
  onPickObservedPoint,
  onPickBoundary,
  onCameraPoseChange,
  onQuaternionChange,
  onAnchorProject,
  testId = 'spatial-viewport-3d',
  anchorPoint,
  onPreviewImage,
  boundingBoxMeasurement = false,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const homeCameraRef = useRef(homeCameraPose);
  homeCameraRef.current = homeCameraPose;
  const [webglError, setWebglError] = useState(false);
  const [firstFrame, setFirstFrame] = useState(false);

  // Store latest props & callbacks in refs so scene never tears down on UI updates
  const callbacksRef = useRef({
    onPickBoundary,
    onPickObservedPoint,
    onSelectRegion,
    onCameraPoseChange,
    onQuaternionChange,
    onAnchorProject,
    onPreviewImage,
  });
  callbacksRef.current = {
    onPickBoundary,
    onPickObservedPoint,
    onSelectRegion,
    onCameraPoseChange,
    onQuaternionChange,
    onAnchorProject,
    onPreviewImage,
  };

  const stateRef = useRef({
    assetId,
    showPatch,
    showBoundary,
    patchOpacity,
    patchOnly,
    wireframe,
    measureMode,
    selectedRegion,
    interactionMode,
    anchorPoint,
    boundingBoxMeasurement,
  });
  stateRef.current = {
    assetId,
    showPatch,
    showBoundary,
    patchOpacity,
    patchOnly,
    wireframe,
    measureMode,
    selectedRegion,
    interactionMode,
    anchorPoint,
    boundingBoxMeasurement,
  };

  // Internal imperative scene handles
  const sceneHandleRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    model: BuiltRepairModel;
    bumpMap: THREE.Texture;
    currentAssetId: string;
    requestRender: () => void;
    triggerReset: () => void;
    applyVisualProps: () => void;
    applyExternalPose: (pose: CameraPose) => void;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: presentation === 'object',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const initW = Math.max(container.clientWidth, 320);
    const initH = Math.max(container.clientHeight, 240);
    renderer.setSize(initW, initH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // The studio horizon follows the same page surface as the workspace.
    const bgHex = getComputedStyle(container).getPropertyValue('--kin-page-background').trim() || '#141617';
    const scene = new THREE.Scene();
    let boundingHelper: THREE.Box3Helper | null = null;
    let boundingHelperAsset = '';
    scene.background = presentation === 'object' ? null : new THREE.Color(bgHex);
    scene.fog = presentation === 'object' ? null : new THREE.Fog(bgHex, 15, 38);

    // Procedural Studio Environment Map (RoomEnvironment via PMREM)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.28;
    pmremGenerator.dispose();

    // 2. Slightly elevated 3/4 perspective camera showing front, side, and top simultaneously
    const computeAdaptiveFov = (aspect: number) =>
      aspect < 0.88 ? Math.min(46, 35 / Math.pow(Math.max(aspect, 0.52) / 0.88, 0.5)) : 35;

    const initAspect = initW / initH;
    const camera = new THREE.PerspectiveCamera(computeAdaptiveFov(initAspect), initAspect, 0.1, 120);
    camera.position.set(...homeCameraRef.current.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...homeCameraRef.current.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.78;
    controls.zoomSpeed = 0.9;
    controls.panSpeed = 0.75;
    controls.minDistance = viewportId.startsWith('studio-server-') ? .35 : 5.2;
    controls.maxDistance = 22.0;
    controls.minPolarAngle = 0.12;
    controls.maxPolarAngle = viewportId.startsWith('studio-server-') ? Math.PI - .04 : Math.PI / 2 - .04;
    controls.update();

    // 3. Sculpted three-point studio lighting rig with directional side-key, cool rim, and restrained fill
    const hemiLight = new THREE.HemisphereLight('#C2CFDC', '#15181B', 0.44);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFF3E2', 2.28);
    keyLight.position.set(7.4, 7.8, 4.6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 28;
    const d = 5.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    // Side/back cool rim light to carve cylindrical turn, hollow rim lip, and fracture step
    const rimLight = new THREE.DirectionalLight('#9AC0E0', 1.12);
    rimLight.position.set(-7.6, 5.0, -5.2);
    scene.add(rimLight);

    // Restrained opposite side fill so shadow side retains rich tonal modeling
    const fillLight = new THREE.DirectionalLight('#DDD6CA', 0.24);
    fillLight.position.set(-4.5, 2.8, 5.2);
    scene.add(fillLight);

    // 4. Infinite deep graphite ground plane + soft radial/cast contact shadow + delicate scale grid
    const groundGeo = new THREE.PlaneGeometry(140, 140);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      color: '#191C1F',
      roughness: 0.94,
      metalness: 0.02,
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.position.y = 0;
    groundMesh.receiveShadow = true;
    groundMesh.visible = presentation !== 'object';
    scene.add(groundMesh);

    const contactTex = createContactShadowTexture();
    const contactGeo = new THREE.PlaneGeometry(8.8, 8.8);
    contactGeo.rotateX(-Math.PI / 2);
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: presentation === 'object' ? .5 : .85,
      depthWrite: false,
    });
    const contactShadowMesh = new THREE.Mesh(contactGeo, contactMat);
    contactShadowMesh.position.y = 0.003;
    contactShadowMesh.renderOrder = 0;
    scene.add(contactShadowMesh);

    const scaleGrid = createInfiniteScaleGrid();
    scaleGrid.visible = false;
    scene.add(scaleGrid);

    // 5. Procedural 3D Asset Model
    const bumpMap = createCeramicMicroGrainTexture();
    bumpMap.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const initialModel = buildRepairModelForAsset(stateRef.current.assetId, bumpMap);
    scene.add(initialModel.root);

    // On-demand render scheduler with software-WebGL fence pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let isDisposed = false;
    let presented = false;
    setFirstFrame(false);
    let isResettingCamera = false;
    let lastEmitTs = 0;
    let previewedAsset = '';

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (isDisposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 60);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 60);
      }
    }

    let previousQuaternion: [number, number, number, number] | undefined;
    let previousAnchor: ProjectedAnchor | undefined;
    function emitCameraTelemetry(force = false) {
      const now = performance.now();
      if (!force && now - lastEmitTs < 45) return;
      lastEmitTs = now;
      const q = camera.quaternion;
      const quaternion: [number, number, number, number] = [q.x, q.y, q.z, q.w];
      if (!previousQuaternion || quaternion.some((value, index) => value !== previousQuaternion![index])) {
        previousQuaternion = quaternion;
        callbacksRef.current.onQuaternionChange?.(quaternion);
      }

      const onProject = callbacksRef.current.onAnchorProject;
      if (onProject) {
        const w = container?.clientWidth || initW;
        const h = container?.clientHeight || initH;
        const region = stateRef.current.selectedRegion;
        let anchor: ProjectedAnchor;
        if (!region || stateRef.current.anchorPoint === null) {
          anchor = { x: 0, y: 0, visible: false, width: w, height: h };
        } else {
          const [ax, ay, az] = stateRef.current.anchorPoint ?? getRegionAnchorWorldPoint(stateRef.current.assetId, region);
          _projVec.set(ax, ay, az).project(camera);
          const visible = _projVec.z >= -1 && _projVec.z <= 1;
          const sx = (_projVec.x * 0.5 + 0.5) * w;
          const sy = (-_projVec.y * 0.5 + 0.5) * h;
          anchor = { x: sx, y: sy, visible, width: w, height: h };
        }
        if (!previousAnchor || anchor.x !== previousAnchor.x || anchor.y !== previousAnchor.y ||
          anchor.visible !== previousAnchor.visible || anchor.width !== previousAnchor.width || anchor.height !== previousAnchor.height) {
          previousAnchor = anchor;
          onProject(anchor);
        }
      }
    }

    function requestRender() {
      if (isDisposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = window.requestAnimationFrame(() => {
        if (isDisposed) return;
        renderDirty = false;

        // Handle smooth camera reset transition
        if (isResettingCamera) {
          _targetPos.set(...homeCameraRef.current.position);
          _targetLook.set(...homeCameraRef.current.target);
          if (isSoftwareGl) {
            camera.position.copy(_targetPos);
            controls.target.copy(_targetLook);
            isResettingCamera = false;
          } else {
            camera.position.lerp(_targetPos, 0.16);
            controls.target.lerp(_targetLook, 0.16);
            if (
              camera.position.distanceTo(_targetPos) < 0.03 &&
              controls.target.distanceTo(_targetLook) < 0.02
            ) {
              camera.position.copy(_targetPos);
              controls.target.copy(_targetLook);
              isResettingCamera = false;
            } else {
              renderDirty = true;
            }
          }
          controls.update();
          emitCameraTelemetry(true);
        } else if (!isSoftwareGl) {
          const moved = controls.update();
          if (moved) {
            renderDirty = true;
            emitCameraTelemetry(false);
          }
        }

        renderer.render(scene, camera);
        if (!presented) {
          presented = true;
          setFirstFrame(true);
        }
        if (callbacksRef.current.onPreviewImage && previewedAsset !== stateRef.current.assetId) {
          const current = sceneHandleRef.current;
          if (current) {
            try {
              const bounds = new THREE.Box3().setFromObject(current.model.observedGroup);
              const min = new THREE.Vector2(Infinity, Infinity), max = new THREE.Vector2(-Infinity, -Infinity);
              for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
                const point = new THREE.Vector3(x, y, z).project(camera);
                const px = (point.x * .5 + .5) * renderer.domElement.width;
                const py = (-point.y * .5 + .5) * renderer.domElement.height;
                min.min(new THREE.Vector2(px, py)); max.max(new THREE.Vector2(px, py));
              }
              const padding = Math.max(max.x - min.x, max.y - min.y) * .14;
              const left = Math.max(0, min.x - padding), top = Math.max(0, min.y - padding);
              const width = Math.min(renderer.domElement.width - left, max.x - min.x + padding * 2);
              const height = Math.min(renderer.domElement.height - top, max.y - min.y + padding * 2);
              if (width > 0 && height > 0) {
                const thumbnail = document.createElement('canvas'); thumbnail.width = 88; thumbnail.height = 68;
                const context = thumbnail.getContext('2d');
                if (context) {
                  context.fillStyle = '#171A1C'; context.fillRect(0, 0, 88, 68);
                  const factor = Math.min(88 / width, 68 / height);
                  context.drawImage(renderer.domElement, left, top, width, height,
                    (88 - width * factor) / 2, (68 - height * factor) / 2, width * factor, height * factor);
                  callbacksRef.current.onPreviewImage(thumbnail.toDataURL('image/jpeg', .8));
                  previewedAsset = stateRef.current.assetId;
                }
              }
            } catch { /* Thumbnail failure never replaces or blocks actual model viewing. */ }
          }
        }

        const done = () => {
          renderBusy = false;
          if (renderDirty && !isDisposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const applyVisualProps = () => {
      const h = sceneHandleRef.current;
      if (!h) return;
      const st = stateRef.current;
      const m = h.model;

      // Update OrbitControls mouse mapping for orbit vs pan mode
      if (st.interactionMode === 'pan') {
        controls.mouseButtons = {
          LEFT: THREE.MOUSE.PAN,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.ROTATE,
        };
      } else {
        controls.mouseButtons = {
          LEFT: THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        };
      }

      // Observed retained geometry visibility & patch-only ghosting
      m.observedMaterials.forEach((mat) => {
        if (st.patchOnly) {
          mat.transparent = true;
          mat.opacity = 0.14;
          mat.depthWrite = false;
        } else {
          mat.transparent = false;
          mat.opacity = 1.0;
          mat.depthWrite = true;
        }
        mat.needsUpdate = true;
      });

      // Patch visibility & opacity
      m.patchGroup.visible = st.showPatch;
      const isR01Selected = st.selectedRegion === 'R-01';
      m.patchMaterials.forEach((mat) => {
        mat.opacity = st.patchOpacity;
        mat.depthWrite = st.patchOpacity >= 0.96;
        mat.emissiveIntensity = isR01Selected ? 0.36 : 0.16;
        mat.needsUpdate = true;
      });

      // Coral boundary visibility & crisp semantic coral highlight when R-01 selected
      m.boundaryGroup.visible = st.showBoundary;
      m.boundaryMaterials.forEach((mat) => {
        mat.color.set(isR01Selected ? '#F27D72' : '#E0776D');
        mat.emissiveIntensity = isR01Selected ? 0.52 : 0.22;
        mat.needsUpdate = true;
      });

      // Region highlights
      m.openingHighlight.visible = st.selectedRegion === 'O-01';
      m.baseHighlight.visible = st.selectedRegion === 'F-01';

      // Wireframe & spatial measurement bars (low-contrast floor grid off by default per DESIGN.md)
      m.wireframeGroup.visible = st.wireframe;
      m.measureGroup.visible = st.measureMode;
      scaleGrid.visible = st.measureMode || st.wireframe;
      if (st.boundingBoxMeasurement && boundingHelperAsset !== st.assetId) {
        if (boundingHelper) {
          scene.remove(boundingHelper); boundingHelper.geometry.dispose();
          (boundingHelper.material as THREE.Material).dispose();
        }
        m.observedGroup.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(m.observedGroup);
        boundingHelper = new THREE.Box3Helper(box, '#8BC7E8');
        scene.add(boundingHelper); boundingHelperAsset = st.assetId;
      }
      if (boundingHelper) boundingHelper.visible = st.boundingBoxMeasurement && st.measureMode;

      emitCameraTelemetry(true);
      requestRender();
    };

    const applyExternalPose = (pose: CameraPose) => {
      isResettingCamera = false;
      camera.position.set(...pose.position);
      controls.target.set(...pose.target);
      controls.update();
      emitCameraTelemetry(true);
      requestRender();
    };

    sceneHandleRef.current = {
      scene,
      camera,
      controls,
      model: initialModel,
      bumpMap,
      currentAssetId: stateRef.current.assetId,
      requestRender,
      triggerReset: () => {
        isResettingCamera = true;
        requestRender();
      },
      applyVisualProps,
      applyExternalPose,
    };

    // OrbitControls listeners
    let isApplyingExternal = false;
    const handleControlsStart = () => {
      isResettingCamera = false;
    };
    const handleControlsChange = () => {
      if (isApplyingExternal) return;
      emitCameraTelemetry(false);
      callbacksRef.current.onCameraPoseChange?.(
        {
          position: [camera.position.x, camera.position.y, camera.position.z],
          target: [controls.target.x, controls.target.y, controls.target.z],
        },
        viewportId
      );
      requestRender();
    };
    controls.addEventListener('start', handleControlsStart);
    controls.addEventListener('change', handleControlsChange);

    // Click & Hover Raycasting for defect / opening / base selection
    let pointerDownXY = { x: 0, y: 0 };
    let lastHoverTs = 0;

    const getCanvasNDC = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownXY = { x: e.clientX, y: e.clientY };
    };

    const handlePointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - pointerDownXY.x, e.clientY - pointerDownXY.y);
      if (moved > 5) return; // Ignore orbit drags
      const h = sceneHandleRef.current;
      if (!h) return;
      getCanvasNDC(e);
      _raycaster.setFromCamera(_ndc, camera);
      if (callbacksRef.current.onPickObservedPoint) {
        const hit = _raycaster.intersectObject(h.model.observedGroup, true)[0];
        if (hit) callbacksRef.current.onPickObservedPoint(h.model.root.worldToLocal(hit.point.clone()).toArray());
        return;
      }
      const hits = _raycaster.intersectObjects(h.model.interactables, false);
      if (hits.length > 0) {
        if (hits[0].object.userData.boundaryId && callbacksRef.current.onPickBoundary) {
          callbacksRef.current.onPickBoundary(hits[0].object.userData.boundaryId);
          return;
        }
        const regionId = hits[0].object.userData.regionId as
          | 'R-01'
          | 'O-01'
          | 'F-01'
          | undefined;
        if (regionId) {
          callbacksRef.current.onSelectRegion?.(regionId);
        }
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTs < 60) return;
      lastHoverTs = now;
      const h = sceneHandleRef.current;
      if (!h) return;
      getCanvasNDC(e);
      _raycaster.setFromCamera(_ndc, camera);
      const hits = _raycaster.intersectObjects(h.model.interactables, false);
      if (hits.length > 0) {
        renderer.domElement.style.cursor = 'pointer';
      } else {
        renderer.domElement.style.cursor =
          stateRef.current.interactionMode === 'pan' ? 'move' : 'grab';
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);

    // WebGL context loss resilience
    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    const handleContextRestored = () => {
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    // Responsive ResizeObserver with aspect-safe FOV for narrow split-comparison panes
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 200);
      const h = Math.max(Math.floor(entry.contentRect.height), 180);
      const aspect = w / h;
      camera.aspect = aspect;
      camera.fov = computeAdaptiveFov(aspect);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      emitCameraTelemetry(true);
      requestRender();
    });
    resizeObserver.observe(container);

    // Initial visual sync & render
    applyVisualProps();
    emitCameraTelemetry(true);
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    // Helper flag export for external camera sync
    const origApplyExternal = sceneHandleRef.current.applyExternalPose;
    sceneHandleRef.current.applyExternalPose = (pose: CameraPose) => {
      isApplyingExternal = true;
      origApplyExternal(pose);
      isApplyingExternal = false;
    };

    return () => {
      isDisposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlsStart);
      controls.removeEventListener('change', handleControlsChange);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      sceneHandleRef.current?.model.dispose();
      if (boundingHelper) {
        boundingHelper.geometry.dispose(); (boundingHelper.material as THREE.Material).dispose();
      }
      groundGeo.dispose();
      groundMat.dispose();
      contactGeo.dispose();
      contactMat.dispose();
      contactTex.dispose();
      scaleGrid.geometry.dispose();
      (scaleGrid.material as THREE.Material).dispose();
      bumpMap.dispose();
      envRT.dispose();
      renderer.dispose();
      sceneHandleRef.current = null;
    };
  }, [viewportId, presentation]);

  // Swap 3D asset geometry cleanly without recreating WebGL context
  useEffect(() => {
    const h = sceneHandleRef.current;
    if (!h || h.currentAssetId === assetId) return;
    h.scene.remove(h.model.root);
    h.model.dispose();
    const nextModel = buildRepairModelForAsset(assetId, h.bumpMap);
    h.scene.add(nextModel.root);
    h.model = nextModel;
    h.currentAssetId = assetId;
    h.applyVisualProps();
  }, [assetId]);

  // Sync visual flags & materials on demand
  useEffect(() => {
    sceneHandleRef.current?.applyVisualProps();
  }, [
    showPatch,
    showBoundary,
    patchOpacity,
    patchOnly,
    wireframe,
    measureMode,
    selectedRegion,
    interactionMode,
    anchorPoint,
    boundingBoxMeasurement,
  ]);

  // Smooth camera reset signal
  useEffect(() => {
    if (resetSignal > 0) {
      sceneHandleRef.current?.triggerReset();
    }
  }, [resetSignal]);

  // External synchronized camera pose (for S10 dual viewport or version switch)
  useEffect(() => {
    if (!externalCameraPose) return;
    if (cameraSyncSourceId === viewportId) return;
    sceneHandleRef.current?.applyExternalPose(externalCameraPose);
  }, [externalCameraPose, cameraSyncSourceId, viewportId]);

  if (webglError) {
    return (
      <div className="absolute inset-0 bg-[#15181A] flex flex-col items-center justify-center gap-sm p-lg text-center">
        <span className="font-heading text-heading text-text-primary">WebGL 三维视口不可用</span>
        <span className="font-caption text-caption text-text-muted">
          请检查浏览器硬件加速设置后重试。
        </span>
      </div>
    );
  }

  return (
    <><div
      ref={mountRef}
      data-testid={testId}
      data-asset-id={assetId}
      data-selected-region={selectedRegion ?? 'none'}
      data-wireframe={wireframe ? 'on' : 'off'}
      data-patch-only={patchOnly ? 'on' : 'off'}
      className={`absolute inset-0 w-full h-full overflow-hidden touch-none select-none ${firstFrame ? 'canvas-first-frame' : ''}`}
    />{!firstFrame && <CanvasLoading label="正在渲染首帧" />}</>
  );
};
