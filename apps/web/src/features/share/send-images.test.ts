import assert from 'node:assert/strict';
import test from 'node:test';
import type { ImageProblem, UploadedImage } from '../editor/upload-image.ts';
import { refusedImagesLine, sendImages } from './send-images.ts';

const image = (name: string) => new File([name], name);
const good = image('good.png');
const large = image('large.png');
const last = image('last.png');
const tooLarge = 'The image is too large.';

/** A server that takes each image but the ones of `problems`. */
function server(problems: Map<File, ImageProblem>) {
  const asked: string[] = [];
  const upload = (file: File): Promise<UploadedImage | ImageProblem> => {
    asked.push(file.name);
    return Promise.resolve(
      problems.get(file) ?? {
        name: file.name,
        path: file.name,
        revisionId: '',
      },
    );
  };
  return { asked, upload };
}

await test('an image that cannot go up is named and does not stop the others', async () => {
  const sent = new Map<File, UploadedImage>();
  const problem = { problem: tooLarge, canRetry: false };
  const { asked, upload } = server(new Map([[large, problem]]));
  const first = await sendImages([good, large, last], sent, upload, () => {});
  assert.equal(first.lost, null);
  assert.deepEqual([...first.refusedNow], [[large, tooLarge]]);
  assert.deepEqual([...sent.keys()], [good, last]);

  const again = await sendImages([good, last], sent, upload, () => {});
  assert.equal(again.refusedNow.size, 0);
  assert.deepEqual(asked, ['good.png', 'large.png', 'last.png']);
});

await test('a lost connection stops, and a new try sends only the rest', async () => {
  const sent = new Map<File, UploadedImage>();
  const problems = new Map([[large, { problem: 'Lost.', canRetry: true }]]);
  const { asked, upload } = server(problems);
  const files = [good, large, last];
  assert.equal((await sendImages(files, sent, upload, () => {})).lost, 'Lost.');
  problems.clear();
  assert.equal((await sendImages(files, sent, upload, () => {})).lost, null);
  assert.deepEqual(asked, ['good.png', 'large.png', 'large.png', 'last.png']);
});

await test('the page names each image that stays out', () => {
  const refused = new Map([
    [good, 'Not valid.'],
    [large, tooLarge],
    [last, tooLarge],
  ]);
  assert.equal(
    refusedImagesLine(refused, true),
    `Not saved: good.png. Not valid. Not saved: large.png, last.png. ${tooLarge} The rest waits here. Save it or discard it.`,
  );
});
