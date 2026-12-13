import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';

const apps = JSON.parse(process.env['APPS'] ?? '[]');

if (apps.length === 0) {
  console.log('No affected app carries a journey suite.');
  process.exit(0);
}

await verifyBrowsers([
  ['chromium', chromium],
  ['webkit', webkit],
]);

const failures = apps
  .flatMap((app) => [
    hasTarget(app, 'e2e') ? runTarget('e2e', app) : null,
    hasTarget(app, 'test-a11y') ? runTarget('test-a11y', app) : null,
  ])
  .filter(Boolean);

if (failures.length === 0) {
  console.log(`\nEvery journey passed across ${apps.join(', ')}.`);
  process.exit(0);
}

console.error(`\nFailed: ${failures.join(', ')}`);
process.exit(1);

async function verifyBrowsers(browsers) {
  const missing = [];

  for (const [name, browserType] of browsers) {
    const executable = browserType.executablePath();
    if (!existsSync(executable)) {
      missing.push(`${name} executable not found at ${executable}`);
      continue;
    }

    try {
      const browser = await browserType.launch({ headless: true });
      await browser.close();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      missing.push(`${name} failed to launch: ${message}`);
    }
  }

  if (missing.length > 0) {
    console.error(
      `Playwright browser preflight failed:\n- ${missing.join('\n- ')}\nRun "npx playwright install chromium webkit" (and "npx playwright install-deps chromium webkit" on Linux).`
    );
    process.exit(1);
  }

  console.log('Playwright browser preflight passed (chromium, webkit).');
}

function hasTarget(app, target) {
  const manifestPath = join('apps', app, 'project.json');
  if (!existsSync(manifestPath)) return false;
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  return Boolean(manifest.targets?.[target]);
}

function runTarget(target, app) {
  console.log(`\n──── ${target} · ${app} ────`);
  const env = { ...process.env };
  if (env['FORCE_COLOR'] && env['NO_COLOR']) {
    delete env['NO_COLOR'];
  }
  const result = spawnSync('npx', ['nx', target, app], { stdio: 'inherit', env });
  return result.status === 0 ? null : `${target}:${app}`;
}
