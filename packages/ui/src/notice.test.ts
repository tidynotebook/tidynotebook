import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Notice } from './notice.tsx';

await test('a dismissible notice has a named button and calls its dismiss action', () => {
  let dismissed = false;
  const props = {
    message: 'This link is blocked.',
    onDismiss: () => {
      dismissed = true;
    },
  };
  const markup = renderToStaticMarkup(createElement(Notice, props));
  assert.match(markup, /role="status"/);
  assert.match(
    markup,
    /<button[^>]*type="button"[^>]*><span>Dismiss<\/span><\/button>/,
  );
  const row = Notice(props);
  assert.ok(isValidElement<{ children: unknown }>(row));
  const notice = row.props.children;
  assert.ok(isValidElement<{ children: unknown[] }>(notice));
  const button = notice.props.children.at(-1);
  assert.ok(isValidElement<{ onClick: () => void }>(button));
  button.props.onClick();
  assert.equal(dismissed, true);
});

await test('a notice without a dismiss action adds no button', () => {
  const markup = renderToStaticMarkup(
    createElement(Notice, { message: 'Saved.' }),
  );
  assert.doesNotMatch(markup, /<button/);
});

await test('the action and Dismiss of a notice stay together', () => {
  const markup = renderToStaticMarkup(
    createElement(
      Notice,
      { message: 'The note changed.', onDismiss: () => {} },
      createElement('button', null, 'Review'),
    ),
  );
  assert.match(
    markup,
    /The note changed\.<\/span><div[^>]*><button>Review<\/button><button/,
  );
});
