import type { LiveConnection, LiveRooms } from './live-rooms/state.ts';
import { liveBounds } from './live-bounds.ts';
/**
 * The sync notice gateway of one server process.
 *
 * The gateway admits a stream after the upgrade passed the identity and the
 * contract checks, binds it to its session and account, and replaces its
 * subscription set on each subscribe message. A hint of the listener marks a
 * workspace as changed. Before each outbound batch the gateway asks which
 * workspaces the session may still read, and it never caches that answer.
 *
 * Every piece of work of one stream runs in one queue, so a subscription set
 * and a batch never interleave. A hint only marks work, and one queued batch
 * takes every mark, so a burst of commits costs one access check. A stream
 * that breaks a bound stops, and the client reads the feed on its own
 * schedule. Notices are hints: a missed one costs time, not data.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import {
  assertMessageHandlers,
  checkServerMessage,
  findChannel,
  readClientMessage,
} from '@tidynotebook/api-contract';
import {
  emptySubscription,
  noticeBatch,
  replaceSubscription,
  type NoticeSubscription,
} from '@tidynotebook/core';
import type { StreamSocket } from '../plugins/websocket.ts';
import type { NoticeBounds } from './bounds.ts';
import { createStreamSlots, type SlotClaim } from './stream-slots.ts';

/** The shared state that the gateway reads and writes. */
export type GatewayStores = {
  readonly noticeAccess: (
    sessionId: string,
    accountId: string,
  ) => Promise<readonly string[] | null>;
  readonly reserveStream: (
    id: string,
    accountId: string,
    tabId: string | null,
    ttlMs: number,
    limit: number,
  ) => Promise<boolean>;
  readonly renewStream: (id: string, ttlMs: number) => Promise<boolean>;
  readonly releaseStream: (id: string) => Promise<void>;
};

/** One hint of the listener. */
export type GatewayHint =
  | { readonly kind: 'workspace'; readonly workspaceId: string }
  | { readonly kind: 'session'; readonly sessionId: string }
  | { readonly kind: 'account'; readonly accountId: string };

/** Opens the listener of the process with the events of the gateway. */
export type GatewayListenerFactory = (events: {
  readonly onHint: (hint: GatewayHint) => void;
  readonly onLost: () => void;
  readonly onListening: () => void;
}) => {
  readonly listening: () => boolean;
  readonly close: () => Promise<void>;
};

/** Why an upgrade is refused. The reason reaches the log, not the client. */
export type AdmissionRefusal =
  | 'draining'
  | 'listener'
  | 'process_limit'
  | 'account_limit'
  | 'replaced'
  | 'store_unavailable';

/** Why a stream stops. Each one but the last two is a stop message. */
type StopReason =
  | 'session_ended'
  | 'malformed'
  | 'draining'
  | 'overloaded'
  | 'unavailable'
  | 'client_closed'
  | 'heartbeat';

/** The close code of each stop. */
const closeCodes: Readonly<Record<StopReason, number>> = {
  session_ended: 1000,
  malformed: 1008,
  draining: 1001,
  overloaded: 1013,
  unavailable: 1013,
  client_closed: 1000,
  heartbeat: 1001,
};

/** What the gateway writes to the log: a reason, never an identifier. */
export type GatewayLog = {
  readonly opened: () => void;
  readonly closed: (reason: string) => void;
  readonly refused: (reason: string) => void;
  readonly listenerLost: () => void;
  readonly listenerRestored: () => void;
};

type StreamBinding = {
  readonly accountId: string;
  readonly sessionId: string;
  readonly tabId?: string | null;
  readonly name?: string;
};

/** The gateway of one process. */
export type NoticeGateway = {
  /** Opens the listener and starts the timers. */
  readonly start: () => void;
  /** The subprotocols that a client may open now. */
  readonly offered: () => readonly string[];
  /** Admits one upgrade of a verified session, or names the refusal. */
  readonly admit: (
    binding: StreamBinding,
  ) => Promise<
    | { readonly ok: true; readonly open: (socket: StreamSocket) => void }
    | { readonly ok: false; readonly reason: AdmissionRefusal }
  >;
  /** Stops every stream and refuses new ones. */
  readonly drain: () => Promise<void>;
  /** Drains, then closes the listener and the timers. */
  readonly close: () => Promise<void>;
  /** The number of open streams. */
  readonly streamCount: () => number;
  /**
   * Checks the access of every stream and tells each client to read its
   * account again, for a change that concerns every account.
   */
  readonly accountsChanged: () => void;
};

