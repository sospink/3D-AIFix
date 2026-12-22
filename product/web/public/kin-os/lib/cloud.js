// Render the original scan as instanced grains so flowing points can stretch without hardware point-size limits.
import * as THREE from 'three';
import { PCDLoader } from 'three/addons/loaders/PCDLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { gradientGLSL } from './tone.js';

// Use the versioned scan so the silhouette and point ordering stay reproducible.
const MODEL = 'https://raw.githubusercontent.com/mrdoob/three.js/r186/examples/models/pcd/binary/Zaghetto.pcd';
// A narrow perspective keeps the face natural while the anchored rig turns toward the pointer.
const FOV = 30;
// The base extends below the viewport to keep the shoulders continuous with the page edge.
const SIZE = .78, BLEED = .07, WIDE = 1.3;
// Grain size is in model units and scales with the enlarged onboarding bust.
const POINT_SIZE = .005;
// This landmark is the same head center used by the title mask and cursor gaze.
const HEAD_Y = .10;
// Small scan corrections put the neutral face upright and toward the viewer.
const FACE_YAW = .05, FACE_PITCH = .19;

async function loadPCD() {
  const points = await new PCDLoader().loadAsync(MODEL);
  const geometry = points.geometry;
  geometry.rotateX(Math.PI);
  geometry.rotateY(FACE_YAW);
  geometry.rotateX(FACE_PITCH);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const center = box.getCenter(new THREE.Vector3());
  const height = box.max.y - box.min.y;
  const floor = box.max.y - height * .45;
  const rows = Array.from({ length: 48 }, () => [Infinity, -Infinity]);
  const positions = geometry.attributes.position.array;
  for (let i = 0; i < positions.length; i += 3) {
    if (positions[i + 1] < floor) continue;
    const row = Math.min(47, Math.floor((positions[i + 1] - floor) / (height * .45) * 48));
    rows[row][0] = Math.min(rows[row][0], positions[i]);
    rows[row][1] = Math.max(rows[row][1], positions[i]);
  }
  const centers = rows.filter(([min]) => Number.isFinite(min)).map(([min, max]) => (min + max) / 2).sort((a, b) => a - b);
  const mid = centers.length / 2;
  const headX = centers.length % 2 ? centers[Math.floor(mid)] : (centers[mid - 1] + centers[mid]) / 2;
  geometry.translate(-headX, -center.y, -center.z);
  const raw = new Float32Array(geometry.attributes.position.array);
  geometry.dispose();
  points.material.dispose();
  return raw;
}

