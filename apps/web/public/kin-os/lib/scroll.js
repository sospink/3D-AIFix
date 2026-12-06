// Express the entire bust choreography as a pure scroll-to-pose function so reverse scrolling is exact.
import { clamp, lerp, smoothRange } from './motion.js';

// These poses keep the enlarged face outside the text column on each onboarding screen.
const LEFT = { x: -.66, y: .64, scale: 3.3, yaw: .48, pitch: .03, roll: -.28 };
// Mirroring the pose lets the face address the Agents text from the other side.
const RIGHT = { x: .66, y: .64, scale: 3.3, yaw: -.48, pitch: .03, roll: .28 };
// The dust transfer begins before the next section and finishes just after its top passes the viewport.
const WINDOW = [-.6, .1];

export function initScroll(sections) {
  const tops = {};
  let vh = innerHeight;
  function measure() {
    vh = innerHeight;
    for (const [name, section] of Object.entries(sections)) tops[name] = section.getBoundingClientRect().top + scrollY;
    window.dispatchEvent(new Event('kin:measure'));
  }
  const observer = new ResizeObserver(measure);
  observer.observe(document.body);
  window.addEventListener('resize', measure);
  measure();
  return {
    tops,
    measure,
    at(y, heroY) {
      const around = (top, a, b) => smoothRange(top + a * vh, top + b * vh, y);
      const inOS = around(tops.os, .12, .8);
      const outOS = around(tops.os, 2.2, 3.2);
      const toLeft = around(tops.memory, -1, -.2);
      const u = clamp((y - tops.agents - WINDOW[0] * vh) / ((WINDOW[1] - WINDOW[0]) * vh));
      const side = smoothRange(.3, .7, u);
      const scatter = smoothRange(0, .4, u) * (1 - smoothRange(.6, 1, u));
      const centre = { x: 0, y: heroY - .08 * inOS * (1 - outOS), scale: 1, yaw: 0, pitch: 0, roll: 0 };
      const pose = {};
      for (const key of Object.keys(centre)) pose[key] = lerp(centre[key], lerp(LEFT[key], RIGHT[key], side), toLeft);
      pose.scale *= 1 - .42 * scatter;
      return { pose, scatter, hero: 1 - inOS, dim: toLeft };
    },
    dispose() { observer.disconnect(); window.removeEventListener('resize', measure); },
  };
}
