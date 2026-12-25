import assert from 'node:assert/strict';
import test from 'node:test';
import { MarkdownLimitError, parseMarkdown } from '@tidynotebook/markdown';
import { partsOf } from './markdown-parts.ts';

const words = `${'Water the garden. '.repeat(20).trim()}\n\n`;

async function partsIn(text: string) {
  const parts: string[] = [];
  for await (const part of partsOf(text, () => Promise.resolve()))
    parts.push(part.text);
  assert.equal(parts.join(''), text);
  return parts;
}

await test('a long note has parts, and each one starts a block of the note', async () => {
  const blocks = [
    `- One\n\n  ${words}- Two\n\n`,
    `\`\`\`\n${words.repeat(60)}\`\`\`\n\n`,
    `> Said\n>\n> ${words}`,
    `<!--\n\n${words.repeat(30)}-->\n\n`,
    `$$\n\n${words.repeat(30)}$$\n\n`,
    `## Next\n\n${words.repeat(30)}`,
  ];
  // The fence in the list ends with the list, and the next one opens a block.
  const inList = `1. \`\`\`\n   a\n\n${words}\`\`\`\n\n${words.repeat(30)}\`\`\`\n\n`;
  const text = `---\ntags: [a]\n---\n\n${blocks.join('').repeat(4)}${inList}${words.repeat(60)}`;
  const parts = await partsIn(text);
  const starts = new Set(
    parseMarkdown(text).children.map(({ position }) => position?.start.offset),
  );
  let at = 0;
  for (const part of parts.slice(0, -1)) {
    at += part.length;
    assert.ok(starts.has(at));
  }
  assert.ok(parts.length > 8, String(parts.length));
});

await test('a short note, and one whose parts need each other, are one part', async () => {
  const long = words.repeat(200);
  for (const text of [
    '',
    words,
    `[[plan]]\n\n${long}[plan]: https://a.example/\n`,
    `<div>\n\n${'<section>\n\n'.repeat(100)}${long}`,
  ])
    assert.equal((await partsIn(text)).length, 1);
});

await test('a part outside the limits stops the note', async () => {
  const text =
    words.repeat(40) + '*a '.repeat(200) + `\n\n${words.repeat(200)}`;
  await assert.rejects(partsIn(text), MarkdownLimitError);
});
