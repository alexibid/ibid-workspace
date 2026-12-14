import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sharedToolPathspecsOf } from './build-inputs.mjs';
import {
  LOG_FORMAT,
  parseCommits,
  renderChangelogEntry,
  resolveSpecifier,
} from './conventional-commits.mjs';
import {
  checkedOutBranch,
  isAncestor,
  lastVersionTag,
  revisionExists,
  runSilent,
  tagExistsIn,
} from './release-git.mjs';
import { applyVersions } from './versioning/apply-versions.mjs';

const RELEASE_BRANCH = 'main';
const RELEASE_FILES = ['package.json', 'CHANGELOG.md'];
const LOCK_FILE = 'package-lock.json';

const isDryRun = process.argv.includes('--dry-run');

const submodulePaths = readSubmodulePaths();
syncSubmodulesToRemote();
const projects = readReleasableProjects();
const plans = planReleases();

if (plans.length === 0) {
  console.log('No releasable commit since the last tag of any project.');
  process.exit(0);
}

await applyVersions(plans.map(toRelease), { dryRun: isDryRun });
for (const plan of plans) writeChangelog(plan);

const pending = projects.filter(isPending);
for (const project of pending.filter(isSubmodule)) publishSubmodule(project);
publishContainer(pending);

console.log(`\nReleased ${pending.map(describe).join(', ')}.`);

function planReleases() {
  const planned = [];

  for (const project of projects) {
    const commits = readOwnCommits(project);
    const specifier = resolveSpecifier(commits);
    if (!specifier) continue;

    console.log(
      `${project.name}: ${specifier} from ${commits.length} commit(s) of its own history`,
    );
    planned.push({ project, specifier, commits });
  }

  return planned;
}

function toRelease({ project, specifier }) {
  return { name: project.name, specifier, currentVersion: readVersion(project) };
}

function writeChangelog(plan) {
  const version = readVersion(plan.project);
  const file = join(plan.project.root, 'CHANGELOG.md');
  const existing = existsSync(file) ? readFileSync(file, 'utf8') : '';

  announce(`write ${file} for v${version}`);
  if (!isDryRun) writeFileSync(file, `${renderChangelogEntry(version, plan.commits)}\n${existing}`);
}

function publishSubmodule(project) {
  const version = `v${readVersion(project)}`;
  console.log(`\n▶ ${project.name} · ${project.root}`);

  attachToReleaseBranch(project.root);

  if (hasUnreleasedFiles(project)) {
    stage(project.root, releaseFilesOf(project));
    commit(project.root, `chore(release): ${version}`);
  }

  const refspecs = ['origin', releaseRefspec()];
  if (!tagExistsIn(project.root, version)) {
    tag(project.root, version);
    refspecs.push(`refs/tags/${version}`);
  }

  push(project.root, refspecs);
}

function publishContainer(released) {
  console.log(`\n▶ container · recording ${released.length} project(s)`);

  attachToReleaseBranch('.');
  stage('.', [...released.map((project) => project.root), LOCK_FILE]);
  commit('.', `chore(release): ${released.map(describe).join(', ')}`);

  const names = [];
  for (const project of released) {
    const name = containerTag(project);
    if (tagExistsIn('.', name)) continue;
    tag('.', name);
    names.push(name);
  }

  push('.', ['origin', releaseRefspec()]);
  pushTagsSeparatelyToTriggerRelease('.', names);
}

function attachToReleaseBranch(root) {
  if (checkedOutBranch(root) === RELEASE_BRANCH) return;

  assertNothingLostByAttaching(root);
  announce(`git -C ${root} switch -C ${RELEASE_BRANCH}`);
  if (!isDryRun) runSilent('git', ['-C', root, 'switch', '-C', RELEASE_BRANCH]);
}

function assertNothingLostByAttaching(root) {
  runSilent('git', [
    '-C',
    root,
    'fetch',
    'origin',
    `${RELEASE_BRANCH}:refs/remotes/origin/${RELEASE_BRANCH}`,
    '--force',
  ]);

  for (const branch of [RELEASE_BRANCH, `origin/${RELEASE_BRANCH}`]) {
    if (!revisionExists(root, branch)) continue;
    if (isAncestor(root, branch, 'HEAD')) continue;

    throw new Error(
      `${root} is detached at a commit that ${branch} has already moved past. ` +
        `Attaching would drop commits, so this release stops here.`,
    );
  }
}

function releaseRefspec() {
  return `${RELEASE_BRANCH}:refs/heads/${RELEASE_BRANCH}`;
}

function pushTagsSeparatelyToTriggerRelease(root, names) {
  for (const name of names) push(root, ['origin', `refs/tags/${name}`]);
}

