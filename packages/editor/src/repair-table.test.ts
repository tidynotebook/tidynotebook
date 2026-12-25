import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import { noteMarkdown, parsedWhole } from './language.ts';
import { repairTableSpec } from './repair-table.ts';
import { tableAt } from './table-grid.ts';

/** The note after a repair with the cursor before `at`, or null. */
function repaired(doc: string, at: string, readOnly = false): string | null {
  const state = parsedWhole(
    EditorState.create({
      doc,
      selection: { anchor: doc.indexOf(at) },
      extensions: [noteMarkdown(), EditorState.readOnly.of(readOnly)],
    }),
  );
  const spec = repairTableSpec(state);
  if (spec === null) return null;
  const next = parsedWhole(state.update(spec).state);
  const { head } = next.selection.main;
  assert.ok(next.sliceDoc(head).startsWith(at.includes('-') ? 'Day' : at));
  assert.ok(tableAt(next, next.doc.toString().indexOf('Day')));
  return next.doc.toString();
}

const broken = [
  'Plan',
  '',
  '| Day | Garden |',
  '| :-- | -----: | --- |',
  '| Mon | Dig    |',
  '',
  'End',
].join('\n');

await test('a repair writes only the dash line, from each line of the table', () => {
  const right = broken.replace('| :-- | -----: | --- |', '| :-- | -----: |');
  for (const at of ['Day', ':--', 'Dig'])
    assert.equal(repaired(broken, at), right);
  assert.equal(
    repaired(broken.replace(' | --- |', ' |').replace('| :-- ', ''), 'Dig'),
    broken.replace('| :-- | -----: | --- |', '| --: | ------ |'),
  );
});

await test('a repair counts the cells as the parser does', () => {
  assert.equal(
    repaired('|Day\\|Night|Garden|\n|---|---|---|\n|Mon|Dig|', 'Mon'),
    '|Day\\|Night|Garden|\n|----------|------|\n|Mon|Dig|',
  );
  assert.equal(
    repaired('Plan:\n> | Day | Dig |\n> | --- |\n> | Mon | x |', 'Mon'),
    'Plan:\n> | Day | Dig |\n> | --- | --- |\n> | Mon | x |',
  );
  assert.equal(
    repaired('Plan:\n| Day | Dig |\n| --- |\n| Mon | x |', 'Mon'),
    'Plan:\n| Day | Dig |\n| --- | --- |\n| Mon | x |',
  );
});

await test('a repair keeps the alignment that a person set', () => {
  assert.equal(
    repaired(
      '| Day | Dig | Who |\n|:---:--|--- : --|: ---|\n| Mon | x | Ann |',
      'Mon',
    ),
    '| Day | Dig | Who |\n|:---:|----:|:----|\n| Mon | x | Ann |',
  );
});

await test('a repair is only for a broken table at the cursor', () => {
  assert.equal(repaired(broken, 'Plan'), null);
  assert.equal(repaired(broken, 'End'), null);
  assert.equal(repaired(broken, 'Dig', true), null);
  assert.equal(repaired(broken.replace(' | --- |', ' |'), 'Dig'), null);
  assert.equal(repaired(`\`\`\`\n${broken}\n\`\`\``, 'Dig'), null);
  assert.equal(repaired('Plan:\n| Day | Dig |\n| --- |', 'Plan'), null);
  assert.equal(repaired('Day | Dig\nMon | x', 'Mon'), null);
});
