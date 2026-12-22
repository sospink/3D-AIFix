import type { WebGLRenderer } from 'three';
import { duration, repairScene, waitingFrame } from './choreography';
import type { PatchDetail } from './detail';

export interface Frame {
  seconds: number;
  paused: boolean;
  waiting: boolean;
  detail?: PatchDetail;
}

/** Reuse Studio's WebGL surface. Seeking and pausing change only the presentation clock. */
export function playRepair(
  renderer: WebGLRenderer,
  motion: ReturnType<typeof repairScene>,
  overlay: HTMLCanvasElement,
  live: boolean,
  update: (frame: Frame) => void,
  finish: () => void,
  failed: () => void
) {
  const canvas = renderer.domElement;
  const ctx = overlay.getContext('2d');
  if (!ctx) throw new Error('无法绘制补片细节');
  let t = 0,
    stamp = 0,
    last = 0,
    raf = 0,
    paused = false,
    stopped = false,
    waiting = false;
  let detail: PatchDetail | undefined;
  const rate = live ? 1.45 : 1;
  const limit = () => (detail ? duration : waitingFrame);
  const publish = () => update({ seconds: t, paused, waiting, detail });
  function render() {
    const w = canvas.width,
      h = canvas.height;
    if (!w || !h) return;
    if (overlay.width !== w || overlay.height !== h) {
      overlay.width = w;
      overlay.height = h;
    }
    motion.pose(t, w / h);
    renderer.render(motion.scene, motion.camera);
    ctx!.clearRect(0, 0, w, h);
    motion.detail(ctx!, t, w, h);
  }
  function redraw() {
    if (!stopped && !raf && !document.hidden) raf = requestAnimationFrame(draw);
  }
  function draw(now: number) {
    raf = 0;
    if (stopped) return;
    if (!paused && !waiting && stamp) t = Math.min(limit(), t + Math.min(0.1, (now - stamp) / 1000) * rate);
    stamp = now;
    waiting = !detail && t >= waitingFrame;
    try {
      render();
    } catch {
      failed();
      return;
    }
    if (t >= duration) {
      paused = true;
      publish();
      if (live) finish();
      return;
    }
    if (now - last > 75 || paused || waiting) {
      publish();
      last = now;
    }
    if (!paused && !waiting) redraw();
  }
  const visibility = () => {
    stamp = 0;
    redraw();
  };
  const observer = new ResizeObserver(redraw);
  observer.observe(canvas);
  document.addEventListener('visibilitychange', visibility);
  canvas.addEventListener('webglcontextlost', failed);
  redraw();
  return {
    ready(part: PatchDetail) {
      detail = part;
      waiting = false;
      stamp = 0;
      publish();
      redraw();
    },
    toggle() {
      if (t === duration) {
        t = 0;
        paused = false;
      } else paused = !paused;
      stamp = 0;
      publish();
      redraw();
    },
    seek(seconds: number) {
      t = Math.max(0, Math.min(seconds, limit()));
      stamp = 0;
      waiting = false;
      publish();
      redraw();
    },
    dispose() {
      stopped = true;
      observer.disconnect();
      document.removeEventListener('visibilitychange', visibility);
      canvas.removeEventListener('webglcontextlost', failed);
      cancelAnimationFrame(raf);
      motion.dispose();
    },
  };
}
