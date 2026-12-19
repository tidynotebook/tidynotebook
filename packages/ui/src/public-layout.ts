/** The public content frame. Put the gutter outside the capped container. */

/**
 * The distance from the edge of the screen to the content of a page.
 *
 * One string, so a frame that cannot use `Page`, for example a fixed header
 * or a column that owns its own scrolling, still lines its content up with
 * every page of the application.
 */
export const pageGutter = 'px-6 narrow-coarse:px-4';

export const publicLayout = {
  gutter: `${pageGutter} flex flex-col items-center`,
  container: 'flex w-full max-w-5xl flex-col items-center',
  reading: 'w-full min-w-0 max-w-note',
} as const;
