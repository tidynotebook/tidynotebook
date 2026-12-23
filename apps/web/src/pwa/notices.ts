import {
  encodeSyncNoticesMessage,
  type SyncNoticesClientMessage,
  type SyncNoticesServerMessage,
} from '@tidynotebook/api-client';
/**
 * The sync notices of one tab and one account.
 *
 * This module joins the parts of `@tidynotebook/sync` for the browser. The lease
 * keeper holds the sender lease for the tab. Tabs share their open workspace
 * so the lease holder can run the sync engines for them. Each tab has its own
 * stream for live edits and presence. The coordinator turns notices into
 * wakes of the engines that registered here.
 *
 * Each engine of the tab reads the gate and the interval below, and each
 * registers its wake. A wake asks for a pass and changes no local state.
 * Everything that touches the browser or the network is injected, so a test
 * drives the channel, the clock and the stream itself.
 */
import {
  createInterestTable,
  createLeaseKeeper,
  createOfferRetry,
  engineInterval,
  interestHeartbeatMs,
  maxSubscribedWorkspaces,
  subscriptionSet,
  unansweredRetryMs,
  type LeaseGate,
  type LeaseStore,
  type NoticeCoordinator,
  type Schedule,
} from '@tidynotebook/sync';

type CreateTabNoticeStream =
  typeof import('./notice-stream.ts').createTabNoticeStream;

/** The poll interval of an engine without an accepted set. */
export const pollIntervalMs = 15_000;

/** How long the sender lease of a tab lasts. */
export const leaseTtlMs = 30_000;

/**
 * How long a suspended tab waits before it asks for the lease again. A tab
 * whose session serves another account cannot send, so it gives the lease to
 * a tab that can, and it checks again after this time.
 */
export const suspendMs = 60_000;

/** One channel between the tabs of one account. */
export type TabChannel = {
  readonly post: (message: unknown) => void;
  readonly onMessage: (listener: (message: unknown) => void) => void;
  readonly close: () => void;
};

/** What the notices of one tab need from the browser and the network. */
export type TabNoticeDependencies = {
  readonly store: LeaseStore;
  readonly accountId: string;
  /** The owner of the lease, which every engine of the tab shares. */
  readonly tabId: string;
  readonly channel: (name: string) => TabChannel;
  readonly loadStream: () => Promise<CreateTabNoticeStream>;
  readonly streamLoadFailed: () => void;
  readonly schedule: Schedule;
  readonly clock: () => number;
  readonly random: () => number;
};

/** The notices of one tab, which its engines read. */
export type TabNotices = {
  /** The lease gate of every engine of the tab. */
  readonly gate: LeaseGate;
  /** The rest of every engine of the tab between two passes. */
  readonly interval: () => number;
  /** Registers the wake of one engine, and answers its removal. */
  readonly register: (workspaceId: string, wake: () => void) => () => void;
  /** States the workspace that this tab has open, or none. */
  readonly open: (workspaceId: string | null) => void;
  /**
   * Asks the tab that holds the lease for a pass of one workspace now. A
   * check of the open copy waits for that pass, and the lease tab can otherwise
   * rest for minutes on a healthy stream.
   */
  readonly requestPull: (workspaceId: string) => void;
  /** States every workspace of the account with queued work. */
  readonly queued: (workspaceIds: readonly string[]) => void;
  /** The workspace that this tab has open, or `null` on a page with no shell. */
  readonly opened: () => string | null;
  /** The workspaces that other tabs read, while this tab serves them. */
  readonly served: () => readonly string[];
  /**
   * Hears each change of `served` and of `opened`, and answers the function
   * that stops it.
   */
  readonly onServed: (listener: () => void) => () => void;
  /**
   * Gives the lease back because the session of this tab does not serve its
   * account now. The tab asks for the lease again after `suspendMs`.
   */
  readonly suspend: () => Promise<void>;
  /**
   * Hears each change of the account that the stream of any tab of the
   * account reports, and answers the function that stops it.
   */
  readonly onAccountChanged: (listener: () => void) => () => void;
  /**
   * Tells the other tabs that this tab read a new consent state of the
   * account. No stream reports it, and only the lease tab runs an engine that
   * can find it.
   */
  readonly consentChanged: () => void;
  /** Stops the stream and the channel, and gives the lease back. */
  readonly sendLive: (message: SyncNoticesClientMessage) => void;
  readonly onLive: (
    listener: (message: SyncNoticesServerMessage | null) => void,
  ) => () => void;
  readonly stop: () => Promise<void>;
};

