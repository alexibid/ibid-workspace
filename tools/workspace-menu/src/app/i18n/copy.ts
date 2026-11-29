import { DependabotAlerts, RunnerId, RunnerState } from '../domain/workspace-status';

type AlertSeverity = Exclude<keyof DependabotAlerts, 'url'>;

const ALERT_SEVERITIES: readonly (readonly [AlertSeverity, string])[] = [
  ['critical', 'Critical'],
  ['high', 'High'],
  ['moderate', 'Moderate'],
  ['low', 'Low'],
];

export const COPY = {
  brand: 'ibid workspace',
  refresh: 'Atualizar agora',
  quit: 'Sair',
  loading: 'A ler o estado…',
  desktopOnly: 'Este menu só funciona dentro da app workspace.',
  allGood: 'Tudo a funcionar',
  problemsCount: (count: number) => (count === 1 ? '1 problema' : `${count} problemas`),
  fix: 'Resolver',
  openLog: 'Ver o registo',
  stale: (seconds: number) => `Estado sem atualizar há ${seconds}s`,
  updatedAgo: (seconds: number) => `Atualizado há ${seconds}s`,
  alreadyRunning: 'Esta ação já está a correr.',
  actionFailed: 'Não foi possível começar a ação.',
  sections: {
    runners: 'Runners',
    docker: 'Docker',
    storybook: 'Storybook',
    pipeline: 'Pipeline',
    pullRequests: 'Pull requests',
    pods: 'Pods RunPod',
    actions: 'Ações',
  },
  runners: {
    docker: 'Runner do Docker',
    mac: 'Runner do Mac (.dmg, .apk e Drive)',
  } satisfies Record<RunnerId, string>,
  runnerStates: {
    off: 'Desligado',
    disconnected: 'Sem ligação ao GitHub',
    idle: 'À espera de trabalho',
    busy: 'A compilar',
  } satisfies Record<RunnerState, string>,
  dockerOn: 'Ligado',
  dockerOff: 'Desligado',
  serviceActions: {
    start: 'Arrancar',
    stop: 'Parar',
    restart: 'Reiniciar',
    logs: 'Registos',
    rebuild: 'Reconstruir',
    open: 'Abrir',
  },
  containerStates: {
    running: 'A correr',
    exited: 'Parado',
    created: 'Criado, por arrancar',
    restarting: 'A reiniciar',
    paused: 'Em pausa',
    dead: 'Avariado',
    missing: 'Em falta',
  } satisfies Record<string, string>,
  healthStates: {
    healthy: 'saudável',
    unhealthy: 'com problemas',
    starting: 'a arrancar',
  } satisfies Record<string, string>,
  storybookStates: { running: 'A correr', stopped: 'Parado' },
  storybookPublished: 'Abrir o publicado',
  none: 'Nenhuma',
  noPods: 'Nenhum pod ligado',
  podsNotConfigured: 'Sem chave RunPod configurada',
  balance: (amount: string, spend: string) => `Saldo ${amount} · a gastar ${spend}/h`,
  merge: 'Merge (squash)',
  draft: 'rascunho',
  alertsSummary: (alerts: DependabotAlerts) =>
    ALERT_SEVERITIES.map(([severity, label]) => `${alerts[severity]} ${label}`).join(' · '),
  runStates: {
    success: 'passou',
    failure: 'falhou',
    cancelled: 'cancelado',
    skipped: 'saltado',
    running: 'a correr',
    queued: 'na fila',
  },
} as const;
