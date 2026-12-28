/**
 * Keeps the first element of a centred column in place while a person uses
 * the page.
 *
 * An error makes the column longer, and a centred column then moves its
 * heading and its fields up. The column is in the centre until the first press
 * or key, and again after a new size of the window.
 *
 * A held column can end below the window, so the page also keeps the space of
 * a scrollbar from the start, and a scrollbar that comes moves nothing.
 */
export function holdFrameTop(frame: HTMLElement): () => void {
  let held = false;
  const page = document.documentElement.style;
  page.scrollbarGutter = 'stable';
  const hold = () => {
    const first = frame.firstElementChild;
    if (held || first === null) return;
    held = true;
    const top =
      first.getBoundingClientRect().top - frame.getBoundingClientRect().top;
    frame.style.justifyContent = 'flex-start';
    frame.style.paddingTop = `${String(top)}px`;
  };
  const release = () => {
    held = false;
    frame.style.justifyContent = '';
    frame.style.paddingTop = '';
  };
  frame.addEventListener('pointerdown', hold, true);
  frame.addEventListener('keydown', hold, true);
  window.addEventListener('resize', release);
  return () => {
    frame.removeEventListener('pointerdown', hold, true);
    frame.removeEventListener('keydown', hold, true);
    window.removeEventListener('resize', release);
    page.scrollbarGutter = '';
    release();
  };
}
