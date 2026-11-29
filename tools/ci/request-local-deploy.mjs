import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { platform } from 'node:os';

import { deploysLocally, parseTag } from './release-tag.mjs';

const NOTIFICATION_SCRIPT = [
  'on run argv',
  'display notification (item 2 of argv) with title (item 1 of argv) sound name "Glass"',
  'end run',
];

const tag = requireEnvironment('RELEASE_TAG');
const { project, version } = parseTag(tag);

if (!deploysLocally(project)) {
  throw new Error(`${project} is not listed in tools/ci/local-deploy.json`);
}

const request = describeRequest(tag, project, version);
notifyThisMac(request);
report(request);

function describeRequest(releaseTag, name, releaseVersion) {
  const command = `node tools/ci/deploy-local.mjs ${releaseTag}`;
  return {
    title: `${name} v${releaseVersion} is ready to deploy`,
    body: `Run in ibid-workspace: ${command}`,
    command,
  };
}

function notifyThisMac({ title, body }) {
  if (platform() !== 'darwin') {
    throw new Error('The local deploy request must run on the macOS runner');
  }
  const lines = NOTIFICATION_SCRIPT.flatMap((line) => ['-e', line]);
  execFileSync('osascript', [...lines, title, body], { stdio: 'inherit' });
}

function report({ title, command }) {
  console.log(`::notice title=Local deploy requested::${title}. Run: ${command}`);
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (!summary) return;
  appendFileSync(
    summary,
    [
      '## Local deploy requested',
      '',
      `${title}. This project is deployed from the release machine with its local content.`,
      '',
      '```sh',
      command,
      '```',
      '',
    ].join('\n'),
  );
}

function requireEnvironment(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not defined`);
  return value;
}
