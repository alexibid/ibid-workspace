import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliCompressSync, constants, createBrotliCompress, createGzip } from 'node:zlib';
import { readToolInvocation } from '../builder/config-module.mjs';
import { failuresOf } from './size-budgets.mjs';
import { REPORT_FILE, STATIC_CSS_CONFIG_KEYS } from './static-css-config.mjs';

const USAGE = 'node tools/static-css/check-size.mjs <config.mjs> <dist directory>';
const BROTLI = { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } };

function compressedSize(content) {
  return brotliCompressSync(content, BROTLI).length;
}

function streamedPrefixSize(compressor, flushKind, html, prefixLength) {
  return new Promise((resolve, reject) => {
    let size = 0;
    compressor.on('data', (chunk) => { size += chunk.length; });
    compressor.on('error', reject);
    compressor.write(Buffer.from(html).subarray(0, prefixLength));
    compressor.flush(flushKind, () => resolve(size));
  });
}

function inlineCriticalCss(html) {
  return [...html.matchAll(/<style>([^<]*)<\/style>/g)].map((match) => match[1]).join('');
}

function initialScripts(html) {
  return [...html.matchAll(/<(?:script[^>]+src|link[^>]+rel="modulepreload"[^>]+href)="([^"]+\.js)"/g)].map((match) => match[1]);
}

async function sizesOf(browserDir, paths) {
  const sizes = await Promise.all(paths.map(async (path) => compressedSize(await readFile(join(browserDir, path.replace(/^\//, ''))))));
  return sizes.reduce((total, size) => total + size, 0);
}

function filesFor(bundleFiles, bundles, media) {
  return bundles.flatMap((name) => bundleFiles[name]).filter((file) => media.includes(file.media)).map((file) => file.path);
}

function prefixBrotli(html, end) {
  return streamedPrefixSize(createBrotliCompress(BROTLI), constants.BROTLI_OPERATION_FLUSH, html, Buffer.byteLength(html.slice(0, end)));
}

async function measurePage(browserDir, context, page) {
  const { bundleFiles, desktopMedia } = context;
  const html = await readFile(join(browserDir, page.file), 'utf8');
  const foldBytes = Buffer.byteLength(html.slice(0, page.foldEnd));
  const foldBrotli = await prefixBrotli(html, page.foldEnd);
  const trailingBrotli = await prefixBrotli(html, Math.max(page.foldEnd, page.trailingEnd ?? 0));
  const foldGzip = await streamedPrefixSize(createGzip({ level: 9 }), constants.Z_SYNC_FLUSH, html, foldBytes);
  const inlineCss = compressedSize(inlineCriticalCss(html));
  const cssMobile = inlineCss + (await sizesOf(browserDir, filesFor(bundleFiles, page.bundles, [''])));
  const cssDesktop = inlineCss + (await sizesOf(browserDir, filesFor(bundleFiles, page.bundles, ['', desktopMedia])));
  const htmlSize = compressedSize(html);
  const criticalPath = htmlSize + (await sizesOf(browserDir, initialScripts(html))) + cssDesktop - inlineCss;
  return { file: page.file, foldBrotli, trailingBrotli, foldGzip, htmlSize, cssMobile, cssDesktop, criticalPath };
}

function printTable(results) {
  console.log('page | fold br | fold + trailing chrome br | fold gz | html br | css mobile | css desktop | critical path (bytes, brotli q11)');
  results.forEach((result) => {
    const columns = [result.foldBrotli, result.trailingBrotli, result.foldGzip, result.htmlSize, result.cssMobile, result.cssDesktop, result.criticalPath];
    console.log([result.file, ...columns].join(' | '));
  });
}

async function main() {
  const { config, directory: distDir } = await readToolInvocation({ usage: USAGE, requiredKeys: STATIC_CSS_CONFIG_KEYS });
  const browserDir = join(distDir, 'browser');
  const { pages, bundleFiles } = JSON.parse(await readFile(join(distDir, REPORT_FILE), 'utf8'));
  const context = { bundleFiles, desktopMedia: config.media.desktop };
  const results = [];
  for (const page of pages) results.push(await measurePage(browserDir, context, page));
  printTable(results);
  const failures = results.flatMap((result) => failuresOf(result, config.budgets));
  failures.forEach((failure) => console.error(`Budget exceeded: ${failure}`));
  if (failures.length > 0) process.exitCode = 1;
}

await main();
