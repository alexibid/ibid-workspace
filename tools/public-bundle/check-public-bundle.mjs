import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readToolInvocation } from '../builder/config-module.mjs';

const CODE_FILE = /\.(?:js|mjs|css)$/;
const LICENSES_FILE = '3rdpartylicenses.txt';
const ROUTES_FILE = 'prerendered-routes.json';
const USAGE = 'node tools/public-bundle/check-public-bundle.mjs <config.mjs> <dist directory>';
const CONFIG_KEYS = ['forbiddenPathSegments', 'forbiddenCodeMarkers', 'requiredCodeMarkers', 'forbiddenPackages'];

function hasForbiddenSegment(path, rules) {
  const segments = path.split('/');
  return rules.forbiddenPathSegments.some((segment) => segments.includes(segment));
}

function forbiddenMarkersIn(file, rules) {
  return rules.forbiddenCodeMarkers.filter(({ marker }) => file.content.includes(marker)).map(
    ({ marker, reason }) => `${file.path} contains "${marker}" (${reason})`
  );
}

function missingRequiredMarkers(codeFiles, rules) {
  return rules.requiredCodeMarkers.filter(({ marker }) => !codeFiles.some((file) => file.content.includes(marker))).map(
    ({ marker, reason }) => `no public file contains "${marker}" (${reason})`
  );
}

function bundledPackagesIn(licenses, rules) {
  const packages = [...licenses.matchAll(/^Package: (\S+)$/gm)].map((match) => match[1]);
  return rules.forbiddenPackages.filter((name) => packages.includes(name)).map((name) => `${LICENSES_FILE} lists forbidden package "${name}"`);
}

function forbiddenRoutesIn(routesJson, rules) {
  const routes = Object.keys(JSON.parse(routesJson).routes ?? {});
  return routes.filter((route) => hasForbiddenSegment(route, rules)).map((route) => `${ROUTES_FILE} prerenders forbidden route "${route}"`);
}

function forbiddenPathsIn(paths, rules) {
  return paths.filter((path) => hasForbiddenSegment(path, rules)).map((path) => `published file under a forbidden path: ${path}`);
}

export function findPublicBundleViolations(build, rules) {
  const codeFiles = build.files.filter((file) => CODE_FILE.test(file.path));
  return [
    ...forbiddenPathsIn(build.files.map((file) => file.path), rules),
    ...codeFiles.flatMap((file) => forbiddenMarkersIn(file, rules)),
    ...missingRequiredMarkers(codeFiles, rules),
    ...bundledPackagesIn(build.licenses, rules),
    ...forbiddenRoutesIn(build.routesJson, rules)
  ];
}

async function readPublishedFiles(browserDir) {
  const entries = await readdir(browserDir, { recursive: true, withFileTypes: true });
  const paths = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
  return Promise.all(
    paths.map(async (path) => ({
      path: relative(browserDir, path).split(sep).join('/'),
      content: CODE_FILE.test(path) ? await readFile(path, 'utf8') : ''
    }))
  );
}

async function readBuild(distDir) {
  return {
    files: await readPublishedFiles(join(distDir, 'browser')),
    licenses: await readFile(join(distDir, LICENSES_FILE), 'utf8').catch(() => ''),
    routesJson: await readFile(join(distDir, ROUTES_FILE), 'utf8')
  };
}

async function main() {
  const { config, directory } = await readToolInvocation({ usage: USAGE, requiredKeys: CONFIG_KEYS });
  const violations = findPublicBundleViolations(await readBuild(directory), config);
  violations.forEach((violation) => console.error(`Public bundle leak: ${violation}`));
  if (violations.length > 0) {
    process.exitCode = 1;
    return;
  }
  console.log(`Public bundle check passed: nothing forbidden in ${directory}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
