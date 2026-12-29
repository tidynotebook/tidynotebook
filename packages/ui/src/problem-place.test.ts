import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { placeProblem } from './problem-place.ts';

const page = new Window();
Object.assign(globalThis, {
  window: page,
  document: page.document,
  getComputedStyle: () => ({ paddingBottom: '0px', height: '200px' }),
});

/** A panel of 200 px at 100 px from the top, with a problem of 60 px. */
function dialog(height: number, canGrow = true) {
  let windowHeight = height;
  let up = 0;
  const [root, panel, footer, buttons, problem] = Array.from(
    { length: 5 },
    () => document.createElement('div'),
  );
  assert.ok(root && panel && footer && buttons && problem);
  root.append(panel);
  panel.append(footer);
  footer.append(buttons, problem);
  panel.setAttribute('role', 'dialog');
  footer.setAttribute('data-dialog-footer', '');
  const added = () => (problem.style.display === 'none' ? 0 : 60);
  const box = (element: HTMLElement, rect: () => object) =>
    Object.assign(element, { getBoundingClientRect: rect });
  box(root, () => ({ bottom: windowHeight }));
  const above = () => added() * up;
  box(panel, () => ({
    top: 100 - above(),
    bottom: 300 + (canGrow ? added() - above() : 0),
  }));
  box(buttons, () => ({ top: 260 - (canGrow ? above() : added()) }));
  const resize = (next: number) => {
    windowHeight = next;
    up = 0.5;
    page.dispatchEvent(new page.Event('resize'));
  };
  return { problem, panel, resize };
}

await test('a problem with room below the buttons stays there', () => {
  const { problem, panel } = dialog(400);
  placeProblem(problem);
  assert.equal(problem.dataset.above, undefined);
  assert.equal(panel.style.maxHeight, '');
});

for (const [name, height, canGrow] of [
  ['the window has no room', 340, true],
  ['the panel cannot grow', 800, false],
] as const)
  await test(`a problem stands above the buttons when ${name}`, () => {
    const { problem, panel } = dialog(height, canGrow);
    const release = placeProblem(problem);
    assert.equal(problem.dataset.above, '');
    assert.equal(panel.style.maxHeight, '200px');
    release();
    assert.equal(problem.dataset.above, undefined);
    assert.equal(panel.style.maxHeight, '');
  });

await test('a new size of the window places the problem again', () => {
  const { problem, panel, resize } = dialog(340);
  const release = placeProblem(problem);
  resize(329);
  assert.equal(problem.dataset.above, '');
  assert.equal(panel.style.maxHeight, '200px');
  resize(400);
  assert.equal(problem.dataset.above, undefined);
  assert.equal(panel.style.maxHeight, '');
  resize(329);
  assert.equal(problem.dataset.above, '');
  release();
  resize(328);
  assert.equal(problem.dataset.above, undefined);
});

await test('a problem outside a dialog keeps its place', () => {
  const alone = document.createElement('div');
  placeProblem(alone);
  assert.equal(alone.dataset.above, undefined);
});
