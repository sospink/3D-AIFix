import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { buildEnvironment } from './environment';
import type { ExhibitCamera, ExhibitMotion, ExhibitScene } from '../../features/exhibits/types';

function disposeTree(root: T.Object3D) {
  const materials = new Set<T.Material>(),
    textures = new Set<T.Texture>(),
    geometries = new Set<T.BufferGeometry>();
  root.traverse((o) => {
    if (o instanceof Reflector) o.getRenderTarget().dispose();
    if (o instanceof T.DirectionalLight) o.shadow.dispose();
    if (o instanceof T.SkinnedMesh) o.skeleton.dispose();
    if (o instanceof T.InstancedMesh) o.dispose();
    if (o instanceof T.Mesh || o instanceof T.LineSegments) {
      geometries.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m);
    }
  });
  for (const m of materials) {
    for (const v of Object.values(m)) if (v instanceof T.Texture) textures.add(v);
    m.dispose();
  }
  for (const t of textures) {
    if (typeof ImageBitmap !== 'undefined' && t.image instanceof ImageBitmap) t.image.close();
    t.dispose();
  }
  geometries.forEach((g) => g.dispose());
  root.removeFromParent();
}

async function readModel(url: string, signal: AbortSignal, onDecode?: () => void) {
  const file = new URL(url, window.location.origin);
  if (file.origin !== location.origin || !file.pathname.startsWith('/api/v1/'))
    throw Error('展示文件必须由当前项目授权读取。');
  const res = await fetch(file, { credentials: 'same-origin', signal, cache: 'no-store' });
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event('aifix:session-expired'));
    throw Error('无法读取展示文件，请检查项目权限。');
  }
  const limit = 100 * 1024 * 1024;
  if (Number(res.headers.get('Content-Length')) > limit) throw Error('该模型超过展厅加载上限。');
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > limit || bytes.byteLength < 20) throw Error('展示文件大小无效。');
  signal.throwIfAborted();
  onDecode?.();
  const manager = new T.LoadingManager();
  manager.setURLModifier((path) => {
    if (path.startsWith('blob:') || path.startsWith('data:')) return path;
    throw Error('模型包含未内嵌的外部资源。');
  });
  const model = await new GLTFLoader(manager).parseAsync(bytes, '');
  const root = model.scene;
  if (signal.aborted) {
    disposeTree(root);
    throw new DOMException('取消读取', 'AbortError');
  }
  const bounds = new T.Box3().setFromObject(root),
    size = bounds.getSize(new T.Vector3()),
    center = bounds.getCenter(new T.Vector3());
  const max = Math.max(size.x, size.y, size.z);
  if (!Number.isFinite(max) || max <= 0) {
    disposeTree(root);
    throw Error('模型没有可展示的几何。');
  }
  return { root, center, scale: 1.52 / max, height: size.y * 1.52 / max, minY: bounds.min.y, clip: model.animations[0] };
}

