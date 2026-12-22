import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// This frame belongs only to the registered Mesh 1221 pair (mm, Y up).
// The normal points out of the cast sleeve, not along a screen axis.
export const socket = new T.Vector3(-83.250174, 342.059486, -6.188537);
export const axis = new T.Vector3(-0.210731, -0.801613, 0.559472).normalize();

export async function readScan(blob: Blob, signal: AbortSignal) {
  if (blob.size > 32 * 1024 ** 2) throw new Error('网格超过动效预览预算');
  const manager = new T.LoadingManager();
  manager.setURLModifier(() => {
    throw new Error('动效只支持内嵌几何');
  });
  const gltf = await new GLTFLoader(manager).parseAsync(await blob.arrayBuffer(), '');
  signal.throwIfAborted();
  const part = gltf.scene.children[0];
  if (gltf.scene.children.length !== 1 || !(part instanceof T.Mesh) || !part.matrix.equals(new T.Matrix4())) {
    throw new Error('扫描文件坐标系与参考不符');
  }
  const mesh: T.BufferGeometry = part.geometry;
  for (const material of Array.isArray(part.material) ? part.material : [part.material]) material.dispose();
  if (
    !mesh.index ||
    !mesh.attributes.normal ||
    mesh.attributes.position.count > 1_000_000 ||
    mesh.index.count > 4_500_000
  )
    throw new Error('扫描版本不支持回放');
  mesh.scale(1000, 1000, 1000);
  return mesh;
}

// Estimate small creases from the signed normal offsets along real edges.
// A single pass avoids shadow-map rendering on a million-face scan.
export function shadeScan(mesh: T.BufferGeometry) {
  const p = mesh.attributes.position.array,
    n = mesh.attributes.normal.array;
  const cavity = new Float32Array(p.length / 3),
    counts = new Uint16Array(cavity.length);
  const triangles = mesh.index!.array;
  function edge(i: number, j: number) {
    const a = i * 3,
      b = j * 3;
    const x = p[b] - p[a],
      y = p[b + 1] - p[a + 1],
      z = p[b + 2] - p[a + 2];
    const length = Math.sqrt(x * x + y * y + z * z) || 1;
    const bend = (x * n[a] + y * n[a + 1] + z * n[a + 2]) / length;
    cavity[i] += bend;
    counts[i]++;
  }
  for (let i = 0; i < triangles.length; i += 3) {
    edge(triangles[i], triangles[i + 1]);
    edge(triangles[i + 1], triangles[i + 2]);
    edge(triangles[i + 2], triangles[i]);
  }
  for (let i = 0; i < cavity.length; i++) {
    const a = i * 3,
      depth = cavity[i] / (counts[i] || 1);
    cavity[i] = T.MathUtils.clamp(0.88 - 1.8 * depth + 0.12 * n[a + 1] + 0.06 * n[a + 2], 0.17, 1);
  }
  mesh.setAttribute('cavity', new T.BufferAttribute(cavity, 1));
}

// The full registered file is a Boolean union. Select the local surface that
// is absent in the original scan, instead of shipping a second customer asset.
export function extractForearm(source: T.BufferGeometry, joined: T.BufferGeometry) {
  const pos = new T.Vector3();
  const nearby = () => pos.x < -49 && pos.x > -120 && pos.y > 294 && pos.y < 370 && pos.z > -40 && pos.z < 78;
  const key = () =>
    (Math.round(pos.x * 1000) * 131072 + Math.round(pos.y * 1000)) * 131072 + Math.round(pos.z * 1000);
  const original = new Set<number>();
  for (let i = 0; i < source.attributes.position.count; i++) {
    pos.fromBufferAttribute(source.attributes.position, i);
    if (nearby()) original.add(key());
  }
  const p = joined.attributes.position,
    idx = joined.index!.array;
  const map = new Int32Array(p.count).fill(-1);
  const offsets: number[] = [];
  for (let i = 0; i < p.count; i++) {
    pos.fromBufferAttribute(p, i);
    if (!nearby() || original.has(key())) continue;
    pos.sub(socket);
    if (pos.dot(axis) < -2 || pos.lengthSq() > 90 * 90) continue;
    map[i] = offsets.length;
    offsets.push(i);
  }
  if (offsets.length < 30000 || offsets.length > 110000) throw new Error('未匹配到已登记的前臂表面');
  const indices: number[] = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = map[idx[i]],
      b = map[idx[i + 1]],
      c = map[idx[i + 2]];
    if (a >= 0 && b >= 0 && c >= 0) indices.push(a, b, c);
  }
  const arm = new T.BufferGeometry();
  for (const name of ['position', 'normal', 'cavity']) {
    const { array, itemSize } = joined.attributes[name];
    const values = new Float32Array(offsets.length * itemSize);
    for (let i = 0; i < offsets.length; i++) {
      for (let j = 0; j < itemSize; j++) values[i * itemSize + j] = array[offsets[i] * itemSize + j];
    }
    arm.setAttribute(name, new T.BufferAttribute(values, itemSize));
  }
  arm.setIndex(indices);
  return arm;
}
