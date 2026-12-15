import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { parseCommits, resolveSpecifier } from '../conventional-commits.mjs';

const WORKSPACE_ROOT = resolve(fileURLToPath(import.meta.url), '../../../..');
const MODULE_URL = pathToFileURL(join(WORKSPACE_ROOT, 'tools/ci/versioning/apply-versions.mjs'));

const PACKAGES = [
  { name: 'library', version: '0.1.0', specifier: 'minor', expected: '0.2.0' },
  { name: 'fixed', version: '0.1.0', specifier: 'patch', expected: '0.1.1' },
  { name: 'follower', version: '0.1.0', dependsOn: 'library', expected: '0.1.1' },
  {
    name: 'fixed-consumer',
    version: '0.1.0',
    dependsOn: 'library',
    specifier: 'patch',
    expected: '0.1.1',
  },
  {
    name: 'featured-consumer',
    version: '0.1.0',
    dependsOn: 'fixed',
    specifier: 'minor',
    expected: '0.2.0',
  },
  { name: 'breaking-unstable', version: '0.3.2', specifier: 'major', expected: '0.4.0' },
  { name: 'breaking-stable', version: '1.2.3', specifier: 'major', expected: '2.0.0' },
  { name: 'featured-stable', version: '1.3.2', specifier: 'minor', expected: '1.4.0' },
  { name: 'fixed-stable', version: '1.3.2', specifier: 'patch', expected: '1.3.3' },
  { name: 'untouched', version: '0.5.0', expected: '0.5.0' },
];

let fixture;

beforeAll(() => {
  fixture = createFixture();
  release(PACKAGES.filter((entry) => entry.specifier));
}, 120_000);

afterAll(() => rmSync(fixture, { recursive: true, force: true }));

describe('automatic versioning', () => {
  it.each(PACKAGES)('takes $name from $version to $expected', ({ name, expected }) => {
    expect(readJson(join(fixture, 'packages', name, 'package.json')).version).toBe(expected);
  });

  it('asks for a minor bump on feat and a patch bump on fix', () => {
    expect(specifierOf('feat(app): add a thing')).toBe('minor');
    expect(specifierOf('fix(app): repair a thing')).toBe('patch');
  });
});

function specifierOf(subject) {
  return resolveSpecifier(parseCommits(`abc1234\x1f${subject}\x1f\x1e`));
}

function createFixture() {
  const root = mkdtempSync(join(tmpdir(), 'ibid-versioning-'));
  const { release: configured } = readJson(join(WORKSPACE_ROOT, 'nx.json'));

  writeJson(join(root, 'package.json'), {
    name: 'fixture',
    private: true,
    workspaces: ['packages/*'],
  });
  writeJson(join(root, 'nx.json'), {
    release: {
      ...configured,
      projects: ['packages/*'],
      version: { ...configured.version, versionActionsOptions: { skipLockFileUpdate: true } },
    },
  });
  for (const entry of PACKAGES) createPackage(root, entry);
  symlinkSync(join(WORKSPACE_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');

  return root;
}

function createPackage(root, { name, version, dependsOn }) {
  const directory = join(root, 'packages', name);
  const dependencies = dependsOn ? { [dependsOn]: '*' } : {};

  mkdirSync(directory, { recursive: true });
  writeJson(join(directory, 'package.json'), { name, version, dependencies });
}

function release(entries) {
  const releases = entries.map(({ name, version, specifier }) => ({
    name,
    specifier,
    currentVersion: version,
  }));
  const script =
    `const { applyVersions } = await import('${MODULE_URL}');` +
    'await applyVersions(JSON.parse(process.argv[1]), { dryRun: false });';

  execFileSync(
    process.execPath,
    ['--input-type=module', '--eval', script, JSON.stringify(releases)],
    {
      cwd: fixture,
      env: isolatedEnvironment(),
      stdio: 'pipe',
    },
  );
}

function isolatedEnvironment() {
  const inherited = Object.entries(process.env).filter(([key]) => !key.startsWith('NX_'));
  return { ...Object.fromEntries(inherited), NX_DAEMON: 'false', NX_WORKSPACE_ROOT_PATH: fixture };
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeJson(file, content) {
  writeFileSync(file, `${JSON.stringify(content, null, 2)}\n`);
}
