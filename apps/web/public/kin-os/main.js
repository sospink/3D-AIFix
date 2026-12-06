// Initialize layout before the scan so mid-page loads and cached fonts start in their correct poses.
import { initHeader } from './lib/header.js';
import { squircles } from './lib/squircle.js';
import { initReveal } from './lib/reveal.js';
import { initCloud } from './lib/cloud.js';
import { addVeil } from './lib/veil.js';
import { initScroll } from './lib/scroll.js';
import { initFrame } from './lib/frame.js';
import { initCursor } from './lib/cursor.js';

const header = initHeader('[data-header]');
const corners = squircles();
const reveal = initReveal();
const cloud = initCloud('[data-stage]');
addVeil(document.body);
const sections = Object.fromEntries([...document.querySelectorAll('[data-screen]')].map((el) => [el.dataset.screen, el]));
const scroll = initScroll(sections);
const frame = initFrame({ section: sections.os, stage: cloud.host, cloud, head: '[data-frame-head]', header: '[data-header]' });
const title = document.querySelector('.hero__title');
let titleBox = { left: 0, top: 0, height: 0 };
let maskString = '';
function titleMask() {
  if (!cloud.loaded || document.documentElement.classList.contains('is-hero-out')) return;
  const x = (cloud.headNdc.x + 1) / 2 * innerWidth - titleBox.left;
  const y = (1 - cloud.headNdc.y) / 2 * innerHeight - (titleBox.top - titleBox.height / 2);
  const rx = cloud.headPx.w * .5 / .64;
  const ry = cloud.headPx.h * .5 * 1.08 / .64;
  const values = [x, y, rx, ry].map(Math.round);
  const string = values.join('|');
  if (string === maskString) return;
  ['--hx', '--hy', '--hrx', '--hry'].forEach((key, i) => title.style.setProperty(key, `${values[i]}px`));
  maskString = string;
}
function measureTitle() {
  titleBox = { left: title.offsetLeft, top: title.offsetTop, height: title.offsetHeight };
  maskString = '';
  titleMask();
}
cloud.onPlace = titleMask;
const titleResize = new ResizeObserver(measureTitle);
titleResize.observe(document.body);
titleResize.observe(title);
window.addEventListener('resize', measureTitle);
document.fonts.ready.then(() => { measureTitle(); scroll.measure(); });
window.__site = { cloud, header, frame, scroll, reveal, corners };
cloud.ready.then(() => {
  window.__site.cursor = initCursor(cloud, scroll);
  measureTitle();
  // A URL share can reproduce any choreography position without changing the production scroll behavior.
  const at = Number(new URLSearchParams(location.search).get('at'));
  if (new URLSearchParams(location.search).has('at') && Number.isFinite(at)) {
    history.scrollRestoration = 'manual';
    document.fonts.ready.then(() => requestAnimationFrame(() => {
      scrollTo(0, Math.min(1, Math.max(0, at)) * (document.documentElement.scrollHeight - innerHeight));
    }));
  }
}).catch((error) => {
  const message = document.createElement('p');
  message.className = 'sr-only';
  message.setAttribute('role', 'status');
  message.textContent = '首页三维展示加载失败，请检查网络后刷新。';
  document.body.append(message);
  console.error(error);
});

// The Status link targets the settled OS scene, whose accessible heading is inside the pinned section.
document.querySelector('a[href="#status"]').addEventListener('click', (event) => {
  event.preventDefault();
  history.pushState(null, '', '#status');
  scrollTo({ top: sections.os.offsetTop + innerHeight * 1.7, behavior: 'instant' });
});
