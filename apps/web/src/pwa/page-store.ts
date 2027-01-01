import { forEachBounded, holdsFile } from './routing.ts';

/** The served name of the page of the application. */
export const pagePath = '/index.html';

/** The start of the cache name of every build. */
export const appCachePrefix = 'notesapp-app-';

/**
 * Names the builds that did not install. The start of a new worker deletes
 * this cache with the caches of the earlier builds.
 */
const failedUpdatesName = 'notesapp-failed-updates';

/** How many builds can fail before the next one installs with a missing file. */
const failedUpdatesLimit = 3;

type BuildCache = {
  readonly keys: () => Promise<readonly Request[]>;
  readonly match: (url: string) => Promise<Response | undefined>;
  readonly put: (url: string, response: Response) => Promise<void>;
};

/** What the store of one build needs from the worker. */
export type BuildPorts = {
  readonly caches: {
    readonly keys: () => Promise<readonly string[]>;
    readonly open: (name: string) => Promise<BuildCache>;
    readonly delete: (name: string) => Promise<boolean>;
  };
  /** The name of the cache of this build. */
  readonly name: string;
  readonly urls: readonly string[];
  /** How many files load at one time. */
  readonly limit: number;
  readonly load: (url: string) => Promise<Response>;
};

/** `full` means that the device has no space for the file. */
type Kept = 'kept' | 'missing' | 'full';

/** The files that a page loads first. */
function filesOfPage(html: string): readonly string[] {
  return [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].flatMap(
    ([, url]) => (url === undefined ? [] : [url]),
  );
}

async function keepFile(
  cache: BuildCache,
  url: string,
  load: BuildPorts['load'],
): Promise<Kept> {
  try {
    if ((await cache.match(url)) !== undefined) return 'kept';
    const response = await load(url);
    if (!holdsFile(url, response)) {
      // An answer that nobody reads can keep its connection, and then the
      // files after it never load.
      await response.body?.cancel();
      return 'missing';
    }
    await cache.put(url, response);
    return 'kept';
  } catch (error) {
    return error instanceof DOMException && error.name === 'QuotaExceededError'
      ? 'full'
      : 'missing';
  }
}

/** Keeps the page of the server when it is the page of this build. */
async function keepPage(
  cache: BuildCache,
  files: ReadonlySet<string>,
  load: BuildPorts['load'],
): Promise<Kept> {
  const page = await load(pagePath);
  if (!page.ok) return 'missing';
  const named = filesOfPage(await page.clone().text());
  if (named.length === 0 || !named.every((url) => files.has(url)))
    return 'missing';
  return keepFile(cache, pagePath, () => Promise.resolve(page));
}

/**
 * Keeps the files of one build, and the page last.
 *
 * A page opens from the device only while the device holds each file of it. A
 * later release removes the files of this one from the server, so a page with
 * a missing file would open and stay empty. The page of a newer build names
 * other files, and the device does not keep it for this build. The page of a
 * proxy or of a sign-in portal names none of them.
 *
 * Without space for the whole build, no file of it stays: a part of a build
 * opens nothing and takes the space that new text needs.
 */
export async function keepBuild({
  caches,
  name,
  urls,
  limit,
  load,
}: BuildPorts): Promise<Kept> {
  try {
    const cache = await caches.open(name);
    const files = new Set(urls);
    files.delete(pagePath);
    const results = new Set<Kept>();
    await forEachBounded([...files], limit, async (url) => {
      if (!results.has('full')) results.add(await keepFile(cache, url, load));
    });
    if (!results.has('full') && !results.has('missing'))
      results.add(await keepPage(cache, files, load));
    if (!results.has('full'))
      return results.has('missing') ? 'missing' : 'kept';
    await caches.delete(name);
    return 'full';
  } catch {
    // Storage can be refused. The worker still serves the network.
    return 'missing';
  }
}

/** The caches of the other builds, by whether they can open their page. */
async function otherBuilds({ caches, name }: BuildPorts): Promise<{
  readonly whole: readonly string[];
  readonly partial: readonly string[];
}> {
  const whole: string[] = [];
  const partial: string[] = [];
  for (const other of await caches.keys()) {
    if (other === name || !other.startsWith(appCachePrefix)) continue;
    const cache = await caches.open(other);
    const page = await cache.match(pagePath);
    (page === undefined ? partial : whole).push(other);
  }
  return { whole, partial };
}

/**
 * Whether this is the first build of the device, with all its files.
 *
 * Only then does the worker take the pages that are already open. A part of a
 * build that an interrupted install left is no earlier build. The answer is
 * valid until the caches of the other builds leave.
 */
export async function isFirstWholeBuild(ports: BuildPorts): Promise<boolean> {
  try {
    const cache = await ports.caches.open(ports.name);
    if ((await cache.match(pagePath)) === undefined) return false;
    return (await otherBuilds(ports)).whole.length === 0;
  } catch {
    return false;
  }
}

/** Notes that this build failed, and answers whether it must install now. */
async function failedTooOften({ caches, name }: BuildPorts): Promise<boolean> {
  const failed = await caches.open(failedUpdatesName);
  const address = `/${name}`;
  const known = await failed.match(address);
  if (known === undefined && (await failed.keys()).length >= failedUpdatesLimit)
    return true;
  if (known === undefined) await failed.put(address, new Response());
  return false;
}

/**
 * Whether the worker of this build must not install.
 *
 * The caches of the earlier build leave when a new worker starts, so a new
 * worker with a missing file would take the offline start away. The earlier
 * worker and its page then stay, the parts of builds leave, and the browser
 * tries the update again later. A file that never loads must not hold a device
 * at an old version for good: the page of a later version can change the local
 * database, and the old page cannot open it then. So the build after some
 * failed ones installs as it is.
 */
export async function refusesUpdate(ports: BuildPorts): Promise<boolean> {
  if ((await keepBuild(ports)) !== 'missing') return false;
  try {
    const { whole, partial } = await otherBuilds(ports);
    if (whole.length === 0 || (await failedTooOften(ports))) return false;
    for (const name of [...partial, ports.name])
      await ports.caches.delete(name);
    return true;
  } catch {
    return false;
  }
}
