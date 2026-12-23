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
import { writeSync } from 'node:fs';
import { Session, url as inspectorUrl } from 'node:inspector';
import { hostname } from 'node:os';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { Worker, workerData } from 'node:worker_threads';
import type { LogRecord } from '@tidynotebook/logging';
import { stallReportMs } from './stop-settings.ts';

const beatMs = 1_000;

/** The exit code of a process that the watch ends. */
const stallExitCode = 70;

/** How long the main thread may take to answer the inspector. */
const inspectorDeadlineMs = 2_000;

/** How long one report may hold the end of the process. */
const reportDeadlineMs = 5_000;

const maxStackFrames = 20;

/** What the watch does after one of its ticks. */
export type StallStep = 'none' | 'report' | 'recover' | 'stop';

/**
 * Decides from the beats that the watch reads, one for each of its ticks.
 *
 * The time is the number of ticks and never the clock, because a computer
 * that sleeps stops both threads, and its clock then jumps.
 */
export function createStallJudge(
  reportTicks: number,
  stopTicks: number | null,
): (beat: number) => { readonly step: StallStep; readonly ticks: number } {
  let last: number | null = null;
  let still = 0;
  return (beat) => {
    if (beat !== last) {
      const ticks = still;
      last = beat;
      still = 0;
      return { step: ticks >= reportTicks ? 'recover' : 'none', ticks };
    }
    still += 1;
    if (still === stopTicks) return { step: 'stop', ticks: still };
    return { step: still === reportTicks ? 'report' : 'none', ticks: still };
  };
}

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

/** Reads where the main thread is, through the inspector of the process. */
async function mainThreadStack(): Promise<string> {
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
      delay(inspectorDeadlineMs, 'unknown'),
    ]);
  } finally {
    session.disconnect();
  }
}

/**
 * Ends the process from the worker. The main thread runs the exit itself,
 * because the first process of a container ignores a signal from inside it.
 */
async function endProcess(): Promise<void> {
  const session = new Session();
  session.connectToMainThread();
  session.post('Runtime.evaluate', {
    expression: `process.exit(${String(stallExitCode)})`,
  });
  await delay(inspectorDeadlineMs);
  process.kill(process.pid, 'SIGKILL');
}

type WatchSettings = {
  /** The beat, and whether a debugger is open. */
  readonly stallBeats: Int32Array;
  readonly limitMs: number;
  readonly silent: boolean;
};

const levels = { debug: 20, info: 30, warn: 40, error: 50 } as const;

/** Writes to the descriptor, because the streams of a worker need the main thread. */
function writeLine(descriptor: 1 | 2, text: string): void {
  try {
    writeSync(descriptor, `${text}\n`);
  } catch {
    // A log that takes no more output must not stop the watch.
  }
}

function writeRecord({ level, ...record }: LogRecord): void {
  writeLine(
    1,
    JSON.stringify({
      level: levels[level],
      pid: process.pid,
      hostname: hostname(),
      ...record,
    }),
  );
}

/** The log and the telemetry of the worker. They load at the first stall. */
async function openReports(silent: boolean) {
  const [{ createLogger }, { observedSink }, { telemetry }, settings] =
    await Promise.all([
      import('@tidynotebook/logging'),
      import('./logging.ts'),
      import('./telemetry.ts'),
      import('./telemetry/settings.ts'),
    ]);
  const sentry = settings.readSentrySettings(process.env);
  if (sentry !== null) {
    const { startSentry } = await import('./telemetry/sentry.ts');
    await startSentry(sentry);
  }
  return {
    logger: createLogger(observedSink(silent ? () => {} : writeRecord)),
    close: () => telemetry().close(),
  };
}

/**
 * The reports of one stall, in their order. A report that fails or that takes
 * too long never holds the watch, because the end of the process matters more.
 */
function createReporter(silent: boolean) {
  let opened: ReturnType<typeof openReports> | undefined;
  let queue: Promise<void> = Promise.resolve();
  const add = (
    write: (reports: Awaited<ReturnType<typeof openReports>>) => Promise<void>,
  ): Promise<void> => {
    queue = queue
      .then(async () => write(await (opened ??= openReports(silent))))
      .catch(() => {
        writeLine(
          2,
          'Tidy Notebook: the main thread does not answer, and its report failed.',
        );
      });
    return Promise.race([
      queue,
      delay(reportDeadlineMs, undefined, { ref: false }),
    ]);
  };
  return {
    stalled: (durationMs: number) =>
      add(async ({ logger }) => {
        const stack = await mainThreadStack();
        logger.emit('process.stalled', { durationMs, stack });
      }),
    ended: (durationMs: number, outcome: 'recovered' | 'stopped') =>
      add(async ({ logger, close }) => {
        logger.emit('process.stall_ended', { durationMs, outcome });
        await close();
      }),
  };
}

/** Watches until one stall ends. The main thread then starts a new watch. */
async function watch(settings: WatchSettings): Promise<void> {
  const { stallBeats, limitMs, silent } = settings;
  const judge = createStallJudge(
    stallReportMs / beatMs,
    limitMs === 0 ? null : Math.ceil(limitMs / beatMs),
  );
  const reporter = createReporter(silent);
  for (;;) {
    await delay(beatMs);
    const { step, ticks } = judge(Atomics.load(stallBeats, 0));
    // A breakpoint of a developer also stops the beats.
    if (step === 'none' || Atomics.load(stallBeats, 1) === 1) continue;
    const durationMs = ticks * beatMs;
    if (step === 'report') void reporter.stalled(durationMs);
    if (step === 'recover') return reporter.ended(durationMs, 'recovered');
    if (step === 'stop') {
      await reporter.ended(durationMs, 'stopped');
      return endProcess();
    }
  }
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
  setInterval(() => {
    Atomics.add(stallBeats, 0, 1);
    Atomics.store(stallBeats, 1, inspectorUrl() === undefined ? 0 : 1);
  }, beatMs).unref();
  const start = (): void => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { ...options, stallBeats } satisfies WatchSettings,
      // The worker must not run the telemetry preload of the main thread.
      execArgv: process.execArgv.filter(
        (argument) =>
          argument.startsWith('--conditions=') ||
          argument === '--enable-source-maps',
      ),
    });
    worker.unref();
    worker.once('error', () => {
      process.stderr.write(
        'Tidy Notebook: the watch over the main thread stopped. The server continues without it.\n',
      );
    });
    worker.once('exit', (code) => {
      if (code === 0) start();
    });
  };
  start();
}
