import assert from 'node:assert/strict';
import test from 'node:test';
import { debugIdOf, mapWithDebugId } from './debug-ids.ts';

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

await test('the same bytes always give the same debug ID', () => {
  const script = bytes('export const a = 1;');
  assert.match(debugIdOf(script), uuid);
  assert.equal(debugIdOf(script), debugIdOf(Uint8Array.from(script)));
  assert.notEqual(debugIdOf(script), debugIdOf(bytes('export const a = 2;')));
});

await test('the map gets the debug ID and keeps its mappings', () => {
  const id = debugIdOf(bytes('console.log(1);\n'));
  const map: unknown = JSON.parse(
    mapWithDebugId(JSON.stringify({ version: 3, mappings: 'AAAA' }), id),
  );
  assert.deepEqual(map, { version: 3, mappings: 'AAAA', debug_id: id });
  assert.throws(() => mapWithDebugId('[]', id));
});
