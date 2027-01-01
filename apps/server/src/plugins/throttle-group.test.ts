import assert from 'node:assert/strict';
import test from 'node:test';
import { throttleGroup } from './throttle-group.ts';

await test('the check of an export has the same kind of limit as the export', () => {
  assert.equal(throttleGroup('exportWorkspace'), 'archive');
  assert.equal(throttleGroup('inspectWorkspaceExport'), 'archive-check');
});
