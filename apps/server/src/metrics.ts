/**
 * The metrics of this process in the Prometheus text format.
 *
 * Only the operator listener answers them (see `./operator-listener.ts`).
 * Each label has a closed set of values, so no account, address, note or
 * identifier can become a label, and the number of series has a limit.
 */
import type { NotificationHealth } from '@tidynotebook/core';
import type { RouteGroup } from '@tidynotebook/logging';
import { poolStats, type PoolStats } from '@tidynotebook/storage-server';

export const metricsPath = '/metrics';
export const metricsMediaType = 'text/plain; version=0.0.4; charset=utf-8';

const durationBounds = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10] as const;

/** The reminder health is read each minute, so an older value is not current. */
const remindersMaxAgeMs = 150_000;

type Durations = { readonly buckets: number[]; sum: number; count: number };

type Sample = readonly [
  labels: Readonly<Record<string, string>>,
  value: number,
];

export type MetricSources = {
  readonly liveConnections: () => number;
  readonly pools?: () => readonly PoolStats[];
  readonly now?: () => number;
};

export type Metrics = {
  readonly request: (
    group: RouteGroup,
    status: number,
    durationMs: number,
  ) => void;
  readonly reminders: (health: NotificationHealth) => void;
  readonly render: () => string;
};

function family(
  name: string,
  type: 'counter' | 'gauge',
  help: string,
  samples: readonly Sample[],
): string[] {
  return samples.length === 0
    ? []
    : [
        `# HELP ${name} ${help}`,
        `# TYPE ${name} ${type}`,
        ...samples.map((sample) => line(name, sample)),
      ];
}

function line(name: string, [labels, value]: Sample): string {
  const pairs = Object.entries(labels).map(([key, text]) => `${key}="${text}"`);
  return `${name}${pairs.length === 0 ? '' : `{${pairs.join(',')}}`} ${String(value)}`;
}

function durationLines(durations: ReadonlyMap<RouteGroup, Durations>) {
  const name = 'tidynotebook_http_request_duration_seconds';
  if (durations.size === 0) return [];
  return [
    `# HELP ${name} Time to answer an HTTP request.`,
    `# TYPE ${name} histogram`,
    ...[...durations].flatMap(([group, { buckets, sum, count }]) => [
      ...durationBounds.map((bound, index) =>
        line(`${name}_bucket`, [
          { route_group: group, le: String(bound) },
          buckets[index] ?? 0,
        ]),
      ),
      line(`${name}_bucket`, [{ route_group: group, le: '+Inf' }, count]),
      line(`${name}_sum`, [{ route_group: group }, sum]),
      line(`${name}_count`, [{ route_group: group }, count]),
    ]),
  ];
}

/** Two open pools can have one name, and a series must be unique. */
function poolsByName(pools: readonly PoolStats[]): readonly PoolStats[] {
  const byName = new Map<string, PoolStats>();
  for (const pool of pools) {
    const known = byName.get(pool.name);
    byName.set(pool.name, {
      name: pool.name,
      max: pool.max + (known?.max ?? 0),
      total: pool.total + (known?.total ?? 0),
      idle: pool.idle + (known?.idle ?? 0),
      waiting: pool.waiting + (known?.waiting ?? 0),
    });
  }
  return [...byName.values()];
}

function poolLines(pools: readonly PoolStats[]): string[] {
  return [
    ...family(
      'tidynotebook_db_pool_connections',
      'gauge',
      'Open PostgreSQL connections of a pool.',
      pools.flatMap(({ name, total, idle }): Sample[] => [
        [{ pool: name, state: 'active' }, total - idle],
        [{ pool: name, state: 'idle' }, idle],
      ]),
    ),
    ...family(
      'tidynotebook_db_pool_max_connections',
      'gauge',
      'Connection limit of a pool.',
      pools.map(({ name, max }) => [{ pool: name }, max]),
    ),
    ...family(
      'tidynotebook_db_pool_waiting',
      'gauge',
      'Requests that wait for a connection of a pool.',
      pools.map(({ name, waiting }) => [{ pool: name }, waiting]),
    ),
  ];
}

function reminderLines(health: NotificationHealth): string[] {
  return [
    ...family(
      'tidynotebook_reminder_queue_lag_seconds',
      'gauge',
      'Longest wait of a reminder for its first send, in the last 15 minutes. Same value in each server process.',
      [[{}, health.maxDispatchLagSeconds]],
    ),
    ...family(
      'tidynotebook_reminder_queue_overdue',
      'gauge',
      'Reminders in the queue that are more than 2 minutes late. Same value in each server process.',
      [
        [{ stage: 'schedule' }, health.overdueSchedules],
        [{ stage: 'delivery' }, health.overdueDeliveries],
      ],
    ),
  ];
}

export function createMetrics({
  liveConnections,
  pools = poolStats,
  now = Date.now,
}: MetricSources): Metrics {
  const requests = new Map<string, { sample: Sample[0]; count: number }>();
  const durations = new Map<RouteGroup, Durations>();
  let reminders: { at: number; health: NotificationHealth } | undefined;

  return {
    request: (group, status, durationMs) => {
      const statusClass = `${String(Math.trunc(status / 100))}xx`;
      const key = `${group} ${statusClass}`;
      const counted = requests.get(key) ?? {
        sample: { route_group: group, status_class: statusClass },
        count: 0,
      };
      counted.count += 1;
      requests.set(key, counted);

      const seconds = durationMs / 1000;
      const known = durations.get(group) ?? {
        buckets: durationBounds.map(() => 0),
        sum: 0,
        count: 0,
      };
      durationBounds.forEach((bound, index) => {
        if (seconds <= bound)
          known.buckets[index] = (known.buckets[index] ?? 0) + 1;
      });
      known.sum += seconds;
      known.count += 1;
      durations.set(group, known);
    },
    reminders: (health) => {
      reminders = { at: now(), health };
    },
    render: () =>
      [
        ...family(
          'tidynotebook_http_requests_total',
          'counter',
          'Answered HTTP requests.',
          [...requests.values()].map(({ sample, count }) => [sample, count]),
        ),
        ...durationLines(durations),
        ...poolLines(poolsByName(pools())),
        ...family(
          'tidynotebook_live_connections',
          'gauge',
          'Open live connections of this server process.',
          [[{}, liveConnections()]],
        ),
        ...(reminders !== undefined && now() - reminders.at < remindersMaxAgeMs
          ? reminderLines(reminders.health)
          : []),
        '',
      ].join('\n'),
  };
}
