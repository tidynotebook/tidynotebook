import assert from 'node:assert/strict';
import test from 'node:test';
import { readableText, renderMarkdown } from './index.ts';
import { imageWidthEnd, sizedImageText } from './image-size.ts';

await test('the width stands at the end of the text of a picture', () => {
  for (const [text, alt, width] of [
    ['Rake|300', 'Rake', 300],
    ['Rake | 300x200 ', 'Rake', 300],
    ['Rake\\|300', 'Rake', 300],
    ['|300', '', 300],
    ['A | B|40', 'A | B', 40],
    ['Rake', 'Rake', null],
    ['300', '300', null],
    ['Rake|', 'Rake|', null],
    ['Rake|0', 'Rake|0', null],
    ['Rake|wide', 'Rake|wide', null],
    ['Rake|12345', 'Rake|12345', null],
    ['Rake|1600', 'Rake', 1600],
    ['Rake|1601', 'Rake|1601', null],
    ['Sales|2024', 'Sales|2024', null],
    ['Sales|2024|300', 'Sales|2024', 300],
    ['Rake|300|200', 'Rake', 200],
    ['Rake\\|300\\|200', 'Rake', 200],
    ['|300|200', '', 200],
    ['Rake|300 or more', 'Rake|300 or more', null],
  ] as const)
    assert.deepEqual(sizedImageText(text), { alt, width }, text);
});

await test('a width in a table has a backslash before its bar', () => {
  assert.equal(imageWidthEnd(300, false), '|300');
  assert.equal(imageWidthEnd(300, true), '\\|300');
  assert.equal(imageWidthEnd(null, true), '');
});

await test('a page shows the picture in its width and never the number', async () => {
  const html = await renderMarkdown(
    '![Rake|300](https://example.invalid/a.png)',
  );
  assert.match(html, /<img[^>]* alt="Rake"/);
  assert.match(html, /<img[^>]* width="300"/);
  assert.doesNotMatch(
    await renderMarkdown('![Rake](https://example.invalid/a.png)'),
    /width/,
  );
  assert.match(
    await renderMarkdown(
      '| A |\n| - |\n| ![Rake\\|300](https://example.invalid/a.png) |',
    ),
    /<td><img[^>]* width="300"/,
  );
  assert.match(await renderMarkdown('![Rake|300](javascript:x)'), />Rake</);
  assert.equal(
    readableText('See ![Rake|300](a.png) now').trim(),
    'See Rake now',
  );
});

await test('a year at the end of the text stays a part of the text', async () => {
  const source = '![Sales|2024](https://example.invalid/a.png)';
  const html = await renderMarkdown(source);
  assert.match(html, /<img[^>]* alt="Sales\|2024"/);
  assert.doesNotMatch(html, /width/);
  assert.equal(readableText(source).trim(), 'Sales|2024');
});

await test('the width of an image in raw HTML is not used', async () => {
  const html = await renderMarkdown(
    '<img src="https://example.invalid/a.png" alt="Rake" width="300">',
  );
  assert.doesNotMatch(html, /width/);
});
