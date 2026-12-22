/**
 * Measures the command palette: the time to open it, the time from a key to
 * the next frame, and the time from the last key of a query to its results.
 */
import process from 'node:process';
import { setTimeout as pause } from 'node:timers/promises';
import {
  awaitNoteCount,
  caretToEnd,
  launchChromium,
  openDevice,
  openEditor,
  type Device,
} from './browser.ts';
import { prepareCorpus, type CorpusNote } from './corpus.ts';
import { measure, type Installation } from './installation.ts';
import {
  corpusPath,
  corpusPlan,
  distribution,
  markdownOfSize,
  type PlannedNote,
} from './samples.ts';

const about = `
Usage: pnpm perf:palette [--rounds <n>] [--extra <n>] [--bytes]

Measures the command palette. One device waits until it holds every note. Then,
for each CPU rate:

- open is the time from the keydown of Control+P to the first frame that shows
  the field with the focus and at least one option. The first open of the page
  is reported apart, because it loads the code of the palette;
- key is the time from the keydown of each key of a query to the frame that
  shows it. Keys are typed 80 ms apart;
- first content is the time from the keydown of the last key of a query to the
  first frame that shows a content match of the final query;
- results is the time from that keydown to the first frame that shows options of
  the final query and no "Searching..." status;
- mutations counts the DOM changes inside the dialog during a query;
- long tasks counts the tasks over 50 ms during the queries;
- 4x CPU is the throttle of Chromium on this computer, which stands for a
  mid-range phone;
- edit then search types a new word into a note, opens the palette and searches
  the word. It states whether the device found it and how long it took.

  --rounds <n>         The runs of the query set, 3 by default.
  --extra <n>          Adds n notes of 2 KB to the corpus, 0 by default. They
                       stay in the workspace, so name one for them alone with
                       --workspace.
  --bytes              Counts the bytes that the page posts to its workers, at
                       1x CPU and with 1 round by default. The count makes the
                       times of such a run longer.
`;

type Settings = {
  readonly rounds: number;
  readonly extra: number;
  readonly bytes: boolean;
};

/** The queries of one round: few and many results, actions and no match. */
const queries = [
  'plan',
  'note',
  'owner writes',
  'folder-07',
  'huge',
  'copy',
  'new note',
  'zzqx',
] as const;

const keyGapMs = 80;
const opensPerRate = 10;

type PaletteProbe = {
  keyLatencies: number[];
  pendingKeys: number;
  mutations: number;
  workerBytes: number;
  longTasks: number[];
  lastKeyAt: number;
  stop: () => void;
};

declare global {
  interface Window {
    tidynotebookPaletteProbe?: PaletteProbe;
    tidynotebookWorkerBytes?: number;
    tidynotebookOpen?: Promise<number>;
  }
}

/** Counts the bytes that the page posts to any worker, from the first load. */
function watchWorkers(): void {
  window.tidynotebookWorkerBytes = 0;
  const post: unknown = Object.getOwnPropertyDescriptor(
    Worker.prototype,
    'postMessage',
  )?.value;
  if (typeof post !== 'function') return;
  Object.defineProperty(Worker.prototype, 'postMessage', {
    configurable: true,
    writable: true,
    value: function (this: Worker, message: unknown, options?: unknown) {
      try {
        window.tidynotebookWorkerBytes =
          (window.tidynotebookWorkerBytes ?? 0) +
          new Blob([JSON.stringify(message) ?? '']).size;
      } catch {
        // A message that JSON cannot hold is not counted.
      }
      Reflect.apply(post, this, [message, options]);
    },
  });
}

/** Resolves on the task after the next animation frame. */
function afterNextFrame(): Promise<number> {
  return new Promise((done) =>
    requestAnimationFrame(() => setTimeout(() => done(performance.now()), 0)),
  );
}

