import assert from 'node:assert/strict';
import test from 'node:test';
import type { Nodes } from 'mdast';
import { visit } from 'unist-util-visit';
import { parseMarkdown } from './parse.ts';
import { readableText } from './plain-text.ts';
import { renderMarkdown } from './render.ts';

function highlights(source: string): readonly string[] {
  const found: string[] = [];
  visit(parseMarkdown(source), (node: Nodes) => {
    if (node.type === 'highlight')
      found.push(
        source.slice(node.position?.start.offset, node.position?.end.offset),
      );
  });
  return found;
}

await test('two equals signs on each side make a highlight', () => {
  for (const [source, ...expected] of [
    ['a ==b c== d', '==b c=='],
    ['==a==, (==b==) and "==c=="', '==a==', '==b==', '==c=='],
    ['==a\nb==', '==a\nb=='],
    ['# A ==b==', '==b=='],
    ['| ==a== |\n| --- |\n| ==b== |', '==a==', '==b=='],
    ['==a ==b== c==', '==a ==b== c==', '==b=='],
    ['中文==重点==中文', '==重点=='],
    ['サーバー==重点==です', '==重点=='],
    ['==단어==는', '==단어=='],
    ['He said "==yes==" and (==no==)', '==yes==', '==no=='],
    ['\\===a==', '==a=='],
    ['यह ==हिन्दी== है', '==हिन्दी=='],
    ['a ==cafe\u0301== b', '==cafe\u0301=='],
    ['\u2764\ufe0f==a== b', '==a=='],
  ] as const)
    assert.deepEqual(highlights(source), expected, source);
});

await test('a comparison and other runs of equals signs stay text', () => {
  for (const source of [
    'a == b and c == d',
    'if (a==b && c==d)',
    'f(x)==1 || g(y)==2',
    'a!==b && c!==d',
    'arr[0]=="x" && arr[1]=="y"',
    'if ("a"=="b" && "c"=="d")',
    'f(a)==(b) && g(a)==(c)',
    '{a}=={b} && {c}=={d}',
    '"a"==(b) && "c"==(d)',
    '===a===',
    '====',
    '== a ==',
    '==a',
    '\\==a==',
    '`==a==`',
    'https://a.example/?q==a==',
    'Title\n==',
    'हिन्दी==a== b',
    'cafe\u0301==a== b',
  ])
    assert.deepEqual(highlights(source), [], source);
});

await test('a highlight is a mark element and holds other marks', async () => {
  assert.equal(
    await renderMarkdown('A ==**b** and `c`== d, **==e==**\n'),
    '<p>A <mark><strong>b</strong> and <code>c</code></mark> d, <strong><mark>e</mark></strong></p>',
  );
  assert.equal(readableText('A ==marked== word'), 'A marked word');
});

await test('a long paragraph in a highlight renders', async () => {
  const lines = 'a line of text\n'.repeat(60_000);
  const html = await renderMarkdown(`==${lines}end==\n`);
  assert.ok(html.startsWith('<p><mark>a line'));
});
