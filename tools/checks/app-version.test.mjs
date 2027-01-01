import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const html = readFileSync(
  new URL('../../apps/web/index.html', import.meta.url),
  'utf8',
);
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(
  ([element]) => element.includes("'app-version'"),
);
await test('the document holds one place for the version and one for the commit', () => {
  assert.equal(html.match(/="__TIDYNOTEBOOK_VERSION__"/g)?.length, 1);
  assert.equal(html.match(/="__TIDYNOTEBOOK_COMMIT__"/g)?.length, 1);
});
await test('the version line shows the version of its own document, before a module loads', () => {
  assert.ok(script?.[1]);
  assert.ok(script.index < html.indexOf('<script type="module"'));
  /** @type {unknown[]} */
  let content = [];
  class HTMLElement {
    connectedCallback() {}
    /** @param {unknown[]} nodes */
    replaceChildren(...nodes) {
      content = nodes;
    }
  }
  /** @type {Map<string, typeof HTMLElement>} */
  const elements = new Map();
  const version = '0.39.0+main.f42ca30f';
  runInNewContext(script[1], {
    HTMLElement,
    customElements: {
      /** @param {string} name @param {typeof HTMLElement} type */
      define: (name, type) => elements.set(name, type),
    },
    document: {
      createElement: () => ({}),
      documentElement: { dataset: { version } },
    },
  });
  const Line = elements.get('app-version');
  assert.ok(Line);
  new Line().connectedCallback();
  assert.deepEqual(content, [
    'Version ',
    { className: 'select-all', textContent: version },
  ]);
});
