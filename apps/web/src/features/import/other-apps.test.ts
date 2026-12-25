import assert from 'node:assert/strict';
import test from 'node:test';
import {
  base64Loop,
  bytesOfBase64,
  picturesIn,
  textOfPage,
  withPictures,
} from './html.ts';
import { fromKeep } from './keep.ts';
import { localDay } from './note-properties.ts';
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

await test('a backup of Bear keeps its links, tags and images', async () => {
  const info = (more: object) =>
    JSON.stringify({
      version: 2,
      'net.shinyfrog.bear': {
        creationDate: '2024-05-06T12:00:00Z',
        modificationDate: '2024-05-07T12:00:00Z',
        ...more,
      },
    });
  const top = 'Bear Notes 2024-05-08 at 10.12.bear2bk';
  const { texts, left } = await imported(
    await zipOf(
      {
        [`${top}/tags.json`]: '{}',
        [`${top}/Plan.textbundle/info.json`]: info({ pinned: 1 }),
        [`${top}/Plan.textbundle/text.md`]: [
          '# Plan',
          '#my big plan# and #home/garden# but not C# or #',
          '~under~ ~~gone~~ `~code~` [a](bear.app)',
          '![](assets/a%20b.png)<!-- {"width":388} -->',
          '[[Old/The end|end]] [[Old]] [[Nothing/here]]',
          '```',
          '~x~ #a b#',
          '```',
        ].join('\n'),
        [`${top}/Plan.textbundle/assets/a b.png`]: png,
        [`${top}/Old.textbundle/info.json`]: info({ archived: 1 }),
        [`${top}/Old.textbundle/text.md`]: '---\na: 1\n---\n## The end',
        [`${top}/Gone.textbundle/info.json`]: info({ trashed: 1 }),
        [`${top}/Gone.textbundle/text.md`]: 'x',
        [`${top}/Safe.textbundle/info.json`]: info({ encrypted: 1 }),
        [`${top}/Safe.textbundle/text.md`]: '',
      },
      'Notes.bear2bk',
    ),
  );
  assert.deepEqual(left, [
    { path: `${top}/Gone.md`, reason: 'trash' },
    { path: `${top}/Safe.md`, reason: 'password' },
  ]);
  assert.deepEqual(texts, {
    'attachments/Bear/Plan/a b.png': '',
    'Bear/Plan.md': [
      '---\ncreated: 2024-05-06\nedited: 2024-05-07\npinned: true\n---\n',
      '# Plan',
      '#my-big-plan and #home/garden but not C# or #',
      '<u>under</u> ~~gone~~ `~code~` [a](bear.app)',
      '![](../attachments/Bear/Plan/a%20b.png)',
      '[end](Archive/Old.md#the-end) [Old](Archive/Old.md) [[Nothing/here]]',
      '```',
      '~x~ #a b#',
      '```',
    ].join('\n'),
    'Bear/Archive/Old.md': '---\na: 1\n---\n## The end',
  });
});

