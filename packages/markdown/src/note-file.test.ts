import assert from 'node:assert/strict';
import test from 'node:test';
import { noteFile, noteMessage, type ElementLook } from './note-file.ts';
import { wikiLinkResolver } from './wiki-links.ts';

const options = {
  path: 'work/plan.md',
  resolve: wikiLinkResolver([
    'work/plan.md',
    'other.md',
    'attachments/map.png',
  ]),
  application: { origin: 'https://app.example', publicPath: '/published/' },
};
const id = '0198c1a2-7f00-7000-8000-000000000001';

async function bodyOf(source: string, data?: string): Promise<string> {
  return (await noteFile(source, options)).body(() => data);
}

await test('a file holds no properties, comments, scripts or addresses of the workspace', async () => {
  const body = await bodyOf(
    [
      '---\ntags: [a]\n# a private comment\n---\n',
      '<!-- hidden words -->\n',
      '<script>alert(1)</script>\n',
      `[[other|Other note]] and [the next](../other.md) and [a page](https://app.example/w/${id}/notes/${id})\n`,
      `[file](/attachments/${id}) <a href="HTTPS://APP.example/w/${id}">b</a>\n`,
      '[site](https://b.example/a) and [part](#part)\n',
    ].join('\n'),
  );
  assert.doesNotMatch(
    body,
    /private|tags|hidden|<script|app\.example|0198c1a2|\.md|note-file/i,
  );
  assert.match(body, /Other note<\/span> and <span>the next/);
  assert.match(body, /<a href="https:\/\/b\.example\/a"/);
  assert.match(body, /<a href="#user-content-part"/);
});

for (const [form, address] of Object.entries({
  'of a note': `https://app.example/w/${id}/notes/${id}`,
  'of the interface': `https://app.example/api/workspaces/${id}/attachments/${id}`,
  'of the start page': 'https://app.example',
  'with a port': `https://app.example:443/w/${id}`,
  'without encryption': `http://app.example/w/${id}`,
  'with a name before the host': `https://x@app.example/w/${id}`,
  'with a dot in the path': `https://app.example/./w/${id}`,
  'that leaves the public path': `https://app.example/published/../w/${id}`,
  'with a dot after the host': `https://app.example./w/${id}`,
  'in capital letters': `HTTPS://APP.EXAMPLE/w/${id}`,
  'with one slash': `https:/app.example/w/${id}`,
}))
  await test(`an address of the application ${form} stays inside`, async () => {
    const source = `![Plan](${address}) ![](${address}) [Next](${address}) [![In](${address})](https://b.example)\n\n[ref]\n\n[ref]: ${address}\n`;
    const body = await bodyOf(source);
    assert.doesNotMatch(body, /app\.example|0198c1a2|<img/i);
    assert.match(
      body,
      /Plan.*Next.*<a href="https:\/\/b\.example"[^>]*>(?:<span>)?In</s,
    );
    const message = await noteMessage(source, options);
    assert.doesNotMatch(message, /app\.example|0198c1a2/i);
    assert.match(message, /^Plan +Next In \(https:\/\/b\.example\)/);
  });

await test('a link to a published page and to a host with a similar name stays', async () => {
  for (const address of [
    'https://app.example/published/token',
    'https://app.example.org/w/a',
    'https://my.app.example/w/a',
    'mailto:a@app.example',
  ])
    assert.match(
      await bodyOf(`[a](${address})\n`),
      new RegExp(`<a href="${address.replaceAll('.', '\\.')}"`),
    );
});

await test('a picture is data, and one of another server is a link', async () => {
  const source =
    '![Map|300](../attachments/map.png) ![[map.png]] ![Far](https://b.example/a.png)\n\n[![In](https://b.example/b.png)](https://c.example)\n';
  const note = await noteFile(source, options);
  assert.deepEqual(note.pictures, ['attachments/map.png']);
  const body = note.body(() => 'data:image/png;base64,AAAA');
  assert.equal(
    body.match(/<img src="data:image\/png;base64,AAAA"/g)?.length,
    2,
  );
  assert.match(body, /<a href="https:\/\/b\.example\/a\.png"[^>]*>Far<\/a>/);
  assert.match(body, /<a href="https:\/\/c\.example"[^>]*>In<\/a>/);
  assert.doesNotMatch(body, /src="http/);
  const without = await bodyOf(source);
  assert.doesNotMatch(without, /<img|note-file/);
  assert.match(without, /Map/);
});

await test('a formula needs no style, and its letters keep their look', async () => {
  const body = await bodyOf(
    '$\\frac{a}{\\mathbb{R}}+\\mathcal{L}\\href{https://b.example}{x}$\n',
  );
  assert.match(
    body,
    /<math><semantics><mrow><mfrac><mi>a<\/mi><mi>ℝ<\/mi><\/mfrac>/,
  );
  assert.match(body, /<mi>ℒ<\/mi>/);
  assert.doesNotMatch(body, /annotation|href=|style=/);
});

await test('each element gets the look for its place', async () => {
  const classes = async (source: string, look: ElementLook) =>
    (await noteFile(source, options, look))
      .body(() => undefined)
      .match(/class="is-[^"]*"/g)
      ?.join(' ');
  assert.equal(
    await classes('- a\n  - b\n', (tag, _, parent) =>
      tag === 'ul' ? `is-in-${parent}` : '',
    ),
    'class="is-in-" class="is-in-li"',
  );
  assert.equal(
    await classes('| a | b |\n|-|-:|\n| 1 | 2 |\n', (tag, names) =>
      tag === 'th' ? `is-${names.join('-')}` : '',
    ),
    'class="is-" class="is-align-right"',
  );
  assert.equal(
    await classes('```js\n1\n```\n\n```\n2\n```\n', (tag, names) =>
      tag === 'pre' ? `is-${names.join('-')}` : '',
    ),
    'class="is-with-label" class="is-"',
  );
});

await test('a message has the words of a note with the signs that a person types', async () => {
  const source = [
    '---\ntags: [a]\n---\n# The *plan*\n',
    'One\ntwo [site](https://b.example) <https://c.example> [[other]] ![Map](../attachments/map.png)[^1]\n',
    '- [x] done\n- [ ] open\n  1. first\n  2. second\n',
    '$\\frac{a}{b}$\n',
    '> Said\n>\n> - so\n',
    '| a | b |\n|-|-|\n| 1 | 2 |\n',
    '```js\nconst a = 1;\n\nb();\n```\n',
    '[^1]: The source\n',
  ].join('\n');
  assert.equal(
    await noteMessage(source, options),
    [
      'The plan',
      'One\ntwo site (https://b.example) https://c.example other Map[1]',
      '☑ done\n☐ open\n  1. first\n  2. second',
      '\\frac{a}{b}',
      '> Said\n>\n> - so',
      'a | b\n1 | 2',
      'const a = 1;\n\nb();',
      'Footnotes',
      '1. The source',
    ].join('\n\n'),
  );
  assert.equal(await noteMessage('---\ntags: [a]\n---\n', options), '');
});