export function createExhibitPlayer(host: HTMLElement) {
  const compact = host.clientWidth < 640 || matchMedia('(prefers-reduced-motion: reduce)').matches;
  let renderer: T.WebGLRenderer;
  try {
    renderer = new T.WebGLRenderer({ antialias: !compact, alpha: false });
  } catch {
    throw Error('当前设备无法启动三维视口。');
  }
  const scene = new T.Scene();
  const horizon = getComputedStyle(host).getPropertyValue('--kin-page-background').trim() || '#141617';
  const framingArea = host.querySelector<HTMLElement>('.exhibit-framing-area');
  const camera = new T.PerspectiveCamera(39, 1, 0.04, 90);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.maxPolarAngle = Math.PI * 0.484;
  controls.minDistance = 1.5;
  controls.maxDistance = 11;
  controls.enableDamping = true;
  controls.enablePan = false;
  renderer.setPixelRatio(Math.min(devicePixelRatio, compact ? 1 : 1.5));
  renderer.shadowMap.enabled = !compact;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  const room = new RoomEnvironment(),
    pm = new T.PMREMGenerator(renderer),
    envTexture = pm.fromScene(room, 0.04);
  room.dispose();
  pm.dispose();
  scene.environment = envTexture.texture;
  scene.environmentIntensity = 0.72;
  const envelope = new T.Group();
  scene.add(envelope);
  let item: Awaited<ReturnType<typeof readModel>> | null = null;
  let mixer: T.AnimationMixer | null = null;
  let action: T.AnimationAction | null = null;
  let mode: ExhibitMotion = 'STATIC',
    playing = true,
    frame = 0,
    redraw = true,
    last = performance.now(),
    env: T.Group | null = null;
  let savedCamera: ExhibitCamera | null = null;
  let studio = false;
  let hasFrame = false;
  let galleryFrame: ExhibitCamera | null = null;
  let studioFrame: ExhibitCamera | null = null;
  function setScene(layout: ExhibitScene | null, nextStudio = false) {
    const changedMode = studio !== nextStudio;
    if (changedMode && hasFrame) {
      if (studio) studioFrame = cameraFrame();
      else galleryFrame = cameraFrame();
    }
    studio = nextStudio;
    if (env) disposeTree(env);
    env = buildEnvironment(scene, layout, compact, studio, horizon);
    scene.environmentIntensity = studio ? 1.18 : 0.72;
    savedCamera = studio ? null : layout?.camera ?? null;
    if (item) {
      if (changedMode || savedCamera) applyFrame(savedCamera ?? (studio ? studioFrame : galleryFrame));
    }
    redraw = true;
  }
  function applyFrame(frame: ExhibitCamera | null) {
    // Drain deferred damping before setting the saved camera frame.
    controls.enableDamping = false;
    controls.update();
    if (frame) {
      camera.position.copy(frame.position);
      controls.target.copy(frame.target);
    } else {
      const front = studio ? 0.73 : 1;
      camera.position.set(2.95 * front, 1.67 * front, -4.05 * front);
      controls.target.set(0, Math.min(0.78, Math.max(0.25, (item?.height ?? 1.52) * 0.47)), 0.05);
    }
    camera.fov = frame?.fov ?? 39;
    camera.updateProjectionMatrix();
    controls.update();
    controls.enableDamping = true;
    hasFrame = true;
    redraw = true;
  }
  function cameraFrame(): ExhibitCamera {
    const point = ({ x, y, z }: T.Vector3) => ({ x, y, z });
    return { position: point(camera.position), target: point(controls.target), fov: camera.fov };
  }
  function setMotion(value: ExhibitMotion) {
    mode = value;
    envelope.rotation.y = 0;
    if (item) {
      const walking = mode === 'ANIMATION' && item.clip?.name !== 'REFORM_PRESET_TURNTABLE';
      envelope.position.z = -item.center.z * item.scale + (walking ? 1.4 : 0);
    }
    if (action) {
      action.stop();
      if (mode === 'ANIMATION') action.reset().play();
    }
    last = performance.now();
    redraw = true;
  }
  function resize() {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (w && h) {
      renderer.setSize(w, h, false);
      const framingHeight = framingArea?.clientHeight || h;
      camera.clearViewOffset();
      camera.aspect = w / h;
      if (framingHeight < h) camera.setViewOffset(w, framingHeight, 0, 0, w, h);
      camera.updateProjectionMatrix();
      redraw = true;
    }
  }
  function render(now: number) {
    frame = requestAnimationFrame(render);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (document.hidden) return;
    if (playing) {
      if (mode === 'ANIMATION') mixer?.update(dt);
      if (mode === 'TURNTABLE') envelope.rotation.y += dt * 0.2;
    }
    const moving = controls.update();
    if (redraw || moving || (playing && mode !== 'STATIC')) {
      renderer.render(scene, camera);
      redraw = false;
    }
  }
  const observer = new ResizeObserver(resize);
  function clearModel() {
    if (item) {
      mixer?.stopAllAction();
      mixer?.uncacheRoot(item.root);
      disposeTree(item.root);
    }
    item = null;
    mixer = null;
    action = null;
    redraw = true;
  }
  async function loadModel(url: string, signal: AbortSignal, onDecode?: () => void) {
    const next = await readModel(url, signal, onDecode);
    if (signal.aborted || (mode === 'ANIMATION' && !next.clip)) {
      disposeTree(next.root);
      if (signal.aborted) throw new DOMException('取消读取', 'AbortError');
      throw Error('展示模型没有可播放的动作。');
    }
    clearModel();
    item = next;
    envelope.scale.setScalar(item.scale);
    envelope.position.set(-item.center.x * item.scale, -item.minY * item.scale, -item.center.z * item.scale);
    envelope.add(item.root);
    item.root.traverse((o) => { if (o instanceof T.Mesh) o.castShadow = true; });
    mixer = new T.AnimationMixer(item.root);
    action = item.clip ? mixer.clipAction(item.clip) : null;
    setMotion(mode);
    if (savedCamera || !hasFrame) applyFrame(savedCamera);
    renderer.render(scene, camera);
    redraw = false;
    return next.clip?.name === 'REFORM_PRESET_TURNTABLE';
  }
  function dispose() {
    cancelAnimationFrame(frame);
    observer.disconnect();
    controls.dispose();
    clearModel();
    disposeTree(scene);
    envTexture.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  }
  try {
    host.append(renderer.domElement);
    resize();
    observer.observe(host);
    if (framingArea) observer.observe(framingArea);
    render(performance.now());
  } catch (e) {
    dispose();
    throw e;
  }
  return {
    dispose,
    reset: () => applyFrame(savedCamera),
    loadModel,
    clearModel,
    cameraFrame,
    setScene,
    setMotion,
    setPlaying: (v: boolean) => {
      playing = v;
      redraw = true;
    },
    capture: async () => {
      renderer.render(scene, camera);
      const blob = await new Promise<Blob>((resolve, reject) =>
        renderer.domElement.toBlob(
          (result) => (result ? resolve(result) : reject(Error('无法保存当前视角'))),
          'image/jpeg',
          0.9,
        ),
      );
      return new File([blob], '展厅取景.jpg', { type: 'image/jpeg' });
    },
  };
}
