import postcss from 'postcss';

const CONDITIONAL_AT_RULES = new Set(['media', 'supports', 'layer', 'container']);

function isConditional(node) {
  return node.type === 'atrule' && CONDITIONAL_AT_RULES.has(node.name);
}

function conditionsOf(node) {
  const conditions = [];
  for (let parent = node.parent; parent && parent.type !== 'root'; parent = parent.parent) {
    conditions.unshift({ name: parent.name, params: parent.params });
  }
  return conditions;
}

function describeUnit(node) {
  const conditions = conditionsOf(node);
  if (node.type === 'rule') return { kind: 'rule', selectors: node.selectors, conditions };
  if (node.name === 'font-face') return { kind: 'font-face', declarations: node.toString(), conditions };
  if (node.name.endsWith('keyframes')) return { kind: 'keyframes', name: node.params, conditions };
  return { kind: 'other', conditions };
}

function collectNodes(root) {
  const nodes = [];
  root.walk((node) => {
    if (node.type === 'rule' && node.parent.type !== 'atrule') nodes.push(node);
    if (node.type === 'rule' && isConditional(node.parent)) nodes.push(node);
    if (node.type === 'atrule' && !isConditional(node) && !isInsideKeyframes(node)) nodes.push(node);
  });
  return nodes;
}

function isInsideKeyframes(node) {
  return node.parent?.type === 'atrule' && node.parent.name.endsWith('keyframes');
}

function withoutSpaces(text) {
  return text.replace(/\s+/g, '');
}

function mediaParts(params) {
  return params.split(/\s+and\s+/);
}

function isDesktopPart(part, desktopMedia) {
  return withoutSpaces(part) === withoutSpaces(desktopMedia);
}

function isDesktopMedia(params, desktopMedia) {
  return mediaParts(params).some((part) => isDesktopPart(part, desktopMedia)) && !params.includes(',');
}

function isDesktopUnit(unit, desktopMedia) {
  return unit.conditions.some((condition) => condition.name === 'media' && isDesktopMedia(condition.params, desktopMedia));
}

export function parseBundle(name, css, desktopMedia) {
  const root = postcss.parse(css);
  const units = collectNodes(root).map((node, index) => {
    const unit = describeUnit(node);
    return { ...unit, id: `${name}:${index}`, desktop: isDesktopUnit(unit, desktopMedia), text: node.toString() };
  });
  return { name, css, units, desktopMedia };
}

function removeEmptyWrappers(root) {
  root.walkAtRules((atRule) => {
    if (isConditional(atRule) && (atRule.nodes ?? []).length === 0) atRule.remove();
  });
  root.walkAtRules((atRule) => {
    if (isConditional(atRule) && (atRule.nodes ?? []).length === 0) atRule.remove();
  });
}

function unwrapDesktopMedia(root, desktopMedia) {
  root.walkAtRules('media', (atRule) => {
    if (!isDesktopMedia(atRule.params, desktopMedia)) return;
    const remaining = mediaParts(atRule.params).filter((part) => !isDesktopPart(part, desktopMedia));
    if (remaining.length === 0) atRule.replaceWith(atRule.nodes);
    else atRule.params = remaining.join(' and ');
  });
}

function selectNodes(bundle, keepIds) {
  const root = postcss.parse(bundle.css);
  collectNodes(root).forEach((node, index) => {
    if (!keepIds.has(`${bundle.name}:${index}`)) node.remove();
  });
  removeEmptyWrappers(root);
  return root;
}

export function serializeUnits(bundle, keepIds) {
  return selectNodes(bundle, keepIds).toString().trim();
}

export function serializeDesktopUnits(bundle, keepIds) {
  const root = selectNodes(bundle, keepIds);
  unwrapDesktopMedia(root, bundle.desktopMedia);
  return root.toString().trim();
}

export function keyframeNamesIn(text) {
  const names = new Set();
  for (const match of text.matchAll(/animation(?:-name)?\s*:\s*([^;}]+)/g)) {
    match[1].split(/[\s,]+/).forEach((token) => names.add(token));
  }
  return names;
}