/** One message between two tabs. */
type TabMessage =
  | {
      readonly kind: 'interest';
      readonly tabId: string;
      readonly workspaceId: string | null;
    }
  | { readonly kind: 'bye'; readonly tabId: string }
  /** A tab asks the lease tab for a pass of one workspace now. */
  | {
      readonly kind: 'pull';
      readonly tabId: string;
      readonly workspaceId: string;
    }
  /** The stream of the lease tab says that the account changed. */
  | { readonly kind: 'account'; readonly tabId: string }
  /** A tab read that the account needs consent, or that it has it now. */
  | { readonly kind: 'consent'; readonly tabId: string };

/** Reads one message of the channel, or `null` for anything else. */
export function readTabMessage(value: unknown): TabMessage | null {
  if (value === null || typeof value !== 'object') return null;
  const members: Record<string, unknown> = Object.fromEntries(
    Object.entries(value),
  );
  const { kind, tabId, workspaceId } = members;
  if (typeof tabId !== 'string' || tabId === '') return null;
  if (kind === 'bye' || kind === 'account' || kind === 'consent')
    return { kind, tabId };
  if (kind === 'pull' && typeof workspaceId === 'string' && workspaceId !== '')
    return { kind, tabId, workspaceId };
  if (
    kind === 'interest' &&
    (workspaceId === null || typeof workspaceId === 'string')
  )
    return { kind, tabId, workspaceId };
  return null;
}

/** The channel name of one account, so two accounts never share one. */
export function interestChannelName(accountId: string): string {
  return `notesapp-sync-interest:${accountId}`;
}

/** The functions that hear one event, each until it stops. */
function createListeners<Event extends readonly unknown[] = []>(): {
  readonly hear: (listener: (...event: Event) => void) => () => void;
  readonly tell: (...event: Event) => void;
} {
  const listeners = new Set<(...event: Event) => void>();
  return {
    hear: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    tell: (...event) => {
      for (const listener of [...listeners]) listener(...event);
    },
  };
}

/** Holds the stream of one tab, whose module loads at the first start. */
function createStreamHolder(
  deps: TabNoticeDependencies,
  createStream: (create: CreateTabNoticeStream) => NoticeCoordinator,
  created: () => void,
) {
  let coordinator: NoticeCoordinator | undefined;
  let loading = false;
  const loadRetry = createOfferRetry(deps.schedule, deps.random);
  let wanted = false;
  const start = (): void => {
    wanted = true;
    if (coordinator !== undefined) {
      coordinator.start();
      return;
    }
    if (loading) return;
    loading = true;
    void deps.loadStream().then(
      (create) => {
        loading = false;
        if (!wanted) return;
        coordinator = createStream(create);
        created();
        coordinator.start();
      },
      () => {
        loading = false;
        if (!wanted) return;
        if (loadRetry.asked() === 0) deps.streamLoadFailed();
        loadRetry.start(unansweredRetryMs, start);
      },
    );
  };
  const stop = (): void => {
    wanted = false;
    loadRetry.stop();
    coordinator?.stop();
  };
  return {
    current: () => coordinator,
    start,
    stop,
    /** Stops a stream that ended for good, so the next start opens a new one. */
    drop: () => {
      stop();
      coordinator = undefined;
    },
  };
}

