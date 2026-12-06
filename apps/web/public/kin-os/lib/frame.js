// Move the screen and widgets on independent springs to give the OS reveal a reversible sense of depth.
import { clamp, segment, smooth, expo, spring, demandLoop, reducedMotion, finePointer } from './motion.js';

// These distances divide the sticky viewport into approach, reading time, and departure.
const PIN_VH = 1.7, HOLD = .5, OUT_VH = 1, END = 3.2;
// Each widget starts near the camera, with blur disappearing as its scale reaches one.
const K0 = 3.6, LEN = .22, OUT_LEN = .45, BLUR = 44, BLUR_EASE = .55, GLASS_K = 1.5;
// Different vertical drift weights keep the settled composition from moving as a rigid plane.
const SWAY_Y = [1, .7, 1.15, .8, 1.2, .6, .9];
const inOut = (t) => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
const out = (t) => 1 - (1 - t) ** 4;

export function initFrame({ section, stage, cloud, head: headSelector, header: headerSelector }) {
  const head = document.querySelector(headSelector);
  const header = document.querySelector(headerSelector);
  const root = document.documentElement;
  const p = spring(0, 26, 10);
  const dx = spring(0, 16, 8), dy = spring(0, 16, 8);
  const pointer = { x: 0, y: 0 };
  let top = 0;
  let width = innerWidth, height = innerHeight;
  let lastStage = '', lastHead = '', lastGround = '';
  let heroOut = false;
  const elements = [...section.querySelectorAll('.ow')];
  const drifts = elements.map((el) => Number(el.dataset.drift));
  const minDrift = Math.min(...drifts), maxDrift = Math.max(...drifts);
  const exitOrder = [...elements].sort((a, b) => Number(b.dataset.at) - Number(a.dataset.at));
  const widgets = elements.map((el, i) => {
    const k = 7 + 13 * (drifts[i] - minDrift) / (maxDrift - minDrift);
    const c = 2 * Math.sqrt(k) * .95;
    el.querySelectorAll('.minibars i').forEach((bar, j) => bar.style.setProperty('--j', j));
    el.classList.toggle('is-empty', el.classList.contains('ow--composer'));
    return {
      el, at: Number(el.dataset.at), drift: drifts[i], sway: SWAY_Y[i], x: spring(0, k, c), y: spring(0, k, c),
      cx: 0, cy: 0, outAt: exitOrder.indexOf(el) * (1 - OUT_LEN) / (elements.length - 1),
      last: '', landed: false, typing: 0, typed: 0,
    };
  });
  function stopTyping(widget) {
    clearTimeout(widget.typing);
    widget.typing = 0;
  }
  function type(widget) {
    if (document.hidden || !widget.landed) return;
    const text = widget.el.querySelector('[data-type]');
    const destination = text.querySelector('[data-typed]');
    widget.el.classList.remove('is-empty');
    destination.textContent = text.dataset.type.slice(0, widget.typed);
    if (widget.typed < text.dataset.type.length) {
      widget.typing = setTimeout(() => { widget.typed++; type(widget); }, 34);
    } else widget.typing = 0;
  }
  function landing(widget, landed) {
    if (widget.landed === landed) return;
    widget.landed = landed;
    widget.el.querySelector('.minibars')?.classList.toggle('is-grown', landed);
    if (!widget.el.querySelector('[data-type]')) return;
    stopTyping(widget);
    if (landed) {
      if (reducedMotion.matches) {
        widget.typed = widget.el.querySelector('[data-type]').dataset.type.length;
        type(widget);
      } else {
        widget.typed = 0;
        widget.typing = setTimeout(() => type(widget), 350);
      }
    } else {
      widget.typed = 0;
      widget.el.classList.add('is-empty');
      widget.el.querySelector('[data-typed]').textContent = '描述缺损、修复目标与保留要求…';
    }
  }
  function raw() { return clamp((scrollY - top) / height, 0, END); }
  function update(dt) {
    const s = raw();
    if (s > .05) heroOut = true;
    else if (s <= .03) heroOut = false;
    root.classList.toggle('is-hero-out', heroOut);
    p.t = s;
    const interactive = finePointer.matches && !reducedMotion.matches && p.x > 0;
    dx.t = interactive ? pointer.x : 0;
    dy.t = interactive ? pointer.y : 0;
    let moving = false;
    for (const item of [p, dx, dy]) {
      if (reducedMotion.matches) item.snap();
      else moving = item.step(dt) || moving;
    }
    const q = clamp(p.x / PIN_VH);
    const o = clamp((p.x - PIN_VH - HOLD) / OUT_VH);
    const k = inOut(segment(q, .06, .5)) * (1 - inOut(o));
    const scale = 1 - (1 - .56) * k;
    const tx = dx.x * -4 * k, ty = dy.x * -4 * k;
    const framed = q > 0 && o < 1;
    const stageString = framed ? `translate(${tx.toFixed(3)}px,${ty.toFixed(3)}px) scale(${scale.toFixed(6)})` : '';
    if (lastStage !== stageString) {
      stage.style.transform = stageString;
      stage.style.borderRadius = framed ? `${28 * k / scale}px` : '';
      stage.classList.toggle('is-framed', framed);
      lastStage = stageString;
      cloud.stageBox = { s: scale, tx, ty };
      cloud.framed = framed;
      cloud.wake?.();
    }
    const g = segment(q, .1, .42) * (1 - segment(o, .3, .9));
    const ground = g > 0 ? `rgb(${Math.round(232 * g)}, ${Math.round(229 * g)}, ${Math.round(239 * g)})` : '';
    header.classList.toggle('is-light', g > .5);
    if (ground !== lastGround) {
      root.style.backgroundColor = ground;
      lastGround = ground;
    }
    const e = out(segment(q, .2, .44)) * (1 - smooth(segment(o, 0, .4)));
    const headline = `${e.toFixed(5)}|${(1 - e).toFixed(5)}`;
    if (headline !== lastHead) {
      head.style.opacity = e;
      head.style.transform = `translateY(${(1 - e) * 24}px) scale(${1 / .56})`;
      head.style.filter = e > 0 && e < 1 && !reducedMotion.matches ? `blur(${(1 - e) * 10}px)` : '';
      lastHead = headline;
    }
    widgets.forEach((widget) => {
      const { el } = widget;
      widget.x.t = interactive ? pointer.x : 0;
      widget.y.t = interactive ? pointer.y : 0;
      for (const item of [widget.x, widget.y]) {
        if (reducedMotion.matches) item.snap();
        else moving = item.step(dt) || moving;
      }
      const t = segment(q, widget.at, widget.at + LEN);
      const tOut = segment(o, widget.outAt, widget.outAt + OUT_LEN);
      const entrance = reducedMotion.matches ? Number(t === 1) : expo(t);
      const exit = reducedMotion.matches ? Number(tOut > 0) : tOut ** 2.2;
      const near = 1 + (K0 - 1) * (1 - entrance + exit);
      const here = entrance * (1 - tOut);
      const x = reducedMotion.matches ? 0 : widget.cx * (near - 1) + widget.x.x * widget.drift * here;
      const y = reducedMotion.matches ? 0 : widget.cy * (near - 1) + widget.y.x * widget.drift * widget.sway * here;
      const opacity = reducedMotion.matches ? entrance * (1 - exit) : smooth(clamp(t / .45)) * (1 - smooth(clamp((tOut - .3) / .7)));
      const flying = (t > 0 && t < 1) || (tOut > 0 && tOut < 1);
      const blur = flying && !reducedMotion.matches ? BLUR * Math.max(0, (near - 1) / (K0 - 1)) ** BLUR_EASE : 0;
      const glass = reducedMotion.matches ? 1 : clamp((GLASS_K - near) / (GLASS_K - 1));
      const transform = `translate(${x.toFixed(3)}px,${y.toFixed(3)}px) scale(${reducedMotion.matches ? 1 : near.toFixed(5)})`;
      const filter = blur > .05 ? `blur(${blur.toFixed(3)}px)` : '';
      const string = `${opacity.toFixed(5)}|${transform}|${filter}|${glass.toFixed(5)}`;
      if (string !== widget.last) {
        el.style.opacity = opacity;
        el.style.transform = transform;
        el.style.filter = filter;
        el.style.setProperty('--glass', glass);
        el.style.setProperty('--solid', 1 - glass);
        el.classList.toggle('has-glass', glass > 0);
        widget.last = string;
      }
      landing(widget, t === 1);
    });
    return moving;
  }
  const loop = demandLoop(update);
  function measure() {
    width = innerWidth; height = innerHeight;
    top = section.getBoundingClientRect().top + scrollY;
    for (const widget of widgets) {
      widget.cx = widget.el.offsetLeft + widget.el.offsetWidth / 2 - width / 2;
      widget.cy = widget.el.offsetTop + widget.el.offsetHeight / 2 - height / 2;
    }
    loop.wake();
  }
  function pointerMove(event) {
    if (event.pointerType === 'touch' || !finePointer.matches || reducedMotion.matches || p.x <= 0) return;
    pointer.x = clamp(event.clientX / width * 2 - 1, -1, 1);
    pointer.y = clamp(event.clientY / height * 2 - 1, -1, 1);
    loop.wake();
  }
  function pointerLeave() { pointer.x = pointer.y = 0; loop.wake(); }
  function motionChange() {
    pointerLeave();
    if (reducedMotion.matches) {
      widgets.forEach((widget) => {
        if (widget.landed && widget.el.querySelector('[data-type]')) {
          stopTyping(widget);
          widget.typed = widget.el.querySelector('[data-type]').dataset.type.length;
          type(widget);
        }
      });
    }
  }
  window.addEventListener('scroll', loop.wake, { passive: true });
  window.addEventListener('resize', measure);
  window.addEventListener('kin:measure', measure);
  window.addEventListener('pointermove', pointerMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', pointerLeave);
  reducedMotion.addEventListener('change', motionChange);
  finePointer.addEventListener('change', motionChange);
  document.addEventListener('visibilitychange', () => {
    widgets.forEach((widget) => {
      if (document.hidden) stopTyping(widget);
      else if (widget.landed && widget.el.querySelector('[data-type]')) type(widget);
    });
  });
  measure();
  p.snap(raw());
  update(0);
  return { loop, progress: p, widgets };
}
