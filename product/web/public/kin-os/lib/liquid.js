// Keep particle motion and its wake on the GPU, allocating these textures only after a real pointer move.
import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';
import { clamp } from './motion.js';

// The wake uses a wider force field than ink so color follows the brightest part of the disturbance.
const RADIUS = 150, INK_RADIUS = 110;
// Forces are half the original Sculpture Hero interaction to preserve the face under repeated input.
const STRENGTH = .5, SPREAD = 1, TURBULENCE = .6, RETURN = 1.2;
// Extra local-space padding lets a wake run off the scan without wrapping to its opposite edge.
const PADDING = .15;
// Continue after the pointer fades so displaced grains can return to their exact homes.
const TAIL_FRAMES = 270;

const common = /* glsl */`
  uniform vec2 uMouse;
  uniform vec2 uVel;
  uniform float uPresence;
  uniform float uUnits;
  uniform vec2 uOrigin;
  uniform float uSpan;
  uniform float uRadius;
`;
const flowShader = /* glsl */`
  ${common}
  uniform float uDecay;
  uniform float uInkDecay;
  uniform float uInkRadius;
  void main() {
    vec2 uv = gl_FragCoord.xy / resolution.xy;
    vec2 texel = 1. / resolution.xy;
    vec2 suv = uv - texture2D(flow, uv).xy * texel * 2.5;
    vec4 c = texture2D(flow, suv) * .52 + .12 * (
      texture2D(flow, suv + vec2(texel.x, 0.)) +
      texture2D(flow, suv - vec2(texel.x, 0.)) +
      texture2D(flow, suv + vec2(0., texel.y)) +
      texture2D(flow, suv - vec2(0., texel.y)));
    vec2 d = (uOrigin + uv * uSpan - uMouse) / uUnits;
    float f = exp(-dot(d,d) / (uRadius * uRadius)) * uPresence;
    vec2 v = c.xy;
    float p = c.z;
    v += uVel * f * .22;
    p = max(p, f * clamp(length(uVel) * 2.5, 0., 1.));
    v *= uDecay; p *= uDecay;
    v = sign(v) * max(abs(v) - 1.2 / 127., 0.);
    p = max(p - 1.2 / 255., 0.);
    float ink = max(max(c.w * uInkDecay - .002, 0.), exp(-dot(d,d) / (uInkRadius * uInkRadius)) * uPresence);
    gl_FragColor = vec4(clamp(v, -1., 1.), p, ink);
  }
`;
const stateShader = /* glsl */`
  ${common}
  uniform sampler2D uHome;
  uniform float uDt;
  uniform float uTime;
  uniform float uStrength;
  uniform float uSpread;
  uniform float uTurb;
  uniform float uReturn;
  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.);
    return mix(mix(hash(i), hash(i + vec2(1.,0.)), u.x),
               mix(hash(i + vec2(0.,1.)), hash(i + vec2(1.,1.)), u.x), u.y);
  }
  vec2 curl(vec2 p) {
    float e = .35;
    return vec2(noise(p + vec2(0.,e)) - noise(p - vec2(0.,e)),
                noise(p - vec2(e,0.)) - noise(p + vec2(e,0.))) / (2. * e);
  }
  void main() {
    vec2 uv = gl_FragCoord.xy / resolution.xy;
    vec4 hm = texture2D(uHome, uv);
    if (hm.w <= 0.) { gl_FragColor = vec4(0.); return; }
    vec4 st = texture2D(state, uv);
    vec2 off = st.xy, vel = st.zw;
    float sd = hm.z, light = .45 + sd * 1.1;
    vec2 p = hm.xy / uUnits + off;
    vec4 fl = texture2D(flow, clamp((hm.xy + off * uUnits - uOrigin) / uSpan, 0., 1.));
    vec2 toM = p - uMouse / uUnits;
    float r2 = dot(toM, toM);
    float f = exp(-r2 / (uRadius * uRadius)) * uPresence;
    vec2 n = toM * inversesqrt(r2 + 1.);
    float e = clamp(fl.z * 2. + f, 0., 1.);
    vec2 acc = n * f * 1.25 * uStrength * uSpread * light;
    acc += vec2(-n.y, n.x) * f * 1.45 * uStrength * uSpread * (.4 + sd);
    acc += (fl.xy * 42. * uSpread * light - vel) * e * .08;
    vec2 q = p * .0095 + vec2(uTime * .35, -uTime * .2);
    acc += (curl(q) + .5 * curl(q * 2.3 + 7.1)) * e * 1.2 * uSpread * uTurb * light;
    acc -= off * (.006 + .02 * uReturn) * (.65 + sd * .7);
    vel += acc * uDt;
    vel *= pow(mix(.93, .955, e), uDt);
    off += vel * uDt;
    if (dot(off,off) < .0004 && dot(vel,vel) < .0004) { off = vec2(0.); vel = vec2(0.); }
    gl_FragColor = vec4(off, vel);
  }
`;

