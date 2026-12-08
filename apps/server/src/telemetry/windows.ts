/**
 * The request window and the container share of the Sentry adapter.
 *
 * A monitor of a ratio or a percentile over a few requests alarms on one
 * slow or failed request. Each window sends its gauges only when it holds
 * enough requests, so a quiet minute sends no value.
 */
import { readFile } from 'node:fs/promises';

/** The gauges of one request window. */
export type RequestGauges = {
  readonly requests: number;
  readonly failureRatio: number;
  readonly durationP95Ms: number;
};

/** The highest number of durations that one window keeps. */
const durationLimit = 10_000;

/**
 * Collects the requests of one window. `take` answers the gauges and starts
 * the next window, or answers `null` below `minimum` requests.
 */
export function createRequestWindow(minimum: number): {
  readonly add: (status: number, durationMs: number) => void;
  readonly take: () => RequestGauges | null;
} {
  let requests = 0;
  let failures = 0;
  let durations: number[] = [];
  return {
    add: (status, durationMs) => {
      requests += 1;
      if (status >= 500) failures += 1;
      if (durations.length < durationLimit) durations.push(durationMs);
    },
    take: () => {
      const window = { requests, failures, durations };
      requests = 0;
      failures = 0;
      durations = [];
      if (window.requests < minimum) return null;
      const sorted = window.durations.toSorted((left, right) => left - right);
      const rank = Math.max(0, Math.ceil(sorted.length * 0.95) - 1);
      return {
        requests: window.requests,
        failureRatio: window.failures / window.requests,
        durationP95Ms: sorted[rank] ?? 0,
      };
    },
  };
}

/** The files of the cgroup (version 2) of the process. */
export type CgroupFiles = {
  readonly read: (name: string) => Promise<string | null>;
};

/** The cgroup of this process. A missing file, such as on a workstation, is `null`. */
export const processCgroup: CgroupFiles = {
  read: (name) => readFile(`/sys/fs/cgroup/${name}`, 'utf8').catch(() => null),
};

/** One reading of the CPU time of the cgroup. */
export type CpuReading = {
  readonly usageMicros: number;
  readonly atMillis: number;
};

function cpuCores(text: string | null): number | null {
  const [quota, period] = (text ?? '').trim().split(/\s+/);
  if (quota === undefined || period === undefined || quota === 'max')
    return null;
  const cores = Number(quota) / Number(period);
  return Number.isFinite(cores) && cores > 0 ? cores : null;
}

/**
 * The larger of the CPU and the memory share of the container limits, and
 * the CPU reading for the next call. With no limit, the share is `null`.
 */
export async function containerSaturation(
  files: CgroupFiles,
  last: CpuReading | null,
  nowMillis: number,
): Promise<{
  readonly reading: CpuReading | null;
  readonly ratio: number | null;
}> {
  const [stat, cpuMax, current, memoryMax] = await Promise.all([
    files.read('cpu.stat'),
    files.read('cpu.max'),
    files.read('memory.current'),
    files.read('memory.max'),
  ]);
  const shares: number[] = [];
  const used = Number((current ?? '').trim());
  const limit = Number((memoryMax ?? '').trim());
  if (
    current !== null &&
    Number.isFinite(used) &&
    Number.isFinite(limit) &&
    limit > 0
  )
    shares.push(used / limit);
  const usage = /^usage_usec (\d+)$/m.exec(stat ?? '')?.[1];
  const reading =
    usage === undefined
      ? null
      : { usageMicros: Number(usage), atMillis: nowMillis };
  const cores = cpuCores(cpuMax);
  if (
    reading !== null &&
    last !== null &&
    cores !== null &&
    nowMillis > last.atMillis
  )
    shares.push(
      Math.max(
        0,
        (reading.usageMicros - last.usageMicros) /
          ((nowMillis - last.atMillis) * 1000 * cores),
      ),
    );
  return { reading, ratio: shares.length === 0 ? null : Math.max(...shares) };
}