/** Starts the notices of one tab. */
export function startTabNotices(deps: TabNoticeDependencies): TabNotices {
  const wakes = new Map<string, Set<() => void>>();
  const live = createListeners<[SyncNoticesServerMessage | null]>();
  const servedChange = createListeners();
  const accountChange = createListeners();
  const table = createInterestTable();
  let own: string | null = null;
  let queuedIds: readonly string[] = [];
  let served: readonly string[] = [];
  let stopped = false;
  let cancelResume: () => void = () => {};
  /** Whether the tab is suspended because its page had no shell. */
  let away = false;

  const wakeWorkspace = (workspaceId: string): void => {
    for (const wake of [...(wakes.get(workspaceId) ?? [])]) wake();
  };
  const wakeAll = (): void => {
    for (const set of wakes.values()) for (const wake of [...set]) wake();
  };

  const keeper = createLeaseKeeper(deps.store, {
    ownerId: deps.tabId,
    ttlMs: leaseTtlMs,
    clock: deps.clock,
    schedule: deps.schedule,
  });

  const createStream = (create: CreateTabNoticeStream) =>
    create(deps.accountId, deps.tabId, {
      wake: wakeWorkspace,
      wakeAll,
      sessionEnded: () => {
        // Each engine checks the session before its next pass.
        wakeAll();
        // A page with no shell can have no engine that suspends the tab.
        if (own !== null) return;
        away = true;
        stream.drop();
        void suspend();
      },
      accountChanged: () => {
        accountChange.tell();
        if (keeper.held()) channel.post({ kind: 'account', tabId: deps.tabId });
      },
      liveMessage: (message) => {
        live.tell(message);
        if (message?.kind === 'ready') watchPresence();
      },
      schedule: deps.schedule,
    });

  const stream = createStreamHolder(deps, createStream, () => recompute());
  const resume = (): void => {
    if (stopped) return;
    away = false;
    keeper.start();
    stream.start();
  };
  const suspend = async (): Promise<void> => {
    if (stopped) return;
    cancelResume();
    stream.stop();
    await keeper.stop();
    cancelResume = deps.schedule(suspendMs, resume);
  };

  let presenceGeneration = 0;
  function watchPresence(): void {
    presenceGeneration += 1;
    stream.current()?.sendLive(
      encodeSyncNoticesMessage({
        kind: 'watchWorkspacePresence',
        generation: presenceGeneration,
        workspaceIds: own === null ? [] : [own],
      }),
    );
  }

  const recompute = (openChanged = false): void => {
    const next = keeper.held()
      ? table.live(deps.clock()).filter((id) => id !== own)
      : [];
    if (openChanged || next.join(' ') !== served.join(' ')) {
      served = next;
      servedChange.tell();
    }
    stream
      .current()
      ?.want(subscriptionSet(own, served, queuedIds, maxSubscribedWorkspaces));
    watchPresence();
  };

  const channel = deps.channel(interestChannelName(deps.accountId));
  const post = (): void => {
    if (stopped) return;
    channel.post({ kind: 'interest', tabId: deps.tabId, workspaceId: own });
  };
  channel.onMessage((value) => {
    const message = readTabMessage(value);
    if (message === null || message.tabId === deps.tabId) return;
    if (message.kind === 'account') {
      if (!stream.current()?.healthy()) accountChange.tell();
      return;
    }
    if (message.kind === 'consent') {
      accountChange.tell();
      return;
    }
    if (message.kind === 'pull') {
      if (keeper.held()) wakeWorkspace(message.workspaceId);
      return;
    }
    const now = deps.clock();
    const changed =
      message.kind === 'bye'
        ? table.forget(message.tabId, now)
        : table.note(message, now);
    if (changed) recompute();
  });

  let cancelBeat: () => void = () => {};
  const beat = (): void => {
    if (stopped) return;
    post();
    if (table.expire(deps.clock())) recompute();
    cancelBeat = deps.schedule(interestHeartbeatMs, beat);
  };

  const stopLease = keeper.onChange(() => {
    recompute();
    // A tab that took the lease starts every engine at once, and a tab that
    // lost it stops them sending at their next pass.
    wakeAll();
  });

  keeper.start();
  stream.start();
  beat();

  return {
    gate: keeper.gate,
    sendLive: (message) => {
      if (stopped) return;
      stream.current()?.sendLive(encodeSyncNoticesMessage(message));
    },
    onLive: live.hear,
    interval: () =>
      engineInterval(
        stream.current()?.state() ?? 'absent',
        pollIntervalMs,
        deps.random,
      ),
    register: (workspaceId, wake) => {
      const set = wakes.get(workspaceId) ?? new Set<() => void>();
      set.add(wake);
      wakes.set(workspaceId, set);
      return () => {
        set.delete(wake);
        if (set.size === 0) wakes.delete(workspaceId);
      };
    },
    open: (workspaceId) => {
      if (workspaceId === own) return;
      own = workspaceId;
      // The engine of the shell checks the session from now on.
      if (away) resume();
      post();
      recompute(true);
    },
    requestPull: (workspaceId) => {
      if (stopped) return;
      if (keeper.held()) {
        wakeWorkspace(workspaceId);
        return;
      }
      channel.post({ kind: 'pull', tabId: deps.tabId, workspaceId });
    },
    queued: (workspaceIds) => {
      queuedIds = [...workspaceIds];
      recompute();
    },
    opened: () => own,
    served: () => served,
    onServed: servedChange.hear,
    onAccountChanged: accountChange.hear,
    consentChanged: () => {
      if (!stopped) channel.post({ kind: 'consent', tabId: deps.tabId });
    },
    suspend,
    stop: async () => {
      if (stopped) return;
      stopped = true;
      cancelResume();
      cancelBeat();
      stopLease();
      try {
        stream.stop();
        channel.post({ kind: 'bye', tabId: deps.tabId });
      } finally {
        channel.close();
        await keeper.stop();
      }
    },
  };
}
