import assert from 'node:assert/strict';
import test from 'node:test';
import {
  withoutEventStreams,
  withoutEventStreamType,
} from './event-streams.ts';

const client = `import { createSseClient } from '../core/serverSentEvents.gen.ts';
import type { Client } from './types.gen.ts';

export const createClient = (): Client => {
  const makeSseFn = (method: string) => async (options: object) => {
    return createSseClient({
      ...options,
      method,
    });
  };

  return {
    get: makeMethodFn('GET'),
    sse: {
      get: makeSseFn('GET'),
      put: makeSseFn('PUT'),
    },
    trace: makeMethodFn('TRACE'),
  } as Client;
};
`;

await test('the client keeps its calls and loses the event streams', () => {
  assert.equal(
    withoutEventStreams(client),
    `import type { Client } from './types.gen.ts';

export const createClient = (): Client => {
  return {
    get: makeMethodFn('GET'),
    trace: makeMethodFn('TRACE'),
  } as Client;
};
`,
  );
});

await test('the type of the client loses the event streams too', () => {
  assert.equal(
    withoutEventStreamType(`import type {
  ServerSentEventsOptions,
  ServerSentEventsResult,
} from '../core/serverSentEvents.gen.ts';

type SseFn = <TData>(
  options: TData,
) => Promise<ServerSentEventsResult<TData>>;

export type Client = CoreClient<RequestFn, SseFn> & {
  interceptors: Middleware;
};
`),
    `import type {
  ServerSentEventsOptions,
} from '../core/serverSentEvents.gen.ts';

export type Client = CoreClient<RequestFn> & {
  interceptors: Middleware;
};
`,
  );
});

await test('a client of another form is refused', () => {
  assert.throws(() => withoutEventStreams('export {};\n'), /no part/u);
  assert.throws(
    () => withoutEventStreams(`${client}export const streamSse = 1;\n`),
    /unknown event stream part/u,
  );
});
