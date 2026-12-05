import type {
  ChannelAdapter,
  NotificationWork,
  SendResult,
} from '@notesapp/core';
import type { Seal } from '../auth/seal.ts';

class ReceiptResendStartError extends Error {
  readonly lostClaim: boolean;

  constructor(lostClaim: boolean, cause?: unknown) {
    super('The receipt resend could not start.', { cause });
    this.lostClaim = lostClaim;
  }
}

export function createNotificationJobs(
  store: NotificationWork,
  adapters: readonly ChannelAdapter<AbortSignal>[],
  seal: Seal,
  issueReceipt?: (id: string) => string,
) {
  const registry = new Map(adapters.map((adapter) => [adapter.kind, adapter]));

  async function deliver(token: string): Promise<SendResult | null> {
    const dispatch = await store.beginDispatch(token);
    if (!dispatch) return null;
    if (dispatch.received) return { kind: 'accepted' };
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
    const signal = AbortSignal.timeout(20_000);
    const receipt = dispatch.receiptId && issueReceipt?.(dispatch.receiptId);
    if (dispatch.receiptResend && !receipt) return null;
    const beforeRequest = dispatch.receiptResend
      ? async () => {
          let started: boolean;
          try {
            started = await store.startReceiptResend(token);
          } catch (error) {
            throw new ReceiptResendStartError(false, error);
          }
          if (!started) throw new ReceiptResendStartError(true);
        }
      : undefined;
    try {
      const result = await adapter.send(
        receipt
          ? {
              ...dispatch.message,
              receipt,
              ...(dispatch.receiptResend ? { receiptResend: true } : {}),
            }
          : dispatch.message,
        { public: dispatch.publicConfig, secret },
        signal,
        dispatch.deliveryId,
        beforeRequest,
      );
      return result.kind === 'accepted' && receipt
        ? { ...result, receiptExpected: true }
        : result;
    } catch (error) {
      if (error instanceof ReceiptResendStartError) {
        if (error.lostClaim) return null;
        throw error;
      }
      return signal.aborted
        ? { kind: 'retry', failure: 'timeout' }
        : { kind: 'retry' };
    }
  }

  return {
    compute: () => store.computeSchedules(),
    plan: () => store.planDueSchedules(),
    async send() {
      const token = await store.claimDelivery(issueReceipt !== undefined);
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
  senders = 4,
) {
  let stopping = false;
  let planning: Promise<void> | undefined;
  let sending: Promise<void> | undefined;
  let sendRequested = false;

  async function drain() {
    do {
      sendRequested = false;
      await Promise.all(
        Array.from({ length: senders }, async () => {
          try {
            while (!stopping && (await jobs.send())) {
              // Each sender releases its claim before it takes another.
            }
          } catch {
            failed('sender');
          }
        }),
      );
    } while (sendRequested && !stopping);
  }

  function wakeSender() {
    sendRequested = true;
    sending ??= drain().finally(() => {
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
