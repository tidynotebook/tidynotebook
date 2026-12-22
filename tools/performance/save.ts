/** Measures a save and its way to a second device, and a move to All notes. */
import process from 'node:process';
import { setTimeout as pause } from 'node:timers/promises';
import {
  awaitNoteCount,
  caretToEnd,
  launchChromium,
  openDevice,
  openEditor,
  waitForListedNoteCount,
  type Device,
} from './browser.ts';
import { prepareCorpus } from './corpus.ts';
import { measure, type Installation } from './installation.ts';
import { corpusPath, distribution, outliers } from './samples.ts';

const about = `
Usage: pnpm perf:save [--saves <n>] [--moves <n>] [--first-sync <n>]
                      [--trial-timeout <ms>] [--shots <directory>]

Measures a save and its way to a second device, and a move to All notes.

Two devices of one account open one note of 2 KB. Each save trial types one new
word on the first device and presses Ctrl + S:

- toRequest is the time from the keydown of Ctrl + S to the start of the
  changeset request, which is the time the client holds the save;
- toAnswer is the time from that keydown to the end of the answer;
- toSecondDevice is the time from that keydown until the text of the second
  device holds the word. The two pages run on one computer, so their clocks are
  one clock.

A move trial opens a note and then the All notes row, and measures from the
click on the row until the list holds every note. Every trial over two seconds
is listed with its number.

  --saves <n>          The save trials, 200 by default.
  --moves <n>          The move trials, 100 by default.
  --first-sync <n>     The trials of a new device that opens the note and saves
                       while its first sync still runs, 0 by default.
  --trial-timeout <ms> Ends a trial that waits longer, 60000 by default.
  --shots <directory>  Keeps a screenshot of the devices of such a trial.
`;

type Settings = {
  readonly saves: number;
  readonly moves: number;
  readonly firstSync: number;
  readonly trialTimeoutMs: number;
  readonly shots: string;
};

/** What the probe of one page collects. */
type SaveProbe = {
  savePressedAt: number | null;
  readonly changesets: { start: number; end: number }[];
  wordSeenAt: number | null;
  word: string | null;
  stop: () => void;
};

declare global {
  interface Window {
    tidynotebookSaveProbe?: SaveProbe;
  }
}

/** A trial over this many milliseconds is an outlier of the run. */
const outlierMs = 2000;

/** The time on the clock that every page of this machine shares. */
function wallNow(): number {
  return performance.timeOrigin + performance.now();
}

/** Installs the probe of a page: the save key, the request and the text. */
function installSaveProbe(): void {
  const wall = (at: number): number => performance.timeOrigin + at;
  const probe: SaveProbe = {
    savePressedAt: null,
    changesets: [],
    wordSeenAt: null,
    word: null,
    stop: () => {},
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey && event.key.toLowerCase() === 's')
      probe.savePressedAt = wall(event.timeStamp);
  };
  window.addEventListener('keydown', onKeyDown, true);
  const resources = new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      if (
        entry instanceof PerformanceResourceTiming &&
        entry.name.includes('/changesets')
      )
        probe.changesets.push({
          start: wall(entry.startTime),
          end: wall(entry.responseEnd),
        });
  });
  resources.observe({ type: 'resource' });
  const text = new MutationObserver(() => {
    const word = probe.word;
    if (word === null || probe.wordSeenAt !== null) return;
    const content = document.querySelector('.cm-content');
    if (content?.textContent?.includes(word) === true)
      probe.wordSeenAt = performance.timeOrigin + performance.now();
  });
  text.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  probe.stop = () => {
    window.removeEventListener('keydown', onKeyDown, true);
    resources.disconnect();
    text.disconnect();
  };
  window.tidynotebookSaveProbe = probe;
}

/** Starts a trial: the next word to wait for, and no answer yet. */
function armSaveProbe(word: string): void {
  const probe = window.tidynotebookSaveProbe;
  if (probe === undefined) throw new Error('The save probe is missing.');
  probe.word = word;
  probe.wordSeenAt = null;
  probe.savePressedAt = null;
  probe.changesets.length = 0;
}

