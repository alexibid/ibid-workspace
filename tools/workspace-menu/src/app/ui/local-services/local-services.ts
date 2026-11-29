import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { MenuStore } from '../../application/menu-store';
import { Container, DockerStatus, Storybook } from '../../domain/workspace-status';
import { COPY } from '../../i18n/copy';
import { Button } from '../atoms/button';

interface ComposeProject {
  readonly name: string;
  readonly containers: readonly Container[];
}

const PUBLISHED_STORYBOOK_ACTION = 'open-storybook:online';

function groupByProject(containers: readonly Container[]): readonly ComposeProject[] {
  const names = [...new Set(containers.map((container) => container.project))];
  return names.map((name) => ({
    name,
    containers: containers.filter((container) => container.project === name),
  }));
}

@Component({
  selector: 'ibid-tools-local-services',
  imports: [Button],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './local-services.html',
  styleUrl: './local-services.scss',
})
export class LocalServicesComponent {
  protected readonly store = inject(MenuStore);
  protected readonly copy = COPY;
  protected readonly publishedStorybookAction = PUBLISHED_STORYBOOK_ACTION;

  readonly docker = input.required<DockerStatus>();
  readonly storybooks = input.required<readonly Storybook[]>();

  protected readonly projects = computed(() => groupByProject(this.docker().containers));

  protected containerTone(container: Container): string {
    if (!container.exists) {
      return 'missing';
    }
    if (!container.running) {
      return 'off';
    }
    return container.health === '' || container.health === 'healthy' ? 'idle' : 'warning';
  }

  protected containerState(container: Container): string {
    const states: Record<string, string> = COPY.containerStates;
    const healths: Record<string, string> = COPY.healthStates;
    const state = states[container.state] ?? container.state;
    const health = healths[container.health] ?? container.health;
    return health ? `${state} · ${health}` : state;
  }

  protected run(verb: string, target: string): void {
    this.store.runAction(`${verb}:${target}`);
  }
}
