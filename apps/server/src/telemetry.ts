/**
 * The one port between the server and an optional telemetry platform.
 *
 * The server reports a fault, a job check-in or a metric here and never
 * imports a vendor SDK. With no adapter, each call does nothing, which is
 * the state of every installation that sets no telemetry setting.
 */
import type { LogContext } from '@tidynotebook/logging';

/** The scheduled work that reports its runs to a monitor. */
export type MonitoredJob = 'core-maintenance';

/** The state of one run of a monitored job. */
export type CheckInStatus = 'in_progress' | 'ok' | 'error';

/** Attributes of one metric. Each value has a closed set. */
export type MetricAttributes = Readonly<Record<string, string>>;

/** The request of a fault, by its route template and never by its path. */
export type FaultRequest = {
  readonly method: string;
  readonly route: string;
};

/** The calls that an adapter implements. */
export type Telemetry = {
  /** A server fault that the client saw as an internal error. */
  readonly reportFault: (
    error: unknown,
    context: LogContext,
    request?: FaultRequest,
  ) => void;
  /** One state of one run. The start returns the id that the end repeats. */
  readonly checkIn: (
    job: MonitoredJob,
    status: CheckInStatus,
    runId?: string,
  ) => string | undefined;
  readonly count: (
    name: string,
    value: number,
    attributes: MetricAttributes,
  ) => void;
  readonly gauge: (
    name: string,
    value: number,
    attributes: MetricAttributes,
  ) => void;
  readonly distribution: (
    name: string,
    value: number,
    unit: 'millisecond' | 'none',
    attributes: MetricAttributes,
  ) => void;
  /**
   * Removes a header from the copy of the current request that the adapter
   * keeps, so a secret that the server removed does not stay in memory.
   */
  readonly forgetRequestHeader: (name: string) => void;
  /** Sends what is pending inside a deadline and then drops the rest. */
  readonly close: () => Promise<void>;
};

const off: Telemetry = {
  reportFault: () => {},
  checkIn: () => undefined,
  count: () => {},
  gauge: () => {},
  distribution: () => {},
  forgetRequestHeader: () => {},
  close: async () => {},
};

let current: Telemetry = off;

// Telemetry is optional, so a failure of the adapter must never fail the
// request or the job that reports through it.
function contained<Args extends unknown[], Result>(
  call: (...args: Args) => Result,
  fallback: Result,
): (...args: Args) => Result {
  return (...args) => {
    try {
      return call(...args);
    } catch {
      return fallback;
    }
  };
}

/** Sets the adapter of this process, or `null` for none. */
export function setTelemetry(adapter: Telemetry | null): void {
  current =
    adapter === null
      ? off
      : {
          reportFault: contained(adapter.reportFault, undefined),
          checkIn: contained(adapter.checkIn, undefined),
          count: contained(adapter.count, undefined),
          gauge: contained(adapter.gauge, undefined),
          distribution: contained(adapter.distribution, undefined),
          forgetRequestHeader: contained(
            adapter.forgetRequestHeader,
            undefined,
          ),
          close: async () => {
            try {
              await adapter.close();
            } catch {
              // The process stops anyway, and stdout holds every record.
            }
          },
        };
}

/** The adapter of this process. */
export function telemetry(): Telemetry {
  return current;
}
