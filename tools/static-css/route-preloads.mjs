import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const ENTRY_SCRIPT = /^main-[\w-]+\.js$/;
const DYNAMIC_IMPORT = /import\(\s*["'`]\.\/([\w.-]+\.js)["'`]\s*\)/g;
const STATIC_IMPORT = /(?:from|import)\s*["']\.\/([\w.-]+\.js)["']/g;
const EXPORTED_NAME = /export\{[\w$]+ as ([A-Z]\w*)\};?\s*$/;
const PRELOAD_LINK = /<link rel="modulepreload" href="\/?([\w.-]+\.js)">/g;

function capturesOf(content, pattern) {
  return [...content.matchAll(pattern)].map((match) => match[1]);
}

function elementOf(componentName) {
  return `<website-${componentName.replace(/(?<!^)([A-Z])/g, '-$1').toLowerCase()}`;
}

async function readChunk(browserDir, path) {
  const code = await readFile(join(browserDir, path), 'utf8');
  return { path, name: EXPORTED_NAME.exec(code)?.[1] ?? '', imports: capturesOf(code, STATIC_IMPORT) };
}

export async function readRouteChunks(browserDir) {
  const entry = (await readdir(browserDir)).find((name) => ENTRY_SCRIPT.test(name));
  if (!entry) throw new Error(`No entry script in ${browserDir}`);
  const lazy = capturesOf(await readFile(join(browserDir, entry), 'utf8'), DYNAMIC_IMPORT);
  const routes = await Promise.all(lazy.map((path) => readChunk(browserDir, path)));
  return { entry, routes: routes.filter((chunk) => chunk.name) };
}

// A page preloads the entry script and the code of the component it renders, never that of another route:
// anything the browser would only discover by running a script lengthens the critical request chain.
export function routePreloadsOf(html, { entry, routes }) {
  const rendered = routes.filter((route) => html.includes(elementOf(route.name)));
  const needed = new Set([entry, ...rendered.flatMap((route) => [route.path, ...route.imports])]);
  const unrendered = new Set(routes.filter((route) => !rendered.includes(route)).map((route) => route.path));
  const body = html.replace(PRELOAD_LINK, (link, path) => (unrendered.has(path) && !needed.has(path) ? '' : link));
  const present = new Set(capturesOf(body, PRELOAD_LINK));
  const links = [...needed].filter((path) => !present.has(path)).map((path) => `<link rel="modulepreload" href="${path}">`);
  return { body, links: links.join('') };
}
