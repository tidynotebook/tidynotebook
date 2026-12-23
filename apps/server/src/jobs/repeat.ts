/** The timers of the maintenance jobs. */

const hourMs = 60 * 60 * 1000;

/**
 * The delay of the first hourly run after the start. A process often stops
 * before it is one hour old, for example when deploys come close together.
 * If the first run waited for one hour, no process would then run the jobs.
 */
const hourlyFirstRunMs = 60 * 1000;

export type Repeat = {
  /** Starts no other run. A run that started goes on. */
  readonly cancel: () => void;
  readonly running: () => Promise<void> | undefined;
};

/**
 * Runs `work` after the first delay and then at each interval, and never two
 * times at once.
 */
export function repeat(
  work: () => Promise<void>,
  intervalMs: number,
  stopped: () => boolean,
  firstDelayMs = intervalMs,
): Repeat {
  let running: Promise<void> | undefined;
  let interval: ReturnType<typeof setInterval> | undefined;
  const run = () => {
    if (stopped() || running) return;
    running = work().finally(() => {
      running = undefined;
    });
  };
  const first = setTimeout(() => {
    interval = setInterval(run, intervalMs);
    interval.unref();
    run();
  }, firstDelayMs);
  first.unref();
  return {
    cancel: () => {
      clearTimeout(first);
      clearInterval(interval);
    },
    running: () => running,
  };
}

/** Runs `work` soon after the start and then each hour. */
export function repeatHourly(
  work: () => Promise<void>,
  stopped: () => boolean,
): Repeat {
  return repeat(work, hourMs, stopped, hourlyFirstRunMs);
}
