import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { ReleaseClient } from 'nx/release';

const PLAN_FILE = join('.nx', 'version-plans', 'automatic-versioning.md');
const RELEASE_OVERRIDES = {
  versionPlans: true,
  version: { adjustSemverBumpsForZeroMajorVersion: false },
};

export async function applyVersions(releases, { dryRun }) {
  mkdirSync(dirname(PLAN_FILE), { recursive: true });
  writeFileSync(PLAN_FILE, renderVersionPlan(releases));

  try {
    await new ReleaseClient(RELEASE_OVERRIDES).releaseVersion({ dryRun });
  } finally {
    rmSync(PLAN_FILE, { force: true });
  }
}

function renderVersionPlan(releases) {
  const bumps = releases.map((release) => `"${release.name}": ${bumpFor(release)}`);
  return ['---', ...bumps, '---', '', 'Automatic versioning', ''].join('\n');
}

function bumpFor({ specifier, currentVersion }) {
  const isBreakingBeforeStable = specifier === 'major' && currentVersion.startsWith('0.');
  return isBreakingBeforeStable ? 'minor' : specifier;
}
