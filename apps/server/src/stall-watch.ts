/**
 * The watch over the main thread.
 *
 * One long synchronous step holds the main thread, and the process then
 * answers nothing: no request, no probe and no stop signal. No code of the
 * main thread can see this, so a worker thread watches it. The main thread
 * counts a beat each second. When the beats stop, the worker writes where the
 * main thread is, and at the limit it ends the process, so that the container
 * platform starts a new one.
 */
import { write } from 'node:fs';
import { Session, url as inspectorUrl } from 'node:inspector';
import { hostname } from 'node:os';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { Worker, workerData } from 'node:worker_threads';
import { createLogger, type LogRecord } from '@tidynotebook/logging';
import { createReportQueue, watchBeats } from './stall-loop.ts';
import { stallReportMs } from './stop-settings.ts';

const beatMs = 1_000;

/** The exit code of a process that ends itself because it has no init. */
const stallExitCode = 70;

/** How long the main thread may take to answer the inspector. */
const inspectorDeadlineMs = 2_000;

/** How long one report may hold the end of the process. */
const reportDeadlineMs = 5_000;

const maxStackFrames = 20;

type StackFrame = {
  readonly functionName: string;
  readonly location: {
    readonly scriptId: string;
    readonly lineNumber: number;
  };
};

/**
 * The stack as one line of function names and places in the code. It holds no
 * argument and no variable, so no text of a note.
 */
export function stackText(
  frames: readonly StackFrame[],
  scripts: ReadonlyMap<string, string>,
): string {
  return frames
    .slice(0, maxStackFrames)
    .map(({ functionName, location }) => {
      const file = (scripts.get(location.scriptId) ?? '')
        .split('/')
        .slice(-3)
        .join('/');
      const name = functionName === '' ? 'anonymous' : functionName;
      return `${name} (${file}:${String(location.lineNumber + 1)})`;
    })
    .join(' < ');
}

/**
 * Reads where the main thread is, through the inspector of the process, or
 * `null` when it runs no JavaScript, for example in a wait of the system.
 */
async function mainThreadStack(): Promise<string | null> {
  const session = new Session();
  const scripts = new Map<string, string>();
  const stack = Promise.withResolvers<string>();
  session.on('Debugger.scriptParsed', ({ params }) => {
    scripts.set(params.scriptId, params.url);
  });
  session.on('Debugger.paused', ({ params }) => {
    stack.resolve(stackText(params.callFrames, scripts));
    session.post('Debugger.resume');
  });
  try {
    session.connectToMainThread();
    session.post('Debugger.enable');
    session.post('Debugger.pause');
    return await Promise.race([
      stack.promise,
      delay(inspectorDeadlineMs, null),
    ]);
  } catch {
    return null;
  } finally {
    session.disconnect();
  }
}

/**
 * The kernel ignores a SIGKILL that the first process of a container sends to
 * itself. The image has an init process for this. Without one, only the
 * JavaScript of the main thread can end the process.
 */
const hasInit = process.pid !== 1;

async function canEndProcess(): Promise<boolean> {
  return hasInit || (await mainThreadStack()) !== null;
}

/** Settles only when the process is still there after its end. */
async function endProcess(): Promise<void> {
  if (hasInit) {
    process.kill(process.pid, 'SIGKILL');
    await delay(inspectorDeadlineMs);
    return;
  }
  const session = new Session();
  try {
    session.connectToMainThread();
    session.post('Runtime.evaluate', {
      expression: `process.exit(${String(stallExitCode)})`,
    });
    await delay(inspectorDeadlineMs);
  } finally {
    session.disconnect();
  }
}

const levels = { debug: 20, info: 30, warn: 40, error: 50 } as const;

const writeTo = promisify(write);

/**
 * Writes to the descriptor, because the streams of a worker need the main
 * thread. The write is not synchronous: a full pipe would otherwise hold the
 * watch, and with it the end of the process.
 */
async function writeLine(descriptor: 1 | 2, text: string): Promise<void> {
  try {
    await writeTo(descriptor, `${text}\n`);
  } catch {
    // A log that takes no more output must not stop the watch.
  }
}

