/**
 * The decisions of the installed worker of Tidy Notebook.
 *
 * Every function here reads its inputs and returns an answer. None of them
 * opens a cache, calls the network, or touches a worker scope, so each rule of
 * `service-worker.ts` can be proved on its own. The worker holds the effects
 * and this module holds the choices.
 */
import { isLegalPath } from '../lib/legal-path.ts';
import { isReaderPath } from '../lib/reader-path.ts';
import { sharePath } from './app-entries.ts';
import { isAssetPath, kindOf } from './asset-kinds.ts';
import { isRootIcon } from './icons.ts';

/** What a routing decision reads from one request. */
export type RoutedRequest = {
  readonly method: string;
  readonly mode: string;
  readonly url: string;
};

/** Whether a request is a same-origin static asset this worker may keep. */
export function isCacheableAsset(
  request: RoutedRequest,
  origin: string,
): boolean {
  if (request.method !== 'GET') return false;
  const url = new URL(request.url);
  if (url.origin !== origin) return false;
  return !isRootIcon(url.pathname) && isAssetPath(url.pathname);
}

/**
 * Whether an answer can hold the file of an address.
 *
 * A proxy or a sign-in portal can answer with a page of its own and the status
 * 200. A stored file has no expiry, so such a page in place of a script would
 * keep the application closed also after the network is good again.
 */
export function holdsFile(path: string, answer: Response): boolean {
  if (!answer.ok) return false;
  const type = answer.headers.get('content-type') ?? '';
  return kindOf(path) === 'html' || !/^\s*text\/html\b/i.test(type);
}

/** Whether a request is a share of another app, which stays on the device. */
export function isShare(request: RoutedRequest, origin: string): boolean {
  if (request.method !== 'POST' || request.mode !== 'navigate') return false;
  const url = new URL(request.url);
  return url.origin === origin && url.pathname === sharePath;
}

/**
 * Whether this worker has an answer of its own for a request.
 *
 * A worker that takes over a request it cannot answer adds one failure path
 * and nothing else: the request then travels through the worker, and a worker
 * that stops, or a network that fails, ends it with a worker error instead of
 * the plain network error the page knows. So the worker stands aside unless
 * it holds the page shell, a static asset, or pinned bytes for the address.
 *
 * A navigation is served, because the worker holds the page shell for it: the
 * navigate branch of `handleFetch` answers a failed network with the stored
 * shell, which is how an offline launch reaches a screen at all.
 *
 * A published address is the one navigation that this worker refuses. The
 * shell is this application and the reader page is not, so a device that holds
 * the application and has no connection answered a published address with the
 * application and its not found screen. The reader has no connection either in
 * that case, so nothing would work; the message was still the wrong one. The
 * worker stands aside and the browser reports the lost connection itself.
 * The page of a legal document is a server document for the same reason, so the
 * worker stands aside for it too.
 *
 * A page can be of another build than the worker that takes it at the end of
 * the first install. The worker stands aside for a part that its own build
 * does not hold, so that page gets the part the way it did without a worker.
 */
export function servedByWorker(
  request: RoutedRequest,
  origin: string,
  pinnedUrls: ReadonlySet<string>,
  buildFiles: ReadonlySet<string>,
): boolean {
  const url = new URL(request.url);
  if (url.origin !== origin) return false;
  if (
    isReaderPath(url.pathname) ||
    isLegalPath(url.pathname) ||
    isRootIcon(url.pathname)
  )
    return false;
  if (request.mode === 'navigate') return true;
  if (request.method !== 'GET') return false;
  if (isCacheableAsset(request, origin))
    return !url.pathname.startsWith('/assets/') || buildFiles.has(url.pathname);
  return pinnedUrls.has(url.href);
}

/**
 * Whether the server always answers a navigation with the page shell.
 *
 * Only then can the cached shell take the place of a slow answer or of a
 * failure. Any other address can do work on the server or name a file, for
 * example the return from Google sign-in, so its own answer must arrive.
 */
export function opensShell(request: RoutedRequest, origin: string): boolean {
  if (request.method !== 'GET' || request.mode !== 'navigate') return false;
  const url = new URL(request.url);
  return (
    url.origin === origin &&
    (url.pathname === '/' || url.pathname.startsWith('/w/'))
  );
}

/**
 * Whether the server, or a proxy before it, could not answer. A network that
 * asks for a sign-in of its own answers 511, and its page must open.
 */
export function isServerFailure(status: number): boolean {
  return status >= 500 && status !== 511;
}

/**
 * Whether a browser opens its own error page when navigation preload fails.
 *
 * Firefox does this also when the worker answers with the page of the device,
 * so the application does not open while the server is down. The name of the
 * browser decides, because the fault shows only in a navigation that fails and
 * a worker cannot make one. Firefox on iOS has another engine and another name.
 */
export function dropsPageOfFailedPreload(userAgent: string): boolean {
  return /\bFirefox\//.test(userAgent);
}

/**
 * The answer that navigation preload already started, or `null`.
 *
 * A controlled navigation waits for the worker to start before its request
 * reaches the server, because the worker decides the answer. Navigation
 * preload removes that wait: the browser starts the request for the document
 * while it starts the worker, and hands the answer to the fetch event.
 *
 * The value arrives as `undefined` in a browser that does not support the
 * feature, and in a worker that has not enabled it, so this guard states what
 * a usable answer is and never claims a type. A miss means the worker asks for
 * the document itself, which is what every navigation did before.
 */
export function preloadedResponse(value: unknown): Response | null {
  return value instanceof Response ? value : null;
}

/**
 * Runs one task for each item, with no more than `limit` running at a time.
 *
 * The precache of this worker holds about a hundred entries and a browser
 * opens six connections to one host, so a precache that asks for everything at
 * once takes every connection and the page waits behind the worker for its own
 * modules. Each reader below takes the next item, so the whole list is visited
 * exactly once and the depth of the queue stays bounded.
 */
export async function forEachBounded<Item>(
  items: readonly Item[],
  limit: number,
  run: (item: Item) => Promise<void>,
): Promise<void> {
  // One shared position, read and raised with no await between the two steps,
  // so each item is taken by exactly one reader.
  let next = 0;
  const reader = async (): Promise<void> => {
    for (;;) {
      const item = items[next];
      next += 1;
      if (item === undefined) return;
      await run(item);
    }
  };
  const readers = Math.max(0, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: readers }, () => reader()));
}

export function notificationAddress(
  value: unknown,
  origin: string,
): URL | null {
  if (typeof value !== 'string') return null;
  const url = URL.parse(value, origin);
  if (
    !url ||
    url.origin !== origin ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    return null;
  if (url.pathname === '/') return url;
  if (
    !/^\/w\/[0-9a-f-]{36}\/tasks\/(?:inbox|today|upcoming)\/[0-9a-f-]{36}$/.test(
      url.pathname,
    )
  )
    return null;
  url.searchParams.set('notification', '1');
  return url;
}
