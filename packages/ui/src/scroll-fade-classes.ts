export function horizontalScrollFadeClassName(
  surface: 'page' | 'raised-card',
): string {
  const background =
    surface === 'page'
      ? 'data-scroll-start:before:from-app data-scroll-end:after:from-app'
      : 'data-scroll-start:before:from-card-raised data-scroll-end:after:from-card-raised';
  return `relative data-scroll-start:before:pointer-events-none data-scroll-start:before:absolute data-scroll-start:before:inset-y-0 data-scroll-start:before:left-0 data-scroll-start:before:z-10 data-scroll-start:before:w-3 data-scroll-start:before:bg-linear-to-r data-scroll-start:before:to-transparent data-scroll-end:after:pointer-events-none data-scroll-end:after:absolute data-scroll-end:after:inset-y-0 data-scroll-end:after:right-0 data-scroll-end:after:z-10 data-scroll-end:after:w-3 data-scroll-end:after:bg-linear-to-l data-scroll-end:after:to-transparent ${background}`;
}
