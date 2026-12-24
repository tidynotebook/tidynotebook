/**
 * Installed application worker of Tidy Notebook.
 *
 * This worker precaches the application shell, the editor, fonts, math, and
 * diagram modules so an installed application launches offline after its
 * first provisioning. It caches no API response. Only same-origin GET
 * responses for static application assets and
 * the shell document are stored. Everything else travels on the network and
 * is never written to a cache.
 *
 * Pinned workspace content lives in two places. Markdown bodies stay in
 * IndexedDB, owned by the local store, and the main thread copies them
 * there through the generated client. This worker keeps an explicit pinned
 * cache only for bytes the main thread names through a message, such as an
 * image chosen with Make available offline or a historic document chosen
 * with a history pin action. Pinning never pulls a private API response on its
 * own.
 *
 * There is no Background Sync dependency. Sync runs in the foreground tab;
 * this worker only serves cached assets and pinned bytes.
 *
 * Old precaches stay installed while old clients remain active. The worker
 * waits to activate until the application asks for the update after local
 * persistence succeeds, so a reload never strands a running tab.
 *
 * This worker stays out of a load that started without it. It takes no client
 * of its own, so the document that installs it stays on the network for its
 * whole load and the worker controls the next navigation instead. Its precache
 * takes at most half of the connections that a browser opens to one host, so
 * the page keeps a share of them for its own modules.
 */
import {
  showPushMessage,
  openNotification,
  type NotificationClients,
  type PushScope,
} from './push-message.ts';
import { createReminderDisplays } from './reminder-displays.ts';
import {
  accountCacheName,
  sharedCacheName,
  sharedItemMember,
  sharePath,
} from './app-entries.ts';
import {
  accountOfDevice,
  arrivalFailure,
  keepSharedItem,
  sharedItemOfForm,
} from './shared-items.ts';
import {
  isCacheableAsset,
  isShare,
  notificationAddress,
  opensShell,
  preloadedResponse,
  servedByWorker,
} from './routing.ts';
import { servePage } from './navigation.ts';
import { holdsEarlierPage, keepBuild, pagePath } from './page-store.ts';

/**
 * What this worker uses of its own registration.
 *
 * `navigationPreload` is absent in a browser that does not support it, so the
 * property is optional and every caller checks it.
 */
type WorkerRegistration = PushScope['registration'] & {
  readonly navigationPreload?: {
    enable(): Promise<void>;
  };
};

type WorkerScope = {
  readonly location: { readonly origin: string };
  readonly indexedDB: IDBFactory;
  readonly caches: CacheStorage;
  readonly crypto: Crypto;
  readonly clients: NotificationClients;
  readonly navigator: PushScope['navigator'];
  addEventListener(
    type: 'push',
    listener: (event: ExtendableEvent & { data?: { json(): unknown } }) => void,
  ): void;
  addEventListener(
    type: 'notificationclick',
    listener: (event: ExtendableEvent & { notification: Notification }) => void,
  ): void;
  readonly registration: WorkerRegistration;
  readonly skipWaiting: () => Promise<void>;
  addEventListener(
    type: 'install',
    listener: (event: ExtendableEvent) => void,
  ): void;
  addEventListener(
    type: 'activate',
    listener: (event: ExtendableEvent) => void,
  ): void;
  addEventListener(type: 'fetch', listener: (event: FetchEvent) => void): void;
  addEventListener(
    type: 'message',
    listener: (event: ExtendableMessageEvent) => void,
  ): void;
};

type ExtendableEvent = {
  waitUntil(task: Promise<unknown>): void;
};

type FetchEvent = ExtendableEvent & {
  readonly request: Request;
  /**
   * The answer that navigation preload already started, when it is enabled.
   *
   * It settles with a `Response` for a navigation, with `undefined` for every
   * other request, and it rejects when that request fails.
   */
  readonly preloadResponse?: Promise<unknown>;
  respondWith(response: Promise<Response>): void;
};

type ExtendableMessageEvent = ExtendableEvent & {
  readonly data: unknown;
};

