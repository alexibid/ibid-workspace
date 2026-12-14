import { execFileSync } from 'node:child_process';

export function lastVersionTag(root, pattern) {
  try {
    return runSilent('git', [
      '-C',
      root,
      'describe',
      '--tags',
      '--abbrev=0',
      '--match',
      pattern,
    ]).trim();
  } catch {
    return undefined;
  }
}

export function checkedOutBranch(root) {
  try {
    return runSilent('git', ['-C', root, 'symbolic-ref', '--short', 'HEAD']).trim();
  } catch {
    return undefined;
  }
}

export function revisionExists(root, revision) {
  try {
    runSilent('git', ['-C', root, 'rev-parse', '--verify', '--quiet', `${revision}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

export function isAncestor(root, ancestor, descendant) {
  try {
    runSilent('git', ['-C', root, 'merge-base', '--is-ancestor', ancestor, descendant]);
    return true;
  } catch {
    return false;
  }
}

export function tagExistsIn(root, name) {
  return runSilent('git', ['-C', root, 'tag', '--list', name]).trim() === name;
}

export function runSilent(command, args) {
  return execFileSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}
