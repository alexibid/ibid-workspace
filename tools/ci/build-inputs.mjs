const SHARED_TOOLS_TOKEN = '{workspaceRoot}/tools/';
const WORKSPACE_ROOT_TOKEN = '{workspaceRoot}/';

function patternOf(input) {
  return typeof input === 'string' ? input : input?.fileset;
}

export function sharedToolPathspecsOf(node) {
  const inputs = node.data.targets?.build?.inputs ?? [];
  return inputs
    .map(patternOf)
    .filter((pattern) => pattern?.startsWith(SHARED_TOOLS_TOKEN))
    .map((pattern) => `:(glob)${pattern.slice(WORKSPACE_ROOT_TOKEN.length)}`);
}
