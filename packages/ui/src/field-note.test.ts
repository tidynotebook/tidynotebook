/** The line below a field is there before the error, so an error moves nothing. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Button, TextField } from './controls.tsx';
import { DialogFooter } from './dialog.tsx';
import { PhoneSheetContext } from './dialog-layout-context.ts';
import { FormProblem } from './form-problem.tsx';

const field = (props: object): string =>
  renderToStaticMarkup(
    createElement(TextField, {
      id: 'name',
      label: 'Name',
      value: '',
      onChange: () => undefined,
      ...props,
    }),
  );

await test('a field that can fail holds a line for its error', () => {
  for (const props of [{ required: true }, { error: '' }]) {
    const html = field(props);
    assert.match(html, /class="grid [^"]*" data-can-fail=""/);
    assert.match(html, /<span class="invisible">The server had a problem\./);
    assert.doesNotMatch(html, /role="alert"/);
  }
});

await test('a field that cannot fail holds a line only in a column with one that can', () => {
  const html = field({});
  assert.match(html, /class="hidden field-line:grid /);
  assert.doesNotMatch(html, /data-can-fail/);
});

await test('an error stands in the place of the hint', () => {
  const html = field({ hint: 'Use one word.', error: 'Enter a name.' });
  assert.match(html, /<p class="invisible" id="name-hint">/);
  assert.match(
    html,
    /<p class="[^"]*" id="name-error" role="alert">Enter a name\.</,
  );
  assert.match(html, /aria-describedby="[^"]*name-error[^"]*"/);
});

await test('a field can hold the lines of its longest error', () => {
  assert.match(
    field({ error: '', longestError: 'Enter a longer name.' }),
    /<span class="invisible">Enter a longer name\.<\/span>/,
  );
});

const footer = (phone: boolean): string =>
  renderToStaticMarkup(
    createElement(
      PhoneSheetContext.Provider,
      { value: phone },
      createElement(DialogFooter, {
        problem: createElement(FormProblem, { message: 'Try again.' }),
        children: createElement(Button, null, 'Save'),
      }),
    ),
  );

await test('a failure stands where it does not move the buttons of a dialog', () => {
  const panel = footer(false);
  assert.ok(panel.indexOf('role="alert"') > panel.indexOf('Save'));
  const sheet = footer(true);
  const alert = sheet.indexOf('role="alert"');
  assert.ok(alert !== -1 && alert < sheet.indexOf('Save'));
});

await test('a form with no failure shows no box', () => {
  assert.equal(
    renderToStaticMarkup(createElement(FormProblem, { message: '' })),
    '',
  );
});
