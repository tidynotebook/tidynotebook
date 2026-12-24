import assert from 'node:assert/strict';
import test from 'node:test';
import { fromKeep } from './keep.ts';
import { csvRows, withQuotes } from './notion.ts';
import { planImport } from './plan.ts';
import { prepareImport } from './prepare.ts';
import { readSource } from './sources.ts';
import { readZip, readZipEntry } from './zip-reader.ts';
import { packBytes, writeZip } from './zip-writer.ts';

const png = new Uint8Array(24);
png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
new DataView(png.buffer).setUint32(16, 2);
new DataView(png.buffer).setUint32(20, 2);

type Files = Readonly<Record<string, string | Uint8Array<ArrayBuffer>>>;

async function zipOf(files: Files): Promise<File> {
  const packed = await Promise.all(
    Object.entries(files).map(([path, content]) =>
      packBytes(
        path,
        typeof content === 'string'
          ? new TextEncoder().encode(content)
          : content,
        typeof content === 'string',
      ),
    ),
  );
  return Object.assign(new File([writeZip(packed)], 'export.zip'), {
    webkitRelativePath: '',
  });
}

async function bytesOf(file: File): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await file.arrayBuffer());
}

/** The notes and images that an import of one ZIP file stores. */
async function imported(zip: File) {
  const { files } = await readSource({ files: [zip] });
  const { archive, left } = await prepareImport(
    planImport(files, [], {
      folder: '',
      newFolder: false,
      sameName: 'keep-both',
    }),
    new AbortController().signal,
    () => undefined,
    () => Promise.resolve(true),
  );
  const texts: Record<string, string> = {};
  for (const entry of await readZip(archive))
    texts[entry.path] = entry.path.endsWith('.md')
      ? new TextDecoder().decode(await readZipEntry(entry))
      : '';
  return { texts, left };
}

const id = (digit: string) => digit.repeat(32);

await test('an export of Notion loses the codes and keeps its links', async () => {
  const [a, b, c, d] = [id('a'), id('b'), id('c'), id('d')];
  const first = await zipOf({
    [`Home ${a}.md`]: `# Home\n\n[Plan](Home%20${a}/Plan%20${b}.md) [Books](Home%20${a}/Books%20${c}.csv)\n\n![p](Home%20${a}/image.png)\n`,
    [`Home ${a}/image.png`]: png,
    [`Home ${a}/Books ${c}.csv`]: 'Name,Status\nDune,Read\n',
    [`Home ${a}/Books ${c}_all.csv`]:
      '\uFEFFName,Status\nDune,"Read, twice"\nNew | old,\n',
  });
  const second = await zipOf({
    [`Home ${a}/Plan ${b}.md`]: `[back](../Home%20${a}.md)`,
    [`Home ${a}/Books ${c}/Dune ${d}.md`]: '# Dune',
  });
  const { texts, left } = await imported(
    await zipOf({
      'ExportBlock-1-Part-1.zip': await bytesOf(first),
      'ExportBlock-1-Part-2.zip': await bytesOf(second),
    }),
  );
  assert.deepEqual(left, []);
  assert.deepEqual(texts, {
    'Home.md':
      '# Home\n\n[Plan](Home/Plan.md) [Books](Home/Books.md)\n\n![p](attachments/Home/image.png)\n',
    'Home/Plan.md': '[back](../Home.md)',
    'Home/Books.md':
      '| Name | Status |\n| --- | --- |\n| [Dune](Books/Dune.md) | Read, twice |\n| New \\| old |  |\n',
    'Home/Books/Dune.md': '# Dune',
    'attachments/Home/image.png': '',
  });
});

await test('a CSV file gives its rows', () => {
  assert.deepEqual(csvRows('a,"b ""c""\r\nd"\r\n,\r\nlast'), [
    ['a', 'b "c"\r\nd'],
    ['', ''],
    ['last'],
  ]);
});

await test('a callout of Notion becomes a quote', () => {
  assert.equal(
    withQuotes('a\n\n<aside>\n💡 One\n\n- two\n\n</aside>\n\nb\n<aside>\n'),
    'a\n\n> 💡 One\n>\n> - two\n\nb\n<aside>\n',
  );
});

await test('ZIP files in a ZIP file open, and a damaged one is named', async () => {
  const { files } = await readSource({
    files: [
      await zipOf({
        'one.zip': await bytesOf(await zipOf({ 'n.md': '1' })),
        'two.zip': await bytesOf(await zipOf({ 'n.md': '2' })),
        'bad.zip': 'no archive',
      }),
    ],
  });
  assert.deepEqual(
    files.map(({ path, origin, refused }) => [path, origin, refused]),
    [
      ['n.md', 1, undefined],
      ['n.md', 2, undefined],
      ['bad.zip', 3, 'zip'],
    ],
  );
});

const made = { createdTimestampUsec: 1_700_000_000_000_000 };
const edited = { ...made, userEditedTimestampUsec: 1_700_000_100_000_000 };

await test('the notes of Google Keep come in with labels, lists and images', async () => {
  const note = (fields: object) => JSON.stringify({ ...edited, ...fields });
  const { texts, left } = await imported(
    await zipOf({
      'Takeout/archive_browser.html': 'x',
      'Takeout/Keep/Labels.txt': 'My label',
      'Takeout/Keep/Shop.html': 'x',
      'Takeout/Keep/Shop.json': note({
        title: 'Shop',
        listContent: [
          { text: 'milk', isChecked: true },
          { text: 'two\nlines', isChecked: false },
        ],
        labels: [{ name: 'My label' }, { name: '12' }],
      }),
      'Takeout/Keep/x.html': 'x',
      'Takeout/Keep/x.json': note({
        title: '',
        textContent: 'First words\nmore',
        isArchived: true,
        attachments: [{ filePath: 'photo.jpeg', mimetype: 'image/jpeg' }],
        annotations: [{ url: 'https://a.example/b' }, { url: 'file:///c' }],
      }),
      'Takeout/Keep/photo.png': png,
      'Takeout/Keep/old.html': 'x',
      'Takeout/Keep/old.json': note({ title: 'Old', isTrashed: true }),
    }),
  );
  assert.deepEqual(texts, {
    'Keep/Shop.md':
      '---\ntags:\n  - My-label\n  - "12"\ncreated: 2023-11-14\n---\n\n- [x] milk\n- [ ] two lines\n',
    'Keep/Archive/First words.md':
      '---\ncreated: 2023-11-14\n---\n\nFirst words\nmore\n\n<https://a.example/b>\n\n![](../../attachments/Keep/photo.png)\n',
    'attachments/Keep/photo.png': '',
  });
  assert.deepEqual(
    left.map(({ path, reason }) => [path, reason]),
    [
      ['Takeout/archive_browser.html', 'kind'],
      ['Takeout/Keep/old.json', 'trash'],
    ],
  );
});

await test('a JSON file that is no note of Keep stays as it is', async () => {
  const files = ['data.json', 'data.html'].map((path) => ({
    path,
    origin: 0,
    size: 2,
    read: () => Promise.resolve(new TextEncoder().encode('{}')),
  }));
  assert.deepEqual(await fromKeep(files), files);
});