declare const self: WorkerScope;
const displayReminder = createReminderDisplays(self.indexedDB);

/**
 * The addresses of this build, written by the build step.
 *
 * `apps/web/src/pwa/precache.ts` derives the list from the emitted files and
 * writes both constants into this script. The build fails when either one
 * stays unwritten, so a worker that reaches a browser always holds them.
 */
declare const __TIDYNOTEBOOK_PRECACHE__: readonly string[];
const precacheUrls = __TIDYNOTEBOOK_PRECACHE__;

/**
 * The name of the asset cache of this build.
 *
 * The name carries a digest of the precached bytes, so a build with different
 * bytes fills a cache of its own and `activate` below deletes the older one.
 * An entry whose address never changes, such as `/index.html`, therefore
 * follows the deployment instead of staying until the browser evicts it.
 */
declare const __TIDYNOTEBOOK_APP_CACHE__: string;

/** Application asset cache of this build. */
const appCacheName = __TIDYNOTEBOOK_APP_CACHE__;

/** Explicitly pinned bytes named by the main thread. */
const pinnedCacheName = 'notesapp-pinned-v1';

/** Messages the main thread may send to this worker. */
type WorkerMessage =
  | { readonly type: 'NOTESAPP_SKIP_WAITING' }
  | { readonly type: 'NOTESAPP_PIN'; readonly url: string }
  | { readonly type: 'NOTESAPP_UNPIN'; readonly url: string };

/** Reads an unknown message without asserting its shape. */
function readMessage(value: unknown): WorkerMessage | null {
  if (value === null || typeof value !== 'object') return null;
  const record = Object.fromEntries(Object.entries(value));
  if (record['type'] === 'NOTESAPP_SKIP_WAITING')
    return { type: 'NOTESAPP_SKIP_WAITING' };
  if (record['type'] === 'NOTESAPP_PIN' && typeof record['url'] === 'string')
    return { type: 'NOTESAPP_PIN', url: record['url'] };
  if (record['type'] === 'NOTESAPP_UNPIN' && typeof record['url'] === 'string')
    return { type: 'NOTESAPP_UNPIN', url: record['url'] };
  return null;
}

/**
 * How many precache entries this worker fetches at one time.
 *
 * A browser opens six connections to one host over HTTP/1.1. The manifest
 * holds about a hundred entries, so a worker that asks for all of them at once
 * takes every connection and the page waits behind the worker for its own
 * modules. The worker therefore takes at most half of them and leaves the
 * other half to the page. The install then takes longer and costs nothing,
 * because the six connections carry the same bytes in the same time whatever
 * the depth of the queue behind them.
 */
const precacheConcurrency = 3;

/**
 * Stores every injected precache entry in the versioned asset cache, and
 * answers whether the device holds all of them now.
 */
async function precacheShell(): Promise<boolean> {
  let cache: Cache;
  try {
    cache = await self.caches.open(appCacheName);
  } catch {
    // Storage can be refused or full. The worker still serves the network,
    // so a missing precache must not fail the install.
    return false;
  }
  try {
    return await keepBuild(precacheUrls, precacheConcurrency, {
      keep: async (url) => {
        try {
          if ((await cache.match(url)) !== undefined) return true;
          const response = await fetch(url);
          if (response.ok) await cache.put(url, response);
          return response.ok;
        } catch {
          // One asset that does not load must not stop the whole precache.
          return false;
        }
      },
      readPage: async () => {
        const page = await fetch(pagePath);
        return page.ok ? page : null;
      },
      keepPage: (page) => cache.put(pagePath, page),
    });
  } catch {
    // The next page that opens from the network tries again.
    return false;
  }
}

/**
 * Serves one request for a static asset from the application cache.
 *
 * The cache is an optimisation. A refused or full storage, or a failed
 * write, falls back to the network, because an asset request must never fail
 * only because the cache could not be read.
 */
