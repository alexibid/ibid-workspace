import { execFileSync } from 'node:child_process';

const PRINT_FREE_PORT = `
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const HOSTS = ['127.0.0.1', '::1', '0.0.0.0', '::'];

const isListenableOn = (port, host) => new Promise((done) => {
  const server = net.createServer();
  server.once('error', (error) => done(error.code !== 'EADDRINUSE'));
  server.listen(port, host, () => server.close(() => done(true)));
});

const isListenable = async (port) => {
  for (const host of HOSTS) {
    if (!(await isListenableOn(port, host))) return false;
  }
  return true;
};

const isAlive = (pid) => {
  try { return process.kill(pid, 0); } catch { return false; }
};

const claim = (port, owner) => {
  const claimFile = path.join(os.tmpdir(), 'ibid-e2e-port-' + port);
  try {
    fs.writeFileSync(claimFile, owner, { flag: 'wx' });
    return true;
  } catch {
    if (isAlive(Number(fs.readFileSync(claimFile, 'utf8')))) return false;
    fs.rmSync(claimFile, { force: true });
    return claim(port, owner);
  }
};

(async () => {
  const [preferred, owner] = process.argv.slice(1);
  let port = Number(preferred);
  while (!((await isListenable(port)) && claim(port, owner))) port += 1;
  process.stdout.write(String(port));
})();
`;

/**
 * Takes the preferred port or the next free one. The port is claimed for this process, so two runs
 * that start together never pick the same one, and kept in E2E_PORT because Playwright loads the
 * config again in every worker.
 */
export function e2ePort(preferred: number): number {
  const chosen =
    process.env['E2E_PORT'] ??
    execFileSync(process.execPath, ['-e', PRINT_FREE_PORT, String(preferred), String(process.pid)], {
      encoding: 'utf8',
    });
  process.env['E2E_PORT'] = chosen;
  return Number(chosen);
}