/** One open stream. */
type Stream = {
  readonly socket: StreamSocket;
  readonly live: LiveConnection;
  liveTokens: number;
  liveAt: number;
  livePending: number;
  readonly accountId: string;
  readonly sessionId: string;
  readonly reservationId: string;
  readonly slotKey: string;
  subscription: NoticeSubscription;
  changed: Set<string>;
  /** The account of the stream changed, so the next batch says so. */
  accountChanged: boolean;
  batchQueued: boolean;
  work: Promise<void>;
  sent: number[];
  awaitingPong: boolean;
  renewing: boolean;
  expiryTimer?: NodeJS.Timeout;
  closed: boolean;
  /**
   * Runs a call in the context of the request that opened the stream. A
   * timer, a listener or another stream can stop this one, and its record
   * names this stream's request.
   */
  readonly inScope: <T>(run: () => T) => T;
};

const channel = findChannel('syncNotices');
if (channel === undefined)
  throw new Error('The contract has no syncNotices channel.');
const subprotocol = channel.subprotocol;

/** The generation and the set of a subscribe message that the contract read. */
function readSubscribe(
  message: Readonly<Record<string, unknown>>,
): { generation: number; workspaceIds: string[] } | null {
  const { generation, workspaceIds } = message;
  if (typeof generation !== 'number' || !Array.isArray(workspaceIds))
    return null;
  const ids = workspaceIds.filter((id): id is string => typeof id === 'string');
  return ids.length === workspaceIds.length
    ? { generation, workspaceIds: ids }
    : null;
}

/** Tells a client to read every workspace of its set. */
function reconcile({ generation }: NoticeSubscription) {
  return { kind: 'reconcile', generation };
}

/** The messages of one batch. A restored set is read as a whole. */
function batchMessages(batch: ReturnType<typeof noticeBatch>) {
  const { generation } = batch.subscription;
  return batch.restored
    ? [reconcile(batch.subscription)]
    : batch.notify.map((workspaceId) => ({
        kind: 'changed',
        generation,
        workspaceId,
      }));
}

/** Counts one live message of a stream, or refuses one above its bounds. */
function takeLiveMessage(stream: Stream): boolean {
  const now = Date.now();
  stream.liveTokens = Math.min(
    liveBounds.messageBurst,
    stream.liveTokens +
      ((now - stream.liveAt) * liveBounds.messagesPerSecond) / 1000,
  );
  stream.liveAt = now;
  if (
    stream.liveTokens < 1 ||
    stream.livePending >= liveBounds.pendingPerConnection
  )
    return false;
  stream.liveTokens -= 1;
  return true;
}

