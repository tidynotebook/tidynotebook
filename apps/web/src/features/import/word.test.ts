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
        style('Quotations', 'Block Quotation'),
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
      `<w:p>${run('a')}<w:r><w:commentReference w:id="0"/></w:r><w:r><w:pict><w:txbxContent>${paragraph('b')}</w:txbxContent></w:pict></w:r></w:p>`,
      'Top',
    ),
    'Comments, headers and text boxes of Word files do not come in.',
  );
});

const reference = '<w:r><w:footnoteReference w:id="2"/></w:r>';
const field = (type: string, code = '') =>
  `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>${code === '' ? '' : `<w:r><w:instrText>${code}</w:instrText></w:r>`}`;
const table = (...cells: readonly string[]) =>
  `<w:tbl><w:tr>${cells.map((cell) => `<w:tc>${cell}</w:tc>`).join('')}</w:tr></w:tbl>`;

await test('a footnote stands after words of each style', async () => {
  const looks = [
    '<w:b/>',
    '<w:i/>',
    '<w:strike/>',
    '<w:highlight w:val="red"/>',
  ];
  const text = await noteOf(
    await docx(
      [
        ...looks.map(
          (look) => `<w:p>${run('A claim.', look)}${reference}</w:p>`,
        ),
        `<w:p>${run('A claim', '<w:b/>')}${reference}${run(':', '<w:b/>')}${run(' more')}</w:p>`,
        styled('Heading1', `${run('Goals.', '<w:i/>')}${reference}`),
        styled('Quote', `${run('Said.', '<w:i/>')}${reference}`),
      ].join(''),
      {
        'word/_rels/document.xml.rels': links(
          link('rId1', 'styles', 'styles.xml'),
          link('rId2', 'footnotes', 'footnotes.xml'),
        ),
        'word/styles.xml': styles(
          style('Heading1', 'heading 1'),
          style('Quote', 'Quote'),
        ),
        'word/footnotes.xml': `<w:footnotes ${names}><w:footnote w:id="2">${paragraph('Small')}</w:footnote></w:footnotes>`,
      },
    ),
  );
  assert.equal(
    text,
    `**A claim.**[^1]

*A claim.*[^1]

~~A claim.~~[^1]

==A claim.==[^1]

**A claim**[^1]**:** more

# *Goals.*[^1]

> *Said.*[^1]

[^1]: Small
`,
  );
});

const math = (inner: string) => `<m:oMath>${inner}</m:oMath>`;
const letter = (text: string) => `<m:r><m:t>${text}</m:t></m:r>`;

await test('an equation is a formula, or the note says that it is out', async () => {
  const square = `<m:sSup><m:e>${letter('y')}</m:e><m:sup>${letter('2')}</m:sup></m:sSup>`;
  const { texts, files } = await imported(
    await docx(
      [
        `<w:p>${run('So ')}${math(letter('x') + square)}${run(' holds')}</w:p>`,
        `<w:p><m:oMathPara>${math(square)}</m:oMathPara></w:p>`,
        `<w:p>${run('Bold.', '<w:b/>')}${math(square)}${run('0 $')}${math(square)}</w:p>`,
        `<w:p>${run('$5 and ')}${math(square)}${run(' cost $6')}</w:p>`,
        table(`<w:p>${math(letter('a|b'))}</w:p>`),
        `<w:p>${run('Not ')}${math(`<m:phant><m:e>${letter('x')}</m:e></m:phant>`)}</w:p>`,
      ].join(''),
    ),
  );
  assert.equal(
    texts['Report.md'],
    `So $xy^2$ holds

$$
y^2
$$

**Bold.**\\(y^2\\)0 \\$\\(y^2\\)

\\$5 and \\(y^2\\) cost \\$6

| $a\\vert b$ |
| - |

Not *Equation left out*
`,
  );
  assert.deepEqual(files[0]?.extras, ['some equations']);
});

