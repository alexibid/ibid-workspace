import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  findViolations,
  nextVersion,
  sliceFromAnchor,
  verifyWorkspace,
} from '../verify-version-history.mjs';
import { createReleaseWorkspace, PROJECTS } from './release-fixture.mjs';

const feat = { type: 'feat', breaking: false };
const fix = { type: 'fix', breaking: false };
const breaking = { type: 'feat', breaking: true };
const chore = { type: 'chore', breaking: false };

const baseline = (version) => ({ name: `v${version}`, version });
const release = (version, commits, dependenciesChanged = false) => ({
  name: `v${version}`,
  version,
  commits,
  dependenciesChanged,
});

function violationsOf(walk, overrides = {}) {
  const newest = walk.at(-1).version;
  return findViolations({
    label: 'site',
    walk,
    checkSteps: true,
    manifestVersion: newest,
    headIsRelease: false,
    ...overrides,
  });
}

describe('what each kind of commit demands', () => {
  it.each([
    ['0.3.1', feat, '0.4.0'],
    ['0.3.1', fix, '0.3.2'],
    ['0.3.1', breaking, '0.4.0'],
    ['1.3.2', feat, '1.4.0'],
    ['1.3.2', fix, '1.3.3'],
    ['1.3.2', breaking, '2.0.0'],
  ])('takes %s with a %j commit to %s', (from, commit, expected) => {
    expect(violationsOf([baseline(from), release(expected, [commit])])).toEqual([]);
  });

  it.each([
    ['0.3.1', feat, '0.3.2'],
    ['0.3.1', breaking, '1.0.0'],
    ['1.3.2', breaking, '1.4.0'],
    ['1.3.2', fix, '1.4.0'],
  ])('refuses %s with a %j commit that went to %s', (from, commit, found) => {
    const problems = violationsOf([baseline(from), release(found, [commit])]);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`v${from} -> v${found}`);
  });

  it('names a skipped number as a gap', () => {
    const problems = violationsOf([baseline('0.3.1'), release('0.3.3', [fix])]);

    expect(problems[0]).toContain('gap');
    expect(problems[0]).toContain('demand 0.3.2');
  });

  it('keeps a major bump on 0.x as a minor', () => {
    expect(nextVersion('0.9.2', 'major')).toBe('0.10.0');
  });
});

describe('an empty release', () => {
  it('is refused when no commit in its range asks for a version', () => {
    const problems = violationsOf([baseline('1.3.2'), release('1.3.3', [chore])]);

    expect(problems[0]).toContain('empty release');
  });

  it('is accepted as a patch when a dependency was bumped', () => {
    expect(violationsOf([baseline('1.3.2'), release('1.3.3', [chore], true)])).toEqual([]);
  });
});

describe('duplicate versions', () => {
  it('refuses the same version twice in a row', () => {
    const problems = violationsOf([baseline('1.3.2'), release('1.3.2', [fix])]);

    expect(problems[0]).toContain('duplicate version 1.3.2');
  });

  it('refuses a version that goes backwards', () => {
    const problems = violationsOf([baseline('1.3.2'), release('1.3.1', [fix])]);

    expect(problems[0]).toContain('goes backwards');
  });
});

describe('the newest tag against package.json', () => {
  const walk = [baseline('1.3.2')];

  it('refuses a package.json that moved without a tag', () => {
    expect(violationsOf(walk, { manifestVersion: '1.3.3' })).toHaveLength(1);
  });

  it('accepts it right after a release commit, when the new tag is still to come', () => {
    expect(violationsOf(walk, { manifestVersion: '1.3.3', headIsRelease: true })).toEqual([]);
  });

  it('still refuses a package.json older than the newest tag after a release commit', () => {
    expect(violationsOf(walk, { manifestVersion: '1.3.1', headIsRelease: true })).toHaveLength(1);
  });
});

describe('the anchor', () => {
  const ordered = ['0.1.0', '0.1.2', '1.3.2', '1.3.3'].map(baseline);

  it('starts the walk at the alignment tag and ignores the history before it', () => {
    expect(sliceFromAnchor(ordered, 'v1.3.2').map((tag) => tag.name)).toEqual(['v1.3.2', 'v1.3.3']);
  });

  it('walks everything when a project has no anchor', () => {
    expect(sliceFromAnchor(ordered, undefined)).toHaveLength(4);
  });

  it('reports an anchor tag that does not exist', () => {
    expect(sliceFromAnchor(ordered, 'v9.9.9')).toBeUndefined();
  });
});

describe('the history of a real release workspace', { timeout: 120_000 }, () => {
  let workspace;
  let root;
  let anchors;

  beforeAll(() => {
    workspace = createReleaseWorkspace();
    root = join(workspace.sandbox, 'workspace');
    anchors = alignEveryProject(workspace);
  }, 120_000);

  afterAll(() => rmSync(workspace.sandbox, { recursive: true, force: true }));

  const problems = () => verifyWorkspace(root, anchors);

  it('accepts the alignment tags as the start of the walk', () => {
    expect(problems()).toEqual([]);
  });

  it('accepts a fix on 1.x released as a patch', () => {
    workspace.commit('apps/site', 'fix.txt', 'fix(site): repair a page');
    workspace.release();

    expect(problems()).toEqual([]);
  });

  it('accepts a breaking change on 0.x as a minor and its dependent as a patch', () => {
    workspace.commit('libs/utils', 'break.txt', 'feat(utils)!: change a helper');
    workspace.release();

    expect(workspace.manifest('libs/utils').version).toBe('0.4.0');
    expect(problems()).toEqual([]);
  });

  it('accepts a breaking change on 1.x as a major', () => {
    workspace.commit('apps/site', 'major.txt', 'feat(site)!: replace the layout');
    workspace.release();

    expect(workspace.manifest('apps/site').version).toBe('2.0.0');
    expect(problems()).toEqual([]);
  });

  it('refuses a tag that no commit asked for', () => {
    workspace.git('apps/site', 'tag', '-a', 'v2.0.1', '-m', 'v2.0.1');

    const found = problems();

    expect(found.some((line) => line.includes('v2.0.0 -> v2.0.1') && line.includes('empty'))).toBe(true);
    expect(found.some((line) => line.includes('differs from package.json 2.0.0'))).toBe(true);
  });
});

function alignEveryProject(workspace) {
  const anchors = {};
  for (const { name, root, version } of PROJECTS) {
    const isSubmodule = root.startsWith('apps/') || root.startsWith('libs/');
    anchors[name] = { container: `${name}-v${version}` };
    workspace.git('.', 'tag', '-a', anchors[name].container, '-m', anchors[name].container);
    if (!isSubmodule) continue;
    anchors[name].submodule = `v${version}`;
    workspace.git(root, 'tag', '-a', anchors[name].submodule, '-m', anchors[name].submodule);
  }
  return anchors;
}
