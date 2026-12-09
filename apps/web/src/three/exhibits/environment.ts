import * as T from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { componentTypes, type ExhibitScene, type SceneObject } from '../../features/exhibits/types';

const colorPattern = /^#[a-f\d]{6}$/i;
export function validateEnvironment(layout: ExhibitScene) {
  const number = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max;
  if (
    !layout ||
    (layout.kitVersion != null && layout.kitVersion !== 1) ||
    (layout.preset != null && !['DAYLIGHT', 'COURTYARD'].includes(layout.preset)) ||
    ![layout.sky, layout.floor, layout.light].every((c) => colorPattern.test(c)) ||
    !number(layout.roughness, 0, 1) ||
    !Array.isArray(layout.objects) ||
    layout.objects.length > 60
  )
    throw new Error('该场景描述无法在展厅中显示。');
  for (const o of layout.objects) {
    if (
      !o ||
      !componentTypes.includes(o.type) ||
      !colorPattern.test(o.color) ||
      !number(o.x, -20, 20) ||
      !number(o.z, -20, 20) ||
      !number(o.yaw, -360, 360) ||
      ![o.width, o.height, o.depth].every((v) => number(v, 0.001, 20))
    )
      throw new Error('场景中存在无效构件。');
  }
}
const mat = (color: string) => new T.MeshStandardMaterial({ color, roughness: 0.76 });
function mesh(group: T.Group, geo: T.BufferGeometry, m: T.Material, x: number, y: number, z: number) {
  const result = new T.Mesh(geo, m);
  result.position.set(x, y, z);
  result.receiveShadow = result.castShadow = true;
  group.add(result);
  return result;
}
function box(g: T.Group, m: T.Material, x: number, y: number, z: number, w: number, h: number, d: number) {
  return mesh(g, new T.BoxGeometry(w, h, d), m, x, y, z);
}
function post(
  g: T.Group,
  m: T.Material,
  x: number,
  y: number,
  z: number,
  r1: number,
  r2: number,
  h: number,
  segments = 12,
) {
  return mesh(g, new T.CylinderGeometry(r1, r2, h, segments), m, x, y, z);
}
function courtyardObject(parent: T.Group, o: SceneObject, reflections: boolean, rand: () => number) {
  const g = new T.Group();
  parent.add(g);
  g.position.set(o.x, 0, o.z);
  g.rotation.y = (o.yaw * Math.PI) / 180;
  const { height: h, width: w, depth: d } = o;
  const m = mat(o.color);
  switch (o.type) {
    case 'wall':
      box(g, m, 0, h / 2, 0, w, h, d);
      box(g, mat('#555c57'), 0, h + 0.025, 0, w + 0.09, 0.05, d + 0.09);
      break;
    case 'column':
      post(g, m, 0, h * 0.5, 0, w * 0.42, w * 0.49, h, 24);
      box(g, m, 0, 0.09, 0, w * 1.27, 0.18, d * 1.27);
      box(g, m, 0, h - 0.07, 0, w * 1.3, 0.14, d * 1.3);
      break;
    case 'bench':
      box(g, m, 0, h - 0.05, 0, w, 0.1, d);
      for (const side of [-1, 1]) box(g, m, w * 0.33 * side, (h - 0.1) / 2, 0, w * 0.12, h - 0.1, d * 0.7);
      break;
    case 'rock': {
      const rock = mesh(g, new T.IcosahedronGeometry(1, 1), m, 0, h * 0.32, 0);
      rock.scale.set(w * 0.52, h * 0.64, d * 0.54);
      rock.rotation.z = 0.17;
      break;
    }
    case 'lantern':
      post(g, m, 0, h * 0.11, 0, w * 0.4, w * 0.5, h * 0.22);
      post(g, m, 0, h * 0.39, 0, w * 0.13, w * 0.18, h * 0.48);
      box(g, m, 0, h * 0.61, 0, w, 0.09, d);
      box(g, mat('#dfc58d'), 0, h * 0.75, 0, w * 0.61, h * 0.21, d * 0.61);
      for (const x of [-1, 1])
        for (const z of [-1, 1]) box(g, m, x * w * 0.33, h * 0.75, z * d * 0.33, 0.04, h * 0.24, 0.04);
      post(g, m, 0, h * 0.93, 0, 0.045, w * 0.77, h * 0.18, 4);
      break;
    case 'bamboo': {
      const geo = new T.BufferGeometry();
      geo.setAttribute(
        'position',
        new T.Float32BufferAttribute(
          [0, 0, 0, 0.15, 0.03, 0.025, 0.43, -0.033, 0, 0, 0, 0, 0.43, -0.033, 0, 0.14, -0.025, -0.012],
          3,
        ),
      );
      geo.computeVertexNormals();
      const leaves = new T.InstancedMesh(
        geo,
        new T.MeshStandardMaterial({ color: '#496344', side: T.DoubleSide }),
        112,
      );
      g.add(leaves);
      const pose = new T.Object3D();
      for (let i = 0; i < 7; i++) {
        const x = (rand() - 0.5) * w,
          z = (rand() - 0.5) * d,
          hh = h * (0.69 + 0.31 * rand());
        post(g, m, x, hh / 2, z, 0.015, 0.026, hh, 5);
        for (let k = 0; k < 16; k++) {
          pose.position.set(x, hh * (0.45 + 0.55 * rand()), z);
          pose.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.8 - 0.3);
          pose.updateMatrix();
          leaves.setMatrixAt(i * 16 + k, pose.matrix);
        }
      }
      break;
    }
    case 'puddle': {
      m.dispose();
      const pts = Array.from({ length: 48 }, (_, i) => {
        const a = (i * Math.PI) / 24,
          q = 1 + 0.09 * Math.sin(3 * a) + 0.06 * Math.cos(5 * a);
        return new T.Vector2(Math.cos(a) * w * 0.5 * q, Math.sin(a) * d * 0.5 * q);
      });
      const geo = new T.ShapeGeometry(new T.Shape(pts));
      const water = reflections
        ? new Reflector(geo, { color: 0x9ca8a4, textureWidth: 512, textureHeight: 512, clipBias: 0.003 })
        : new T.Mesh(
            geo,
            new T.MeshPhysicalMaterial({ color: '#677875', metalness: 0.65, roughness: 0.09, clearcoat: 1 }),
          );
      water.rotation.x = -Math.PI / 2;
      water.position.y = 0.006;
      g.add(water);
      break;
    }
  }
}
function studioEnvironment(scene: T.Scene, compact: boolean, horizon: string) {
  const group = new T.Group();
  scene.add(group);
  scene.background = new T.Color(horizon);
  scene.fog = null;
  const floor = mesh(group, new T.PlaneGeometry(60, 60), new T.ShaderMaterial({
    uniforms: {
      distant: { value: new T.Color(horizon) },
      pool: { value: new T.Color('#282b2e') },
      line: { value: new T.Color('#131517') },
    },
    vertexShader: `varying vec2 plane;
      void main(){plane=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 plane;uniform vec3 distant,pool,line;
      void main(){
        float glow=exp(-dot(plane,plane)*.035);
        vec2 tile=plane*2.8;
        vec2 edge=abs(fract(tile+.5)-.5)/max(fwidth(tile),vec2(.0001));
        float grid=1.-min(min(edge.x,edge.y),1.);
        vec3 base=mix(distant,pool,glow);
        gl_FragColor=vec4(mix(base,line,grid*.32*glow),1.);
        #include <colorspace_fragment>
      }`,
  }), 0, -0.006, 0);
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  if (!compact) {
    const shadows = mesh(group, new T.PlaneGeometry(12, 12),
      new T.ShadowMaterial({ opacity: 0.33, depthWrite: false }), 0, -0.003, 0);
    shadows.rotation.x = -Math.PI / 2;
    shadows.castShadow = false;
  }

  const key = new T.DirectionalLight('#fff1dd', 2.9);
  key.position.set(-3, 5, -4);
  key.castShadow = !compact;
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.1, far: 16 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.normalBias = 0.007;
  const rim = new T.DirectionalLight('#b5d9ea', 2.1);
  rim.position.set(2, 3, 3);
  const pool = new T.PointLight('#c3d2da', 5, 8, 2);
  pool.position.set(0, 2.8, 0.6);
  group.add(key, rim, pool, new T.HemisphereLight('#e7eff8', '#85827c', 0.95));
  return group;
}