/** Builds the gateway of one process. */
export function createNoticeGateway(options: {
  readonly stores: GatewayStores;
  readonly listener: GatewayListenerFactory;
  readonly bounds: NoticeBounds;
  readonly log: GatewayLog;
  readonly live?: LiveRooms;
}): NoticeGateway {
  const { stores, bounds, log } = options;
  // The gateway is built outside every request. The shared listener reports
  // in this context, so a record of it names no request.
  const inGateway = AsyncLocalStorage.snapshot();
  const streams = new Set<Stream>();
  const slots = createStreamSlots<Stream>(bounds.streamsPerProcess);
  const byWorkspace = new Map<string, Set<Stream>>();
  let draining = false;
  let gap = false;
  let graceTimer: NodeJS.Timeout | null = null;
  let listener: ReturnType<GatewayListenerFactory> | null = null;
  const timers: NodeJS.Timeout[] = [];

  // Each message that a client can send has its handler here, and the
  // contract check stops the start when one is missing or unknown.
  const liveHandler =
    (kind: string) =>
    (stream: Stream, message: Readonly<Record<string, unknown>>): void => {
      if (options.live === undefined) return;
      if (!takeLiveMessage(stream)) {
        stop(stream, 'overloaded');
        return;
      }
      stream.livePending += 1;
      enqueue(stream, async () => {
        try {
          await options.live?.handle(stream.live, kind, message);
        } finally {
          stream.livePending -= 1;
        }
      });
    };
  const handlers = {
    joinNote: liveHandler('joinNote'),
    leaveNote: liveHandler('leaveNote'),
    sendNoteSync: liveHandler('sendNoteSync'),
    sendNoteAwareness: liveHandler('sendNoteAwareness'),
    watchWorkspacePresence: liveHandler('watchWorkspacePresence'),
    subscribe: (stream: Stream, message: Readonly<Record<string, unknown>>) => {
      const request = readSubscribe(message);
      if (request === null) {
        stop(stream, 'malformed');
        return;
      }
      enqueue(stream, async () => {
        const readable = await access(stream);
        if (readable === null) return;
        const decision = replaceSubscription(
          stream.subscription,
          request,
          readable,
        );
        if (!decision.ok) {
          send(stream, {
            kind: 'refused',
            generation: request.generation,
            reason: decision.reason,
          });
          return;
        }
        // The set is registered before the client hears that it was
        // accepted, so a commit after the answer always sends a notice.
        setSubscription(stream, decision.subscription);
        send(stream, { kind: 'subscribed', generation: request.generation });
      });
    },
  } as const;
  assertMessageHandlers('syncNotices', Object.keys(handlers));

  const every = (ms: number, run: () => void): void => {
    const timer = setInterval(run, ms);
    timer.unref();
    timers.push(timer);
  };

  /** Writes one checked message. A defect in it ends the stream. */
  const write = (stream: Stream, message: Record<string, unknown>): boolean => {
    if (checkServerMessage('syncNotices', message) !== null) {
      stream.inScope(() => {
        log.closed('invalid_message');
      });
      stream.socket.terminate();
      finish(stream, 'unavailable');
      return false;
    }
    stream.socket.send(JSON.stringify(message));
    return true;
  };

  /** Sends one message of an open stream and holds the buffer bound. */
  const send = (stream: Stream, message: Record<string, unknown>): void => {
    if (stream.closed || !write(stream, message)) return;
    if (stream.socket.bufferedBytes() > bounds.maxBufferedBytes)
      stop(stream, 'overloaded');
  };

  /** Runs one piece of work of a stream after the pieces before it. */
  const enqueue = (stream: Stream, task: () => Promise<void>): void => {
    stream.work = stream.work.then(async () => {
      if (stream.closed) return;
      try {
        await task();
      } catch {
        // A check that cannot complete sends nothing and stops the stream.
        stop(stream, 'unavailable');
      }
    });
  };

  /** The readable workspaces of a stream, or null after it stopped. */
  const access = async (stream: Stream): Promise<readonly string[] | null> => {
    const readable = await stores.noticeAccess(
      stream.sessionId,
      stream.accountId,
    );
    if (stream.closed) return null;
    if (readable === null) {
      stop(stream, 'session_ended');
      return null;
    }
    return readable;
  };

  const setSubscription = (stream: Stream, next: NoticeSubscription): void => {
    for (const id of stream.subscription.workspaceIds)
      if (!next.workspaceIds.has(id)) byWorkspace.get(id)?.delete(stream);
    for (const id of next.workspaceIds) {
      const set = byWorkspace.get(id) ?? new Set<Stream>();
      set.add(stream);
      byWorkspace.set(id, set);
    }
    stream.subscription = next;
  };

  /** Queues one batch of a stream, unless one is queued already. */
  const queueBatch = (stream: Stream): void => {
    if (stream.batchQueued || stream.closed) return;
    stream.batchQueued = true;
    enqueue(stream, async () => {
      stream.batchQueued = false;
      const changed = stream.changed;
      stream.changed = new Set();
      const accountChanged = stream.accountChanged;
      stream.accountChanged = false;
      const readable = await access(stream);
      if (readable === null) return;
      const batch = noticeBatch(stream.subscription, changed, readable);
      // The account still reads the stream, so the client reads the account
      // again and sees a lock or an unlock at once. A restored workspace also
      // tells an unlock, because its hint can be lost in a listener gap.
      if (accountChanged || batch.restored) send(stream, { kind: 'account' });
      setSubscription(stream, batch.subscription);
      for (const message of batchMessages(batch)) send(stream, message);
    });
  };

  const release = (reservationId: string): void => {
    void stores.releaseStream(reservationId).catch(() => {
      // The reservation expires on its own.
    });
  };

  /** Removes a stream and gives back its reservation. */
  const finish = (stream: Stream, reason: StopReason | 'replaced'): void => {
    if (!streams.delete(stream)) return;
    slots.leave(stream.slotKey, stream);
    stream.closed = true;
    clearTimeout(stream.expiryTimer);
    options.live?.remove(stream.live);
    for (const id of stream.subscription.workspaceIds)
      byWorkspace.get(id)?.delete(stream);
    // A replacing request can call this, so the release of the reservation
    // and the close record both run in the context of the old stream.
    stream.inScope(() => {
      release(stream.reservationId);
      log.closed(reason);
    });
  };

  /** Stops a stream with its stop message and close code. */
  const stop = (stream: Stream, reason: StopReason): void => {
    if (stream.closed) return;
    // The stream is closed before the stop message goes, so the message is
    // the last one and no bound can stop the stream a second time.
    stream.closed = true;
    if (reason !== 'client_closed' && reason !== 'heartbeat')
      write(stream, { kind: 'stop', reason });
    stream.socket.close(closeCodes[reason]);
    finish(stream, reason);
  };

  const stopAll = (reason: StopReason): void => {
    for (const stream of [...streams]) stop(stream, reason);
  };

  const watchExpiry = (stream: Stream, startedAt: number): void => {
    clearTimeout(stream.expiryTimer);
    // The store sets the expiry at or after the request starts.
    stream.expiryTimer = setTimeout(
      () => stop(stream, 'unavailable'),
      Math.max(0, startedAt + bounds.reservationTtlMs - performance.now()),
    ).unref();
  };

  const onMessage = (stream: Stream, text: string | null): void => {
    if (stream.closed) return;
    if (text === null || Buffer.byteLength(text) > bounds.maxFrameBytes) {
      stop(stream, 'malformed');
      return;
    }
    const read = readClientMessage('syncNotices', text);
    if (!read.ok) {
      stop(stream, 'malformed');
      return;
    }
    if (read.kind === 'subscribe') {
      const now = Date.now();
      stream.sent = stream.sent.filter(
        (at) => now - at < bounds.messageWindowMs,
      );
      stream.sent.push(now);
      if (stream.sent.length > bounds.messagesPerWindow) {
        stop(stream, 'overloaded');
        return;
      }
    }
    handlers[read.kind](stream, read.message);
  };

  const open = (
    binding: StreamBinding,
    reservationId: string,
    slotKey: string,
    claim: SlotClaim<Stream>,
    startedAt: number,
    socket: StreamSocket,
  ): void => {
    const stream: Stream = {
      inScope: AsyncLocalStorage.snapshot(),
      socket,
      live: {
        accountId: binding.accountId,
        sessionId: binding.sessionId,
        name: binding.name ?? 'Member',
        emit: (message) => send(stream, message),
      },
      liveAt: Date.now(),
      livePending: 0,
      liveTokens: liveBounds.messageBurst,
      accountId: binding.accountId,
      sessionId: binding.sessionId,
      reservationId,
      slotKey,
      subscription: emptySubscription,
      changed: new Set(),
      accountChanged: false,
      batchQueued: false,
      work: Promise.resolve(),
      sent: [],
      awaitingPong: false,
      renewing: false,
      closed: false,
    };
    streams.add(stream);
    claim.hold(stream);
    watchExpiry(stream, startedAt);
    socket.onMessage((text) => {
      onMessage(stream, text);
    });
    socket.onPong(() => {
      if (stream.closed || !socket.isOpen() || !stream.awaitingPong) return;
      stream.awaitingPong = false;
      if (stream.renewing) return;
      stream.renewing = true;
      const startedAt = performance.now();
      void stores
        .renewStream(stream.reservationId, bounds.reservationTtlMs)
        .then(
          (renewed) => {
            stream.renewing = false;
            if (!renewed) stop(stream, 'unavailable');
            else if (!stream.closed) watchExpiry(stream, startedAt);
          },
          () => {
            stop(stream, 'unavailable');
          },
        );
    });
    socket.onClose(() => {
      finish(stream, 'client_closed');
    });
    log.opened();
    send(stream, {
      kind: 'ready',
      accountId: binding.accountId,
      ...(options.live === undefined ? {} : { liveNotes: true }),
    });
  };

  const recheckAll = (): void => {
    for (const stream of streams) {
      queueBatch(stream);
      enqueue(stream, async () => {
        await options.live?.recheck(stream.live);
      });
    }
  };

  const accountsChanged = (): void => {
    for (const stream of streams) stream.accountChanged = true;
    recheckAll();
  };

  const onHint = (hint: GatewayHint): void => {
    if (hint.kind === 'workspace') {
      options.live?.refreshWorkspace?.(hint.workspaceId);
      for (const stream of byWorkspace.get(hint.workspaceId) ?? []) {
        stream.changed.add(hint.workspaceId);
        queueBatch(stream);
      }
      return;
    }
    // A session or an account changed, so each of its streams checks its
    // access again with no changed workspace.
    for (const stream of streams)
      if (hint.kind === 'session' && stream.sessionId === hint.sessionId) {
        enqueue(stream, async () => {
          await options.live?.recheck(stream.live);
        });
        queueBatch(stream);
      } else if (
        hint.kind === 'account' &&
        stream.accountId === hint.accountId
      ) {
        stream.accountChanged = true;
        enqueue(stream, async () => {
          await options.live?.recheck(stream.live);
        });
        queueBatch(stream);
      }
  };

  const onLost = (): void => {
    inGateway(() => {
      log.listenerLost();
    });
    options.live?.reset();
    gap = true;
    if (graceTimer !== null) return;
    graceTimer = setTimeout(() => {
      graceTimer = null;
      if (listener?.listening() !== true) stopAll('unavailable');
    }, bounds.listenerGraceMs);
    graceTimer.unref();
  };

  const onListening = (): void => {
    if (!gap) return;
    gap = false;
    inGateway(() => {
      log.listenerRestored();
    });
    if (graceTimer !== null) clearTimeout(graceTimer);
    graceTimer = null;
    // Hints could be missed in the gap, so every stream with a set reads
    // every workspace of it.
    for (const stream of streams)
      if (stream.subscription.generation > 0)
        send(stream, reconcile(stream.subscription));
    // A lock or an unlock could be missed too, also by a stream that opened
    // while the account was locked and so has no set.
    accountsChanged();
  };

  const drain = async (): Promise<void> => {
    draining = true;
    const open = [...streams];
    stopAll('draining');
    await Promise.race([
      Promise.all(open.map((stream) => stream.work)),
      new Promise((resolve) => {
        setTimeout(resolve, bounds.drainMs).unref();
      }),
    ]);
  };

  return {
    start: () => {
      if (listener !== null) return;
      listener = options.listener({ onHint, onLost, onListening });
      every(bounds.heartbeatMs, () => {
        for (const stream of streams) {
          if (!stream.socket.isOpen() || stream.awaitingPong) {
            finish(stream, stream.awaitingPong ? 'heartbeat' : 'client_closed');
            stream.socket.terminate();
            continue;
          }
          stream.awaitingPong = true;
          stream.socket.ping();
        }
      });
      every(bounds.accessCheckMs, recheckAll);
    },

    offered: () =>
      !draining && listener?.listening() === true ? [subprotocol] : [],

    admit: async (binding) => {
      const refuse = (
        reason: AdmissionRefusal,
      ): { readonly ok: false; readonly reason: AdmissionRefusal } => {
        log.refused(reason);
        return { ok: false, reason };
      };
      if (draining) return refuse('draining');
      if (listener?.listening() !== true) return refuse('listener');
      const reservationId = randomUUID();
      const slotKey =
        binding.tabId == null
          ? reservationId
          : `${binding.accountId}:${binding.tabId}`;
      const claim = slots.claim(slotKey);
      if (claim === null) return refuse('process_limit');
      let admitted = false;
      try {
        const startedAt = performance.now();
        const reserved = await stores.reserveStream(
          reservationId,
          binding.accountId,
          binding.tabId ?? null,
          bounds.reservationTtlMs,
          bounds.streamsPerAccount,
        );
        if (claim.lost()) {
          if (reserved) release(reservationId);
          return refuse('replaced');
        }
        if (!reserved) return refuse('account_limit');
        // Another process discovers its replacement when it renews on Pong.
        const replaced = claim.current();
        if (replaced !== null) {
          finish(replaced, 'replaced');
          replaced.socket.terminate();
        }
        admitted = true;
        let settled = false;
        const giveUp = (): void => {
          if (settled) return;
          settled = true;
          clearTimeout(deadline);
          claim.settle();
          release(reservationId);
        };
        const deadline = setTimeout(giveUp, bounds.openDeadlineMs);
        deadline.unref();
        claim.onLost(giveUp);
        return {
          ok: true,
          open: (socket) => {
            if (settled) {
              socket.close(closeCodes.draining);
              return;
            }
            settled = true;
            clearTimeout(deadline);
            if (draining || !socket.isOpen()) {
              claim.settle();
              release(reservationId);
              socket.close(closeCodes.draining);
              return;
            }
            open(binding, reservationId, slotKey, claim, startedAt, socket);
            claim.settle();
          },
        };
      } catch {
        return refuse('store_unavailable');
      } finally {
        if (!admitted) claim.settle();
      }
    },

    drain,

    accountsChanged,

    close: async () => {
      await drain();
      for (const timer of timers) clearInterval(timer);
      timers.length = 0;
      if (graceTimer !== null) clearTimeout(graceTimer);
      graceTimer = null;
      await listener?.close();
      listener = null;
    },

    streamCount: () => streams.size,
  };
}