/** The time from `Control+P` to the first frame of an open palette. */
function armOpen(): void {
  window.tidynotebookOpen = new Promise((done, fail) => {
    setTimeout(() => fail(new Error('The palette did not open.')), 20_000);
    const onKey = (event: KeyboardEvent): void => {
      if (event.key.toLowerCase() !== 'p') return;
      document.removeEventListener('keydown', onKey, true);
      const started = performance.now();
      const check = (): void => {
        const field = document.querySelector('[role=dialog] input');
        const option = document.querySelector(
          '#command-palette-list [role=option]',
        );
        if (field !== null && field === document.activeElement && option) {
          setTimeout(() => done(performance.now() - started), 0);
          return;
        }
        requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    };
    document.addEventListener('keydown', onKey, true);
  });
}

/** The time of the open that `armOpen` watches. */
function awaitOpen(): Promise<number> {
  const opened = window.tidynotebookOpen;
  if (opened === undefined) throw new Error('The open is not armed.');
  delete window.tidynotebookOpen;
  return opened;
}

/** Records the key latency, mutations and long tasks of one query. */
function installProbe(): void {
  const dialog = document.querySelector('[role=dialog]');
  if (dialog === null) throw new Error('The palette is not open.');
  const probe: PaletteProbe = {
    keyLatencies: [],
    pendingKeys: 0,
    mutations: 0,
    workerBytes: window.tidynotebookWorkerBytes ?? 0,
    longTasks: [],
    lastKeyAt: 0,
    stop: () => {},
  };
  const onKey = (): void => {
    const started = performance.now();
    probe.lastKeyAt = started;
    probe.pendingKeys += 1;
    requestAnimationFrame(() =>
      setTimeout(() => {
        probe.keyLatencies.push(performance.now() - started);
        probe.pendingKeys -= 1;
      }, 0),
    );
  };
  document.addEventListener('keydown', onKey, true);
  const mutations = new MutationObserver((records) => {
    probe.mutations += records.length;
  });
  mutations.observe(dialog, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  const tasks = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) probe.longTasks.push(entry.duration);
  });
  tasks.observe({ type: 'longtask' });
  probe.stop = () => {
    document.removeEventListener('keydown', onKey, true);
    mutations.disconnect();
    tasks.disconnect();
  };
  window.tidynotebookPaletteProbe = probe;
}

/**
 * Waits for the complete results of the query in the field.
 *
 * A content match counts only when the field and the list both hold the
 * final query, and a mark of an option starts with its last word: a list of
 * an earlier prefix marks only a part of that word. With `fileId`, only the
 * row of that note counts. A build whose list does not name its query
 * builds the list from the field.
 */