/** What one page saw of the running trial. */
function readSaveProbe(): {
  readonly savePressedAt: number | null;
  readonly changesets: readonly { start: number; end: number }[];
  readonly wordSeenAt: number | null;
} {
  const probe = window.tidynotebookSaveProbe;
  if (probe === undefined) throw new Error('The save probe is missing.');
  // The editor draws only the lines near its viewport. A screen that read
  // the note again starts at the top, so the probe keeps the end in view,
  // where each trial writes its word, and the observer sees it drawn.
  if (probe.word !== null && probe.wordSeenAt === null) {
    const scroller = document.querySelector('.cm-scroller');
    if (
      scroller !== null &&
      scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1
    )
      scroller.scrollTop = scroller.scrollHeight;
  }
  return {
    savePressedAt: probe.savePressedAt,
    changesets: [...probe.changesets],
    wordSeenAt: probe.wordSeenAt,
  };
}

/** Keeps a screenshot of a device when the run asks for it. */
async function keepShot(
  settings: Settings,
  device: Device,
  name: string,
): Promise<void> {
  if (settings.shots !== '')
    await device.page.screenshot({ path: `${settings.shots}/${name}.png` });
}

/** One save trial and what each clock saw. */
type SaveSample = {
  readonly toRequest: number | null;
  readonly toAnswer: number | null;
  readonly toSecondDevice: number | null;
};

/** Types one word on the first device, saves it, and waits for both ends. */
async function saveTrial(
  first: Device,
  second: Device,
  trial: number,
  settings: Settings,
): Promise<SaveSample> {
  const word = `w${String(trial)}x`;
  await first.page.evaluate(armSaveProbe, word);
  await second.page.evaluate(armSaveProbe, word);
  await first.page.keyboard.type(` ${word}`);
  await first.page.keyboard.press('Control+s');
  const deadline = Date.now() + settings.trialTimeoutMs;
  for (;;) {
    const one = await first.page.evaluate(readSaveProbe, undefined);
    const two = await second.page.evaluate(readSaveProbe, undefined);
    const pressed = one.savePressedAt;
    const request =
      pressed === null
        ? undefined
        : one.changesets.find((entry) => entry.start >= pressed);
    if (
      pressed !== null &&
      request !== undefined &&
      request.end > 0 &&
      two.wordSeenAt !== null
    )
      return {
        toRequest: request.start - pressed,
        toAnswer: request.end - pressed,
        toSecondDevice: two.wordSeenAt - pressed,
      };
    if (Date.now() > deadline) {
      process.stderr.write(
        `Trial ${String(trial)} did not end: ${JSON.stringify({ one, two })}\n`,
      );
      await keepShot(settings, first, `trial-${String(trial)}-first`);
      await keepShot(settings, second, `trial-${String(trial)}-second`);
      return {
        toRequest:
          request === undefined || pressed === null
            ? null
            : request.start - pressed,
        toAnswer:
          request === undefined || pressed === null
            ? null
            : request.end - pressed,
        toSecondDevice:
          two.wordSeenAt === null || pressed === null
            ? null
            : two.wordSeenAt - pressed,
      };
    }
    await pause(20);
  }
}

/** Opens a note from the tree, then All notes, and times the second step. */
async function moveTrial(
  device: Device,
  noteCount: number,
  noteFileId: string,
  settings: Settings,
): Promise<number> {
  await openEditor(device, noteFileId);
  const started = await device.page.evaluate(wallNow, undefined);
  await device.page.getByRole('link', { name: 'All notes' }).first().click();
  await waitForListedNoteCount(device.page, noteCount, settings.trialTimeoutMs);
  const ended = await device.page.evaluate(wallNow, undefined);
  return ended - started;
}

