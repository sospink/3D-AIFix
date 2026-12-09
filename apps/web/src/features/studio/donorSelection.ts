import type { MeshAnalysis } from '../production/types';

export function donorSelectionIssue(point: number[] | null, radius: number, axis: string,
  offset: number, bounds?: MeshAnalysis['bounds'], boundaryCenter?: number[]): string {
  if (!point) return '';
  if (!Number.isFinite(radius) || radius < .01 || radius > 1000) return '参照搜索半径应为 0.01 至 1000 毫米。';
  const i = ['X', 'Y', 'Z'].indexOf(axis[0]), sign = axis.endsWith('-') ? -1 : 1;
  if (i < 0 || !Number.isFinite(offset)) return '请先核对平面方向和偏移。';
  if (point.length !== 3 || point.some((v, j) => !Number.isFinite(v) ||
    (bounds && (v < bounds.min[j] - .001 || v > bounds.max[j] + .001)))) {
    return '点位在模型范围之外，请在当前输入模型上重新点选完好表面。';
  }
  const projection = sign * point[i];
  if (projection >= offset) return '点位在缺损侧。请转动模型，点击对称平面另一侧的完好部件。';
  if (boundaryCenter && 2 * offset - projection + radius < sign * boundaryCenter[i] - .001)
    return '该点的镜像和搜索半径到不了缺口截面，请选取更靠近完好末端的位置。';
  return '';
}
