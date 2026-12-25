import assert from 'node:assert/strict';
import test from 'node:test';
import type { Task } from '@tidynotebook/core';
import { createStepIds } from '../../lib/task-step-ids.ts';
import type { StepChange } from '../../lib/task-steps.ts';
import { draftDescription } from './row-draft.ts';

const saved = '- [ ] One\n- [ ] Two';
const original: Task = {
  id: 'task',
  title: 'Plan the party',
  description: saved,
  workspaceId: 'workspace',
  position: 'a',
  occurrenceId: 'occurrence',
  revision: 1,
  state: 'open',
  assigneeId: null,
  createdBy: 'owner',
  createdByGrant: null,
  due: null,
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
};

/** The change that the side panel makes in the first step. */
function sidePanel(
  operation: (
    ids: ReturnType<typeof createStepIds>,
    one: number,
  ) => Parameters<typeof ids.apply>[0],
) {
  const ids = createStepIds();
  ids.take(saved);
  const [one = -1] = ids.newest().ids;
  const change = operation(ids, one);
  return (description: string) => ids.apply(change, description);
}
const check = sidePanel((ids, one) =>
  ids.done(one, { text: 'One', done: true }),
);
const mine = sidePanel((ids, one) =>
  ids.words(one, 'Mine', { text: 'One', done: false }),
);

/** What an open editor has after a change of the side panel. */
function after(description: string, change: (text: string) => StepChange) {
  let base = saved;
  let words = description;
  const draft = draftDescription({ original, description }, (task, text) => {
    base = task.description;
    words = text;
  });
  const takes = draft.takes(change);
  const message = draft.apply(change);
  return { takes, base, words, message };
}

await test('an open editor takes a check mark into its base and its words', () => {
  assert.deepEqual(after(`${saved}\nMore`, check), {
    takes: true,
    base: '- [x] One\n- [ ] Two',
    words: '- [x] One\n- [ ] Two\nMore',
    message: undefined,
  });
});

await test('an editor that changed the step keeps its base, so its save finds the conflict', () => {
  const words = '- [ ] Other\n- [ ] Two';
  const { message, ...draft } = after(words, check);
  assert.deepEqual(draft, { takes: false, base: saved, words });
  assert.match(message ?? '', /^The step "One" changed/);
});

await test('words for a step that the editor changed become a new step in it', () => {
  const { message, ...draft } = after('- [ ] Other\n- [ ] Two', mine);
  assert.deepEqual(draft, {
    takes: true,
    base: '- [ ] Mine\n- [ ] Two',
    words: '- [ ] Other\n- [ ] Mine\n- [ ] Two',
  });
  assert.match(message ?? '', /new step: "Mine"$/);
});
