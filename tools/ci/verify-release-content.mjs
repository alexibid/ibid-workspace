import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const REQUIRED_CONTENT = {
  'ibid-website': [
    { path: 'pages/routes.json', kind: 'file' },
    { path: 'images', kind: 'directory' },
  ],
};

const MOCK_MANIFESTS = {
  'ibid-website': 'pages/routes.json',
};

const [project, bundleDirectory] = process.argv.slice(2);

if (!project || !bundleDirectory) {
  console.error('Usage: node tools/ci/verify-release-content.mjs <project> <bundle-directory>');
  process.exit(1);
}

const missing = (REQUIRED_CONTENT[project] ?? []).filter(
  (entry) => !isPresent(join(bundleDirectory, entry.path), entry.kind),
);

if (missing.length > 0) {
  for (const entry of missing) {
    console.error(`::error::${project} bundle lacks ${entry.path} in ${bundleDirectory}`);
  }
  console.error(
    `${project} content (public/pages, public/images) is git-ignored and never reaches CI; ` +
      'refusing to deploy a bundle without it.',
  );
  process.exit(1);
}

const mockManifest = MOCK_MANIFESTS[project];

if (mockManifest) {
  const manifest = JSON.parse(readFileSync(join(bundleDirectory, mockManifest), 'utf8'));
  if (manifest?.contentSource === 'mock') {
    console.error(`::error::${project} bundle in ${bundleDirectory} was built from mock content`);
    console.error(`${project} mock content exists only for CI builds and journeys; refusing to deploy it.`);
    process.exit(1);
  }
  if (project === 'ibid-website') {
    const stalePages = findStalePageFiles(join(bundleDirectory, 'pages'), manifest);
    if (stalePages.length > 0) {
      for (const file of stalePages) {
        console.error(`::error::${project} bundle contains unpublished page file ${file}`);
      }
      process.exit(1);
    }
  }
}

console.log(`${project} bundle in ${bundleDirectory} carries every required content path.`);

function isPresent(path, kind) {
  if (!existsSync(path)) return false;
  const stats = statSync(path);
  if (kind === 'file') return stats.isFile() && stats.size > 0;
  return stats.isDirectory() && hasAnyFile(path);
}

function hasAnyFile(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true }).some((entry) =>
    entry.isFile(),
  );
}

function findStalePageFiles(pagesDir, manifest) {
  const expected = new Set(
    (manifest?.pages ?? []).map((page) => join(pagesDir, page.lang, `${page.id}.html`)),
  );
  return readdirSync(pagesDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((filePath) => !expected.has(filePath));
}