function writeRecord({ level, ...record }: LogRecord): Promise<void> {
  return writeLine(
    1,
    JSON.stringify({
      level: levels[level],
      pid: process.pid,
      hostname: hostname(),
      ...record,
    }),
  );
}

/** The export to Sentry, which loads at the first stall, or `null` without one. */
async function openExport(): Promise<
  ((record: LogRecord) => Promise<void>) | null
> {
  const { readSentrySettings } = await import('./telemetry/settings.ts');
  const settings = readSentrySettings(process.env);
  if (settings === null) return null;
  const { startStallExport } = await import('./telemetry/stall-export.ts');
  return startStallExport(settings);
}

type WatchSettings = {
  /** The beat, and whether a debugger is open. */
  readonly stallBeats: Int32Array;
  readonly limitMs: number;
  readonly silent: boolean;
};

/** Watches until one stall ends. The main thread then starts a new watch. */
async function watch(settings: WatchSettings): Promise<void> {
  const { stallBeats, limitMs, silent } = settings;
  const inOrder = createReportQueue(reportDeadlineMs, () => {});
  const exportInOrder = createReportQueue(reportDeadlineMs, () => {
    void writeLine(
      2,
      'Tidy Notebook: the main thread does not answer, and the export of its report failed.',
    );
  });
  let opened: ReturnType<typeof openExport> | undefined;
  let written: Promise<void> = Promise.resolve();
  let exported: Promise<void> = Promise.resolve();
  // The log line never waits for the export.
  const logger = createLogger({
    write(record) {
      if (!silent) written = writeRecord(record);
      exported = exportInOrder(async () => {
        const send = await (opened ??= openExport());
        await send?.(record);
      });
    },
  });
  await watchBeats(
    {
      tick: () => delay(beatMs),
      beat: () => Atomics.load(stallBeats, 0),
      debuggerOpen: () => Atomics.load(stallBeats, 1) === 1,
      stalled: (ticks) =>
        inOrder(async () => {
          const stack = (await mainThreadStack()) ?? 'unknown';
          logger.emit('process.stalled', { durationMs: ticks * beatMs, stack });
          await written;
        }),
      ended: async (ticks, outcome) => {
        await inOrder(async () => {
          logger.emit('process.stall_ended', {
            durationMs: ticks * beatMs,
            outcome,
          });
          await written;
        });
        await exported;
      },
      canEnd: canEndProcess,
      end: endProcess,
    },
    {
      reportTicks: stallReportMs / beatMs,
      stopTicks: limitMs === 0 ? null : Math.ceil(limitMs / beatMs),
    },
  );
}

function isWatchSettings(value: unknown): value is WatchSettings {
  return typeof value === 'object' && value !== null && 'stallBeats' in value;
}

if (isWatchSettings(workerData)) await watch(workerData);

/** Starts the watch of this process. A `limitMs` of 0 reports a stall only. */
export function startStallWatch(options: {
  readonly limitMs: number;
  readonly silent: boolean;
}): void {
  const stallBeats = new Int32Array(
    new SharedArrayBuffer(2 * Int32Array.BYTES_PER_ELEMENT),
  );
  const beat = (): void => {
    Atomics.add(stallBeats, 0, 1);
    Atomics.store(stallBeats, 1, inspectorUrl() === undefined ? 0 : 1);
  };
  beat();
  setInterval(beat, beatMs).unref();
  const failed = (): void => {
    process.stderr.write(
      'Tidy Notebook: the watch over the main thread stopped. The server continues without it.\n',
    );
  };
  const start = (): void => {
    let worker: Worker;
    try {
      worker = new Worker(new URL(import.meta.url), {
        workerData: { ...options, stallBeats } satisfies WatchSettings,
        // The worker must not run the telemetry preload of the main thread.
        execArgv: process.execArgv.filter(
          (argument) =>
            argument.startsWith('--conditions=') ||
            argument === '--enable-source-maps',
        ),
      });
    } catch {
      // At a limit of threads or memory the server is worth more than its watch.
      failed();
      return;
    }
    worker.unref();
    worker.once('error', failed);
    worker.once('exit', (code) => {
      if (code === 0) start();
    });
  };
  start();
}
