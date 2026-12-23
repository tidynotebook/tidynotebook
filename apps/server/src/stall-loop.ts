/** The decisions of the watch over the main thread, with no effect. */

/** What the watch does after one of its ticks. */
type StallStep = 'none' | 'report' | 'recover' | 'stop';

/**
 * How a stall ended. `stop_failed` is a process that took no end from inside,
 * so the stall continues and the watch tries again.
 */
export type StallOutcome = 'recovered' | 'stopped' | 'stop_failed';

/**
 * The most ticks between two tries to end one process. Each failed try writes
 * its record, and an alert that counts the records of 10 minutes must not
 * close while the process still hangs.
 */
const maxRetryTicks = 240;

/**
 * Decides from the beats that the watch reads, one for each of its ticks.
 *
 * The time is the number of ticks and never the clock, because a computer
 * that sleeps stops both threads, and its clock then jumps.
 */
function createStallJudge(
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
    if (
      stopTicks !== null &&
      still >= stopTicks &&
      (still - stopTicks) % Math.min(stopTicks, maxRetryTicks) === 0
    )
      return { step: 'stop', ticks: still };
    return { step: still === reportTicks ? 'report' : 'none', ticks: still };
  };
}

/** What the loop reads and does. The worker gives the real ones. */
export type StallEffects = {
  /** Waits for the next tick. */
  readonly tick: () => Promise<void>;
  readonly beat: () => number;
  /** A breakpoint of a developer also stops the beats. */
  readonly debuggerOpen: () => boolean;
  readonly stalled: (ticks: number) => Promise<void>;
  readonly ended: (ticks: number, outcome: StallOutcome) => Promise<void>;
  /** Whether `end` is sure to end the process. */
  readonly canEnd: () => Promise<boolean>;
  /** Settles only when the process is still there after its end. */
  readonly end: () => Promise<void>;
};

/**
 * Watches the main thread for as long as the process runs.
 *
 * A record of a stall that ended holds nothing here, because the next stall
 * can already start.
 *
 * An end that failed is tried again, because the main thread can reach a place
 * where it takes one.
 *
 * The main thread can answer during the last steps before the end. The beat
 * is therefore read again before the record and before the end, and the next
 * tick then writes `recovered`.
 */
export async function watchBeats(
  effects: StallEffects,
  limits: { readonly reportTicks: number; readonly stopTicks: number | null },
): Promise<never> {
  const judge = createStallJudge(limits.reportTicks, limits.stopTicks);
  for (;;) {
    await effects.tick();
    const beat = effects.beat();
    const { step, ticks } = judge(beat);
    if (step === 'none' || effects.debuggerOpen()) continue;
    if (step === 'report') void effects.stalled(ticks);
    if (step === 'recover') void effects.ended(ticks, 'recovered');
    if (step === 'stop') {
      const sure = await effects.canEnd();
      if (effects.beat() !== beat) continue;
      await effects.ended(ticks, sure ? 'stopped' : 'stop_failed');
      if (sure && effects.beat() === beat) {
        await effects.end();
        await effects.ended(ticks, 'stop_failed');
      }
    }
  }
}

/**
 * Runs the reports in their order. Each call settles after its report, or
 * after the deadline, and never fails, because the end of the process matters
 * more than its report. A report past its deadline does not hold the next one.
 */
export function createReportQueue(
  deadlineMs: number,
  failed: () => void,
): (report: () => Promise<void>) => Promise<void> {
  let queue: Promise<void> = Promise.resolve();
  return (report) => {
    const reported = queue.then(report).catch(failed);
    queue = new Promise((resolve) => {
      const timer = setTimeout(resolve, deadlineMs);
      void reported.then(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    return queue;
  };
}

/**
 * Writes one line at a time and never fails. A write to a full pipe waits in a
 * thread of the pool that the whole process shares, so a line that comes in
 * the meantime is dropped.
 */
export function createLineWriter(
  write: (line: string) => Promise<unknown>,
): (text: string) => Promise<void> {
  let waiting = false;
  return async (text) => {
    if (waiting) return;
    waiting = true;
    try {
      await write(`${text}\n`);
    } catch {
      // A log that takes no more output must not stop the watch.
    } finally {
      waiting = false;
    }
  };
}
