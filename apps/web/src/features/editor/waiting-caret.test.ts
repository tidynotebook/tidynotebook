import assert from 'node:assert/strict';
import test from 'node:test';
import {
  leaveCaret,
  readLeftCaret,
  textHasFocus,
  waitForInput,
} from './waiting-caret.ts';

/** A note that takes no input, with a page whose focus the test moves. */
function openBlockedNote(hadFocus = false) {
  const log: string[] = [];
  const page = { focusIsFree: true, control: false };
  const contentDOM = new EventTarget();
  const end = waitForInput(
    {
      contentDOM,
      posAtCoords: ({ x }: { x: number }) => x,
      dispatch: (...[change]: unknown[]) => {
        log.push(JSON.stringify(change));
      },
      focus: () => log.push('focus'),
    },
    () => page.focusIsFree,
    () => page.control,
    hadFocus,
  );
  return {
    log,
    page,
    end,
    press: (pointerType: string) =>
      contentDOM.dispatchEvent(
        Object.assign(new Event('click'), { pointerType, clientX: 7 }),
      ),
  };
}

await test('a press on a note that waits gets the caret when input opens', () => {
  const { log, press, end } = openBlockedNote();
  press('touch');
  assert.equal(log.length, 1);
  assert.match(log[0] ?? '', /"anchor":7/);
  end(true);
  assert.equal(log[1], 'focus');
});

await test('the editor places the caret of a mouse itself', () => {
  const { log, press, end } = openBlockedNote();
  press('mouse');
  end(true);
  assert.deepEqual(log, ['focus']);
});

await test('the focus stays with a control that the person moved to', () => {
  const { log, page, press, end } = openBlockedNote();
  press('mouse');
  page.focusIsFree = false;
  end(true);
  assert.deepEqual(log, []);
});

await test('a press on a task box is no press on the text', () => {
  const { log, page, press, end } = openBlockedNote();
  page.control = true;
  press('touch');
  end(true);
  assert.deepEqual(log, []);
});

await test('a note with no press, or one that closed, takes no focus', () => {
  const quiet = openBlockedNote();
  quiet.end(true);
  assert.deepEqual(quiet.log, []);
  const closed = openBlockedNote();
  closed.press('mouse');
  closed.end(false);
  assert.deepEqual(closed.log, []);
});

await test('a note that had the focus gets it back without a press', () => {
  const { log, end } = openBlockedNote(true);
  end(true);
  assert.deepEqual(log, ['focus']);
  const moved = openBlockedNote(true);
  moved.page.focusIsFree = false;
  moved.end(true);
  assert.deepEqual(moved.log, []);
});

await test('the active element decides, also when the window has no focus', () => {
  const contentDOM = new EventTarget();
  const view = (activeElement: EventTarget | null) => ({
    contentDOM,
    root: { activeElement },
    hasFocus: false,
  });
  assert.equal(textHasFocus(view(contentDOM)), true);
  assert.equal(textHasFocus(view(new EventTarget())), false);
  assert.equal(textHasFocus(view(null)), false);
});

await test('the end says whether the person still waits to type', () => {
  assert.equal(openBlockedNote().end(false), false);
  assert.equal(openBlockedNote(true).end(false), true);
});

await test('an editor that mounts two times in one step reads the caret each time', async () => {
  leaveCaret({ fileId: 'note', at: 4 });
  assert.equal(readLeftCaret('note'), 4);
  assert.equal(readLeftCaret('note'), 4);
  assert.equal(readLeftCaret('other'), null);
  await new Promise((done) => setTimeout(done, 5));
  assert.equal(readLeftCaret('note'), null);
});
