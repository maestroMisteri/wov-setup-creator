// Builds dist/static: the folder to upload to a shared PHP host (no Cloudflare Worker there).
import { readFileSync, readdirSync, mkdirSync, writeFileSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'dist/static');
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'icons'), { recursive: true });
mkdirSync(join(out, 'api'), { recursive: true });

copyFileSync(join(root, 'dist/index.html'), join(out, 'index.html'));
copyFileSync(join(root, 'dist/couple.png'), join(out, 'couple.png'));
copyFileSync(join(root, 'dist/evil-alliance.png'), join(out, 'evil-alliance.png'));
copyFileSync(join(root, 'php/.htaccess'), join(out, '.htaccess'));

for (const file of readdirSync(join(root, 'src/icons'))) {
  if (extname(file) === '.webp') copyFileSync(join(root, 'src/icons', file), join(out, 'icons', file));
}
for (const file of readdirSync(join(root, 'php/api'))) {
  if (extname(file) === '.php') copyFileSync(join(root, 'php/api', file), join(out, 'api', file));
}

const count = readdirSync(join(out, 'icons')).length;
console.log(`Built dist/static: index.html, 2 images, ${count} icons, PHP API`);
