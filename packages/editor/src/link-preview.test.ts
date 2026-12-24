import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { LinkRest } from './link-preview.ts';

const at = (pointerType: string, x = 0, buttons = 0) => ({
  pointerType,
  isPrimary: true,
  buttons,
  clientX: x,
  clientY: 0,
});

/** The links that opened, and whether the browser may end the press itself. */
function watched(hasPreview: (link: string) => boolean) {
  const opened: string[] = [];
  const rest = new LinkRest<string>((link, by) => {
    if (hasPreview(link)) opened.push(`${link} by ${by}`);
    return hasPreview(link);
  });
  const isLeftToBrowser = (): boolean => {
    let prevented = false;
    const swallowed = rest.ends({ preventDefault: () => (prevented = true) });
    assert.equal(swallowed, prevented);
    return !swallowed;
  };
  return { opened, rest, isLeftToBrowser };
}

await test('a long press on a link with no preview opens the link', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { opened, rest, isLeftToBrowser } = watched(
      (link) => link === 'note',
    );
    rest.down(at('touch'), 'https://example.com');
    mock.timers.tick(1000);
    rest.cancel();
    assert.deepEqual(opened, []);
    assert.equal(isLeftToBrowser(), true);

    rest.down(at('touch'), 'note');
    mock.timers.tick(1000);
    rest.cancel();
    assert.deepEqual(opened, ['note by touch']);
    assert.equal(isLeftToBrowser(), false);

    rest.down(at('touch'), 'https://example.com');
    mock.timers.tick(1000);
    assert.equal(isLeftToBrowser(), true);
  } finally {
    mock.timers.reset();
  }
});

await test('a short press, a scroll and a drag preview nothing', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { opened, rest, isLeftToBrowser } = watched(() => true);
    rest.down(at('touch'), 'note');
    mock.timers.tick(200);
    rest.cancel();
    rest.down(at('touch'), 'note');
    rest.move(at('touch', 30), 'note');
    mock.timers.tick(1000);
    rest.move(at('mouse', 0, 1), 'note');
    mock.timers.tick(1000);
    assert.deepEqual(opened, []);

    rest.move(at('mouse'), 'note');
    mock.timers.tick(300);
    rest.move(at('mouse', 4), 'note');
    mock.timers.tick(300);
    assert.deepEqual(opened, ['note by pointer']);
    assert.equal(isLeftToBrowser(), true);
  } finally {
    mock.timers.reset();
  }
});