async function serveAsset(request: Request): Promise<Response> {
  let cache: Cache | null = null;
  try {
    cache = await self.caches.open(appCacheName);
    const hit = await cache.match(request);
    if (hit !== undefined) return hit;
  } catch {
    cache = null;
  }
  const network = await fetch(request);
  if (cache !== null && network.ok) {
    try {
      await cache.put(request, network.clone());
    } catch {
      // A failed write leaves the answer unchanged.
    }
  }
  return network;
}

/**
 * Asks the browser to start a navigation request while it starts the worker.
 *
 * A controlled navigation waits for the worker, because the worker decides the
 * answer, so the request to the server began only once the worker was running.
 * With preload the browser starts both at the same time and the navigate
 * branch of `handleFetch` takes the answer that is already on its way.
 *
 * The worker stays out of the first load, so this affects the second visit and
 * every visit after it.
 */
async function enableNavigationPreload(): Promise<void> {
  const preload = self.registration.navigationPreload;
  if (preload === undefined) return;
  try {
    await preload.enable();
  } catch {
    // A browser may refuse the feature. The worker then asks for the document
    // itself, which is what every navigation did before.
  }
}

/**
 * Every address the main thread pinned, as this worker knows them now.
 *
 * The fetch listener has to decide without waiting whether this worker can
 * answer a request at all, and only an address in this set has stored bytes.
 * The set follows the pinned cache: it is read once when the worker starts
 * and it follows every pin and unpin message after that.
 */
const pinnedUrls = new Set<string>();

/** Reads the pinned addresses that an earlier run of this worker stored. */
async function readPinnedUrls(): Promise<void> {
  try {
    const pinned = await self.caches.open(pinnedCacheName);
    for (const request of await pinned.keys()) pinnedUrls.add(request.url);
  } catch {
    // Storage can be refused. The worker then pins nothing and serves the
    // network, which is what a miss does as well.
  }
}

/**
 * Serves one request from the pinned cache, or `undefined` when it misses.
 *
 * A pin is explicit bytes the main thread named. A cache that cannot be read
 * answers a miss, so the request travels to the network instead of failing.
 */
async function servePinned(request: Request): Promise<Response | undefined> {
  try {
    const pinned = await self.caches.open(pinnedCacheName);
    return await pinned.match(request);
  } catch {
    return undefined;
  }
}

/** The page shell of this build, or `undefined` when the device holds none. */
async function cachedShell(): Promise<Response | undefined> {
  try {
    const cache = await self.caches.open(appCacheName);
    return await cache.match(pagePath);
  } catch {
    return undefined;
  }
}

/**
 * Installs this build. An update with a missing file fails, so the worker of
 * the earlier build and its page stay. The browser tries the update again
 * later, and the files that arrived are already here.
 */
async function installBuild(): Promise<void> {
  if (await precacheShell()) return;
  const keepsEarlier = await holdsEarlierPage(self.caches, appCacheName).catch(
    () => false,
  );
  if (keepsEarlier) throw new Error('A file of the new version did not load.');
}

/** Reads what the install of this build missed. */
async function completeShell(): Promise<void> {
  if ((await cachedShell()) === undefined) await precacheShell();
}

/** The document of a navigation, from the network. */
async function fetchDocument(event: FetchEvent): Promise<Response> {
  // The browser started this request while it started the worker, so the
  // answer is often already on its way. A browser with no preload, and a
  // preload that the registration refused, both answer nothing here and
  // the worker asks for the document itself.
  return (
    preloadedResponse(await event.preloadResponse) ??
    (await fetch(event.request))
  );
}

/**
 * Serves a navigation from the network, and from the cached shell when the
 * network fails. An address of the application also takes the shell when the
 * server fails or does not answer in time.
 */
async function serveNavigation(event: FetchEvent): Promise<Response> {
  const network = fetchDocument(event);
  // The browser reports a preload that nobody waits for as an error.
  event.waitUntil(network.catch(() => undefined));
  try {
    if (!opensShell(event.request, self.location.origin)) return await network;
    return await servePage(network, {
      cachedPage: cachedShell,
      // A file that did not load at the install keeps the page off the device.
      opened: () => event.waitUntil(completeShell()),
    });
  } catch {
    // A network error and not a thrown error. The page then reports a lost
    // connection, the way it does for a request this worker never saw.
    return (await cachedShell()) ?? Response.error();
  }
}

