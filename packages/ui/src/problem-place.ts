/**
 * Keeps the buttons of a dialog in place when a problem comes into its footer.
 *
 * The problem stands below the buttons while the window has room there. In a
 * panel with no room it stands above them, and the body that scrolls gives the
 * height. Returns the function that gives the panel its own height back.
 */
export function placeProblem(problem: HTMLElement): () => void {
  const footer = problem.closest<HTMLElement>('[data-dialog-footer]');
  const panel = footer?.closest<HTMLElement>('[role="dialog"]');
  const root = panel?.parentElement;
  const buttons = problem.previousElementSibling;
  if (!footer || !panel || !root || !buttons) return () => {};
  const top = () => buttons.getBoundingClientRect().top;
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
  const release = () => {
    problem.style.order = '';
    panel.style.maxHeight = '';
    window.removeEventListener('resize', release);
  };
  problem.style.order = '-1';
  panel.style.maxHeight = height;
  window.addEventListener('resize', release);
  return release;
}
