import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient, createConfig, readOperatorTotals } from './operator.ts';

await test('the operator client sends the token of its caller and refuses an answer that differs from the contract', async () => {
  const requests: Request[] = [];
  const answers: unknown[] = [];
  const client = createClient(
    createConfig({
      baseUrl: 'https://notes.example',
      auth: () => 'operator-token',
      fetch: async (input, init) => {
        requests.push(new Request(input, init));
        return Response.json(answers.shift());
      },
    }),
  );
  const totals = {
    month: '2026-12',
    publishedTransferBytes: 5,
    downloadBytes: 0,
    objectWrites: 2,
    objectReads: 3,
  };
  answers.push(totals, { ...totals, objectReads: '3' });

  const read = await readOperatorTotals({ client });
  assert.deepEqual(read.data, totals);
  assert.equal(
    requests[0]?.headers.get('authorization'),
    'Bearer operator-token',
  );
  assert.ok((await readOperatorTotals({ client })).error);
});
