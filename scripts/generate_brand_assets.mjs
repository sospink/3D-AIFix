/**
 * Generate deliverable variants from the canonical vector mark.
 * Run with sharp available through NODE_PATH or --sharp-module=/absolute/module/path.
 * Generated files are checked in: app startup/build never requires this tool.
 */
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const sharpPath = process.argv.find(value => value.startsWith('--sharp-module='))?.slice(15);
const sharp = require(sharpPath || 'sharp');
const assets = new URL('../apps/web/public/brand/', import.meta.url);
const mark = await readFile(new URL('reform-mark.svg', assets), 'utf8');
const paths = mark.match(/<path\b[^>]*\/>/g)?.join('\n');
if (!paths || !mark.includes('viewBox="0 0 64 64"')) throw new Error('Invalid canonical RE:FORM mark');

function svg(viewBox, body, title) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" fill="none"><title>${title}</title>${body}</svg>\n`;
}

// Custom outlined lettering; no remote or installed typeface is required.
const r = 'M0 0H15C23.5 0 28 4 28 11C28 16.5 25.1 20.2 20 21.5L30 34H21.5L12 22H7V34H0ZM7 6V16H15C19 16 21 14.5 21 11S19 6 15 6Z';
const lettering = `<g transform="translate(82 15)" fill="#FCFCFC" fill-rule="evenodd">
  <path d="${r}"/>
  <path transform="translate(37)" d="M0 0H25V6H7V14H23V20H7V28H25V34H0Z"/>
  <path transform="translate(72)" d="M0 8H6V14H0ZM0 23H6V29H0Z" fill="#E2E626"/>
  <path transform="translate(89)" d="M0 0H25V6H7V15H23V21H7V34H0Z"/>
  <path transform="translate(120)" d="M16-.5C26.5-.5 32 6 32 17S26.5 34.5 16 34.5S0 28 0 17S5.5-.5 16-.5ZM16 6C10 6 7 9.7 7 17S10 28 16 28S25 24.3 25 17S22 6 16 6Z"/>
  <path transform="translate(159)" d="${r}"/>
  <path transform="translate(196)" d="M0 34V0H8L18 20L28 0H36V34H29V12L20 30H16L7 12V34Z"/>
</g>`;
const logo = svg('0 0 328 64', paths + lettering, 'RE:FORM');
const lightLogo = logo.replaceAll('#FCFCFC', '#121214').replaceAll('#94949A', '#717179')
  .replaceAll('#C4C4CA', '#44444C').replaceAll('#E2E626', '#7A8000');
const iconBody = `<rect width="64" height="64" rx="15" fill="#121214"/><g transform="translate(5 5) scale(.84)">${paths}</g>`;
const icon = svg('0 0 64 64', iconBody, 'RE:FORM · 三维数字修复');
await writeFile(new URL('reform-logo.svg', assets), logo);
await writeFile(new URL('reform-logo-light.svg', assets), lightLogo);
await writeFile(new URL('reform-icon.svg', assets), icon);
await writeFile(new URL('favicon.svg', assets), icon);
// Keep the old directly visited static-home path consistent with the canonical asset.
await writeFile(new URL('../kin-os/favicon.svg', assets), icon);

for (const size of [16, 32, 48, 180, 192, 512]) {
  const bytes = await sharp(Buffer.from(icon), { density: 384 }).resize(size, size).png().toBuffer();
  await writeFile(new URL(`icon-${size}.png`, assets), bytes);
  if (size === 180) await writeFile(new URL('../apple-touch-icon.png', assets), bytes);
}
// ICO stores actual 16/32/48px PNG frames, instead of renaming a PNG to .ico.
const frames = await Promise.all([16, 32, 48].map(size => readFile(new URL(`icon-${size}.png`, assets))));
const directory = Buffer.alloc(6 + frames.length * 16);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(frames.length, 4);
let offset = directory.length;
frames.forEach((bytes, i) => {
  const entry = 6 + i * 16;
  directory[entry] = directory[entry + 1] = [16, 32, 48][i];
  directory.writeUInt16LE(1, entry + 4);
  directory.writeUInt16LE(32, entry + 6);
  directory.writeUInt32LE(bytes.length, entry + 8);
  directory.writeUInt32LE(offset, entry + 12);
  offset += bytes.length;
});
await writeFile(new URL('../favicon.ico', assets), Buffer.concat([directory, ...frames]));

// One review sheet, with the actual vector assets, small-size icons and light variant.
const preview = svg('0 0 1200 720', `
  <rect width="1200" height="720" rx="32" fill="#121214"/>
  <path d="M56 104H1144M56 540H1144" stroke="#FCFCFC" stroke-opacity=".12"/>
  <g font-family="Helvetica Neue,Arial,sans-serif" fill="#94949A" font-size="14" letter-spacing="2">
    <text x="56" y="66">RE:FORM / VISUAL IDENTITY</text><text x="56" y="594">RECONSTRUCTED CUBE</text>
    <text x="56" y="622" letter-spacing="0">3D SCAN · AGENT REPAIR · TRACEABLE ASSETS</text>
    <text x="850" y="594" letter-spacing="0">#121214   #FCFCFC   #E2E626</text>
  </g>
  <g transform="translate(70 150) scale(4.9)">${paths}</g>
  <g transform="translate(490 220) scale(1.8)">${paths}${lettering}</g>
  <g transform="translate(490 404) scale(.75)">${iconBody}</g>
  <g transform="translate(566 420) scale(.5)">${iconBody}</g>
  <g transform="translate(626 436) scale(.25)">${iconBody}</g>
  <rect x="750" y="400" width="392" height="96" rx="16" fill="#F3F3F0"/>
  <g transform="translate(780 421) scale(.85)">${lightLogo.replace(/^.*?<title>.*?<\/title>/s, '').replace(/<\/svg>\s*$/, '')}</g>
`, 'RE:FORM · 品牌标识');
await writeFile(new URL('preview.svg', assets), preview);
await sharp(Buffer.from(preview), { density: 144 }).resize(1600, 960).png()
  .toFile(fileURLToPath(new URL('preview.png', assets)));
console.log('Generated RE:FORM SVG wordmarks, app icons, favicon ICO and brand preview.');
