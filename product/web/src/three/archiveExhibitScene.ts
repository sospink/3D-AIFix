import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { BuiltRepairModel } from './modelBuilder';

export type ExhibitFinish = 'original' | 'ice' | 'pearl' | 'violet';
const finishes = {
  ice: { color: '#66d7ff', roughness: .24, metalness: .7 },
  pearl: { color: '#dfdbea', roughness: .22, metalness: .8 },
  violet: { color: '#bba2ef', roughness: .27, metalness: .65 },
};

/** Presentation lighting only: never modifies the stored archive or its geometry. */
export function createArchiveExhibitScene(host: HTMLElement, model: BuiltRepairModel, gallery = false) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = gallery ? .85 : 1.15;
  renderer.shadowMap.enabled = gallery;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const environment = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(environment, .04);
  scene.environment = target.texture;
  scene.environmentIntensity = gallery ? .55 : 1;
  environment.dispose(); pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(38, 1, .1, 100);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 5; controls.maxDistance = 16;
  controls.minPolarAngle = .35; controls.maxPolarAngle = Math.PI * .77;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  controls.autoRotateSpeed = .65;
  let spinning = !reduced.matches;
  controls.autoRotate = spinning;
  const motionChanged = () => { spinning = !reduced.matches; controls.autoRotate = spinning; };
  reduced.addEventListener('change', motionChanged);
  const reset = () => {
    const narrow = host.clientWidth < 600;
    camera.position.set(narrow ? 7 : 5.6, 2.7, narrow ? 11.8 : 8.4);
    if (gallery) camera.position.set(1.1, 3.5, 8.9);
    controls.target.set(0, .05, 0); controls.update();
  };
  reset();
  const pivot = new THREE.Group();
  scene.add(pivot);
  model.root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model.observedGroup);
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  if (!Number.isFinite(size.length()) || size.length() <= 0) throw new Error('模型没有可展示的有效几何。');
  model.root.position.sub(center);
  pivot.add(model.root);
  // buildLocalModel already normalizes to four units; recenter its transformed bounds.
  model.root.updateMatrixWorld(true);
  const normalized = new THREE.Box3().setFromObject(model.observedGroup);
  model.root.position.sub(normalized.getCenter(new THREE.Vector3()));
  scene.add(new THREE.HemisphereLight('#ede9ff', '#313544', gallery ? .8 : 2));
  const lights = gallery ? [
    { color: '#ffd6a1', position: [-4, 4, 2], power: 88 },
    { color: '#fff3e0', position: [2, 4, -2], power: 40 },
  ] : [
    { color: '#95eaff', position: [-4, 2, 3], power: 60 },
    { color: '#bc8bff', position: [4, 3, -2], power: 80 },
    { color: '#e2e626', position: [-4, -1, -2], power: 30 },
  ];
  for (const light of lights) {
    const lamp = new THREE.PointLight(light.color, light.power, 18, 2);
    lamp.position.set(...light.position as [number, number, number]); scene.add(lamp);
  }
  const floor = gallery ? new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: .3 })) : null;
  if (floor) {
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -size.y / 2 - .012;
    floor.receiveShadow = true;
    scene.add(floor);
    const sun = new THREE.DirectionalLight('#ffdbb2', 2);
    sun.position.set(-5, 6, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.normalBias = .025;
    scene.add(sun);
    model.observedGroup.traverse(child => { if (child instanceof THREE.Mesh) child.castShadow = true; });
  }
  const meshes: { mesh: THREE.Mesh; original: THREE.Material | THREE.Material[] }[] = [];
  model.observedGroup.traverse(child => {
    if (child instanceof THREE.Mesh) meshes.push({ mesh: child, original: child.material });
  });
  let exhibitMaterial: THREE.MeshPhysicalMaterial | null = null;
  const setFinish = (finish: ExhibitFinish) => {
    for (const { mesh, original } of meshes) mesh.material = original;
    exhibitMaterial?.dispose(); exhibitMaterial = null;
    if (finish === 'original') return;
    exhibitMaterial = new THREE.MeshPhysicalMaterial({ ...finishes[finish], clearcoat: 1, clearcoatRoughness: .12, side: THREE.DoubleSide });
    for (const { mesh } of meshes) mesh.material = exhibitMaterial;
  };
  const resize = () => {
    const { width, height } = host.getBoundingClientRect();
    camera.aspect = width / Math.max(height, 1); camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  };
  const observer = new ResizeObserver(resize); observer.observe(host); resize();
  const clock = new THREE.Clock();
  let frame = 0;
  const render = () => {
    frame = requestAnimationFrame(render);
    if (document.hidden) return;
    const seconds = clock.getElapsedTime();
    pivot.position.y = gallery || reduced.matches ? 0 : Math.sin(seconds * .8) * .065;
    controls.update(); renderer.render(scene, camera);
  };
  render();
  return {
    setFinish, reset,
    setSpinning(value: boolean) { spinning = value; controls.autoRotate = spinning; },
    dispose() {
      cancelAnimationFrame(frame); observer.disconnect();
      reduced.removeEventListener('change', motionChanged);
      controls.dispose();
      setFinish('original');
      model.dispose();
      floor?.geometry.dispose(); floor?.material.dispose();
      scene.traverse(child => { if (child instanceof THREE.DirectionalLight) child.shadow.dispose(); });
      target.dispose();
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    },
  };
}
