/**
 * The operations that a browser can send with `navigator.sendBeacon`.
 *
 * A page that the person closes cannot wait for an answer, so the last batch
 * of a first-party ingest goes as a beacon. The browser sends the body with
 * the cookie and the origin, and reads no answer. The feature code writes no
 * request URL, so the generator writes one typed sender for each operation
 * that the contract marks with `x-notesapp-beacon: true`.
 *
 * Only a `POST` with a required JSON body, no path parameter and no required
 * query or header parameter may carry the mark, because a beacon sends the
 * body and nothing else.
 */

/** The extension that marks an operation that a browser sends as a beacon. */
export const beaconExtension = 'x-notesapp-beacon';

/** One operation that a browser sends as a beacon. */
export type BeaconOperation = {
  readonly id: string;
  readonly path: string;
};

function fail(message: string): never {
  throw new Error(`Beacon: ${message}`);
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null;
}

function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * Every operation of a dereferenced document that a browser sends as a
 * beacon, in the order of the paths, or a refusal that names the operation.
 */
export function readBeaconOperations(
  document: Record<string, unknown>,
): readonly BeaconOperation[] {
  const operations: BeaconOperation[] = [];
  for (const [path, item] of Object.entries(record(document['paths']) ?? {})) {
    const pathItem = record(item) ?? {};
    for (const [method, value] of Object.entries(pathItem)) {
      const operation = record(value);
      const mark = operation?.[beaconExtension];
      if (operation === null || mark === undefined) continue;
      const id = String(operation['operationId']);
      if (mark !== true)
        fail(`${id} states ${beaconExtension} as other than true.`);
      if (method !== 'post')
        fail(`${id} is a ${method.toUpperCase()}, and a beacon is a POST.`);
      const body = record(operation['requestBody']);
      if (
        body?.['required'] !== true ||
        record(record(body['content'])?.['application/json']) === null
      )
        fail(`${id} takes no required JSON body.`);
      if (path.includes('{'))
        fail(`${id} has a path parameter, which a beacon does not fill.`);
      const required = [
        ...list(pathItem['parameters']),
        ...list(operation['parameters']),
      ].filter((parameter) => record(parameter)?.['required'] === true);
      if (required.length > 0)
        fail(`${id} requires a parameter, which a beacon does not send.`);
      operations.push({ id, path });
    }
  }
  return operations;
}

function typeName(id: string): string {
  return `${id.charAt(0).toUpperCase()}${id.slice(1)}Data`;
}

/** The TypeScript of the senders of the given operations. */
export function emitBeaconModule(
  operations: readonly BeaconOperation[],
): string {
  const senders = operations.map(
    (operation) => `
/**
 * Sends \`${operation.id}\` as a beacon, which the browser delivers after the
 * page closes. It answers false when the browser has no beacon or did not
 * take the body, and the caller then keeps the body.
 */
export function ${operation.id}Beacon(body: ${typeName(operation.id)}['body']): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return false;
  return navigator.sendBeacon(
    \`\${client.getConfig().baseUrl ?? ''}${operation.path}\`,
    new Blob([JSON.stringify(body)], { type: 'application/json' }),
  );
}
`,
  );
  const types = operations.map((operation) => typeName(operation.id));
  return `/*
 * Generated from packages/api-contract/openapi.yaml by tools/sdk-codegen.
 * Do not edit by hand. Run \`pnpm generate\` after a contract change.
 */
${
  operations.length === 0
    ? ''
    : `
import { client } from './client.gen.js';
import type { ${types.join(', ')} } from './types.gen.js';
`
}${senders.join('')}`;
}
