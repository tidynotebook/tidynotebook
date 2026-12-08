/*
 * Generated from packages/api-contract/openapi.yaml by tools/sdk-codegen.
 * Do not edit by hand. Run `pnpm generate` after a contract change.
 */

import { client } from './client.gen.js';
import type { IngestClientBatchData } from './types.gen.js';

/**
 * Sends `ingestClientBatch` as a beacon, which the browser delivers after the
 * page closes. It answers false when the browser has no beacon or did not
 * take the body, and the caller then keeps the body.
 */
export function ingestClientBatchBeacon(body: IngestClientBatchData['body']): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return false;
  return navigator.sendBeacon(
    `${client.getConfig().baseUrl ?? ''}/api/ingest`,
    new Blob([JSON.stringify(body)], { type: 'application/json' }),
  );
}
