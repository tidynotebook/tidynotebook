/** Measures the start of the web application on a new device and a known one. */
import type { BrowserContext } from 'playwright-core';
import {
  launchChromium,
  openContext,
  watchProblems,
  workspaceAddress,
} from './browser.ts';
import { prepareCorpus } from './corpus.ts';
import { measure, type Installation } from './installation.ts';
import { distribution } from './samples.ts';

const about = `
Usage: pnpm perf:start [--runs <n>]

Measures the start of the web application on a new device and a known one.

A cold start is a new browser context with the session cookie and nothing else:
no HTTP cache, no worker and an empty IndexedDB. A warm start loads the same
address again in that context. Each start reports:

- the first contentful paint;
- when All notes lists every note, which is when a person can read the list;
- the script files that the page loaded before that moment, with their
  compressed and decoded bytes.

  --runs <n>           The starts of each kind, 8 by default.
`;

/** What the probe of one start collects. */
type StartProbe = {
  paintAt: number | null;
  countAt: number | null;
  scripts: { name: string; encoded: number; decoded: number }[];
};

declare global {
  interface Window {
    tidynotebookStartProbe?: StartProbe;
  }
}

/**
 * Watches the page from its first script until All notes lists the whole
 * workspace, `expected` notes.
 *
 * It runs before every script of the page, so it sees the whole load.
 */
function watchStart(expected: number): void {
  const probe: StartProbe = { paintAt: null, countAt: null, scripts: [] };
  window.tidynotebookStartProbe = probe;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      if (entry.name === 'first-contentful-paint')
        probe.paintAt = entry.startTime;
  }).observe({ type: 'paint', buffered: true });
  const observer = new MutationObserver(() => {
    if (window.tidynotebookListedNotes?.() !== expected) return;
    observer.disconnect();
    // A person sees the list once the frame that holds it is drawn, which is
    // the task after the next animation frame.
    requestAnimationFrame(() => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        probe.scripts = performance
          .getEntriesByType('resource')
          .filter(
            (entry): entry is PerformanceResourceTiming =>
              entry instanceof PerformanceResourceTiming &&
              entry.name.endsWith('.js'),
          )
          .map((entry) => ({
            name: new URL(entry.name).pathname,
            encoded: entry.encodedBodySize,
            decoded: entry.decodedBodySize,
          }));
        probe.countAt = performance.now();
      };
      channel.port2.postMessage(null);
    });
  });
  const start = (): void => {
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributeFilter: ['aria-setsize'],
    });
  };
  if (document.documentElement === null)
    document.addEventListener('DOMContentLoaded', start);
  else start();
}

/** What the probe of the page saw. */
function readStart(): StartProbe | null {
  return window.tidynotebookStartProbe ?? null;
}

/** Whether the whole list is on the screen yet. */
function countShown(): boolean {
  const probe = window.tidynotebookStartProbe;
  return probe?.countAt != null && probe.paintAt !== null;
}

/** One start of one kind. */
type StartSample = {
  readonly paintMs: number;
  readonly countMs: number;
  readonly scripts: number;
  readonly encodedBytes: number;
  readonly decodedBytes: number;
  readonly files: StartProbe['scripts'];
};

/** Loads the workspace address in a context and reads the probe. */
async function startOnce(
  context: BrowserContext,
  address: string,
  reload: boolean,
  problems: string[],
): Promise<StartSample> {
  const page = await context.newPage();
  watchProblems(page, problems);
  try {
    await page.goto(address);
    if (reload) await page.goto(address);
    await page.waitForFunction(countShown, undefined, { timeout: 120_000 });
    const probe = await page.evaluate(readStart, undefined);
    if (probe === null || probe.countAt === null || probe.paintAt === null)
      throw new Error('The start was not observed.');
    return {
      paintMs: probe.paintAt,
      countMs: probe.countAt,
      scripts: probe.scripts.length,
      encodedBytes: probe.scripts.reduce(
        (sum, entry) => sum + entry.encoded,
        0,
      ),
      files: probe.scripts,
      decodedBytes: probe.scripts.reduce(
        (sum, entry) => sum + entry.decoded,
        0,
      ),
    };
  } finally {
    await page.close();
  }
}

/** The distributions of a set of starts. */
function summary(samples: readonly StartSample[]) {
  return {
    firstContentfulPaintMs: distribution(samples.map((s) => s.paintMs)),
    noteCountMs: distribution(samples.map((s) => s.countMs)),
    scriptFiles: distribution(samples.map((s) => s.scripts)),
    scriptEncodedBytes: distribution(samples.map((s) => s.encodedBytes)),
    scriptDecodedBytes: distribution(samples.map((s) => s.decodedBytes)),
  };
}

async function run(
  installation: Installation,
  runs: number,
): Promise<Record<string, unknown>> {
  const corpus = await prepareCorpus(installation);
  const address = workspaceAddress(installation);
  const browser = await launchChromium(installation);
  try {
    const cold: StartSample[] = [];
    const warm: StartSample[] = [];
    const problems: string[] = [];
    for (let start = 0; start < runs; start += 1) {
      const context = await openContext(browser, installation);
      try {
        await context.addInitScript(watchStart, corpus.noteCount);
        cold.push(await startOnce(context, address, false, problems));
        warm.push(await startOnce(context, address, true, problems));
      } finally {
        await context.close();
      }
    }
    return {
      notes: corpus.noteCount,
      runs,
      cold: summary(cold),
      warm: summary(warm),
      firstColdScripts: cold[0]?.files ?? [],
      problems,
    };
  } finally {
    await browser.close();
  }
}

await measure({
  about,
  options: { runs: { type: 'string', default: '8' } },
  read: (options) => options.count('runs', 1),
  run,
});
