import assert from 'node:assert/strict';
import test from 'node:test';
import { markdownFromHtml } from './from-html.ts';
import { visit } from 'unist-util-visit';
import { MarkdownLimitError } from './limits.ts';
import { parseMarkdown } from './parse.ts';

const cases: readonly (readonly [string, string, string])[] = [
  [
    'text that looks like Markdown stays text',
    '<p>two_a * b [x] &lt;b&gt;</p>',
    'two_a \\* b \\[x] \\<b>\n',
  ],
  [
    'an empty line of an editor leaves no gap',
    '<div>a</div><div><br></div><div>b</div>',
    'a\n\nb\n',
  ],
  [
    'a checkbox in a list makes a to-do',
    '<ul><li><div><input type="checkbox" checked>a</div></li><li><input type="checkbox">b</li></ul>',
    '- [x] a\n- [ ] b\n',
  ],
  [
    'the first row of a table is its head, and the lines of a cell stay apart',
    '<table><tr><td>a|b</td><td><div>c</div><div>d</div></td></tr><tr><td>1<br>2</td><td>3</td></tr></table>',
    '| a\\|b | c d |\n| - | - |\n| 1 2 | 3 |\n',
  ],
  [
    'a mark stays a highlight',
    '<mark>a <b>b</b></mark> <u>c</u>',
    '==a **b**== <u>c</u>\n',
  ],
  [
    'an underline stays, but not the one of a link',
    '<p>x<u> a <b>b</b> </u>y <span style="text-decoration:underline">c</span> <u><a href="https://a.example">d</a></u> <a href="https://a.example"><u>e</u></a> <u><i><u>f</u></i></u> <u> </u></p><u><p>g</p><p>h</p></u>',
    'x <u>a **b**</u> y <u>c</u> [d](https://a.example) [e](https://a.example) <u>*f*</u>\n\n<u>g</u>\n\n<u>h</u>\n',
  ],
  [
    'a block of code of Evernote keeps its lines',
    '<div style="--en-codeblock:true;"><div>a</div><div>  b</div></div>',
    '```\na\n  b\n```\n',
  ],
  [
    'the language of a block of code stays',
    '<div style="--en-codeblock:true;--en-codeblockLanguage:python;"><div>a</div></div>',
    '```python\na\n```\n',
  ],
  [
    'a list without an item of its own goes into the item before it',
    '<ul><li>a</li><ul><li>b</li></ul><li>c</li><li><ul><li>d</li></ul></li></ul>',
    '- a\n  - b\n- c\n  - d\n',
  ],
  [
    'words that only look bold, italic, struck or marked keep their look',
    '<span style="font-weight: bold;">a</span> <span style="font-style:italic">b</span> <span style="text-decoration: line-through">c</span> <span style="--en-highlight:yellow;">d</span>',
    '**a** *b* ~~c~~ ==d==\n',
  ],
  [
    'the spaces at the ends of marked words go out of the marks',
    'a<b> b </b>c <b><i>d </i></b>e',
    'a **b** c ***d*** e\n',
  ],
  [
    'a mark around an empty line goes away',
    '<div>a</div><div><mark><b><br></b></mark></div><div>b<b> </b>c</div>',
    'a\n\nb c\n',
  ],
  [
    'a link without words shows its address',
    '<a href="https://a.example/"></a>',
    '<https://a.example/>\n',
  ],
  [
    'no script and no style comes in',
    '<style>a</style><script>b</script>c',
    'c\n',
  ],
  [
    'a mark around lines goes into each line',
    '<b><div>Buy milk</div><div>Call Ann</div></b><mark><ul><li>x</li><li>y</li></ul></mark>',
    '**Buy milk**\n\n**Call Ann**\n\n- ==x==\n- ==y==\n',
  ],
  [
    'a text of Google Docs is not bold as a whole',
    '<b style="font-weight:normal;"><p><span style="font-weight:700">First</span></p><p>Second</p><ul><li>x</li><li>y</li></ul></b>',
    '**First**\n\nSecond\n\n- x\n- y\n',
  ],
  [
    'marks that follow each other or stand in each other join',
    '<b>a</b><b>b</b> <b>c <b>d</b></b>',
    '**ab** **c d**\n',
  ],
  [
    'italic words in the middle of a bold word keep their letters',
    '<b>Customer<i>id</i></b> <b>Customer<i>_id</i></b>',
    '**Customer*id*** **Customer_*id***\n',
  ],
  [
    'an underscore in bold and italic words does not end the italic words',
    '<b><i>foo_ bar</i></b>',
    '***foo_ bar***\n',
  ],
  [
    'a base does not change the addresses',
    '<base href="https://s.example/d/"><a href="b.html">b</a> <img src="a/1.png">',
    '[b](b.html) ![](a/1.png)\n',
  ],
  ['a base that is no address does no harm', '<base href="/">a', 'a\n'],
  [
    'the checkboxes of Notion make to-dos of one list',
    '<ul class="to-do-list"><li><div class="checkbox checkbox-on"></div><span>a<div class="indented"></div></span></li></ul><ul class="to-do-list"><li><div class="checkbox checkbox-off"></div><span>b</span></li></ul>',
    '- [x] a\n- [ ] b\n',
  ],
  [
    'each line with a checkbox makes a to-do',
    '<input type="checkbox">milk<br/><input type="checkbox" checked>eggs<p>x</p><p><b><input type="checkbox"> a</b> b <input type="checkbox">c</p>end',
    '- [ ] milk\n- [x] eggs\n\nx\n\n- [ ] **a** b\n- [ ] c\n\nend\n',
  ],
  [
    'two checkboxes in one item make two items',
    '<ul><li><input type="checkbox">a<br><input type="checkbox">b</li><li>c</li></ul>',
    '- [ ] a\n- [ ] b\n- c\n',
  ],
  [
    'code, a checkbox and a table in a cell stay in the line',
    '<table><tr><th>a</th><th>b</th></tr><tr><td><pre>1\n2|3</pre></td><td><input type="checkbox" checked>c<table><tr><td>d</td><td>e</td></tr></table></td></tr></table>',
    '| a | b |\n| - | - |\n| `1 2\\|3` | \\[x] c d e |\n',
  ],
  [
    'the caption of a table stays above it',
    '<table><caption>Cap</caption><tr><td>a</td></tr></table>',
    'Cap\n\n| a |\n| - |\n',
  ],
  [
    'an image that a note cannot hold gives its words',
    '<img src="data:image/svg+xml,<svg/>" alt="Map"> <img src=data:image/x,1> <img src="data:image/x,1" alt="">',
    'Map (image)\n',
  ],
  [
    'amounts are no formula, and two equals signs are no mark',
    'Cost $5/day, A$B and a ==b== c',
    'Cost \\$5/day, A\\$B and a \\=\\=b\\=\\= c\n',
  ],
  ['one amount keeps its look', 'Cost $5/day', 'Cost $5/day\n'],
  [
    'a line break at the end of a mark goes out',
    '<b>Title<br></b><div><mark>a<br> </mark>b</div>',
    '**Title**\n\n==a==  \nb\n',
  ],
  [
    'a checkbox before a block keeps its state',
    '<div><input type="checkbox" checked><div>a</div></div><div>b</div>',
    '- [x] a\n\nb\n',
  ],
  [
    'a line at the start opens no properties, and a comment goes away',
    '<hr>a: <!-- x -->b<hr>',
    '***\n\na: b\n\n***\n',
  ],
];

