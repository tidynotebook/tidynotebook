import assert from 'node:assert/strict';
import test from 'node:test';
import { isTemplateCommand, templateCommands } from './template-commands.ts';

const ran: string[] = [];
const rows = (templates: readonly { id: string; label: string }[]) =>
  templateCommands(
    templates,
    'Insert',
    (id) => ran.push(id),
    () => ran.push('step'),
  );

await test('each template has a row that inserts it', () => {
  const [row, ...rest] = rows([{ id: 'one', label: 'Meeting' }]);
  assert.ok(row);
  assert.equal(rest.length, 0);
  assert.equal(row.label, 'Meeting');
  assert.equal(row.keywords, 'template');
  row.after();
  assert.deepEqual(ran.splice(0), ['one']);
});

await test('with no template, the search for one opens the step', () => {
  const [row, ...rest] = rows([]);
  assert.ok(row);
  assert.equal(rest.length, 0);
  assert.equal(row.label, 'Template');
  assert.equal(row.quiet, true);
  assert.equal(isTemplateCommand(row.id), true);
  row.after();
  assert.deepEqual(ran.splice(0), ['step']);
});
