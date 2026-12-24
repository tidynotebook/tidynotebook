import assert from 'node:assert/strict';
import test from 'node:test';
import { readSource } from './sources.ts';
import { packBytes, writeZip } from './zip-writer.ts';

function file(name: string, content: BlobPart, folder = ''): File {
  return Object.defineProperty(
    new File([content], name),
    'webkitRelativePath',
    {
      value: folder === '' ? '' : `${folder}/${name}`,
    },
  );
}

const zip = writeZip([
  await packBytes('n.md', new TextEncoder().encode('n'), true),
]);

await test('a ZIP file opens, but not inside a chosen folder', async () => {
  const opened = await readSource({ files: [file('v.zip', zip)] });
  assert.deepEqual(
    opened.files.map(({ path, origin }) => [path, origin]),
    [['n.md', 1]],
  );
  const inFolder = await readSource({
    files: [file('v.zip', zip, 'Vault'), file('a.md', 'a', 'Vault')],
  });
  assert.deepEqual(
    inFolder.files.map(({ path, origin }) => [path, origin]),
    [
      ['Vault/v.zip', 0],
      ['Vault/a.md', 0],
    ],
  );
});

await test('a damaged ZIP file is named and the others come in', async () => {
  const { files } = await readSource({
    files: [file('bad.zip', 'no archive'), file('v.zip', zip)],
  });
  assert.deepEqual(
    files.map(({ path, refused }) => [path, refused]),
    [
      ['bad.zip', 'zip'],
      ['n.md', undefined],
    ],
  );
  await assert.rejects(
    readSource({ files: [file('bad.zip', 'no archive')] }),
    /not a ZIP file/,
  );
});
