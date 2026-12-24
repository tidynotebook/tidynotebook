/**
 * The notice coordinator of one account in a tab.
 *
 * The coordinator holds the notice stream while the server offers it.
 * A caller can limit the stream to the tab that holds the lease. It sends the whole
 * subscription set with a newer generation each time the set changes, and it
 * turns what the server sends into wakes of the engines:
 *
 * - An accepted set wakes every engine of the set, so each one reads its feed
 *   from its stored cursor. A commit before the answer is covered by that
 *   read, and a commit after it sends a notice.
 * - A notice of the accepted set wakes its engine. A notice of an older set is
 *   late and changes nothing.
 * - `reconcile` and a refused set wake every engine.
 *
 * A wake only asks for a pass. Only an applied feed page or snapshot moves a
 * cursor, and only a server answer marks a save accepted, so a missed, a
 * repeated or a late notice changes no result. While no set is accepted, the
 * engines read on their own interval, which is the fallback for an old
 * server, a closed stream, and notices that are off.
 *
 * A stream that closes wakes every engine, so each reads soon. It then rests
 * on a short interval for `noticeRecoveryMs`, and on its poll interval after
 * that, until a set is accepted again. The wake waits a random part of
 * `closeWakeSpreadMs`, because a server restart closes the stream of every
 * device at one time.
 *
 * The transport reconnects on its own. `session_ended`, `malformed`, a frame
 * that the client cannot read, and a stream of another account stop the
 * stream for this coordinator: reconnecting would repeat the refusal.
 */
import type { SyncNoticesServerMessage } from '@tidynotebook/api-client';
import type { LeaseKeeper, Schedule } from './lease-keeper.ts';
import {
  maxSubscribedWorkspaces,
  noticeRecoveryMs,
  offerRetryDelay,
  offerRetryMs,
  unansweredRetryMs,
  type NoticeState,
} from './notice-policy.ts';
export {
  engineInterval,
  maxSubscribedWorkspaces,
  noticeRecoveryMs,
  offerRetryMs,
  unansweredRetryMs,
  type NoticeState,
} from './notice-policy.ts';

/** The longest wait of the wake that a closed stream gives the engines. */
export const closeWakeSpreadMs = 5_000;

/** One open transport. It reconnects by itself until it is closed. */
export type NoticeSocket = {
  readonly send: (text: string) => void;
  readonly close: () => void;
};

/** What the transport tells the coordinator. */
export type NoticeHandlers = {
  /** The connection opened, the first time or after a reconnect. */
  readonly onOpen: () => void;
  /** One frame: its message, or `null` for a frame outside the contract. */
  readonly onMessage: (message: SyncNoticesServerMessage | null) => void;
  /** The connection closed. The transport can open it again. */
  readonly onClose: () => void;
};

/** What the coordinator needs from the tab. */
export type CoordinatorPorts = {
  readonly keeper?: LeaseKeeper;
  /**
   * Whether the server offers the subprotocol of the stream now. It rejects
   * when no server answers.
   */
  readonly offered: () => Promise<boolean>;
  /** Opens the transport. */
  readonly open: (handlers: NoticeHandlers) => NoticeSocket;
  /** Encodes one subscription set as a frame. */
  readonly encode: (
    generation: number,
    workspaceIds: readonly string[],
  ) => string;
  /** Asks the engine of one workspace for a pass. */
  readonly wake: (workspaceId: string) => void;
  /** Asks every engine for a pass. */
  readonly wakeAll: () => void;
  /** The session ended, so the tab checks it through the HTTP operations. */
  readonly sessionEnded: () => void;
  /**
   * The state or the controls of the account changed, so the tab reads the
   * account again.
   */
  readonly accountChanged: () => void;
  readonly liveMessage?: (message: SyncNoticesServerMessage | null) => void;
  readonly schedule: Schedule;
  /** A number from 0 up to 1. Defaults to `Math.random`. */
  readonly random?: () => number;
};

/** Why the stream stopped for good in this coordinator. */
export type StreamEnd = 'session_ended' | 'malformed' | 'other_account';

