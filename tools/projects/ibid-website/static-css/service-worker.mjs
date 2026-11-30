import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runServiceWorker } from './service-worker.runtime.mjs';

export const SERVICE_WORKER_FILE = 'service-worker.js';

async function publishedFiles(browserDir) {
  const entries = await readdir(browserDir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name !== SERVICE_WORKER_FILE)
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

async function contentVersion(browserDir, precache) {
  const hash = createHash('sha256').update(JSON.stringify(precache)).update(runServiceWorker.toString());
  for (const file of await publishedFiles(browserDir)) hash.update(file.slice(browserDir.length)).update(await readFile(file));
  return hash.digest('hex').slice(0, 12);
}

const APP_SHELL = '/index.csr.html';
const SITE_FILES = ['/manifest.webmanifest', '/favicon.ico', '/favicon.svg', '/apple-touch-icon.png', '/icon-192.png'];
const PUBLIC_SCRIPT = /^(?:main|chunk)-[\w-]+\.js$/;

async function filesIn(browserDir, folder) {
  return (await readdir(join(browserDir, folder))).sort().map((name) => (folder ? `/${folder}/${name}` : `/${name}`));
}

async function offlineContent(browserDir) {
  const entries = await readdir(join(browserDir, 'pages'), { withFileTypes: true });
  const languages = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  const pages = await Promise.all(languages.map(async (language) => [language, await filesIn(browserDir, `pages/${language}`)]));
  return Object.fromEntries(pages);
}

export async function writeServiceWorker(browserDir, stylesheetUrls) {
  const scripts = (await filesIn(browserDir, '')).filter((url) => PUBLIC_SCRIPT.test(url.slice(1)));
  const fonts = (await filesIn(browserDir, 'fonts')).filter((url) => url.endsWith('.woff2'));
  const precache = Array.from(new Set([...stylesheetUrls, ...scripts, ...SITE_FILES])).sort();
  const offline = { shell: APP_SHELL, routes: '/pages/routes.json', fonts, pages: await offlineContent(browserDir) };
  const version = await contentVersion(browserDir, precache);
  const source = `(${runServiceWorker.toString()})(${JSON.stringify({ version, precache, offline })});\n`;
  await writeFile(join(browserDir, SERVICE_WORKER_FILE), source);
}
