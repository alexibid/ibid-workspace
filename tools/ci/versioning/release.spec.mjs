import { rmSync } from 'node:fs';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createReleaseWorkspace, PROJECTS, SUBMODULES } from './release-fixture.mjs';

const NOTHING_TO_RELEASE = 'No releasable commit since the last tag of any project.';

let workspace;

beforeAll(() => {
  workspace = createReleaseWorkspace();
}, 120_000);

afterAll(() => rmSync(workspace.sandbox, { recursive: true, force: true }));

describe('release script, end to end', { timeout: 120_000 }, () => {
  it('releases nothing from corrected versions that have no tag yet', () => {
    expect(workspace.release()).toContain(NOTHING_TO_RELEASE);
  });

  it('takes a fix to the next patch and touches no other project', () => {
    workspace.commit('apps/site', 'fix.txt', 'fix(site): repair a page');

    workspace.release();

    expect(versions()).toEqual({ utils: '0.3.1', kit: '0.5.5', site: '1.3.3', menu: '0.2.0' });
    expect(tagsOf('apps/site')).toContain('v1.3.3');
    expect(tagsOf('.')).toContain('site-v1.3.3');
    expect(tagsOf('.')).toEqual(
      expect.arrayContaining(['utils-v0.3.1', 'kit-v0.5.5', 'menu-v0.2.0']),
    );
    expect(tagsOf('libs/utils')).toContain('v0.3.1');
    expect(workspace.text('apps/site/CHANGELOG.md')).toContain('## 1.3.3');
    expectEverythingPublished();
  });

  it('does not bump again right after a release', () => {
    expect(workspace.release()).toContain(NOTHING_TO_RELEASE);
  });

  it('takes a feat in a library to the next minor and patches its dependent', () => {
    workspace.commit('libs/utils', 'feat.txt', 'feat(utils): add a helper');

    workspace.release();

    expect(versions()).toEqual({ utils: '0.4.0', kit: '0.5.6', site: '1.3.3', menu: '0.2.0' });
    expect(workspace.manifest('libs/kit').dependencies).toEqual({ '@fixture/utils': '0.4.0' });
    expect(tagsOf('libs/kit')).toContain('v0.5.6');
    expect(tagsOf('.')).toEqual(expect.arrayContaining(['utils-v0.4.0', 'kit-v0.5.6']));
    expectEverythingPublished();
    expect(workspace.release()).toContain(NOTHING_TO_RELEASE);
  });

  it('takes a feat on a stable project to the next minor', () => {
    workspace.commit('apps/site', 'feat.txt', 'feat(site): add a page');

    workspace.release();

    expect(versions().site).toBe('1.4.0');
    expect(tagsOf('.')).toContain('site-v1.4.0');
    expectEverythingPublished();
  });

  it('takes a breaking change on a stable project to the next major', () => {
    workspace.commit('apps/site', 'break.txt', 'feat(site)!: replace the routes');

    workspace.release();

    expect(versions().site).toBe('2.0.0');
    expect(tagsOf('.')).toContain('site-v2.0.0');
    expectEverythingPublished();
  });

  it('releases once for a change in a shared tool or a project outside a submodule', () => {
    workspace.commit('.', 'tools/projects/site/build.txt', 'fix(site): change the build');
    workspace.commit('.', 'tools/menu/menu.txt', 'feat(menu)!: replace the entries');

    workspace.release();

    expect(versions()).toMatchObject({ site: '2.0.1', menu: '0.3.0' });
    expectEverythingPublished();
    expect(workspace.release()).toContain(NOTHING_TO_RELEASE);
  });
});

function versions() {
  return Object.fromEntries(
    PROJECTS.map(({ name, root }) => [name, workspace.manifest(root).version]),
  );
}

function tagsOf(directory) {
  return workspace.git(directory, 'ls-remote', '--tags', 'origin').split(/\s+/).map(toTagName);
}

function toTagName(reference) {
  return reference.replace('refs/tags/', '');
}

function expectEverythingPublished() {
  for (const directory of ['.', ...SUBMODULES.map((project) => project.root)]) {
    expect(workspace.git(directory, 'status', '--porcelain')).toBe('');
    expect(workspace.git(directory, 'rev-list', '--count', 'origin/main..HEAD')).toBe('0');
  }
  for (const { root } of PROJECTS) {
    expect(workspace.lockfile().packages[root].version).toBe(workspace.manifest(root).version);
  }
}
