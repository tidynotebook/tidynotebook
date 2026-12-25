/**
 * The videos that a note shows as a card.
 *
 * A note writes a video in the form of a picture: `![Title](address)`. The
 * address of a video is never a picture, so a browser that loads it asks the
 * site for nothing that a reader can see. The card takes the place of that
 * request: it holds the words of the note and one link, and no surface asks
 * the site for anything before a person opens the link.
 *
 * The list of the sites is closed, and the host and the path must match in
 * full. Every other address keeps the usual rule of a picture.
 */

type VideoSite = 'YouTube' | 'Vimeo';

/** One card, with every text that a surface draws. */
export type VideoCard = {
  /** The words of the note, or the name of the site when it has none. */
  readonly title: string;
  readonly action: string;
  /** The name of the link for a screen reader. */
  readonly label: string;
  readonly href: string;
};

const youTubeHosts = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);
const vimeoHosts = new Set(['vimeo.com', 'www.vimeo.com']);

const youTubeId = /^[\w-]{11}$/;
const youTubePath = /^\/(?:shorts|live)\/[\w-]{11}\/?$/;
const youTubeShortPath = /^\/[\w-]{11}\/?$/;
const youTubePlayerPath = /^\/(?:embed|v)\/([\w-]{11})\/?$/;
const vimeoPath =
  /^\/(?:(?:channels|ondemand)\/[\w-]+\/|groups\/[\w-]+\/videos\/|(?:album|showcase)\/\d+\/video\/)?\d+\/?$/;
const vimeoPrivatePath = /^\/\d+\/[\da-f]+\/?$/;
const vimeoPlayerPath = /^\/video\/(\d+)\/?$/;
const vimeoKey = /^[\da-f]+$/;
const startTime = /^[\dhms]+$/;

function youTubeAddress(url: URL): string | null {
  if (url.hostname === 'youtu.be')
    return youTubeShortPath.test(url.pathname) ? url.href : null;
  if (!youTubeHosts.has(url.hostname)) return null;
  if (url.pathname === '/watch')
    return youTubeId.test(url.searchParams.get('v') ?? '') ? url.href : null;
  if (youTubePath.test(url.pathname)) return url.href;
  // The page of a player does not play outside a frame.
  const id = youTubePlayerPath.exec(url.pathname)?.[1];
  if (id === undefined) return null;
  const start = url.searchParams.get('start') ?? '';
  const time = startTime.test(start) ? `&t=${start}` : '';
  return `https://www.youtube.com/watch?v=${id}${time}`;
}

function vimeoAddress(url: URL): string | null {
  if (vimeoHosts.has(url.hostname))
    return vimeoPath.test(url.pathname) || vimeoPrivatePath.test(url.pathname)
      ? url.href
      : null;
  if (url.hostname !== 'player.vimeo.com') return null;
  const id = vimeoPlayerPath.exec(url.pathname)?.[1];
  if (id === undefined) return null;
  const key = url.searchParams.get('h') ?? '';
  return `https://vimeo.com/${id}${vimeoKey.test(key) ? `/${key}` : ''}${url.hash}`;
}

function videoAddress(
  destination: string,
): { readonly site: VideoSite; readonly href: string } | null {
  if (!/^https?:\/\//i.test(destination) || !URL.canParse(destination))
    return null;
  const url = new URL(destination);
  url.protocol = 'https:';
  if (url.port !== '' || url.username !== '' || url.password !== '')
    return null;
  const youTube = youTubeAddress(url);
  if (youTube !== null) return { site: 'YouTube', href: youTube };
  const vimeo = vimeoAddress(url);
  return vimeo === null ? null : { site: 'Vimeo', href: vimeo };
}

/** The card of a picture whose address is a video, or null for a picture. */
export function videoCard(
  destination: string,
  words: string,
): VideoCard | null {
  const video = videoAddress(destination);
  if (video === null) return null;
  const title = words.trim();
  const action = `Open on ${video.site}`;
  return {
    title: title === '' ? `${video.site} video` : title,
    action,
    label: title === '' ? action : `${action}: ${title}`,
    href: video.href,
  };
}