for (const [name, html, markdown] of cases)
  await test(name, () => {
    assert.equal(markdownFromHtml(html), markdown);
  });

await test('a page that asks for too much is refused in a short time', () => {
  const many = 1_000_000_000;
  const started = performance.now();
  assert.match(
    markdownFromHtml(
      `<table><tr><td colspan=${String(many)}>a</td></tr></table>`,
    ),
    /^\| a \|/,
  );
  assert.match(
    markdownFromHtml(
      `<table>${`<tr><td colspan=1000 rowspan=1000>a</td></tr>`.repeat(20)}</table>`,
    ),
    /^\| a \|\n\| - \|\n\| a \|/,
  );
  for (const html of [
    '<table><tr><td>'.repeat(1000),
    '<div>'.repeat(50_000),
    `<table>${'<tr><td>a</td></tr>'.repeat(200)}<tr>${'<td>a</td>'.repeat(200)}</tr></table>`,
  ])
    assert.throws(() => markdownFromHtml(html), MarkdownLimitError);
  assert.ok(performance.now() - started < 20_000);
});

await test('no text becomes a formula or a highlight', () => {
  const parts =
    '$ $$ $$$ == === = a B 5 10 \\ / . , ( ) " <b>x</b> <code>a$b</code> <a href="https://a.example/$x$">l</a> <br>'.split(
      /(?<!<a) /,
    );
  // The same numbers each time, so that a failure comes back.
  let seed = 7;
  const next = (below: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % below;
  };
  for (let run = 0; run < 2000; run += 1) {
    const html = Array.from(
      { length: 2 + next(9) },
      () => `${parts[next(parts.length)] ?? ''}${next(3) === 0 ? ' ' : ''}`,
    ).join('');
    const kinds = new Set<string>();
    visit(parseMarkdown(markdownFromHtml(html)), (node) => {
      kinds.add(node.type);
    });
    for (const kind of ['inlineMath', 'math', 'highlight'])
      assert.ok(!kinds.has(kind), `${kind}: ${html}`);
  }
});

await test('a word beside a marked sign keeps its letters', () => {
  for (const [html, markdown] of [
    ['Customer<b>:</b> Ann', 'Customer: Ann'],
    ['<b>Note:</b>text', '**Note**:text'],
    ['1<b><i>(a)</i></b>2 <b>(b)</b>', '1(***a***)2 **(b)**'],
    ['word<b><code>x</code></b> <b><code>y</code></b>', 'word`x` **`y`**'],
  ] as const)
    assert.equal(markdownFromHtml(`<p>${html}</p>`), `${markdown}\n`);
});

await test('an underscore after a letter has no backslash', () => {
  assert.equal(
    markdownFromHtml('<p>x_(max) a_b _c_ <code>d_e</code></p>'),
    'x_(max) a_b \\_c_ `d_e`\n',
  );
  const many = 'a_b '.repeat(200).trim();
  assert.equal(
    markdownFromHtml(`<p>${many}</p><p>c_d</p>`),
    `${many.replaceAll('_', '\\_')}\n\nc_d\n`,
  );
});