function awaitResults(expected: {
  readonly query: string;
  readonly fileId?: string;
}): Promise<{
  readonly resultsMs: number;
  readonly firstContentMs: number | null;
  readonly keyLatencies: readonly number[];
  readonly mutations: number;
  readonly workerBytes: number;
  readonly longTasks: readonly number[];
  readonly options: number;
}> {
  const probe = window.tidynotebookPaletteProbe;
  if (probe === undefined) throw new Error('The palette probe is missing.');
  return new Promise((done, fail) => {
    const deadline = performance.now() + 60_000;
    let firstContentMs: number | null = null;
    const { query, fileId } = expected;
    const last = query.toLowerCase().split(/\s+/).at(-1) ?? '';
    const option =
      fileId === undefined
        ? '[role=option]'
        : `[role=option][id="palette-note-${fileId}"]`;
    /** The list when the field and the list both hold the final query. */
    const listOfQuery = (): HTMLElement | null => {
      const field = document.querySelector('[role=dialog] input');
      const list = document.querySelector('#command-palette-list');
      if (!(field instanceof HTMLInputElement) || field.value !== query)
        return null;
      if (!(list instanceof HTMLElement)) return null;
      return (list.dataset.query ?? field.value) === query ? list : null;
    };
    const matched = (): boolean => {
      const list = listOfQuery();
      if (list === null) return false;
      return [...list.querySelectorAll(`${option} mark`)].some(
        (mark) => mark.textContent?.toLowerCase().startsWith(last) === true,
      );
    };
    const check = (): void => {
      if (firstContentMs === null && probe.pendingKeys === 0 && matched())
        firstContentMs = performance.now() - probe.lastKeyAt;
      const searching = [
        ...document.querySelectorAll('[role=dialog] [role=status]'),
      ].some((node) => node.textContent?.includes('Searching') === true);
      const options = document.querySelectorAll(
        '#command-palette-list [role=option]',
      ).length;
      if (
        !searching &&
        options > 0 &&
        probe.pendingKeys === 0 &&
        listOfQuery() !== null
      ) {
        const resultsMs = performance.now() - probe.lastKeyAt;
        // Mutations and long tasks of the frame that ends the query count.
        setTimeout(() => {
          probe.stop();
          delete window.tidynotebookPaletteProbe;
          done({
            resultsMs,
            firstContentMs,
            keyLatencies: probe.keyLatencies,
            mutations: probe.mutations,
            workerBytes:
              (window.tidynotebookWorkerBytes ?? 0) - probe.workerBytes,
            longTasks: probe.longTasks,
            options,
          });
        }, 0);
        return;
      }
      if (performance.now() > deadline) {
        fail(new Error('The query did not finish.'));
        return;
      }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
}

/** Opens the palette and measures the open. */
async function openPalette(device: Device): Promise<number> {
  await device.page.evaluate(armOpen, undefined);
  await device.page.keyboard.press('Control+P');
  return device.page.evaluate(awaitOpen, undefined);
}

/** Closes the palette and waits until the dialog went. */
async function closePalette(device: Device): Promise<void> {
  await device.page.keyboard.press('Escape');
  await device.page.waitForFunction(
    () => document.querySelector('[role=dialog]') === null,
    undefined,
    { timeout: 10_000 },
  );
  await device.page.evaluate(afterNextFrame, undefined);
}

/** Types one query, a key every `keyGapMs`. */
async function typeQuery(device: Device, query: string): Promise<void> {
  const started = performance.now();
  for (let index = 0; index < query.length; index += 1) {
    const wait = started + index * keyGapMs - performance.now();
    if (wait > 0) await pause(wait);
    await device.page.keyboard.type(query[index] ?? '');
  }
}

/** Runs the opens and the query set at one CPU rate. */
async function runRate(
  device: Device,
  cpuRate: number,
  { rounds, bytes }: Settings,
) {
  process.stderr.write(`rate ${String(cpuRate)}\n`);
  const cdp = await device.context.newCDPSession(device.page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
  const opens: number[] = [];
  for (let index = 0; index < opensPerRate; index += 1) {
    opens.push(await openPalette(device));
    await closePalette(device);
  }
  const keys: number[] = [];
  const results: number[] = [];
  const firstContent: number[] = [];
  const mutations: number[] = [];
  const workerBytes: number[] = [];
  const openAndQueryBytes: number[] = [];
  const longTasks: number[] = [];
  const byQuery: Record<string, number[]> = {};
  for (let round = 0; round < rounds; round += 1)
    for (const query of queries) {
      process.stderr.write(`query ${query}\n`);
      const bytesBefore = await device.page.evaluate(workerBytesNow, undefined);
      await openPalette(device);
      await device.page.evaluate(installProbe, undefined);
      await typeQuery(device, query);
      const answer = await device.page.evaluate(awaitResults, { query });
      keys.push(...answer.keyLatencies);
      results.push(answer.resultsMs);
      if (answer.firstContentMs !== null)
        firstContent.push(answer.firstContentMs);
      mutations.push(answer.mutations);
      workerBytes.push(answer.workerBytes);
      openAndQueryBytes.push(
        (await device.page.evaluate(workerBytesNow, undefined)) - bytesBefore,
      );
      longTasks.push(...answer.longTasks);
      (byQuery[query] ??= []).push(answer.resultsMs);
      await closePalette(device);
    }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  return {
    cpuRate,
    openMs: distribution(opens),
    keyToFrameMs: distribution(keys),
    lastKeyToFirstContentMs: distribution(firstContent),
    lastKeyToResultsMs: distribution(results),
    resultsByQueryP50Ms: Object.fromEntries(
      Object.entries(byQuery).map(([query, values]) => [
        query,
        distribution(values).p50,
      ]),
    ),
    dialogMutationsPerQuery: distribution(mutations),
    ...(bytes
      ? {
          workerBytesPerQuery: distribution(workerBytes),
          workerBytesPerOpenAndQuery: distribution(openAndQueryBytes),
        }
      : {}),
    longTasks: {
      count: longTasks.length,
      totalMs: Math.round(longTasks.reduce((sum, value) => sum + value, 0)),
    },
  };
}

/** The bytes that the page posted to workers so far. */
function workerBytesNow(): number {
  return window.tidynotebookWorkerBytes ?? 0;
}

/** Types a new word into a note, then searches it from the palette. */
async function editThenSearch(
  device: Device,
  note: CorpusNote,
  times: number,
  countBytes: boolean,
) {
  process.stderr.write('edit then search\n');
  await openEditor(device, note.fileId);
  await pause(2000);
  const found: boolean[] = [];
  const firstContent: number[] = [];
  const results: number[] = [];
  const bytes: number[] = [];
  for (let index = 0; index < times; index += 1) {
    const word = `zqedit${'abcdefghij'[index] ?? 'z'}word`;
    await caretToEnd(device);
    await device.page.keyboard.type(` ${word}`);
    // The editor writes its draft within 150 ms of a key.
    await pause(1000);
    const bytesBefore = await device.page.evaluate(workerBytesNow, undefined);
    await openPalette(device);
    await device.page.evaluate(installProbe, undefined);
    await typeQuery(device, word);
    const answer = await device.page.evaluate(awaitResults, {
      query: word,
      fileId: note.fileId,
    });
    found.push(answer.firstContentMs !== null);
    if (answer.firstContentMs !== null)
      firstContent.push(answer.firstContentMs);
    results.push(answer.resultsMs);
    bytes.push(
      (await device.page.evaluate(workerBytesNow, undefined)) - bytesBefore,
    );
    await closePalette(device);
  }
  return {
    edits: times,
    found: found.filter(Boolean).length,
    lastKeyToFirstContentMs: distribution(firstContent),
    lastKeyToResultsMs: distribution(results),
    ...(countBytes ? { workerBytesPerOpenAndQuery: distribution(bytes) } : {}),
  };
}

async function run(
  installation: Installation,
  settings: Settings,
): Promise<Record<string, unknown>> {
  const plan: PlannedNote[] = [
    ...corpusPlan(),
    ...Array.from({ length: settings.extra }, (_, index) => ({
      path: `extra-${String(index % 40).padStart(2, '0')}/extra-${String(index).padStart(5, '0')}.md`,
      text: markdownOfSize(`Extra ${String(index)}`, 2 * 1024, index + 5000),
    })),
  ];
  const corpus = await prepareCorpus(installation, [corpusPath(1)], plan);
  const browser = await launchChromium(installation);
  try {
    const device = await openDevice(browser, installation);
    if (settings.bytes) await device.context.addInitScript(watchWorkers);
    await awaitNoteCount(device, corpus.noteCount);
    process.stderr.write('The device holds every note.\n');
    const firstOpenMs = Math.round(await openPalette(device));
    await closePalette(device);
    const rates = [];
    for (const cpuRate of settings.bytes ? [1] : [1, 4])
      rates.push(await runRate(device, cpuRate, settings));
    return {
      notes: corpus.noteCount,
      rounds: settings.rounds,
      bytesRun: settings.bytes,
      queries,
      keyGapMs,
      firstOpenMs,
      rates,
      editThenSearch: await editThenSearch(
        device,
        corpus.note(corpusPath(1)),
        5,
        settings.bytes,
      ),
      problems: device.problems,
    };
  } finally {
    await browser.close();
  }
}

await measure({
  about,
  options: {
    rounds: { type: 'string', default: '' },
    extra: { type: 'string', default: '0' },
    bytes: { type: 'boolean', default: false },
  },
  read: (options) => {
    const bytes = options.flag('bytes');
    return {
      rounds:
        options.text('rounds') === ''
          ? bytes
            ? 1
            : 3
          : options.count('rounds', 1),
      extra: options.count('extra', 0),
      bytes,
    };
  },
  run,
});