/** The coordinator of one account. */
export type NoticeCoordinator = {
  readonly start: () => void;
  readonly sendLive: (frame: string) => boolean;
  readonly stop: () => void;
  /** Replaces the wanted set. The stream sends it as a new generation. */
  readonly want: (workspaceIds: readonly string[]) => void;
  /** Whether a set is accepted now, so the engines read less often. */
  readonly healthy: () => boolean;
  /** What the stream is to the engines now, which sets their interval. */
  readonly state: () => NoticeState;
  /** Hears each change of `healthy`. */
  readonly onHealth: (listener: (healthy: boolean) => void) => () => void;
  /** Why the stream ended for good, or `null` while it may still open. */
  readonly ended: () => StreamEnd | null;
};

/** A timer that runs one wait at a time. */
function singleTimer(schedule: Schedule) {
  let cancel: (() => void) | null = null;
  const stop = (): void => {
    cancel?.();
    cancel = null;
  };
  return {
    waits: () => cancel !== null,
    start: (ms: number, run: () => void) => {
      stop();
      cancel = schedule(ms, () => {
        cancel = null;
        run();
      });
    },
    stop,
  };
}

/** The wait before each new question whether the server offers the stream. */
export function createOfferRetry(schedule: Schedule, random: () => number) {
  const timer = singleTimer(schedule);
  let asked = 0;
  return {
    asked: () => asked,
    start: (longestMs: number, ask: () => void) => {
      timer.start(offerRetryDelay(asked, longestMs, random), ask);
      asked += 1;
    },
    answered: () => {
      asked = 0;
    },
    stop: timer.stop,
  };
}

