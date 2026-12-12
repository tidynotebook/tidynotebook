import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseFailure, isLockTimeout, operational } from './errors.ts';

await test('database connection failures are unavailable and keep no private detail', () => {
  for (const code of ['08000', '08006', '57P01', '57P02', '57P03']) {
    const driver = {
      code,
      detail: 'private detail',
      query: 'private statement',
      parameters: ['private parameter'],
    };
    for (const failure of [
      driver,
      new Error('private wrapper', { cause: driver }),
    ]) {
      const error = operational(failure);
      assert.equal(error.kind, 'unavailable', code);
      assert.ok(error.cause instanceof DatabaseFailure);
      assert.equal(error.cause.sqlState, code);
      assert.equal(JSON.stringify(error).includes('private'), false);
      assert.equal(error.message.includes('private'), false);
      assert.equal(error.cause.message.includes('private'), false);
    }
  }
});

await test('a database defect remains unexpected', () => {
  assert.equal(operational({ code: '42601' }).kind, 'unexpected');
  assert.equal(operational({ code: 'XX000' }).kind, 'unexpected');
  assert.equal(operational({ code: '23505' }).kind, 'unexpected');
});

await test('database capacity failures have their own class', () => {
  assert.equal(operational({ code: '53300' }).kind, 'capacity');
});

await test('database lock and statement timeouts keep their timeout class', () => {
  assert.equal(operational({ code: '55P03' }).kind, 'timeout');
  assert.equal(operational({ code: '57014' }).kind, 'timeout');
});

await test('a lock wait timeout stays readable after the store wraps it', () => {
  const driver = { code: '55P03', detail: 'private detail' };
  assert.equal(isLockTimeout(driver), true);
  assert.equal(isLockTimeout(operational(driver)), true);
  assert.equal(isLockTimeout(operational({ code: '57014' })), false);
  assert.equal(isLockTimeout(new Error('down')), false);
});
