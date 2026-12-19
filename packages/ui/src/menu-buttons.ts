export function menuButtons(...lists: readonly (HTMLElement | null)[]) {
  return lists.flatMap((list) =>
    Array.from(
      list?.querySelectorAll<HTMLButtonElement>(
        '[data-menu-row]:not([disabled])',
      ) ?? [],
    ),
  );
}
