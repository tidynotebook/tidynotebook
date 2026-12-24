import { forEachBounded } from './routing.ts';

/** The served name of the page of the application. */
export const pagePath = '/index.html';

/** The start of the cache name of every build. */
export const appCachePrefix = 'notesapp-app-';

/** What the store of one build needs from the worker. */
export type PageStorePorts = {
  /** Keeps one file, and answers whether the device holds it now. */
  readonly keep: (url: string) => Promise<boolean>;
  /** The page that the server sends now, or `null` when it did not load. */
  readonly readPage: () => Promise<Response | null>;
  readonly keepPage: (page: Response) => Promise<void>;
};

/** The files that a page loads first. */
function filesOfPage(html: string): readonly string[] {
  return [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].flatMap(
    ([, url]) => (url === undefined ? [] : [url]),
  );
}

/**
 * Keeps the files of one build, and the page last.
 *
 * A page opens from the device only while the device holds each file of it. A
 * later release removes the files of this one from the server, so a page with
 * a missing file would open and stay empty. The page of a newer build names
 * other files, and the device does not keep it for this build. The page of a
 * proxy or of a sign-in portal names none of them. Answers whether the device
 * holds the whole build now.
 */
export async function keepBuild(
  urls: readonly string[],
  limit: number,
  { keep, readPage, keepPage }: PageStorePorts,
): Promise<boolean> {
  const files = new Set(urls);
  files.delete(pagePath);
  let isComplete = true;
  await forEachBounded([...files], limit, async (url) => {
    if (!(await keep(url))) isComplete = false;
  });
  if (!isComplete) return false;
  const page = await readPage();
  if (page === null) return false;
  const named = filesOfPage(await page.clone().text());
  if (named.length === 0 || !named.every((url) => files.has(url))) return false;
  await keepPage(page);
  return true;
}

/**
 * Whether the device can open the page of an earlier build. The caches of that
 * build leave when a new worker starts, so a new worker with a missing file
 * would take the offline start away.
 */
export async function holdsEarlierPage(
  caches: {
    readonly keys: () => Promise<readonly string[]>;
    readonly open: (name: string) => Promise<Pick<Cache, 'match'>>;
  },
  currentName: string,
): Promise<boolean> {
  for (const name of await caches.keys()) {
    if (name === currentName || !name.startsWith(appCachePrefix)) continue;
    const cache = await caches.open(name);
    if ((await cache.match(pagePath)) !== undefined) return true;
  }
  return false;
}
