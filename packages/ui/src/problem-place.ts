/**
 * Keeps the buttons of a dialog in place when a problem comes into its footer.
 *
 * The problem stands below the buttons while the window has room there. In a
 * panel with no room it stands above them, and the body that scrolls gives the
 * height. A new size of the window measures again. Returns the function that
 * gives the panel its own height back.
 */
export function placeProblem(problem: HTMLElement): () => void {
  let release = place(problem);
  const placeAgain = () => {
    release();
    release = place(problem);
  };
  window.addEventListener('resize', placeAgain);
  return () => {
    window.removeEventListener('resize', placeAgain);
    release();
  };
}

function place(problem: HTMLElement): () => void {
  const footer = problem.closest<HTMLElement>('[data-dialog-footer]');
  const panel = footer?.closest<HTMLElement>('[role="dialog"]');
  const root = panel?.parentElement;
  const buttons = problem.previousElementSibling;
  if (!footer || !panel || !root || !buttons) return () => {};
  // A new size of the window puts the panel in the centre, where it grows up
  // and down, so the place of the buttons counts from the top of the panel.
  const top = () =>
    buttons.getBoundingClientRect().top - panel.getBoundingClientRect().top;
  problem.style.display = 'none';
  const rest = top();
  const { height } = getComputedStyle(panel);
  problem.style.display = '';
  const end =
    root.getBoundingClientRect().bottom -
    parseFloat(getComputedStyle(root).paddingBottom);
  if (
    Math.abs(top() - rest) < 1 &&
    panel.getBoundingClientRect().bottom < end + 1
  )
    return () => {};
  problem.dataset.above = '';
  panel.style.maxHeight = height;
  return () => {
    delete problem.dataset.above;
    panel.style.maxHeight = '';
  };
}
