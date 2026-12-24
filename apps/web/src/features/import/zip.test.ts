import assert from 'node:assert/strict';
import test from 'node:test';
import { packBytes, writeZip } from './zip-writer.ts';
import { readZip, readZipEntry, ZipRefusedError } from './zip-reader.ts';

const bytesOf = (text: string) => new TextEncoder().encode(text);

async function archive(files: Readonly<Record<string, string>>): Promise<Blob> {
  return writeZip(
    await Promise.all(
      Object.entries(files).map(([path, text]) =>
        packBytes(path, bytesOf(text), true),
      ),
    ),
  );
}

/** Changes one field of the directory record of the first file. */
async function altered(
  file: Blob,
  change: (view: DataView, directory: number) => void,
): Promise<Blob> {
  const view = new DataView(await file.arrayBuffer());
  change(view, view.getUint32(view.byteLength - 6, true));
  return new Blob([view.buffer]);
}

await test('an archive gives back each file that it holds', async () => {
  const long = Array.from({ length: 400 }, (_, line) => `line ${line}\n`).join(
    '',
  );
  const file = await archive({ 'Work/Über.md': long, 'short.md': 'x' });
  assert.ok(file.size < long.length);
  const entries = await readZip(file);
  const texts = await Promise.all(
    entries.map(async (entry) => [
      entry.path,
      new TextDecoder().decode(await readZipEntry(entry)),
    ]),
  );
  assert.deepEqual(texts, [
    ['Work/Über.md', long],
    ['short.md', 'x'],
  ]);
});

await test('an entry with more bytes than it states is refused', async () => {
  const file = await altered(
    await archive({ 'a.md': 'word '.repeat(400) }),
    (view, at) => view.setUint32(at + 24, 100, true),
  );
  const [entry] = await readZip(file);
  assert.ok(entry);
  await assert.rejects(readZipEntry(entry), ZipRefusedError);
});

await test('an archive that expands past its bound is refused', async () => {
  const file = await altered(
    await archive({ 'a.md': 'word '.repeat(400) }),
    (view, at) => view.setUint32(at + 24, 0x7fffffff, true),
  );
  await assert.rejects(readZip(file), /too large/);
});

await test('two entries cannot share their bytes', async () => {
  const file = await archive({ 'a.md': 'same', 'b.md': 'same' });
  const shared = await altered(file, (view, at) =>
    view.setUint32(at + 46 + 4 + 42, 0, true),
  );
  await assert.rejects(readZip(shared), ZipRefusedError);
});

await test('an archive with a password is refused with its cause', async () => {
  const file = await altered(await archive({ 'a.md': 'x' }), (view, at) =>
    view.setUint16(at + 8, 1, true),
  );
  await assert.rejects(readZip(file), /password/);
});

await test('a file that is not an archive is refused', async () => {
  await assert.rejects(readZip(new Blob(['x'.repeat(100)])), /not a ZIP file/);
});

await test('an entry whose content changed is refused', async () => {
  const file = await altered(await archive({ 'a.md': 'words' }), (view) =>
    view.setUint8(30 + 'a.md'.length, 0x57),
  );
  const [entry] = await readZip(file);
  assert.ok(entry);
  await assert.rejects(readZipEntry(entry), ZipRefusedError);
});

await test('a text that repeats itself stays inside the bound of the server', async () => {
  const packed = await packBytes('a.md', bytesOf('a'.repeat(1_000_000)), true);
  assert.equal(packed.method, 0);
});