await test('equations that touch, and hidden words in one, are right', async () => {
  const hidden = '<m:r><w:rPr><w:vanish/></w:rPr><m:t>+y</m:t></m:r>';
  const { texts, files } = await imported(
    await docx(
      [
        `<w:p>${run('a ')}${math(letter('x'))}${math(letter('y'))}${math(letter('z'))}</w:p>`,
        `<w:p>${run('b ')}${math(letter('x') + hidden)}</w:p>`,
        `<w:p><m:oMathPara>${run('Law: ')}${math(letter('x'))}</m:oMathPara></w:p>`,
      ].join(''),
    ),
  );
  assert.equal(
    texts['Report.md'],
    'a \\(x\\)\\(y\\)$z$\n\nb $x$\n\nLaw: $x$\n',
  );
  assert.deepEqual(files[0]?.extras, ['hidden text']);
});

const below = (words: string, index: string) =>
  `<m:sSub><m:e>${letter(words)}</m:e><m:sub>${letter(index)}</m:sub></m:sSub>`;
const matrix = math(
  `<m:m>${`<m:mr>${`<m:e>${below('a', 'i')}</m:e>`.repeat(12)}</m:mr>`.repeat(12)}</m:m>`,
);
const count = (text: string | undefined, part: string) =>
  (text ?? '').split(part).length - 1;

await test('a paragraph with many equations or links comes in whole', async () => {
  const many = (part: string, times: number) =>
    `<w:p>${run('where ')}${part.repeat(times)}</w:p>`;
  const equation = math(below('x', 'i')) + run(' and ');
  const page = `<w:hyperlink r:id="rId7">${run('page')}</w:hyperlink>${run(', ')}`;
  const { texts, files } = await imported(
    await docx(many(equation, 200)),
    await docx(
      many(page, 200),
      {
        'word/_rels/document.xml.rels': links(
          link('rId7', 'hyperlink', 'https://a.example/', true),
        ),
      },
      'Links.docx',
    ),
    await docx(many(run('see [1] '), 200), {}, 'Signs.docx'),
    await docx(paragraph('see [1] '.repeat(200)), {}, 'Text.docx'),
  );
  assert.equal(count(texts['Report.md'], '$x_i$ and'), 200);
  assert.ok(texts['Report.md']?.startsWith('where $x_i$ and'));
  assert.equal(count(texts['Links.md'], '[page](https://a.example/)'), 200);
  assert.equal(count(texts['Signs.md'], 'see \\[1]'), 200);
  assert.equal(count(texts['Text.md'], 'see \\[1]'), 200);
  assert.deepEqual(
    files.map(({ extras }) => extras ?? []),
    [[], [], [], []],
  );
});

await test('a large equation in a text has its own lines', async () => {
  const bullets = {
    'word/_rels/document.xml.rels': withStyles,
    'word/numbering.xml': numbering(
      form(1, level(0, 'bullet', '•')),
      list(1, 1),
    ),
  };
  const { texts, files } = await imported(
    await docx(
      `<w:p>${run('So ', '<w:b/>')}${matrix}${run(' holds')}</w:p>${item(run('A is ') + matrix, 1)}${item(matrix, 1)}`,
      bullets,
    ),
    await docx(table(`<w:p>${run('A is ')}${matrix}</w:p>`), {}, 'Table.docx'),
  );
  const short = texts['Report.md']?.replace(/\\begin.*\\end\{matrix\}/g, 'A');
  assert.equal(
    short,
    `**So**

$$
A
$$

holds

- A is

  $$
  A
  $$

- $$
  A
  $$
`,
  );
  assert.equal(texts['Table.md'], '| A is (Equation left out) |\n| - |\n');
  assert.deepEqual(
    files.map(({ extras }) => extras ?? []),
    [[], ['some equations']],
  );
});