function readOwnCommits(project) {
  const containerTagPattern = `${project.name}-v*`;
  if (!isSubmodule(project))
    return readCommitsSince('.', containerTagPattern, [project.root, ...project.sharedTools]);

  const hasSharedTools = project.sharedTools.length > 0;
  const sharedCommits = hasSharedTools
    ? readCommitsSince('.', containerTagPattern, project.sharedTools)
    : [];
  return [...readCommitsSince(project.root, 'v*', []), ...sharedCommits];
}

function readCommitsSince(root, tagPattern, paths) {
  const since = lastVersionTag(root, tagPattern);
  const range = since ? [`${since}..HEAD`] : [];
  const pathspecs = paths.length > 0 ? ['--', ...paths] : [];
  return parseCommits(runSilent('git', ['-C', root, 'log', LOG_FORMAT, ...range, ...pathspecs]));
}

function isPending(project) {
  return hasUnreleasedFiles(project) || !tagExistsIn('.', containerTag(project));
}

function isSubmodule(project) {
  return submodulePaths.has(project.root);
}

function containerTag(project) {
  return `${project.name}-v${readVersion(project)}`;
}

function describe(project) {
  return `${project.name} v${readVersion(project)}`;
}

function releaseFilesOf(project) {
  return RELEASE_FILES.filter((file) => existsSync(join(project.root, file)));
}

function hasUnreleasedFiles(project) {
  const files = releaseFilesOf(project);
  if (files.length === 0) return false;

  const status = isSubmodule(project)
    ? runSilent('git', ['-C', project.root, 'status', '--porcelain', '--', ...files])
    : runSilent('git', [
        'status',
        '--porcelain',
        '--',
        ...files.map((file) => join(project.root, file)),
      ]);

  return status.trim().length > 0;
}

function readReleasableProjects() {
  const file = join(tmpdir(), `ibid-graph-${process.pid}.json`);

  try {
    runSilent('npx', ['nx', 'graph', `--file=${file}`]);
    const { nodes } = JSON.parse(readFileSync(file, 'utf8')).graph;
    return Object.values(nodes)
      .map((node) => ({
        name: node.name,
        root: node.data.root,
        sharedTools: sharedToolPathspecsOf(node),
      }))
      .filter(
        (project) =>
          existsSync(join(project.root, 'package.json')) &&
          existsSync(join(project.root, 'project.json')) &&
          !isNestedInsideSubmodule(project.root),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  } finally {
    rmSync(file, { force: true });
  }
}

function isNestedInsideSubmodule(root) {
  return [...submodulePaths].some((submodulePath) => root.startsWith(`${submodulePath}/`));
}

function readSubmodulePaths() {
  if (!existsSync('.gitmodules')) return new Set();

  const pattern = '^submodule\\..*\\.path$';
  const output = runSilent('git', ['config', '--file', '.gitmodules', '--get-regexp', pattern]);
  return new Set(
    output
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split(' ')[1]),
  );
}

function syncSubmodulesToRemote() {
  for (const root of submodulePaths) {
    runSilent('git', [
      '-C',
      root,
      'fetch',
      'origin',
      `${RELEASE_BRANCH}:refs/remotes/origin/${RELEASE_BRANCH}`,
      '--force',
    ]);

    const remote = `origin/${RELEASE_BRANCH}`;
    if (!revisionExists(root, remote)) continue;
    if (!isAncestor(root, 'HEAD', remote)) continue;

    announce(`git -C ${root} switch -C ${RELEASE_BRANCH} ${remote}`);
    if (!isDryRun) runSilent('git', ['-C', root, 'switch', '-C', RELEASE_BRANCH, remote]);
  }
}

function readVersion(project) {
  return JSON.parse(readFileSync(join(project.root, 'package.json'), 'utf8')).version;
}

function stage(root, paths) {
  if (paths.length === 0) return;
  announce(`git -C ${root} add ${paths.join(' ')}`);
  if (!isDryRun) runSilent('git', ['-C', root, 'add', '--', ...paths]);
}

function commit(root, message) {
  announce(`git -C ${root} commit -m "${message}"`);
  if (!isDryRun) runSilent('git', ['-C', root, 'commit', '--no-verify', '-m', message]);
}

function tag(root, name) {
  announce(`git -C ${root} tag ${name}`);
  if (!isDryRun) runSilent('git', ['-C', root, 'tag', '-a', name, '-m', name]);
}

function push(root, refspecs) {
  announce(`git -C ${root} push ${refspecs.join(' ')}`);
  if (!isDryRun) runSilent('git', ['-C', root, 'push', ...refspecs]);
}

function announce(command) {
  console.log(`  ${isDryRun ? '[dry-run] ' : ''}${command}`);
}