async function run(
  installation: Installation,
  settings: Settings,
): Promise<Record<string, unknown>> {
  const corpus = await prepareCorpus(installation, [corpusPath(7)]);
  const target = corpus.note(corpusPath(7));
  const other = corpus.note(corpusPath(8));
  const browser = await launchChromium(installation);
  try {
    // An open device syncs in the background, so the second one opens after the
    // first one is done. Its time is then a whole first sync too.
    const first = await openDevice(browser, installation);
    const firstSyncMs = [await awaitNoteCount(first, corpus.noteCount)];
    const second = await openDevice(browser, installation);
    firstSyncMs.push(await awaitNoteCount(second, corpus.noteCount));
    await openEditor(first, target.fileId);
    await openEditor(second, target.fileId);
    await first.page.evaluate(installSaveProbe, undefined);
    await second.page.evaluate(installSaveProbe, undefined);
    await caretToEnd(first);
    // The editor draws only the lines near its viewport, so the second device
    // shows the end of the note, where each trial writes its word.
    await caretToEnd(second);
    const saves: SaveSample[] = [];
    for (let trial = 0; trial < settings.saves; trial += 1) {
      saves.push(await saveTrial(first, second, trial, settings));
      // A short and varied rest, so the trials do not all meet the same
      // phase of a timer of the application.
      await pause(200 + ((trial * 137) % 400));
    }
    const moves: number[] = [];
    // A move whose note never opens is a failed trial with what the page
    // reported, and the run goes on.
    const failedMoves: { trial: number; problems: string[] }[] = [];
    for (let trial = 0; trial < settings.moves; trial += 1) {
      const seen = first.problems.length;
      try {
        moves.push(
          await moveTrial(first, corpus.noteCount, other.fileId, settings),
        );
      } catch {
        await keepShot(settings, first, `move-${String(trial)}`);
        failedMoves.push({ trial, problems: first.problems.slice(seen) });
      }
    }
    // A new device for each trial, so each save meets a first sync.
    const firstSyncAnswers: number[] = [];
    for (let trial = 0; trial < settings.firstSync; trial += 1) {
      const fresh = await openDevice(browser, installation);
      try {
        await openEditor(fresh, target.fileId);
        await fresh.page.evaluate(installSaveProbe, undefined);
        await caretToEnd(fresh);
        const word = `f${String(trial)}x`;
        await fresh.page.evaluate(armSaveProbe, word);
        await fresh.page.keyboard.type(` ${word}`);
        await fresh.page.keyboard.press('Control+s');
        const deadline = Date.now() + settings.trialTimeoutMs;
        for (;;) {
          const seen = await fresh.page.evaluate(readSaveProbe, undefined);
          const pressed = seen.savePressedAt;
          const request =
            pressed === null
              ? undefined
              : seen.changesets.find((entry) => entry.start >= pressed);
          if (pressed !== null && request !== undefined) {
            firstSyncAnswers.push(request.end - pressed);
            break;
          }
          if (Date.now() > deadline) {
            firstSyncAnswers.push(settings.trialTimeoutMs);
            break;
          }
          await pause(20);
        }
      } finally {
        await fresh.context.close();
      }
    }
    const values = (key: keyof SaveSample): number[] =>
      saves
        .map((sample) => sample[key])
        .filter((value): value is number => value !== null);
    return {
      notes: corpus.noteCount,
      firstSyncMs,
      saves: {
        trials: saves.length,
        failed: saves.filter((sample) => sample.toSecondDevice === null).length,
        toRequestMs: distribution(values('toRequest')),
        toAnswerMs: distribution(values('toAnswer')),
        toSecondDeviceMs: distribution(values('toSecondDevice')),
        outliers: outliers(
          saves.map(
            (sample) => sample.toSecondDevice ?? settings.trialTimeoutMs,
          ),
          outlierMs,
        ),
      },
      firstSyncSaves: {
        trials: firstSyncAnswers.length,
        toAnswerMs: distribution(firstSyncAnswers),
      },
      moves: {
        trials: moves.length + failedMoves.length,
        failed: failedMoves,
        toListMs: distribution(moves),
        outliers: outliers(moves, outlierMs),
      },
      problems: [...first.problems, ...second.problems],
    };
  } finally {
    await browser.close();
  }
}

await measure({
  about,
  options: {
    saves: { type: 'string', default: '200' },
    moves: { type: 'string', default: '100' },
    'first-sync': { type: 'string', default: '0' },
    'trial-timeout': { type: 'string', default: '60000' },
    shots: { type: 'string', default: '' },
  },
  read: (options) => ({
    saves: options.count('saves', 0),
    moves: options.count('moves', 0),
    firstSync: options.count('first-sync', 0),
    trialTimeoutMs: options.count('trial-timeout', 1),
    shots: options.text('shots'),
  }),
  run,
});
