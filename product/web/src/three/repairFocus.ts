import { Box3, Vector3 } from 'three';
import type { BoundaryLoop, MeshAnalysis } from '../features/production/types';
import type { CameraPose } from './viewportMath';

/** Frame only the marked rings, using the same mm-to-scene transform as the viewport. */
export function focusRepairLoops(bounds: MeshAnalysis['bounds'], loops: BoundaryLoop[], narrow = false): CameraPose | null {
  const size = Math.max(...bounds.dimensions);
  if (!(size > 0) || !loops.length) return null;
  const box = new Box3();
  const normal = new Vector3();
  for (const loop of loops) {
    for (let i = 0; i < loop.points.length; i++) {
      const a = new Vector3().fromArray(loop.points[i]);
      const b = new Vector3().fromArray(loop.points[(i + 1) % loop.points.length]);
      box.expandByPoint(a);
      if (loop === loops[0]) normal.add(new Vector3().crossVectors(a.sub(new Vector3().fromArray(loop.center)), b.sub(new Vector3().fromArray(loop.center))));
    }
  }
  if (box.isEmpty()) return null;
  const center = box.getCenter(new Vector3());
  // A hole is the inner ring of its observed triangles; its directed winding is
  // opposite the missing face. A concave surface can face the model centre.
  if (normal.lengthSq() < 1e-12) normal.set(0.45, 0.8, 0.65);
  else normal.normalize().negate();
  if (bounds.dimensions[1] < size * 1e-5 && normal.y < 0) normal.negate();
  const span = box.getSize(new Vector3()).length() * 4 / size;
  const distance = Math.max(.55, Math.min(12, span * (narrow ? 2.8 : 2.1)));
  const target = center.sub(new Vector3(bounds.center[0], bounds.min[1], bounds.center[2])).multiplyScalar(4 / size);
  target.y += .02;
  const direction = normal.clone().multiplyScalar(.93).add(new Vector3(.14, .04, .13)).normalize();
  return { target: target.toArray(), position: target.clone().addScaledVector(direction, distance).toArray() };
}
