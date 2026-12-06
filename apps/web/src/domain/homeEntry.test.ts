import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { entryMode } from '../app/entryMode';
import { runInNewContext } from 'node:vm';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const shipped = join(web, 'public/kin-os');
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
// Copy can change; layout, inline styles/scripts, links and animation data cannot.
function homeStructure(value: string) {
  return value.split(/(<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>)/g)
    .map(part => /^<(script|style)\b/.test(part) ? part : part.replace(/data-bars='([^']*)'/g, (_, json: string) => {
      const sets = JSON.parse(json) as Record<string, { axis: string[] }>;
      for (const data of Object.values(sets)) data.axis = data.axis.map(() => '');
      return `data-bars='${JSON.stringify(sets)}'`;
    }).replace(/\b(lang|aria-label|data-type)="[^"]*"/g, '$1=""').replace(/>[^<]*</g, '><')).join('');
}
test('home and business destinations stay distinct; retired demo links return home', () => {
  assert.equal(entryMode(''), 'home');
  assert.equal(entryMode('?page=home'), 'home');
  assert.equal(entryMode('?page=workspace'), 'production');
  assert.equal(entryMode('?page=import&project=p'), 'production');
  assert.equal(entryMode('?demo=1'), 'home');
  assert.equal(entryMode('?demo=1&page=workspace'), 'home');
});
test('project copy preserves original home structure, animation data and CTA destinations', () => {
  const adapted = readFileSync(join(shipped, 'index.html'), 'utf8');
  // Authorized change: remove the header clock/status and their two rules.
  assert.equal(sha(homeStructure(adapted)), '141877346f87809fe40b8f0f27c5266a1d78f866188b7dada7aa993904fae160');
  assert.match(adapted, /href="\/\?page=workspace" target="_top" data-sq>进入工作区/);
  assert.match(adapted, /href="\/\?page=import" target="_top" data-sq>导入模型/);
  assert.match(adapted, /RE:FORM · AI 三维数字修复/);
  assert.match(adapted, /候选需评审采用/);
  assert.doesNotMatch(adapted, /Kin is|Ask Kin|Ana|on-device memory|Golden time/);
  assert.doesNotMatch(adapted, /<time\b|data-clock|hd__status|hd__rule|修复 Agent 协作/);
  assert.equal((adapted.match(/<section\b/g) ?? []).length, 4);
  assert.match(adapted, /<script type="module" src="main.js"><\/script>/);
});
test('original styles and animation logic stay unchanged apart from localized display strings', () => {
  const hashes: Record<string, string> = {
    'tokens.css': 'd1f0968d3df22e4da12849b7ea085f819d1b594cbe561be51b40db84fefc603c',
    'style.css': 'f2a433452c59237ce77d792b609e680b9af4dde3eb13f6cb4a930e4e250b80d2',
    'main.js': '4acc5b7465d513ae7050ce778541f79f2894ce60db2a63131810a3a38b13ba1c',
    'favicon.svg': 'e771b0d271c9e32bf7d96c495eadaaf4e983289927e0afaab12cc9bda705a4eb',
    'lib/cloud.js': '5b43df4fc8c68b7e4ddac3d2f8aad22992c0cdc8d6749a1527da90393508961c',
    'lib/cursor.js': 'f403157113334da8785d3308310bb7aec273d114bc256d643234e9964b43d9d3',
    'lib/frame.js': '02ec681a2994af7335f8310ce3ef95ee0f21c4cb7c712396d4c8ada88149608c',
    'lib/header.js': 'ff23a981af0e2588040dca413f2924c3cfb0d9bdbb3ad8fbf568db12a2e72ecc',
    'lib/liquid.js': '5bc57ff12399f09433c539e83ef7aff5298a52332f09d195401584c8e5e9516e',
    'lib/motion.js': '67a52df69d6190c46e86ff43321453cf0a5bea355c5a7e733519b16f073d8c1d',
    'lib/reveal.js': 'eec5e9a6f7ca020c0c7c9806d0f1c58de6705486e991569b2e96ce573f5b1d23',
    'lib/scroll.js': '11be14c06332d6c5d0282aa82874b559acbcd3a94a70ae6a77eda78dd8a29733',
    'lib/squircle.js': '7570febcc68bec6b2f7c2da1016d09afe8e3a92579a2c7a85be6c8fcdab4294f',
    'lib/tone.js': 'eefe524ff5df508ec66f4f835d104d54194659e0b4d1fc0136ba82e23f31f249',
    'lib/veil.js': '684d4822878842a57b2839a427046551bcc5b6c17c63b8197c16d482b440df93',
  };
  for (const [name, hash] of Object.entries(hashes)) {
    const content = readFileSync(join(shipped, name), 'utf8')
      .replace('首页三维展示加载失败，请检查网络后刷新。', 'The 3D scan could not load. Check your connection and reload.')
      .replace('描述缺损、修复目标与保留要求…', 'Ask Kin anything…')
      .replace("label === '当前'", "label === 'Now'");
    const normalized = name === 'lib/header.js' ? content.replace('  if (!clock) return { element, dispose() {} };\n', '')
      : name === 'style.css' ? content.replace('.hd__nav { display: flex; gap: var(--s16); margin-left: var(--s16); }', '.hd__nav { display: flex; gap: var(--s16); }') : content;
    assert.equal(sha(normalized), hash, name);
  }
  assert.equal(readdirSync(shipped).includes('output'), false);
  assert.equal(readdirSync(shipped).includes('node_modules'), false);
});
test('a clock-free original header starts no timer or visibility listener', () => {
  const element = { querySelector: () => null };
  const source = readFileSync(join(shipped, 'lib/header.js'), 'utf8').replace('export function initHeader', 'function initHeader');
  const header = runInNewContext(source + '\ninitHeader("[data-header]");', {
    document: { querySelector: () => element, addEventListener: () => { throw new Error('clock-free header must not listen'); } },
    setTimeout: () => { throw new Error('clock-free header must not schedule'); },
  });
  assert.equal(header.element, element);
  assert.doesNotThrow(() => header.dispose());
});
