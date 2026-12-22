import * as THREE from 'three';
import { MAX_LOCAL_PREVIEW_BYTES } from '../domain/modelInputLimits';
import { randomUuid } from '../shared/runtime/browserCrypto';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { validatePlyMesh } from './plyValidation';
import type { BuiltRepairModel } from './modelBuilder';
import type { ImportWizardState } from '../types';

type Metadata = NonNullable<ImportWizardState['parsedModel']>;
const models = new Map<string, { object: THREE.Group; metadata: Metadata; axis: string }>();
const assetModels = new Map<string, string>();
interface ServerComposition {
  modelId: string;
  patchModelId?: string;
  referenceBounds?: { min: number[]; max: number[] };
  boundaryPoints?: number[][];
  regions?: { id: string; points: number[][]; color: string; active: boolean }[];
  upAxis?: 'Y' | 'Z';
  coordinateScale?: number;
  neutralMaterial?: boolean;
}
const serverModels = new Map<string, ServerComposition>();
const MAX_TRIANGLES = 1_000_000;
// A source version may have no separate display mesh. Budget for its full indexed
// geometry, including the copies made by the viewport, without changing upload limits.
const DENSE_GLB_BYTES = 32 * 1024 ** 2;
const DENSE_GLB_TRIANGLES = 1_500_000;
const DENSE_GLB_VERTICES = 1_000_000;

class PreviewCapacityError extends Error {
  constructor(readonly faceCount: number, readonly vertexCount: number) {
    super('当前预览上限为 100 万三角面，请先简化模型。');
  }
}

/** A compact indexed GLB can exceed the local renderer's budget before it reaches 32 MiB. */
export async function parseUploadPreview(file: File): Promise<Metadata | null> {
  try {
    return await parseModelFile(file);
  } catch (error) {
    if (error instanceof PreviewCapacityError && /\.glb$/i.test(file.name) &&
        error.faceCount <= 5_000_000 && error.vertexCount <= 5_100_000) return null;
    throw error;
  }
}

export function validateModelFile(file: Pick<File, 'name' | 'size'>) {
  if (!/\.(glb|obj|stl|ply)$/i.test(file.name)) throw new Error('请选择 GLB、OBJ、STL 或 PLY 网格主模型。');
  if (!file.size) throw new Error('模型文件为空。');
  if (file.size > MAX_LOCAL_PREVIEW_BYTES) throw new Error('当前本地预览上限为 100 MiB，请先生成轻量版本。');
}

export async function parseModelFile(file: File, source: 'local' | 'authorized' = 'local'): Promise<Metadata> {
  validateModelFile(file);
  const format = file.name.split('.').pop()!.toLowerCase() as Metadata['format'];
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (/^(data:|blob:)/i.test(url)) return url;
    throw new Error('当前 GLB 仅支持内嵌资源，请导出包含贴图的单文件 GLB。');
  });
  let object: THREE.Group;
  if (format === 'glb') {
    const gltf = await new GLTFLoader(manager).parseAsync(await file.arrayBuffer(), '');
    object = gltf.scene;
  } else if (format === 'obj') {
    object = new OBJLoader(manager).parse(await file.text());
  } else if (format === 'ply') {
    const buffer = await file.arrayBuffer();
    validatePlyMesh(buffer);
    const geometry = new PLYLoader(manager).parse(buffer);
    geometry.deleteAttribute('color'); geometry.deleteAttribute('uv'); geometry.computeVertexNormals();
    object = new THREE.Group();
    object.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: '#D8D4CA', roughness: 0.75 })));
  } else {
    object = new THREE.Group();
    object.add(new THREE.Mesh(new STLLoader(manager).parse(await file.arrayBuffer()),
      new THREE.MeshStandardMaterial({ color: '#D8D4CA', roughness: 0.75 })));
  }
  object.updateMatrixWorld(true);
  let faceCount = 0;
  let vertexCount = 0;
  let compactIndexed = source === 'authorized' && format === 'glb' && file.size <= DENSE_GLB_BYTES;
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const position = child.geometry.getAttribute('position');
    if (!position) return;
    if (!child.geometry.index || child instanceof THREE.InstancedMesh || child instanceof THREE.SkinnedMesh ||
        child.morphTargetInfluences?.length) compactIndexed = false;
    for (let i = 0; i < position.array.length; i++) {
      if (!Number.isFinite(position.array[i])) throw new Error('模型包含无效坐标。');
    }
    vertexCount += position.count;
    faceCount += (child.geometry.index?.count ?? position.count) / 3;
  });
  const size = new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3());
  if (!faceCount || ![size.x, size.y, size.z].every(Number.isFinite) ||
      Math.max(size.x, size.y, size.z) <= 0) throw new Error('文件中没有可显示的三角网格。');
  if (faceCount > MAX_TRIANGLES) {
    if (source === 'local') throw new PreviewCapacityError(faceCount, vertexCount);
    if (!compactIndexed || faceCount > DENSE_GLB_TRIANGLES || vertexCount > DENSE_GLB_VERTICES) {
      throw new Error('该文件超过浏览器预览上限。请查看分析后的轻量预览，原始模型无需减面。');
    }
  }
  const id = `local-${randomUuid()}`;
  const metadata: Metadata = { id, fileName: file.name, format, faceCount: Math.floor(faceCount),
    vertexCount, bounds: { x: size.x, y: size.y, z: size.z } };
  models.set(id, { object, metadata, axis: 'Y-Up' });
  return metadata;
}

