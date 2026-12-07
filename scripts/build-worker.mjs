import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path));
const readText = path => read(path).toString('utf8');

// Replace each placeholder exactly once. A function replacer keeps "$&", "$'" and
// similar sequences in the content from being interpreted as replacement patterns.
function fill(template, replacements) {
  let output = template;
  for (const [placeholder, value] of Object.entries(replacements)) {
    if (output.split(placeholder).length !== 2) throw new Error(`Expected exactly one ${placeholder}`);
    output = output.replace(placeholder, () => value);
  }
  return output;
}

// 1. Page: the editable template, stylesheet and script are assembled into dist/index.html.
const html = fill(readText('src/index.template.html'), {
  __STYLE__: readText('src/styles.css'),
  __SCRIPT__: readText('src/app.js'),
});
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/index.html'), html);

// 2. Role icons, served by the worker from its embedded map.
const iconsDir = join(root, 'src/icons');
const icons = Object.fromEntries(
  readdirSync(iconsDir)
    .filter(file => ['.webp', '.png'].includes(extname(file)))
    .sort()
    .map(file => [`icons/${file}`, read(`src/icons/${file}`).toString('base64')]),
);

// 3. Worker bundle: the page, images and icons are embedded as constants.
const source = fill(readText('worker/index.js'), {
  __SITE_HTML__: JSON.stringify(html),
  __COUPLE_PNG__: JSON.stringify(read('dist/couple.png').toString('base64')),
  __EVIL_ALLIANCE_PNG__: JSON.stringify(read('dist/evil-alliance.png').toString('base64')),
  __ICONS__: JSON.stringify(icons),
});
mkdirSync(join(root, 'dist/server'), { recursive: true });
mkdirSync(join(root, 'dist/.openai'), { recursive: true });
writeFileSync(join(root, 'dist/server/index.js'), source);
writeFileSync(join(root, 'dist/.openai/hosting.json'), read('.openai/hosting.json'));
console.log(`Built dist/index.html (${html.length} chars), ${Object.keys(icons).length} icons, worker ${source.length} chars`);
