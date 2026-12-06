// Reveal each information block independently, retaining the original text for assistive technology.
import { expo, demandLoop, reducedMotion } from './motion.js';

export function initReveal() {
  const counters = new Map();
  const blocks = [...document.querySelectorAll('[data-reveal]')];
  const depths = [...document.querySelectorAll('[data-depth]')].map((el) => ({ el, depth: Number(el.dataset.depth), mid: 0 }));
  const format = (el, value) => el.dataset.format === 'hm' ? `${Math.floor(value / 60)} h ${value % 60} m` : value.toLocaleString('en-US');
  const counterLoop = demandLoop((dt) => {
    for (const [el, data] of counters) {
      data.elapsed += dt * 1000;
      const t = Math.min(1, Math.max(0, (data.elapsed - 250) / 1400));
      el.textContent = format(el, Math.round(data.target * expo(t)));
      if (t === 1) counters.delete(el);
    }
    return counters.size > 0;
  });
  function startCounters(block) {
    block.querySelectorAll('[data-count]').forEach((el) => {
      const target = Number(el.dataset.count);
      if (reducedMotion.matches) { el.textContent = format(el, target); return; }
      el.textContent = format(el, 0);
      counters.set(el, { target, elapsed: 0 });
    });
    if (counters.size) counterLoop.wake();
  }
  function buildBars(block, range) {
    const sets = JSON.parse(block.dataset.bars);
    const data = sets[range] || Object.values(sets)[0];
    const plot = block.querySelector('.bars__plot');
    const axis = block.querySelector('.bars__axis');
    plot.classList.remove('is-grown');
    plot.replaceChildren(...data.values.map((height, j) => {
      const bar = document.createElement('i');
      bar.style.setProperty('--h', height);
      bar.style.setProperty('--j', j);
      bar.className = j === data.now ? 'now' : j < data.now && height > 10 ? 'on' : '';
      return bar;
    }));
    axis.replaceChildren(...data.axis.map((label) => {
      const span = document.createElement('span');
      span.textContent = label;
      if (label === '当前') span.className = 'is-now';
      return span;
    }));
    block.dataset.range = range;
    requestAnimationFrame(() => requestAnimationFrame(() => plot.classList.add('is-grown')));
  }
  document.querySelectorAll('[data-bars]').forEach((block) => {
    const panel = block.closest('.panel');
    const range = panel.querySelector('[data-range].is-on')?.dataset.range || Object.keys(JSON.parse(block.dataset.bars))[0];
    buildBars(block, range);
    const buttons = [...panel.querySelectorAll('[data-range]')];
    function select(button) {
      buttons.forEach((item) => {
        const selected = item === button;
        item.classList.toggle('is-on', selected);
        item.setAttribute('aria-selected', String(selected));
        item.tabIndex = selected ? 0 : -1;
      });
      buildBars(block, button.dataset.range);
    }
    buttons.forEach((button, i) => {
      button.tabIndex = button.classList.contains('is-on') ? 0 : -1;
      button.addEventListener('click', () => select(button));
      button.addEventListener('keydown', (event) => {
        let next;
        if (event.key === 'ArrowRight') next = (i + 1) % buttons.length;
        if (event.key === 'ArrowLeft') next = (i - 1 + buttons.length) % buttons.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = buttons.length - 1;
        if (next === undefined) return;
        event.preventDefault();
        select(buttons[next]); buttons[next].focus();
      });
    });
  });
  document.querySelectorAll('[data-ticks]').forEach((block) => {
    block.replaceChildren(...Array.from({ length: Number(block.dataset.ticks) }, (_, j) => {
      const tick = document.createElement('i');
      tick.style.setProperty('--j', j);
      tick.className = j < Number(block.dataset.on) ? 'on' : 'now';
      return tick;
    }));
  });
  document.querySelectorAll('.screen__title').forEach((title) => {
    title.setAttribute('aria-label', title.textContent);
    const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((node) => {
      const fragment = document.createDocumentFragment();
      node.textContent.split(/(\s+)/).forEach((word) => {
        if (!word.trim()) fragment.append(document.createTextNode(word));
        else {
          const span = document.createElement('span');
          span.className = 'w';
          span.setAttribute('aria-hidden', 'true');
          span.textContent = word;
          fragment.append(span);
        }
      });
      node.replaceWith(fragment);
    });
  });
  blocks.forEach((block) => {
    let delay = 0;
    if (block.matches('.panel')) {
      block.classList.add('rv', 'rv--panel');
      block.style.setProperty('--d', 0);
      delay = 160;
    }
    const selector = '.screen__eyebrow, .screen__title .w, .screen__text, .chips > li, .panel__head, .panel__text, .stat, .bars, .ticks, .track, .legend, .panel__note';
    const parts = [...block.querySelectorAll(selector)];
    parts.forEach((el, i) => {
      // A count badge is revealed with its parent heading rather than twice.
      const parentPart = parts.some((other) => other !== el && other.contains(el));
      if (parentPart) return;
      const word = el.matches('.w'), chip = el.matches('.chip');
      el.classList.add('rv');
      if (word) el.classList.add('rv--word');
      if (chip) el.classList.add('rv--chip');
      el.style.setProperty('--d', delay);
      delay += word ? 45 : chip ? 60 : 90;
      if (word && !parts[i + 1]?.matches('.w')) delay += 60;
    });
  });
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(({ target, isIntersecting, boundingClientRect, rootBounds }) => {
      if (isIntersecting) {
        target.classList.add('is-in');
        startCounters(target);
      } else {
        target.dataset.dir = boundingClientRect.bottom < (rootBounds?.top ?? 0) + (rootBounds?.height ?? innerHeight) / 2 ? 'up' : 'down';
        target.classList.remove('is-in');
        target.querySelectorAll('[data-count]').forEach((el) => counters.delete(el));
      }
    });
  }, { rootMargin: '-12% 0px -20% 0px' });
  blocks.forEach((block) => observer.observe(block));
  const parallax = demandLoop(() => {
    const center = scrollY + innerHeight / 2;
    for (const item of depths) {
      if (reducedMotion.matches) item.el.style.translate = '';
      else if (Math.abs(item.mid - center) < innerHeight * 1.5) item.el.style.translate = `0 ${-(item.mid - center) * item.depth}px`;
    }
    return false;
  });
  function measure() {
    depths.forEach((item) => item.el.style.translate = '');
    depths.forEach((item) => {
      const box = item.el.getBoundingClientRect();
      item.mid = box.top + scrollY + box.height / 2;
    });
    parallax.wake();
  }
  const resize = new ResizeObserver(measure);
  resize.observe(document.body);
  window.addEventListener('scroll', parallax.wake, { passive: true });
  window.addEventListener('resize', measure);
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) {
      counters.forEach((data, el) => el.textContent = format(el, data.target));
      counters.clear(); counterLoop.stop();
    }
    measure();
  });
  measure();
  return { observer, counterLoop, parallax };
}