export function buildEnvironment(scene: T.Scene, layout: ExhibitScene | null, compact: boolean, studio = false, horizon = '#141617') {
  if (studio) return studioEnvironment(scene, compact, horizon);
  if (layout) validateEnvironment(layout);
  if (layout?.preset === 'DAYLIGHT') layout = null;
  const env = new T.Group();
  scene.add(env);
  let seed = 31241;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  scene.background = new T.Color(layout?.sky ?? '#d1c4ad');
  scene.fog = new T.FogExp2(layout?.sky ?? '#e8dabf', layout ? 0.058 : 0.035);
  const sun = new T.DirectionalLight(layout?.light ?? '#ffe7c0', 2.4);
  sun.position.set(-4, 8, -3);
  sun.castShadow = !compact;
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.1, far: 23 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.012;
  env.add(sun, new T.HemisphereLight(0xf4f5e9, 0x9b9678, 1.05));
  if (layout) {
    box(env, mat('#515a55'), 0, -0.104, 0, 18, 0.14, 18);
    const tiles = new T.InstancedMesh(
      new T.BoxGeometry(0.935, 0.055, 0.649),
      new T.MeshStandardMaterial({
        color: layout.floor,
        roughness: layout.roughness,
        metalness: layout.roughness < 0.55 ? 0.17 : 0.04,
      }),
      494,
    );
    tiles.receiveShadow = true;
    for (let i = 0; i < 494; i++) {
      const z = Math.floor(i / 19);
      tiles.setMatrixAt(
        i,
        new T.Matrix4().makeTranslation(((i % 19) - 9) * 0.95 + (z % 2) * 0.475, -0.0275, (z - 13) * 0.665),
      );
      tiles.setColorAt(i, new T.Color().setScalar(0.78 + 0.22 * rand()));
    }
    env.add(tiles);
    let mirrored = false;
    for (const o of layout.objects) {
      courtyardObject(env, o, !compact && !mirrored, rand);
      if (o.type === 'puddle') mirrored = true;
    }
  } else {
    box(env, mat('#a7a392'), 0, -0.16, 0, 22, 0.25, 22);
    box(env, mat('#8d938b'), 0, 2.2, 4.3, 18, 5.6, 0.4);
    box(env, mat('#bbae95'), -5.7, 2, -2.4, 0.4, 5.4, 14);
    for (let i = 0; i < 6; i++) {
      box(env, mat('#bcb199'), -5.5, 1.5, 3.3 - i * 1.5, 0.45, 4.3, 0.23);
      box(env, mat('#c9c1b1'), -4.2, 4, 3.3 - i * 1.5, 3.2, 0.2, 0.23);
    }
    box(env, mat('#9e998a'), 0, -0.03, 0, 3, 0.06, 5.4);
  }
  return env;
}