await test('a cell with many styles and links comes in', async () => {
  const words = `<w:p>${`${run('b', '<w:b/>')}${run(' ')}`.repeat(20)}</w:p>`;
  const page = `<w:hyperlink r:id="rId7">${run('page')}</w:hyperlink>${run(' ')}`;
  const { texts, files } = await imported(
    await docx(table(words.repeat(3) + `<w:p>${page.repeat(70)}</w:p>`), {
      'word/_rels/document.xml.rels': links(
        link('rId7', 'hyperlink', 'https://a.example/', true),
      ),
    }),
  );
  assert.equal(count(texts['Report.md'], 'b '), 40);
  assert.equal(count(texts['Report.md'], '**b**'), 20);
  assert.equal(count(texts['Report.md'], 'page'), 70);
  assert.deepEqual(files[0]?.extras, ['some links']);
});

const raised = (text: string) =>
  run(text, '<w:vertAlign w:val="superscript"/>');
const lowered = (text: string) => run(text, '<w:vertAlign w:val="subscript"/>');

await test('raised and lowered words do not change a value', async () => {
  const lines = [
    run('10') + raised('5.2') + run(' m') + raised('2 ') + run('wide'),
    run('10') + raised('5') + raised('.') + raised('2'),
    run('x') +
      raised('a') +
      run(' x') +
      raised('q') +
      run(' x') +
      lowered('max'),
    run('(a+b)') + raised('q'),
    run('H') + lowered('2') + run('O, ') + raised('14') + run('C'),
    run('1') + raised('st') + run(' and 2') + raised('nd'),
    run('Word') + raised('TM') + run(' Pen') + raised('®'),
    run('the') + raised(' small words ') + run('here'),
  ];
  assert.equal(
    await noteOf(
      await docx(lines.map((line) => `<w:p>${line}</w:p>`).join('')),
    ),
    `10^(5.2) m² wide

10^(5.2)

xᵃ x^(q) x_(max)

(a+b)^(q)

H₂O, ¹⁴C

1st and 2nd

Word™ Pen®

the small words here
`,
  );
});

await test('a symbol becomes a character, or the note says that it is out', async () => {
  const symbol = (font: string, code: string) =>
    `<w:r><w:sym w:font="${font}" w:char="${code}"/></w:r>`;
  const { texts, files } = await imported(
    await docx(
      [
        `<w:p>${run('a ')}${symbol('Wingdings', 'F0E0')}${symbol('Symbol', 'F061')}${symbol('Arial', '2713')}${symbol('Webdings', 'F099')}</w:p>`,
        `<w:p>${run('\uf062J', '<w:rFonts w:ascii="Symbol"/>')}${run('J', '<w:rFonts w:ascii="Wingdings"/>')}</w:p>`,
        `<w:p>${symbol('Wingdings', 'F0FE')}${run(' Paid')}</w:p>`,
        `<w:p>${run('10')}${run('-3', '<w:vertAlign w:val="superscript"/>')}</w:p>`,
      ].join(''),
    ),
  );
  assert.equal(
    texts['Report.md'],
    'a →α✓*Symbol left out*\n\nβϑ☺\n\n- [x] Paid\n\n10⁻³\n',
  );
  assert.deepEqual(files[0]?.extras, ['some symbols']);
});

await test('words stay when the end of their paragraph was deleted', async () => {
  const held = (words: string) =>
    paragraph(words, '<w:rPr><w:del w:id="1"/></w:rPr>');
  const first = (words: string) =>
    paragraph(words, '<w:framePr w:dropCap="drop"/>');
  const text = await noteOf(
    await docx(
      [
        held('One '),
        paragraph('two'),
        held('Before'),
        table(held('in') + held(' cell'), first('L')),
        first('B'),
        table(paragraph('c')),
        held('Last'),
      ].join(''),
    ),
  );
  assert.equal(
    text,
    'One two\n\nBefore\n\n| in cell | L |\n| - | - |\n\nB\n\n| c |\n| - |\n\nLast\n',
  );
  assert.equal(await noteOf(await docx(first('D'))), 'D\n');
});