/**
 * Keeps what another app shared on this device and opens the page that saves
 * it. The redirect turns the form into a normal navigation, so a reload of the
 * page sends no form again.
 */
async function receiveShare(request: Request): Promise<Response> {
  let address = sharePath;
  try {
    const item = sharedItemOfForm(await request.formData());
    if (item !== null) {
      const id = await keepSharedItem(
        self.caches,
        item,
        await accountOfDevice(self.caches),
        Date.now(),
        self.crypto.randomUUID(),
      );
      address = `${sharePath}?${sharedItemMember}=${id}`;
    }
  } catch (error) {
    address = `${sharePath}?failed=${arrivalFailure(error)}`;
  }
  return Response.redirect(address, 303);
}

/** Serves one fetch without ever storing a private response. */
async function handleFetch(event: FetchEvent): Promise<Response> {
  const request = event.request;
  if (isShare(request, self.location.origin)) return receiveShare(request);
  if (request.mode === 'navigate') return serveNavigation(event);
  if (isCacheableAsset(request, self.location.origin)) {
    try {
      return await serveAsset(request);
    } catch {
      return Response.error();
    }
  }
  const pinnedHit = await servePinned(request);
  if (pinnedHit !== undefined) return pinnedHit;
  try {
    return await fetch(request);
  } catch {
    return Response.error();
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(installBuild());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async (): Promise<void> => {
      try {
        const names = await self.caches.keys();
        await Promise.all(
          names.map(async (name) => {
            if (
              name !== appCacheName &&
              name !== pinnedCacheName &&
              name !== sharedCacheName &&
              name !== accountCacheName
            )
              await self.caches.delete(name);
          }),
        );
      } catch {
        // Cleanup is best effort. The worker still serves the next
        // navigation.
      }
      await enableNavigationPreload();
      await readPinnedUrls();
      // This worker claims no client. A document that loaded without it is
      // already reading every module it needs straight from the network, so
      // taking that document part way through its load adds one failure path
      // and gives it nothing: a cache that misses ends the module in a worker
      // error rather than the plain answer the page was about to receive. The
      // next navigation is controlled from its first byte, which is where an
      // offline launch starts anyway.
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  if (!servedByWorker(event.request, self.location.origin, pinnedUrls)) return;
  event.respondWith(handleFetch(event));
});

self.addEventListener('message', (event) => {
  const message = readMessage(event.data);
  if (message === null) return;
  if (message.type === 'NOTESAPP_SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
    return;
  }
  if (message.type === 'NOTESAPP_PIN') {
    event.waitUntil(
      (async (): Promise<void> => {
        const pinned = await self.caches.open(pinnedCacheName);
        const response = await fetch(message.url);
        if (!response.ok) return;
        await pinned.put(message.url, response.clone());
        pinnedUrls.add(new URL(message.url, self.location.origin).href);
      })(),
    );
    return;
  }
  event.waitUntil(
    (async (): Promise<void> => {
      const pinned = await self.caches.open(pinnedCacheName);
      await pinned.delete(message.url);
      pinnedUrls.delete(new URL(message.url, self.location.origin).href);
    })(),
  );
});

self.addEventListener('push', (event) => {
  let payload: unknown;
  try {
    payload = event.data?.json();
  } catch {
    payload = null;
  }
  event.waitUntil(
    showPushMessage(
      payload,
      self,
      {
        icon:
          precacheUrls.find((path) => /\/icon-192[-.]/.test(path)) ??
          '/icon-192.png',
        badge:
          precacheUrls.find((path) => /\/badge-96[-.]/.test(path)) ??
          '/badge-96.png',
      },
      displayReminder,
    ),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = notificationAddress(
    event.notification.data,
    self.location.origin,
  );
  if (url) event.waitUntil(openNotification(url.href, self.clients));
});
