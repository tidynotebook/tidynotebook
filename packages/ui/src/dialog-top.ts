/**
 * The top of a panel, inside the room that its scrim leaves free.
 *
 * `held` is the place that the panel keeps, and `free` is the height that the
 * panel does not use. A panel that grows past the bottom goes up by the part
 * that does not fit.
 */
export function heldDialogTop(held: number, free: number): number {
  return Math.max(0, Math.min(held, free));
}

/**
 * Keeps the top edge of a centred dialog in place while a person uses it.
 *
 * An error, a notice or a longer text changes the height of the panel, and a
 * centred panel then moves its title, its close button and its fields. The
 * panel stays in the centre until the first press or key, so content that
 * loads after it opens is still centred. A panel that takes the place of
 * another one keeps the top edge of that one, which is `before`. A new size of
 * the window puts it in the centre again.
 */
export function holdDialogTop(
  root: HTMLElement,
  panel: HTMLElement,
  before?: number,
): () => void {
  // With no way to follow the height, a held panel could grow past the bottom.
  if (typeof ResizeObserver === 'undefined') return () => {};
  let held =
    before === undefined
      ? null
      : before - parseFloat(getComputedStyle(root).paddingTop);
  const free = () => {
    const { paddingTop, paddingBottom } = getComputedStyle(root);
    // `offsetHeight` rounds the part of a pixel off, and the panel then moves
    // by it at the first press.
    return (
      root.clientHeight -
      parseFloat(paddingTop) -
      parseFloat(paddingBottom) -
      parseFloat(getComputedStyle(panel).height)
    );
  };
  const place = () => {
    if (held === null) return;
    const top = heldDialogTop(held, free());
    panel.style.alignSelf = 'flex-start';
    panel.style.marginTop = `${String(top)}px`;
  };
  const hold = () => {
    if (held !== null) return;
    held = free() / 2;
    place();
  };
  const release = () => {
    held = null;
    panel.style.alignSelf = '';
    panel.style.marginTop = '';
  };
  place();
  const sizes = new ResizeObserver(place);
  sizes.observe(panel);
  root.addEventListener('pointerdown', hold, true);
  root.addEventListener('keydown', hold, true);
  window.addEventListener('resize', release);
  return () => {
    sizes.disconnect();
    root.removeEventListener('pointerdown', hold, true);
    root.removeEventListener('keydown', hold, true);
    window.removeEventListener('resize', release);
    release();
  };
}
