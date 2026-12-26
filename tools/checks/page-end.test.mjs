import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const html = readFileSync(
  new URL('../../apps/web/index.html', import.meta.url),
  'utf8',
);
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(
  ([element]) => element.includes('notesapp:page-end'),
);
await test('the page passes its end on, with a listener older than each module', () => {
  assert.ok(script?.[1]);
  assert.ok(script.index < html.indexOf('<script type="module"'));
  const page = new EventTarget();
  runInNewContext(script[1], { window: page, CustomEvent });
  /** @type {unknown[]} */
  const ends = [];
  page.addEventListener('notesapp:page-end', (event) => {
    assert.ok(event instanceof CustomEvent);
    ends.push(event.detail);
  });
  const leave = new Event('pagehide');
  page.dispatchEvent(leave);
  assert.equal(ends.length, 1);
  assert.equal(ends[0], leave);
});
