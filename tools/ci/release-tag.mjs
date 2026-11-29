import { readFileSync } from 'node:fs';

const LOCAL_DEPLOY_CONFIG = new URL('./local-deploy.json', import.meta.url);

export function parseTag(value) {
  const scoped = value.match(/^(?<project>.+)-v(?<version>\d+\.\d+\.\d+.*)$/);
  if (scoped?.groups) return { project: scoped.groups.project, version: scoped.groups.version };
  return { project: 'oh-save-me', version: value.replace(/^v/, '') };
}

export function deploysLocally(project) {
  return readLocalDeployProjects().includes(project);
}

export function readLocalDeployProjects() {
  const config = JSON.parse(readFileSync(LOCAL_DEPLOY_CONFIG, 'utf8'));
  return config.projects;
}
