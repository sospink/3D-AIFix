// Let scroll, gaze, glow, and liquid share one sleeping renderer while retaining their different response times.
import * as THREE from 'three';
import { initLiquid } from './liquid.js';
import { clamp, spring, demandLoop, reducedMotion, finePointer } from './motion.js';

// Scroll poses move deliberately so the enlarged face has weight.
const POSE = { k: 30, c: 11 };
// Gaze responds ahead of the slower body and frame movement.
const TURN = { k: 110, c: 15 };
// Roll trails gaze enough to read as a soft whole-body sway.
const SWAY = { k: 45, c: 9 };
// The floating screen poses move less than the hero gaze.
const FLOAT = { k: 10, c: 6 };
// Color catches up gently instead of sticking to the pointer pixel.
const GLOW = { k: 18, c: 8 };
// The look-at plane sits in front of the scan rather than at infinity.
const D = .41;

export function initCursor(cloud, scroll) {
  const make = (value, settings, eps) => spring(value, settings.k, settings.c, eps);
  const initial = scroll.at(scrollY, cloud.heroY);
  const pose = Object.fromEntries(Object.entries(initial.pose).map(([key, value]) => [key, make(value, POSE)]));
  const dust = spring(initial.scatter, 26, 10);
  const hero = make(initial.hero, POSE), dim = make(initial.dim, POSE);
  const yaw = make(0, TURN), pitch = make(0, TURN), roll = make(0, SWAY);
  const fx = make(0, FLOAT), fy = make(0, FLOAT);
  const gx = make(0, GLOW, 1e-5), gy = make(.10, GLOW, 1e-5);
  const springs = [...Object.values(pose), dust, hero, dim, yaw, pitch, roll, fx, fy, gx, gy];
  const pointer = { x: innerWidth / 2, y: innerHeight / 2, on: false, dirty: false, time: 0 };
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const gazePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -D);
  const localPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const hit = new THREE.Vector3(), eye = new THREE.Vector3(), local = new THREE.Vector3();
  const inverse = new THREE.Matrix4();
  const localRay = new THREE.Ray();
  let liquid = null, liquidFailed = false, clock = 0;
  function ray() {
    const box = cloud.stageBox;
    const width = innerWidth * box.s, height = innerHeight * box.s;
    const left = (innerWidth - width) / 2 + box.tx;
    const top = (innerHeight - height) / 2 + box.ty;
    ndc.set((pointer.x - left) / width * 2 - 1, 1 - (pointer.y - top) / height * 2);
    raycaster.setFromCamera(ndc, cloud.camera);
    return raycaster.ray;
  }
  function localPoint() {
    inverse.copy(cloud.points.matrixWorld).invert();
    localRay.copy(ray()).applyMatrix4(inverse);
    return localRay.intersectPlane(localPlane, local);
  }
  function targets() {
    const target = scroll.at(scrollY, cloud.heroY);
    for (const key of Object.keys(pose)) pose[key].t = target.pose[key];
    dust.t = reducedMotion.matches ? 0 : target.scatter;
    hero.t = target.hero; dim.t = target.dim;
    if (!pointer.on) {
      yaw.t = pitch.t = roll.t = fx.t = fy.t = 0;
      gx.t = 0; gy.t = .10;
      return;
    }
    fx.t = clamp(pointer.x / innerWidth * 2 - 1, -1, 1);
    fy.t = clamp(1 - pointer.y / innerHeight * 2, -1, 1);
    if (ray().intersectPlane(gazePlane, hit)) {
      eye.copy(cloud.head).add(cloud.points.position).add(cloud.rig.position);
      yaw.t = clamp(Math.atan2(hit.x - eye.x, D), -.6, .6) * hero.x;
      pitch.t = clamp(Math.atan2(eye.y - hit.y, D), -.35, .3) * hero.x;
      roll.t = -yaw.t * .18;
    }
    if (localPoint()) {
      gx.t = clamp(local.x, cloud.box.min.x - .1, cloud.box.max.x + .1);
      gy.t = clamp(local.y, cloud.box.min.y - .1, cloud.box.max.y + .1);
    }
  }
  function update(dt, now) {
    clock += dt;
    targets();
    let moving = false;
    for (const item of springs) {
      if (reducedMotion.matches) item.snap();
      else moving = item.step(dt) || moving;
    }
    const f = 1 - hero.x;
    cloud.place({
      x: pose.x.x + fx.x * .035 * f,
      y: pose.y.x + fy.x * .05 * f,
      scale: pose.scale.x,
      yaw: pose.yaw.x + fx.x * .07 * f,
      pitch: pose.pitch.x - fy.x * .04 * f,
      roll: pose.roll.x,
    }, [pitch.x, yaw.x, roll.x], f);
    cloud.uniforms.uScatter.value = dust.x;
    cloud.uniforms.uDim.value = dim.x;
    cloud.uniforms.uTime.value = clock;
    cloud.uniforms.uCenter.value.set(gx.x, gy.x);
    if (pointer.dirty && pointer.on && !reducedMotion.matches && !liquidFailed && localPoint()) {
      if (!liquid) {
        try { liquid = initLiquid(cloud); }
        catch (error) {
          liquidFailed = true;
          console.warn(error.message);
        }
      }
      liquid?.move(local, pointer.time);
    }
    pointer.dirty = false;
    const flowing = liquid?.update(dt, now) || false;
    cloud.render();
    return moving || dust.x > .001 || flowing;
  }
  const loop = demandLoop(update);
  function move(event) {
    if (event.pointerType === 'touch' || reducedMotion.matches || !finePointer.matches) return;
    pointer.x = event.clientX; pointer.y = event.clientY;
    pointer.on = true; pointer.dirty = true; pointer.time = performance.now();
    loop.wake();
  }
  function leave() {
    pointer.on = false; pointer.dirty = false;
    liquid?.leave();
    loop.wake();
  }
  function mediaChange() {
    if (!reducedMotion.matches && finePointer.matches) { loop.wake(); return; }
    leave();
    liquid?.reset();
    targets();
    for (const item of springs) item.snap();
    loop.wake();
  }
  window.addEventListener('pointermove', move, { passive: true });
  document.documentElement.addEventListener('pointerleave', leave);
  document.documentElement.addEventListener('pointerout', (event) => { if (!event.relatedTarget) leave(); });
  window.addEventListener('blur', leave);
  window.addEventListener('scroll', loop.wake, { passive: true });
  window.addEventListener('resize', loop.wake);
  window.addEventListener('kin:measure', loop.wake);
  reducedMotion.addEventListener('change', mediaChange);
  finePointer.addEventListener('change', mediaChange);
  cloud.wake = loop.wake;
  targets();
  springs.forEach((item) => item.snap());
  update(0, performance.now());
  loop.wake();
  return { loop, pose, dust, pointer, get liquid() { return liquid; } };
}
