/**
 * The one browser transport of the first-party ingest (`POST /api/ingest`).
 *
 * A feature pushes items, and the transport sends them in typed batches
 * through the generated client. It bounds the queue, the items of a batch
 * and the bytes of a batch, so a batch always fits the body limit of the
 * route. A failed batch waits and goes again on its own, with the same
 * items, a few times, and a 429 answer waits as long as its `Retry-After`
 * says. The wait holds for beacons too. A batch that is sending or waiting
 * keeps its place in the bound of the queue. A 404 answer means that the
 * operator turned the kind off, so the transport stops and drops what it
 * holds. When the page hides, the rest goes as a beacon, because a closing
 * page cannot wait for an answer.
 *
 * Product analytics uses it first. Another kind of batch, such as client
 * logs, uses it with its own `toBatch`.
 */
import { ingestClientBatchBeacon } from './generated/beacons.gen.ts';
import { ingestClientBatch } from './generated/later.gen.ts';
import type { IngestClientBatchData } from './generated/types.gen.ts';

/** One batch of the ingest route, of any kind. */
export type IngestBatch = IngestClientBatchData['body'];

/** What one try to send a batch gave. */
export type SendOutcome =
  | { readonly kind: 'sent' }
  /** The server or the network failed. `waitMs` is the asked wait, if any. */
  | { readonly kind: 'retry'; readonly waitMs: number | null }
  /** The server refused the batch, so sending it again cannot help. */
  | { readonly kind: 'refused' }
  /** The operator turned this kind of data off. */
  | { readonly kind: 'off' };

export type DropReason =
  'queue_full' | 'too_large' | 'refused' | 'failed' | 'off' | 'cleared';

export type IngestTransportOptions<T> = {
  /** Builds the batch of the given items. */
  readonly toBatch: (items: readonly T[]) => IngestBatch;
  readonly maxItems?: number;
  /** The largest body of one batch, in bytes, below the route limit. */
  readonly maxBytes?: number;
  readonly maxQueue?: number;
  readonly flushIntervalMs?: number;
  readonly maxAttempts?: number;
  readonly send?: (batch: IngestBatch) => Promise<SendOutcome>;
  readonly beacon?: (batch: IngestBatch) => boolean;
  readonly now?: () => number;
  readonly schedule?: (run: () => void, ms: number) => () => void;
  /** Hears each drop, so a feature can count it. It must not throw. */
  readonly onDrop?: (reason: DropReason, count: number) => void;
};

export type IngestTransport<T> = {
  push(item: T): void;
  /** Sends what is queued now. It never rejects. */
  flush(): Promise<void>;
  /** Sends what is queued as beacons, for a page that hides. */
  flushWithBeacon(): void;
  /** Drops what waits and keeps the transport running. */
  clear(): void;
  /** Stops the timer and drops what is queued. */
  stop(): void;
  readonly stopped: boolean;
};

/** The body limit of the route is 32 KiB, so this leaves room for headers. */
export const defaultIngestBytes = 30_000;

const encoder = new TextEncoder();

function bytesOf(batch: IngestBatch): number {
  return encoder.encode(JSON.stringify(batch)).length;
}

