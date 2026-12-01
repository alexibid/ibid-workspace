import { parse } from 'parse5';

const PARSE_OPTIONS = { sourceCodeLocationInfo: true, scriptingEnabled: false };

function elementChildren(node) {
  return (node.childNodes ?? []).filter((child) => child.tagName !== undefined);
}

function findBody(document) {
  const html = elementChildren(document).find((node) => node.tagName === 'html');
  return elementChildren(html).find((node) => node.tagName === 'body');
}

function resolvePath(body, path) {
  return path.reduce((node, index) => (node ? elementChildren(node)[index] : undefined), body);
}

function collectImages(node, path, found) {
  elementChildren(node).forEach((child, index) => {
    const childPath = [...path, index];
    if (child.tagName === 'img') found.push({ node: child, key: childPath.join('.') });
    collectImages(child, childPath, found);
  });
  return found;
}

function isDeferrable(node) {
  const attributes = new Map(node.attrs.map((attribute) => [attribute.name, attribute.value]));
  return !attributes.has('loading') && !attributes.has('fetchpriority');
}

export function lazyLoadOffscreenImages(html, visiblePaths) {
  const visible = new Set(visiblePaths.map((path) => path.join('.')));
  const body = findBody(parse(html, PARSE_OPTIONS));
  const offsets = collectImages(body, [], [])
    .filter((image) => !visible.has(image.key) && isDeferrable(image.node))
    .map((image) => image.node.sourceCodeLocation.startTag.startOffset + '<img'.length)
    .sort((first, second) => second - first);
  return offsets.reduce((result, offset) => `${result.slice(0, offset)} loading="lazy"${result.slice(offset)}`, html);
}

export function locateElements(html, paths) {
  const body = findBody(parse(html, PARSE_OPTIONS));
  return paths.map((path) => resolvePath(body, path)).filter((node) => node?.sourceCodeLocation);
}

export function foldEndOffset(html, fold) {
  const leafEnds = locateElements(html, fold.leaves).map((node) => node.sourceCodeLocation.endOffset);
  const containerEnds = locateElements(html, fold.containers).map(
    (node) => node.sourceCodeLocation.startTag?.endOffset ?? node.sourceCodeLocation.endOffset
  );
  return Math.max(0, ...leafEnds, ...containerEnds);
}

function attributesOf(node) {
  return Object.fromEntries(node.attrs.map((attribute) => [attribute.name, attribute.value]));
}

function sourcesOf(image) {
  if (image.parentNode.tagName !== 'picture') return [];
  const sources = elementChildren(image.parentNode).filter((child) => child.tagName === 'source').map(attributesOf);
  return sources.filter((source) => source.type === sources[0].type);
}

function imagePreloadsOf(image, mobileMedia) {
  const sources = sourcesOf(image);
  const preloads = sources.map(({ srcset, sizes, type, media }) => ({ srcset, sizes, type, media }));
  if (sources.some((source) => !source.media)) return preloads;
  const { src, srcset, sizes } = attributesOf(image);
  const media = sources.length > 0 ? mobileMedia : '';
  return [...preloads, srcset ? { srcset, sizes, media } : { href: src, media }];
}

function hasClass(node, name) {
  return (attributesOf(node).class ?? '').split(/\s+/).includes(name);
}

function compareDocumentOrder(first, second) {
  return first.join('.').localeCompare(second.join('.'), 'en', { numeric: true });
}

export function priorityImagePathsOf(html, paths, className) {
  return [...paths]
    .sort(compareDocumentOrder)
    .filter((path) => locateElements(html, [path]).some((node) => hasClass(node, className)))
    .slice(0, 1);
}

function responsivePreloadOf(image) {
  const { srcset, sizes } = attributesOf(image);
  const isShared = Boolean(srcset) && sourcesOf(image).every((source) => source.srcset === srcset && source.sizes === sizes);
  return isShared ? [{ srcset, sizes }] : undefined;
}

export function lcpPreloadsOf(html, paths, mobileMedia) {
  return locateElements(html, paths)
    .filter((node) => node.tagName === 'img')
    .flatMap((image) => responsivePreloadOf(image) ?? imagePreloadsOf(image, mobileMedia));
}

function prioritizedStartTag(tag) {
  const withoutHints = tag.replace(/\s(?:loading|fetchpriority|decoding)="[^"]*"/g, '');
  return withoutHints.replace(/^<img/, '<img decoding="sync"');
}

export function prioritizeImages(html, paths) {
  const tags = locateElements(html, paths)
    .map((node) => node.sourceCodeLocation.startTag)
    .sort((first, second) => second.startOffset - first.startOffset);
  return tags.reduce((result, tag) => {
    const original = result.slice(tag.startOffset, tag.endOffset);
    return result.slice(0, tag.startOffset) + prioritizedStartTag(original) + result.slice(tag.endOffset);
  }, html);
}