export function initLiquid(cloud) {
  const gpu = new GPUComputationRenderer(cloud.side, cloud.side, cloud.renderer);
  gpu.setDataType(THREE.HalfFloatType);
  const home = gpu.createTexture();
  for (let i = 0; i < cloud.count; i++) {
    home.image.data[i * 4] = cloud.raw[i * 3];
    home.image.data[i * 4 + 1] = cloud.raw[i * 3 + 1];
    home.image.data[i * 4 + 2] = Math.random();
    home.image.data[i * 4 + 3] = 1;
  }
  const flow = gpu.addVariable('flow', flowShader, gpu.createTexture());
  flow.minFilter = flow.magFilter = THREE.LinearFilter;
  const state = gpu.addVariable('state', stateShader, gpu.createTexture());
  gpu.setVariableDependencies(flow, [flow]);
  gpu.setVariableDependencies(state, [state, flow]);
  const span = Math.max(cloud.size.x, cloud.size.y) + 2 * PADDING;
  const origin = new THREE.Vector2((cloud.box.min.x + cloud.box.max.x - span) / 2, (cloud.box.min.y + cloud.box.max.y - span) / 2);
  for (const variable of [flow, state]) {
    Object.assign(variable.material.uniforms, {
      uMouse: { value: new THREE.Vector2(0, .1) }, uVel: { value: new THREE.Vector2() },
      uPresence: { value: 0 }, uUnits: { value: cloud.localPerPx },
      uOrigin: { value: origin }, uSpan: { value: span }, uRadius: { value: RADIUS },
    });
  }
  Object.assign(flow.material.uniforms, { uDecay: { value: .968 }, uInkDecay: { value: .97 }, uInkRadius: { value: INK_RADIUS } });
  Object.assign(state.material.uniforms, {
    uHome: { value: home }, uDt: { value: 1 }, uTime: { value: 0 },
    uStrength: { value: STRENGTH }, uSpread: { value: SPREAD }, uTurb: { value: TURBULENCE }, uReturn: { value: RETURN },
  });
  const error = gpu.init();
  if (error) {
    gpu.dispose();
    throw new Error(`The liquid simulation could not initialize: ${error}`);
  }
  cloud.uniforms.uOrigin.value.copy(origin);
  cloud.uniforms.uSpan.value = span;
  const pointer = new THREE.Vector2(0, .1), eased = pointer.clone(), previous = pointer.clone(), wake = new THREE.Vector2();
  let presence = 0, lastMove = -Infinity, time = 0, tail = 0, running = false;
  function move(point, now) {
    pointer.copy(point);
    if (!running) { eased.copy(point); previous.copy(point); wake.set(0, 0); }
    lastMove = now; tail = TAIL_FRAMES; running = true;
  }
  function leave() { lastMove = -Infinity; }
  function update(dt, now) {
    if (!running) return false;
    const f = clamp(dt * 60, .25, 3);
    const live = now - lastMove < 1500;
    eased.lerp(pointer, 1 - (1 - .22) ** f);
    presence += ((live ? 1 : 0) - presence) * (1 - (1 - (live ? .1 : .035)) ** f);
    if (!live && presence < .001) presence = 0;
    const vx = clamp((eased.x - previous.x) / cloud.localPerPx / f, -60, 60);
    const vy = clamp((eased.y - previous.y) / cloud.localPerPx / f, -60, 60);
    wake.x += (vx - wake.x) * .5;
    wake.y += (vy - wake.y) * .5;
    previous.copy(eased);
    time += f / 60 * (1 + presence * 1.6);
    for (const variable of [flow, state]) {
      const u = variable.material.uniforms;
      u.uMouse.value.copy(eased);
      u.uVel.value.set(clamp(wake.x / 40, -1, 1), clamp(wake.y / 40, -1, 1));
      u.uPresence.value = presence;
      u.uUnits.value = cloud.localPerPx;
    }
    flow.material.uniforms.uDecay.value = .968 ** f;
    flow.material.uniforms.uInkDecay.value = .97 ** f;
    state.material.uniforms.uDt.value = f;
    state.material.uniforms.uTime.value = time;
    gpu.compute();
    cloud.uniforms.uState.value = gpu.getCurrentRenderTarget(state).texture;
    cloud.uniforms.uFlow.value = gpu.getCurrentRenderTarget(flow).texture;
    if (presence > 0 || live) tail = TAIL_FRAMES;
    else tail -= f;
    if (tail <= 0) {
      running = false;
      // Reset both ping-pong states so the next interaction starts without stale residual velocity.
      reset();
    }
    return running;
  }
  function reset() {
    running = false; presence = 0; lastMove = -Infinity; tail = 0;
    wake.set(0, 0);
    for (const variable of [flow, state]) {
      for (const target of variable.renderTargets) gpu.renderTexture(variable.initialValueTexture, target);
    }
    cloud.uniforms.uState.value = gpu.getCurrentRenderTarget(state).texture;
    cloud.uniforms.uFlow.value = gpu.getCurrentRenderTarget(flow).texture;
  }
  return { move, leave, update, reset, get running() { return running; }, get presence() { return presence; } };
}
