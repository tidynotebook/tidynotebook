import { createHash } from 'node:crypto';
import { canonicalJson } from '@tidynotebook/core';
import { ToolFailure } from './read-support.ts';

export const reusedRequestMessage =
  'This request ID was already used for different input, so nothing was saved. Send this change again with a new request ID.';

/** RFC 9562 version 5, in a private namespace for MCP call identities. */
export function toolMutationId(
  grantId: string | undefined,
  name: string,
  input: Record<string, unknown>,
): `${string}-${string}-${string}-${string}-${string}` {
  if (!grantId) throw new ToolFailure('This tool needs an active grant.');
  const namespace = Buffer.from('6bb4a1578b02574097ab915e9672961c', 'hex');
  const bytes = createHash('sha1')
    .update(namespace)
    .update(canonicalJson({ grantId, name, input }))
    .digest()
    .subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
