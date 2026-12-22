import * as T from 'three';
import { axis, socket, extractForearm, shadeScan } from './mesh';
import { motionUniforms, chalk, threads, cloud, bg } from './materials';
import { inset, type PatchDetail } from './detail';
import type { BoundaryLoop, QualityReport } from '../../features/production/types';

export const duration = 18;
export const waitingFrame = 8.08;
const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
const lerp = (a: number, b: number, t: number) => T.MathUtils.clamp((t - a) / (b - a), 0, 1);
const ease = (a: number, b: number, t: number) => {
  const x = lerp(a, b, t);
  return x * x * (3 - 2 * x);
};
const glide = (a: number, b: number, t: number) => {
  const x = lerp(a, b, t);
  return x * x * x * (10 + x * (-15 + 6 * x));
};

/** All distances are in the same fixed millimetre frame across the three observations. */
export function repairScene(body: T.BufferGeometry, fit: T.BufferGeometry) {
  shadeScan(body);
  shadeScan(fit);
  const arm = extractForearm(body, fit);
  const k = motionUniforms();
  k.focus.value.copy(socket);
  k.normalAxis.value.copy(axis);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(31, 1, 0.5, 5000);
  const original = new T.Mesh(body, chalk(k)),
    registered = new T.Mesh(fit, chalk(k));
  let result: T.BufferGeometry | undefined;
  let drawDetail: ReturnType<typeof inset> | undefined;
  const ref = new T.Group();
  ref.add(new T.Mesh(arm, chalk(k, true)), new T.Mesh(arm, threads(k)), cloud(k, arm));
  scene.add(bg(k), original, registered, ref);
  const from = v(0, 293, 0),
    near = v(-109, 319, 47);
  const pose = (t: number, aspect: number) => {
    k.clock.value = t;
    k.flash.value = ease(0.87, 2.38, t) * (1 - ease(6.69, 7.71, t));
    k.scan.value = 695 - 820 * glide(0.48, 3.15, t);
    k.xray.value = 0.79 * ease(1.5, 3.26, t) * (1 - ease(6.76, 8.26, t));
    k.grow.value = 101 - 141 * ease(4.92, 7.08, t);
    k.seal.value = glide(7.32, 7.75, t);
    k.fade.value = ease(7.26, 7.69, t) * (1 - ease(7.72, 8.62, t));
    k.polish.value = glide(13.57, 16.66, t);
    const join = glide(5.88, 7.71, t);
    const zoom = glide(1.03, 4.81, t) * (1 - glide(12.1, 16.64, t));
    const push = glide(6.0, 8.76, t) * (1 - glide(10.86, 13.64, t));
    const look = from
      .clone()
      .lerp(near, zoom)
      .addScaledVector(v(9, 15, -19), push);
    const ang = -0.1 - 0.78 * zoom - 0.29 * push + 0.4 * glide(9.65, 12.2, t) - 0.4 * glide(13.6, 16.67, t);
    const alt = 0.14 - 0.29 * zoom + 0.25 * glide(5.8, 9.34, t) * (1 - glide(12.5, 16.21, t));
    const narrow = 1 - ease(0.58, 1.28, aspect);
    const radius =
      1450 * Math.exp(-1.18 * zoom - 0.43 * push) * (1 + Math.max(0, 1 - aspect) * (0.51 + 0.92 * zoom));
    // Leave space for the incoming forearm, and for the caption below the feet.
    const offset = narrow * zoom * 35 * (1 - join);
    look.x -= offset * Math.cos(ang);
    look.z += offset * Math.sin(ang);
    look.y -= narrow * (38 - 24 * zoom);
    camera.aspect = aspect;
    camera.position
      .copy(look)
      .addScaledVector(
        v(Math.sin(ang) * Math.cos(alt), Math.sin(alt), Math.cos(ang) * Math.cos(alt)),
        radius
      );
    camera.lookAt(look);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const a = 1 - join;
    ref.rotation.set(a * 0.18, a * 0.25, a * 0.11);
    ref.position
      .copy(socket)
      .sub(socket.clone().applyEuler(ref.rotation))
      .addScaledVector(axis, a * 59)
      .addScaledVector(v(-81, 16, -46), a);
    original.visible = t < 7.7;
    registered.visible = !original.visible;
    registered.geometry = t >= 12.2 && result ? result : fit;
    ref.visible = t >= 3 && original.visible;
  };
  const attach = (model: T.BufferGeometry, quality: QualityReport, loops: BoundaryLoop[]) => {
    const part = extractPatch(fit, model, quality, loops);
    drawDetail = inset(part, fit);
    shadeScan(model);
    result = model;
    return part;
  };
  return {
    scene,
    camera,
    pose,
    attach,
    detail(c: CanvasRenderingContext2D, t: number, w: number, h: number) {
      drawDetail?.(c, t, camera, w, h);
    },
    dispose() {
      fit.dispose();
      result?.dispose();
      scene.traverse((obj) => {
        if (obj instanceof T.Mesh || obj instanceof T.Points) {
          obj.geometry.dispose();
          obj.material.dispose();
        }
      });
      scene.clear();
    },
  };
}

/** PMP appends triangles in report order. Never infer their origin from color or proximity. */
export function extractPatch(
  fit: T.BufferGeometry,
  result: T.BufferGeometry,
  report: QualityReport,
  loops: BoundaryLoop[]
): PatchDetail {
  const batch = report.multiBoundaryPatch;
  const parts = batch?.perLoop;
  const idx = result.index!.array,
    base = fit.index!.array;
  const vertices = result.attributes.position.array,
    before = fit.attributes.position.array;
  if (
    !batch?.checksPassed ||
    !parts?.length ||
    !batch.allVerticesPreserved ||
    batch.removedDegenerateFaceCount !== 0 ||
    !report.observedFacesPreserved ||
    idx.length !== base.length + 3 * report.patchFaceCount ||
    before.length > vertices.length ||
    report.before.faceCount !== base.length / 3 ||
    report.after.faceCount !== idx.length / 3 ||
    parts.reduce((sum, row) => sum + row.addedFaces, 0) !== report.patchFaceCount ||
    !parts.every(
      (row) =>
        Number.isInteger(row.addedFaces) &&
        row.addedFaces > 0 &&
        batch.closedBoundaryLoopIds.includes(row.boundaryLoopId)
    )
  ) {
    throw new Error('修复报告与补片范围不符');
  }
  for (let i = 0; i < base.length; i++) if (base[i] !== idx[i]) throw new Error('修复前后面序不一致');
  for (let i = 0; i < before.length; i++)
    if (before[i] !== vertices[i]) throw new Error('修复前后顶点不一致');

  const chosen = parts.find((row) => row.boundaryLoopId === 'B002') ?? parts[0];
  const loop = loops.find((row) => row.id === chosen.boundaryLoopId);
  if (!loop || loop.points.length < 3 || loop.points.length > 512) throw new Error('未找到原始孔位');
  let first = base.length;
  for (const row of parts) {
    if (row === chosen) break;
    first += row.addedFaces * 3;
  }
  const corners = idx.slice(first, first + chosen.addedFaces * 3);
  if (!loop.vertexIndices.every((id) => corners.includes(id))) throw new Error('补片不属于选定孔位');
  const coords = Array.from(corners, (id) => Array.from(vertices.subarray(id * 3, id * 3 + 3)));
  return { id: loop.id, center: loop.center, points: loop.points, coords, faceCount: chosen.addedFaces };
}
