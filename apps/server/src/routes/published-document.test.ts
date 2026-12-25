import { publicLayout } from './public-layout.ts';
/**
 * The document that a published link answers, in every state.
 *
 * The page has one answer for every state of a link, so each of the four states
 * is a case here. The module reads no store, so the checks are direct: one view
 * goes in and one document comes out.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { productName } from '@tidynotebook/core';
import {
  emptyListSentence,
  escapeAttribute,
  escapeText,
  lockedHint,
  lockedSentence,
  lockedWarning,
  noteBodyClasses,
  publishedDocument,
  publishedDocumentClasses,
  readableNoteName,
  reportedSentence,
  reportHeading,
  reportReasonWords,
  unavailableHint,
  unavailableSentence,
  type PublishedPageView,
} from './published-document.ts';

/** One document of a view, with the stylesheet of a built shell. */
function documentOf(view: PublishedPageView, stylesheets = ['/assets/a.css']) {
  return publishedDocument({
    view,
    stylesheets,
    formAction: '/published/abc',
  });
}

await test('a link that opens nothing names it and the one way on', () => {
  const html = documentOf({ kind: 'unavailable' });
  assert.match(html, new RegExp(`<h1 [^>]*>${unavailableSentence}</h1>`));
  assert.ok(html.includes(unavailableHint));
  // The words of a locked link are not on this page, so the reader learns
  // nothing about the cause.
  assert.ok(!html.includes(lockedSentence));
  assert.ok(!html.includes(lockedHint));
  assert.ok(!html.includes('<form'));
  assert.ok(!html.includes('<script'));
});

await test('a locked link shows a password form ready for input', () => {
  const html = documentOf({ kind: 'locked' });
  assert.match(html, new RegExp(`<h1 [^>]*>${lockedSentence}</h1>`));
  assert.ok(html.includes(lockedHint));
  assert.ok(!html.includes(unavailableHint));
  // The one field takes the focus, so a reader can type at once.
  assert.match(html, /<input [^>]*name="password"[^>]* autofocus/);
  assert.ok(html.includes('method="post"'));
  assert.ok(html.includes('name="password"'));
  // A password field makes a browser offer the password of an account.
  assert.ok(!html.includes('type="password"'));
  assert.match(html, /<input [^>]*name="password"[^>]* autocomplete="off"/);
  assert.ok(html.includes('Password of the shared page</label>'));
  assert.ok(html.includes(lockedWarning));
  assert.doesNotMatch(html, /aria-invalid|published-access-error/);
  // The form names the address of the page, so an unlock returns to it.
  assert.ok(html.includes('action="/published/abc"'));
  assert.ok(!html.includes('<script'));
});

await test('a rejected password keeps focus and identifies the invalid field', () => {
  const html = publishedDocument({
    view: { kind: 'locked' },
    stylesheets: [],
    formAction: '/published/abc',
    accessFailed: true,
  });
  assert.match(
    html,
    /<input [^>]*name="password"[^>]* autofocus [^>]*aria-invalid="true" aria-describedby="published-access-error"/,
  );
  assert.match(html, /id="published-access-error"[^>]* role="alert"/);
});

await test('a link that opens nothing is one short block in the middle', () => {
  const middle =
    /<main class="[^"]*\bmin-h-dvh\b[^"]*\bmax-w-sm\b[^"]*\bjustify-center\b/;
  assert.match(documentOf({ kind: 'unavailable' }), middle);
  // The sign-in page has this block, so the password form of a note does not.
  assert.doesNotMatch(documentOf({ kind: 'locked' }), middle);
  // A note keeps the note column, so its text reads at the note measure.
  const note = documentOf({
    kind: 'note',
    name: null,
    body: '<p>text</p>',
    listHref: null,
  });
  assert.doesNotMatch(note, middle);
  assert.match(note, /<main class="[^"]*\bmax-w-note\b/);
});

