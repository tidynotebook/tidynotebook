import assert from 'node:assert/strict';
import test from 'node:test';
import { readableText, renderMarkdown } from './index.ts';
import { sizedImageText, withImageWidth } from './image-size.ts';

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
    ['Rake|300 or more', 'Rake|300 or more', null],
  ] as const)
    assert.deepEqual(sizedImageText(text), { alt, width }, text);
});

await test('another width replaces the width that is there', () => {
  assert.equal(withImageWidth('Rake', 300, false), 'Rake|300');
  assert.equal(withImageWidth('Rake|300x200', 480, false), 'Rake|480');
  assert.equal(withImageWidth('Rake\\|300', 480, true), 'Rake\\|480');
  assert.equal(withImageWidth('Rake|300', null, false), 'Rake');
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
