import assert from 'node:assert/strict';
import test from 'node:test';
import { problemMessage } from '../../app/problem-message.ts';
import { webLogger } from '../../logging.ts';
import { administrationProblem } from './administration-problem.ts';

await test('each refusal of an installation change has its own sentence', (t) => {
  t.mock.method(webLogger, 'emit', () => {});
  const other = administrationProblem({ code: 'a_new_reason', status: 409 });
  for (const code of [
    'setting_locked',
    'setting_required',
    'legal_document_unfinished',
    'mail_password_required',
    'open_registration_unavailable',
  ]) {
    const sentence = administrationProblem({ code, status: 409 });
    assert.notEqual(sentence, other, code);
    assert.ok(sentence.endsWith('.') && !sentence.includes('_'), code);
  }
});

await test('any other failure keeps the usual sentence', (t) => {
  t.mock.method(webLogger, 'emit', () => {});
  for (const error of [{ code: 'not_found', status: 404 }, undefined])
    assert.equal(administrationProblem(error), problemMessage(error));
});