await test('the document loads every stylesheet of the built shell', () => {
  const html = documentOf({ kind: 'unavailable' }, ['/assets/one.css']);
  assert.ok(html.includes('<link rel="stylesheet" href="/assets/one.css">'));
  assert.equal(html.split('rel="stylesheet"').length - 1, 1);
});

await test('a build with no shell document still answers a readable page', () => {
  const html = documentOf({ kind: 'unavailable' }, []);
  assert.ok(!html.includes('rel="stylesheet"'));
  assert.ok(html.includes(unavailableSentence));
});

await test('the list of a folder link names every note and its folder', () => {
  const html = documentOf({
    kind: 'list',
    notes: [
      { name: 'Day one', folder: null, href: '/published/abc?note=1' },
      { name: 'Day two', folder: 'Week <1>', href: '/published/abc?note=2' },
    ],
  });
  assert.ok(html.includes('><bdi>Day one</bdi></a></li>'));
  assert.ok(html.includes('href="/published/abc?note=2"'));
  assert.match(html, /Day two<\/bdi><\/a> <span [^>]*>· <bdi>Week &lt;1&gt;</);
  assert.ok(!html.includes('.md'));
});

await test('an empty folder names what is missing', () => {
  const html = documentOf({ kind: 'list', notes: [] });
  assert.ok(html.includes(emptyListSentence));
  assert.ok(!html.includes('<li>'));
});

await test('a note of a folder link offers the way back to the list', () => {
  const html = documentOf({
    kind: 'note',
    name: null,
    body: '<h1>Day one</h1>',
    listHref: '/published/abc',
  });
  assert.ok(html.includes('All notes'));
  assert.ok(html.includes('<h1>Day one</h1>'));
});

await test('a note with no heading shows its name', () => {
  const html = documentOf({
    kind: 'note',
    name: 'Milk & eggs',
    body: '',
    listHref: null,
  });
  assert.match(html, /<article [^>]*><h1 dir="auto">Milk &amp; eggs<\/h1>/);
});

await test('a note link offers no list, because it opens one note', () => {
  const html = documentOf({
    kind: 'note',
    name: null,
    body: '<p>text</p>',
    listHref: null,
  });
  assert.ok(!html.includes('All notes'));
});

await test('every state of the page has the product name as its title', () => {
  const views: readonly PublishedPageView[] = [
    { kind: 'unavailable' },
    { kind: 'locked' },
    {
      kind: 'note',
      name: null,
      body: '<h1>Day one</h1><p>text</p>',
      listHref: null,
    },
    {
      kind: 'list',
      notes: [{ name: 'Day one', folder: null, href: '/published/abc' }],
    },
    { kind: 'report', reasons: ['spam'] },
    { kind: 'reported' },
  ];
  for (const view of views) {
    const html = documentOf(view);
    assert.equal(html.split('<title>').length - 1, 1, view.kind);
    assert.ok(html.includes(`<title>${productName}</title>`), view.kind);
    assert.ok(
      html.indexOf('<meta charset="utf-8">') < html.indexOf('rel="icon"'),
    );
    assert.ok(html.includes('href="/favicon.ico"'));
    assert.ok(html.includes('href="/favicon.svg"'));
    assert.ok(html.includes('href="/apple-touch-icon.png"'));
    assert.ok(!html.includes('rel="manifest"'));
  }
});

await test('the body of an open note is unchanged and is the only place of its words', () => {
  const body = '<h1>Day one</h1><p>Secret plan</p>';
  const html = documentOf({ kind: 'note', name: null, body, listHref: null });
  assert.ok(
    html.includes(
      `<article class="${noteBodyClasses}" dir="auto">${body}</article>`,
    ),
  );
  // The document writes no heading of its own above the body.
  assert.equal(html.split('<h1').length - 1, 1);
  const head = html.slice(0, html.indexOf('</head>'));
  assert.ok(!head.includes('Day one'));
  assert.ok(!head.includes('Secret plan'));
});

