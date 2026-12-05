import type {
  ChannelAdapter,
  NotificationWork,
  SendResult,
} from '@notesapp/core';
import type { Logger } from '@notesapp/logging';
import type { Seal } from '../auth/seal.ts';

export function createNotificationJobs(
  store: NotificationWork,
  adapters: readonly ChannelAdapter<AbortSignal>[],
  seal: Seal,
  logger: Logger,
) {
  const registry = new Map(adapters.map((adapter) => [adapter.kind, adapter]));

  async function deliver(token: string): Promise<SendResult | null> {
    const dispatch = await store.beginDispatch(token);
    if (!dispatch) return null;
    const adapter = registry.get(dispatch.kind);
    if (!adapter) return { kind: 'retry' };
    const plain = seal.open(dispatch.sealedConfig);
    let secret: unknown;
    try {
      if (plain === null) throw new Error();
      secret = JSON.parse(plain);
    } catch {
      return { kind: 'gone', reason: 'Enter the channel settings again.' };
    }
    const startedAtMs = Date.now();
    let result: SendResult;
    try {
      result = await adapter.send(
        dispatch.message,
        { public: dispatch.publicConfig, secret },
        AbortSignal.timeout(20_000),
        dispatch.deliveryId,
      );
    } catch {
      result = { kind: 'retry' };
    }
    if (dispatch.kind === 'webpush' && dispatch.deliveryId !== undefined)
      logger.emit('notification.webpush_attempted', {
        deliveryId: dispatch.deliveryId,
        scheduledAtMs: dispatch.message.timestamp ?? null,
        startedAtMs,
        statusCode: result.statusCode ?? null,
        outcome: result.kind,
      });
    return result;
  }

  return {
    compute: () => store.computeSchedules(),
    plan: () => store.planDueSchedules(),
    async send() {
      const token = await store.claimDelivery();
      if (!token) return false;
      const result = await deliver(token);
      if (result) await store.recordDeliveryResult(token, result);
      return true;
    },
  };
}

export function startNotificationJobs(
  jobs: ReturnType<typeof createNotificationJobs>,
  failed: (job: 'schedules' | 'planner' | 'sender') => void,
) {
  let stopping = false;
  let planning: Promise<void> | undefined;
  let sending: Promise<void> | undefined;
  let sendRequested = false;

  async function drain() {
    do {
      sendRequested = false;
      while (!stopping && (await jobs.send())) {
        // Each attempt releases its claim before the next one starts.
      }
    } while (sendRequested && !stopping);
  }

  function wakeSender() {
    sendRequested = true;
    sending ??= drain()
      .catch(() => failed('sender'))
      .finally(() => {
        sending = undefined;
        if (sendRequested && !stopping) wakeSender();
      });
  }

  async function plan() {
    for (let batch = 0; batch < 64 && !stopping; batch++) {
      const computed = await jobs.compute().catch(() => {
        failed('schedules');
        return 0;
      });
      if (stopping) return;
      const planned = await jobs.plan().catch(() => {
        failed('planner');
        return 0;
      });
      if (!stopping) wakeSender();
      if (!computed && !planned) return;
    }
  }

  function cycle() {
    planning ??= plan().finally(() => {
      planning = undefined;
    });
  }
  const timer = setInterval(cycle, 15_000);
  timer.unref();
  cycle();
  return async () => {
    stopping = true;
    clearInterval(timer);
    await planning;
    await sending;
  };
}
