// src/ 를 하나로 묶어 site/3d/cabinet.js 를 만든다
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const outfile = fileURLToPath(new URL('../site/3d/cabinet.js', import.meta.url));

await build({
  entryPoints: [fileURLToPath(new URL('src/index.js', import.meta.url))],
  outfile,
  bundle: true,
  minify: true,
  format: 'iife',
  globalName: 'SBCabinet',
  target: 'es2020',
});

const bytes = readFileSync(outfile);
console.log(`${outfile} ${(bytes.length / 1024).toFixed(0)}KB, gzip ${(gzipSync(bytes, { level: 9 }).length / 1024).toFixed(1)}KB`);