await test('every state writes the one link preview block in its head', () => {
  const block = '<meta property="og:title" content="Tidy Notebook">';
  const views: readonly PublishedPageView[] = [
    { kind: 'unavailable' },
    { kind: 'locked' },
    {
      kind: 'note',
      name: null,
      body: '<p>text</p>',
      listHref: '/published/abc',
    },
    { kind: 'list', notes: [] },
    { kind: 'report', reasons: ['spam'] },
    { kind: 'reported' },
  ];
  for (const view of views) {
    const html = publishedDocument({
      view,
      stylesheets: [],
      formAction: '/published/abc',
      linkPreview: block,
    });
    const head = html.slice(0, html.indexOf('</head>'));
    assert.equal(head.split(block).length - 1, 1, view.kind);
    assert.ok(
      head.includes('<meta name="robots" content="noindex, nofollow">'),
    );
  }
  // A composition with no card writes no tag.
  assert.ok(!documentOf({ kind: 'unavailable' }).includes('og:'));
});

await test('an address that holds a quote cannot start an attribute', () => {
  const html = documentOf({
    kind: 'list',
    notes: [
      { name: 'One', folder: null, href: '/published/abc" onload="alert(1)' },
    ],
  });
  // The quote is escaped, so the value stays inside the one attribute and
  // `onload` is text of that value rather than an attribute of its own.
  assert.ok(!html.includes('onload="'));
  assert.ok(html.includes('&quot; onload=&quot;'));
});

await test('the page follows the light or dark preference of the reader', () => {
  // Issue 210: the page stated a dark appearance for every reader. A root
  // with no appearance takes the palette of the device from the stylesheet.
  for (const page of [
    documentOf({ kind: 'unavailable' }),
    documentOf({ kind: 'locked' }),
  ]) {
    assert.match(page, /<html lang="en">/);
    assert.equal(page.includes('data-theme'), false);
  }
});

await test('the page asks a crawler to keep it out of an index', () => {
  const html = documentOf({ kind: 'unavailable' });
  assert.ok(html.includes('<meta name="robots" content="noindex, nofollow">'));
});

await test('escaping covers the characters that open markup', () => {
  assert.equal(escapeText('a & b < c > d'), 'a &amp; b &lt; c &gt; d');
  assert.equal(escapeAttribute(`a"b'c`), 'a&quot;b&#39;c');
});

await test('a note name hides the folder and the one stored suffix', () => {
  assert.equal(readableNoteName('notes/trip/day-one.md'), 'day-one');
  assert.equal(readableNoteName('day-one.md'), 'day-one');
  // A stored path that holds no suffix keeps its last segment.
  assert.equal(readableNoteName('notes/trip'), 'trip');
});

await test('every class of the document is one token of the named scale', () => {
  assert.ok(publishedDocumentClasses.length > 0);
  for (const name of publishedDocumentClasses) {
    assert.ok(!name.includes(' '), name);
    assert.notEqual(name, '');
  }
});

await test('every state of a live link carries the report link, and a closed link does not', () => {
  const reportHref = '/published/abc/report';
  const note = publishedDocument({
    view: { kind: 'note', name: null, body: '<p>x</p>', listHref: null },
    stylesheets: [],
    formAction: '/published/abc',
    reportHref,
  });
  assert.ok(note.includes(`href="${reportHref}"`));
  assert.ok(note.includes('Report this page'));
  const list = publishedDocument({
    view: { kind: 'list', notes: [] },
    stylesheets: [],
    formAction: '/published/abc',
    reportHref,
  });
  assert.ok(list.includes(`href="${reportHref}"`));
  const at = (view: PublishedPageView) =>
    publishedDocument({
      view,
      stylesheets: [],
      formAction: '/published/abc',
      reportHref,
    });
  assert.ok(at({ kind: 'locked' }).includes(`href="${reportHref}"`));
  assert.ok(!at({ kind: 'unavailable' }).includes(reportHref));
});

