import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WORKSPACE_ROOT = resolve(fileURLToPath(import.meta.url), '../../../..');
const RELEASE_SCRIPT = join(WORKSPACE_ROOT, 'tools/ci/release.mjs');
const PREVIOUS_VERSION = '0.1.0';

export const SUBMODULES = [
  { name: 'utils', root: 'libs/utils', version: '0.3.1' },
  { name: 'kit', root: 'libs/kit', version: '0.5.5', dependencies: { '@fixture/utils': '0.3.1' } },
  { name: 'site', root: 'apps/site', version: '1.3.2', sharedTool: 'tools/projects/site' },
];

export const PROJECTS = [...SUBMODULES, { name: 'menu', root: 'tools/menu', version: '0.2.0' }];

export function createReleaseWorkspace() {
  const sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'ibid-release-')));
  const root = join(sandbox, 'workspace');
  const environment = isolatedEnvironment(sandbox, root);
  const git = (directory, ...args) =>
    execFileSync('git', ['-C', join(root, directory), ...args], {
      encoding: 'utf8',
      env: environment,
      stdio: 'pipe',
    }).trim();

  writeGitConfig(sandbox);
  createContainer(sandbox, root, git);

  return {
    sandbox,
    git,
    commit(directory, file, subject) {
      writeText(join(root, directory, file), `${subject}\n`);
      git(directory, 'add', '-A');
      git(directory, 'commit', '-m', subject);
      if (directory !== '.') git(directory, 'push', 'origin', 'main');
    },
    release: () =>
      execFileSync(process.execPath, [RELEASE_SCRIPT], {
        cwd: root,
        encoding: 'utf8',
        env: environment,
        stdio: 'pipe',
      }),
    manifest: (directory) => readJson(join(root, directory, 'package.json')),
    lockfile: () => readJson(join(root, 'package-lock.json')),
    text: (file) => readFileSync(join(root, file), 'utf8'),
  };
}

function createContainer(sandbox, root, git) {
  initialise(sandbox, root, git);
  writeContainerFiles(root);
  for (const project of SUBMODULES) addSubmodule(sandbox, root, git, project);
  for (const project of PROJECTS.filter((entry) => !SUBMODULES.includes(entry))) {
    writeProject(join(root, project.root), atPreviousVersion(project));
  }

  git('.', 'add', '-A');
  git('.', 'commit', '-m', 'chore(release): previous versions');
  for (const { name } of PROJECTS) annotate(git, '.', `${name}-v${PREVIOUS_VERSION}`);
  correctVersionsWithoutTagging(root, git);
  execFileSync('npm', ['install', '--package-lock-only', '--offline', '--ignore-scripts'], {
    cwd: root,
    stdio: 'pipe',
  });
  git('.', 'add', '-A');
  git('.', 'commit', '-m', 'chore(release): correct versions');
  git('.', 'push', 'origin', 'main', '--tags');
}

function initialise(sandbox, root, git) {
  const remote = join(sandbox, 'remotes/container.git');
  mkdirSync(remote, { recursive: true });
  mkdirSync(root, { recursive: true });
  execFileSync('git', ['init', '--bare', '--initial-branch=main', remote], { stdio: 'pipe' });
  execFileSync('git', ['init', '--initial-branch=main', root], { stdio: 'pipe' });
  git('.', 'remote', 'add', 'origin', remote);
}

function addSubmodule(sandbox, root, git, project) {
  const remote = join(sandbox, `remotes/${project.name}.git`);
  const seed = join(sandbox, `seeds/${project.name}`);
  const inSeed = (...args) => git(`../seeds/${project.name}`, ...args);

  execFileSync('git', ['init', '--bare', '--initial-branch=main', remote], { stdio: 'pipe' });
  execFileSync('git', ['init', '--initial-branch=main', seed], { stdio: 'pipe' });
  writeProject(seed, atPreviousVersion(project));
  inSeed('add', '-A');
  inSeed('commit', '-m', 'chore(release): previous version');
  annotate(git, `../seeds/${project.name}`, `v${PREVIOUS_VERSION}`);
  inSeed('push', remote, 'main', '--tags');
  git('.', 'submodule', 'add', '--branch', 'main', remote, project.root);
}

function atPreviousVersion(project) {
  const dependencies = Object.fromEntries(
    Object.keys(project.dependencies ?? {}).map((name) => [name, PREVIOUS_VERSION]),
  );
  return { ...project, version: PREVIOUS_VERSION, dependencies };
}

function correctVersionsWithoutTagging(root, git) {
  for (const project of PROJECTS) writeProject(join(root, project.root), project);
  for (const { root: directory } of SUBMODULES) {
    git(directory, 'commit', '-am', 'chore(release): correct version');
    git(directory, 'push', 'origin', 'main');
  }
}

function annotate(git, directory, name) {
  git(directory, 'tag', '-a', name, '-m', name);
}

function writeContainerFiles(root) {
  const { release } = readJson(join(WORKSPACE_ROOT, 'nx.json'));
  const workspaces = ['apps/*', 'libs/*', 'tools/menu'];

  writeJson(join(root, 'package.json'), { name: 'fixture', private: true, workspaces });
  writeJson(join(root, 'nx.json'), { release: { ...release, projects: workspaces } });
  writeText(join(root, '.gitignore'), 'node_modules\n.nx\n');
  writeText(join(root, 'tools/projects/site/build.txt'), 'initial\n');
  mkdirSync(join(root, 'node_modules/.bin'), { recursive: true });
  for (const entry of ['nx', '@nx', '.bin/nx']) {
    symlinkSync(join(WORKSPACE_ROOT, 'node_modules', entry), join(root, 'node_modules', entry));
  }
}

function writeProject(directory, { name, version, dependencies = {}, sharedTool }) {
  const inputs = sharedTool ? [`{workspaceRoot}/${sharedTool}/**/*`] : [];

  writeJson(join(directory, 'package.json'), {
    name: `@fixture/${name}`,
    version,
    dependencies,
  });
  writeJson(join(directory, 'project.json'), {
    name,
    targets: { build: { executor: 'nx:noop', inputs } },
  });
}

function writeGitConfig(sandbox) {
  writeText(
    join(sandbox, 'gitconfig'),
    [
      '[user]',
      'name = Release Fixture',
      'email = fixture@example.test',
      '[protocol "file"]',
      'allow = always',
      '',
    ].join('\n'),
  );
}

function isolatedEnvironment(sandbox, root) {
  const inherited = Object.entries(process.env).filter(([key]) => !/^(NX|GIT)_/.test(key));
  return {
    ...Object.fromEntries(inherited),
    GIT_CONFIG_GLOBAL: join(sandbox, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    NX_DAEMON: 'false',
    NX_WORKSPACE_ROOT_PATH: root,
    npm_config_offline: 'true',
  };
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeJson(file, content) {
  writeText(file, `${JSON.stringify(content, null, 2)}\n`);
}

function writeText(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}
