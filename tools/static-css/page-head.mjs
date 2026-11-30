// The split files apply in one go: a base file that applies before its desktop file overrides the inline desktop rules.
const APPLY_TOGETHER_SCRIPT = `<script>function applyStyles(link){link.onload=link.onerror=null;link.dataset.ready='';var links=[].filter.call(document.querySelectorAll('link[rel=preload][data-stylesheet]'),function(file){return !file.media||matchMedia(file.media).matches});if(links.every(function(file){return 'ready' in file.dataset}))links.forEach(function(file){file.rel='stylesheet'})}</script>`;

function mediaAttribute(file) {
  return file.media ? ` media="${file.media}"` : '';
}

function preloadLink(file) {
  return `<link rel="preload" href="/${file.path}" as="style"${mediaAttribute(file)} onload="applyStyles(this)" onerror="applyStyles(this)" data-stylesheet="${file.bundle}">`;
}

function imagePreloadLink(image) {
  const type = image.type ? ` type="${image.type}"` : '';
  return `<link rel="preload" as="image" href="${image.href}"${type}${mediaAttribute(image)} fetchpriority="high">`;
}

function fontPreloadLink(font) {
  return `<link rel="preload" href="${font.path}" as="font" type="font/woff2" crossorigin${mediaAttribute(font)}>`;
}

function fallbackLink(file) {
  return `<link rel="stylesheet" href="/${file.path}"${mediaAttribute(file)}>`;
}

export function stylesheetFiles(bundleFiles, bundleNames) {
  return bundleNames.flatMap((name) => bundleFiles[name] ?? []);
}

export function manifestOf(bundleFiles, config) {
  const bundles = Object.fromEntries(
    Object.entries(bundleFiles).map(([name, files]) => [name, files.map((file) => ({ href: `/${file.path}`, media: file.media }))])
  );
  return { id: config.manifestId, content: { desktopMedia: config.media.desktop, bundles } };
}

export function buildHeadMarkup({ criticalCss, files, fonts, images }) {
  return [
    ...images.map(imagePreloadLink),
    ...fonts.map(fontPreloadLink),
    criticalCss ? `<style>${criticalCss}</style>` : '',
    files.length > 0 ? APPLY_TOGETHER_SCRIPT : '',
    ...files.map(preloadLink),
    `<noscript>${files.map(fallbackLink).join('')}</noscript>`
  ].join('');
}

function manifestMarkup(manifest) {
  return `<script type="application/json" id="${manifest.id}">${JSON.stringify(manifest.content)}</script>`;
}

function tagEnd(html, pattern) {
  const start = html.search(pattern);
  return start < 0 ? 0 : html.indexOf('>', start) + 1;
}

// Media queries on the injected hints are evaluated against a desktop-wide layout until the viewport tag is parsed.
function headInsertionPoint(html) {
  return tagEnd(html, /<meta name="viewport"/i) || tagEnd(html, /<meta charset/i);
}

export function injectHead(html, { markup, manifest, trailing = '' }) {
  const start = headInsertionPoint(html);
  const bodyEnd = html.lastIndexOf('</body>');
  return `${html.slice(0, start)}${markup}${html.slice(start, bodyEnd)}${trailing}${manifestMarkup(manifest)}${html.slice(bodyEnd)}`;
}