await test('a TextPack of another app gives its note', async () => {
  const { texts, left } = await imported(
    await zipOf(
      {
        'Trip.textbundle/info.json': '{"version":2}',
        'Trip.textbundle/text.markdown': '![](assets/a.png) ~x~',
        'Trip.textbundle/assets/a.png': png,
      },
      'Trip.textpack',
    ),
  );
  assert.deepEqual(left, []);
  assert.deepEqual(texts, {
    'attachments/Trip/a.png': '',
    'Trip.md': '![](attachments/Trip/a.png) ~x~',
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
          { text: ' ', isChecked: false },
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

const base64 = btoa(String.fromCharCode(...png));

await test('an export of Evernote comes in with its text, files and tasks', async () => {
  const hash = md5(png);
  const note = (content: string, rest: string) =>
    `<note><title>Trip &amp; plan</title><created>20230102T101112Z</created><content><![CDATA[<?xml version="1.0"?><!DOCTYPE en-note SYSTEM "x"><en-note>${content}</en-note>]]></content>${rest}</note>`;
  const { texts, left } = await imported(
    await zipOf({
      'Travel.enex': `<?xml version="1.0"?><en-export>${note(
        `<div>See <a href="evernote:///view/1">Packing</a> &amp; <b>go</b> <u>now</u></div><div><en-todo checked="true"/>book</div><div><en-todo checked="false"/>pay</div><en-media type="image/png" hash="${hash}"/><div><en-media type="application/pdf" hash="${md5(new TextEncoder().encode('pdf'))}"/></div>`,
        `<tag>Big trip</tag><resource><data encoding="base64">\n${base64}\n</data><mime>image/png</mime><resource-attributes><file-name>map.png</file-name></resource-attributes></resource><resource><data encoding="base64">${btoa('pdf')}</data><mime>application/pdf</mime><resource-attributes><file-name>visa.pdf</file-name></resource-attributes></resource><task><title>Call</title><taskStatus>completed</taskStatus></task>`,
      )}${note('<ul style="--en-todo:true;"><li style="--en-checked:true;"><div>a</div></li><li style="--en-checked:false;"><div>b</div></li></ul>', '')}</en-export>`,
    }),
  );
  assert.deepEqual(texts, {
    'Travel/Trip & plan.md':
      '---\ntags:\n  - Big-trip\ncreated: 2023-01-02\n---\n\nSee Packing & **go** <u>now</u>\n\n- [x] book\n- [ ] pay\n\n![](../attachments/Travel/map.png)\n\nvisa.pdf\n\n- [x] Call\n',
    'Travel/Trip & plan 2.md':
      '---\ncreated: 2023-01-02\n---\n\n- [x] a\n- [ ] b\n',
    'attachments/Travel/map.png': '',
  });
  assert.deepEqual(
    left.map(({ path, reason }) => [path, reason]),
    [['Travel/1/2/visa.pdf', 'kind']],
  );
});

await test('a note of Evernote keeps its links, its page and the place of its tasks', async () => {
  const task = (group: string, title: string, weight: string) =>
    `<task><title>${title}</title><taskStatus>open</taskStatus><taskGroupNoteLevelID>${group}</taskGroupNoteLevelID><sortWeight>${weight}</sortWeight></task>`;
  const note = (title: string, content: string, rest = '') =>
    `<note><title>${title}</title><content><![CDATA[<en-note>${content}</en-note>]]></content>${rest}</note>`;
  const { texts } = await imported(
    await zipOf({
      'Work.enex': `<en-export>${note(
        'Plan',
        `<div>a</div><div style="--en-task-group:true; --en-id:g1;"><div>x</div></div><div>See <a href="evernote:///view/1">Home list</a> and <a href="evernote:///view/2">Twin</a></div><img src="data:image/png;base64,${base64}"/>`,
        `<note-attributes><source-url>https://a.example/?q=1&amp;r=2</source-url></note-attributes>${task('g1', 'second', 'B')}${task('g1', 'first', 'A')}${task('g2', 'last', 'A')}`,
      )}${note('Twin', '1')}${note('Twin', '2')}</en-export>`,
      'Home.enex': `<en-export>${note('Home list', 'b')}</en-export>`,
    }),
  );
  assert.equal(
    texts['Work/Plan.md'],
    '---\nsource: "https://a.example/?q=1&r=2"\n---\n\na\n\n- [ ] first\n- [ ] second\n\nSee [Home list](../Home/Home%20list.md) and Twin\n\n![](../attachments/Work/Plan/image%201.png)\n\n- [ ] last\n',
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
  assert.deepEqual(left, [{ path: 'site/deep.html', reason: 'limits' }]);
});

const enexNote = (title: string, content: string, rest = '') =>
  `<note><title>${title}</title><content><![CDATA[<en-note>${content}</en-note>]]></content>${rest}</note>`;
const enexFile = (type: string, name: string, data: string) =>
  `<resource><data encoding="base64">${data}</data><mime>${type}</mime><resource-attributes><file-name>${name}</file-name></resource-attributes></resource>`;

await test('a page that does not go through stays out alone', async () => {
  const { texts, left } = await imported(
    await zipOf({
      'ok.md': 'ok',
      'base.html': '<base href="/"><p>x</p>',
      'deep.html': '<div>'.repeat(50_000),
      'Big.enex': `<en-export>${enexNote('Big', `<div><en-todo/>${'word '.repeat(2_000_000)}</div>`)}${enexNote('Small', 's')}</en-export>`,
    }),
  );
  assert.deepEqual(texts, {
    'ok.md': 'ok',
    'base.md': 'x\n',
    'Big/Small.md': 's\n',
  });
  assert.deepEqual(
    new Map(left.map(({ path, reason }) => [path, reason])),
    new Map([
      ['Big/1/Big.md', 'size'],
      ['deep.html', 'limits'],
    ]),
  );
});

await test('a notebook that stops inside a note is named as damaged', async () => {
  const { texts, left } = await imported(
    await zipOf({
      'Cut.enex': `<en-export>${enexNote('One', '1')}${enexNote('Two', '2').slice(0, -20)}`,
      'Between.enex': `<en-export>${enexNote('Three', '3')}`,
    }),
  );
  assert.deepEqual(texts, { 'Cut/One.md': '1\n', 'Between/Three.md': '3\n' });
  assert.deepEqual(left, [
    { path: 'Cut.enex', reason: 'damaged' },
    { path: 'Between.enex', reason: 'damaged' },
  ]);
});

await test('an export of Evernote with no note says so', async () => {
  const { left } = await imported(
    await zipOf({
      'Empty.enex': '<?xml version="1.0"?><en-export></en-export>',
    }),
  );
  assert.deepEqual(left, [{ path: 'Empty.enex', reason: 'no-text' }]);
});

await test('the checkboxes of Evernote make to-dos in each form', async () => {
  const { texts } = await imported(
    await zipOf({
      'A.enex': `<en-export>${enexNote(
        'Shop',
        '<en-todo/>milk<br/><en-todo checked="true"/>eggs<div><b><en-todo/>tea</b><en-todo></en-todo>jam</div>',
        '<task><title>Pay</title><created>20200101T101112Z</created></task>',
      )}${enexNote('', 'x', '<task><title>Pay</title></task>')}</en-export>`,
    }),
  );
  assert.deepEqual(texts, {
    'A/Shop.md':
      '- [ ] milk\n- [x] eggs\n- [ ] **tea**\n- [ ] jam\n\n* [ ] Pay\n',
    'A/Untitled.md': 'x\n\n- [ ] Pay\n',
  });
});

await test('a place of Evernote with no file shows no other file', async () => {
  const media = (hash: string) =>
    `<div>Contract: <en-media type="image/png" hash="${hash}"/></div>`;
  const large = enexFile('application/pdf', 'big.pdf', 'A'.repeat(31_000_000));
  const picture = enexFile('image/png', 'selfie.png', base64);
  const { texts, left } = await imported(
    await zipOf({
      'A.enex': `<en-export>${enexNote('One', media(id('0')), picture + enexFile('image/heic', 'IMG.HEIC', btoa('heic')) + large)}${enexNote('Two', media(md5(png)), picture + large)}</en-export>`,
    }),
  );
  assert.equal(
    texts['A/One.md'],
    'Contract: (a file of this note that did not match)\n\n[selfie.png](../attachments/A/selfie.png)\n\nIMG.HEIC\n\nbig.pdf\n',
  );
  assert.equal(
    texts['A/Two.md'],
    'Contract: ![](../attachments/A/selfie%202.png)\n\nbig.pdf\n',
  );
  assert.deepEqual(
    left.map(({ path }) => path),
    ['A/1/2/IMG.HEIC', 'A/1/3/big.pdf', 'A/2/2/big.pdf'],
  );
});

await test('a page keeps the letters of its encoding', () => {
  const page = (head: string, ...bytes: readonly number[]) =>
    textOfPage(
      new Uint8Array([...new TextEncoder().encode(head), ...bytes]),
    ).slice(head.length);
  assert.equal(page('<meta charset="windows-1251">', 0xcf, 0xf0, 0xe8), 'При');
  assert.equal(
    page(
      '<meta http-equiv=Content-Type content="text/html; charset=shift_jis">',
      0x93,
      0xfa,
    ),
    '日',
  );
  assert.equal(page('<meta charset="windows-1251">', 0xc3, 0xa9), 'é');
  assert.equal(page('<meta charset="no-such-name">', 0xe9), 'é');
  const marked = new TextEncoder().encode(
    '\uFEFF<meta charset="windows-1252">Café',
  );
  assert.equal(textOfPage(marked), '<meta charset="windows-1252">Café');
});

await test('base64 gives the same bytes with and without the browser', () => {
  const bytes = Uint8Array.from({ length: 1000 }, (_, at) => (at * 7) % 256);
  for (const length of [0, 1, 2, 3, 4, 999]) {
    const part = bytes.slice(0, length);
    const text = btoa(String.fromCharCode(...part)).replace(
      /(.{76})/g,
      '$1\r\n',
    );
    assert.deepEqual(base64Loop(text), part);
    assert.deepEqual(bytesOfBase64(text.replaceAll('\r', '&#xD;')), part);
  }
  assert.equal(base64Loop('QUJ%').length, 0);
});

await test('images with no quotes come in, and the ones of a style do not', () => {
  const html = `<style>a{background:url("data:image/png;base64,QUJD")}</style><pre>&lt;img src="data:image/png;base64,QUJD"&gt;</pre><img src=data:image/png;base64,QUJD alt=a>`;
  const note = { path: 'a.html', name: 'a.md', origin: 0 };
  assert.equal(picturesIn(html, note).length, 1);
  assert.ok(
    withPictures(html, note).endsWith('<img src=a.html/image%201.png alt=a>'),
  );
});

await test('an export of Notion with files in HTML is still known', async () => {
  const { texts, left } = await imported(
    await zipOf({
      [`Home ${id('a')}.md`]: '# Home',
      [`Home ${id('a')}/r.html`]: '<p>r</p>',
      [`Home ${id('a')}/s.html`]: '<p>s</p>',
    }),
    await zipOf({
      'index.html': '<p>i</p>',
      [`Data ${id('b')}.html`]: '<p>d</p>',
      [`Data ${id('b')}.csv`]: 'a,b\n1,2\n',
    }),
    await zipOf({
      [`Page ${id('c')}.html`]: '<p>p</p>',
      [`Page ${id('c')}/notes.md`]: 'n',
    }),
  );
  assert.deepEqual(Object.keys(texts).sort(), [
    'Data.md',
    'Home.md',
    'Home/r.md',
    'Home/s.md',
    'Page.md',
    'Page/notes.md',
    'index.md',
  ]);
  assert.deepEqual(left, [{ path: `Data ${id('b')}.csv`, reason: 'kind' }]);
});

await test('text that opens many elements goes through in a short time', async () => {
  const started = performance.now();
  await imported(
    await zipOf({
      'A.enex': `<en-export>${[
        '<div ',
        '<div style="--en-task-group:true"',
        '<en-crypt>',
        '<a href="evernote:x">',
        '<en-todo ',
        '<li --en-checked:true ',
      ]
        .map((text) => enexNote('One', text.repeat(60_000)))
        .join('')}</en-export>`,
    }),
  );
  assert.ok(performance.now() - started < 20_000);
});

await test('the reading of the files stops when the person leaves', async () => {
  const stopper = new AbortController();
  const reading = readSource(
    { files: [await zipOf({ 'a.html': 'a' })] },
    stopper.signal,
  );
  stopper.abort();
  await assert.rejects(reading, { name: 'AbortError' });
});

await test('an export of Notion in HTML loses the codes and keeps its links', async () => {
  const { texts } = await imported(
    await zipOf({
      [`Home ${id('a')}.html`]: `<html><body><h1>Home</h1><p><a href="Home%20${id('a')}/Plan%20${id('b')}.html">Plan</a></p></body></html>`,
      [`Home ${id('a')}/Plan ${id('b')}.html`]: '<h1>Plan</h1><p>x</p>',
    }),
  );
  assert.deepEqual(texts, {
    'Home.md': '# Home\n\n[Plan](Home/Plan.md)\n',
    'Home/Plan.md': '# Plan\n\nx\n',
  });
});

await test('a large image in the text of a page comes in', () => {
  const html = `<img src="data:image/png;base64,${'QUJD'.repeat(3_000_000)}" alt="a">`;
  const note = { path: 'a.html', name: 'a.md', origin: 0 };
  assert.deepEqual(
    picturesIn(html, note).map(({ path, size }) => [path, size]),
    [['a.html/image 1.png', 9_000_000]],
  );
  assert.equal(
    withPictures(html, note),
    '<img src="a.html/image%201.png" alt="a">',
  );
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
