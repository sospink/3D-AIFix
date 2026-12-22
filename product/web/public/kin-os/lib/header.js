// Align clock updates to real seconds without leaving an animation loop running at rest.
export function initHeader(selector) {
  const element = document.querySelector(selector);
  const clock = element.querySelector('[data-clock]');
  if (!clock) return { element, dispose() {} };
  const hm = clock.querySelector('[data-hm]');
  const seconds = clock.querySelector('[data-s]');
  const formatter = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  let timer;
  function tick() {
    clearTimeout(timer);
    if (document.hidden) return;
    const date = new Date();
    const text = formatter.format(date);
    if (hm.textContent !== text.slice(0, 5)) hm.textContent = text.slice(0, 5);
    if (seconds.textContent !== text.slice(5)) seconds.textContent = text.slice(5);
    clock.dateTime = date.toISOString();
    timer = setTimeout(tick, 1000 - date.getMilliseconds() + 5);
  }
  document.addEventListener('visibilitychange', tick);
  tick();
  return { element, dispose() { clearTimeout(timer); document.removeEventListener('visibilitychange', tick); } };
}
