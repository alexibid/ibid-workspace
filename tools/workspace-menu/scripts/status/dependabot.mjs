import { run } from './shell.mjs';

const SEVERITY_BY_ADVISORY = { critical: 'critical', high: 'high', medium: 'moderate', low: 'low' };

export const DEPENDABOT_WORKFLOW = 'Dependabot Updates';

function readOpenAlertSeverities(repository) {
  const path = `repos/${repository}/dependabot/alerts?state=open&per_page=100`;
  const raw = run('gh', ['api', '--paginate', path, '--jq', '.[].security_advisory.severity']);
  return raw.split('\n').filter(Boolean);
}

export function readDependabotAlerts(repository) {
  const counts = { critical: 0, high: 0, moderate: 0, low: 0 };
  for (const advisorySeverity of readOpenAlertSeverities(repository)) {
    const severity = SEVERITY_BY_ADVISORY[advisorySeverity];
    if (severity) {
      counts[severity] += 1;
    }
  }
  return { ...counts, url: `https://github.com/${repository}/security/dependabot` };
}
