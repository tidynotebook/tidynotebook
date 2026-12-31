/** No box around the body of a dialog cuts its scroll bar or a focus ring. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Window } from 'happy-dom';

const css = readFileSync(
  new URL('../../packages/ui/src/theme.css', import.meta.url),
  'utf8',
);

await test('a box that clips opens around the body, and still shrinks', () => {
  const rule = /^\[data-dialog-inset\][^{]*\{[^}]*\}/m.exec(css)?.[0];
  assert.ok(rule);
  const window = new Window();
  const { document } = window;
  document.head.innerHTML = `<style>.overflow-hidden { overflow: hidden; } ${rule}</style>`;
  document.body.innerHTML = `
    <div id="panel" class="overflow-hidden" data-dialog-inset>
      <div id="outer" class="overflow-hidden">
        <form id="form" class="overflow-hidden">
          <div id="body" class="ui-scroll-region overflow-hidden" data-ring-room></div>
          <p id="footer" class="overflow-hidden"></p>
        </form>
      </div>
    </div>`;
  /** @param {string} id */
  const style = (id) => {
    const element = document.getElementById(id);
    assert.ok(element, id);
    return window.getComputedStyle(element);
  };
  for (const id of ['outer', 'form']) {
    assert.equal(style(id).overflow, 'visible', id);
    assert.equal(Number.parseFloat(style(id).minHeight), 0, id);
  }
  for (const id of ['panel', 'body', 'footer'])
    assert.equal(style(id).overflow, 'hidden', id);
});
