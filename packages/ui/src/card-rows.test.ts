import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CardPart } from './card-part.tsx';
import { Button } from './controls.tsx';
import { Card, ListRow } from './layout.tsx';
import { LoadingState } from './loading.tsx';
import { Meter } from './meter.tsx';
import { Notice } from './notice.tsx';
import { SettingsSurface } from './settings-layout.tsx';

const rowsIn = (markup: string): number =>
  markup.match(/ui-settings-row/g)?.length ?? 0;
const inCard = (children: ReactNode): string =>
  renderToStaticMarkup(h(Card, { responsive: true, children }));

for (const [name, message] of [
  ['notice', h(Notice, { tone: 'problem', message: 'It did not load.' })],
  ['loading state', h(LoadingState, { label: 'Loading keys' })],
] as const) {
  await test(`a ${name} between the rows of a card has the inset of a row`, () => {
    const markup = inCard(message);
    assert.equal(rowsIn(markup), 1);
    assert.match(markup, /ui-settings-row[^"]*py-3[^"]*coarse:px-4/);
  });

  await test(`a ${name} in a part of the card gets no second inset`, () => {
    assert.equal(rowsIn(inCard(h(CardPart, null, message))), 0);
    assert.equal(
      rowsIn(
        inCard(
          h(ListRow, { as: 'div', density: 'setting', children: message }),
        ),
      ),
      1,
    );
  });

  await test(`a ${name} outside a card of rows gets no inset`, () => {
    assert.equal(rowsIn(renderToStaticMarkup(message)), 0);
    assert.equal(rowsIn(renderToStaticMarkup(h(Card, null, message))), 0);
  });
}

await test('a button of a row that waits or is off has no surface on a phone', () => {
  const markup = inCard(
    h(ListRow, {
      as: 'div',
      density: 'setting',
      label: 'This browser',
      control: h(Button, { variant: 'secondary', disabled: true }, 'Add'),
    }),
  );
  assert.match(markup, /coarse:bg-transparent!/);
});

await test('a long value of a meter keeps the words of its label whole', () => {
  const markup = renderToStaticMarkup(
    h(
      SettingsSurface,
      null,
      h(Meter, {
        label: 'Seats',
        value: 5,
        max: 5,
        text: '5 of 5 used, including 0 pending invites',
      }),
    ),
  );
  assert.match(markup, /grid-cols-list-row-value/);
  assert.match(markup, /<span class="wrap-break-word">Seats<\/span>/);
});
