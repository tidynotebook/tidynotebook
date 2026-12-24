import assert from 'node:assert/strict';
import test from 'node:test';
import { fromKeep } from './keep.ts';
import { md5 } from './md5.ts';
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
    [['Takeout/Keep/old.json', 'trash']],
  );
});

const base64 = btoa(String.fromCharCode(...png));

await test('an export of Evernote comes in with its text, files and tasks', async () => {
  const hash = md5(png);
  const note = (content: string, rest: string) =>
    `<note><title>Trip &amp; plan</title><created>20230102T101112Z</created><content><![CDATA[<?xml version="1.0"?><!DOCTYPE en-note SYSTEM "x"><en-note>${content}</en-note>]]></content>${rest}</note>`;
  const { texts, left } = await imported(
    await zipOf({
      'Travel.enex': `<?xml version="1.0"?><en-export>${note(
        `<div>See <a href="evernote:///view/1">Packing</a> &amp; <b>go</b></div><div><en-todo checked="true"/>book</div><div><en-todo checked="false"/>pay</div><en-media type="image/png" hash="${hash}"/><div><en-media type="application/pdf" hash="${md5(new TextEncoder().encode('pdf'))}"/></div>`,
        `<tag>Big trip</tag><resource><data encoding="base64">\n${base64}\n</data><mime>image/png</mime><resource-attributes><file-name>map.png</file-name></resource-attributes></resource><resource><data encoding="base64">${btoa('pdf')}</data><mime>application/pdf</mime><resource-attributes><file-name>visa.pdf</file-name></resource-attributes></resource><task><title>Call</title><taskStatus>completed</taskStatus></task>`,
      )}${note('<ul style="--en-todo:true;"><li style="--en-checked:true;"><div>a</div></li><li style="--en-checked:false;"><div>b</div></li></ul>', '')}</en-export>`,
    }),
  );
  assert.deepEqual(texts, {
    'Travel/Trip & plan.md':
      '---\ntags:\n  - Big-trip\ncreated: 2023-01-02\n---\n\nSee Packing & **go**\n\n- [x] book\n- [ ] pay\n\n![](../attachments/Travel/map.png)\n\nvisa.pdf\n\n- [x] Call\n',
    'Travel/Trip & plan 2.md':
      '---\ncreated: 2023-01-02\n---\n\n- [x] a\n- [ ] b\n',
    'attachments/Travel/map.png': '',
  });
  assert.deepEqual(
    left.map(({ path, reason }) => [path, reason]),
    [['Travel/1/2/visa.pdf', 'kind']],
  );
});

await test('a page in HTML becomes a note, with the images in its text', async () => {
  const { texts, left } = await imported(
    await zipOf({
      'site/a.html': `<html><head><title>T</title></head><body><h1>A</h1><p><a href="b.htm">b</a> <img src="data:image/png;base64,${base64}" alt="x"></p></body></html>`,
      'site/b.htm': '<p>b</p>',
      'site/deep.html': '<div>'.repeat(50_000),
    }),
  );
  assert.deepEqual(texts, {
    'site/a.md': '# A\n\n[b](b.md) ![x](../attachments/site/a/image%201.png)\n',
    'site/b.md': 'b\n',
    'attachments/site/a/image 1.png': '',
  });
  assert.deepEqual(left, [{ path: 'site/deep.html', reason: 'damaged' }]);
});

await test('MD5 gives the values of its standard', () => {
  const values = {
    '': 'd41d8cd98f00b204e9800998ecf8427e',
    abc: '900150983cd24fb0d6963f7d28e17f72',
    ['1234567890'.repeat(8)]: '57edf4a22be3c955ac49da2e2107b67a',
  };
  for (const [text, value] of Object.entries(values))
    assert.equal(md5(new TextEncoder().encode(text)), value);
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
