import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const outDir = resolve(root, 'www');

if (existsSync(outDir)) {
  rmSync(outDir, { recursive: true, force: true });
}
mkdirSync(outDir, { recursive: true });

const filesToCopy = [
  'index.html',
  'styles.css',
  'app.js',
  'privacy-policy.html',
];

for (const file of filesToCopy) {
  const src = resolve(root, file);
  if (existsSync(src)) {
    cpSync(src, resolve(outDir, file));
  }
}

console.log(`Copied ${filesToCopy.length} web assets into www/`);