function retryAfterMs(value: string | null, now: number): number | null {
  if (value === null || value.trim() === '') return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

/** Sends one batch through the generated client and reads the answer. */
export async function sendIngestBatch(
  batch: IngestBatch,
  now: () => number = Date.now,
): Promise<SendOutcome> {
  let status: number;
  let retryAfter: string | null;
  try {
    const { response } = await ingestClientBatch({ body: batch });
    if (response === undefined) return { kind: 'retry', waitMs: null };
    status = response.status;
    retryAfter = response.headers.get('retry-after');
  } catch {
    return { kind: 'retry', waitMs: null };
  }
  return readIngestAnswer(status, retryAfter, now());
}

/** What an answer of the ingest route means for the batch it carried. */
export function readIngestAnswer(
  status: number,
  retryAfter: string | null,
  now: number,
): SendOutcome {
  if (status >= 200 && status < 300) return { kind: 'sent' };
  if (status === 404) return { kind: 'off' };
  if (status === 429 || status >= 500)
    return { kind: 'retry', waitMs: retryAfterMs(retryAfter, now) };
  return { kind: 'refused' };
}

function defaultSchedule(run: () => void, ms: number): () => void {
  const timer = setTimeout(run, ms);
  return () => {
    clearTimeout(timer);
  };
}

export function createIngestTransport<T>(
  options: IngestTransportOptions<T>,
): IngestTransport<T> {
  const maxItems = options.maxItems ?? 50;
  const maxBytes = options.maxBytes ?? defaultIngestBytes;
  const maxQueue = options.maxQueue ?? 500;
  const intervalMs = options.flushIntervalMs ?? 10_000;
  const maxAttempts = options.maxAttempts ?? 3;
  const now = options.now ?? Date.now;
  const send = options.send ?? ((batch) => sendIngestBatch(batch, now));
  const beacon = options.beacon ?? ingestClientBatchBeacon;
  const schedule = options.schedule ?? defaultSchedule;
  const queue: T[] = [];
  /** The batch that failed and goes again alone, with its failed tries. */
  let retry: {
    readonly items: readonly T[];
    readonly batch: IngestBatch;
    readonly attempts: number;
  } | null = null;
  /** The items of the batch that is sending now. */
  let sending = 0;
  /**
   * Goes up on each `clear`. A batch that was sending when it changed is
   * dropped when its answer comes, so it can never come back for a retry.
   */
  let generation = 0;
  let pausedUntil = 0;
  let stopped = false;
  let running: Promise<void> | null = null;
  let cancelTimer: (() => void) | null = null;

  function drop(reason: DropReason, count: number): void {
    if (count === 0) return;
    try {
      options.onDrop?.(reason, count);
    } catch {
      // A listener that fails must not stop the transport.
    }
  }

  /** The longest head of the queue that fits one batch. */
  function takeBatch(): { items: T[]; batch: IngestBatch } | null {
    while (queue.length > 0) {
      let count = Math.min(queue.length, maxItems);
      let batch = options.toBatch(queue.slice(0, count));
      while (count > 1 && bytesOf(batch) > maxBytes) {
        count = Math.max(1, Math.floor(count / 2));
        batch = options.toBatch(queue.slice(0, count));
      }
      if (bytesOf(batch) <= maxBytes)
        return { items: queue.splice(0, count), batch };
      queue.shift();
      drop('too_large', 1);
    }
    return null;
  }

  /** Every item that the transport holds: queued, sending, or to retry. */
  function held(): number {
    return queue.length + sending + (retry?.items.length ?? 0);
  }

  /** The batch to send next: the batch to retry first, then the queue. */
  function takeNext(): {
    readonly items: readonly T[];
    readonly batch: IngestBatch;
    readonly attempts: number;
  } | null {
    if (retry !== null) {
      const next = retry;
      retry = null;
      return next;
    }
    const next = takeBatch();
    return next === null ? null : { ...next, attempts: 0 };
  }

  function stop(): void {
    stopped = true;
    cancelTimer?.();
    cancelTimer = null;
    queue.length = 0;
    retry = null;
  }

  function arm(ms: number): void {
    if (
      stopped ||
      cancelTimer !== null ||
      (queue.length === 0 && retry === null)
    )
      return;
    cancelTimer = schedule(() => {
      cancelTimer = null;
      void flush();
    }, ms);
  }

  async function flushOnce(): Promise<void> {
    while (!stopped && now() >= pausedUntil) {
      const next = takeNext();
      if (next === null) return;
      let outcome: SendOutcome;
      const sentIn = generation;
      sending = next.items.length;
      try {
        outcome = await send(next.batch);
      } catch {
        outcome = { kind: 'retry', waitMs: null };
      } finally {
        sending = 0;
      }
      if (stopped) return;
      if (sentIn !== generation) {
        if (outcome.kind !== 'sent') drop('cleared', next.items.length);
        continue;
      }
      if (outcome.kind === 'sent') continue;
      if (outcome.kind === 'off') {
        drop('off', next.items.length + held());
        stop();
        return;
      }
      if (outcome.kind === 'refused') {
        drop('refused', next.items.length);
        continue;
      }
      const attempts = next.attempts + 1;
      if (attempts >= maxAttempts) drop('failed', next.items.length);
      else retry = { items: next.items, batch: next.batch, attempts };
      // Each failed try waits twice as long as the one before, up to five
      // minutes, unless the server asked for a wait.
      pausedUntil =
        now() +
        (outcome.waitMs ?? Math.min(300_000, intervalMs * 2 ** attempts));
      return;
    }
  }

  function flush(): Promise<void> {
    running ??= flushOnce().finally(() => {
      running = null;
      cancelTimer?.();
      cancelTimer = null;
      arm(Math.max(intervalMs, pausedUntil - now()));
    });
    return running;
  }

  return {
    push(item): void {
      if (stopped) return;
      if (held() >= maxQueue) {
        drop('queue_full', 1);
        return;
      }
      queue.push(item);
      if (queue.length >= maxItems && running === null) void flush();
      else arm(intervalMs);
    },
    flush,
    flushWithBeacon(): void {
      if (stopped || now() < pausedUntil) return;
      cancelTimer?.();
      cancelTimer = null;
      for (let next = takeNext(); next !== null; next = takeNext()) {
        if (!beacon(next.batch)) {
          if (next.attempts > 0) retry = next;
          else queue.unshift(...next.items);
          arm(intervalMs);
          return;
        }
      }
    },
    clear(): void {
      generation += 1;
      drop('cleared', queue.length + (retry?.items.length ?? 0));
      queue.length = 0;
      retry = null;
      cancelTimer?.();
      cancelTimer = null;
    },
    stop,
    get stopped(): boolean {
      return stopped;
    },
  };
}

/** The part of a document that tells when the page hides. */
export type PageVisibility = {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
};

/**
 * Sends the rest of a transport as beacons each time the page hides. A
 * hidden page can close with no other event, so `visibilitychange` is the
 * last event that a page can trust. It answers the call that stops the
 * watch.
 */
export function flushWhenHidden(
  transport: Pick<IngestTransport<unknown>, 'flushWithBeacon'>,
  page: PageVisibility,
): () => void {
  const listener = (): void => {
    if (page.visibilityState === 'hidden') transport.flushWithBeacon();
  };
  page.addEventListener('visibilitychange', listener);
  return () => {
    page.removeEventListener('visibilitychange', listener);
  };
}
