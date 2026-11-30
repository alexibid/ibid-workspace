import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const LANGUAGES = ['pt', 'en', 'es', 'fr', 'de'];
const DEFAULT_LANGUAGE = 'en';
const I18N_FOLDER = 'i18n';
const CSR_INDEX = 'index.csr.html';
const NOT_FOUND_PAGE = '404.html';
const VIEWPORT_TAG = /<meta name="viewport"[^>]*>/i;

function addressScript(language) {
  return `<script>if(location.pathname==='/')history.replaceState(history.state,'','/${language}'+location.search+location.hash)</script>`;
}

async function homeAtRoot(browserDir, language) {
  const home = await readFile(join(browserDir, language, 'index.html'), 'utf8');
  if (!VIEWPORT_TAG.test(home)) throw new Error(`The ${language} home page has no viewport tag`);
  return home.replace(VIEWPORT_TAG, (tag) => `${tag}${addressScript(language)}`);
}

// The host picks the folder by the browser language and falls back to the root file.
async function writeLocalizedRoot(browserDir, language) {
  const page = await homeAtRoot(browserDir, language);
  const folder = join(browserDir, I18N_FOLDER, `${language}_ALL`);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'index.html'), page);
  if (language === DEFAULT_LANGUAGE) await writeFile(join(browserDir, 'index.html'), page);
}

async function main(browserDir) {
  await Promise.all(LANGUAGES.map((language) => writeLocalizedRoot(browserDir, language)));
  await copyFile(join(browserDir, CSR_INDEX), join(browserDir, NOT_FOUND_PAGE));
}

await main(process.argv[2] ?? 'dist/ibid-website/browser');