/** The accepted set of a stream, and what the stream is to the engines. */
function createAcceptedSet(schedule: Schedule) {
  const listeners = new Set<(healthy: boolean) => void>();
  const recovery = singleTimer(schedule);
  let generation: number | null = null;
  const change = (next: number | null): void => {
    const before = generation !== null;
    generation = next;
    if (before !== (next !== null))
      for (const listener of [...listeners]) listener(next !== null);
  };
  const state = (): NoticeState => {
    if (generation !== null) return 'healthy';
    return recovery.waits() ? 'recovering' : 'absent';
  };
  return {
    generation: () => generation,
    state,
    healthy: () => generation !== null,
    onHealth: (listener: (healthy: boolean) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    accept: (next: number) => {
      recovery.stop();
      change(next);
    },
    clear: () => {
      recovery.stop();
      change(null);
    },
    /** Clears the set of a stream that the transport opens again. */
    lose: () => {
      if (generation !== null) recovery.start(noticeRecoveryMs, () => {});
      change(null);
    },
  };
}

function subscriptionSet(workspaceIds: readonly string[]): string[] {
  return [...new Set(workspaceIds)].sort().slice(0, maxSubscribedWorkspaces);
}

/** Builds the coordinator of one account. */
export function createNoticeCoordinator(
  accountId: string,
  ports: CoordinatorPorts,
): NoticeCoordinator {
  let running = false;
  let socket: NoticeSocket | null = null;
  let ready = false;
  let liveReady = false;
  let wanted: readonly string[] = [];
  let generation = 0;
  const accepted = createAcceptedSet(ports.schedule);
  let end: StreamEnd | null = null;
  // The wake that a closed stream asked for.
  const closeWake = singleTimer(ports.schedule);
  const random = ports.random ?? Math.random;
  const retry = createOfferRetry(ports.schedule, random);
  let checking = false;
  let stopLease: (() => void) | null = null;
  const canConnect = (): boolean => ports.keeper?.held() ?? true;

  const close = (): void => {
    const current = socket;
    socket = null;
    ready = false;
    const wasLive = liveReady;
    liveReady = false;
    try {
      accepted.clear();
      if (wasLive) ports.liveMessage?.(null);
    } finally {
      current?.close();
    }
  };

  const finish = (reason: StreamEnd): void => {
    end = reason;
    close();
    // The engines read on their own interval again, and each reads now.
    ports.wakeAll();
  };

  const sendSet = (): void => {
    if (socket === null || !ready) return;
    generation += 1;
    socket.send(ports.encode(generation, wanted));
  };

  const onMessage = (message: SyncNoticesServerMessage | null): void => {
    if (!running) return;
    if (message === null) {
      finish('malformed');
      return;
    }
    if (message.kind === 'ready') {
      if (message.accountId !== accountId) {
        finish('other_account');
        return;
      }
      ready = true;
      liveReady = message.liveNotes === true;
      sendSet();
      if (liveReady) ports.liveMessage?.(message);
      return;
    }
    if (message.kind === 'subscribed') {
      if (message.generation !== generation) return;
      retry.answered();
      accepted.accept(generation);
      ports.wakeAll();
      return;
    }
    if (message.kind === 'changed') {
      if (message.generation === accepted.generation())
        ports.wake(message.workspaceId);
      return;
    }
    if (message.kind === 'reconcile') {
      ports.wakeAll();
      return;
    }
    if (message.kind === 'account') {
      ports.accountChanged();
      // The server refuses a set while the account is locked, and it does not
      // keep a refused set. An accepted set needs no second send.
      if (!accepted.healthy()) sendSet();
      return;
    }
    if (message.kind === 'refused') {
      if (message.generation !== generation) return;
      // The HTTP reads of the engines tell which access the account holds.
      accepted.clear();
      ports.wakeAll();
      return;
    }
    if (message.kind !== 'stop') {
      if (liveReady) ports.liveMessage?.(message);
      return;
    }
    // A stop comes last. The ones that a reconnect would repeat end the
    // stream here, and the transport reconnects after the others.
    accepted.lose();
    if (message.reason === 'session_ended') {
      finish('session_ended');
      ports.sessionEnded();
    } else if (message.reason === 'malformed') {
      finish('malformed');
    } else if (message.reason === 'unavailable') {
      close();
      ports.wakeAll();
      later(offerRetryMs);
    } else {
      ports.wakeAll();
    }
  };

  /** Asks again after a while whether the stream is offered. */
  const later = (longestMs: number): void => {
    retry.start(longestMs, () => void connect());
  };

  const connect = async (): Promise<void> => {
    if (!running || socket !== null || end !== null || checking) return;
    if (!canConnect()) return;
    checking = true;
    let offered = false;
    let longestMs = offerRetryMs;
    try {
      offered = await ports.offered();
    } catch {
      longestMs = unansweredRetryMs;
    } finally {
      checking = false;
    }
    if (!running || socket !== null || end !== null) return;
    if (!offered || !canConnect()) {
      later(longestMs);
      return;
    }
    socket = ports.open({
      onOpen: () => {
        // The server sends ready first. The set goes after it, on each
        // connection, because a new connection holds no set.
        ready = false;
      },
      onMessage,
      onClose: () => {
        ready = false;
        if (liveReady) ports.liveMessage?.(null);
        liveReady = false;
        const wasHealthy = accepted.healthy();
        accepted.lose();
        // The engines rest on the long safety interval while a set is
        // accepted. Without the stream they read soon. Every device loses its
        // stream when the server restarts, so the wake waits a random time and
        // the devices do not read at one moment.
        if (wasHealthy && !closeWake.waits())
          closeWake.start(Math.round(closeWakeSpreadMs * random()), () => {
            if (running) ports.wakeAll();
          });
      },
    });
  };

  return {
    sendLive: (frame) => {
      if (socket === null || !liveReady) return false;
      socket.send(frame);
      return true;
    },
    start: () => {
      if (running) return;
      running = true;
      stopLease =
        ports.keeper?.onChange((held) => {
          if (held) void connect();
          else close();
        }) ?? null;
      void connect();
    },
    stop: () => {
      running = false;
      closeWake.stop();
      stopLease?.();
      stopLease = null;
      retry.stop();
      close();
    },
    want: (workspaceIds) => {
      const next = subscriptionSet(workspaceIds);
      if (next.join(' ') === wanted.join(' ')) return;
      wanted = next;
      sendSet();
    },
    healthy: accepted.healthy,
    state: accepted.state,
    onHealth: accepted.onHealth,
    ended: () => end,
  };
}
