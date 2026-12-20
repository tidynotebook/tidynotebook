/**
 * Measures typing in the note editor: the time from a key to the next frame,
 * and the changes of the page outside the editor that each key causes.
 */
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
import { measure, UsageError, type Installation } from './installation.ts';
import { corpusPath, distribution } from './samples.ts';

const about = `
Usage: pnpm perf:typing [--keys <n>] [--cases <names>]

Measures typing in the note editor: the time from a key to the next frame, and
the changes of the page outside the editor that each key causes.

One device waits until it holds every note. Each case then opens a note, waits
until the device is quiet, and types plain keys 40 ms apart:

- latency is the time from the keydown of a key to the task after the next
  animation frame, which is when the frame that shows the key is done. No
  request is part of it;
- outside mutations are the changes of the page outside the editor, given to the
  key that came last before them. The changes of the quiet time after the last
  key are counted apart;
- Event Timing counts the keydown, keypress and input entries of 16 ms or more,
  and the long task count is the tasks over 50 ms;
- 4x CPU is the throttle of Chromium on this computer, which stands for a
  mid-range phone;
- the case "plain field" types into a bare text field, which no code of the
  application handles. It is the floor of the latency in this browser.

  --keys <n>           The keys of each case, 120 by default.
  --cases <names>      Some cases only, with commas between them, such as
                       "2 KB,500 KB".
`;

type Settings = {
  readonly keys: number;
  readonly cases: readonly string[];
};

const smallNote = corpusPath(1);
const largeNote = 'large/large-note.md';
const hugeNote = 'large/huge-note.md';

/** The cases: the note, or `null` for a bare text field, and the throttle. */
const cases = [
  { name: 'plain field', path: null, cpuRate: 1 },
  { name: '2 KB', path: smallNote, cpuRate: 1 },
  { name: '50 KB', path: largeNote, cpuRate: 1 },
  { name: '500 KB', path: hugeNote, cpuRate: 1 },
  { name: '2 KB at 4x CPU', path: smallNote, cpuRate: 4 },
  { name: '500 KB at 4x CPU', path: hugeNote, cpuRate: 4 },
] as const;

/** What the probe of one case collects inside the page. */
type TypingProbe = {
  readonly latencies: number[];
  readonly outsideByKey: number[];
  readonly targets: Record<string, number>;
  readonly typingTargets: Record<string, number>;
  readonly longTasks: number[];
  idleOutside: number;
  typing: boolean;
  slowEventCount: number;
  stop: () => void;
};

declare global {
  interface Window {
    tidynotebookTypingProbe?: TypingProbe;
  }
}

/** The plain keys that a case types, one after the other. */
const keyText = 'the quick brown fox jumps over the lazy dog ';
/** The gap between two keys, as a fast typist leaves it. */
const keyGapMs = 40;
/** The quiet time after the last key, longer than the pause of a version. */
const idleMs = 4000;

/** Installs the observers of one case inside the page. */
function installProbe(): void {
  const probe: TypingProbe = {
    latencies: [],
    outsideByKey: [],
    targets: {},
    typingTargets: {},
    longTasks: [],
    idleOutside: 0,
    typing: true,
    slowEventCount: 0,
    stop: () => {},
  };
  const describe = (node: Node, kind: string, attribute: string | null) => {
    const element = node instanceof Element ? node : node.parentElement;
    const place =
      element?.closest(
        'aside, footer, nav, header, [role=status], [role=toolbar], [data-save-state]',
      ) ?? null;
    const placeName =
      place === null
        ? 'page'
        : `${place.tagName.toLowerCase()}${place.getAttribute('aria-label') === null ? '' : `[${place.getAttribute('aria-label') ?? ''}]`}`;
    const target = element === null ? 'none' : element.tagName.toLowerCase();
    return `${placeName} ${target} ${kind}${attribute === null ? '' : `:${attribute}`}`;
  };
  const mutations = new MutationObserver((records) => {
    for (const record of records) {
      const element =
        record.target instanceof Element
          ? record.target
          : record.target.parentElement;
      if (element?.closest('.cm-editor') != null) continue;
      if (probe.typing) {
        const last = probe.outsideByKey.length - 1;
        if (last >= 0)
          probe.outsideByKey[last] = (probe.outsideByKey[last] ?? 0) + 1;
      } else probe.idleOutside += 1;
      const key = describe(record.target, record.type, record.attributeName);
      probe.targets[key] = (probe.targets[key] ?? 0) + 1;
      if (probe.typing)
        probe.typingTargets[key] = (probe.typingTargets[key] ?? 0) + 1;
    }
  });
  mutations.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!probe.typing) return;
    const started = event.timeStamp;
    probe.outsideByKey.push(0);
    requestAnimationFrame(() => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        probe.latencies.push(performance.now() - started);
      };
      channel.port2.postMessage(null);
    });
  };
  window.addEventListener('keydown', onKeyDown, true);
  const events = new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      if (
        probe.typing &&
        (entry.name === 'keydown' ||
          entry.name === 'keypress' ||
          entry.name === 'input') &&
        entry.duration >= 16
      )
        probe.slowEventCount += 1;
  });
  // Event Timing takes a threshold that the DOM library does not name yet.
  const eventOptions: PerformanceObserverInit & {
    readonly durationThreshold: number;
  } = { type: 'event', durationThreshold: 16 };
  events.observe(eventOptions);
  const tasks = new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      if (probe.typing) probe.longTasks.push(entry.duration);
  });
  tasks.observe({ type: 'longtask' });
  probe.stop = () => {
    mutations.disconnect();
    events.disconnect();
    tasks.disconnect();
    window.removeEventListener('keydown', onKeyDown, true);
  };
  window.tidynotebookTypingProbe = probe;
}

