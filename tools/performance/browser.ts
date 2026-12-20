/**
 * What the browser measurements of this directory share.
 *
 * A browser measurement drives a headless Chromium against the installation
 * of `installation.ts`. Each device is one browser context with the session
 * of the run, so a run with many devices signs in one time.
 */
import { setTimeout as pause } from 'node:timers/promises';
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from 'playwright-core';
import type { Installation } from './installation.ts';

/** The size of a laptop screen, which every screen of the design supports. */
export const laptop = { width: 1280, height: 800 } as const;

/** What the request watch of a device holds, in the clock of its page. */
type RequestWatch = { lastAt: number; count: number };

declare global {
  interface Window {
    tidynotebookRequests?: RequestWatch;
    tidynotebookListedNotes?: () => number;
  }
}

/** Notes the end of every request of the server that a page makes. */
function watchRequests(): void {
  const watch: RequestWatch = { lastAt: 0, count: 0 };
  window.tidynotebookRequests = watch;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      if (
        entry instanceof PerformanceResourceTiming &&
        entry.name.includes('/api/')
      ) {
        watch.lastAt = Math.max(watch.lastAt, entry.responseEnd);
        watch.count += 1;
      }
  }).observe({ type: 'resource' });
}

/**
 * Gives the page a function that counts the notes that All notes lists.
 *
 * The page groups the notes in time bands and renders only the rows near the
 * view, so the number of rows is not the number of notes. Each rendered row
 * states the size of its whole band in `aria-setsize`, and every band renders
 * some rows, so the sizes of the bands add up to the whole list.
 */
function installListedNotes(): void {
  window.tidynotebookListedNotes = () =>
    [...document.querySelectorAll('.ui-section ul')].reduce(
      (sum, band) =>
        sum +
        Number(
          band
            .querySelector('li[aria-setsize]')
            ?.getAttribute('aria-setsize') ?? 0,
        ),
      0,
    );
}

/** Whether All notes lists `count` notes. */
function listsNotes(count: number): boolean {
  return window.tidynotebookListedNotes?.() === count;
}

/** Whether a page made no request of the server for `quietMs`. */
function requestsQuiet(quietMs: number): boolean {
  const watch = window.tidynotebookRequests;
  return (
    watch !== undefined &&
    watch.count > 0 &&
    performance.now() - watch.lastAt > quietMs
  );
}

/**
 * Whether the device holds a feed cursor, which the store writes when the
 * first snapshot of the workspace is active (`activateSnapshot` in
 * `packages/storage-browser/src/local-store/snapshot.ts`).
 */
function holdsCursor(): Promise<boolean> {
  return new Promise((resolve) => {
    const opened = indexedDB.open('notesapp');
    opened.onerror = () => resolve(false);
    opened.onsuccess = () => {
      const database = opened.result;
      if (!database.objectStoreNames.contains('cursors')) {
        database.close();
        resolve(false);
        return;
      }
      const read = database
        .transaction('cursors', 'readonly')
        .objectStore('cursors')
        .count();
      read.onsuccess = () => {
        database.close();
        resolve(read.result > 0);
      };
      read.onerror = () => {
        database.close();
        resolve(false);
      };
    };
  });
}

/**
 * Waits until the first sync of a device ended and it made no request of the
 * server for two seconds.
 *
 * The first sync of a device reads every note, one revision at a time, and
 * a measurement that ran during it would measure that sync. The cursor shows
 * that the snapshot is active, and the quiet time covers the reads that
 * follow it. The notice stream is a socket and the poll waits longer than
 * this, so a device that holds the workspace goes quiet.
 */
export async function awaitQuiet(device: Device): Promise<void> {
  const deadline = Date.now() + 600_000;
  while (!(await device.page.evaluate(holdsCursor, undefined))) {
    if (Date.now() > deadline)
      throw new Error('The first sync of the device did not end.');
    await pause(250);
  }
  await device.page.waitForFunction(requestsQuiet, 2000, { timeout: 600_000 });
}

