/** Presentation-only extension; it owns no tools, credentials or session data. */
import { readdirSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const inject = ['webServer'];

export function historyLabels(root) {
  const labels = {};
  if (typeof root !== 'string') return labels;
  let names;
  try { names = readdirSync(root).filter(name => /^[A-Za-z0-9_-]{1,180}\.json$/.test(name)).slice(0, 500); }
  catch { return labels; }
  for (const name of names) {
    try {
      const path = join(root, name), stat = lstatSync(path);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8192) continue;
      const row = JSON.parse(readFileSync(path, 'utf8'));
      if (row.sessionId !== name.slice(0, -5)) continue;
      const label = {};
      for (const [field, limit] of Object.entries({
        assetName: 160, projectName: 120, projectId: 64, assetVersionId: 100,
        taskId: 64, planId: 64,
      })) {
        if (typeof row[field] === 'string') label[field] = row[field].slice(0, limit);
      }
      labels[row.sessionId] = label;
    } catch { /* Invalid diagnostic metadata cannot replace real runtime history. */ }
  }
  return labels;
}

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

export function apply(ctx, config = {}) {
  ctx.effect(() => ctx.webServer.tapIndex(html => html
    .replace(/<title>[^<]*<\/title>/i, '<title>RE:FORM Agent 运行台</title>')
    .replace(/<link\b[^>]*\brel=["'](?:shortcut )?icon["'][^>]*>/gi, '')
    .replace('</head>', '<link rel="icon" type="image/svg+xml" href="/brand/favicon.svg"><style>span[class*="titleGroup"] > span[class*="previewBadge"] { display: none }</style></head>')));
  ctx.on('webserver/index-inject', rows => {
    const projectConsole = config.projectConsole === true;
    const labels = JSON.stringify(projectConsole ? {} : historyLabels(config.metadataRoot)).replace(/</g, '\\u003c');
    rows.push({ kind: 'script', placement: 'head',
      text: `globalThis.__REFORM_PROJECT_CONSOLE__ = ${projectConsole};\nglobalThis.__REFORM_HISTORY_LABELS__ = ${labels};\n` + BOOT_BRAND });
  });
}
