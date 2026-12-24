import type {
  SyncDocumentRecord,
  SyncUpdateRecord,
} from '@tidynotebook/api-client';
import { bytesOfBase64 } from './bytes.ts';
import type { ServerDocumentWork } from './local-port.ts';

/** The document work of one record of the feed. An attachment has none. */
export function documentWorkOf(
  change: SyncDocumentRecord | SyncUpdateRecord,
): ServerDocumentWork | null {
  if (change.kind === 'document')
    return {
      kind: 'document',
      bytes: bytesOfBase64(change.document),
      epoch: change.epoch,
    };
  if (change.update === null || change.epoch === null) return null;
  return {
    kind: 'update',
    bytes: bytesOfBase64(change.update),
    epoch: change.epoch,
    stateVector:
      change.stateVector === null ? null : bytesOfBase64(change.stateVector),
  };
}
