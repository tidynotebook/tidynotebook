import assert from 'node:assert/strict';
import test from 'node:test';
import { leftLines, planImport, storableFolder, withReasons } from './plan.ts';
import { drawable, prepareImport } from './prepare.ts';
import type { SourceFile } from './sources.ts';
import { readZip, readZipEntry } from './zip-reader.ts';

function source(
  path: string,
  content: string | Uint8Array = 'x',
  origin = 0,
): SourceFile {
  const bytes = new Uint8Array(
    typeof content === 'string' ? new TextEncoder().encode(content) : content,
  );
  return {
    path,
    origin,
    size: bytes.length,
    read: () => Promise.resolve(bytes),
  };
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
    () => Promise.resolve(true),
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

await test('a file that could not come in stays out of the next plan', async () => {
  const files = [source('a.png', 'no image'), source('b.md')];
  const plan = planImport(files, ['b.md'], { ...keepBoth, sameName: 'skip' });
  const { left } = await prepareImport(
    plan,
    new AbortController().signal,
    () => undefined,
  );
  const next = planImport(withReasons(files, left), ['b.md'], keepBoth);
  assert.deepEqual(next.left, [{ path: 'a.png', reason: 'damaged' }]);
  assert.deepEqual(
    next.files.map(({ to }) => to),
    ['b 2.md'],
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
    [source('a.md'), source('p.png', 'no image'), source('q.png', png)],
    [],
    keepBoth,
  );
  // The header of the second image is correct, but nothing can draw it.
  const result = await prepareImport(
    plan,
    new AbortController().signal,
    () => undefined,
    () => Promise.resolve(false),
  );
  assert.equal(result.notes, 1);
  assert.deepEqual(result.left, [
    { path: 'p.png', reason: 'damaged' },
    { path: 'q.png', reason: 'damaged' },
  ]);
});

await test('a link to a file outside of the import stays as written', async () => {
  const text = '[b](b.md) [[c]] ![q](../q.png) [web](https://example.com/b.md)';
  const texts = await imported([source('v/a.md', text)], [], {
    ...keepBoth,
    folder: 'New',
    newFolder: true,
  });
  assert.deepEqual(texts, { 'New/a.md': text });
});

await test('a link opens the note that stayed out for its name', async () => {
  const texts = await imported(
    [source('a.md', '[b](b.md)'), source('b.md')],
    ['In/B.md'],
    { folder: 'In', newFolder: false, sameName: 'skip' },
  );
  assert.deepEqual(texts, { 'In/a.md': '[b](B.md)' });
});

await test('two archives with equal paths keep their own links', async () => {
  const texts = await imported([
    source('a.md', 'one [b](b.md)', 1),
    source('b.md', 'b of one', 1),
    source('a.md', 'two [b](b.md) [[b]]', 2),
    source('b.md', 'b of two', 2),
  ]);
  assert.deepEqual(texts, {
    'a.md': 'one [b](b.md)',
    'b.md': 'b of one',
    'a 2.md': 'two [b](b%202.md) [b](b%202.md)',
    'b 2.md': 'b of two',
  });
});

await test('the first of two files with one path keeps the links', async () => {
  const texts = await imported([
    source('a.md', '[b](b.md)'),
    source('b.md', 'first'),
    source('b.md', 'second'),
  ]);
  assert.equal(texts['a.md'], '[b](b.md)');
  assert.equal(texts['b.md'], 'first');
  assert.equal(texts['b 2.md'], 'second');
});

await test('the plan stays fast with many equal names and with long names', () => {
  const started = performance.now();
  const equal = Array.from({ length: 8000 }, () => source('a.md'));
  assert.equal(paths(equal).at(-1), 'a 8000.md');
  assert.equal(storableFolder('x'.repeat(16_000)), null);
  assert.equal(storableFolder('é'.repeat(300)), 'é'.repeat(100));
  assert.ok(performance.now() - started < 1000);
});

await test('a folder with the name of a tool is no place for notes', () => {
  assert.equal(storableFolder('.git'), null);
});

await test('text of an older editor becomes UTF-8', async () => {
  const texts = await imported([
    source('a.txt', new Uint8Array([0xff, 0xfe, 0x68, 0, 0x69, 0])),
    source('b.txt', new Uint8Array([0x63, 0x61, 0x66, 0xe9])),
  ]);
  assert.deepEqual(texts, { 'a.md': 'hi', 'b.md': 'café' });
});

/** The files that stay out, when each image can be drawn. */
async function leftOut(
  sources: readonly SourceFile[],
  held: readonly string[] = [],
  choices: Parameters<typeof planImport>[2] = keepBoth,
) {
  const { left } = await prepareImport(
    planImport(sources, held, choices),
    new AbortController().signal,
    () => undefined,
    () => Promise.resolve(true),
  );
  return left;
}

await test('a text in UTF-16 with no mark comes in, and other bytes stay out', async () => {
  const little = new Uint8Array(new Uint16Array([0x68, 0x69, 0xe9]).buffer);
  const big = little.map((_, at) => little[at ^ 1] ?? 0);
  const texts = await imported([
    source('a.txt', little),
    source('b.txt', big),
    source('c.txt', 'x'),
  ]);
  assert.deepEqual(texts, { 'a.md': 'hié', 'b.md': 'hié', 'c.md': 'x' });
  assert.deepEqual(await leftOut([source('n.md', 'some\0words here')]), [
    { path: 'n.md', reason: 'damaged' },
  ]);
});

await test('a note that only the parse refuses stays out alone', async () => {
  const deep = `${'<div>'.repeat(120)}\n\ntext`;
  assert.deepEqual(await leftOut([source('deep.md', deep), source('a.md')]), [
    { path: 'deep.md', reason: 'limits' },
  ]);
});

await test('the table cells of all parts of a long note count together', async () => {
  const table = `|a|b|\n|-|-|\n${'|c|d|\n'.repeat(1500)}\n`;
  const text = `${'Water the garden. '.repeat(20)}\n\n`.repeat(100);
  const sources = [
    source('one.md', table + text),
    source('two.md', table + text + table),
  ];
  assert.deepEqual(await leftOut(sources), [
    { path: 'two.md', reason: 'limits' },
  ]);
});

await test('an image with a corrected ending stays out on the second import', async () => {
  const sources = [
    source('a.md', '![p](p.jpg)'),
    source('p.jpg', png),
    source('p.png', png),
  ];
  const skip = { ...keepBoth, sameName: 'skip' } as const;
  const first = await imported(sources, [], skip);
  assert.deepEqual(Object.keys(first).toSorted(), [
    'a.md',
    'attachments/p 2.png',
    'attachments/p.png',
  ]);
  const held = ['attachments/p 2.png', 'attachments/p.png'];
  assert.deepEqual(await imported(sources, held, skip), {
    'a.md': '![p](attachments/p%202.png)',
  });
  assert.deepEqual(await leftOut(sources, held, skip), [
    { path: 'p.png', reason: 'exists' },
    { path: 'p.jpg', reason: 'exists' },
  ]);
});

await test('a path that a number makes too long stays out', () => {
  const folder = `${'d'.repeat(200)}/`.repeat(5);
  const path = `${folder}${'n'.repeat(1024 - folder.length - 3)}.md`;
  const plan = planImport([source(path), source(path)], [], keepBoth);
  assert.deepEqual(
    plan.files.map((file) => file.to),
    [path],
  );
  assert.deepEqual(plan.left, [{ path, reason: 'name' }]);
});

await test('a drawing that does not end counts as damaged, and a stop ends it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  Object.assign(globalThis, {
    createImageBitmap: () => new Promise(() => undefined),
  });
  t.after(() => Reflect.deleteProperty(globalThis, 'createImageBitmap'));
  const slow = drawable(new Blob([png]), new AbortController().signal);
  t.mock.timers.tick(10_000);
  assert.equal(await slow, false);
  const stopper = new AbortController();
  const stopped = drawable(new Blob([png]), stopper.signal);
  stopper.abort();
  assert.equal(await stopped, false);
  assert.equal(await drawable(new Blob([png]), stopper.signal), false);
});

await test('an image of the disk goes into the archive without a copy', async () => {
  const file = new File([png], 'p.png');
  const drawn: Blob[] = [];
  await prepareImport(
    planImport([{ ...source('p.png', png), file }], [], keepBoth),
    new AbortController().signal,
    () => undefined,
    (picture) => {
      drawn.push(picture);
      return Promise.resolve(true);
    },
  );
  assert.equal(drawn[0], file);
});

await test('the text about missing pictures stays out of an import of our export only', () => {
  const text = 'Missing pictures.txt';
  const manifest = '.tidynotebook/manifest.json';
  assert.deepEqual(
    paths([
      source(manifest, 'x', 1),
      source(text, 'x', 1),
      source('A.md', 'x', 1),
    ]),
    ['A.md'],
  );
  // The same export after the person unpacked it into a folder.
  assert.deepEqual(
    paths([source(`Home/${manifest}`), source(`Home/${text}`)]),
    [],
  );
  assert.deepEqual(
    paths([
      source(manifest, 'x', 1),
      source(text, 'x', 2),
      source(`Work/${text}`, 'x', 1),
    ]),
    ['Missing pictures.md', 'Work/Missing pictures.md'],
  );
});
