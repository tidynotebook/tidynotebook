import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { RequestContractError } from '../plugins/problem.ts';
import { noContent, type OperationHandler } from '../plugins/register.ts';
import { readProperty } from '../values.ts';

const receiptPattern =
  /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.([A-Za-z0-9_-]{43})$/;
const cachedReceipts = 4096;
const receiptCacheMs = 10 * 60_000;

export function createNotificationReceipts(secret: string) {
  const key = Buffer.from(
    hkdfSync('sha256', secret, 'notesapp', 'web push receipt', 32),
  );
  const signature = (id: string) =>
    createHmac('sha256', key).update(id).digest('base64url');
  return {
    issue: (id: string) => `${id}.${signature(id)}`,
    verify(value: unknown) {
      if (typeof value !== 'string' || value.length !== 80) return null;
      const [, id, supplied] = receiptPattern.exec(value) ?? [];
      if (!id || !supplied) return null;
      return timingSafeEqual(Buffer.from(signature(id)), Buffer.from(supplied))
        ? id
        : null;
    },
  };
}

export function createNotificationReceiptHandler(
  receipts: ReturnType<typeof createNotificationReceipts>,
  record: (id: string) => Promise<void>,
): OperationHandler {
  const completed = new Map<string, number>();
  const pending = new Map<string, Promise<void>>();

  return async (request, _reply, checkRateLimit) => {
    const id = receipts.verify(readProperty(request.body, 'receipt'));
    if (!id) {
      await checkRateLimit?.();
      throw new RequestContractError('body', [
        { path: '/receipt', message: 'The notification receipt is invalid.' },
      ]);
    }
    if ((completed.get(id) ?? 0) > Date.now()) return noContent(204);

    let recording = pending.get(id);
    if (!recording) {
      recording = (async () => {
        await checkRateLimit?.();
        await record(id);
      })()
        .then(() => {
          const now = Date.now();
          completed.delete(id);
          for (const [previous, expiresAt] of completed) {
            if (completed.size < cachedReceipts && expiresAt > now) break;
            completed.delete(previous);
          }
          completed.set(id, now + receiptCacheMs);
        })
        .finally(() => pending.delete(id));
      pending.set(id, recording);
    }
    await recording;
    return noContent(204);
  };
}
