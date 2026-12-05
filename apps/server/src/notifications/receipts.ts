import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { RequestContractError } from '../plugins/problem.ts';
import { noContent, type OperationHandler } from '../plugins/register.ts';
import { readProperty } from '../values.ts';

const receiptPattern =
  /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.([A-Za-z0-9_-]{43})$/;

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
  return async (request) => {
    const id = receipts.verify(readProperty(request.body, 'receipt'));
    if (!id)
      throw new RequestContractError('body', [
        { path: '/receipt', message: 'The notification receipt is invalid.' },
      ]);
    await record(id);
    return noContent(204);
  };
}
