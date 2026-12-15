import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { sharedToolPathspecsOf } from './build-inputs.mjs';
import { LOG_FORMAT, parseCommits, resolveSpecifier } from './conventional-commits.mjs';

const SUBMODULE_SERIES = 'submodule';
const CONTAINER_SERIES = 'container';
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies'];
const ANCHOR_FILE = new URL('./version-history-anchor.json', import.meta.url);
const NUMBER = '(0|[1-9]\\d*)';
const VERSION = `${NUMBER}\\.${NUMBER}\\.${NUMBER}`;

export function parseVersion(text) {
  const match = new RegExp(`^${VERSION}$`).exec(text);
  return match ? match.slice(1).map(Number) : undefined;
}

export function compareVersions(left, right) {
  const [a, b] = [parseVersion(left), parseVersion(right)];
  const index = a.findIndex((part, position) => part !== b[position]);
  return index === -1 ? 0 : a[index] - b[index];
}

export function nextVersion(version, specifier) {
  const [major, minor, patch] = parseVersion(version);
  const effective = specifier === 'major' && major === 0 ? 'minor' : specifier;
  if (effective === 'major') return `${major + 1}.0.0`;
  if (effective === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

export function expectedVersion(version, { commits, dependenciesChanged }) {
  const specifier = resolveSpecifier(commits) ?? (dependenciesChanged ? 'patch' : undefined);
  return specifier ? nextVersion(version, specifier) : undefined;
}

export function orderTags(tags) {
  return [...tags].sort((a, b) => a.time - b.time || compareVersions(a.version, b.version));
}

export function sliceFromAnchor(ordered, anchorName) {
  if (!anchorName) return ordered;
  const position = ordered.findIndex((tag) => tag.name === anchorName);
  return position === -1 ? undefined : ordered.slice(position);
}

export function dependenciesDiffer(before, after) {
  const pick = (manifest) => DEPENDENCY_FIELDS.map((field) => manifest[field] ?? {});
  return JSON.stringify(pick(before)) !== JSON.stringify(pick(after));
}

export function findViolations({ label, walk, checkSteps, manifestVersion, headIsRelease }) {
  return [
    ...findUnreleasedManifest({ label, walk, manifestVersion, headIsRelease }),
    ...walk.slice(1).flatMap((tag, index) => findBadStep(label, walk[index], tag, checkSteps)),
  ];
}

function findUnreleasedManifest({ label, walk, manifestVersion, headIsRelease }) {
  const newest = walk.at(-1);
  if (!newest || newest.version === manifestVersion) return [];
  const releasePending = headIsRelease && compareVersions(manifestVersion, newest.version) > 0;
  if (releasePending) return [];
  return [`${label}: newest tag ${newest.name} differs from package.json ${manifestVersion}`];
}

function findBadStep(label, previous, tag, checkSteps) {
  const step = `${label}: ${previous.name} -> ${tag.name}`;
  const order = compareVersions(tag.version, previous.version);
  if (order === 0) return [`${step}: duplicate version ${tag.version}`];
  if (order < 0) return [`${step}: version goes backwards`];
  if (!checkSteps) return [];

  const expected = expectedVersion(previous.version, tag);
  if (!expected) return [`${step}: empty release, no commit in range asks for a version`];
  if (expected === tag.version) return [];
  const kind = compareVersions(tag.version, expected) > 0 ? 'gap' : 'wrong step';
  return [`${step}: ${kind}, the commits in range demand ${expected}`];
}

export function createGitReader(workspaceRoot) {
  const git = (directory, ...args) =>
    execFileSync('git', ['-C', join(workspaceRoot, directory), ...args], {
      encoding: 'utf8',
      maxBuffer: 1 << 28,
    });

  return {
    tags(directory, pattern) {
      const format = '%(refname:short)%09%(*committerdate:unix)%09%(committerdate:unix)';
      return git(directory, 'for-each-ref', `--format=${format}`, 'refs/tags')
        .split('\n')
        .map((line) => line.split('\t'))
        .map(([name, peeledTime, ownTime]) => ({ name, time: Number(peeledTime || ownTime) }))
        .flatMap((tag) => {
          const version = pattern.exec(tag.name)?.[1];
          return version ? [{ ...tag, version }] : [];
        });
    },
    commits(directory, { from, to, paths }) {
      const pathspec = paths.length > 0 ? ['--', ...paths] : [];
      return parseCommits(git(directory, 'log', LOG_FORMAT, `${from}..${to}`, ...pathspec));
    },
    manifest(directory, ref, file) {
      return JSON.parse(git(directory, 'show', `${ref}:${file}`));
    },
    version: (root) => readJson(join(workspaceRoot, root, 'package.json')).version,
    headSubject: () => git('.', 'log', '-1', '--format=%s').trim(),
  };
}

export function readProjects(workspaceRoot) {
  const submodules = readSubmodulePaths(workspaceRoot);
  const { release } = readJson(join(workspaceRoot, 'nx.json'));
  return release.projects
    .flatMap((entry) => expandProjectDirectories(workspaceRoot, entry))
    .map((root) => toProject(workspaceRoot, root, submodules.has(root)));
}

function expandProjectDirectories(workspaceRoot, entry) {
  if (!entry.endsWith('/*')) return [entry];
  const parent = entry.slice(0, -2);
  return readdirSync(join(workspaceRoot, parent), { withFileTypes: true })
    .filter((child) => child.isDirectory())
    .map((child) => `${parent}/${child.name}`)
    .filter((root) => existsSync(join(workspaceRoot, root, 'project.json')))
    .filter((root) => existsSync(join(workspaceRoot, root, 'package.json')));
}

function toProject(workspaceRoot, root, isSubmodule) {
  const { name, targets } = readJson(join(workspaceRoot, root, 'project.json'));
  const sharedTools = sharedToolPathspecsOf({ data: { targets } });
  return { name, root, isSubmodule, sharedTools };
}

function readSubmodulePaths(workspaceRoot) {
  const file = join(workspaceRoot, '.gitmodules');
  if (!existsSync(file)) return new Set();
  const output = execFileSync(
    'git',
    ['config', '--file', file, '--get-regexp', '^submodule\\..*\\.path$'],
    { encoding: 'utf8' },
  );
  return new Set(output.split('\n').filter(Boolean).map((line) => line.split(' ')[1]));
}

function describeSeries(project) {
  const containerPattern = new RegExp(`^${escape(project.name)}-v(${VERSION})$`);
  const container = {
    key: CONTAINER_SERIES,
    label: `${project.name} container tags`,
    directory: '.',
    pattern: containerPattern,
    manifestFile: join(project.root, 'package.json'),
    checkSteps: !project.isSubmodule,
    paths: [project.root, ...project.sharedTools],
  };
  if (!project.isSubmodule) return [container];
  const own = {
    key: SUBMODULE_SERIES,
    label: `${project.name} submodule tags`,
    directory: project.root,
    pattern: new RegExp(`^v(${VERSION})$`),
    manifestFile: 'package.json',
    checkSteps: true,
    paths: [],
  };
  return [own, container];
}

function escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readWalk({ reader, series, project, anchorName, containerNames }) {
  const ordered = orderTags(reader.tags(series.directory, series.pattern));
  const walk = sliceFromAnchor(ordered, anchorName);
  if (!walk) return undefined;
  if (!series.checkSteps) return walk;
  return walk.map((tag, index) => {
    if (index === 0) return tag;
    const step = { reader, series, project, containerNames, previous: walk[index - 1], tag };
    return { ...tag, ...readStep(step) };
  });
}

function readStep({ reader, series, previous, tag, ...rest }) {
  const range = { from: previous.name, to: tag.name, paths: series.paths };
  const manifest = (ref) => reader.manifest(series.directory, ref, series.manifestFile);
  return {
    commits: [
      ...reader.commits(series.directory, range),
      ...readSharedCommits({ reader, previous, tag, ...rest }),
    ],
    dependenciesChanged: dependenciesDiffer(manifest(previous.name), manifest(tag.name)),
  };
}

function readSharedCommits({ reader, project, containerNames, previous, tag }) {
  if (!project.isSubmodule || project.sharedTools.length === 0) return [];
  const named = (version) => `${project.name}-v${version}`;
  const [from, to] = [named(previous.version), named(tag.version)];
  if (!containerNames.has(from) || !containerNames.has(to)) return [];
  return reader.commits('.', { from, to, paths: project.sharedTools });
}

export function verifyHistory({ reader, projects, anchors }) {
  const headIsRelease = reader.headSubject().startsWith('chore(release)');
  return projects.flatMap((project) => verifyProject({ reader, project, anchors, headIsRelease }));
}

function verifyProject({ reader, project, anchors, headIsRelease }) {
  const [container] = describeSeries(project).slice(-1);
  const containerNames = new Set(reader.tags('.', container.pattern).map((tag) => tag.name));
  const manifestVersion = reader.version(project.root);

  return describeSeries(project).flatMap((series) => {
    const anchorName = anchors[project.name]?.[series.key];
    const walk = readWalk({ reader, series, project, anchorName, containerNames });
    if (!walk) return [`${series.label}: anchor tag ${anchorName} does not exist`];
    const { label, checkSteps } = series;
    return findViolations({ label, walk, checkSteps, manifestVersion, headIsRelease });
  });
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function verifyWorkspace(workspaceRoot, anchors = readJson(ANCHOR_FILE)) {
  const reader = createGitReader(workspaceRoot);
  return verifyHistory({ reader, projects: readProjects(workspaceRoot), anchors });
}

function main() {
  const problems = verifyWorkspace(process.cwd());
  if (problems.length > 0) {
    for (const problem of problems) console.error(`  FAIL  ${problem}`);
    console.error(`\n${problems.length} version history problem(s)`);
    process.exit(1);
  }
  console.log('every tag matches its package.json and the commits that demanded it');
}

if (import.meta.url === `file://${process.argv[1]}`) main();