await test('the report form offers every reason and holds no script', () => {
  const html = publishedDocument({
    view: { kind: 'report', reasons: ['phishing', 'spam', 'other'] },
    stylesheets: ['/assets/a.css'],
    formAction: '/published/abc/report',
    reportBackHref: '/published/abc',
  });
  assert.ok(html.includes(`>${reportHeading}</h1>`));
  assert.ok(html.includes('action="/published/abc/report"'));
  assert.ok(html.includes('href="/published/abc">Back to shared page'));
  assert.ok(html.includes('method="post"'));
  assert.ok(html.includes('value="phishing" checked'));
  assert.ok(!html.includes('value="spam" checked'));
  assert.ok(html.includes(reportReasonWords.spam));
  assert.ok(html.includes('name="note"'));
  assert.ok(!/<script|\son[a-z]+=/i.test(html));
});

await test('the answer after a report says one sentence', () => {
  const html = documentOf({ kind: 'reported' });
  assert.ok(html.includes(reportedSentence));
  assert.ok(!html.includes('<form'));
});

await test('a note with a diagram names the one diagram script and no inline one', () => {
  // The script is a file of the build that waits for the document, and only the
  // page of a note carries it.
  const view: PublishedPageView = {
    kind: 'note',
    name: null,
    body: '<pre data-diagram="mermaid">graph TD;</pre>',
    listHref: null,
  };
  const html = publishedDocument({
    view,
    stylesheets: ['/assets/a.css'],
    formAction: '/published/abc',
    pageScript: '/assets/published-page-M0Ar9lYV.js',
  });
  assert.ok(
    html.includes(
      '<script src="/assets/published-page-M0Ar9lYV.js" defer></script>',
    ),
  );
  assert.equal(html.split('<script').length - 1, 1);
  // The placeholder stays the source of the diagram for a reader with no
  // script.
  assert.ok(html.includes('<pre data-diagram="mermaid">graph TD;</pre>'));
  // With no script, and in every state that is not a note, the page holds
  // no script at all.
  assert.ok(!documentOf(view).includes('<script'));
  const locked = publishedDocument({
    view: { kind: 'locked' },
    stylesheets: [],
    formAction: '/published/abc',
    pageScript: '/assets/published-page-M0Ar9lYV.js',
  });
  assert.ok(!locked.includes('<script'));
});

await test('published notes and lists use one footer outside the reading column', () => {
  for (const view of [
    {
      kind: 'note',
      name: null,
      body: '<h1>Trip to Lisbon</h1>',
      listHref: null,
    },
    { kind: 'list', notes: [] },
  ] satisfies PublishedPageView[]) {
    const html = publishedDocument({
      view,
      stylesheets: [],
      formAction: '/published/demo',
      reportHref: '/published/demo/report',
      footer: {
        columns: [
          {
            title: 'Legal',
            links: [
              {
                label: 'Operator terms',
                href: 'https://operator.example/terms',
              },
            ],
          },
        ],
      },
    });
    assert.equal((html.match(/<footer/g) ?? []).length, 1);
    assert.ok(html.indexOf('<footer') > html.indexOf('</main>'));
    assert.ok(html.includes('href="/published/demo/report"'));
    assert.ok(html.includes('href="https://operator.example/terms"'));
    assert.doesNotMatch(html, /tidynotebook.com\/terms/);
  }
  for (const view of [
    { kind: 'locked' },
    { kind: 'unavailable' },
  ] satisfies PublishedPageView[])
    assert.doesNotMatch(documentOf(view), /<footer/);
});

await test('the published fallback uses only installation links and the reading width', () => {
  const html = documentOf({
    kind: 'note',
    name: null,
    body: '<h1>Lisbon</h1>',
    listHref: null,
  });
  assert.ok(
    html.includes(
      `<div class="${publicLayout.reading}"><footer class="public-footer `,
    ),
  );
  assert.ok(html.includes('href="/"'));
  assert.ok(html.includes('href="/login"'));
  assert.doesNotMatch(
    html,
    /href="https:\/\/(?:app\.|billing\.)?tidynotebook\.com|mailto:support@|>Features<|>Pricing</,
  );
});
