const APPLY_TOGETHER_SCRIPT = `<script>function applyStyles(link){link.onload=link.onerror=null;link.dataset.ready='';var links=[].slice.call(document.querySelectorAll('link[data-stylesheet][media=print]'));if(links.filter(function(file){return !file.dataset.media||matchMedia(file.dataset.media).matches}).every(function(file){return 'ready' in file.dataset}))links.forEach(function(file){file.media=file.dataset.media||'all'})}</script>`;

function mediaAttribute(file) {
  return file.media ? ` media="${file.media}"` : '';
}

function preloadLink(file) {
  const media = file.media ? ` data-media="${file.media}"` : '';
  return `<link rel="stylesheet" href="/${file.path}" media="print"${media} onload="applyStyles(this)" onerror="applyStyles(this)" data-stylesheet>`;
}

function imagePreloadLink(image) {
  const type = image.type ? ` type="${image.type}"` : '';
  const target = image.srcset
    ? `imagesrcset="${image.srcset}"${image.sizes ? ` imagesizes="${image.sizes}"` : ''}`
    : `href="${image.href}"`;
  return `<link rel="preload" as="image" ${target}${type}${mediaAttribute(image)} fetchpriority="high">`;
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
