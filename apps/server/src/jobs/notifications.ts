import type {
  ChannelAdapter,
  NotificationWork,
  SendResult,
} from '@notesapp/core';
import type { Seal } from '../auth/seal.ts';

export function createNotificationJobs(
  store: NotificationWork,
  adapters: readonly ChannelAdapter<AbortSignal>[],
  seal: Seal,
) {
  const registry = new Map(adapters.map((adapter) => [adapter.kind, adapter]));

  async function deliver(token: string): Promise<SendResult | null> {
    const dispatch = await store.beginDispatch(token);
    if (!dispatch) return null;
    const adapter = registry.get(dispatch.kind);
    if (!adapter)
      return { kind: 'refused', reason: 'This channel is unavailable.' };
    const plain = seal.open(dispatch.sealedConfig);
    let secret: unknown;
    try {
      if (plain === null) throw new Error();
      secret = JSON.parse(plain);
    } catch {
      return { kind: 'gone', reason: 'Enter the channel settings again.' };
    }
    try {
      return await adapter.send(
        dispatch.message,
        { public: dispatch.publicConfig, secret },
        AbortSignal.timeout(20_000),
      );
    } catch {
      return { kind: 'retry' };
    }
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
  const operations = [
    { name: 'schedules', run: jobs.compute },
    { name: 'planner', run: jobs.plan },
    { name: 'sender', run: () => jobs.send() },
  ] as const;
  const runners = operations.map(({ name, run }) => {
    let active: Promise<void> | undefined;
    async function processBatch() {
      for (let n = 0; n < 64 && !stopping; n++) {
        if (!(await run())) break;
      }
    }
    function start() {
      active ??= processBatch()
        .catch(() => failed(name))
        .finally(() => {
          active = undefined;
        });
    }
    const timer = setInterval(start, 30_000);
    timer.unref();
    start();
    return () => {
      clearInterval(timer);
      return active ?? Promise.resolve();
    };
  });
  return async () => {
    stopping = true;
    await Promise.all(runners.map((stop) => stop()));
  };
}