await test('only a real table of contents stays out', async () => {
  const file = (body: string) =>
    docx(body, {
      'word/_rels/document.xml.rels': links(
        link('rId1', 'styles', 'styles.xml'),
      ),
      'word/styles.xml': styles(
        style('H', 'heading 1'),
        style('TOCHeading', 'TOC Heading', '<w:basedOn w:val="H"/>'),
        style('TOC1', 'toc 1'),
        style('Own', 'Contents of the box'),
      ),
    });
  const gallery =
    '<w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj></w:sdtPr>';
  assert.equal(
    await noteOf(
      await file(
        [
          `<w:sdt>${gallery}<w:sdtContent>${styled('TOCHeading', 'Contents')}${styled('TOC1', 'Goals 1')}</w:sdtContent></w:sdt>`,
          styled('TOCHeading', 'About'),
          styled('Own', 'Pens'),
          `<w:p>${field('begin', 'TOC \\o')}${field('separate')}${run('Goals')}</w:p>`,
          paragraph('Rest'),
          `<w:p>${field('begin', 'HYPERLINK "https://a.example/"')}${field('separate')}${run('End')}</w:p>`,
        ].join(''),
      ),
    ),
    '# About\n\nPens\n\nGoals\n\nRest\n\nEnd\n',
  );
});

await test('forms, simple fields, ruby and hidden words have a sign', async () => {
  const box = (state: string) =>
    `<w:p><w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:checkBox>${state}</w:checkBox></w:ffData></w:fldChar></w:r>${field('end')}${run(' Paid')}</w:p>`;
  const { texts, files } = await imported(
    await docx(
      [
        box('<w:default w:val="0"/><w:checked/>'),
        box('<w:default w:val="0"/>'),
        `<w:p>${run('By ')}<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:ddList><w:result w:val="1"/><w:listEntry w:val="car"/><w:listEntry w:val="train"/></w:ddList></w:ffData></w:fldChar></w:r>${field('end')}</w:p>`,
        `<w:p>${run('At ')}<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:ddList><w:listEntry w:val="home"/></w:ddList></w:ffData></w:fldChar></w:r>${field('separate')}${run('home')}${field('end')}${run(' now')}</w:p>`,
        `<w:p><w:fldSimple w:instr=' HYPERLINK "https://a.example/" '>${run('page')}</w:fldSimple></w:p>`,
        `<w:p><w:r><w:ruby><w:rubyPr/><w:rt>${run('kanji')}</w:rt><w:rubyBase>${run('漢字')}</w:rubyBase></w:ruby></w:r></w:p>`,
        `<w:p>${run('a')}${run('b', '<w:vanish/>')}<w:r><w:drawing><wp:docPr descr="An arrow"/></w:drawing></w:r></w:p>`,
        `<w:p>${run('a')}${'<w:r><w:drawing/></w:r>'.repeat(3)}${run('b')}</w:p>`,
      ].join(''),
    ),
  );
  assert.equal(
    texts['Report.md'],
    `- [x] Paid
- [ ] Paid

By train

At home now

[page](https://a.example/)

漢字(kanji)

a *Drawing left out: An arrow*

a *Drawing left out* b
`,
  );
  assert.deepEqual(files[0]?.extras, ['hidden text']);
});

await test('a part from another file has a sign', async () => {
  const chunk = '<w:altChunk r:id="rId9"/>';
  const both = await imported(await docx(chunk + paragraph('a')));
  assert.equal(both.texts['Report.md'], 'a\n');
  assert.deepEqual(both.files[0]?.extras, ['parts from other files']);
  const { texts, left } = await imported(await docx(chunk));
  assert.deepEqual(texts, {});
  assert.deepEqual(left, [{ path: 'Report.docx', reason: 'no-text' }]);
});

