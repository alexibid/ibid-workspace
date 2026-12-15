import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { sharedToolPathspecsOf } from './build-inputs.mjs';
import { deploysLocally, parseTag } from './release-tag.mjs';

const WORKSPACE_ROOT = resolve(import.meta.dirname, '../..');
const CONTENT_ROOT = process.env['LOCAL_CONTENT_WORKSPACE']
  ? resolve(process.env['LOCAL_CONTENT_WORKSPACE'])
  : WORKSPACE_ROOT;
const LOCAL_DEPLOY = JSON.parse(readFileSync(join(import.meta.dirname, 'local-deploy.json'), 'utf8'));
const DRY_RUN_FLAG = '--dry-run';

const [tag, mode] = process.argv.slice(2);

if (!tag) {
  console.error(`Usage: node tools/ci/deploy-local.mjs <release-tag> [${DRY_RUN_FLAG}]`);
  process.exit(1);
}

try {
  deployRelease(tag, mode === DRY_RUN_FLAG);
} catch (error) {
  console.error(`Local deploy stopped: ${error.message}`);
  process.exit(1);
}

function deployRelease(releaseTag, isDryRun) {
  const { project, version } = parseTag(releaseTag);
  if (!deploysLocally(project)) throw new Error(`${project} is not listed in tools/ci/local-deploy.json`);

  const releasedCommit = resolveReleasedCommit(releaseTag);
  console.log(`Building ${project} v${version} from ${WORKSPACE_ROOT} (tag commit ${releasedCommit})`);
  refuseTreeThatDiffersFromTag(releaseTag, project, buildPathsOf(project));
  if (project === 'ibid-website') {
    syncExternalWebsiteContent();
    run('npx', ['nx', 'run', 'ibid-website-api:sync-portfolio']);
  }
  rmSync(join(WORKSPACE_ROOT, 'dist', project), { recursive: true, force: true });
  run('npx', ['nx', 'build', project, '--skip-nx-cache']);
  run('node', ['tools/ci/verify-release-content.mjs', project, `dist/${project}/browser`]);
  publish(project, isDryRun);
}

function syncExternalWebsiteContent() {
  if (CONTENT_ROOT === WORKSPACE_ROOT) return;
  if (!existsSync(CONTENT_ROOT)) {
    throw new Error(`LOCAL_CONTENT_WORKSPACE does not exist: ${CONTENT_ROOT}`);
  }
  const sourceEnv = join(CONTENT_ROOT, 'apps/ibid-website/api/.env');
  const targetEnv = join(WORKSPACE_ROOT, 'apps/ibid-website/api/.env');
  if (existsSync(sourceEnv) && !existsSync(targetEnv)) {
    cpSync(sourceEnv, targetEnv);
  }
  const sourcePublic = join(CONTENT_ROOT, 'apps/ibid-website/public');
  const targetPublic = join(WORKSPACE_ROOT, 'apps/ibid-website/public');
  for (const folder of ['images', 'content-media', 'pages']) {
    const src = join(sourcePublic, folder);
    if (existsSync(src)) {
      cpSync(src, join(targetPublic, folder), { recursive: true, force: true });
    }
  }
  for (const entry of readdirSync(sourcePublic, { withFileTypes: true })) {
    if (entry.isFile() && /^google.*\.html$/.test(entry.name)) {
      cpSync(join(sourcePublic, entry.name), join(targetPublic, entry.name), { force: true });
    }
  }
}

function resolveReleasedCommit(releaseTag) {
  const ref = `refs/tags/${releaseTag}`;
  run('git', ['fetch', '--quiet', '--force', 'origin', `${ref}:${ref}`]);
  return readGit(['rev-parse', `${ref}^{commit}`]);
}

function refuseTreeThatDiffersFromTag(releaseTag, project, paths) {
  const nonSubmodulePaths =
    project === 'ibid-website' ? paths.filter((entry) => entry !== 'apps/ibid-website') : paths;
  const differences =
    nonSubmodulePaths.length > 0
      ? readGit(['diff', '--stat', '--ignore-submodules=untracked', releaseTag, '--', ...nonSubmodulePaths])
      : '';
  const submoduleDiff =
    project === 'ibid-website' ? readWebsiteSubmoduleDiff(releaseTag) : '';
  const combined = [differences, submoduleDiff].filter(Boolean).join('\n');
  if (!combined) return;
  throw new Error(
    `the working tree differs from ${releaseTag} in what the build reads:\n${combined}\n` +
      `Check out ${releaseTag} (root and submodules) or commit the change and release again.`,
  );
}

function readWebsiteSubmoduleDiff(releaseTag) {
  const expectedHead = readGit(['rev-parse', `${releaseTag}:apps/ibid-website`]);
  const actualHead = readGit(['-C', 'apps/ibid-website', 'rev-parse', 'HEAD']);
  if (expectedHead !== actualHead) {
    return `apps/ibid-website HEAD (${actualHead}) differs from ${releaseTag} (${expectedHead})`;
  }
  return readGit([
    '-C',
    'apps/ibid-website',
    'diff',
    '--stat',
    '--',
    '.',
    ':!src/prerender-routes.txt',
  ]);
}

function buildPathsOf(project) {
  const graph = readProjectGraph();
  const nodes = [...collectDependencies(graph, project)].map((name) => graph.nodes[name]);
  return [
    ...LOCAL_DEPLOY.buildPaths,
    ...nodes.map((node) => node.data.root),
    ...nodes.flatMap(sharedToolPathspecsOf),
  ];
}

function readProjectGraph() {
  const folder = mkdtempSync(join(tmpdir(), 'deploy-local-'));
  try {
    const file = join(folder, 'graph.json');
    execFileSync('npx', ['nx', 'graph', `--file=${file}`], { cwd: WORKSPACE_ROOT, stdio: 'ignore' });
    return JSON.parse(readFileSync(file, 'utf8')).graph;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function collectDependencies(graph, project, found = new Set([project])) {
  const workspaceDependencies = (graph.dependencies[project] ?? [])
    .map(({ target }) => target)
    .filter((target) => graph.nodes[target] && !found.has(target));
  for (const dependency of workspaceDependencies) {
    found.add(dependency);
    collectDependencies(graph, dependency, found);
  }
  return found;
}

function publish(project, isDryRun) {
  const firebaseProject = readFirebaseProject();
  const args = ['deploy', '--only', `hosting:${project}`, '--project', firebaseProject, '--non-interactive'];
  if (isDryRun) {
    console.log(`Dry run: the verified bundle would be deployed with: firebase ${args.join(' ')}`);
    return;
  }
  run('firebase', args);
}

function readFirebaseProject() {
  const config = JSON.parse(readFileSync(join(WORKSPACE_ROOT, '.firebaserc'), 'utf8'));
  return config.projects.default;
}

function readGit(args) {
  return execFileSync('git', args, { cwd: WORKSPACE_ROOT, encoding: 'utf8' }).trim();
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: WORKSPACE_ROOT, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} exited with ${result.status}`);
}
