import assert from 'node:assert/strict';
import test from 'node:test';
import { leftLines, planImport, storableFolder } from './plan.ts';
import { prepareImport } from './prepare.ts';
import type { SourceFile } from './sources.ts';
import { readZip, readZipEntry } from './zip-reader.ts';

function source(path: string, content: string | Uint8Array = 'x'): SourceFile {
  const bytes = new Uint8Array(
    typeof content === 'string' ? new TextEncoder().encode(content) : content,
  );
  return { path, size: bytes.length, read: () => Promise.resolve(bytes) };
}

const keepBoth = {
  folder: '',
  newFolder: false,
  sameName: 'keep-both',
} as const;

function paths(
  sources: readonly SourceFile[],
  held: readonly string[] = [],
  choices: Parameters<typeof planImport>[2] = keepBoth,
): readonly string[] {
  return planImport(sources, held, choices).files.map((file) => file.to);
}

/** The first bytes of a PNG image of 2 by 2 pixels. */
const png = new Uint8Array(24);
png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
new DataView(png.buffer).setUint32(16, 2);
new DataView(png.buffer).setUint32(20, 2);

async function imported(
  sources: readonly SourceFile[],
  held: readonly string[] = [],
  choices: Parameters<typeof planImport>[2] = keepBoth,
): Promise<Readonly<Record<string, string>>> {
  const { archive } = await prepareImport(
    planImport(sources, held, choices),
    new AbortController().signal,
    () => undefined,
  );
  const texts: Record<string, string> = {};
  for (const entry of await readZip(archive))
    texts[entry.path] = new TextDecoder().decode(await readZipEntry(entry));
  return texts;
}

await test('a name in use gets a number, or its file stays out', () => {
  assert.deepEqual(paths([source('a.md')], ['A.md']), ['a 2.md']);
  const plan = planImport([source('a.md')], ['A.md'], {
    ...keepBoth,
    sameName: 'skip',
  });
  assert.deepEqual(plan.files, []);
  assert.deepEqual(plan.left, [{ path: 'a.md', reason: 'exists' }]);
  assert.equal(plan.sameNames, 1);
});

await test('two files of one import never get one name', () => {
  assert.deepEqual(paths([source('a.md'), source('A.txt')]), [
    'a.md',
    'A 2.md',
  ]);
});

await test('a folder receives the notes and the images', () => {
  const sources = [
    source('n/a.md'),
    source('n/attachments/p.png'),
    source('.obsidian/app.json'),
  ];
  assert.deepEqual(
    paths(sources, [], { ...keepBoth, folder: 'In' }).toSorted(),
    ['In/n/a.md', 'attachments/In/n/attachments/p.png'],
  );
  // A new folder takes the place of the single top folder of the files.
  const inNew = { ...keepBoth, folder: 'In', newFolder: true };
  assert.deepEqual(paths(sources, [], inNew).toSorted(), [
    'In/a.md',
    'attachments/In/p.png',
  ]);
  assert.deepEqual(paths([source('n/a.md'), source('b.md')], [], inNew), [
    'In/n/a.md',
    'In/b.md',
  ]);
});

await test('links hold when a new folder takes the place of the top one', async () => {
  const texts = await imported(
    [
      source('v/a.md', '[b](sub/b.md) [[sub/b]] ![p](media/p.png)'),
      source('v/sub/b.md', '[a](../a.md)'),
      source('v/media/p.png', png),
    ],
    [],
    { ...keepBoth, folder: 'In', newFolder: true },
  );
  assert.equal(
    texts['In/a.md'],
    '[b](sub/b.md) [sub/b](sub/b.md) ![p](../attachments/In/media/p.png)',
  );
  assert.equal(texts['In/sub/b.md'], '[a](../a.md)');
});

await test('a path that leaves its folder stays out', () => {
  const plan = planImport([source('../a.md')], [], keepBoth);
  assert.deepEqual(plan.left, [{ path: '../a.md', reason: 'name' }]);
  assert.equal(storableFolder('../up'), null);
  assert.equal(storableFolder('  '), null);
  assert.equal(storableFolder(' Old notes '), 'Old notes');
});

await test('the preview names what stays out', () => {
  const { left } = planImport(
    [source('b.pdf'), source('.obsidian/app.json'), source('c.pdf')],
    [],
    keepBoth,
  );
  assert.deepEqual(
    leftLines(left).map((line) => line.text),
    [
      '2 files: files that a note cannot hold (.pdf)',
      '1 file: settings of an app',
    ],
  );
});

await test('links follow the files that get another path', async () => {
  const texts = await imported(
    [
      source('a.md', '[b](b.md) ![p](p.png) [[b]]'),
      source('b.md', 'b'),
      source('p.png', png),
    ],
    ['b.md'],
  );
  assert.match(texts['a.md'] ?? '', /\[b\]\(<?b(?: |%20)2\.md>?\)/);
  assert.match(texts['a.md'] ?? '', /!\[p\]\(attachments\/p\.png\)/);
  assert.doesNotMatch(texts['a.md'] ?? '', /\[\[/);
});

await test('an image with the wrong ending gets the right one', async () => {
  const texts = await imported([
    source('a.md', '![p](p.jpg)'),
    source('p.jpg', png),
  ]);
  assert.deepEqual(Object.keys(texts).toSorted(), [
    'a.md',
    'attachments/p.png',
  ]);
  assert.equal(texts['a.md'], '![p](attachments/p.png)');
});

await test('a damaged image stays out alone', async () => {
  const plan = planImport(
    [source('a.md'), source('p.png', 'no image')],
    [],
    keepBoth,
  );
  const result = await prepareImport(
    plan,
    new AbortController().signal,
    () => undefined,
  );
  assert.equal(result.notes, 1);
  assert.deepEqual(result.left, [{ path: 'p.png', reason: 'damaged' }]);
});

await test('text of an older editor becomes UTF-8', async () => {
  const texts = await imported([
    source('a.txt', new Uint8Array([0xff, 0xfe, 0x68, 0, 0x69, 0])),
    source('b.txt', new Uint8Array([0x63, 0x61, 0x66, 0xe9])),
  ]);
  assert.deepEqual(texts, { 'a.md': 'hi', 'b.md': 'café' });
});
