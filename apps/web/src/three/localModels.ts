import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import type { BuiltRepairModel } from './modelBuilder';
import type { ImportWizardState } from '../types';

type Metadata = NonNullable<ImportWizardState['parsedModel']>;
const models = new Map<string, { object: THREE.Group; metadata: Metadata; axis: string }>();
const assetModels = new Map<string, string>();
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_TRIANGLES = 1_000_000;

export function validateModelFile(file: Pick<File, 'name' | 'size'>) {
  if (!/\.(glb|obj|stl)$/i.test(file.name)) throw new Error('请选择 GLB、OBJ 或 STL 主模型。');
  if (!file.size) throw new Error('模型文件为空。');
  if (file.size > MAX_FILE_BYTES) throw new Error('当前本地预览上限为 100MB，请先生成轻量版本。');
}

export async function parseModelFile(file: File): Promise<Metadata> {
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
  } else {
    object = new THREE.Group();
    object.add(new THREE.Mesh(new STLLoader(manager).parse(await file.arrayBuffer()),
      new THREE.MeshStandardMaterial({ color: '#D8D4CA', roughness: 0.75 })));
  }
  object.updateMatrixWorld(true);
  let faceCount = 0;
  let vertexCount = 0;
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const position = child.geometry.getAttribute('position');
    if (!position) return;
    for (let i = 0; i < position.array.length; i++) {
      if (!Number.isFinite(position.array[i])) throw new Error('模型包含无效坐标。');
    }
    vertexCount += position.count;
    faceCount += (child.geometry.index?.count ?? position.count) / 3;
  });
  const size = new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3());
  if (!faceCount || ![size.x, size.y, size.z].every(Number.isFinite) ||
      Math.max(size.x, size.y, size.z) <= 0) throw new Error('文件中没有可显示的三角网格。');
  if (faceCount > MAX_TRIANGLES) throw new Error('当前预览上限为 100 万三角面，请先简化模型。');
  const id = `local-${crypto.randomUUID()}`;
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

/** Each viewport owns geometry/material clones, so compare/unmount cannot dispose another view. */
export function buildLocalModel(assetId: string): BuiltRepairModel | null {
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
    const wire = new THREE.LineSegments(new THREE.WireframeGeometry(child.geometry),
      new THREE.LineBasicMaterial({ color: '#BBC0C5', transparent: true, opacity: 0.3 }));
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