/** Puts a bare text field on the page and the focus in it. */
function focusPlainField(): void {
  const field = document.createElement('textarea');
  field.setAttribute('aria-label', 'Plain field of the measurement');
  document.body.append(field);
  field.focus();
}

/** Ends the typing part of a case: later records count as idle. */
function endTyping(): void {
  const probe = window.tidynotebookTypingProbe;
  if (probe !== undefined) probe.typing = false;
}

/** Reads what the probe collected and removes it. */
function collectProbe(): {
  readonly latencies: readonly number[];
  readonly outsideByKey: readonly number[];
  readonly idleOutside: number;
  readonly targets: Record<string, number>;
  readonly typingTargets: Record<string, number>;
  readonly slowEvents: number;
  readonly longTasks: readonly number[];
} {
  const probe = window.tidynotebookTypingProbe;
  if (probe === undefined) throw new Error('The typing probe is missing.');
  probe.stop();
  delete window.tidynotebookTypingProbe;
  return {
    latencies: probe.latencies,
    outsideByKey: probe.outsideByKey,
    idleOutside: probe.idleOutside,
    targets: probe.targets,
    typingTargets: probe.typingTargets,
    slowEvents: probe.slowEventCount,
    longTasks: probe.longTasks,
  };
}

/** Types plain keys into the open note, each `keyGapMs` after the last. */
async function typeKeys(device: Device, count: number): Promise<void> {
  const started = performance.now();
  for (let index = 0; index < count; index += 1) {
    const due = started + index * keyGapMs;
    const wait = due - performance.now();
    if (wait > 0) await pause(wait);
    await device.page.keyboard.type(keyText[index % keyText.length] ?? 'a');
  }
}

/** One case: a note and a CPU throttle. */
type TypingCase = {
  readonly name: string;
  /** The note to type into, or `null` for a bare text field. */
  readonly note: CorpusNote | null;
  readonly cpuRate: number;
};

/** Opens the note of a case, types into it and reads the probe. */
async function runCase(device: Device, item: TypingCase, keys: number) {
  if (item.note === null) {
    // The field stands on the page of All notes, where no editor runs.
    await device.page.goto(device.address);
    await device.page.evaluate(focusPlainField);
  } else {
    await openEditor(device, item.note.fileId);
    await caretToEnd(device);
    await device.page.keyboard.press('Enter');
  }
  // The open of a note reads the outline, the backlinks and the history. A
  // case starts after that work, so it measures typing alone.
  await pause(idleMs);
  const cdp = await device.context.newCDPSession(device.page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: item.cpuRate });
  await device.page.evaluate(installProbe, undefined);
  await typeKeys(device, keys);
  await device.page.evaluate(endTyping, undefined);
  await pause(idleMs * item.cpuRate);
  const probe = await device.page.evaluate(collectProbe, undefined);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const outside = probe.outsideByKey.reduce((sum, value) => sum + value, 0);
  const topTargets = Object.entries(probe.targets)
    .sort((left, right) => right[1] - left[1])
    .slice(0, 12)
    .map(([target, count]) => ({ target, count }));
  return {
    case: item.name,
    keys: probe.outsideByKey.length,
    latencyMs: distribution(probe.latencies),
    outsideMutationsPerKey:
      Math.round((outside / Math.max(1, probe.outsideByKey.length)) * 100) /
      100,
    keysWithOutsideMutations: probe.outsideByKey.filter((value) => value > 0)
      .length,
    outsideMutationsAfterTyping: probe.idleOutside,
    eventEntriesOver16Ms: probe.slowEvents,
    longTasks: {
      count: probe.longTasks.length,
      totalMs: Math.round(
        probe.longTasks.reduce((sum, value) => sum + value, 0),
      ),
    },
    topTargets,
    typingTargets: Object.entries(probe.typingTargets)
      .sort((left, right) => right[1] - left[1])
      .map(([target, count]) => ({ target, count })),
  };
}

async function run(
  installation: Installation,
  settings: Settings,
): Promise<Record<string, unknown>> {
  const chosen = cases.filter((item) => settings.cases.includes(item.name));
  const corpus = await prepareCorpus(installation, [
    ...new Set(chosen.flatMap(({ path }) => (path === null ? [] : [path]))),
  ]);
  const browser = await launchChromium(installation);
  try {
    const device = await openDevice(browser, installation);
    await awaitNoteCount(device, corpus.noteCount);
    const results = [];
    for (const { name, path, cpuRate } of chosen)
      results.push(
        await runCase(
          device,
          { name, note: path === null ? null : corpus.note(path), cpuRate },
          settings.keys,
        ),
      );
    return {
      notes: corpus.noteCount,
      keysPerCase: settings.keys,
      keyGapMs,
      results,
      problems: device.problems,
    };
  } finally {
    await browser.close();
  }
}

await measure({
  about,
  options: {
    keys: { type: 'string', default: '120' },
    cases: { type: 'string', default: cases.map((item) => item.name).join() },
  },
  read: (options) => {
    const names = options.text('cases').split(',');
    const unknown = names.find(
      (name) => !cases.some((item) => item.name === name),
    );
    if (unknown !== undefined)
      throw new UsageError(`No case has the name "${unknown}".`);
    return { keys: options.count('keys', 1), cases: names };
  },
  run,
});