await test('a file with no text stays out', async () => {
  const { left } = await imported(await docx('<w:p/>'));
  assert.deepEqual(left, [{ path: 'Report.docx', reason: 'no-text' }]);
});

await test('underlined words stay underlined, and a link needs no line', async () => {
  const line = '<w:u w:val="single"/>';
  assert.equal(
    await noteOf(
      await docx(
        `<w:p>${run('a', line)} ${run(' b', '<w:u w:val="none"/>')} <w:hyperlink r:id="rId5">${run('c', line)}</w:hyperlink></w:p>`,
        {
          'word/_rels/document.xml.rels': links(
            link('rId5', 'hyperlink', 'https://a.example/', true),
          ),
        },
      ),
    ),
    '<u>a</u> b[c](https://a.example/)\n',
  );
});

await test('a text in two forms comes in one time', async () => {
  const text = await noteOf(
    await docx(
      `<mc:AlternateContent><mc:Choice Requires="w14">${paragraph('new')}</mc:Choice><mc:Fallback>${paragraph('old')}</mc:Fallback></mc:AlternateContent>`,
    ),
  );
  assert.equal(text, 'new\n');
});

await test('two pictures of one name are two pictures', async () => {
  const wide = new Uint8Array(png);
  new DataView(wide.buffer).setUint32(16, 3);
  const { texts } = await imported(
    await docx(drawing('rId1') + drawing('rId2') + drawing('rId1'), {
      'word/_rels/document.xml.rels': links(
        link('rId1', 'image', 'media/a.png'),
        link('rId2', 'image', 'other/a.png'),
      ),
      'word/media/a.png': png,
      'word/other/a.png': wide,
    }),
  );
  assert.equal(Object.keys(texts).length, 3);
  const [first, second, third] = (texts['Report.md'] ?? '').split('\n\n');
  assert.equal(first, third?.trim());
  assert.notEqual(first, second);
});

await test('the names of a file can have other starts', async () => {
  const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const note = await noteOf(
    await docx('', {
      'word/document.xml': `<document xmlns="${word}" xmlns:q="${word}" xmlns:rel="${office}"><body><p><hyperlink rel:id="rId1"><r><rPr><b/><i q:val="0"/></rPr><t>page</t></r></hyperlink></p></body></document>`,
      'word/_rels/document.xml.rels': links(
        link('rId1', 'hyperlink', 'https://a.example/', true),
      ),
    }),
  );
  assert.equal(note, '[**page**](https://a.example/)\n');
});

await test('many links to one header are read one time', async () => {
  const start = performance.now();
  const { files } = await imported(
    await docx(paragraph('a'), {
      'word/_rels/document.xml.rels': links(
        ...Array.from({ length: 60_000 }, (_, id) =>
          link(`r${String(id)}`, 'header', 'header1.xml'),
        ),
      ),
      'word/header1.xml': `<w:hdr ${names}>${'<w:p/>'.repeat(10_000)}</w:hdr>`,
    }),
  );
  assert.deepEqual(files[0]?.extras, []);
  assert.ok(performance.now() - start < 20_000);
});

await test('a long list goes through in parts that make one list', async () => {
  const file = await docx(
    Array.from({ length: 2000 }, (_, at) =>
      item(`item ${String(at)}`, 1, at % 3 === 2 ? 1 : 0),
    ).join('') + paragraph('End'),
    {
      'word/_rels/document.xml.rels': withStyles,
      'word/numbering.xml': numbering(
        form(0, level(0, 'decimal', '%1.'), level(1, 'bullet', '•')),
        list(1, 0),
      ),
    },
  );
  const { texts, files } = await imported(file);
  assert.ok((files[0]?.breaks?.length ?? 0) > 3);
  const lines = (texts['Report.md'] ?? '').split('\n');
  assert.equal(lines.length, 2003);
  assert.equal(lines[1998], '1333. item 1998');
  assert.match(lines[1997] ?? '', /^ {3,}- item 1997$/);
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
