import { keyframeNamesIn } from './css-units.mjs';

export function bundleNamesOf(config) {
  return Array.from(new Set([config.sharedBundle, ...config.pageBundles.map(({ bundle }) => bundle)]));
}

export function bundlesForPage(html, config) {
  const pageBundles = config.pageBundles.filter(({ marker }) => html.includes(marker)).map(({ bundle }) => bundle);
  return [config.sharedBundle, ...pageBundles];
}

export function probeUnitsOf(units) {
  return units
    .filter((unit) => unit.kind === 'rule')
    .map(({ id, kind, selectors, conditions }) => ({ id, kind, selectors, conditions }));
}

function referencedKeyframes(units, ruleIds) {
  const names = new Set();
  units.filter((unit) => ruleIds.has(unit.id)).forEach((unit) => keyframeNamesIn(unit.text).forEach((name) => names.add(name)));
  return units.filter((unit) => unit.kind === 'keyframes' && names.has(unit.name)).map((unit) => unit.id);
}

export function fontFaceIdsOf(units) {
  return units.filter((unit) => unit.kind === 'font-face').map((unit) => unit.id);
}

export function criticalIdsOf(units, results) {
  const ruleIds = new Set(results.flatMap((result) => result.critical));
  return new Set([...ruleIds, ...referencedKeyframes(units, ruleIds), ...fontFaceIdsOf(units)]);
}

function largestImagePath(result) {
  const [largest] = result.images.filter((image) => !image.inline).sort((first, second) => second.area - first.area);
  return largest ? [largest.path] : [];
}

export function lcpImagePathsOf(results) {
  const unique = new Map(results.flatMap(largestImagePath).map((path) => [path.join('.'), path]));
  return Array.from(unique.values());
}

export function visibleImagePathsOf(results) {
  return results.flatMap((result) => result.images.map((image) => image.path));
}

function fontMediaOf(viewportNames, media) {
  if (viewportNames.includes('mobile') && viewportNames.includes('desktop')) return '';
  return viewportNames.includes('mobile') ? media.mobile : media.desktop;
}

export function fontPreloadsOf(results, media, preloadable) {
  const viewportsByFont = new Map();
  results.forEach((result) => result.fonts.forEach((path) => {
    viewportsByFont.set(path, [...(viewportsByFont.get(path) ?? []), result.viewport.name]);
  }));
  return Array.from(viewportsByFont, ([path, viewportNames]) => ({ path, media: fontMediaOf(viewportNames, media) }))
    .filter((font) => !preloadable || preloadable.some((name) => font.path.includes(`/${name}-v`)))
    .sort((first, second) => first.path.localeCompare(second.path));
}

export function foldOf(results) {
  return {
    leaves: results.flatMap((result) => result.leaves),
    containers: results.flatMap((result) => result.containers),
    trailingLeaves: results.flatMap((result) => result.trailingLeaves)
  };
}

export function inlinedEverywhereIds(pages) {
  if (pages.length === 0) return new Set();
  const sets = pages.map((page) => page.criticalIds);
  return new Set([...sets[0]].filter((id) => sets.every((set) => set.has(id))));
}
