import assert from 'node:assert/strict';
import test from 'node:test';
import { fromKeep } from './keep.ts';
import { localDay } from './note-properties.ts';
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

async function zipOf(files: Files, name = 'export.zip'): Promise<File> {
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
  return Object.assign(new File([writeZip(packed)], name), {
    webkitRelativePath: '',
  });
}

async function bytesOf(file: File): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await file.arrayBuffer());
}

/** The notes and images that an import of ZIP files stores. */
async function imported(...zips: readonly File[]) {
  const { files } = await readSource({ files: zips });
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

await test('a callout of Notion becomes a quote, but not in code', () => {
  assert.equal(
    withQuotes(
      'a\n\n<aside>\n💡 One\n\n- two\n\n<aside>\nin\n</aside>\n\n</aside>\n\n- b\n\n    <aside>\n    c\n\n    </aside>\n\n```html\n<aside>\nd\n</aside>\n```\n<aside>\n',
    ),
    'a\n\n> 💡 One\n>\n> - two\n>\n> > in\n\n- b\n\n    > c\n\n```html\n<aside>\nd\n</aside>\n```\n<aside>\n',
  );
});

await test('too many files stop with a sentence', async () => {
  const note = Object.assign(new File([''], 'n.md'), {
    webkitRelativePath: '',
  });
  await assert.rejects(
    readSource({ files: Array.from({ length: 70_000 }, () => note) }),
    /too many files/,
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

const usec = (hour: number) => new Date(2023, 10, 14, hour).getTime() * 1000;
const keepNote = (fields: object) =>
  JSON.stringify({
    isTrashed: false,
    createdTimestampUsec: usec(1),
    userEditedTimestampUsec: usec(23),
    ...fields,
  });
const facts = 'created: 2023-11-14\nedited: 2023-11-14\n';

await test('the notes of Google Keep come in with labels, lists and images', async () => {
  const { texts, left } = await imported(
    await zipOf({
      'Takeout/archive_browser.html': 'x',
      'Takeout/Keep/Labels.txt': 'My label',
      'Takeout/Keep/Shop.html': 'x',
      'Takeout/Keep/Shop.json': keepNote({
        title: 'Shop',
        isPinned: true,
        listContent: [
          { text: 'milk', isChecked: true },
          { text: 'two\nlines <b>', isChecked: false },
        ],
        labels: [{ name: 'My label' }, { name: '12' }],
      }),
      'Takeout/Keep/x.json': keepNote({
        title: '',
        textContent: 'First words\nmore',
        isArchived: true,
        attachments: [{ filePath: 'photo.jpeg', mimetype: 'image/jpeg' }],
      }),
      'Takeout/Keep/photo.png': png,
      'Takeout/Keep/old.json': keepNote({
        title: 'Old',
        isTrashed: true,
        attachments: [{ filePath: 'old.png' }, { filePath: 'photo.png' }],
      }),
      'Takeout/Keep/old.png': png,
    }),
  );
  assert.deepEqual(texts, {
    'Keep/Shop.md': `---\ntags:\n  - My-label\n  - "12"\n${facts}pinned: true\n---\n\n- [x] milk\n- [ ] two lines \\<b>\n`,
    'Keep/Archive/First words.md': `---\n${facts}---\n\nFirst words\nmore\n\n![](../../attachments/Keep/photo.png)\n`,
    'attachments/Keep/photo.png': '',
  });
  assert.deepEqual(
    left.map(({ path, reason }) => [path, reason]),
    [
      ['Takeout/archive_browser.html', 'kind'],
      ['Takeout/Keep/old.json', 'trash'],
      ['Takeout/Keep/old.png', 'trash'],
    ],
  );
});

await test('a note of Google Keep names each link and file that it had', async () => {
  const { texts } = await imported(
    await zipOf({
      'Keep/a.json': keepNote({
        title: 'A',
        textContent: 'See https://a.example/foo',
        annotations: [
          { url: 'https://a.example/foo' },
          { url: 'https://a.example' },
          { url: 'https://b.example', title: 'B [b]', description: 'About b' },
          { url: 'file:///c', title: 'C' },
        ],
        attachments: [{ filePath: 'gone.png' }, { filePath: 'sound.3gp' }],
      }),
      'Keep/sound.3gp': 'x',
    }),
  );
  assert.equal(
    texts['Keep/A.md'],
    `---\n${facts}---\n\nSee https://a.example/foo\n\n<https://a.example>\n\n[B \\[b\\]](<https://b.example>)\n\nAbout b\n\ngone.png\n\nsound.3gp\n`,
  );
});

await test('the parts of one Takeout join, and the day is the one of the person', async () => {
  const { texts } = await imported(
    await zipOf(
      {
        'Takeout/Keep/a.json': keepNote({
          title: 'A',
          attachments: [{ filePath: 'p.png' }],
        }),
      },
      'takeout-20231114T000000Z-001.zip',
    ),
    await zipOf(
      { 'Takeout/Keep/p.png': png },
      'takeout-20231114T000000Z-002.zip',
    ),
  );
  assert.match(
    texts['Keep/A.md'] ?? '',
    /!\[\]\(\.\.\/attachments\/Keep\/p\.png\)/,
  );
  assert.equal(localDay(0), '');
});

await test('an export of this app and a vault with one such name stay as they are', async () => {
  const files = {
    'Report.md': `[other](Report%20${id('a')}.md)`,
    [`Report ${id('a')}.md`]: 'other',
  };
  const same = {
    'Report.md': `[other](Report%20${id('a')}.md)`,
    [`Report ${id('a')}.md`]: 'other',
  };
  assert.deepEqual((await imported(await zipOf(files))).texts, same);
  const backup = await zipOf({
    '.tidynotebook/manifest.json': '{}',
    [`Report ${id('a')}.md`]: 'other',
    [`attachments/p ${id('b')}.png`]: png,
  });
  assert.deepEqual((await imported(backup)).texts, {
    [`Report ${id('a')}.md`]: 'other',
    [`attachments/p ${id('b')}.png`]: '',
  });
});

await test('a database of Notion links each row and each relation', async () => {
  const [a, b, c, d] = [id('a'), id('b'), id('c'), id('d')];
  const { texts } = await imported(
    await zipOf({
      [`Tasks ${a}.csv`]: 'State,Name\n',
      [`Tasks ${a}_all.csv`]: `Name,Extra,State,Goal\nA/B testing,List<String> __x__ https://e.example/a_b,Now,"Go, on (Goals%20${b}/Go%20on%20${d}.md), Gone (Goals/No.md)"\nOther,,,\n`,
      [`Tasks ${a}/A B testing ${c}.md`]: `# A/B testing\n\nState: Now\nGoal: Go, on (../Goals%20${b}/Go%20on%20${d}.md)\n\nText (a.md)\n`,
      [`Goals ${b}/Go on ${d}.md`]: `# Go, on\n\n[All](../Only%20${a}.csv) [View](../Tasks%20${a}/A%20B%20testing%20${c}.csv)`,
      [`Only ${a}_all.csv`]: 'Name\nx',
    }),
  );
  assert.deepEqual(texts, {
    'Tasks.md':
      '| State | Name | Extra | Goal |\n| --- | --- | --- | --- |\n| Now | [A/B testing](Tasks/A%20B%20testing.md) | List\\<String> \\_\\_x\\_\\_ https://e.example/a_b | [Go, on](Goals/Go%20on.md), Gone (Goals/No.md) |\n|  | Other |  |  |\n',
    'Tasks/A B testing.md':
      '# A/B testing\n\nState: Now\nGoal: [Go, on](../Goals/Go%20on.md)\n\nText (a.md)\n',
    'Goals/Go on.md':
      '# Go, on\n\n[All](../Only.md) [View](../Tasks/A%20B%20testing.md)',
    'Only.md': '| Name |\n| --- |\n| x |\n',
  });
});

await test('a row finds its page beside the CSV file, and a table too large stays out', async () => {
  const wide = `${'c,'.repeat(1999)}c\n${'x\n'.repeat(20_000)}`;
  const { texts, left } = await imported(
    await zipOf({
      [`Export-${'1234567-'.repeat(4)}1234/Db ${id('a')}.csv`]:
        'Name\nWhat? Now: go\n',
      [`Export-${'1234567-'.repeat(4)}1234/What Now go ${id('b')}.md`]:
        '# What? Now: go',
      [`Export-${'1234567-'.repeat(4)}1234/Wide ${id('c')}.csv`]: wide,
    }),
  );
  assert.deepEqual(texts, {
    'Db.md': '| Name |\n| --- |\n| [What? Now: go](What%20Now%20go.md) |\n',
    'What Now go.md': '# What? Now: go',
  });
  assert.deepEqual(
    left.map(({ reason }) => reason),
    ['limits'],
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
