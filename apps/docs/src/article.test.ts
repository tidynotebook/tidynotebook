import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMarkdown } from '@tidynotebook/markdown';
import { designArticle, withBreaks } from './article.ts';

const design = async (markdown: string): Promise<string> =>
  designArticle(await renderMarkdown(markdown));

/** The text of the HTML, as a copy control reads it. */
const textOf = (html: string): string =>
  html
    .replace(/<[^>]*>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&#x3C;', '<')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x26;', '&')
    .replaceAll('&amp;', '&');

await test('a numbered list with bold titles is a list of steps, and another stays compact', async () => {
  const steps = await design(
    '1. **Open it**\n\n   Do this.\n\n2. **Close it**\n',
  );
  assert.match(steps, /<ol class="docs-steps">/);
  assert.match(steps, /<h3>Open it<\/h3><p>Do this\.<\/p>/);
  const small = await design('1. Open **it**.\n2. Close it.\n');
  assert.doesNotMatch(small, /docs-steps|<h3/);
  const partly = await design('- **Finish:** select the box.\n- **Change**\n');
  assert.doesNotMatch(partly, /docs-choices/);
});

await test('a list of links with a summary leads to other pages', async () => {
  const html = await design(
    '- [One](https://a.example) - The `first`.\n- [Two](https://b.example) - The second.\n',
  );
  assert.match(html, /<ul class="docs-next">/);
  assert.match(html, /<span>The <code>first<\/code>\.<\/span>/);
  const plain = await design('- [One](https://a.example) is first.\n');
  assert.doesNotMatch(plain, /docs-next/);
});

await test('a code block keeps its exact text through its lines and its breaks', async () => {
  const code =
    'curl https://a.example/one_two/x?a=1&b=2 \\\n  -H "A: <b>"\n\nif true; then\n  echo "two\nlines"\nfi';
  const html = await design(`\`\`\`bash\n${code}\n\`\`\`\n`);
  assert.match(html, /<span>Terminal<\/span>/);
  assert.doesNotMatch(html, /tabindex/);
  const body = /<code[^>]*>([\s\S]*)<\/code>/.exec(html)?.[1] ?? '';
  assert.equal(textOf(body).replace(/\n$/, ''), code);
  assert.equal(body.match(/class="docs-line"/g)?.length, 7);
});

await test('a break follows a separator, and an address or an entity stays whole', () => {
  assert.equal(
    withBreaks('https://a.example/b/c_d'),
    'https://a.example/<wbr>b/<wbr>c_<wbr>d',
  );
  assert.equal(
    withBreaks('A_FILE=/secrets/x'),
    'A_<wbr>FILE=<wbr>/secrets/<wbr>x',
  );
  assert.equal(withBreaks('a &#x3C;b&gt; _x'), 'a &#x3C;b&gt; _x');
});

await test('a table of settings is a list of entries that names each later column', async () => {
  const html = await design(
    '| Setting | What it does | Default |\n| --- | --- | --- |\n| `A` | One. | `1` |\n| `B` | Two. | |\n',
  );
  assert.match(html, /docs-table docs-entries/);
  assert.match(html, /docs-cell-name">Default: <\/span>/);
  assert.equal(html.match(/data-empty/g)?.length, 1);
  assert.match(
    await design('| Task | Command |\n| --- | --- |\n| Stop | `down` |\n'),
    /docs-table docs-rows/,
  );
});

await test('details are a question, and a tip says that something is ready', async () => {
  const html = await design(
    '<details>\n<summary>Why?</summary>\n\nBecause.\n\n</details>\n\n> [!TIP]\n> **Ready.** Go on.\n\n> [!WARNING]\n> Stop.\n',
  );
  assert.match(html, /<details class="docs-question"><summary>/);
  assert.match(html, /<div class="docs-answer"><p>Because\.<\/p>/);
  assert.match(html, /class="docs-ready"/);
  assert.doesNotMatch(html, />Tip</);
  assert.match(html, /class="docs-note" data-alert="warning"/);
});

await test('HTML that is not well formed stops the build', () => {
  assert.throws(() => designArticle('<p><b>a</p></b>'), /out of order/);
  assert.throws(() => designArticle('<p>a'), /does not close/);
});
