import * as T from 'three';

export interface PatchDetail {
  id: string;
  center: number[];
  points: number[][];
  coords: number[][];
  faceCount: number;
}

type Context = CanvasRenderingContext2D;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const s = (a: number, b: number, t: number) => {
  const x = clamp((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};
const V = (a: number[]) => new T.Vector3().fromArray(a);
function line(c: Context, points: number[][], color: string, width = 1, fill?: string) {
  c.beginPath();
  for (const p of points) c.lineTo(p[0], p[1]);
  if (fill) {
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }
  if (color) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
}
function ring(
  c: Context,
  x: number,
  y: number,
  r: number,
  ink?: string | null,
  w = 1,
  fill?: string,
  a = 0,
  b = 2 * Math.PI
) {
  c.beginPath();
  c.arc(x, y, r, a, b);
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (ink) {
    c.strokeStyle = ink;
    c.lineWidth = w;
    c.stroke();
  }
}
export function inset(g: PatchDetail, out: T.BufferGeometry) {
  const o = V(g.center),
    idx = out.index!.array,
    xyz = out.attributes.position.array;
  const points = g.points.map((p) => V(p).sub(o)),
    faces: T.Vector3[][] = [];
  const local = new Map<number, T.Vector3>();
  for (let i = 0; i < xyz.length; i += 3) {
    if (Math.abs(xyz[i] - o.x) > 3 || Math.abs(xyz[i + 1] - o.y) > 3 || Math.abs(xyz[i + 2] - o.z) > 3)
      continue;
    const v = new T.Vector3().fromArray(xyz, i).sub(o);
    if (v.length() < 2.85) local.set(i / 3, v);
  }
  for (let j = 0; j < idx.length; j += 3) {
    if (!local.has(idx[j])) continue;
    const tri = [local.get(idx[j]), local.get(idx[j + 1]), local.get(idx[j + 2])];
    if (tri.every((v): v is T.Vector3 => !!v)) faces.push(tri);
  }
  const newFaces: T.Vector3[][] = [];
  for (let j = 0; j < g.coords.length; j += 3)
    newFaces.push(g.coords.slice(j, j + 3).map((p) => V(p).sub(o)));
  return (c: Context, t: number, camera: T.Camera, width: number, height: number) => {
    const a = s(8.07, 8.85, t) * (1 - s(12.38, 13.15, t));
    if (!a) return;
    const narrow = width / height < 1.18;
    const x = narrow ? width * 0.5 : width * 0.177,
      y = narrow ? height * 0.46 : height * 0.435;
    const r = 222,
      unit = Math.min(width / (narrow ? 740 : 1740), height / 1080);
    const ndc = o.clone().project(camera);
    const u = ((ndc.x + 1) * width) / 2,
      v = ((1 - ndc.y) * height) / 2;
    c.save();
    c.globalAlpha = a;
    c.lineJoin = 'round';
    const amber = '#ffb56c',
      coral = '#ff8166';
    const fill = s(9.38, 11.65, t);
    const glint = fill > 0.98 ? amber : coral;
    const tilt = s(8.7, 12.85, t);
    const eye = V([0.38 - 0.32 * tilt, -0.82, 0.62 + 0.14 * tilt]).normalize();
    const h = V([0, 1, 0]).cross(eye).normalize(),
      k = eye.clone().cross(h).normalize();
    const extent = Math.max(...points.map((p) => p.length()));
    function pos(p: T.Vector3) {
      return [(p.dot(h) * 176) / extent, (-p.dot(k) * 176) / extent];
    }
    if (!narrow && g.id === 'B002') {
      line(
        c,
        [
          [u, v],
          [u - 94 * unit, v - 78 * unit],
          [x + r * unit * 0.86, v - 78 * unit],
          [x + 95 * unit, y],
        ],
        '#e3e1d289',
        1.4 * unit
      );
      ring(c, u, v, 14 * unit, glint, 1.4 * unit);
      ring(c, u, v, 4 * unit, null, 0, glint);
    }
    c.translate(x, y);
    const size = unit * (0.86 + 0.14 * a);
    c.scale(size, size);
    ring(c, 0, 0, r + 5, '#d2dbdf59', 1.2, '#10161b');
    ring(c, 0, 0, r, glint, 2, undefined, -1.6, -1.6 + Math.PI * 2 * fill);
    c.save();
    ring(c, 0, 0, r - 1);
    c.clip();
    const grad = c.createRadialGradient(0, -20, 20, 0, 0, r);
    grad.addColorStop(0, '#1a242c');
    grad.addColorStop(1, '#101418');
    c.fillStyle = grad;
    c.fillRect(-r, -r, r * 2, r * 2);
    for (let i = -220; i <= 220; i += 22) {
      line(
        c,
        [
          [-r, i],
          [r, i],
        ],
        '#9aacba10'
      );
      line(
        c,
        [
          [i, -r],
          [i, r],
        ],
        '#9aacba10'
      );
    }
    for (const tri of faces) {
      const [a, b, d] = tri;
      if (b.clone().sub(a).cross(d.clone().sub(a)).dot(eye) < 0) continue;
      line(c, [...tri, a].map(pos), '#9aaabf4a', 1, '#808d9926');
    }
    const hull = points.map(pos);
    line(c, [...hull, hull[0]], glint, 2.5, '#0b1015');
    newFaces.forEach((tri, i) => {
      const start = (i * 0.84) / newFaces.length;
      const f = s(start, start + 0.16, fill);
      if (!f) return;
      const p = tri.map(pos);
      const [bx, by] = p[0];
      line(
        c,
        [...p, p[0]].map(([x, y]) => [bx + (x - bx) * f, by + (y - by) * f]),
        '#ffe1b1',
        1.4,
        `rgba(245,153,61,${0.61 + 0.18 * Math.sin(i * 64.54)})`
      );
    });
    for (const [x, y] of hull) ring(c, x, y, 4.6, glint, 1.6, '#fff1da');
    c.restore();
    for (let i = 0; i < 120; i++) {
      const l = i % 10 ? 4 : 11,
        th = (i * Math.PI) / 60,
        dx = Math.cos(th),
        dy = Math.sin(th);
      line(
        c,
        [
          [dx * (r + 12), dy * (r + 12)],
          [dx * (r + 12 + l), dy * (r + 12 + l)],
        ],
        i % 10 ? '#ffffff42' : '#ffffffae',
        1.4
      );
    }
    c.restore();
  };
}
