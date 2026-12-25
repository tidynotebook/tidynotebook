import assert from 'node:assert/strict';
import test from 'node:test';
import { extrasLine, planImport } from './plan.ts';
import { prepareImport } from './prepare.ts';
import { readSource } from './sources.ts';
import { readXml, textOf } from './xml.ts';
import { readZip, readZipEntry } from './zip-reader.ts';
import { packBytes, writeZip } from './zip-writer.ts';

const png = new Uint8Array(24);
png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
new DataView(png.buffer).setUint32(16, 2);
new DataView(png.buffer).setUint32(20, 2);

type Parts = Readonly<Record<string, string | Uint8Array<ArrayBuffer>>>;

const named = (name: string, content: BlobPart) =>
  Object.assign(new File([content], name), { webkitRelativePath: '' });

const names =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="r" xmlns:a="a" xmlns:mc="mc" xmlns:v="v" xmlns:wp="wp" xmlns:w14="w14"';
const office =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const link = (id: string, type: string, target: string, external = false) =>
  `<Relationship Id="${id}" Type="${office}/${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`;
const links = (...items: readonly string[]) =>
  `<?xml version="1.0"?><Relationships>${items.join('')}</Relationships>`;

/** A file with this text, and with these parts beside it. */
async function docx(
  body: string,
  parts: Parts = {},
  name = 'Report.docx',
): Promise<File> {
  const all: Parts = {
    '_rels/.rels': links(link('rId1', 'officeDocument', 'word/document.xml')),
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?>\n<w:document ${names}><w:body>${body}<w:sectPr/></w:body></w:document>`,
    ...parts,
  };
  const packed = await Promise.all(
    Object.entries(all).map(([path, content]) =>
      packBytes(
        path,
        typeof content === 'string'
          ? new TextEncoder().encode(content)
          : content,
        true,
      ),
    ),
  );
  return named(name, writeZip(packed));
}

async function imported(...files: readonly File[]) {
  const source = await readSource({ files });
  const { archive, left } = await prepareImport(
    planImport(source.files, [], {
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
  return { texts, left, files: source.files };
}

const noteOf = async (file: File) => (await imported(file)).texts['Report.md'];

const run = (text: string, look = '') =>
  `<w:r>${look === '' ? '' : `<w:rPr>${look}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const paragraph = (words: string, look = '') =>
  `<w:p>${look === '' ? '' : `<w:pPr>${look}</w:pPr>`}${words.startsWith('<') ? words : run(words)}</w:p>`;
const styled = (style: string, words: string) =>
  paragraph(words, `<w:pStyle w:val="${style}"/>`);
const item = (words: string, list: number, level = 0) =>
  paragraph(
    words,
    `<w:numPr><w:ilvl w:val="${String(level)}"/><w:numId w:val="${String(list)}"/></w:numPr>`,
  );

const style = (id: string, name: string, more = '', type = 'paragraph') =>
  `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${name}"/>${more}</w:style>`;
const styles = (...items: readonly string[]) =>
  `<w:styles ${names}>${items.join('')}</w:styles>`;

const level = (at: number, format: string, sign: string, more = '') =>
  `<w:lvl w:ilvl="${String(at)}"><w:start w:val="1"/><w:numFmt w:val="${format}"/>${more}<w:lvlText w:val="${sign}"/></w:lvl>`;
const form = (id: number, ...levels: readonly string[]) =>
  `<w:abstractNum w:abstractNumId="${String(id)}">${levels.join('')}</w:abstractNum>`;
const list = (id: number, of: number, more = '') =>
  `<w:num w:numId="${String(id)}"><w:abstractNumId w:val="${String(of)}"/>${more}</w:num>`;
const numbering = (...items: readonly string[]) =>
  `<w:numbering ${names}>${items.join('')}</w:numbering>`;

const withStyles = links(
  link('rId1', 'styles', 'styles.xml'),
  link('rId2', 'numbering', 'numbering.xml'),
);

await test('a file of Word keeps its headings, styles and lists', async () => {
  const text = await noteOf(
    await docx(
      [
        styled('Title', 'Plan'),
        styled('berschrift2', 'Goals'),
        `<w:p>${run('One ')}${run('bold', '<w:b/>')}${run(' and', '<w:b/>')}${run(' plain', '<w:b w:val="0"/>')}${run(' lit', '<w:highlight w:val="yellow"/>')}${run(' secret', '<w:vanish/>')}</w:p>`,
        item('first', 1),
        item('in one', 1, 1),
        item('second', 1),
        paragraph('Between'),
        item('third', 1),
        item('again', 2),
        item('dot', 3),
        item('to do', 4),
        styled('Quote', 'Said'),
        styled('Code', 'let a;'),
        styled('Code', '  a = 1;'),
      ].join(''),
      {
        'word/_rels/document.xml.rels': withStyles,
        'word/styles.xml': styles(
          style('Title', 'Title'),
          style('berschrift2', 'heading 2'),
          style('Quote', 'Quote'),
          style('Code', 'HTML Preformatted'),
        ),
        'word/numbering.xml': numbering(
          form(0, level(0, 'decimal', '%1.'), level(1, 'lowerLetter', '%2.')),
          form(1, level(0, 'bullet', '\uf0b7')),
          form(2, level(0, 'bullet', '☐')),
          list(1, 0),
          list(
            2,
            0,
            '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>',
          ),
          list(3, 1),
          list(4, 2),
        ),
      },
    ),
  );
  assert.equal(
    text,
    `# Plan

## Goals

One **bold and** plain ==lit==

1. first
   1. in one
2. second

Between

3. third

1) again

- dot
- [ ] to do

> Said

\`\`\`
let a;
  a = 1;
\`\`\`
`,
  );
});

await test('the forms of Google Docs, LibreOffice and Pages work', async () => {
  const google = await docx(
    [
      styled('Heading1', run('Trip', '<w:rtl w:val="0"/>')),
      item(run('Bags', '<w:u w:val="none"/><w:rtl w:val="0"/>'), 1),
      item('Shoes', 1, 1),
      paragraph(run('Pay', '<w:shd w:fill="ffff00" w:val="clear"/>')),
    ].join(''),
    {
      'word/_rels/document.xml.rels': withStyles,
      'word/styles.xml': styles(
        '<w:style w:type="paragraph" w:styleId="Normal" w:default="1"><w:name w:val="normal"/></w:style>',
        style('Heading1', 'heading 1', '<w:basedOn w:val="Normal"/>'),
      ),
      'word/numbering.xml': numbering(
        form(1, level(0, 'bullet', '●'), level(1, 'bullet', '○')),
        list(1, 1),
      ),
    },
  );
  assert.equal(
    await noteOf(google),
    '# Trip\n\n- Bags\n  - Shoes\n\n==Pay==\n',
  );

  const libre = await docx(
    [
      paragraph(
        'Trip',
        '<w:pStyle w:val="Heading1"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>',
      ),
      styled('ListBullet', 'Bags'),
      styled('PreformattedText', 'ls'),
      styled('Quotations', 'Said'),
    ].join(''),
    {
      'word/_rels/document.xml.rels': withStyles,
      'word/styles.xml': styles(
        style('Heading', 'Heading'),
        style('Heading1', 'Heading 1', '<w:basedOn w:val="Heading"/>'),
        style(
          'ListBullet',
          'List Bullet',
          '<w:pPr><w:numPr><w:numId w:val="2"/></w:numPr></w:pPr>',
        ),
        style('PreformattedText', 'Preformatted Text'),
        style('Quotations', 'Quotations'),
      ),
      'word/numbering.xml': numbering(
        form(1, level(0, 'none', '')),
        form(2, level(0, 'bullet', '•')),
        list(1, 1),
        list(2, 2),
      ),
    },
  );
  assert.equal(
    await noteOf(libre),
    '# Trip\n\n- Bags\n\n```\nls\n```\n\n> Said\n',
  );

  const pages = await docx(
    [styled('Heading', 'Trip'), item('Bags', 1), item('Shoes', 1)].join(''),
    {
      'word/_rels/document.xml.rels': withStyles,
      'word/styles.xml': styles(style('Heading', 'Heading')),
      'word/numbering.xml': numbering(
        form(0, '<w:numStyleLink w:val="Numbered"/>'),
        form(1, '<w:styleLink w:val="Numbered"/>', level(0, 'decimal', '%1.')),
        list(1, 0),
      ),
    },
  );
  assert.equal(await noteOf(pages), '# Trip\n\n1. Bags\n2. Shoes\n');
});

await test('links, notes, tables, boxes and changes have a form', async () => {
  const text = await noteOf(
    await docx(
      [
        `<w:p>${run('See ')}<w:hyperlink r:id="rId5" w:anchor="top">${run('page')}</w:hyperlink>${run('.')}<w:r><w:footnoteReference w:id="2"/></w:r></w:p>`,
        `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> HYPERLINK "https://b.example/" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('other')}<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`,
        `<w:p><w:hyperlink r:id="rId6">${run('bad')}</w:hyperlink></w:p>`,
        `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>TOC \\o</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('Goals 1')}</w:p>`,
        `<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r>${run('After')}</w:p>`,
        `<w:p><w:sdt><w:sdtPr><w14:checkbox><w14:checked w14:val="1"/></w14:checkbox></w:sdtPr><w:sdtContent>${run('☒')}</w:sdtContent></w:sdt>${run(' Paid')}</w:p>`,
        `<w:p><w:del><w:r><w:delText>old</w:delText></w:r></w:del><w:ins>${run('new')}</w:ins></w:p>`,
        `<w:p><w:pPr><w:framePr w:dropCap="drop"/></w:pPr>${run('D')}</w:p>${paragraph('rop')}`,
        `<w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${paragraph('A | B')}</w:tc></w:tr><w:tr><w:tc>${paragraph('1')}</w:tc><w:tc>${paragraph('2')}</w:tc></w:tr></w:tbl>`,
      ].join(''),
      {
        'word/_rels/document.xml.rels': links(
          link('rId5', 'hyperlink', 'https://a.example/', true),
          link('rId6', 'hyperlink', 'javascript:alert(1)', true),
          link('rId7', 'footnotes', 'footnotes.xml'),
        ),
        'word/footnotes.xml': `<w:footnotes ${names}><w:footnote w:id="2">${paragraph('Small')}${paragraph('print')}</w:footnote></w:footnotes>`,
      },
    ),
  );
  assert.equal(
    text,
    `See [page](https://a.example/#top).[^1]

[other](https://b.example/)

bad

After

- [x] Paid

new

Drop

| A \\| B | |
| - | - |
| 1 | 2 |

[^1]: Small

    print
`,
  );
});

const drawing = (id: string, words = '', kind = 'embed') =>
  `<w:p><w:r><w:drawing><wp:docPr descr="${words}"/><a:blip r:${kind}="${id}"/></w:drawing></w:r></w:p>`;

await test('a picture comes in, and one that cannot is named', async () => {
  const { texts, left } = await imported(
    await docx(
      [
        drawing('rId1', 'A cat'),
        drawing('rId2'),
        drawing('rId3', 'Far', 'link'),
      ].join(''),
      {
        'word/_rels/document.xml.rels': links(
          link('rId1', 'image', 'media/image1.png'),
          link('rId2', 'image', 'media/image2.emf'),
          link('rId3', 'image', 'https://a.example/x.png', true),
          link('rId4', 'image', 'media/unused.png'),
        ),
        'word/media/image1.png': png,
        'word/media/image2.emf': png,
        'word/media/unused.png': png,
      },
    ),
  );
  assert.deepEqual(texts, {
    'attachments/Report/image1.png': '',
    'Report.md':
      '![A cat](attachments/Report/image1.png)\n\n*Image left out: image2.emf*\n\n[Far](https://a.example/x.png)\n',
  });
  assert.deepEqual(left, [{ path: 'Report.docx/image2.emf', reason: 'kind' }]);
});

await test('a long file goes through in parts that make one text', async () => {
  const cells = `<w:tbl>${`<w:tr>${`<w:tc>${paragraph('x')}</w:tc>`.repeat(50)}</w:tr>`.repeat(50)}</w:tbl>`;
  const rows = Array.from(
    { length: 3000 },
    (_, index) => `Line ${String(index)} *`,
  );
  const long = await docx(rows.map((row) => paragraph(row)).join(''));
  const { texts, files } = await imported(long);
  assert.ok((files[0]?.breaks?.length ?? 0) > 3);
  assert.equal(
    texts['Report.md'],
    `${rows.map((row) => row.replace('*', '\\*')).join('\n\n')}\n`,
  );
  const wide = await docx(`${cells}<w:p/>`.repeat(5));
  assert.deepEqual((await imported(wide)).left, [
    { path: 'Report.docx', reason: 'limits' },
  ]);
});

await test('a paragraph with too many styles keeps its words', async () => {
  const words = `${run('a', '<w:b/>')}${run('b')}`.repeat(40);
  const text = await noteOf(
    await docx(`<w:p>${words}</w:p>${paragraph(run('c', '<w:b/>'))}`),
  );
  assert.equal(text, `${'ab'.repeat(40)}\n\n**c**\n`);
});

await test('the preview knows what stays out of a note', async () => {
  const header = (words: string) =>
    `<w:hdr ${names}>${words === '' ? '<w:p/>' : paragraph(words)}</w:hdr>`;
  const line = async (body: string, words: string) => {
    const { files } = await imported(
      await docx(body, {
        'word/_rels/document.xml.rels': links(
          link('rId1', 'header', 'header1.xml'),
        ),
        'word/header1.xml': header(words),
      }),
    );
    const plan = planImport(files, [], {
      folder: '',
      newFolder: false,
      sameName: 'skip',
    });
    return extrasLine(plan.files);
  };
  assert.equal(await line(paragraph('a'), ''), '');
  assert.equal(
    await line(
      `<w:p><w:r><w:commentReference w:id="0"/></w:r><w:r><w:pict><w:txbxContent>${paragraph('b')}</w:txbxContent></w:pict></w:r></w:p>`,
      'Top',
    ),
    'Comments, headers and text boxes of Word files do not come in.',
  );
});

await test('a file that does not open stays out alone', async () => {
  const good = await docx(paragraph('Good'), {}, 'Good.docx');
  const whole = await good.arrayBuffer();
  const ole = new Uint8Array(64);
  ole.set([0xd0, 0xcf, 0x11, 0xe0]);
  const locked = new Uint8Array(ole);
  locked.set(
    Array.from('EncryptedPackage').flatMap((letter) => [
      letter.charCodeAt(0),
      0,
    ]),
    16,
  );
  const entity =
    '<!DOCTYPE w:document [<!ENTITY a "aaaa">]><w:document><w:body>&a;</w:body></w:document>';
  const { texts, left } = await imported(
    good,
    named('Cut.docx', whole.slice(0, whole.byteLength - 40)),
    named('Old.doc', ole),
    named('Locked.docx', locked),
    named('Text.doc', 'text'),
    named('~$Good.docx', 'lock'),
    await docx('', { 'word/document.xml': entity }, 'Entity.docx'),
    await docx('<w:p>', {}, 'Open.docx'),
    await docx(
      '',
      { 'word/document.xml': ' '.repeat(33 * 1024 * 1024) },
      'Large.docx',
    ),
  );
  assert.deepEqual(texts, { 'Good.md': 'Good\n' });
  assert.deepEqual(
    Object.fromEntries(left.map(({ path, reason }) => [path, reason])),
    {
      'Cut.docx': 'damaged',
      'Old.doc': 'word',
      'Locked.docx': 'password',
      'Text.doc': 'word',
      '~$Good.docx': 'kind',
      'Entity.docx': 'damaged',
      'Open.docx': 'damaged',
      'Large.docx': 'large',
    },
  );
});

await test('the XML reader takes only complete XML', async () => {
  const root = await readXml(
    '<?xml version="1.0"?><a x="1 > 0" y=\'&lt;\'><!-- <b> --><b/>&amp;&#65;<![CDATA[<c>]]></a>',
  );
  assert.deepEqual(
    [...root.attributes],
    [
      ['x', '1 > 0'],
      ['y', '<'],
    ],
  );
  assert.equal(textOf(root), '&A<c>');
  for (const xml of ['', '<a>', '<a></b>', '<a', '<a x="1>', '<a><!-- </a>'])
    await assert.rejects(readXml(xml));
  await assert.rejects(readXml('<a>'.repeat(300) + '</a>'.repeat(300)));
});
