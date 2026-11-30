import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function missingKeysOf(config, requiredKeys) {
  return requiredKeys.filter((key) => config?.[key] === undefined);
}

export async function readConfigModule(path, requiredKeys) {
  const { default: config } = await import(pathToFileURL(resolve(path)).href);
  const missing = missingKeysOf(config, requiredKeys);
  if (missing.length > 0) throw new Error(`${path} has no default export with ${missing.join(', ')}`);
  return config;
}

export async function readToolInvocation({ usage, requiredKeys }) {
  const [configPath, directory] = process.argv.slice(2);
  if (!configPath || !directory) throw new Error(`Usage: ${usage}`);
  return { config: await readConfigModule(configPath, requiredKeys), directory };
}
