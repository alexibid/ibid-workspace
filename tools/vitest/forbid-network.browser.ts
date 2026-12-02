import { afterEach } from 'vitest';

const IN_MEMORY = /^(data|blob):/;
const VITE_INTERNAL_PATH = /^\/(@vite\/|@fs\/|@id\/|src\/|node_modules\/|assets\/|icons\/|__vitest)/;

const reachedNetwork: string[] = [];

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

function isAllowedUrl(rawUrl: string): boolean {
  if (IN_MEMORY.test(rawUrl)) return true;
  if (typeof globalThis.location === 'undefined') return false;
  try {
    const parsed = new URL(rawUrl, globalThis.location.origin);
    return parsed.origin === globalThis.location.origin && VITE_INTERNAL_PATH.test(parsed.pathname);
  } catch {
    return false;
  }
}

function refuse(url: string): Error {
  reachedNetwork.push(url);
  return new TypeError(`Blocked unit test request to ${url}`);
}

const realFetch = globalThis.fetch;

globalThis.fetch = (input, init) => {
  const url = urlOf(input);
  if (isAllowedUrl(url)) return realFetch(input, init);
  return Promise.reject(refuse(url));
};

if (typeof XMLHttpRequest !== 'undefined') {
  const realOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function allowedOpen(
    method: string,
    url: string | URL,
    async: boolean = true,
    username?: string | null,
    password?: string | null
  ): void {
    const target = String(url);
    if (!isAllowedUrl(target)) {
      throw refuse(target);
    }
    realOpen.call(this, method, url, async, username ?? null, password ?? null);
  };
}

afterEach(() => {
  if (reachedNetwork.length === 0) return;
  const urls = reachedNetwork.splice(0).join(', ');
  throw new Error(
    `A unit test reached the network (${urls}). Unit tests only run on mocked data: ` +
      'stub the service or mock fetch with vi.spyOn(globalThis, "fetch").'
  );
});
