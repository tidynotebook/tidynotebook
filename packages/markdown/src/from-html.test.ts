import assert from 'node:assert/strict';
import test from 'node:test';
import { markdownFromHtml } from './from-html.ts';

const cases: readonly (readonly [string, string, string])[] = [
  [
    'text that looks like Markdown stays text',
    '<p>two_a * b [x] &lt;b&gt;</p>',
    'two\\_a \\* b \\[x] \\<b>\n',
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
    '==a **b**== c\n',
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
];

for (const [name, html, markdown] of cases)
  await test(name, () => {
    assert.equal(markdownFromHtml(html), markdown);
  });
