import { createHash } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { readToolInvocation } from '../builder/config-module.mjs';
import { parseBundle, serializeDesktopUnits, serializeUnits } from './css-units.mjs';
import {
  bundleNamesOf, bundlesForPage, criticalIdsOf, foldOf, fontFaceIdsOf, fontPreloadsOf, inlinedEverywhereIds,
  lcpImagePathsOf, probeUnitsOf, visibleImagePathsOf
} from './critical-selection.mjs';
import { openFoldBrowser } from './fold-measure.mjs';
import { foldEndOffset, lazyLoadOffscreenImages, lcpPreloadsOf, prioritizeImages, priorityImagePathsOf } from './html-paths.mjs';
import { buildHeadMarkup, injectHead, manifestOf, stylesheetFiles } from './page-head.mjs';
import { readRouteChunks, routePreloadsOf } from './route-preloads.mjs';
import { REPORT_FILE, STATIC_CSS_CONFIG_KEYS } from './static-css-config.mjs';

const CSR_INDEX = 'index.csr.html';
const USAGE = 'node tools/static-css/build-static-css.mjs <config.mjs> <browser directory>';

function contentHash(content) {
  return createHash('sha256').update(content).digest('hex').slice(0, 8);
}

async function readBundles(browserDir, config) {
  const bundles = await Promise.all(
    bundleNamesOf(config).map(async (name) =>
      parseBundle(name, await readFile(join(browserDir, `${name}.css`), 'utf8'), config.media.desktop)
    )
  );
  return Object.fromEntries(bundles.map((bundle) => [bundle.name, bundle]));
}

async function readPages(browserDir) {
  const { routes } = JSON.parse(await readFile(join(dirname(browserDir), 'prerendered-routes.json'), 'utf8'));
  const files = Object.keys(routes).filter((route) => route !== '/').map((route) => `${route.slice(1)}/index.html`);
  return Promise.all(files.map(async (file) => ({ file, html: await readFile(join(browserDir, file), 'utf8') })));
}

async function measurePage(foldBrowser, context, page) {
  const { bundles, config } = context;
  const names = bundlesForPage(page.html, config);
  const units = names.flatMap((name) => bundles[name].units);
  const results = await foldBrowser.measure({
    html: page.html, stylesheetPaths: names.map((name) => `${name}.css`), units: probeUnitsOf(units)
  });
  return {
    ...page, bundles: names, criticalIds: criticalIdsOf(units, results),
    fold: foldOf(results), fonts: fontPreloadsOf(results, config.media, config.preloadedFonts),
    lcpImages: lcpImagePathsOf(results), visibleImages: visibleImagePathsOf(results)
  };
}

async function writeHashed(browserDir, stem, content) {
  if (!content) return undefined;
  const path = `${stem}-${contentHash(content)}.css`;
  await writeFile(join(browserDir, path), content);
  return path;
}

async function writeBundleFiles(browserDir, bundle, sharedIds) {
  const deferred = (desktop) => new Set(bundle.units.filter((unit) => unit.desktop === desktop && !sharedIds.has(unit.id)).map((unit) => unit.id));
  const basePath = await writeHashed(browserDir, bundle.name, serializeUnits(bundle, deferred(false)));
  const desktopPath = await writeHashed(browserDir, `${bundle.name}.desktop`, serializeDesktopUnits(bundle, deferred(true)));
  await rm(join(browserDir, `${bundle.name}.css`));
  return [
    basePath && { bundle: bundle.name, path: basePath, media: '' },
    desktopPath && { bundle: bundle.name, path: desktopPath, media: bundle.desktopMedia }
  ].filter(Boolean);
}

function criticalCssOf(bundles, page) {
  return page.bundles.map((name) => serializeUnits(bundles[name], page.criticalIds)).join('');
}

async function writePage(browserDir, context, page) {
  const priorityImages = priorityImagePathsOf(page.html, page.lcpImages, context.config.priorityImageClass);
  const markup = buildHeadMarkup({
    criticalCss: criticalCssOf(context.bundles, page),
    files: stylesheetFiles(context.bundleFiles, page.bundles),
    fonts: page.fonts,
    images: lcpPreloadsOf(page.html, priorityImages, context.config.media.mobile)
  });
  const prepared = lazyLoadOffscreenImages(prioritizeImages(page.html, priorityImages), page.visibleImages);
  const scripts = routePreloadsOf(prepared, context.routeChunks);
  const html = injectHead(scripts.body, { markup, manifest: context.manifest, trailing: scripts.links });
  await writeFile(join(browserDir, page.file), html);
  return {
    file: page.file, bundles: page.bundles, foldEnd: foldEndOffset(html, page.fold),
    trailingEnd: foldEndOffset(html, { leaves: page.fold.trailingLeaves, containers: [] }),
    lcpImages: priorityImages.length, fonts: page.fonts
  };
}

async function writeCsrIndex(browserDir, context, pages) {
  const path = join(browserDir, CSR_INDEX);
  const sharedBundle = context.config.sharedBundle;
  const files = stylesheetFiles(context.bundleFiles, [sharedBundle]);
  const shared = context.bundles[sharedBundle];
  const criticalIds = new Set([...fontFaceIdsOf(shared.units), ...inlinedEverywhereIds(pages)]);
  const criticalCss = serializeUnits(shared, criticalIds);
  const markup = buildHeadMarkup({ criticalCss, files, fonts: [], images: [] });
  const html = injectHead(await readFile(path, 'utf8'), { markup, manifest: context.manifest });
  await writeFile(path, html);
}

async function measureAll(browserDir, context, pages) {
  const foldBrowser = await openFoldBrowser(browserDir, context.config.viewports);
  try {
    const measured = [];
    for (const page of pages) measured.push(await measurePage(foldBrowser, context, page));
    return measured;
  } finally {
    await foldBrowser.close();
  }
}

function sharedIdsOf(pages, bundleName, config) {
  return bundleName === config.sharedBundle ? inlinedEverywhereIds(pages) : new Set();
}

async function writeAllBundleFiles(browserDir, context, pages) {
  const bundleFiles = {};
  for (const name of Object.keys(context.bundles)) {
    bundleFiles[name] = await writeBundleFiles(browserDir, context.bundles[name], sharedIdsOf(pages, name, context.config));
  }
  return bundleFiles;
}

async function main() {
  const { config, directory: browserDir } = await readToolInvocation({ usage: USAGE, requiredKeys: STATIC_CSS_CONFIG_KEYS });
  const measureContext = { config, bundles: await readBundles(browserDir, config) };
  const pages = await measureAll(browserDir, measureContext, await readPages(browserDir));
  const bundleFiles = await writeAllBundleFiles(browserDir, measureContext, pages);
  const routeChunks = await readRouteChunks(browserDir);
  const context = { ...measureContext, bundleFiles, routeChunks, manifest: manifestOf(bundleFiles, config) };
  const report = [];
  for (const page of pages) report.push(await writePage(browserDir, context, page));
  await writeCsrIndex(browserDir, context, pages);
  await writeFile(join(dirname(browserDir), REPORT_FILE), JSON.stringify({ pages: report, bundleFiles }, null, 2));
}

await main();
