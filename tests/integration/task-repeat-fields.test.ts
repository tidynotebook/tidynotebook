import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RepeatFields } from '../../apps/web/dist/features/tasks/repeat-fields.js';

await test('the monthly weekday preset is selected only when the saved rule matches it', async () => {
  const window = new Window();
  const date = '2026-12-08';
  try {
    for (const [ordinal, selected] of [
      [2, true],
      ['last', false],
    ] as const) {
      window.document.body.innerHTML = renderToStaticMarkup(
        createElement(RepeatFields, {
          date,
          rule: {
            anchor: date,
            interval: 1,
            pattern: { frequency: 'monthly', on: { ordinal, weekday: 2 } },
          },
          change: () => {},
          custom: false,
          setCustom: () => {},
        }),
      );
      const option = window.document.querySelector(
        '[data-menu-row="monthlyWeekday"]',
      );
      assert.equal(option?.textContent, 'Monthly on the second Tuesday');
      assert.equal(option?.getAttribute('aria-checked'), String(selected));
    }
  } finally {
    await window.happyDOM.close();
  }
});