/**
 * Launches the headless Chromium.
 *
 * Playwright sends the headers of a context to every host. With headers of a
 * gateway, the browser therefore resolves the measured host only.
 */
export function launchChromium(installation: Installation): Promise<Browser> {
  const { hostname } = new URL(installation.origin);
  return chromium.launch(
    Object.keys(installation.gateway).length === 0
      ? {}
      : {
          args: [`--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE ${hostname}`],
        },
  );
}

/** Opens one browser context that holds the session and nothing else. */
export async function openContext(
  browser: Browser,
  installation: Installation,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: laptop,
    colorScheme: 'light',
    extraHTTPHeaders: installation.gateway,
  });
  await context.addCookies(
    installation.headers.cookie.split('; ').map((pair) => {
      const at = pair.indexOf('=');
      return {
        name: pair.slice(0, at),
        value: pair.slice(at + 1),
        url: installation.origin,
      };
    }),
  );
  await context.addInitScript(watchRequests);
  await context.addInitScript(installListedNotes);
  return context;
}

/** One signed in device and the problems that it met. */
export type Device = {
  readonly context: BrowserContext;
  readonly page: Page;
  /** The address of the workspace of the corpus. */
  readonly address: string;
  readonly problems: string[];
};

/** The address of the workspace of the corpus. */
export function workspaceAddress(installation: Installation): string {
  return new URL(`/w/${installation.workspaceId}`, installation.origin).href;
}

/** Notes what goes wrong on a page, without the address of the installation. */
export function watchProblems(page: Page, problems: string[]): void {
  page.on('pageerror', (error) => {
    problems.push(`page error: ${error.message}`);
  });
  page.on('requestfailed', (request) => {
    const reason = request.failure()?.errorText ?? '';
    // A navigation ends the open requests of the page that it leaves.
    if (reason !== 'net::ERR_ABORTED')
      problems.push(
        `failed request: ${new URL(request.url()).pathname} ${reason}`,
      );
  });
  page.on('response', (response) => {
    if (response.status() >= 400)
      problems.push(
        `status ${String(response.status())}: ${new URL(response.url()).pathname}`,
      );
  });
}

/**
 * Opens one device in the workspace of the corpus, as a new computer that has
 * just signed in. The answer resolves before the first sync ends.
 */
export async function openDevice(
  browser: Browser,
  installation: Installation,
): Promise<Device> {
  const context = await openContext(browser, installation);
  const page = await context.newPage();
  const problems: string[] = [];
  watchProblems(page, problems);
  const address = workspaceAddress(installation);
  await page.goto(address);
  return { context, page, address, problems };
}

/** Opens one note on a device and waits for its editor. */
export async function openEditor(
  device: Device,
  fileId: string,
): Promise<void> {
  await device.page.goto(`${device.address}/notes/${fileId}`);
  await device.page.locator('.cm-content').waitFor({ timeout: 60_000 });
}

/** Puts the caret at the end of the text of the open note. */
export async function caretToEnd(device: Device): Promise<void> {
  // A click on the text could land on a link, which opens it, so the caret
  // goes in through focus and the end key.
  await device.page.evaluate(() => {
    const content = document.querySelector('.cm-content');
    if (!(content instanceof HTMLElement))
      throw new Error('The note shows no editor.');
    content.focus();
  });
  await device.page.keyboard.press('Control+End');
}

/** Waits until All notes lists the expected number of notes. */
export async function waitForListedNoteCount(
  page: Page,
  count: number,
  timeout: number,
): Promise<void> {
  await page.waitForFunction(listsNotes, count, { timeout });
}

/**
 * Waits until the open device lists every note and its first sync ended.
 *
 * All notes lists the notes that the device knows, and the first sync reads
 * every note, so the device holds the corpus once the list has the size of
 * the corpus and the device went quiet. The answer is how
 * long the first sync took, from the call.
 */
export async function awaitNoteCount(
  device: Device,
  count: number,
): Promise<number> {
  const started = performance.now();
  await device.page.goto(device.address);
  await waitForListedNoteCount(device.page, count, 120_000);
  await awaitQuiet(device);
  return Math.round(performance.now() - started);
}