export function bindLocalModel(assetId: string, modelId: string, axis: string) {
  const record = models.get(modelId);
  if (!record) throw new Error('本地模型会话已失效，请重新选择文件。');
  record.axis = axis;
  assetModels.set(assetId, modelId);
}

export function hasLocalModel(assetId: string) { return assetModels.has(assetId); }

/** Bind only parsed, server-authorized geometry; never fall back to a demo object. */
export function bindServerModel(assetId: string, composition: ServerComposition) {
  if (!models.has(composition.modelId)) throw new Error('模型数据尚未加载。');
  if (composition.patchModelId && !models.has(composition.patchModelId)) throw new Error('补片数据尚未加载。');
  serverModels.set(assetId, composition);
}
export function releaseServerModel(assetId: string, modelIds: string[]) {
  serverModels.delete(assetId);
  for (const id of modelIds) {
    const record = models.get(id);
    if (!record) continue;
    record.object.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.dispose();
      (Array.isArray(child.material) ? child.material : [child.material]).forEach(material => {
        Object.values(material).forEach(value => { if (value instanceof THREE.Texture) value.dispose(); });
        material.dispose();
      });
    });
    for (const [alias, modelId] of assetModels) if (modelId === id) assetModels.delete(alias);
    models.delete(id);
  }
}

function buildServerModel(composition: ServerComposition): BuiltRepairModel | null {
  const source = models.get(composition.modelId);
  if (!source) return null;
  const root = new THREE.Group(), observedGroup = new THREE.Group(), patchGroup = new THREE.Group();
  const boundaryGroup = new THREE.Group(), wireframeGroup = new THREE.Group(), measureGroup = new THREE.Group();
  const observedMaterials: THREE.MeshStandardMaterial[] = [];
  const patchMaterials: THREE.MeshPhysicalMaterial[] = [];
  const boundaryMaterials: THREE.MeshStandardMaterial[] = [];
  const clone = (object: THREE.Group, patch: boolean) => {
    const copy = object.clone(true);
    copy.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry = child.geometry.clone();
      if (patch) {
        const material = new THREE.MeshPhysicalMaterial({
          color: '#EDB263', roughness: .62, metalness: .06, transparent: true, opacity: .8,
          emissive: '#EDB263', emissiveIntensity: .12, side: THREE.DoubleSide,
          polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        });
        child.material = material; patchMaterials.push(material);
      } else {
        const originals = Array.isArray(child.material) ? child.material : [child.material];
        const next = originals.map(material => {
          const copyMaterial = composition.neutralMaterial && material instanceof THREE.MeshPhongMaterial && !material.map
            ? new THREE.MeshStandardMaterial({ color: '#D8D4CA', roughness: .64, metalness: .08, side: material.side })
            : material.clone();
          observedMaterials.push(copyMaterial as THREE.MeshStandardMaterial);
          return copyMaterial;
        });
        child.material = Array.isArray(child.material) ? next : next[0];
      }
      child.castShadow = true; child.receiveShadow = true;
    });
    return copy;
  };
  const observed = clone(source.object, false);
  observed.scale.multiplyScalar(composition.coordinateScale ?? 1);
  if (composition.upAxis === 'Z') observed.rotation.x -= Math.PI / 2;
  observedGroup.add(observed);
  if (composition.patchModelId) {
    const patch = models.get(composition.patchModelId);
    if (patch) patchGroup.add(clone(patch.object, true));
  }
  root.add(observedGroup, patchGroup, boundaryGroup, wireframeGroup, measureGroup);
  root.updateMatrixWorld(true);
  observedGroup.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const wire = wireOverlay(child.geometry, .28);
    wire.applyMatrix4(child.matrixWorld);
    wireframeGroup.add(wire);
  });
  const reference = composition.referenceBounds;
  const bounds = reference ? new THREE.Box3(new THREE.Vector3(...reference.min as [number, number, number]), new THREE.Vector3(...reference.max as [number, number, number])) : new THREE.Box3().setFromObject(observedGroup);
  const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
  const maxSize = Math.max(size.x, size.y, size.z);
  const points = composition.boundaryPoints;
  const interactables: THREE.Object3D[] = [];
  const regions = composition.regions ?? (points ? [{ id: '', points, color: '#F28F85', active: true }] : []);
  for (const region of regions) {
    if (region.points.length <= 2 || region.points.length > 10000) continue;
    const curve = new THREE.CatmullRomCurve3(region.points.map(point => new THREE.Vector3(...point as [number, number, number])), true, 'centripetal');
    const material = new THREE.MeshStandardMaterial({ color: region.color, emissive: region.color, emissiveIntensity: region.active ? .7 : .22, roughness: .6 });
    const loop = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.min(region.points.length * 2, 2000), maxSize * (region.active ? .003 : .002), 5, true), material);
    loop.userData.regionId = 'R-01'; loop.userData.boundaryId = region.id;
    boundaryGroup.add(loop); interactables.push(loop);
    if (!region.id) boundaryMaterials.push(material);
  }
  const scale = 4 / maxSize;
  root.scale.setScalar(scale);
  root.position.set(-center.x * scale, -bounds.min.y * scale + .02, -center.z * scale);
  wireframeGroup.visible = false;
  return { root, observedGroup, patchGroup, boundaryGroup, wireframeGroup, measureGroup,
    openingHighlight: new THREE.Object3D(), baseHighlight: new THREE.Object3D(),
    interactables, observedMaterials, patchMaterials, boundaryMaterials,
    dispose: () => root.traverse(child => {
      const mesh = child as THREE.Mesh;
      mesh.geometry?.dispose();
      (Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []).forEach(material => material.dispose());
    }),
  };
}

