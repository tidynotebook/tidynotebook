import assert from 'node:assert/strict';
import test from 'node:test';
import {
  adoptLegacyEnvironment,
  adoptLegacyEnvironmentNames,
  legacyEnvironmentWarning,
} from './environment-names.ts';

test('an old name still sets its new name', () => {
  const environment: Record<string, string | undefined> = {
    NOTESAPP_ORIGIN: 'https://notes.example.com',
  };
  assert.deepEqual(adoptLegacyEnvironmentNames(environment), [
    'NOTESAPP_ORIGIN',
  ]);
  assert.equal(environment['TIDYNOTEBOOK_ORIGIN'], 'https://notes.example.com');
});

test('the new name wins when both names are set', () => {
  const environment: Record<string, string | undefined> = {
    NOTESAPP_PORT: '4000',
    TIDYNOTEBOOK_PORT: '3000',
  };
  assert.deepEqual(adoptLegacyEnvironmentNames(environment), ['NOTESAPP_PORT']);
  assert.equal(environment['TIDYNOTEBOOK_PORT'], '3000');
});

test('an empty new name is set and wins', () => {
  const environment: Record<string, string | undefined> = {
    NOTESAPP_LOG_LEVEL: 'debug',
    TIDYNOTEBOOK_LOG_LEVEL: '',
  };
  adoptLegacyEnvironmentNames(environment);
  assert.equal(environment['TIDYNOTEBOOK_LOG_LEVEL'], '');
});

test('an environment with only new names has no old names', () => {
  const environment = { TIDYNOTEBOOK_HOST: '::', OTHER: 'x' };
  assert.deepEqual(adoptLegacyEnvironmentNames(environment), []);
  assert.deepEqual(environment, { TIDYNOTEBOOK_HOST: '::', OTHER: 'x' });
  assert.equal(legacyEnvironmentWarning([]), null);
});

test('the warning names the old settings and never their values', () => {
  const environment = {
    NOTESAPP_AUTH_SECRET: 'secret-value-that-must-not-print',
    NOTESAPP_HOST: '::',
  };
  const warning = legacyEnvironmentWarning(
    adoptLegacyEnvironmentNames(environment),
  );
  assert.ok(warning !== null);
  assert.match(warning, /NOTESAPP_AUTH_SECRET, NOTESAPP_HOST/);
  assert.doesNotMatch(warning, /secret-value|::/);
});

test('a process start writes one warning when an old name is set', () => {
  const lines: string[] = [];
  const environment = { NOTESAPP_HOST: '::' };
  adoptLegacyEnvironment(environment, (line) => lines.push(line));
  assert.equal(lines.length, 1);
  adoptLegacyEnvironment({ TIDYNOTEBOOK_HOST: '::' }, (line) =>
    lines.push(line),
  );
  assert.equal(lines.length, 1);
});
