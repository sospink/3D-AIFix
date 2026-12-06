// Match Figma's continuous corners at each element's actual size instead of scaling a fixed SVG.
// The corner construction is adapted from phamfoo/figma-squircle, MIT License.
// Copyright (c) 2021 Tien Pham.
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
// associated documentation files (the "Software"), to deal in the Software without restriction,
// including without limitation the rights to use, copy, modify, merge, publish, distribute,
// sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
// The above copyright notice and this permission notice shall be included in all copies or
// substantial portions of the Software.
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
// BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
// NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
// DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

export function squirclePath(w, h, radius) {
  const budget = Math.min(w, h) / 2;
  const r = Math.min(radius, budget);
  if (!r) return `M 0 0 H ${w} V ${h} H 0 Z`;
  const smoothing = Math.min(.6, budget / r - 1);
  const p = (1 + smoothing) * r;
  const radians = (degrees) => degrees * Math.PI / 180;
  const arc = 90 * (1 - smoothing);
  const length = Math.sin(radians(arc / 2)) * r * Math.SQRT2;
  const distance = r * Math.tan(radians((90 - arc) / 4));
  const c = distance * Math.cos(radians(45 * smoothing));
  const d = c * Math.tan(radians(45 * smoothing));
  const b = (p - length - c - d) / 3;
  const a = 2 * b;
  return `M ${w - p} 0
    c ${a} 0 ${a + b} 0 ${a + b + c} ${d}
    a ${r} ${r} 0 0 1 ${length} ${length}
    c ${d} ${c} ${d} ${b + c} ${d} ${a + b + c}
    L ${w} ${h - p}
    c 0 ${a} 0 ${a + b} ${-d} ${a + b + c}
    a ${r} ${r} 0 0 1 ${-length} ${length}
    c ${-c} ${d} ${-(b + c)} ${d} ${-(a + b + c)} ${d}
    L ${p} ${h}
    c ${-a} 0 ${-(a + b)} 0 ${-(a + b + c)} ${-d}
    a ${r} ${r} 0 0 1 ${-length} ${-length}
    c ${-d} ${-c} ${-d} ${-(b + c)} ${-d} ${-(a + b + c)}
    L 0 ${p}
    c 0 ${-a} 0 ${-(a + b)} ${d} ${-(a + b + c)}
    a ${r} ${r} 0 0 1 ${length} ${-length}
    c ${c} ${-d} ${b + c} ${-d} ${a + b + c} ${-d} Z`.replace(/\s+/g, ' ');
}

export function squircles() {
  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const path = squirclePath(target.offsetWidth, target.offsetHeight, parseFloat(getComputedStyle(target).borderTopLeftRadius) || 0);
      const clip = `path("${path}")`;
      if (target.style.clipPath !== clip) target.style.clipPath = clip;
    }
  });
  document.querySelectorAll('[data-sq]').forEach((element) => observer.observe(element));
  return observer;
}
