// Share one spring integrator and demand scheduler so every moving layer settles in the same way.

// Small substeps keep fast gaze springs stable after a delayed browser frame.
const SUBSTEP = 1 / 240;
export const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (value) => { const t = clamp(value); return t * t * (3 - 2 * t); };
export const smoothRange = (a, b, value) => smooth((value - a) / (b - a));
export const segment = (value, a, b) => clamp((value - a) / (b - a));
export const expo = (t) => t >= 1 ? 1 : 1 - 2 ** (-10 * t);
export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
export const finePointer = matchMedia('(hover: hover) and (pointer: fine)');

export function spring(x = 0, k = 30, c = 11, eps = 1e-4) {
  return {
    x, v: 0, t: x, k, c, eps,
    snap(value = this.t) { this.t = this.x = value; this.v = 0; },
    step(delta) {
      let left = clamp(delta, 0, .25);
      while (left > 0) {
        const dt = Math.min(SUBSTEP, left);
        this.v += (this.k * (this.t - this.x) - this.c * this.v) * dt;
        this.x += this.v * dt;
        left -= dt;
      }
      const moving = Math.abs(this.t - this.x) >= this.eps || Math.abs(this.v) >= this.eps * 10;
      if (!moving) this.snap();
      return moving;
    },
  };
}

export function demandLoop(update) {
  let request = 0;
  let last = 0;
  let active = false;
  function frame(now) {
    request = 0;
    const dt = last ? clamp((now - last) / 1000, 0, .25) : 1 / 60;
    last = now;
    const again = update(dt, now);
    if (again && !document.hidden) request = requestAnimationFrame(frame);
    else { active = false; last = 0; }
  }
  function wake() {
    if (document.hidden || request) return;
    active = true;
    request = requestAnimationFrame(frame);
  }
  function stop() {
    cancelAnimationFrame(request);
    request = 0; last = 0; active = false;
  }
  function visibility() {
    if (document.hidden) stop();
    else wake();
  }
  document.addEventListener('visibilitychange', visibility);
  return {
    wake, stop,
    get active() { return active; },
    dispose() { stop(); document.removeEventListener('visibilitychange', visibility); },
  };
}
