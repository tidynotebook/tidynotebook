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

await test('an archive states the time of a file on the clock of the device', async () => {
  const packed = await packBytes('a.md', bytesOf('x'), true);
  const stamp = async (modified?: Date) => {
    const file = writeZip([{ ...packed, modified }]);
    const view = new DataView(await file.arrayBuffer());
    return [view.getUint16(12, true), view.getUint16(10, true)];
  };
  assert.deepEqual(await stamp(new Date(2026, 11, 25, 13, 45, 30)), [
    (46 << 9) | (12 << 5) | 25,
    (13 << 11) | (45 << 5) | 15,
  ]);
  const none = [(1 << 5) | 1, 0];
  assert.deepEqual(await stamp(), none);
  assert.deepEqual(await stamp(new Date(1970, 5, 1)), none);
  assert.deepEqual(await stamp(new Date(Number.NaN)), none);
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

/** The archive of one file, with the sizes in a ZIP64 record. */
async function withLargeRecord(file: Blob, bytes: number): Promise<Blob> {
  const whole = await file.arrayBuffer();
  const view = new DataView(whole);
  const start = view.getUint32(view.byteLength - 6, true);
  const end = view.byteLength - 22;
  const record = new DataView(new ArrayBuffer(4 + bytes));
  record.setUint16(0, 1, true);
  record.setUint16(2, bytes, true);
  for (const [at, field] of [
    [4, start + 24],
    [12, start + 20],
  ] as const) {
    if (at + 8 <= record.byteLength)
      record.setBigUint64(at, BigInt(view.getUint32(field, true)), true);
    view.setUint32(field, 0xffffffff, true);
  }
  view.setUint16(start + 30, record.byteLength, true);
  view.setUint32(end + 12, end - start + record.byteLength, true);
  return new Blob([whole.slice(0, end), record.buffer, whole.slice(end)]);
}

await test('an entry can have its sizes in a ZIP64 record', async () => {
  const text = 'word '.repeat(400);
  const file = await archive({ 'a.md': text });
  const [entry] = await readZip(await withLargeRecord(file, 16));
  assert.ok(entry);
  assert.equal(new TextDecoder().decode(await readZipEntry(entry)), text);
  await assert.rejects(withLargeRecord(file, 8).then(readZip), ZipRefusedError);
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

await test('an archive that stops too early is damaged', async () => {
  const whole = await archive({ 'a.md': 'a'.repeat(200) });
  await assert.rejects(readZip(whole.slice(0, whole.size - 30)), /damaged/);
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
