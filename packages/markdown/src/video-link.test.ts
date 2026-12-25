import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMarkdown } from './render.ts';
import { videoCard } from './video-link.ts';

const id = 'dQw4w9WgXcQ';
const hrefOf = (address: string): string | undefined =>
  videoCard(address, '')?.href;

await test('each address form of a YouTube video gives a card', () => {
  for (const address of [
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&t=1m30s`,
    `https://m.youtube.com/watch?list=PL1&v=${id}`,
    `https://music.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}`,
    `https://youtu.be/${id}?t=90`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/live/${id}?t=12`,
  ])
    assert.equal(hrefOf(address), address);
});

await test('the address of a player opens the page of the video', () => {
  const page = `https://www.youtube.com/watch?v=${id}`;
  for (const [address, href] of [
    [`https://www.youtube.com/embed/${id}`, page],
    [`https://www.youtube-nocookie.com/embed/${id}?start=90`, `${page}&t=90`],
    [`https://www.youtube.com/embed/${id}?start=9%26x`, page],
    ['https://player.vimeo.com/video/76979871', 'https://vimeo.com/76979871'],
    [
      'https://player.vimeo.com/video/76979871?h=8272103f6e#t=30s',
      'https://vimeo.com/76979871/8272103f6e#t=30s',
    ],
  ] as const)
    assert.equal(hrefOf(address), href);
});

await test('each address form of a Vimeo video gives a card', () => {
  for (const address of [
    'https://vimeo.com/76979871',
    'https://vimeo.com/76979871#t=1m30s',
    'https://www.vimeo.com/76979871/8272103f6e',
    'https://vimeo.com/channels/staffpicks/76979871',
    'https://vimeo.com/groups/shortfilms/videos/76979871',
    'https://vimeo.com/showcase/123/video/76979871',
  ])
    assert.equal(hrefOf(address), address);
});

await test('a card always opens over HTTPS', () => {
  assert.equal(hrefOf(`http://youtu.be/${id}`), `https://youtu.be/${id}`);
});

await test('every other address stays a picture', () => {
  for (const address of [
    `https://youtube.com.example.com/watch?v=${id}`,
    `https://example.com/youtube.com/watch?v=${id}`,
    `https://notyoutube.com/watch?v=${id}`,
    `https://youtube.com@example.com/watch?v=${id}`,
    `https://name:word@youtube.com/watch?v=${id}`,
    `https://youtube.com:8443/watch?v=${id}`,
    `https://youtube.com./watch?v=${id}`,
    `//youtube.com/watch?v=${id}`,
    `ftp://youtube.com/watch?v=${id}`,
    `javascript:alert(1)//youtube.com/watch?v=${id}`,
    'https://www.youtube.com/watch?v=short',
    `https://www.youtube.com/watch?v=${id}x`,
    `https://www.youtube.com/watch?u=${id}`,
    `https://www.youtube.com/redirect?v=${id}`,
    `https://www.youtube.com/embed/${id}/more`,
    'https://www.youtube.com/@channel',
    `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    `https://youtu.be/${id}/more`,
    'https://vimeo.com/about',
    'https://vimeo.com/76979871/not-a-key',
    'https://player.vimeo.com/76979871',
    'video.mp4',
    '',
  ])
    assert.equal(videoCard(address, 'x'), null, address);
});

await test('a card with no words has the name of the site', () => {
  const address = `https://youtu.be/${id}`;
  assert.deepEqual(videoCard(address, '  '), {
    title: 'YouTube video',
    action: 'Open on YouTube',
    label: 'Open on YouTube',
    href: address,
  });
  assert.deepEqual(videoCard('https://vimeo.com/76979871', ' Rake '), {
    title: 'Rake',
    action: 'Open on Vimeo',
    label: 'Open on Vimeo: Rake',
    href: 'https://vimeo.com/76979871',
  });
});

await test('the renderer names the site of a video only in the link', async () => {
  const html = await renderMarkdown(
    `![Rake & hoe|300](https://youtu.be/${id}?t=90&si=a)`,
  );
  assert.equal(
    html,
    `<p><span class="notes-video"><span class="notes-video-title">Rake &#x26; hoe</span> <a href="https://youtu.be/${id}?t=90&#x26;si=a" aria-label="Open on YouTube: Rake &#x26; hoe" rel="noopener noreferrer">Open on YouTube</a></span></p>`,
  );
});

await test('a reference to a video gives the card too', async () => {
  const html = await renderMarkdown(
    `![Rake][v]\n\n[v]: https://vimeo.com/76979871 "Tools"`,
  );
  assert.match(html, /class="notes-video"/);
  assert.match(html, /title="Tools"/);
  assert.doesNotMatch(html, /<img/);
});

await test('a video in a link gives its words and no second link', async () => {
  const html = await renderMarkdown(
    `[**![Rake](https://youtu.be/${id})**](https://example.com/)`,
  );
  assert.equal(html.match(/<a /g)?.length, 1);
  assert.match(html, /href="https:\/\/example\.com\/"/);
  assert.match(html, />Rake</);
  assert.doesNotMatch(html, /youtu|<img/);
});

await test('a usual link to a video does not change', async () => {
  const address = `https://youtu.be/${id}`;
  assert.equal(
    await renderMarkdown(address),
    `<p><a href="${address}" rel="noopener noreferrer">${address}</a></p>`,
  );
});