function createGrains(raw, side, uniforms) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  geometry.setAttribute('aHome', new THREE.InstancedBufferAttribute(raw, 3));
  const count = raw.length / 3;
  const refs = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    refs[i * 2] = (i % side + .5) / side;
    refs[i * 2 + 1] = (Math.floor(i / side) + .5) / side;
  }
  geometry.setAttribute('aRef', new THREE.InstancedBufferAttribute(refs, 2));
  geometry.instanceCount = count;
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      attribute vec3 aHome;
      attribute vec2 aRef;
      uniform sampler2D uState;
      uniform sampler2D uFlow;
      uniform vec2 uOrigin;
      uniform float uSpan;
      uniform float uUnits;
      uniform float uSize;
      uniform float uStreak;
      uniform vec2 uViewport;
      uniform vec2 uCenter;
      uniform float uRadius;
      uniform float uScatter;
      uniform float uTime;
      varying float vDrop;
      varying float vFade;
      varying float vTail;
      varying vec2 vNdc;
      varying vec3 vGrad;
      varying vec3 vTouched;
      varying float vInk;
      ${gradientGLSL('ramp', .6)}
      ${gradientGLSL('touched', 1)}
      void main() {
        vec4 st = texture2D(uState, aRef);
        vec3 r = fract(sin(vec3(
          dot(aRef, vec2(12.9898, 78.233)),
          dot(aRef, vec2(39.3468, 11.135)),
          dot(aRef, vec2(73.156, 52.235))
        )) * vec3(43758.5453, 24634.6345, 9631.7453));
        float k = uScatter * uScatter;
        vec3 fling = normalize(r - .5 + .001) * (.35 + .65 * r.x) * .05;
        vec3 drift = vec3(sin(uTime * .7 + r.y * 6.2831853), cos(uTime * .6 + r.z * 6.2831853), 0.) * .01;
        vDrop = step(1. - uScatter * .7, r.z);
        vec3 p = aHome + vec3(st.xy * uUnits, 0.) + (fling + drift) * k;
        vec4 c = projectionMatrix * modelViewMatrix * vec4(p, 1.);
        vec4 next = projectionMatrix * modelViewMatrix * vec4(p + vec3(st.zw * uUnits, 0.), 1.);
        vec2 v = (next.xy / next.w - c.xy / c.w) * .5 * uViewport;
        float speed = length(v);
        vec2 dir = speed > .00001 ? v / speed : vec2(1., 0.);
        float len = min(speed * 1.25, 18.) * uStreak;
        float h = uSize * (1. - .45 * uScatter) / (2. * c.w) * .5 * uViewport.y;
        vFade = smoothstep(0., 1.5, len);
        vec2 axis = normalize(mix(vec2(1., 0.), dir * (dir.x < 0. ? -1. : 1.), vFade));
        vec2 lc = position.xy * vec2(h + len / 2., h);
        vec2 off = axis * lc.x + vec2(-axis.y, axis.x) * lc.y - dir * len / 2.;
        vTail = (dot(off, -dir) - h) / max(len, .001);
        vNdc = c.xy / c.w;
        c.xy += off * 2. / uViewport * c.w;
        gl_Position = c;
        float t = distance(aHome.xy, uCenter) / uRadius;
        vGrad = ramp(t);
        vTouched = touched(t);
        vInk = clamp(texture2D(uFlow, clamp((p.xy - uOrigin) / uSpan, 0., 1.)).w, 0., 1.);
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uGrain;
      uniform float uDim;
      uniform vec2 uHead;
      uniform float uHeadR;
      uniform vec2 uViewport;
      varying float vDrop;
      varying float vFade;
      varying float vTail;
      varying vec2 vNdc;
      varying vec3 vGrad;
      varying vec3 vTouched;
      varying float vInk;
      float hash(vec2 p, vec2 seed, float scale) { return fract(sin(dot(p, seed)) * scale); }
      vec3 overlay(vec3 base, vec3 blend) {
        return mix(2. * base * blend, 1. - 2. * (1. - base) * (1. - blend), step(vec3(.5), base));
      }
      vec3 srgbToLinear(vec3 c) {
        return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(vec3(.04045), c));
      }
      void main() {
        if (vDrop > .5 || clamp(vTail, 0., 1.) * .55 * vFade > hash(gl_FragCoord.xy, vec2(12.9898, 78.233), 43758.5453)) discard;
        vec3 col = mix(vGrad, vTouched, vInk * .6);
        float noise = hash(gl_FragCoord.xy, vec2(39.3468, 11.135), 24634.6345);
        col = mix(col, overlay(col, vec3(noise)), uGrain);
        float aspect = uViewport.x / uViewport.y;
        float r = length((vNdc - uHead) * vec2(aspect, 1.)) / uHeadR;
        float edge = smoothstep(.3, 1.3, r);
        float dir = -clamp(uHead.x / .3, -1., 1.);
        float side = smoothstep(-.2, 1., dir * (vNdc.x - uHead.x));
        col *= (1. - uDim * .1) * (1. - uDim * .6 * edge) * (1. - uDim * .45 * side);
        gl_FragColor = vec4(srgbToLinear(col), 1.);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

function configureBloom(bloom, ratio) {
  bloom.compositeMaterial.fragmentShader = bloom.compositeMaterial.fragmentShader
    .replace('3.0 * bloomStrength * (', '3.0 * (')
    .replace('float bloomAlpha', 'float lum = max(dot(bloom, vec3(.2126,.7152,.0722)), 1e-5); bloom = bloomStrength * bloom * (pow(lum, .60) / lum); float bloomAlpha');
  // CSS-resolution blur keeps the halo independent of the display's device-pixel ratio.
  const kernels = [3, 5, 7, 9, 11];
  bloom.separableBlurMaterials.forEach((material, i) => {
    material.dispose();
    bloom.separableBlurMaterials[i] = bloom._getSeparableBlurMaterial(kernels[i]);
  });
  bloom.highPassUniforms.uSrc = { value: new THREE.Vector2() };
  bloom.materialHighPassFilter.fragmentShader = bloom.materialHighPassFilter.fragmentShader
    .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse; uniform vec2 uSrc;')
    .replace('vec4 texel = texture2D( tDiffuse, vUv );', `vec4 texel = .25 * (
      texture2D(tDiffuse, vUv + vec2(uSrc.x, uSrc.y)) +
      texture2D(tDiffuse, vUv + vec2(-uSrc.x, uSrc.y)) +
      texture2D(tDiffuse, vUv + vec2(uSrc.x, -uSrc.y)) +
      texture2D(tDiffuse, vUv - uSrc));`);
  const setSize = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => {
    setSize(Math.round(w / ratio), Math.round(h / ratio));
    bloom.highPassUniforms.uSrc.value.set(ratio / 2 / w, ratio / 2 / h);
  };
}

export function initCloud(selector) {
  const host = document.querySelector(selector);
  const cloud = { stageBox: { s: 1, tx: 0, ty: 0 }, framed: false, renderCount: 0, loaded: false, onPlace: null, wake: null };
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
  const ratio = Math.min(devicePixelRatio, 2);
  renderer.setPixelRatio(ratio);
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.setAttribute('aria-hidden', 'true');
  host.insertBefore(renderer.domElement, host.querySelector('[data-frame-head]'));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, .01, 40);
  const rig = new THREE.Group();
  rig.rotation.order = 'YXZ';
  scene.add(rig);
  const target = new THREE.WebGLRenderTarget(host.clientWidth, host.clientHeight, { type: THREE.HalfFloatType });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(host.clientWidth, host.clientHeight), .020, .9, 0);
  configureBloom(bloom, ratio);
  composer.addPass(bloom);
  const output = new OutputPass();
  output.material.fragmentShader = output.material.fragmentShader.replace(
    /(#ifdef SRGB_TRANSFER[\s\S]*?#endif)/,
    '$1\n gl_FragColor.a = max(gl_FragColor.a, max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)));',
  );
  composer.addPass(output);
  const zero = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  zero.needsUpdate = true;
  const uniforms = {
    uState: { value: zero }, uFlow: { value: zero },
    uOrigin: { value: new THREE.Vector2() }, uSpan: { value: 1 },
    uUnits: { value: 1 }, uSize: { value: POINT_SIZE }, uStreak: { value: .8 },
    uViewport: { value: new THREE.Vector2(host.clientWidth, host.clientHeight) },
    uCenter: { value: new THREE.Vector2(0, HEAD_Y) }, uRadius: { value: .40 },
    uGrain: { value: .335 }, uScatter: { value: 0 }, uDim: { value: 0 },
    uHead: { value: new THREE.Vector2() }, uHeadR: { value: 1 }, uTime: { value: 0 },
  };
  const head = new THREE.Vector3(0, HEAD_Y, 0);
  const headInRig = new THREE.Vector3();
  const headNdc = new THREE.Vector3();
  const headPx = { w: 0, h: 0 };
  const lift = new THREE.Vector3();
  let width = host.clientWidth, height = host.clientHeight, view = 1, unitsPerPx = 1;
  let box, size, points, headSize;
  let lastPose, lastGaze = [0, 0, 0], lastAnchor = 0;
  function render() {
    if (document.hidden) return;
    composer.render();
    cloud.renderCount++;
  }
  function place(pose, gaze = [0, 0, 0], anchor = 0) {
    if (!points) return;
    lastPose = { ...pose }; lastGaze = [...gaze]; lastAnchor = anchor;
    const s = pose.scale;
    rig.scale.setScalar(s);
    rig.rotation.set(pose.pitch + gaze[0] * anchor, pose.yaw + gaze[1] * anchor, pose.roll + gaze[2] * anchor, 'YXZ');
    lift.copy(headInRig).multiplyScalar(s).applyEuler(rig.rotation);
    const half = (camera.position.z - lift.z) * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    rig.position.set(pose.x * half * camera.aspect - lift.x, pose.y * half - lift.y, 0);
    rig.rotation.set(pose.pitch + gaze[0], pose.yaw + gaze[1], pose.roll + gaze[2], 'YXZ');
    rig.updateMatrixWorld(true);
    cloud.localPerPx = unitsPerPx / s;
    uniforms.uUnits.value = cloud.localPerPx;
    uniforms.uSize.value = POINT_SIZE * s;
    headNdc.copy(head);
    points.localToWorld(headNdc);
    headNdc.project(camera);
    headPx.w = headSize.x * s / unitsPerPx;
    headPx.h = headSize.y * s / unitsPerPx;
    uniforms.uHead.value.set(headNdc.x, headNdc.y);
    uniforms.uHeadR.value = Math.max(headPx.h / height, .001);
    cloud.onPlace?.();
  }
  function fit() {
    if (!points) return;
    view = Math.max(size.y / SIZE, size.x / (WIDE * camera.aspect));
    camera.position.set(0, 0, view / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    headInRig.set(0, HEAD_Y - box.min.y, 0);
    cloud.heroY = (-view / 2 - BLEED * view + headInRig.y) / (view / 2);
    unitsPerPx = view / height;
    cloud.unitsPerPx = unitsPerPx;
    document.documentElement.style.setProperty('--bust-top', `${((1 + BLEED - size.y / view) * 100).toFixed(2)}%`);
    const pose = lastPose ? { ...lastPose } : { x: 0, y: cloud.heroY, scale: 1, yaw: 0, pitch: 0, roll: 0 };
    place(pose, lastGaze, lastAnchor);
    cloud.wake?.();
  }
  function resize() {
    width = host.clientWidth; height = host.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    uniforms.uViewport.value.set(width, height);
    fit();
    render();
  }
  Object.assign(cloud, { renderer, scene, camera, rig, uniforms, head, headNdc, headPx, host, render, place, fit });
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  cloud.ready = loadPCD().then((raw) => {
    const count = raw.length / 3;
    const side = 2 ** Math.ceil(Math.log2(Math.sqrt(count)));
    points = createGrains(raw, side, uniforms);
    const attribute = new THREE.BufferAttribute(raw, 3);
    box = new THREE.Box3().setFromBufferAttribute(attribute);
    size = box.getSize(new THREE.Vector3());
    const headBox = new THREE.Box3();
    const point = new THREE.Vector3();
    const threshold = HEAD_Y - (box.max.y - HEAD_Y);
    for (let i = 0; i < count; i++) {
      point.fromArray(raw, i * 3);
      if (point.y >= threshold) headBox.expandByPoint(point);
    }
    headSize = headBox.getSize(new THREE.Vector3());
    points.position.y = -box.min.y;
    rig.add(points);
    Object.assign(cloud, { raw, side, count, box, size, points, headSize, loaded: true });
    fit();
    render();
    return cloud;
  });
  return cloud;
}
