/** Presentation-only extension; it owns no tools, credentials or session data. */
export const inject = ['webServer'];

const BOOT_BRAND = String.raw`
(() => {
  const retitle = () => {
    const title = document.title;
    const branded = title === 'DeepSeek Harness'
      ? 'RE:FORM Agent 运行台'
      : title.replace(/ — DeepSeek Harness$/, ' — RE:FORM Agent');
    if (branded !== title) document.title = branded;
  };
  retitle();
  const titleObserver = new MutationObserver(retitle);
  titleObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
  const bootObserver = new MutationObserver(() => {
    const mark = document.querySelector('[data-dsh-boot] [class*="wordmark"]');
    if (mark?.textContent === 'HARNESS') mark.textContent = 'RE:FORM';
    if (!document.querySelector('[data-dsh-boot]') && document.querySelector('[data-shell-bottom]')) {
      bootObserver.disconnect();
    }
  });
  bootObserver.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('pagehide', () => {
    titleObserver.disconnect();
    bootObserver.disconnect();
  }, { once: true });
})();
`;

export function apply(ctx) {
  ctx.effect(() => ctx.webServer.tapIndex(html => html
    .replace(/<title>[^<]*<\/title>/i, '<title>RE:FORM Agent 运行台</title>')
    .replace(/<link\b[^>]*\brel=["'](?:shortcut )?icon["'][^>]*>/gi, '')
    .replace('</head>', '<link rel="icon" type="image/svg+xml" href="/brand/favicon.svg"></head>')));
  ctx.on('webserver/index-inject', rows => {
    rows.push({ kind: 'script', placement: 'head', text: BOOT_BRAND });
  });
}