/** Each viewport owns geometry/material clones, so compare/unmount cannot dispose another view. */
export function buildLocalModel(assetId: string): BuiltRepairModel | null {
  const composition = serverModels.get(assetId);
  if (composition) return buildServerModel(composition);
  const modelId = assetModels.get(assetId) ?? assetId;
  const record = modelId && models.get(modelId);
  if (!record) return null;
  const observedGroup = new THREE.Group();
  const copy = record.object.clone(true);
  const observedMaterials: THREE.MeshStandardMaterial[] = [];
  copy.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.geometry = child.geometry.clone();
    const original = Array.isArray(child.material) ? child.material : [child.material];
    const materials = original.map((m) => {
      const next = m.clone();
      observedMaterials.push(next as THREE.MeshStandardMaterial);
      return next;
    });
    child.material = Array.isArray(child.material) ? materials : materials[0];
    child.castShadow = true;
    child.receiveShadow = true;
  });
  if (record.axis === 'Z-Up') copy.rotation.x -= Math.PI / 2;
  observedGroup.add(copy);
  const bounds = new THREE.Box3().setFromObject(observedGroup);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = 4 / Math.max(size.x, size.y, size.z);
  observedGroup.scale.setScalar(scale);
  observedGroup.position.set(-center.x * scale, -bounds.min.y * scale + 0.02, -center.z * scale);
  const root = new THREE.Group();
  const patchGroup = new THREE.Group(), boundaryGroup = new THREE.Group();
  const wireframeGroup = new THREE.Group(), measureGroup = new THREE.Group();
  observedGroup.updateMatrixWorld(true);
  observedGroup.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const wire = wireOverlay(child.geometry, .3);
    wire.applyMatrix4(child.matrixWorld);
    wireframeGroup.add(wire);
  });
  wireframeGroup.visible = false;
  root.add(observedGroup, patchGroup, boundaryGroup, wireframeGroup, measureGroup);
  return { root, observedGroup, patchGroup, boundaryGroup, wireframeGroup, measureGroup,
    openingHighlight: new THREE.Object3D(), baseHighlight: new THREE.Object3D(),
    interactables: [], observedMaterials, patchMaterials: [], boundaryMaterials: [],
    dispose: () => {
      root.traverse((child) => {
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material;
        (Array.isArray(material) ? material : material ? [material] : []).forEach((m) => m.dispose());
      });
    } };
}

/** Let the renderer generate line indices for dense models; CPU edge hashing duplicates large coordinate arrays. */
function wireOverlay(geometry: THREE.BufferGeometry, opacity: number) {
  const parameters = { color: '#BBC0C5', transparent: true, opacity, depthWrite: false };
  if ((geometry.index?.count ?? geometry.getAttribute('position').count) > 600_000) {
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ ...parameters, wireframe: true }));
  }
  return new THREE.LineSegments(new THREE.WireframeGeometry(geometry), new THREE.LineBasicMaterial(parameters));
}
