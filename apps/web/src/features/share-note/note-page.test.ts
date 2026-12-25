import assert from 'node:assert/strict';
import test from 'node:test';
import { notePage } from './note-page.ts';
import { pictureData } from './picture-data.ts';
import { isOwnSheet, reaches, withoutUnusedValues } from './used-styles.ts';

const page = (name: string, body: string) =>
  notePage({
    name,
    body,
    look: { body: 'b', note: 'n', name: 'h' },
    css: 'a{color:var(--notes-bg)}',
    light: [
      ['--notes-bg', 'white'],
      ['--notes-other', 'red'],
    ],
    dark: [['--notes-bg', 'black']],
  });

await test('a page lets a browser run no script and ask no server', () => {
  const html = page('Plan', '<p>a</p>');
  assert.match(
    html,
    /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:/,
  );
  assert.doesNotMatch(html, /<script|<link|https?:/);
  assert.match(html, /:root\{color-scheme:light dark;--notes-bg:white\}/);
  assert.match(html, /dark\)\{:root\{--notes-bg:black\}\}/);
});

await test('a page shows the name of its note one time', () => {
  const headings = (html: string) => html.match(/<h1/g)?.length;
  assert.match(
    page('A <b> & c', ''),
    /<h1 class="h">A &lt;b&gt; &amp; c<\/h1>/,
  );
  assert.equal(headings(page('Plan', '<h1 id="x">The <em>end</em></h1>')), 2);
  assert.equal(
    headings(page('The end', '<h1 id="x">The <em>end</em></h1>')),
    1,
  );
});

await test('pictures above the limit stay out, and the person learns why', async () => {
  const pictures = pictureData(4);
  const blob = (size: number) => () =>
    Promise.resolve(new Blob(['a'.repeat(size)], { type: 'image/png' }));
  assert.equal(await pictures.read(blob(3)), 'data:image/png;base64,YWFh');
  await assert.rejects(pictures.read(blob(2)));
  assert.equal(await pictures.read(blob(1)), 'data:image/png;base64,YQ==');
  assert.equal(pictureData().left(2, 2), '');
  assert.match(
    pictures.left(3, 2),
    /^1 picture is not in the file, because the file takes/,
  );
  assert.match(
    pictures.left(5, 2),
    /2 pictures are not in the file, because they did not load\.$/,
  );
});

await test('styles keep only the values that a rule reads', () => {
  assert.equal(
    withoutUnusedValues(
      ':root{--a:calc(1 * var(--b));--b:url("a;b") x;--c:var(--d);--d:1}@property --e{syntax:\'*\'}p{color:var(--a)}',
    ),
    ':root{--a:calc(1 * var(--b));--b:url("a;b") x;}p{color:var(--a)}',
  );
});

await test('the styles of a browser extension stay out', () => {
  const isOwn = (href: string | null) =>
    isOwnSheet({ href }, 'https://app.example');
  assert.equal(isOwn('https://app.example/assets/index.css'), true);
  assert.equal(isOwn('https://cdn.example/a.css'), false);
  assert.equal(isOwn('chrome-extension://abc/a.css'), false);
  assert.equal(isOwn(null), false);
});

await test('a rule for a part of an element asks for the element', () => {
  const asked: string[] = [];
  const page = {
    querySelector: (selector: string) => {
      asked.push(selector);
      return null;
    },
  };
  reaches(page, '.quote\\:before\\:absolute blockquote::before');
  reaches(page, '.a\\:hover\\:b:hover');
  assert.deepEqual(asked, [
    '.quote\\:before\\:absolute blockquote',
    '.a\\:hover\\:b',
  ]);
});
