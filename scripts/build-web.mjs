#!/usr/bin/env node
// 构建生产前端资源到 web/dist/：
//   - 将 29 个零散 ES Module 与 CSS 打包、压缩并生成内容哈希文件名（消除首屏请求瀑布）
//   - 生成 web/dist/index.html，自动注入哈希资源与 modulepreload

import * as esbuild from 'esbuild';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WEB_DIR = join(ROOT, 'web');
const DIST_DIR = join(WEB_DIR, 'dist');

rmSync(DIST_DIR, { recursive: true, force: true });
mkdirSync(DIST_DIR, { recursive: true });

const result = await esbuild.build({
  entryPoints: [join(WEB_DIR, 'game.js'), join(WEB_DIR, 'game.css')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  entryNames: '[name]-[hash]',
  outdir: DIST_DIR,
  metafile: true,
  logLevel: 'info',
});

let jsFile = '';
let cssFile = '';
for (const [outPath, meta] of Object.entries(result.metafile.outputs)) {
  if (!meta.entryPoint) continue;
  const name = basename(outPath);
  if (name.endsWith('.js')) jsFile = name;
  else if (name.endsWith('.css')) cssFile = name;
}

if (!jsFile || !cssFile) {
  throw new Error(`构建输出异常：js=${jsFile}, css=${cssFile}`);
}

const rawHtml = readFileSync(join(WEB_DIR, 'index.html'), 'utf8');
const builtHtml = rawHtml
  .replace(
    '<link rel="stylesheet" href="./game.css" />',
    `<link rel="stylesheet" href="./dist/${cssFile}" />\n<link rel="modulepreload" href="./dist/${jsFile}" />`,
  )
  .replace(
    '<script type="module" src="./game.js"></script>',
    `<script type="module" src="./dist/${jsFile}"></script>`,
  );

if (!builtHtml.includes(`./dist/${cssFile}`) || !builtHtml.includes(`./dist/${jsFile}`)) {
  throw new Error('未能替换 web/index.html 中的 game.css / game.js 引用');
}

writeFileSync(join(DIST_DIR, 'index.html'), builtHtml, 'utf8');
console.log(`✅ 构建完成: ${readdirSync(DIST_DIR).join(', ')}`);
