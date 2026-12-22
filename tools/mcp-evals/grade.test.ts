import assert from 'node:assert/strict';
import test from 'node:test';
import { failuresOf } from './grade.ts';

const before = { 'note Home/A.md': '# A\n\nOne', 'note Home/B.md': '# B' };

await test('a task passes only when it makes its change and no other change', () => {
  const task = { changes: [['note Home/A.md', '# A\n\nTwo']] as const };
  const grade = (after: Record<string, string>) =>
    failuresOf(task, before, after, 'Done.');

  assert.deepEqual(grade({ ...before, 'note Home/A.md': '# A\nTwo\n' }), []);
  assert.deepEqual(grade(before), ['No change of note Home/A.md.']);
  assert.deepEqual(grade({ ...before, 'note Home/A.md': '# A\n\nThree' }), [
    'Wrong end of note Home/A.md: "# A\\n\\nThree"',
  ]);
  assert.deepEqual(grade({ 'note Home/A.md': '# A\n\nTwo' }), [
    'Unexpected change of note Home/B.md: nothing',
  ]);
});
