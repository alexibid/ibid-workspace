import { run, succeeds } from './shell.mjs';

const COMPOSE_PROJECTS = [
  {
    name: 'ibid-ci-runner',
    fixAction: 'runner-register:docker',
    services: [{ service: 'runner', container: 'ibid-ci-runner' }],
  },
  {
    name: 'papikapi-api',
    fixAction: 'compose-up:papikapi-api',
    services: [{ service: 'papikapi-api', container: 'papikapi-api' }],
  },
  {
    name: 'ibid-website',
    fixAction: 'compose-up:ibid-website',
    services: [
      { service: 'db', container: 'ibid-website-db' },
      { service: 'api', container: 'ibid-website-api' },
    ],
  },
];

function inspectContainer(name) {
  try {
    const [state, health] = run('docker', [
      'inspect',
      '--format',
      '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{end}}',
      name,
    ]).split('|');
    return { exists: true, running: state === 'running', state, health: health || '' };
  } catch {
    return { exists: false, running: false, state: 'missing', health: '' };
  }
}

function readService(project, { service, container }) {
  return {
    name: container,
    project: project.name,
    service,
    fixAction: project.fixAction,
    ...inspectContainer(container),
  };
}

function readServices() {
  return COMPOSE_PROJECTS.flatMap((project) =>
    project.services.map((definition) => readService(project, definition))
  );
}

export function readDocker() {
  const running = succeeds('docker', ['info', '--format', '{{.ServerVersion}}']);
  const containers = running ? readServices() : [];
  return { running, containers };
}

export function isWorkerBusyInContainer(name) {
  return succeeds('docker', ['exec', name, 'pgrep', '-f', 'Runner.Worker']);
}
