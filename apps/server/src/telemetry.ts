/**
 * The one port between the server and an optional telemetry platform.
 *
 * The server reports a fault, a job check-in or a metric here and never
 * imports a vendor SDK. With no adapter, each call does nothing, which is
 * the state of every installation that sets no telemetry setting.
 */
import type { LogContext } from '@notesapp/logging';

/** The scheduled work that reports its runs to a monitor. */
export type MonitoredJob = 'core-maintenance';

/** The state of one run of a monitored job. */
export type CheckInStatus = 'in_progress' | 'ok' | 'error';

/** Attributes of one metric. Each value has a closed set. */
export type MetricAttributes = Readonly<Record<string, string>>;

/** The calls that an adapter implements. */
export type Telemetry = {
  /** A server fault that the client saw as an internal error. */
  readonly reportFault: (error: unknown, context: LogContext) => void;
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
};

const off: Telemetry = {
  reportFault: () => {},
  checkIn: () => undefined,
  count: () => {},
  gauge: () => {},
  distribution: () => {},
};

let current: Telemetry = off;

/** Sets the adapter of this process, or `null` for none. */
export function setTelemetry(adapter: Telemetry | null): void {
  current = adapter ?? off;
}

/** The adapter of this process. */
export function telemetry(): Telemetry {
  return current;
}
