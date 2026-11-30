import { createHash } from 'node:crypto';
import { copyFile, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';

const USAGE = 'node tools/hashed-images/hash-images.mjs <browser directory>';
const IMAGE_FILE = /\.(?:webp|avif|png|jpe?g|gif|svg)$/i;
const TEXT_FILE = /\.(?:html|json|xml)$/i;
// Matches "images/", also as written inside JSON strings ("images\/" or "images/").
const REFERENCE = /(images(?:\/|\\\/|\\u002[Ff]))((?:[\w.-]+(?:\/|\\\/|\\u002[Ff]))*[\w.-]+\.(?:webp|avif|png|jpe?g|gif|svg))/g;
const ESCAPED_SEPARATOR = /\\\/|\\u002[Ff]/g;

async function filesUnder(directory, pattern) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => entry.isFile() && pattern.test(entry.name)).map((entry) => join(entry.parentPath, entry.name));
}

function hashedName(name, content) {
  const extension = extname(name);
  const hash = createHash('sha256').update(content).digest('hex').slice(0, 8);
  return `${name.slice(0, -extension.length)}-${hash}${extension}`;
}

// A copy made by an earlier run keeps its name, so running the step twice changes nothing.
function isHashedCopy(file, hashed) {
  const extension = extname(file);
  return file.endsWith(hashed.slice(hashed.length - extension.length - 9));
}

// The originals stay published so that links and pages cached before a release keep working.
async function publishHashedCopies(imagesDirectory) {
  const renames = new Map();
  for (const file of await filesUnder(imagesDirectory, IMAGE_FILE)) {
    const hashed = hashedName(file, await readFile(file));
    if (isHashedCopy(file, hashed)) continue;
    await copyFile(file, hashed);
    const urlOf = (path) => relative(imagesDirectory, path).split(sep).join('/');
    renames.set(urlOf(file), urlOf(hashed));
  }
  return renames;
}

function withHashedReferences(text, renames) {
  return text.replace(REFERENCE, (match, prefix, path) => {
    const hashed = renames.get(path.replace(ESCAPED_SEPARATOR, '/'));
    if (!hashed) return match;
    const separator = path.match(ESCAPED_SEPARATOR)?.[0] ?? '/';
    return `${prefix}${hashed.split('/').join(separator)}`;
  });
}

async function rewriteReferences(directory, renames) {
  for (const file of await filesUnder(directory, TEXT_FILE)) {
    const original = await readFile(file, 'utf8');
    const rewritten = withHashedReferences(original, renames);
    if (rewritten !== original) await writeFile(file, rewritten);
  }
}

async function main(browserDirectory) {
  if (!browserDirectory) throw new Error(`Usage: ${USAGE}`);
  const imagesDirectory = join(browserDirectory, 'images');
  if (!existsSync(imagesDirectory)) return;
  const renames = await publishHashedCopies(imagesDirectory);
  await rewriteReferences(browserDirectory, renames);
  console.log(`Hashed ${renames.size} images in ${imagesDirectory}`);
}

await main(process.argv[2]);
